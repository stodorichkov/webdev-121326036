# Instructions for the agent

Read this file at the start of every session. Keep it short and correct; update it when the project changes.

## Project
ClubSeats: a student club publishes events with a limited number of places; members browse upcoming
events and sign up, organizers create and edit them. See `SPEC.md` for goals, non-goals and acceptance criteria.

## Commands
- Install: `npm install` (one runtime dependency, `pg`; one dev dependency, `@electric-sql/pglite` for the tests; Node 22.9+ for `--env-file-if-exists` and the coverage flags)
- Run: `npm start` (reads `.env` if present; needs `DATABASE_URL` and `SESSION_SECRET` or exits naming the missing one; listens on `PORT`, default 3000; set `TRUST_PROXY=true` behind Render so the sign-in limits see the client's address). With `SEED_DEMO=true` an empty database gets the demo users `alice@example.com` (organizer) and `bob@example.com` (member), with the password in `DEMO_PASSWORD` (required then, 8+ characters, not `password123`; the tests' PGlite databases still use `password123`)
- Migrations: run by the app on start (`migrate()` in `src/data/db.js`, files in `src/data/migrations/pg/`); retried every 5 s while the database is down
- Local PostgreSQL: `docker run -d --rm --name cs-pg -e POSTGRES_PASSWORD=devpass -e POSTGRES_DB=clubseats -p 5433:5432 postgres:17-alpine`, then `DATABASE_URL=postgres://postgres:devpass@localhost:5433/clubseats`
- Docker: `docker build -t myapp .` and `docker run --rm -it -p 3000:3000 --env-file .env myapp`
- Dev with reload: `npm run dev`
- Test: `npm test` (each test file migrates and seeds one in-process PGlite database and clones it per test; no server needed)
- Coverage: `npm run coverage` (100% of `src/services/**`, 80% of `src/**`)
- MCP server: `npm run mcp` (`mcp-server/server.js`, stdio); get a token with `npm run mcp:token -- <e-mail> <password>` and set it as `MCP_TOKEN`
- MCP conformance: `node mcp-server/check.mjs -- npm run --silent mcp`
- Spec check: `node checks/ex2.mjs`

## Conventions
- `src/data/` opens the database and holds every SQL statement (`db.js` connects and runs migrations, `users.js`, `events.js`, `registrations.js`, `seed.js`). Placeholders are `$1, $2…`; timestamps leave the layer as ISO strings.
- Schema changes are numbered PostgreSQL files in `src/data/migrations/pg/` (`001_initial.sql`, `002_…`); `schema_migrations` records which ran. Never edit a committed one: add the next number. The `.sql` files directly in `src/data/migrations/` are the SQLite history and are no longer run.
- `src/config.js` reads the environment; `src/compose.js` wires repositories → services for the HTTP server, the MCP server and the tests.
- `src/services/` holds every rule. A service takes plain objects and a `user`, and throws `ServiceError(kind, message)`; it never imports anything from `src/http/`.
- `src/http/app.js` is the route table: it reads the request, calls a service, and maps `ServiceError.kind` to a status (`invalid` 400, `unauthenticated` 401, `forbidden` 403, `not_found` 404, `conflict` 409). Errors reach the client as `{ "error": "<sentence a person can read>" }`; unexpected errors are logged and returned as a generic 500.
- `public/` is the UI: plain HTML, CSS and ES modules, no build step.
- `test/*.test.js` use `node:test`; services are tested with an in-memory database and a fixed clock, HTTP with a real server on a random port.
- ES modules everywhere (`"type": "module"`). No new npm dependency without asking.

## Layers
- Route handler: `src/http/app.js` · Service: `src/services/` · Data access: `src/data/` · Database: PostgreSQL (Neon in production, PGlite in tests)
Requests arrive two ways and both end in the same place:

- HTTP route handler → service → data access → database
- MCP tool → **the same service** → data access → database

A route handler reads the request and turns a result into a status code. A service holds the
rules and knows nothing about HTTP or about MCP. Only the data layer writes SQL. An MCP tool
that talks to the database directly is a second, unguarded way into your data: never add one.

## The model feature
A suggested event description (AC-10): `POST /api/events/suggestion` → `src/services/suggestions.js` (8 s timeout, checks, fallback) → `src/providers/gemini.js`. Without `GEMINI_API_KEY` the fallback is used.
- The provider is named in exactly one file: `src/providers/gemini.js`
- The key comes from an environment variable and is never committed or logged.
- Every call has a timeout and a deterministic fallback, so the app still works when the provider is down or rate-limited.
- The model's output is re-checked against real data before anything is saved or shown.
- Tests never call the provider: they pass in a fake client.

## The MCP server
Authenticates with `MCP_TOKEN`, a session token of one user.
- Lives in `mcp-server/`, grew out of Exercise 1.
- Every tool calls a service function; none touches the data layer or the database directly.
- It carries a user, and enforces exactly the same authorization rules as the HTTP API.
- Adding a tool means adding a row to the table in `SPEC.md` too.

## Tests and coverage
- Every acceptance criterion in `SPEC.md` has an id like `AC-3`, and a test whose title contains that id.
- The coverage gate runs in CI: 100% of the service layer, 80% overall.
- A test is evidence. Changing a test so the code passes destroys the evidence.

## Always ask before
- deleting files or folders
- editing a migration that has already run
- installing or removing dependencies
- pushing, tagging or changing CI
- anything that touches secrets or `.env`
- changing an authentication or authorization rule
- adding, renaming or removing an MCP tool
- changing a coverage threshold
- sending user data to a third-party model

## Never
- commit secrets, passwords, API keys or an OAuth client secret
- weaken or delete a test to make it pass
- lower a coverage threshold or switch off a CI job to make the build green
- add an MCP tool that reaches past the service layer
- log a prompt that contains somebody's personal data
