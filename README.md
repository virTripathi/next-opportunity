# Next-Opportunity

**Next-Opportunity** is an open-source, privacy-first job-discovery and job-ranking application built with **NestJS**, **React**, **Chrome Extension**, **TypeScript**, **Prisma**, and **PostgreSQL**.

Designed for individual job seekers, it aggregates opportunities across configurable sources, normalizes and deduplicates listings, and scores them locally against user preferences without leaking personal data to third parties.

---

## Architectural Highlights

- **Self-Hostable & Privacy-Preserving**: Runs locally or in Pro multi-user mode with PostgreSQL (`DATABASE_URL` + `DIRECT_URL`), AES-256-GCM encrypted credentials, and sanitized structured logs.
- **Modular Boundaries**: Clear separation across decoupled domain modules:
  - `ConfigModule`: Validated environment configuration via Zod (`AppConfigSchema`).
  - `StorageModule`: Prisma client and PostgreSQL lifecycle management (`PrismaService`).
  - `PreferencesModule`: User search criteria and target role preferences.
  - `JobsModule`: Job normalization, deduplication key derivation, and repository persistence.
  - `JobSourcesModule`: Extensible connector registry with multi-provider dependency injection and built-in HTTP connectors (`arbeitnow`, `remotive`, `hn-who-is-hiring`).
  - `RankingModule`: Deterministic, explainable baseline scoring provider (`BaselineRanker`) with pluggable AI provider interfaces.
  - `SearchModule`: Search orchestration handling partial connector failures and aggregating run metrics.
  - `HealthModule`: Diagnostic liveness/readiness probes via `@nestjs/terminus`.
- **Deduplication Engine**: Multi-tier deterministic hashing supporting connector-specific IDs, normalized canonical URLs, and normalized company + title signatures.
- **Fail-Safe Connector Isolation**: Connector failures are isolated per-source and recorded in search run history without terminating other connectors.

---

## Prerequisites

- **Node.js**: `>= 22.0.0` (Node 24 recommended)
- **NVM** (optional, recommended)
- **npm** or **pnpm**

---

## Quickstart

### 1. Set Up Environment & Install Dependencies

```bash
# Switch to Node 24 (or let nvm auto-switch via .nvmrc)
nvm use 24

# Install monorepo dependencies with pnpm
pnpm install
```

### 2. Configure Environment

Copy `.env.example` to `.env` in both root and `apps/api`:

```bash
cp .env.example .env
cp .env.example apps/api/.env
```

Default `.env` configuration:

```env
NODE_ENV=development
HOST=127.0.0.1
PORT=3000
LOG_LEVEL=log
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/next_opportunity"
DIRECT_URL="postgresql://postgres:postgres@localhost:5432/next_opportunity"
ENABLED_JOB_SOURCES=arbeitnow,remotive,hn-who-is-hiring
MAX_CONCURRENT_SOURCES=3
SOURCE_REQUEST_TIMEOUT_MS=15000
SOURCE_MAX_RESPONSE_BYTES=5242880
RANKING_PROVIDER=baseline
```

### 3. Initialize the Database

Run Prisma migrations or generate the client:

```bash
pnpm db:generate
pnpm db:migrate
```

### 4. Start the Application

```bash
# Development mode with hot-reload (NestJS API)
pnpm dev

# Or run specific app
pnpm --filter @next-opportunity/api start:dev

# Production build and run
pnpm build
pnpm start
```

The application binds to loopback (`127.0.0.1:3000`) by default for security.

---

## Production Deployment & Chrome Extension

See [DEPLOYMENT.md](DEPLOYMENT.md) for the full production setup across **Supabase** (PostgreSQL), **Render** (NestJS API), **Vercel** (React frontend & static assets), and the **Chrome Extension**.

### Installing the Chrome Extension (Local or Cloud Zip)

1. Open `/extension` in the web app (which auto-selects `local` on localhost or `cloud` on hosted domains) or build and unpack `apps/extension/releases/next-opportunity-extension-local.zip`.
2. Open `chrome://extensions` in Chrome, enable **Developer mode**, click **Load unpacked**, and select the extracted folder.
3. Connect the extension in one click from `/extension` or sign in directly inside the extension side panel.

To rebuild the local and/or cloud extension packages:

