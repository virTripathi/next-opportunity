# Production Deployment Guide

Target architecture:

- **PostgreSQL**: Supabase
- **API**: Render (Docker web service via [render.yaml](render.yaml) and [Dockerfile](Dockerfile))
- **Frontend & Static Files**: Vercel (via [vercel.json](vercel.json), serving `apps/web/dist`)
- **Chrome Extension**: Local `.zip` distributed from the repository ([next-opportunity-extension.zip](apps/extension/releases/next-opportunity-extension.zip))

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
   *(Alternatively, if you prefer a single URI, choose **Session pooler** (`:5432`) and use it for both `DATABASE_URL` with `?connection_limit=5&sslmode=require` and `DIRECT_URL` with `?sslmode=require`.)*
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

1. Import the repository in Vercel with **Root Directory** set to `.` (repository root). Vercel reads [vercel.json](vercel.json) to build `@next-opportunity/shared-types` and `@next-opportunity/web`, publishing `apps/web/dist`.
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

The extension is distributed as a pre-built archive served both from `apps/extension/releases/next-opportunity-extension.zip` and directly on the web app at `/extension` (`apps/web/public/downloads/next-opportunity-extension.zip`) rather than via the Chrome Web Store.

### Rebuilding the Zip With Your Production API & Web URLs

After deploying Render (API) and Vercel (Web), rebuild and commit the zip with your live HTTPS origins baked in:

```bash
source ~/.nvm/nvm.sh && nvm use 24
VITE_API_URL=https://<your-render-service>.onrender.com \
VITE_WEB_URL=https://<your-vercel-app>.vercel.app \
pnpm package:extension
```

- `scripts/package-extension.mjs` builds `@next-opportunity/shared-types` and both Vite extension bundles (`vite.config.ts` and `vite.content.config.ts`), strips `VITE_EXTENSION_API_KEY`, scopes `host_permissions` to `VITE_API_URL` and `externally_connectable` to `VITE_WEB_URL`, verifies required MV3 files, writes `apps/extension/releases/next-opportunity-extension.zip`, and syncs `apps/web/public/downloads/next-opportunity-extension.zip` + `extension-meta.json`.
- For local development builds against `http://localhost:3000`, pass `--allow-localhost` (`pnpm package:extension -- --allow-localhost`).
- Because [manifest.json](apps/extension/public/manifest.json) pins a deterministic `"key"`, every user loading the unpacked zip gets extension ID `bdkbkphbladciffajpifhehagajcglpi`, matching `EXTENSION_ALLOWED_IDS` on Render and the 1-click Web-to-Extension bridge.

### Installing the Extension From the Website

1. Visit `https://<your-vercel-app>.vercel.app/extension` and download `next-opportunity-extension.zip`, then extract it to a permanent folder.
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder (the folder containing `manifest.json`).
4. Sign in on the website and click **Connect Extension** on `/extension` (or sign in directly inside the **Next-Opportunity** side panel).
