# Settings and data sharing

A fresh [Compose installation](../docker-compose.yml) needs no environment file. Compose reads an optional root `.env` and passes it to the API. The [example](../.env.example) selects Pro and Gemini. Copy only the settings you intend to change. Keep credentials out of version control. Apply changes with `docker compose up -d --wait`.

## Where data goes

- **Documents.** The [résumé upload flow](../apps/web/src/hooks/useResumeIngestion.ts) selects Google Drive when connected and local storage otherwise. The API also keeps extracted text in PostgreSQL. For API uploads without an explicit provider, `DEFAULT_STORAGE_PROVIDER` defaults to `google_drive`. Set it to `local` to change that default.
- **AI.** [Extraction](../apps/api/src/documents/extraction/llm-extractor.service.ts) can send résumé text. [Ranking and tailoring](../apps/api/src/ranking/prompts/) can include résumé excerpts, experience, preferences and job details. Autofill can include form fields and candidate details. Local file storage does not disable these requests.
- **Provider selection.** Server ranking defaults to `baseline`. For Gemini set `RANKING_PROVIDER=gemini` and `GEMINI_API_KEY`. For Ollama set `RANKING_PROVIDER=ollama` and point `DOCKER_OLLAMA_BASE_URL` at an accessible server (default `http://host.docker.internal:11434`). Data goes to that server. Requests using your own provider credentials can select Gemini, OpenAI, Anthropic or Ollama independently of the server default.
- **OpenAI fallback.** With server Gemini, `OPENAI_FALLBACK_ENABLED=true` and `OPENAI_API_KEY`, eligible requests can go to OpenAI after a Gemini failure or quota limit. This is off by default and excludes requests using your own provider credentials. [Outreach fallback](../apps/api/src/ranking/harness/custom-llm.harness.ts) requires separate user consent. That consent applies specifically to fallback and does not disable Gemini.
- **Gmail.** The connection requests read-only mailbox access. Outreach can analyze application and LinkedIn emails and use profile and résumé details for drafts. AI parsing can send email content to the provider. Reconnection reminders can use an external email delivery service.

## Local operation

Community limits registration to one account. `APP_EDITION=pro` permits multiple accounts. Edition and AI provider are separate settings.

The default stack uses development secrets. Keep it off public networks. Web and API ports 5173 and 3000 are published on all interfaces. PostgreSQL is bound to 127.0.0.1 on port 5433. To restrict web and API access to this computer, change their port mappings to `127.0.0.1:5173:80` and `127.0.0.1:3000:3000`.

Compose names volumes by project, usually the folder name. Keep the project name stable across updates. Back up both `postgres_data` and `api_documents` before upgrading. The API applies pending migrations on startup. Check failures with `docker compose ps -a` and `docker compose logs api`.

See the [configuration schema](../apps/api/src/config/configuration.ts) for defaults and [deployment guide](../DEPLOYMENT.md) for hosting.