```bash
pnpm package:extension -- --target=local
VITE_API_URL=https://<your-render-service>.onrender.com VITE_WEB_URL=https://<your-vercel-app>.vercel.app pnpm package:extension -- --target=cloud
```

---

## Verification & Testing

```bash
# Unit tests across workspace
pnpm test

# End-to-end API tests
pnpm test:e2e

# TypeScript typechecking
pnpm typecheck

# Code formatting check
pnpm format:check

# ESLint analysis
pnpm lint
```

## API Documentation & Postman Collection

Interactive OpenAPI (Swagger) documentation is fully integrated across all modules with standardized response envelopes.

### Interactive Swagger UI & OpenAPI Specification

- **Swagger UI**: Visit `http://localhost:3000/docs` (or `/api/docs`) in your browser to interactively test endpoints, view request bodies, schemas, and authorization requirements.
- **OpenAPI JSON Spec**: Access `http://localhost:3000/docs-json` (or `/swagger.json`) directly for raw OpenAPI 3.0 specification.

### Exporting for Postman & Insomnia

Generate an up-to-date OpenAPI JSON collection offline at any time without running the server:

```bash
pnpm swagger:export
```

This generates:

- `docs/swagger.json`

#### Importing into Postman:

1. Open **Postman** and click **Import** (top left).
2. Choose **File** and select `docs/swagger.json` (or paste the URL `http://localhost:3000/docs-json`).
3. Postman automatically creates a collection organized by tags (`Auth`, `Profile`, `Preferences`, `Documents`, `Search & Ranking`, `Jobs`, `Outreach`, `Health`) with sample bodies, query parameters, and Bearer Token authentication variables.

---

## API Reference

### Health Diagnostics

- **`GET /health`**
  - Returns overall application health and Prisma database connectivity status.

### Job Search Orchestration

- **`POST /search/run`**
  - Triggers a search run across all enabled connectors using active preferences.
  - Body: `{ "preferencesId"?: string }` (optional)
  - Returns: Search run summary including `totalDiscovered`, `totalNew`, `totalDuplicate`, and `totalFailed`.
- **`GET /search/runs?limit=10`**
  - Retrieves recent search run executions.
- **`GET /search/jobs?limit=50&offset=0`**
  - Lists normalized and scored job records.
- **`GET /search/jobs/:id`**
  - Fetches a single job with source metadata and ranking breakdown.

---

## Model Ranking & LLM Harness

Next-Opportunity supports multiple ranking strategies decoupled behind the `RankingProvider` and `LlmHarness` interfaces:

1. **`baseline` (Default)**: Deterministic, explainable rule-based scoring (no external calls or API keys required).
2. **`gemini` (Cloud)**: Google Gemini API integration with structured JSON enforcement (`gemini-2.0-flash` by default).
3. **`ollama` (Local-first)**: Local LLM orchestration via Ollama's REST API (`llama3.2` by default) with `format: "json"`.

### Configuration in `.env`

```env
# Choose provider: baseline | gemini | ollama
RANKING_PROVIDER=gemini

# LLM Harness adapter: custom (zero external dependencies)
LLM_HARNESS=custom

# Gracefully fall back to BaselineRanker if the LLM request fails or is rate-limited
RANKING_FALLBACK_TO_BASELINE=true

# Google Gemini Settings (when RANKING_PROVIDER=gemini)
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-2.0-flash

# Ollama Settings (when RANKING_PROVIDER=ollama)
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=llama3.2
```

### Architecture: Swappable Harness

The `ModelRanker` only interacts with the `LlmHarness` interface:

```typescript
export abstract class LlmHarness {
  abstract generateStructured<T>(request: LlmCompletionRequest<T>): Promise<T>;
}
```

- **`CustomLlmHarness`**: Implemented using Node 24's native `fetch` with raw payloads for Gemini (`responseMimeType: "application/json"`) and Ollama (`format: "json"`), requiring **zero extra npm dependencies**.
- Can be replaced or extended with a new `LlmHarness` implementation at any time without changing domain ranking logic.

---

## Background Ranking Queue & Worker

To prevent LLM latency and rate limits from blocking job ingestion, ranking is processed asynchronously through a background queue:

