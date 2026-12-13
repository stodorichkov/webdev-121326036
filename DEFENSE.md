# Defence notes

## What it does

ClubSeats is for a student club: organizers publish events with a limited number of places, and members see the upcoming events of their clubs and sign up or cancel. The demo: sign in as a member, sign up for the last place of an event, show a second member being refused with "This event is full", then sign in as the organizer and see who is coming.

## The three files I will open

1. `src/services/registrations.js` enforces the rules of the main feature: a member of the club only, not past, not twice, not over capacity. Every rule throws a `ServiceError` with a sentence, and the same function serves HTTP and MCP.
2. `src/http/app.js` is the boundary between layers. A route reads the request, calls one service, and maps `ServiceError.kind` to a status (400/401/403/404/409/429). It holds no SQL and no rule.
3. `src/data/migrations/pg/002_registration_capacity.sql` is the trigger that refuses a registration past capacity inside PostgreSQL, with `FOR UPDATE` on the event row. Two people taking the last place at the same moment cannot both get it. The reviewer's project had exactly that bug: six people joined a group of two.

## Decisions I can defend

- **Stack.** I use Node 22 with no framework: `node:http`, one runtime dependency (`pg`), and plain HTML/CSS/ES modules with no build step. I rejected Express and React. The app has a dozen routes and four screens, and every extra dependency is code I would have to explain. If the UI grew to many screens with shared state, I would change my mind.
- **Where the rules live.** Every rule is in `src/services/`, and a service takes plain objects and a `user`. I rejected checks in the route handlers, because the MCP server would then need a second copy of them. The coverage gate requires 100% of `src/services/**` for that reason.
- **Authentication and authorization.** Sessions are random 32-byte tokens in an HttpOnly, SameSite=Lax cookie, and the database stores only their HMAC with `SESSION_SECRET`. Passwords use scrypt with a per-user salt. Authorization is checked per action in the service (organizer of this club, member of this club, your own registration). Since the peer review (R3), sign-in and sign-up are limited to 10 per address per 15 minutes. I rejected JWTs, because a server-side session can be deleted on sign-out.
- **The model, and why that one.** I use Gemini `gemini-3.5-flash-lite` through the REST API (`gemini-2.5-flash` until Google closed it to new users), because it has a free tier and a key from AI Studio. It is named only in `src/providers/gemini.js`. The call has an 8 s timeout and a deterministic fallback. The prompt carries event data only (title, time, place, notes), no names or e-mails. Date and place shown to the user come from the form, not from the model. A cheaper or newer model only needs a different `MODEL_NAME`.
- **What the MCP server exposes, and what it deliberately does not.** It exposes four project tools: list upcoming events, register, cancel, and list registrations (organizers only). `find_lecture` is left over from Exercise 1 and reads only the course's lecture list. Each tool calls the same service function as the API, as the user behind `MCP_TOKEN`. It has no tool that writes events, no tool that touches SQL, and no way to act as another user. The reviewer's MCP server took the user id as an argument, and that is the mistake I avoided.
- **The database shape.** `users`, `sessions`, `clubs`, `memberships(user, club, role)`, `events`, `registrations(user, event)` unique per pair, and `identities` for Google. Capacity is enforced twice: by the service for a readable message, and by the trigger as the guarantee. Migrations are numbered files that never change once committed.

## How I know it works

- `npm test`: 95 tests on an in-process PostgreSQL (PGlite), all passing. Every acceptance criterion AC-1 … AC-20 in `SPEC.md` has a test naming it, and `node checks/ex5.mjs` checks that this survived the fixes.
- `test/migrations.test.js` "AC-20" inserts past capacity without the service and shows that the database refuses it. `test/registrations.test.js` "AC-6 AC-15 when the database refuses a racing insert" shows the user still gets the same sentence.
- Each peer finding that was a real bug (R1-R3) has a test that failed first and a fix after it, as `test(Rn)` and `fix(Rn)` commits.
- Coverage is 100% lines/branches/functions in `src/services/**` and 99.8% lines overall. Coverage shows the code ran, not that the assertions are right. The tests are evidence only because each one checks a visible result: a status, a message, a row count.
- By hand I checked the Docker image from a clean checkout (`/health` 200, then 503 when the database stopped with `docker pause`) and the 401/403/404/400 answers with curl.

## What is wrong with it

1. The rate limit is in memory: it resets on restart and only works for one instance. On Render it depends on `TRUST_PROXY=true` and on which `X-Forwarded-For` entry Render adds, which I have not verified on the live site yet.
2. Clubs and organizers exist only through the seed, so a fresh production database needs `SEED_DEMO=true` with a `DEMO_PASSWORD`.
3. The UI was checked in a headless browser against the local app only: responsive layout, keyboard flow, the four states and the model states, with screenshots in `docs/screenshots/`. It has not been checked on the deployed site, on a real phone, or with a screen reader. Layout shift is 0.042, small but not zero.
4. Gemini and Google sign-in were tested only with fake clients. The real APIs have not been called with real keys.
5. Expired sessions are deleted only when someone presents them.

## The thing in this repository I did not write and cannot explain

`mcp-server/server.js`. Exercise 1 said the protocol code is written by hand, and an agent wrote it because I asked for everything at once (AGENT_LOG, 2026-11-30). Before the defence I will go through it line by line: the JSON-RPC framing on stdin/stdout, `initialize` and `tools/list`, how a tool call turns `MCP_TOKEN` into a user, and why an unknown method is -32601 but a failing tool is a normal result with `isError`.
