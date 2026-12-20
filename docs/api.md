# API reference

The local API listens at http://localhost:3000. Compose disables Swagger by default. For local inspection set `ENABLE_SWAGGER_DOCS=true` in the root `.env` and run `docker compose up -d --wait`. Open [Swagger UI](http://localhost:3000/docs) or download the [OpenAPI JSON](http://localhost:3000/docs-json). Keep documentation access restricted on shared hosts.

After [development setup](../CONTRIBUTING.md), run `pnpm swagger:export` from the repository root to regenerate [swagger.json](swagger.json). Import that file in Postman or Insomnia. Use a bearer token for protected routes.

| Operation                     | Endpoint                                                |
| ----------------------------- | ------------------------------------------------------- |
| Check API and database health | `GET /health`                                           |
| Start a search                | `POST /search/run`                                      |
| Review search history         | `GET /search/runs`                                      |
| Browse results                | `GET /search/jobs`, `GET /search/jobs/:id`              |
| Inspect the ranking queue     | `GET /search/ranking/status`                            |
| Request batch processing      | `POST /search/ranking/process`                          |
| Read or update a profile      | `GET /profile`, `PUT /profile`                          |
| Manage work history           | `GET /profile/experiences`, `POST /profile/experiences` |
| List or upload documents      | `GET /documents`, `POST /documents/upload`              |
| Sync extracted text           | `POST /documents/sync/:id`                              |

Use the running API's schema for request bodies, permissions and the complete route list.