```
 Ingestion (SearchService)
           │ (enqueues new job IDs)
           ▼
     RankingQueue ◄─────────────────────────┐
(internal in-process queue)                 │ (backfills unranked jobs)
           │                                │
           ▼ (dequeues ready tasks)         │
     RankingWorker ─────────────────────────┘
  (runs every 60s)
           │
           ├─ 1. Reads Job & Preferences from DB
           ├─ 2. Calls RankingService (Gemini/Ollama/Baseline)
           ├─ 3. Writes score to JobScore table in DB
           └─ 4. On failure: Retries with exponential backoff
```

### Queue Configuration & Features

```env
# Queue driver: internal (in-process queue with retries)
QUEUE_DRIVER=internal

# Worker interval & batching
RANKING_WORKER_ENABLED=true
RANKING_WORKER_INTERVAL_MS=60000
RANKING_WORKER_BATCH_SIZE=5
RANKING_MAX_RETRIES=3
```

- **Database Isolation**: The database is strictly the persistent store of records (`Job` and `JobScore`). The `RankingQueue` interface handles scheduling, retry state, and backoff.
- **Queue Abstraction**: Built around the `RankingQueue` contract (currently implemented by the in-process `InternalRankingQueue`) without touching the domain ranker or database repository.
- **Exponential Backoff**: Transient LLM failures or rate-limits back off dynamically (`1s * 2^attempt`) up to `RANKING_MAX_RETRIES`, before routing to dead-letter tracking.
- **Queue Endpoints**:
  - `GET /search/ranking/status`: Inspect pending, in-flight, and dead-letter queue metrics.
  - `POST /search/ranking/process`: Trigger a batch run on-demand.

---

## Observability & Request Tracing

Next-Opportunity features built-in, zero-dependency distributed tracing across all asynchronous boundaries using Node.js's native `AsyncLocalStorage`:

- **Application-wide `traceId`**: Automatically generated (e.g. `req-a1b2c3d4` or `rank-e5f6g7h8`) or inherited from incoming `x-trace-id` / `x-request-id` headers.
- **Trace Continuity**:
  - `TraceMiddleware` creates the context for incoming HTTP requests.
  - `LoggingInterceptor` audits HTTP requests with path, status code, and latency in ms.
  - `SearchService` enqueues jobs tagged with the originating HTTP `traceId`.
  - `RankingWorkerService` re-enters the exact same `traceId` when processing the background job.
  - `CustomLlmHarness` audits all outbound calls to Gemini/Ollama with execution duration, status codes, and sanitized errors.
- **Enriched Logs**:
  ```
  [2026-10-24 13:20:00] [LOG] [req-a1b2c3d4] [HTTP] --> [POST /search/run] received
  [2026-10-24 13:20:00] [LOG] [req-a1b2c3d4] [SearchService] Starting search run...
  [2026-10-24 13:20:01] [LOG] [req-a1b2c3d4] [HTTP] <-- [POST /search/run] 200 OK +120ms
  [2026-10-24 13:20:02] [LOG] [req-a1b2c3d4] [CustomLlmHarness] --> [Gemini] Calling models/gemini-2.0-flash:generateContent
  [2026-10-24 13:20:03] [LOG] [req-a1b2c3d4] [CustomLlmHarness] <-- [Gemini] HTTP 200 OK (842ms)
  ```

### Structured JSON File Logging (`app.log.json`)

Similar to Laravel and cloud-native observability standards, logs are emitted to console for developer visibility and simultaneously written as newline-delimited JSON (NDJSON) to `logs/app.log.json` (configurable via `LOG_FILE_PATH`):

```json
{
  "timestamp": "2026-10-24T08:00:03.142Z",
  "level": "log",
  "context": "CustomLlmHarness",
  "traceId": "req-a1b2c3d4",
  "message": "<-- [Gemini] HTTP 200 OK (842ms)",
  "pid": 12345
}
```

- **File Path**: Configured via `LOG_FILE_PATH=logs/app.log.json` (set to empty or `null` to disable file sink).
- **Log Levels**: Captures `log`, `warn`, `error`, `debug`, and `verbose`.
- **Error Tracking**: Includes full error stack traces in the `stack` property for rapid troubleshooting.

---

## Candidate Personality & Documents

