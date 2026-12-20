# Local development

Use Node 24, pnpm 9.15.4 and PostgreSQL. From the repository root:

```sh
source ~/.nvm/nvm.sh && nvm use 24
pnpm install --frozen-lockfile
pnpm build:types
docker compose up -d --wait postgres
```

For a fresh development database, create `apps/api/.env` with the following values. Compose exposes PostgreSQL on host port 5433. Adjust both URLs if you changed its credentials or port.

```dotenv
DATABASE_URL=postgresql://postgres:postgres@localhost:5433/next_opportunity
DIRECT_URL=postgresql://postgres:postgres@localhost:5433/next_opportunity
```

Avoid running the Compose API and web services alongside development servers on the same ports.

```sh
pnpm db:generate
pnpm db:migrate:deploy
pnpm dev:api
```

Run `pnpm dev:web` in a second Node 24 terminal. Open http://localhost:5173.
For extension development, run `pnpm package:extension -- --target=local` and follow the [extension instructions](README.md#optional-chrome-extension).

## Checks

```sh
pnpm typecheck
pnpm lint:check
pnpm format:check
pnpm test
pnpm test:e2e
```

Use an isolated test database for integration tests. See the [API guide](docs/api.md) to refresh the OpenAPI export.

## Add a job source

Implement `JobSourceConnector` in [connectors](apps/api/src/job-sources/connectors/). Register the class in [JobSourcesModule](apps/api/src/job-sources/job-sources.module.ts), add it to the factory dependencies and return it in the connector array. Include its source ID in `ENABLED_JOB_SOURCES`. Test normalization, duplicates and source failures.
