import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from './config/configuration';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    // Logger level is set after config is loaded below
    bufferLogs: true,
  });

  const configService = app.get(ConfigService<AppConfig, true>);
  const host = configService.get('HOST', { infer: true });
  const port = configService.get('PORT', { infer: true });
  const logLevel = configService.get('LOG_LEVEL', { infer: true });

  app.useLogger(new Logger('Bootstrap', { timestamp: true }));

  // Restrict to loopback by default for local-only operation
  await app.listen(port, host);

  const logger = new Logger('Bootstrap');
  logger.log(`Next-Opportunity API listening on http://${host}:${port}`);
  logger.log(`Environment: ${configService.get('NODE_ENV', { infer: true })}`);
  logger.log(`Log level: ${logLevel}`);
}

bootstrap().catch((err: unknown) => {
  // Use console here because the NestJS logger may not be initialized yet
  console.error('Fatal: application failed to start', err);
  process.exit(1);
});
