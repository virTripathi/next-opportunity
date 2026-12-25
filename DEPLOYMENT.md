# Production Deployment Guide

Target architecture:

- **PostgreSQL**: Supabase
- **API**: Render (Docker web service via [render.yaml](render.yaml) and [Dockerfile](Dockerfile))
- **Frontend & Static Files**: Vercel (via [vercel.json](vercel.json), serving `apps/web/dist`)
- **Chrome Extension**: Local & Cloud `.zip` variants packaged at container/Vercel build time (`pnpm package:extension -- --target=auto`) or locally via `pnpm package:extension -- --target=local` under `apps/extension/releases/` (`runglane-extension-local.zip` / `runglane-extension-cloud.zip`) and served at `/extension` (`apps/web/public/downloads/`)

---

## 1. Supabase (PostgreSQL)

1. Create a Supabase project in the same cloud region as your Render service.
2. In **Project Settings → Database → Connect**, the **Method** dropdown only switches which URI is displayed—all three endpoints are active simultaneously. Use the **Supavisor Pooler** (`*.pooler.supabase.com`) endpoints so Render's IPv4 network can reach PostgreSQL without the Supabase IPv4 add-on:
   - **`DATABASE_URL`** (switch Method to **Transaction pooler**, port `6543`):
     ```text
     postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=5&sslmode=require
     ```
   - **`DIRECT_URL`** (switch Method to **Session pooler**, port `5432`, required by `prisma migrate deploy`):
     ```text
     postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
     ```
   _(Alternatively, if you prefer a single URI, choose **Session pooler** (`:5432`) and use it for both `DATABASE_URL` with `?connection_limit=5&sslmode=require` and `DIRECT_URL` with `?sslmode=require`.)_
3. Schema migrations in `apps/api/prisma/migrations/` run automatically on container startup via `Dockerfile` (`prisma migrate deploy`).

---

## 2. Render (NestJS API)

1. Create a Blueprint or Web Service on Render connected to this repository using [render.yaml](render.yaml).
2. Configure the environment variables marked `sync: false` in `render.yaml`:
   - `DATABASE_URL` and `DIRECT_URL` (from Step 1)
   - `GEMINI_API_KEY` (required when `RANKING_PROVIDER=gemini`)
   - `FRONTEND_URL`: exact Vercel origin (e.g., `https://your-app.vercel.app`)
   - `CORS_ORIGINS`: comma-separated allowed frontend origins (include custom domains or Vercel preview URLs if used)
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_REDIRECT_URI`: `https://<your-render-service>.onrender.com/documents/google/callback`
   - Optional: `SLACK_WEBHOOK_URL`, `SWITCH_API_KEY`
3. Auto-generated / pre-configured values in `render.yaml`:
   - `JWT_SECRET`, `ENCRYPTION_KEY`, `EXTENSION_API_KEY` (`generateValue: true`)
   - `EXTENSION_ALLOWED_IDS`: `bdkbkphbladciffajpifhehagajcglpi` (matches the pinned `"key"` in [manifest.json](apps/extension/public/manifest.json))
   - `LOG_FILE_PATH=""` (logs stream to stdout instead of ephemeral container disk)
4. In **Google Cloud Console → Credentials → OAuth 2.0 Client**, add `https://<your-render-service>.onrender.com/documents/google/callback` under **Authorized redirect URIs**. This single callback URL handles both Google Drive (`drive.file`) and Gmail (`gmail.readonly`).
5. Verify deployment at `GET https://<your-render-service>.onrender.com/health`.

### Render Runtime Notes

- **Single-instance only**: `QUEUE_DRIVER=internal`, `JobsController.inFlightRankings`, and `OutreachSchedulerService` store queue/scheduler state in memory. Do not scale horizontally above 1 instance while using the internal driver.
- **Persistent document storage**: Render container disks are ephemeral. Connect Google Drive in the app (`DEFAULT_STORAGE_PROVIDER=google_drive`) so uploaded CVs and generated dossiers persist across deploys and restarts.
- **Free tier spin-down**: Render `plan: free` sleeps after 15 minutes without HTTP traffic. While asleep, `RankingWorkerService` and scheduled `OutreachSchedulerService` runs (`08:00` / `17:00` `OUTREACH_TIMEZONE`) do not fire; use an always-on Render plan or an external scheduled trigger if unattended daily runs are required.

---

## 3. Vercel (Frontend & Static Files)

1. Import the repository in Vercel with **Root Directory** set to `.` (repository root). Vercel reads [vercel.json](vercel.json) to build `@runglane/shared-types` and `@runglane/web`, publishing `apps/web/dist`.
2. Add the environment variable in Vercel:
   - `VITE_API_URL=https://<your-render-service>.onrender.com`
3. Deploy and copy the resulting Vercel URL into Render's `FRONTEND_URL` and `CORS_ORIGINS`.

