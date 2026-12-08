import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EncryptionUtil } from '../../common/crypto/encryption';
import { AppConfig } from '../../config/configuration';
import {
  isLoopbackHttpOrigin,
  normalizeExtensionOrigin,
  normalizeOrigin,
} from '../origin-policy.util';

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Enforces CSRF Origin / Sec-Fetch-Site validation on state-changing HTTP requests
 * that carry browser auth cookies instead of verified Bearer / Switch API key credentials.
 */
@Injectable()
export class CsrfOriginGuard implements CanActivate {
  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  canActivate(context: ExecutionContext): boolean {
    if (typeof context.getType === 'function' && context.getType() !== 'http') {
      return true;
    }

    const req = context.switchToHttp().getRequest<{
      method?: string;
      headers?: Record<string, string | string[] | undefined>;
      cookies?: Record<string, string | undefined>;
      _jwtBearerAuthenticated?: boolean;
    }>();

    const method = (req.method || 'GET').toUpperCase();
    if (SAFE_HTTP_METHODS.has(method)) {
      return true;
    }

    const cookies = req.cookies ?? {};
    const hasRefreshCookie = Boolean(cookies['refresh_token']);
    const hasAuthCookies = Boolean(cookies['access_token'] || hasRefreshCookie);
    if (!hasAuthCookies) {
      return true;
    }

    const headers = req.headers ?? {};
    // Only skip CSRF check when JwtAuthGuard verified an explicit Bearer token and no refresh cookie is present
    if (req._jwtBearerAuthenticated === true && !hasRefreshCookie) {
      return true;
    }

    if (this.hasValidSwitchKey(headers['x-switch-key'])) {
      return true;
    }

    const rawOriginHeader = headers['origin'] ? String(headers['origin']) : '';
    const originHeader = normalizeOrigin(rawOriginHeader);
    const rawOrigin = headers['origin'] || headers['referer'];
    const requestOrigin = normalizeOrigin(rawOrigin ? String(rawOrigin) : '');

    const secFetchSite = String(headers['sec-fetch-site'] || '').toLowerCase();
    if (secFetchSite === 'cross-site' && (!originHeader || !this.isTrustedOrigin(originHeader))) {
      throw new ForbiddenException('Cross-site cookie mutation blocked by CSRF policy');
    }

    if (!requestOrigin || !this.isTrustedOrigin(requestOrigin)) {
      throw new ForbiddenException('Untrusted request origin for cookie-authenticated mutation');
    }

    return true;
  }

  private hasValidSwitchKey(rawHeader: string | string[] | undefined): boolean {
    const provided = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (!provided || typeof provided !== 'string') {
      return false;
    }
    const configuredKey =
      this.configService.get('SWITCH_API_KEY', { infer: true }) || process.env.SWITCH_API_KEY;
    if (!configuredKey) {
      return false;
    }
    return EncryptionUtil.timingSafeEqual(provided, configuredKey);
  }

  private isTrustedOrigin(origin: string): boolean {
    const allowedOrigins = this.getAllowedOrigins();
    if (allowedOrigins.has(origin)) {
      return true;
    }

    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });
    if (nodeEnv !== 'production') {
      if (isLoopbackHttpOrigin(origin)) {
        return true;
      }
      const allowedExtensionIds =
        this.configService.get('EXTENSION_ALLOWED_IDS', { infer: true }) ?? [];
      if (allowedExtensionIds.length === 0 && origin.startsWith('chrome-extension://')) {
        return true;
      }
    }

    return false;
  }

  private getAllowedOrigins(): Set<string> {
    const origins = new Set<string>();
    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });

    if (nodeEnv !== 'production') {
      origins.add('http://localhost:5173');
      origins.add('http://127.0.0.1:5173');
      origins.add('http://localhost:5174');
      origins.add('http://127.0.0.1:5174');
      origins.add('http://localhost:3000');
      origins.add('http://127.0.0.1:3000');
    }

    const frontendUrl = this.configService.get('FRONTEND_URL', { infer: true });
    if (frontendUrl) {
      const origin = normalizeOrigin(frontendUrl);
      if (origin) origins.add(origin);
    }

    const corsOrigins = this.configService.get('CORS_ORIGINS', { infer: true }) ?? [];
    for (const entry of corsOrigins) {
      const origin = normalizeOrigin(entry);
      if (origin) origins.add(origin);
    }

    const allowedExtensionIds =
      this.configService.get('EXTENSION_ALLOWED_IDS', { infer: true }) ?? [];
    for (const extId of allowedExtensionIds) {
      const extOrigin = normalizeExtensionOrigin(extId);
      if (extOrigin) {
        origins.add(extOrigin);
      }
    }

    return origins;
  }
}
