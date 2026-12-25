import type { VerifyEmailRequest } from '@runglane/shared-types';
import { BetaRegistrationService } from './beta-registration.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { PrismaService } from '../storage/prisma.service';
import { EncryptionUtil } from '../common/crypto/encryption';
import { AppConfig } from '../config/configuration';
import {
  AuthResponse,
  AuthStatusDto,
  ExtensionHandoffCodeDto,
  JwtPayload,
  LoginDto,
  RegisterDto,
} from './dto/auth.dto';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly refreshExpirationDays: number;

  constructor(
    private readonly beta: BetaRegistrationService,
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {
    this.refreshExpirationDays = this.configService.get('REFRESH_TOKEN_EXPIRATION_DAYS', {
      infer: true,
    });
  }

  /**
   * Returns current registration capability and community edition status.
   */
  async getRegistrationStatus(): Promise<AuthStatusDto> {
    const edition = this.configService.get('APP_EDITION', { infer: true });
    const userCount = await this.prisma.user.count();
    if (this.beta.enabled) {
      const hasAdmin = await this.beta.hasAdmin();
      return { edition, hasAdmin, userCount, hostedBeta: true, registrationAllowed: hasAdmin };
    }
    const isPro = edition === 'pro';

    return {
      edition,
      registrationAllowed: isPro || userCount === 0,
      hasAdmin: userCount > 0,
      userCount,
    };
  }

  beginRegistration(dto: RegisterDto, meta: { ip: string; userAgent?: string }) {
    return this.beta.enabled ? this.beta.start(dto, meta.ip) : this.register(dto, meta);
  }

  resendVerification(email: string, binding: string, ip: string) {
    return this.beta.resend(email, binding, ip);
  }

  async verifyEmail(input: VerifyEmailRequest, meta: { ip: string; userAgent?: string }) {
    const user = await this.beta.confirm(input, meta.ip);
    return this.startSession(user, meta);
  }

  /**
   * Registers a new user with Argon2id password hashing and auto-creates their UserProfile.
   * Enforces single-user lockout in Community Edition.
   */
  async register(
    dto: RegisterDto,
    meta?: { ip?: string; userAgent?: string },
  ): Promise<AuthResponse> {
    const edition = this.configService.get('APP_EDITION', { infer: true });
    if (this.beta.enabled) throw new ForbiddenException('Email verification required.');
    // Argon2id hash (OWASP recommended memory-hard configuration)
    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
      memoryCost: 2 ** 16, // 64 MB
      timeCost: 3,
      parallelism: 1,
    });

    const executeRegistration = async (tx: Pick<PrismaService, 'user'>) => {
      const userCount = await tx.user.count();
      if (edition !== 'pro' && userCount >= 1) {
        this.logger.warn(
          'Blocked registration attempt in AuthService: Community Edition is locked for a single user.',
        );
        throw new ForbiddenException(
          'Registration is disabled. runglane Community Edition is configured for a single user.',
        );
      }

      const existing = await tx.user.findUnique({
        where: { email: dto.email },
      });

      if (existing) {
        throw new ConflictException('A user with this email address already exists');
      }

      return tx.user.create({
        data: {
          email: dto.email,
          passwordHash,
          role: userCount === 0 ? 'admin' : 'user',
          profile: {
            create: {
              name: dto.name,
            },
          },
        },
        include: {
          profile: true,
        },
      });
    };

    const user =
      typeof this.prisma.$transaction === 'function'
        ? await this.prisma.$transaction((tx) => executeRegistration(tx), {
            isolationLevel: 'Serializable',
          })
        : await executeRegistration(this.prisma);

    return this.startSession(user, meta);
  }

  private async startSession(
    user: { id: string; email: string; role: string; profile: { name: string | null } | null },
    meta?: { ip?: string; userAgent?: string },
  ): Promise<AuthResponse> {
    const tokens = await this.generateTokenFamily(user.id, user.email, user.role, meta);
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.profile?.name ?? undefined,
      },
    };
  }

  /**
   * Authenticates user, checks account lock status, resets counters on success.
   */
  async login(dto: LoginDto, meta?: { ip?: string; userAgent?: string }): Promise<AuthResponse> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      include: { profile: true },
    });

    if (!user || !user.passwordHash) {
      // Dummy verify to prevent timing side-channel attacks (OWASP A07)
      await argon2.verify(
        '$argon2id$v=19$m=65536,t=3,p=1$fakehashfakehashfakehashfakehashfakehash$fakehashfakehashfakehashfakehash',
        dto.password,
      );
      throw new UnauthorizedException('Invalid email or password');
    }

    // Account disabled verification
    if (user.isActive === false) {
      throw new UnauthorizedException('User account is deactivated');
    }

    // Account lockout verification
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedException(
        'Account temporarily locked due to failed attempts. Please try again later.',
      );
    }

    const isValidPassword = await argon2.verify(user.passwordHash, dto.password);
    if (!isValidPassword) {
      const failedCount = user.failedLoginCount + 1;
      const lockedUntil = failedCount >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: failedCount,
          lockedUntil,
        },
      });

      throw new UnauthorizedException('Invalid email or password');
    }

    // Reset failed login counter and record last login
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        lastLoginIp: meta?.ip,
      },
    });

    const tokens = await this.generateTokenFamily(user.id, user.email, user.role, meta);
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.profile?.name,
      },
    };
  }

  /**
   * Refreshes access token with Single-Use Refresh Token Rotation and Reuse Detection.
   */
  async refreshTokens(
    rawRefreshToken: string,
    meta?: { ip?: string; userAgent?: string },
  ): Promise<AuthResponse> {
    if (!rawRefreshToken) {
      throw new BadRequestException('Refresh token is required');
    }

    const tokenHash = EncryptionUtil.hashToken(rawRefreshToken);
    const storedToken = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: { profile: true },
        },
      },
    });

    if (!storedToken) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (storedToken.user?.isActive === false) {
      throw new UnauthorizedException('User account is deactivated');
    }

    // Token Reuse Detection: If an already revoked token is used, invalidate the entire chain
    if (storedToken.isRevoked) {
      this.logger.warn(
        `Security Alert: Refresh token reuse detected for user ${storedToken.userId}! Revoking token family ${storedToken.familyId}`,
      );
      await this.prisma.refreshToken.updateMany({
        where: { familyId: storedToken.familyId },
        data: { isRevoked: true },
      });
      throw new UnauthorizedException(
        'Security violation: token reuse detected. Please log in again.',
      );
    }

    if (storedToken.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token has expired');
    }

    const payload: JwtPayload = {
      sub: storedToken.user.id,
      email: storedToken.user.email,
      role: storedToken.user.role,
    };
    const accessToken = this.jwtService.sign(payload);

    const newRawRefreshToken = EncryptionUtil.generateSecureToken(32);
    const newTokenHash = EncryptionUtil.hashToken(newRawRefreshToken);
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + this.refreshExpirationDays);

    const executeRotation = async (tx: Pick<PrismaService, 'refreshToken'>) => {
      // Atomically consume the single-use refresh token to avoid race false-positives or double minting
      const consumed = await tx.refreshToken.updateMany({
        where: { id: storedToken.id, isRevoked: false },
        data: { isRevoked: true },
      });
      if (consumed.count === 0) {
        throw new UnauthorizedException('Refresh token was already consumed');
      }

      await tx.refreshToken.create({
        data: {
          userId: storedToken.user.id,
          tokenHash: newTokenHash,
          familyId: storedToken.familyId,
          expiresAt,
          ipAddress: meta?.ip,
          userAgent: meta?.userAgent,
        },
      });
    };

    if (typeof this.prisma.$transaction === 'function') {
      await this.prisma.$transaction((tx) => executeRotation(tx));
    } else {
      await executeRotation(this.prisma);
    }

    return {
      accessToken,
      refreshToken: newRawRefreshToken,
      user: {
        id: storedToken.user.id,
        email: storedToken.user.email,
        role: storedToken.user.role,
        name: storedToken.user.profile?.name,
      },
    };
  }

  /**
   * Revokes the active refresh token family on logout.
   */
  async logout(rawRefreshToken?: string): Promise<void> {
    if (!rawRefreshToken) return;

    const tokenHash = EncryptionUtil.hashToken(rawRefreshToken);
    const storedToken = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      select: { familyId: true },
    });

    if (storedToken?.familyId) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: storedToken.familyId, isRevoked: false },
        data: { isRevoked: true },
      });
      return;
    }

    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, isRevoked: false },
      data: { isRevoked: true },
    });
  }

  /**
   * Issues a short-lived (60s), single-use opaque code for Web-to-Extension sign-in handoff.
   */
  async createExtensionHandoffCode(userId: string): Promise<ExtensionHandoffCodeDto> {
    const rawCode = EncryptionUtil.generateSecureToken(32);
    const codeHash = EncryptionUtil.hashToken(rawCode);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 60 * 1000);

    await this.prisma.extensionHandoffCode.deleteMany({
      where: {
        userId,
        OR: [{ expiresAt: { lte: now } }, { usedAt: { not: null } }],
      },
    });

    await this.prisma.extensionHandoffCode.create({
      data: {
        userId,
        codeHash,
        expiresAt,
      },
    });

    return {
      code: rawCode,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /**
   * Atomically redeems a single-use handoff code and returns a fresh extension token family.
   */
  async exchangeExtensionHandoffCode(
    rawCode: string,
    meta?: { ip?: string; userAgent?: string },
  ): Promise<AuthResponse> {
    const codeHash = EncryptionUtil.hashToken(rawCode.trim());
    const now = new Date();

    const record = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.extensionHandoffCode.updateMany({
        where: {
          codeHash,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });

      if (claimed.count !== 1) {
        throw new UnauthorizedException('Invalid or expired extension handoff code');
      }

      return tx.extensionHandoffCode.findUnique({
        where: { codeHash },
        include: {
          user: {
            include: { profile: true },
          },
        },
      });
    });

    if (!record?.user || record.user.isActive === false) {
      throw new UnauthorizedException('User account is unavailable or deactivated');
    }

    const tokens = await this.generateTokenFamily(
      record.user.id,
      record.user.email,
      record.user.role,
      meta,
    );

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: {
        id: record.user.id,
        email: record.user.email,
        role: record.user.role,
        name: record.user.profile?.name,
      },
    };
  }

  /**
   * Generates a initial token family (Access token + single-use Refresh token).
   */
  private async generateTokenFamily(
    userId: string,
    email: string,
    role: string,
    meta?: { ip?: string; userAgent?: string },
  ) {
    const payload: JwtPayload = { sub: userId, email, role };
    const accessToken = this.jwtService.sign(payload);

    const rawRefreshToken = EncryptionUtil.generateSecureToken(32);
    const tokenHash = EncryptionUtil.hashToken(rawRefreshToken);
    const familyId = EncryptionUtil.generateSecureToken(16);

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + this.refreshExpirationDays);

    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash,
        familyId,
        expiresAt,
        ipAddress: meta?.ip,
        userAgent: meta?.userAgent,
      },
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
    };
  }
}