Next-Opportunity supports candidate profiles, past work experiences with personal notes, and multi-document storage (CVs, cover letters) backed by Google Drive and local storage, with an extensible architecture designed for future managed cloud storage:

### Candidate Profile & Work Experience

- **Profile Parameters**: Name, bio/tone, relocation preferences (`openToRelocation`, `relocationLocations`), visa requirements (`needsVisaSponsorship`, `citizenship`), target work types (`full_time`, `b2b`, `part_time`), and target work modes (`remote`, `hybrid`, `onsite`).
- **Past Works (`UserExperience`)**: Role, company, dates, achievements, and **anecdotal notes** capturing lessons learned, metrics, and interview talking points for customized cover letters and LLM scoring.

### Document Storage & Tight Google Drive Security

- **No Complex Cloud Setup**: Designed so non-tech users never have to configure S3 buckets, AWS IAM, or cloud credentials. In the future, a hosted version will manage document storage automatically.
- **Least-Privilege Scope**: Operates strictly on `https://www.googleapis.com/auth/drive.file`. The app can only see and access files created by itself or explicitly selected by the user. Personal files on Google Drive remain completely private and inaccessible.
- **Two Access Modes**:
  - _Direct Upload_: Files are uploaded to an app-dedicated `NextOpportunity` folder on the user's Drive.
  - _Google Picker_: Users select an existing CV or Google Doc; access is granted only to that specific document.
- **Extensible Provider Pattern**: Uses `StorageProviderRegistry` currently supporting `google_drive` and `local` (offline/development).
- **OAuth & Credential Encryption**: OAuth tokens are refreshed automatically and encrypted at rest with AES-256-GCM.
- **Fast Text Ingestion**: PDFs and Google Docs (`drive.files.export`) have clean text extracted and cached in `UserDocument.extractedText` for zero-overhead LLM prompt injection.

### Document & Profile API Endpoints

- `GET /profile` — Retrieve candidate profile, linked documents, and past work experiences.
- `PUT /profile` — Update candidate profile, visa sponsorship, work type, and relocation criteria.
- `GET /profile/experiences` — List past works, projects, and personal context notes.
- `POST /profile/experiences` — Add past work experience with personal notes.
- `PUT /profile/experiences/:id` — Update an experience entry.
- `DELETE /profile/experiences/:id` — Remove an experience entry.
- `GET /documents` — List uploaded and linked CVs, cover letters, and drafts.
- `POST /documents/create` — Create a new doc directly (markdown/text/base64), upload to Google Drive, and link in DB.
- `POST /documents/upload` — Multipart file upload (PDF/TXT/Markdown) to the selected storage provider (`google_drive` or `local`) and link in DB.
- `POST /documents/link-drive` — Link an existing file from Google Drive via Drive file ID.
- `POST /documents/sync/:id` — Re-sync latest text from Google Drive or local storage.
- `PATCH /documents/:id/primary` — Designate primary active CV or default cover letter.
- `DELETE /documents/:id` — Unlink or delete document.
- `GET /documents/google/auth-url` — Generate Google OAuth consent URL.
- `GET /documents/google/callback` — OAuth callback endpoint exchanging code for tokens.
- `GET /documents/providers` — List registered storage providers (`google_drive`, `local`).

---

## Adding a New Job Source Connector

1. Create a class implementing `JobSourceConnector` in `src/job-sources/connectors/`:
   ```typescript
   import { Injectable } from '@nestjs/common';
   import { JobSourceConnector } from '../contracts/job-source-connector';
   import { NormalizedJob, SearchPreferences } from '@next-opportunity/shared-types';

   @Injectable()
   export class GreenhouseConnector implements JobSourceConnector {
     readonly sourceId = 'greenhouse';
     readonly displayName = 'Greenhouse Job Board';

     async fetchJobs(preferences: SearchPreferences<Date>): Promise<NormalizedJob[]> {
       // Fetch and normalize jobs...
     }
   }
   ```
2. Register the connector in `src/job-sources/job-sources.module.ts`:
   ```typescript
   {
     provide: CONNECTOR_PROVIDERS,
     useClass: GreenhouseConnector,
   }
   ```
3. Enable the connector in your `.env`:
   ```env
   ENABLED_JOB_SOURCES=arbeitnow,greenhouse
   ```

---

## License

MIT
