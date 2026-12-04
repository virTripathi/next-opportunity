import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Request, Response } from 'express';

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

export function setupSwagger(app: INestApplication): OpenAPIObject {
  const document = createSwaggerDocument(app);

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
  const httpAdapter = app.getHttpAdapter();
  const jsonHandler = (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(document);
  };

  httpAdapter.get('/docs-json', jsonHandler);
  httpAdapter.get('/api/docs-json', jsonHandler);
  httpAdapter.get('/swagger.json', jsonHandler);

  return document;
}
