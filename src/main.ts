import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from './config/configuration';
import { AppLogger } from './common/logger/app-logger';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';

import helmet from 'helmet';
import cookieParser from 'cookie-parser';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });

  // OWASP A05: Security headers via helmet
  app.use(helmet());
  app.use(cookieParser());

  // OWASP A05: Controlled CORS
  app.enableCors({
    origin: true, // Allow requesting origins or configure frontend domain
    credentials: true, // Allow cookies
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-trace-id'],
  });

  const configService = app.get(ConfigService<AppConfig, true>);
  const host = configService.get('HOST', { infer: true });
  const port = configService.get('PORT', { infer: true });
  const logLevel = configService.get('LOG_LEVEL', { infer: true });

  const logFilePath = configService.get('LOG_FILE_PATH', { infer: true });
  AppLogger.setLogFilePath(logFilePath);

  const appLogger = new AppLogger('Bootstrap', { timestamp: true });
  app.useLogger(appLogger);
  app.useGlobalInterceptors(new LoggingInterceptor());
  app.useGlobalFilters(new GlobalExceptionFilter());

  // Restrict to loopback by default for local-only operation
  await app.listen(port, host);

  appLogger.log(`Next-Opportunity API listening on http://${host}:${port}`);
  appLogger.log(`Environment: ${configService.get('NODE_ENV', { infer: true })}`);
  appLogger.log(`Log level: ${logLevel}`);
  appLogger.log(`Structured logs: ${logFilePath}`);
}

bootstrap().catch((err: unknown) => {
  // Use console here because the NestJS logger may not be initialized yet
  console.error('Fatal: application failed to start', err);
  process.exit(1);
});
