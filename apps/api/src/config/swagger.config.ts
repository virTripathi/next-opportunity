import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import * as crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';

export interface SwaggerAccessOptions {
  nodeEnv?: string;
  accessKey?: string;
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function isLoopbackClient(req: Request): boolean {
  const addr = req.ip || req.socket?.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

/**
 * Protects Swagger UI and OpenAPI JSON endpoints when a key is configured
 * or when accessed outside local loopback development.
 */
export function createSwaggerAccessMiddleware(options: SwaggerAccessOptions = {}) {
  const accessKey = options.accessKey?.trim();
  const isDev = !options.nodeEnv || options.nodeEnv === 'development';

  return (req: Request, res: Response, next: NextFunction): void => {
    if (!accessKey && isDev && isLoopbackClient(req)) {
      next();
      return;
    }

    if (accessKey) {
      const headerKey = req.headers['x-docs-key'];
      if (typeof headerKey === 'string' && constantTimeEquals(headerKey, accessKey)) {
        next();
        return;
      }

      const authHeader = req.headers.authorization;
      if (typeof authHeader === 'string' && authHeader.startsWith('Basic ')) {
        try {
          const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
          const colonIdx = decoded.indexOf(':');
          const password = colonIdx >= 0 ? decoded.slice(colonIdx + 1) : '';
          if (constantTimeEquals(password, accessKey)) {
            next();
            return;
          }
        } catch {
          // Invalid Base64 Authorization header falls through to 401
        }
      }
    }

    res.setHeader('WWW-Authenticate', 'Basic realm="Next Opportunity API Docs"');
    res.status(401).json({
      success: false,
      statusCode: 401,
      error: 'Unauthorized',
      message: 'API documentation requires authentication',
    });
  };
}

export function createSwaggerDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Next Opportunity API')
    .setDescription(
      'Open-source job-discovery and AI-powered job-ranking engine. ' +
        'Provides authenticated REST endpoints for candidate profiles, document storage (Google Drive / Local), ' +
        'job ingestion, and multi-model ranking workflows.',
    )
    .setVersion('0.1.0')
    .setLicense('MIT', 'https://opensource.org/licenses/MIT')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Provide your JWT bearer token in Authorization header: Bearer <token>',
      },
      'bearerAuth',
    )
    .addCookieAuth(
      'access_token',
      {
        type: 'apiKey',
        in: 'cookie',
        description: 'HttpOnly cookie containing the access token',
      },
      'cookieAuth',
    )
    .addTag(
      'Auth',
      'User registration, login, token refresh, and session management (OWASP A07 hardened)',
    )
    .addTag(
      'Profile',
      'Candidate career profile, work experiences, skills, and target job preferences',
    )
    .addTag(
      'Documents',
      'CVs, cover letters, portfolios, Google Drive synchronization, and storage accounts',
    )
    .addTag(
      'Search & Ranking',
      'Job discovery execution, persisted job feeds, and background LLM ranking queue',
    )
    .addTag(
      'Preferences',
      'Candidate search criteria, exclusions, and configurable ranking weights',
    )
    .addTag(
      'Jobs',
      'Chrome extension job ingestion, missed-job reporting, feedback, application tracking, and pitch tailoring',
    )
    .addTag(
      'Outreach',
      'Gmail OAuth integration, outreach pipelines, referral drafts, and network connections',
    )
    .addTag(
      'Autofill',
      'Deterministic candidate autofill profiles, credentials, reusable answers, and AI field suggestions',
    )
    .addTag('Health', 'Diagnostic and connectivity health check probes')
    .build();

  return SwaggerModule.createDocument(app, config);
}

export function setupSwagger(
  app: INestApplication,
  accessOptions: SwaggerAccessOptions = {},
): OpenAPIObject {
  const document = createSwaggerDocument(app);
  const httpAdapter = app.getHttpAdapter();
  const expressApp = httpAdapter.getInstance();
  const accessGuard = createSwaggerAccessMiddleware(accessOptions);

  if (typeof expressApp?.use === 'function') {
    expressApp.use(
      [
        '/docs',
        '/api/docs',
        '/docs-json',
        '/api/docs-json',
        '/docs-yaml',
        '/api/docs-yaml',
        '/swagger.json',
      ],
      accessGuard,
    );
  }

  SwaggerModule.setup('docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      docExpansion: 'none',
      filter: true,
    },
    customSiteTitle: 'Next Opportunity API Documentation',
  });

  // Also make swagger available at /api/docs
  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      docExpansion: 'none',
      filter: true,
    },
    customSiteTitle: 'Next Opportunity API Documentation',
  });

  // Explicit endpoints to download raw OpenAPI JSON for Postman / Insomnia import
  const jsonHandler = (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(document);
  };

  httpAdapter.get('/docs-json', jsonHandler);
  httpAdapter.get('/api/docs-json', jsonHandler);
  httpAdapter.get('/swagger.json', jsonHandler);

  return document;
}
