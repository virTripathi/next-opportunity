# Architecture

[Compose](../docker-compose.yml) runs the React app behind nginx, a NestJS API and PostgreSQL. The API uses Prisma for persistence. The web image builds the local Chrome extension and serves its ZIP under `/downloads/`.

## Search and ranking

1. The [search module](../apps/api/src/search/) runs enabled connectors against preferences. The default sources are Arbeitnow, Remotive, Hacker News Who Is Hiring, Greenhouse, Lever and Ashby. A source failure is recorded separately so other sources can finish.
2. The [jobs module](../apps/api/src/jobs/) normalizes listings and checks source IDs, URLs and company/title combinations for duplicates.
3. The [ranking worker](../apps/api/src/ranking/queue/) processes queued jobs and backfills missing scores. Jobs and scores persist in PostgreSQL. In-process queue state, including retries, is lost on restart.
4. Baseline scoring uses deterministic rules. Model ranking uses the [LLM harness](../apps/api/src/ranking/harness/) for provider selection and structured responses. See [provider settings](configuration.md) before enabling external processing.

Use `ENABLED_JOB_SOURCES` for comma-separated source IDs and `MAX_CONCURRENT_SOURCES` to limit parallel searches. The worker defaults to batches of five every 60 seconds. Tune `RANKING_WORKER_BATCH_SIZE`, `RANKING_WORKER_INTERVAL_MS` and `RANKING_MAX_RETRIES` or disable background processing with `RANKING_WORKER_ENABLED=false`.

## Diagnostics

Use the request trace ID to correlate HTTP and worker logs. Inspect container output with `docker compose logs api`. Set `LOG_FILE_PATH` to an absolute path under `/app/logs` to write structured logs to the mounted host directory. Review logs for personal information before sharing.

## Public job boards

The API worker runs while the API is online. It reads the latest dated [MIT-licensed public job list](https://github.com/gubidonius/ats-job-boards-reference) and the last 12 Hacker News hiring threads on first run. Daily checks read the latest list and current thread. Arbeitnow, Remotive and Hacker News also contribute board links during searches. Only enabled providers are collected. Existing installations with an explicit source list should include `greenhouse,lever,ashby` in `ENABLED_JOB_SOURCES` and apply the PostgreSQL migration.

The worker claims up to 30 due boards per pass. It uses public provider APIs without credentials. Successful refreshes replace a board's cached postings atomically. Active boards refresh every 12 hours and empty boards weekly. Errors retry after an hour. Three HTTP 404 responses without a successful refresh retire a board until its next monthly check. Database leases prevent concurrent refreshes.

Search reads up to 150 recent postings per provider matching all words of any target title. Snapshots older than 48 hours are excluded. Existing saved and tracked jobs are retained. These three sources use local baseline ranking. Board and feed errors are recorded in `JobBoard.lastError` and `BoardDiscoveryRun.lastError`.
