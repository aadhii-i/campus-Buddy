# Campus Buddy staging

Use an isolated staging database and synthetic accounts for the placement publishing milestone. This configuration serves the Vite build and Express API from a single Render web service. The existing `render.yaml` describes the separate AI service.

## Before connecting a database

Revoke or rotate the MongoDB credential previously tracked in `mongo/url` through the database provider. The file has been removed from the current tree. Treat earlier copies and commits as exposed. Use a new database user scoped to the staging database, and add its connection string through Render's environment settings.

## Render web service

Create a separate Node web service connected to the milestone branch. Use the repository root as the service root.

| Setting | Value |
| --- | --- |
| Build command | `npm ci --include=dev && npm --prefix client ci --include=dev && PUPPETEER_SKIP_DOWNLOAD=true npm --prefix server ci --include=dev && npm run build` |
| Start command | `npm --prefix server start` |
| Health check path | `/ready` |
| `NODE_VERSION` | `24.22.3` |
| `NODE_ENV` | `production` |
| `VITE_API_URL` | `/api` |
| `FRONTEND_URL` | Exact staging service origin, including HTTPS |
| `MONGODB_URI` | Rotated staging-only connection string, with the staging database in the URI |
| `JWT_SECRET` and `JWT_REFRESH_SECRET` | Two independently generated secrets |
| `AI_SERVICE_URL` | Private FastAPI URL when a separate staging AI service is available |

## Verify a release

1. Open `/ready` and check that it returns `200` with `{"status":"ready"}`.
2. Register synthetic staff and student accounts through the normal app. In the staging database, grant the intended staff account the `moderator` role by its exact email. Keep the student account's default role.
3. Sign in as staff and publish an opportunity with an HTTPS application link. Refresh the placement board and confirm the original role, description, requirements, and deadline persist.
4. Sign in as the student. Confirm the publish control is absent, the application link opens, and **Resume Coach** shows the selected opportunity's description. The current analysis uses the selected target role's standard rubric.
5. Verify the GitHub workflow passes. For local checks, run `npm --prefix client run lint`, `npm --prefix server test -- --runInBand`, and `VITE_API_URL=/api npm run build`. The test suite creates and drops a uniquely named test database. It defaults to local MongoDB and accepts `TEST_MONGODB_URI` for a dedicated test instance.
