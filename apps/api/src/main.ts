import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from './config/configuration';
import { AppLogger } from './common/logger/app-logger';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { setupSwagger } from './config/swagger.config';
import {
  DEV_LOOPBACK_ORIGINS,
  isLoopbackHttpOrigin,
  normalizeExtensionOrigin,
  normalizeOrigin,
} from './auth/origin-policy.util';

import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { json, urlencoded } from 'express';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });

  app.use(
    '/internal/mail-events/resend',
    json({
      limit: '256kb',
      verify(req, _res, body) {
        Object.assign(req, { rawBody: body });
      },
    }),
  );
  app.use(json({ limit: '10mb' }));
  app.use(urlencoded({ extended: true, limit: '10mb' }));

  // OWASP A05: Security headers via helmet (configured to permit Swagger UI local assets)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: [`'self'`],
          styleSrc: [`'self'`, `'unsafe-inline'`],
          imgSrc: [`'self'`, 'data:', 'validator.swagger.io'],
          scriptSrc: [`'self'`],
          objectSrc: [`'none'`],
          frameAncestors: [`'none'`],
        },
      },
    }),
  );
  app.use(cookieParser());

  // Trust reverse proxy headers (Render/Vercel/Cloudflare) for rate limiting & secure cookies
  const expressApp = app.getHttpAdapter().getInstance();
  if (typeof expressApp?.set === 'function') {
    expressApp.set('trust proxy', 1);
  }

  const configService = app.get(ConfigService<AppConfig, true>);
  const nodeEnv = configService.get('NODE_ENV', { infer: true });

  // OWASP A05: Controlled CORS
  const allowedOrigins = new Set<string>(nodeEnv !== 'production' ? DEV_LOOPBACK_ORIGINS : []);

  const frontendUrl = configService.get('FRONTEND_URL', { infer: true });
  if (frontendUrl) {
    allowedOrigins.add(normalizeOrigin(frontendUrl) ?? frontendUrl.replace(/\/+$/, ''));
  }

  const corsOrigins = configService.get('CORS_ORIGINS', { infer: true }) ?? [];
  for (const origin of corsOrigins) {
    allowedOrigins.add(normalizeOrigin(origin) ?? origin.replace(/\/+$/, ''));
  }

  const allowedExtensionIds = configService.get('EXTENSION_ALLOWED_IDS', { infer: true }) ?? [];
  for (const extId of allowedExtensionIds) {
    const extOrigin = normalizeExtensionOrigin(extId);
    if (extOrigin) {
      allowedOrigins.add(extOrigin);
    }
  }

  app.enableCors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile apps, curl, extension service workers)
      if (!origin) return callback(null, true);
      const normalized = normalizeOrigin(origin) ?? origin;
      if (allowedOrigins.has(normalized)) {
        return callback(null, true);
      }
      if (nodeEnv !== 'production' && isLoopbackHttpOrigin(origin)) {
        return callback(null, true);
      }
      if (
        nodeEnv !== 'production' &&
        allowedExtensionIds.length === 0 &&
        origin.startsWith('chrome-extension://')
      ) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS policy`), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-trace-id',
      'x-extension-key',
      'x-switch-key',
      'x-byok-credentials',
    ],
  });

  const host = configService.get('HOST', { infer: true });
  const port = configService.get('PORT', { infer: true });
  const logLevel = configService.get('LOG_LEVEL', { infer: true });

  const logFilePath = configService.get('LOG_FILE_PATH', { infer: true });
  AppLogger.setLogFilePath(logFilePath);

  const appLogger = new AppLogger('Bootstrap', { timestamp: true });
  app.useLogger(appLogger);
  app.useGlobalInterceptors(new LoggingInterceptor());
  app.useGlobalFilters(new GlobalExceptionFilter());

  const enableSwaggerDocs = configService.get('ENABLE_SWAGGER_DOCS', { infer: true });
  const docsAccessKey = configService.get('DOCS_ACCESS_KEY', { infer: true });

  // Initialize Swagger UI and OpenAPI JSON endpoints only when enabled
  if (enableSwaggerDocs) {
    setupSwagger(app, { nodeEnv, accessKey: docsAccessKey });
  }

  // Restrict to loopback by default for local-only operation
  await app.listen(port, host);

  appLogger.log(`runglane API listening on http://${host}:${port}`);
  if (enableSwaggerDocs) {
    appLogger.log(`API Documentation available at: http://${host}:${port}/docs`);
    appLogger.log(`OpenAPI JSON specification at: http://${host}:${port}/docs-json`);
  }
  appLogger.log(`Environment: ${configService.get('NODE_ENV', { infer: true })}`);
  appLogger.log(`Log level: ${logLevel}`);
  appLogger.log(`Structured logs: ${logFilePath}`);
}

bootstrap().catch((err: unknown) => {
  // Use console here because the NestJS logger may not be initialized yet
  console.error('Fatal: application failed to start', err);
  process.exit(1);
});
