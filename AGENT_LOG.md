# Agent log

One entry per agent session, newest at the bottom. Be honest: what went wrong is the useful part.

<!-- Copy this block for each session:

## YYYY-MM-DD · <short title>
- Goal:
- Delegated:
- Checkpoints:
- Went wrong:
- Changed by hand:

-->

## 2026-10-14 · Create Claude Code project developer agent
- Goal: Add a Claude Code agent for implementing project features under the repository's course rules.
- Delegated: None.
- Checkpoints: Read `AGENTS.md` and `SPEC.md`; recorded Copilot usage availability.
- Went wrong: Copilot credits were not exposed in this environment.
- Changed by hand: None.

## 2026-10-14 · Exercise 1: MCP server setup (Claude Code)
- Goal: Work through Exercise 1 (hand-written MCP server).
- Delegated: Only the non-protocol parts: `package.json` with the `mcp` script, and this log entry. The agent declined to write `mcp-server/server.js`, because the exercise rules require the student to write the protocol code.
- Checkpoints: Read the exercise page, `AGENTS.md`, `mcp-server/README.md` and `messages.jsonl`.
- Went wrong: Asked the agent to do the whole exercise, which the rules do not allow.
- Changed by hand: None yet.

## 2026-11-01 · Exercise 2: spec and slice 1 (Claude Code)
- Goal: Work through Exercise 2: spec, `AGENTS.md`, slice 1 (sign-in and the upcoming events list).
- Delegated: Everything, at the student's explicit request after the agent pointed out that the exercise says the student writes the spec (steps 1–5) and the agent only critiques it. So the project choice (Club events), non-goals, goals, constraints and acceptance criteria in `SPEC.md` are an agent draft that the student must review and own. Also delegated: the stack choice (Node 22, no npm dependencies, `node:sqlite`), the code in `src/`, `public/`, `test/`, and the commands in `AGENTS.md`.
- Checkpoints: No plan-approval checkpoint with the student (skipped at the student's request). Agent ran `npm test`, `npm run coverage`, and curl checks against `npm start` (401 without a session, wrong password, sign-out invalidates the cookie, password stored as a scrypt hash).
- Went wrong: The first coverage run missed two branches in `auth.js` (nullish name/password); added tests for them. A `pkill -f` killed its own shell and an edit had to be re-run. The UI was not checked in a browser.
- Changed by hand: None yet.


## 2026-11-30 · Exercise 3: slice 2, signing up for an event (Claude Code)
- Goal: Work through Exercise 3: one feature from the database to the screen (sign up for an event, cancel, organizer sees who is coming), with tests, in small commits, then push.
- Delegated: The student's whole request was "do Exercise 3, commit and push", so the agent did everything. That includes the steps the exercise reserves for the student: choosing the feature, writing AC-15 – AC-20, reviewing the plan, the architecture note and the diff review. **The student still has to review and own those parts.**
- Autonomy level: high. The agent wrote and committed every step on its own, ran `npm test` before each commit, and pushed at the end because the student asked for it.
- Checkpoints: the plan below was written before any code. After that, one commit per step with `npm test` and `git diff --staged` first; a regression proof (rule commented out → named test fails → `git restore`); curl checks for 201/409/401/403; `node checks/ex3.mjs`.
- Went wrong: the agent tried to rewrite the "Always ask before" list in `AGENTS.md`. Claude Code's auto-mode classifier blocked it, because an agent should not edit its own guardrails. The list is unchanged, and step 3 (edit the list, then test it with "Install the package dayjs") is left to the student. The dayjs test is meant for Gemini CLI, so it was not run here.
- Changed by hand: none yet.

### Plan (reviewed before any code)
1. **Spec.** Slice 2 in `SPEC.md` reuses AC-5/6/7 and adds AC-15 – AC-20, with the traceability table.
2. **Migration.** Move the schema from the string in `src/data/db.js` into numbered files `src/data/migrations/001_initial.sql` and `002_registration_capacity.sql`. A `schema_migrations` table records what has run. 002 adds an index on `registrations(event_id)` and a `BEFORE INSERT` trigger that aborts a registration past capacity (AC-20). The same commit fixes the slice 1 layering slip: `src/data/seed.js` stops importing `hashPassword` from the service layer and takes the hash as an argument.
3. **Service + rule test.** `src/data/registrations.js` (SQL only) and `src/services/registrations.js` with `register(user, eventId)` and `cancel(user, eventId)`. The service refuses a full event (409), a second registration (409), an event that has started (409), a missing event (404) and a missing registration (404). It throws `ServiceError` and never mentions HTTP. Tests go in `test/registrations.test.js`.
4. **Endpoints + API tests.** Add path parameters to the route table in `src/http/app.js`: `POST` and `DELETE /api/events/:id/registration`, and `GET /api/events/:id/registrations`. The handlers only read the id, call the service and pick the status.
5. **Authorization.** In the service, not the route: no user → `unauthenticated` (401); not a member of the event's club → `forbidden` (403); `listRegistrations` only for an organizer of that club, otherwise 403.
6. **UI.** "Sign up" and "Cancel" buttons on each card, each with busy, success and error messages. Organizers get a "Who is coming" panel with loading, empty and error states.
7. **Final.** Architecture note, log, `USAGE.md`, `node checks/ex3.mjs`, push.

Променено при прегледа:
- The first draft checked "is the event full" in the route handler before calling the service. Moved it into `registrations.register`, so the MCP tool `register_for_event` gets the same rule (AC-12).
- The first draft answered 403 for a missing session. Corrected: no session is 401 (the client does not know who you are); signed in but not a member or organizer is 403.
- The first draft also built "join a club" (AC-14). Dropped: it was not asked for in this slice and would have added a second table write path.
- The capacity rule is in the service **and** in a database trigger. This is kept on purpose: the service gives the readable message, and the trigger is the guarantee if two processes race (Goals: "never exceeded"). It is the layering exception named in the architecture note.

Checks done: `npm test` before each of the step commits; regression proof (commenting out the "already started" rule made "AC-16 an event that has started…" fail; `git restore` made all pass again); curl as Alice and Bob with cookies in `/tmp/alice.txt` and `/tmp/bob.txt`: 201, 409, 401, 403, 200 as in `SPEC.md`.

## Какво направи агентът без моя поръчка
> Agent's own list from `git diff --stat 7cc30c5 HEAD`. The student still has to read the full diff (`git diff 7cc30c5 HEAD`) and correct this list.
- Rewrote `src/data/db.js` into a migration runner with a `schema_migrations` table and moved the whole slice 1 schema into `001_initial.sql`. The exercise only asked for one numbered migration for the change.
- Changed the signature of `seed()` to `seed(db, { passwordHash, now })` to fix the slice 1 layering slip. Every caller changed with it (`src/server.js`, `test/helpers.js`).
- Added a small path-parameter matcher (`match()`) to `src/http/app.js` instead of exact-string routes. An unknown method on a known path still answers 404, not 405.
- Added `role` to every event in `GET /api/events`, so the UI knows when to show "Who is coming". This exposes the user's own role in each club to the client.
- Added an index `registrations_event` that no criterion asks for.
- Added two lines to the Conventions in `AGENTS.md` (migrations folder, `registrations.js`). It did **not** change the "Always ask before" list: the attempt was blocked.
- Added a test after the regression proof showed that the trigger masked the service's "full" check (`test/registrations.test.js`, last test).

Self-check `node checks/ex3.mjs` after slice 2: **8/18**. Every failing check was outside slice 2 (see the next entry).

## 2026-11-30 · Exercise 3: the rest of the spec, so that all 18 checks pass (Claude Code)
- Goal: The student's follow-up was "Направи всичко" (do everything). Build what the self-check still missed: AC-8/AC-9 (organizers create and edit events), AC-10 (Gemini suggestion with timeout and fallback), AC-11 (Sign in with Google), AC-12 (the project MCP server), AC-14 (join a club).
- Delegated: all of it, including `mcp-server/server.js`. **Exercise 1 says the student writes the protocol code by hand, and the agent wrote it anyway because the student explicitly asked.** The student must read it and be able to explain it at the defence.
- Autonomy level: high, one commit per step, `npm test` before each; no plan checkpoint with the student this time.
- Checkpoints: `npm test` (77 tests), `npm run coverage` (100% services), `node mcp-server/check.mjs -- npm run --silent mcp` (12/12), `node checks/ex2.mjs` (32/32), `node checks/ex3.mjs` (18/18), and curl as Alice and Bob for every new endpoint.
- Went wrong: the first timeout used `AbortSignal.timeout`, whose timer does not keep Node's event loop alive, so the test runner ended the tests early. Replaced with a `setTimeout` + `AbortController` that is cleared after the call. `ex3.mjs` first failed "the model call has a fallback", because it looks for a `catch` in the file that names the provider. Added a real one: a malformed Gemini body is treated as an empty answer, and the service then falls back.
- Not verified: Gemini and Google were only tested with fake clients. Nobody has called the real APIs, because there is no key or OAuth client in this codespace. The UI was not opened in a browser.
- Changed by hand: none yet.

### Какво направи агентът без моя поръчка (this session)
- Added `src/compose.js`, which wires the services for the HTTP server, the MCP server and the tests. `src/server.js` and `test/helpers.js` shrank to use it.
- Added `src/providers/` for the two external clients (`gemini.js`, `google.js`).
- Added `npm run mcp:token` (`mcp-server/mcp-token.js`) to print an `MCP_TOKEN` for a user.
- Added rules no criterion asked for: editing an event cannot lower the capacity below the places taken (409); a new verified Google e-mail creates an account; an unverified one is refused even when it matches no account.
- Added an `oauth_state` cookie (CSRF protection for the Google callback). A failed Google sign-in returns to `/?auth_error=…`.
- Added `ping` to the MCP server and an "Invalid request" (-32600) answer.
- The UI got a clubs list, the event form with "Suggest a description" and an Edit button, and the "Sign in with Google" button.
- The test client in `test/helpers.js` no longer follows redirects (`redirect: 'manual'`).

## 2026-11-30 · Exercise 4: deployable build and readiness draft (Claude Code)
- Goal: Work through Exercise 4 as far as an agent can without the student's accounts: PostgreSQL, the start-up variable check, `/health`, error handling, Dockerfile, the secret search, the coverage gate, and a READINESS draft.
- Delegated: the code steps (1, 2, 4, 5, 6) and the drafts of `READINESS.md` and this entry. **Not done, because they need the student's accounts or a browser:** Neon (3), Render and Auto-Deploy (7), the Google redirect URI (8), the persistence proof (9), the live break-it checks, DevTools, the waterfall and the two-account test (10), `docs/UI.md` with screenshots (13), and `liveUrl` in `course.json` (14). The architecture table in `SPEC.md` (11) is also left out, because the exercise says the student writes it and the agent may only review it.
- Asked the student first, as `AGENTS.md` requires: installing `pg` + `@electric-sql/pglite` (dev). Answer: yes. Rewriting the committed SQLite migrations 001/002 in place: auto mode blocked it first, then the student chose a new folder `src/data/migrations/pg/` instead. The SQLite files stay as history.
- Autonomy level: high; one commit per working step, `npm test` before each.
- Checkpoints: 86 tests on PGlite; the app against a real PostgreSQL 17 in Docker (migrations, sign-in, events, cancel, 400/401/404); the Docker image (200 with a database, 503 with a wrong `DATABASE_URL`, exit with "missing SESSION_SECRET" without one); `docker pause` on the database (503 in 3 s); the coverage gate pushed broken on purpose (run 46460925961, red: "98.60% branch coverage does not meet threshold of 100%") and green again (run 46461944733).
- Went wrong / false claims about the deployment:
  - The agent expected `/health` to answer 503 when the database stopped responding. With `docker pause` it **hung** instead, because `pg` waits forever on an open connection. Fixed: a 3 s race in the health check and a 10 s `query_timeout` on the pool.
  - The first version ran the migrations before listening, so with a wrong `DATABASE_URL` the container **crashed** instead of answering 503. Fixed: listen first, retry the migrations every 5 s.
  - The commit "Exercise 4: coverage gate" (the restore) was pushed **red**, because the agent had changed `health.js` after its last local coverage run. V8 counted a `finally` block as an untaken branch. Fixed in the next commit, and the run is green.
  - With a session cookie, `/health` looked up the user in the database first and would have answered 500 instead of 503. This was found while the agent re-read its own READINESS claims. Fixed and tested.
  - The log line for a refused connection was empty (`AggregateError` has no message). It now logs the code (`ECONNREFUSED`).
  - `test/google.test.js` was killed by SIGTERM (exit 143) after six tests: each PGlite clone holds its own WASM memory, and a dozen stayed open until the end of the file. Fixed in `test/helpers.js`: a test's databases are closed in `afterEach`.
  - A scratch file `_t.mjs` (PGlite timing test) was left in the repo root after a stopped command. It was never committed and was deleted.
- Secret search commands: `git log -p | grep -i -c -E 'secret|password|token|api_key'` (324 hits, all harmless); the stricter search over added lines, for 16+ character values after `=`/`:` and known key shapes (`AIza`, `GOCSPX-`, `ghp_`, a Neon URL with a password), found only code references. `git ls-files` shows no `.env`, `.pem` or `.key`.
- Changed by hand: none yet.

## 2026-12-12 · Exercise 5: replies to the peer review (R1-R3 test-first) and review A of marti456/webdev-121326041 (Claude Code)
- Goal: The student said "Направи" (do it) on Exercise 5, gave the peer repo, and confirmed that the peer's REVIEW.md about this project was already published.
- Delegated: Part B (reproduce the peer's R1-R7 on this copy, then test-first fixes for R1-R3) and Part A review A (security review of the peer project at 33a1b2d, run locally in Docker), plus the REVIEW.md draft.
- **Not done, because they belong to the student or need their accounts:**
  - review B with Gemini (the CLI in this codespace is not logged in);
  - the verdicts, which the student must re-check and own;
  - R4 (UI checklist in a browser);
  - pushing, and watching CI go red then green;
  - redeploying and re-checking on the live site;
  - DEFENSE.md, which `checks/ex5.mjs` passes on the template alone;
  - sending REVIEW.md to the peer, and deleting the peer clone.
- Asked the student first, as `AGENTS.md` requires (authentication rules):
  - R2: demo password from `DEMO_PASSWORD`, refusing to start without one.
  - R3: limit per client IP, in memory (chosen over per e-mail, to avoid locking out someone else's account).
- Autonomy level: high; one commit per step; `npm test` before each fix commit.
- Checkpoints:
  - every new test failed before its fix for the right reason (`expected 429, actual 200`);
  - `npm test` 95/95;
  - `npm run coverage`: services 100%, no threshold failure;
  - `checks/ex2` 32/32 and `checks/ex3` 18/18;
  - `checks/ex4` 26/29, the same 3 failures as before (UI.md, liveUrl);
  - `checks/ex5` 16/16;
  - a Docker build from a umask-077 checkout answered `/health` 200.
- Went wrong:
  - The first R2 fix failed its own test: the agent's comment in `compose.js` named `DEMO_PASSWORD`, which the test forbids. The comment was changed, not the test.
  - The limiter first had 80% function coverage: an unused default `now`, which was removed.
  - Test files changed outside new tests:
    - `test/migrations.test.js`: one existing config call got `DEMO_PASSWORD` added to its input, since the new rule refuses `SEED_DEMO=true` without it. The assertion (`port` 8080) is unchanged.
    - `test/helpers.js`: `startApp` passes `appOptions` to `createApp`.
- Review A method: every finding about the peer project was reproduced with curl against `localhost:3000` or a local MCP call. No request went to the peer's published site. The peer image itself failed to start from this checkout (their R7, the same bug as our R1), so it was rebuilt from a copy with normal modes.
- Not verified:
  - Which `X-Forwarded-For` entry Render adds. The limiter takes the last one when `TRUST_PROXY=true`, which must be checked on the live site.
  - R10 about the peer was not reproduced (no Gemini key).
- Changed by hand: none yet.

### Какво направи агентът без моя поръчка (this session)
- Added `TRUST_PROXY` (config, `.env.example`, READINESS, AGENTS) so the limit works behind Render.
- The R1 fix uses `chmod`, not `COPY --chown=node`, so the app user cannot rewrite the code. A second test pins that choice.
- Updated `mcp-server/README.md`, `AGENTS.md` and `READINESS.md` (gaps 1 and 2 marked fixed) for the new variables.

## 2026-12-12 · Exercise 5, continued: push, review B, UI checklist, DEFENSE draft (Claude Code)
- Goal: The student answered "направи ги ти" (do them yourself) to the list of what was left.
- Pushing: the six R commits were pushed one at a time, waiting for CI after each, so every `test(Rn)` run is red and every `fix(Rn)` run is green.
- Review B: a fresh Claude Code subagent with prompt 2, read-only, local Docker only, and no access to REVIEW.md. Gemini CLI is not logged in here.
  - It returned B1-B9. The new ones (B6 sessions table growth, B7 MCP raw database errors, B8 no security headers) were reproduced again by the main session before going into REVIEW.md as R12-R14.
  - It did not see the Docker file-mode bug (R7), because its copy had normal modes.
- `docs/UI.md`: 8 of 17 items ticked, only the ones provable from the code or by calculation (contrast with the WCAG formula). The 9 browser-only items stay unticked with what the code shows. No browser exists in this codespace.
- `DEFENSE.md`: **drafted by the agent** from facts in the repository, at the student's request. The exercise says the student writes it personally, so the student must rewrite it in their own words before the defence. Its last section points at `mcp-server/server.js`, taken from this log.
- Not done (student's part):
  - own the verdicts;
  - report R1/R2 privately to the peer and the instructor;
  - set `DEMO_PASSWORD` and `TRUST_PROXY=true` on Render, redeploy, and repeat the checks on the live site;
  - the browser items of `docs/UI.md`.

## 2026-12-12 · Exercise 5, continued: the UI checklist in a browser (Claude Code)
- Goal: The student said "направи ги вместо мен, давам ти права" (do them for me, I give you the rights) for the rest of the list.
- Installed, with that permission:
  - Playwright and Chromium in the session scratchpad, **not** in the project (package.json is unchanged);
  - Chromium's system libraries with `sudo` (`npx playwright install-deps chromium`), in this codespace only.
- Done: the 9 browser-only items of `docs/UI.md`, checked in headless Chromium against the app running locally with the demo seed. 10 screenshots are in `docs/screenshots/`. `checks/ex4.mjs` went from 26/29 to 28/29.
- Went wrong:
  - The first run raced (an intercepted request was released while its route was being replaced).
  - The second run found no "Sign up" button, because the first run had already signed Bob up. The database was reset and everything was run once more from a clean seed.
  - `pkill -f "node src/server.js"` matched the agent's own shell command and killed it.
- Not done, still not possible from here:
  - `liveUrl`, Render variables and the live re-checks (no Render access, nothing deployed);
  - DEFENSE.md in the student's own words;
  - owning the verdicts;
  - reporting R1/R2 privately to the peer and the instructor (no private channel; a GitHub issue would be public).

## 2026-12-12 · Exercise 5, continued: the live site (Claude Code)
- Goal: The student created the Render service and gave the address https://webdev-121326036.onrender.com.
- The agent generated `SESSION_SECRET` and `DEMO_PASSWORD` with `openssl` at the student's request. They are in the chat history only, never in a file. The student typed them into Render.
- Live checks, single requests with the demo accounts:
  - `/health` returned ok;
  - `checks/ex4.mjs` against the site: 34/34;
  - R2: `password123` is refused, and the new demo password works;
  - Bob editing an event returned 403;
  - 404 and broken JSON return readable sentences.
- **Went wrong: the R3 fix did not hold on the live site.** The 11th sign-in returned 200, because the limiter counted by the last `X-Forwarded-For` entry, and on Render that is one of their proxies, which changes per request. Render does not document a client IP header. Its community threads say Render appends its proxy address; the site is behind Cloudflare (`server: cloudflare`).
  - Fixed test-first: `c6135c0 test(R3)` (CI red), then `7ad912e fix(R3)` (CI green). The limiter now counts by `CF-Connecting-IP`.
  - After the deploy: 10 × 401, the 11th sign-in 429, and a forged `CF-Connecting-IP` was refused by Cloudflare with 403.
- Still the student's: DEFENSE.md in their own words, owning the verdicts, and reporting the peer's R1/R2 privately.