### Optional: Same-Origin Proxy or Custom Domain for Strict Third-Party Cookie Browsers

In-tab authentication uses Bearer JWTs in memory, while full browser reloads hydrate via the `HttpOnly` `refresh_token` cookie. If browsers with strict third-party cookie blocking (e.g., Safari ITP) reject cookies between `*.vercel.app` and `*.onrender.com`:

- **Custom domains (recommended)**: Serve `app.<yourdomain>` on Vercel and `api.<yourdomain>` on Render (`same-site`).
- **Or Vercel rewrite proxy**: Add a rewrite rule in [vercel.json](vercel.json) _before_ the `/(.*)` SPA fallback and set `VITE_API_URL=/api` in Vercel:
  ```json
  {
    "source": "/api/:path*",
    "destination": "https://<your-render-service>.onrender.com/:path*"
  }
  ```

---

## 4. Chrome Extension (Direct Web Download & `.zip` Distribution)

The extension is packaged in two target variants and served directly from `/extension` (`apps/web/public/downloads/`) as well as `apps/extension/releases/` rather than via the Chrome Web Store:

- **`local` (`runglane-extension-local.zip`)**: Built with loopback API/Web defaults and portless `http://localhost/*` + `http://127.0.0.1/*` permissions/`externally_connectable` so any local port (`:5173`, `:15173`, etc.) connects cleanly without CSRF/CORS or port-mismatch errors.
- **`cloud` (`runglane-extension-cloud.zip`)**: Built with your deployed HTTPS API (`VITE_API_URL`) and Web (`VITE_WEB_URL`) origins strictly scoped in `manifest.json`.

`/extension` automatically selects `local` when visited on `localhost` / `127.0.0.1` / `::1` and `cloud` when visited on a hosted domain, with a manual `Local` / `Cloud` toggle if needed.

### Rebuilding the Zips

```bash
source ~/.nvm/nvm.sh && nvm use 24

# Local development variant only:
pnpm package:extension -- --target=local

# Cloud production variant only:
VITE_API_URL=https://<your-render-service>.onrender.com \
VITE_WEB_URL=https://<your-vercel-app>.vercel.app \
pnpm package:extension -- --target=cloud

# Both variants in one run:
VITE_API_URL=https://<your-render-service>.onrender.com \
VITE_WEB_URL=https://<your-vercel-app>.vercel.app \
pnpm package:extension -- --target=all
```

- `scripts/package-extension.mjs` builds `@runglane/shared-types` and both Vite extension bundles (`vite.config.ts` and `vite.content.config.ts`), strips `VITE_EXTENSION_API_KEY`, scopes `host_permissions` and `externally_connectable` per variant, verifies required MV3 files, writes `apps/extension/releases/runglane-extension-<variant>.zip`, and syncs `apps/web/public/downloads/runglane-extension-<variant>.zip` + `extension-meta-<variant>.json`.
- Because [manifest.json](apps/extension/public/manifest.json) pins a deterministic `"key"`, every user loading the unpacked zip gets extension ID `bdkbkphbladciffajpifhehagajcglpi`, matching `EXTENSION_ALLOWED_IDS` on Render and the 1-click Web-to-Extension bridge.

### Installing the Extension From the Website

1. Visit `/extension` (the matching `local` or `cloud` zip is pre-selected for your host) and download the archive, then extract it to a permanent folder.
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder (the folder containing `manifest.json`).
4. Sign in on the website and click **Connect Extension** on `/extension` (or sign in directly inside the **runglane** side panel).

### Hosted Pro beta registration

Deploy the web and API changes together. Apply migrations with Node 24 and
`pnpm --filter @runglane/api db:migrate:deploy` before opening signups.
The Render blueprint sets `APP_EDITION=pro` and `HOSTED_BETA=true`. Existing
services must set those values explicitly. Leave `HOSTED_BETA=false` on
self-hosted installations to retain their existing registration policy.

An active administrator must already exist. For a new database, complete the
initial admin setup on an isolated, non-public instance with beta disabled.
Enable hosted beta before exposing the service. Public beta users always
receive the user role.

Set `FRONTEND_URL` to the exact HTTPS web origin without a trailing slash.
Configure `EMAIL_FROM` as a verified sender on Resend and Brevo and supply
`RESEND_API_KEY` and `BREVO_API_KEY` through the deployment secret store.
Allow outbound HTTPS to both providers and api.pwnedpasswords.com. The breach
check sends a five-character hash prefix and fails closed on service errors.
Disable email link rewriting that strips URL fragments.

Smoke-test with an inbox you control. Expect HTTP 202 without session cookies,
a link to /verify-email, then a user session only after explicit confirmation.
Links expire in 30 minutes. Resends have a 60-second cooldown and replace
the previous link. Limits apply across replicas (three messages per address
and 300 overall per rolling hour).
