import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Optional,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { AppConfig } from '../config/configuration';
import { AuthService } from './auth.service';
import {
  AuthMessageDto,
  AuthResponseDto,
  AuthStatusDto,
  ExtensionExchangeDto,
  ExtensionExchangeDtoSchema,
  ExtensionHandoffCodeDto,
  LoginDto,
  LoginDtoSchema,
  RefreshTokenDto,
  RefreshTokenDtoSchema,
  RegisterDto,
  RegisterDtoSchema,
  VerificationSchema,
  VerificationPendingDto,
} from './dto/auth.dto';
import { Public, RequireStrictJwt } from './decorators/auth.decorators';
import { CurrentUser } from './decorators/current-user.decorator';
import { Throttle } from '@nestjs/throttler';
import { RegistrationGuard } from './guards/registration.guard';
import {
  ApiStandardErrorResponse,
  ApiStandardResponse,
} from '../common/swagger/api-response.decorator';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    @Optional() private readonly configService?: ConfigService<AppConfig, true>,
  ) {}

  private getCookieOptions() {
    const nodeEnv = this.configService?.get('NODE_ENV', { infer: true }) ?? process.env.NODE_ENV;
    const isProduction = nodeEnv === 'production';
    return {
      httpOnly: true,
      secure: isProduction,
      sameSite: (isProduction ? 'none' : 'lax') as 'none' | 'lax',
      path: '/',
    };
  }

  private getSessionHintCookieOptions() {
    return {
      ...this.getCookieOptions(),
      httpOnly: false,
    };
  }

  private setAuthCookies(res: Response, accessToken: string, refreshToken?: string) {
    const cookieOptions = this.getCookieOptions();
    res.cookie('access_token', accessToken, {
      ...cookieOptions,
      maxAge: 15 * 60 * 1000, // 15 mins
    });
    if (refreshToken) {
      res.cookie('refresh_token', refreshToken, {
        ...cookieOptions,
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
      });
    }
    res.cookie('no_session', '1', {
      ...this.getSessionHintCookieOptions(),
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    });
  }

  private clearAuthCookies(res: Response) {
    const cookieOptions = this.getCookieOptions();
    res.clearCookie('access_token', cookieOptions);
    res.clearCookie('refresh_token', cookieOptions);
    res.clearCookie('no_session', this.getSessionHintCookieOptions());
  }

  @Public()
  @Get('status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get instance registration status',
    description:
      'Returns whether registration is available based on current user count and edition (community vs pro).',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Registration and edition status retrieved successfully',
    type: AuthStatusDto,
  })
  async getStatus(): Promise<AuthStatusDto> {
    return this.authService.getRegistrationStatus();
  }

  @Public()
  @UseGuards(RegistrationGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } }) // OWASP A07: 5 attempts per min
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Request verification for hosted Pro or create a self-hosted account' })
  @ApiBody({ type: RegisterDto })
  @ApiStandardResponse({
    status: 201,
    description: 'Self-hosted account created',
    type: AuthResponseDto,
  })
  @ApiStandardResponse({
    status: 202,
    description: 'Verification email accepted',
    type: VerificationPendingDto,
  })
  async register(
    @Body() body: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.beginRegistration(RegisterDtoSchema.parse(body), {
      ip: req.ip ?? 'unknown',
      userAgent: req.headers['user-agent'],
    });
    if ('verificationRequired' in result) res.status(202);
    else this.setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('resend-verification')
  @HttpCode(202)
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'binding'],
      properties: { email: { type: 'string', format: 'email' }, binding: { type: 'string' } },
    },
  })
  async resend(@Body() body: unknown, @Req() req: Request) {
    const { email, binding } = RegisterDtoSchema.pick({ email: true })
      .extend({ binding: VerificationSchema.shape.binding.unwrap().length(64) })
      .parse(body);
    await this.authService.resendVerification(email, binding, req.ip ?? 'unknown');
    return { message: 'Email accepted for delivery.' };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('verify-email')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['token'],
      properties: {
        token: { type: 'string' },
        binding: { type: 'string' },
        password: { type: 'string' },
      },
    },
  })
  @ApiStandardResponse({
    status: 201,
    description: 'Verified account created',
    type: AuthResponseDto,
  })
  async verify(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.verifyEmail(VerificationSchema.parse(body), {
      ip: req.ip ?? 'unknown',
      userAgent: req.headers['user-agent'],
    });
    this.setAuthCookies(res, result.accessToken, result.refreshToken);
    return result;
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } }) // OWASP A07: Brute-force protection
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Authenticate with email and password',
    description:
      'Verifies credentials, issues fresh access and refresh tokens, sets HttpOnly cookies, and returns user info.',
  })
  @ApiBody({ type: LoginDto })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'User authenticated successfully',
    type: AuthResponseDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.UNAUTHORIZED,
    'Invalid email or password credentials',
    'UNAUTHORIZED',
  )
  @ApiStandardErrorResponse(
    HttpStatus.TOO_MANY_REQUESTS,
    'Rate limit exceeded (5 requests/min)',
    'TOO_MANY_REQUESTS',
  )
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const validated = LoginDtoSchema.parse(body);
    const meta = { ip: req.ip, userAgent: req.headers['user-agent'] };
    const result = await this.authService.login(validated, meta);

    // Set HttpOnly cookies plus non-HttpOnly session presence hint
    this.setAuthCookies(res, result.accessToken, result.refreshToken);

    return result;
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Refresh access token',
    description:
      'Exchanges a valid refresh token (from body or HttpOnly cookie) for a new access token and rotated refresh token.',
  })
  @ApiBody({ type: RefreshTokenDto, required: false })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Tokens rotated and refreshed successfully',
    type: AuthResponseDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.UNAUTHORIZED,
    'Invalid, expired, or revoked refresh token',
    'UNAUTHORIZED',
  )
  async refresh(
    @Body() body: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = RefreshTokenDtoSchema.parse(body);
    const rawToken = parsed.refreshToken || req.cookies?.['refresh_token'];
    const meta = { ip: req.ip, userAgent: req.headers['user-agent'] };

    const result = await this.authService.refreshTokens(rawToken, meta);

    this.setAuthCookies(res, result.accessToken, result.refreshToken);

    return result;
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Log out user session',
    description:
      'Revokes the active refresh token family and clears the HttpOnly authentication cookies.',
  })
  @ApiBody({ type: RefreshTokenDto, required: false })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Logged out successfully',
    type: AuthMessageDto,
  })
  async logout(
    @Body() body: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = RefreshTokenDtoSchema.parse(body);
    const rawToken = parsed.refreshToken || req.cookies?.['refresh_token'];

    await this.authService.logout(rawToken);

    this.clearAuthCookies(res);

    return { message: 'Logged out successfully' };
  }

  @RequireStrictJwt()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('extension-handoff')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('bearerAuth')
  @ApiOperation({
    summary: 'Generate single-use Web-to-Extension auth handoff code',
    description:
      'Issues a 60-second single-use opaque code for connecting the signed-in Chrome extension without entering credentials.',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Single-use handoff code created',
    type: ExtensionHandoffCodeDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.UNAUTHORIZED,
    'Bearer JWT authentication required',
    'UNAUTHORIZED',
  )
  async createExtensionHandoff(
    @CurrentUser('id') userId: string,
  ): Promise<ExtensionHandoffCodeDto> {
    return this.authService.createExtensionHandoffCode(userId);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('extension-exchange')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Exchange single-use extension handoff code for JWT tokens',
    description:
      'Atomically consumes a valid handoff code and returns an extension access/refresh token pair.',
  })
  @ApiBody({ type: ExtensionExchangeDto })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Handoff code redeemed successfully',
    type: AuthResponseDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.UNAUTHORIZED,
    'Invalid or expired extension handoff code',
    'UNAUTHORIZED',
  )
  async exchangeExtensionHandoff(
    @Body() body: ExtensionExchangeDto,
    @Req() req: Request,
  ): Promise<AuthResponseDto> {
    const validated = ExtensionExchangeDtoSchema.parse(body);
    const meta = { ip: req.ip, userAgent: req.headers['user-agent'] };
    return this.authService.exchangeExtensionHandoffCode(validated.code, meta);
  }
}
