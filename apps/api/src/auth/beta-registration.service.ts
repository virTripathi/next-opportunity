import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import type { VerificationPending, VerifyEmailRequest } from '@runglane/shared-types';
import { AppConfig } from '../config/configuration';
import { TransactionalMailService } from '../mail/transactional-mail.service';
import { PrismaService } from '../storage/prisma.service';
import { RegisterDto } from './dto/auth.dto';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('hex');
const minute = 60_000;
const admin = { role: 'admin', isActive: true };
const invalidLink = () =>
  new BadRequestException('This link is invalid or expired. Request a new verification email.');

async function checkPassword(password: string) {
  // Pwned Passwords range protocol. Only the first five hex characters leave the server.
  const hash = createHash('sha1').update(password).digest('hex').toUpperCase();
  let lines: string[];
  try {
    const response = await fetch('https://api.pwnedpasswords.com/range/' + hash.slice(0, 5), {
      headers: { 'Add-Padding': 'true' },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    lines = (await response.text()).trim().split(/\r?\n/);
    if (!lines.every((line) => /^[A-F0-9]{35}:\d+$/.test(line)))
      throw new Error('Invalid response');
  } catch (error) {
    throw new ServiceUnavailableException(
      'Password breach check failed: ' + (error as Error).message,
    );
  }
  if (lines.some((line) => line.startsWith(hash.slice(5) + ':') && Number(line.slice(36)) > 0))
    throw new BadRequestException(
      'This password has appeared in a data breach. Choose a different passphrase.',
    );
}

@Injectable()
export class BetaRegistrationService {
  private timer?: NodeJS.Timeout;
  private readonly logger = new Logger(BetaRegistrationService.name);
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly mail: TransactionalMailService,
  ) {}
  get enabled() {
    return (
      ['true', '1'].includes(
        String(this.config.get('HOSTED_BETA', { infer: true }))
          .trim()
          .toLowerCase(),
      ) && this.config.get('APP_EDITION', { infer: true }) === 'pro'
    );
  }

  onModuleInit() {
    if (this.enabled)
      this.timer = setInterval(
        () => this.cleanup().catch((error) => this.logger.error(error)),
        10 * minute,
      ).unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  private async cleanup() {
    await this.db.pendingRegistration.deleteMany({ where: { expiresAt: { lte: new Date() } } });
    await this.db.registrationAttempt.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - 60 * minute) } },
    });
  }
  async hasAdmin() {
    return !!(await this.db.user.findFirst({ where: admin, select: { id: true } }));
  }

  // Serialize short quota reservations across replicas. Never hold the lock during network I/O.
  private async reserve(ip: string, email?: string, verification = false) {
    if (!this.enabled || !(await this.hasAdmin()))
      throw new ForbiddenException('Beta registration is closed.');
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(8042139)`;
      const scopes: [string, number, number][] = email
        ? [
            ['send:' + digest(ip), 1, 5],
            ['email:' + digest(email), 1, 1],
            ['email:' + digest(email), 60, 3],
            ['global', 60, 300],
          ]
        : [[(verification ? 'verify:' : 'start:') + digest(ip), 1, verification ? 10 : 5]];
      for (const [scope, minutes, limit] of scopes) {
        const count = await tx.registrationAttempt.count({
          where: { scope, createdAt: { gt: new Date(Date.now() - minutes * minute) } },
        });
        if (count >= limit) throw new HttpException('Too many requests. Try again later.', 429);
      }
      await tx.registrationAttempt.createMany({
        data: [...new Set(scopes.map(([scope]) => scope))].map((scope) => ({ scope })),
      });
    });
  }

  async start(dto: RegisterDto, ip: string): Promise<VerificationPending> {
    await this.reserve(ip);
    await checkPassword(dto.password);
    await this.reserve(ip, dto.email);
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const binding = secret();
    const email = dto.email;
    const where = { email };
    await this.db.pendingRegistration.deleteMany({
      where: { email, expiresAt: { lte: new Date() } },
    });
    const pending = await this.db.pendingRegistration.findUnique({ where });
    if (pending && !(await argon2.verify(pending.passwordHash, dto.password)))
      throw new BadRequestException(
        'A signup is already pending. Use the original password or wait for the link to expire.',
      );
    const existing = await this.db.user.findUnique({ where, select: { id: true } });
    if (existing) {
      await this.send(
        email,
        'Sign in to Runglane',
        'You already have a Runglane account. Sign in at ' +
          this.origin +
          '/login. If you did not request this email, ignore it.',
      );
    } else {
      await this.issue(email, pending?.tokenHash, {
        name: dto.name,
        passwordHash,
        bindingHash: digest(binding),
      });
    }
    return { verificationRequired: true, binding };
  }
  private get origin() {
    return this.config.get('FRONTEND_URL', { infer: true })!;
  }
  private async send(to: string, subject: string, text: string) {
    const result = await this.mail.send({ to, subject, text, id: secret() });
    if (result.state !== 'accepted')
      throw new ServiceUnavailableException(
        'Email submission ' + result.state + ': ' + result.error,
      );
  }
  async resend(email: string, binding: string, ip: string) {
    await this.reserve(ip, email);
    const pending = await this.db.pendingRegistration.findUnique({ where: { email } });
    if (!pending || pending.expiresAt <= new Date() || pending.bindingHash !== digest(binding)) {
      throw new BadRequestException('Registration expired. Start registration again.');
    }
    await this.issue(email, pending.tokenHash);
  }
  private async issue(
    email: string,
    previous?: string,
    initial?: { name: string; passwordHash: string; bindingHash: string },
  ) {
    const token = secret();
    const tokenHash = digest(token);
    const expiresAt = new Date(Date.now() + 30 * minute);
    if (!previous && initial) {
      await this.db.pendingRegistration.create({
        data: { email, ...initial, tokenHash, expiresAt },
      });
    }
    try {
      await this.send(
        email,
        'Verify your email for Runglane',
        'Confirm your email to finish creating your Runglane account. This link expires in 30 minutes.\n\n' +
          this.origin +
          '/verify-email#' +
          token +
          '\n\nIf you did not request this email, ignore it.',
      );
    } catch (error) {
      if (!previous) await this.db.pendingRegistration.deleteMany({ where: { email, tokenHash } });
      throw error;
    }
    if (previous) {
      const changed = await this.db.pendingRegistration.updateMany({
        where: { email, tokenHash: previous },
        data: { tokenHash, expiresAt, ...(initial ? { bindingHash: initial.bindingHash } : {}) },
      });
      if (!changed.count) throw invalidLink();
    }
  }

  async confirm(input: VerifyEmailRequest, ip: string) {
    await this.reserve(ip, undefined, true);
    const tokenHash = digest(input.token);
    const pending = await this.db.pendingRegistration.findUnique({ where: { tokenHash } });
    if (!pending || pending.expiresAt <= new Date()) throw invalidLink();
    if (
      digest(input.binding ?? '') !== pending.bindingHash &&
      (!input.password || !(await argon2.verify(pending.passwordHash, input.password)))
    )
      throw new BadRequestException(
        'Enter the original registration password to confirm this email.',
      );
    return this.db.$transaction(async (tx) => {
      if (!(await tx.user.findFirst({ where: admin, select: { id: true } })))
        throw new ForbiddenException('Beta registration is closed.');
      const consumed = await tx.pendingRegistration.deleteMany({
        where: { tokenHash, expiresAt: { gt: new Date() } },
      });
      if (!consumed.count) throw invalidLink();
      return tx.user.create({
        data: {
          email: pending.email,
          passwordHash: pending.passwordHash,
          emailVerified: true,
          role: 'user',
          profile: { create: { name: pending.name } },
        },
        include: { profile: true },
      });
    });
  }
}
