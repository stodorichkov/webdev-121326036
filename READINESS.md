# Readiness report: ClubSeats

> **Agent draft (Claude Code, 2026-11-30).** Everything below marked *How I checked* was run by the agent in the
> codespace (local PostgreSQL 17 in Docker, the Docker image, curl, CI). Nothing has been deployed yet: the Render
> service, the Neon database, the Google redirect URI and every check on the live site are **not done** and are
> marked "Not checked yet". The student fills those in after doing them, and rewrites this report as their own.

## 1. Live URL and how to verify it

**Not deployed yet.** `course.json` → `liveUrl` is empty until the Render service `webdev-121326036` exists.

Once it is live, verify with:
```bash
curl -s https://<render-url>/health          # {"status":"ok","db":"ok"}
node checks/ex4.mjs                           # uses liveUrl from course.json
```

What is verified locally:
- The image builds and serves: `docker build -t myapp .` printed `naming to docker.io/library/myapp:latest`; `docker run` against a local PostgreSQL gave `GET /health` → `HTTP/1.1 200 OK {"status":"ok","db":"ok"}` and the log line `database ready: migrations applied`.
  How I checked: the commands above, with `--network host` and `-e` flags instead of `--env-file .env` (no `.env` exists in the codespace).
- CI is green on the last push (`test`, `coverage`, `mcp`, `spec`; the `test` job also builds the Docker image).
  How I checked: `gh run view` on run 46461944733.

## 2. Environment variables

| Name | Purpose | Where the real value comes from | Secret |
|---|---|---|---|
| `PORT` | Port the server listens on (default 3000) | Set by Render; not entered by hand | No |
| `DATABASE_URL` | PostgreSQL connection string, with `?sslmode=require` | Neon console → Connect | **Yes** |
| `SESSION_SECRET` | HMAC key for the stored session-token hashes | `openssl rand -hex 32`, a new one per environment | **Yes** |
| `PUBLIC_BASE_URL` | Public address; builds the Google redirect URI, turns on `Secure` cookies when https | The Render URL | No |
| `SEED_DEMO` | `true` creates the demo clubs, events and users in an empty database | Chosen; see gap 2 | No |
| `TRUST_PROXY` | `true` behind Render's proxy: the sign-in limits count per `CF-Connecting-IP` (set by Cloudflare in front of Render) | Chosen | No |
| `DEMO_PASSWORD` | Password of the demo users; required with `SEED_DEMO=true` (8+ characters, not `password123`) | `openssl rand -base64 12` | **Yes** |
| `GOOGLE_CLIENT_ID` | Sign in with Google (off without it) | Google Cloud → Credentials | No |
| `GOOGLE_CLIENT_SECRET` | Sign in with Google | Google Cloud → Credentials | **Yes** |
| `GEMINI_API_KEY` | Description suggestion (fallback text without it) | aistudio.google.com | **Yes** |
| `MODEL_NAME` | Gemini model id, default `gemini-3.5-flash-lite` | Chosen | No |
| `MCP_TOKEN` | Session token the MCP server acts with (MCP server only, not the web app) | `npm run mcp:token -- <e-mail> <password>` | **Yes** |

Required: `DATABASE_URL`, `SESSION_SECRET`. The others are optional and switch their feature off.
How I checked: `SESSION_SECRET= DATABASE_URL=postgres://x npm start` exited at once with `missing SESSION_SECRET: see .env.example` (exit code 1). The same happens in the image: `docker run --rm -e SESSION_SECRET= -e DATABASE_URL=x myapp`. `test/migrations.test.js` "the start-up check names every missing required variable…" covers it.

## 3. What happens when things fail

- **Database unreachable at start.** The server still listens, the page loads, `/health` answers `503 Service Unavailable {"status":"error","db":"down"}`, and the log retries the migrations every 5 s (`database not ready (attempt 1): ECONNREFUSED; retrying in 5 s`). API calls that need data return the generic 500 sentence. The user sees the sign-in page and, after submitting, "Something went wrong on our side. Try again."
  How I checked: `docker run … -e DATABASE_URL=postgres://postgres:wrong@localhost:5999/nope myapp`, then `curl -i /health` and `curl /`.
- **Database hangs mid-run.** `/health` gives up after 3 s and answers 503. Every query has a 10 s client timeout (`query_timeout`).
  How I checked: `docker pause cs-pg`, then `curl -i /health` → 503 in 3019 ms; `docker unpause` → 200 again. Before this fix the request hung: see AGENT_LOG.
- **Nonsense input.** Broken JSON → `400 {"error":"Request body is not valid JSON"}`. An unknown path → `404 {"error":"There is nothing at this address."}`. A write without a cookie → `401 {"error":"Sign in to see events"}`. An unexpected error → `500 {"error":"Something went wrong on our side. Try again."}` with the details only in the server log.
  How I checked: curl against the local server; `test/http.test.js` (the tests "broken JSON is 400…" and "an unexpected error is a generic 500…").
- **Bad deploy and rollback.** Not checked yet: needs Render (Events → Rollback, timed).

## 4. Four states of one screen

Screen: **Upcoming events** (`public/app.js` `loadEvents()`).
- Loading: "Loading events…" in a `role="status"` paragraph.
- Empty: "There are no upcoming events in your clubs yet. Check back later, or ask an organizer to publish one."
- Error: the server's sentence, or "Cannot reach the server. Check your connection and try again." when offline.
- Success: the event cards; after "Sign up", the card redraws with "You are registered" and the new number of free places.

How I checked: in headless Chromium (Playwright) against the app running locally, 2026-12-12. A held-back `/api/events` for loading, a new account with no club for empty, the request aborted as offline for error, and "Sign up" for success. Screenshots are in `docs/screenshots/state-*.png`, listed in `docs/UI.md`. **Not checked yet on the live site.**

## 5. Request waterfall

**Not measured yet.** It needs DevTools on the live site (Disable cache, reload).
Expected from the code, to be confirmed: `index.html` → `style.css` and `app.js` in parallel → `GET /api/me` (waits for `app.js`) → `GET /api/events` and `GET /api/clubs` in parallel (wait for `/api/me`). That is three round-trips before the list paints.

## 6. Security basics checked

- **Secret search.** `git log -p | grep -i -E "secret|password|token|api_key"` gives 324 harmless hits (names, tests, docs). The stricter search for 16+ character values after `=` or `:`, and for known key shapes (`AIza…`, `GOCSPX-…`, `ghp_…`, a Neon URL with a password), found only code references such as `env.GOOGLE_CLIENT_SECRET` and test values like `clientSecret: 's'`. No `.env`, `.pem` or `.key` file is tracked.
  How I checked: the commands in AGENT_LOG, run over the whole history and the working tree.
- **HTTPS.** Not checked yet: Render provides it. Cookies get `Secure` when `PUBLIC_BASE_URL` starts with `https://`.
- **Cookie flags** on `sid`:
  - `HttpOnly`: page JavaScript cannot read the cookie, so an XSS cannot steal the session.
  - `SameSite=Lax`: the browser does not send the cookie on cross-site POST/PUT/DELETE, so another site cannot make a signed-in user write.
  - `Secure`: only over HTTPS, on the live site.
  How I checked: `test/http.test.js` "AC-1 sign-up over HTTP sets an HttpOnly session cookie…".
- **Session tokens** are random (32 bytes). The database stores only an HMAC of them keyed with `SESSION_SECRET`, so a leaked `sessions` table cannot be replayed.
- **Write endpoints and where each one is checked.** Each check is in the service; the route only maps the error.

| Endpoint | Signed in? (401) | Allowed? (403) / owner check |
|---|---|---|
| `POST /api/auth/signup`, `/signin` | public by design | — |
| `POST /api/auth/signout` | deletes only the caller's own session | — |
| `POST /api/events` | `events.create` → `signedIn` | `organizerOf(club)` |
| `PUT /api/events/:id` | `events.update` → `signedIn` | `organizerOf(event's club)` |
| `POST /api/events/suggestion` | `suggestions.suggest` | organizer of the club |
| `POST /api/clubs/:id/membership` | `clubs.join` → `signedIn` | anyone may join as `member` (by design) |
| `POST /api/events/:id/registration` | `registrations.register` → `eventFor` | member of the event's club |
| `DELETE /api/events/:id/registration` | `registrations.cancel` → `eventFor` | deletes only the caller's own row (`WHERE user_id = <caller>`) |

  Nothing can be deleted except your own registration and your own session. A second account trying to cancel someone else's registration only reaches its own (missing) row and gets 404.
  How I checked: `test/http.test.js` AC-8, AC-17, AC-18, AC-19 (403/401 cases). **Not checked yet on the live site** with two accounts.

## 7. Known gaps, ranked by risk

1. ~~**Demo accounts with a public password**~~ Fixed after the peer review (REVIEW.md R2): `SEED_DEMO=true` now needs `DEMO_PASSWORD`, and the app refuses to start without one.
2. ~~**No rate limit on sign-in or sign-up.**~~ Fixed after the peer review (REVIEW.md R3): 10 failed sign-ins and 10 sign-ups per client address in 15 minutes, then 429. Remaining gap: the counts live in memory (reset on restart, one instance only), and on Render `TRUST_PROXY=true` must be set, or every visitor shares the proxy's address. The first version counted by the last `X-Forwarded-For` entry. On the live site that is one of Render's proxies, which changes per request, so the limit never triggered. It now counts by `CF-Connecting-IP` (REVIEW.md, reply to R3).
3. **Clubs can only be created by the seed.** There is no screen for a club or an organizer, so an empty production database is unusable without `SEED_DEMO`. Next step: a club-creation endpoint for a first admin.
4. ~~**`gemini-2.5-flash` is deprecated.**~~ Fixed on 2026-12-13: a new AI Studio key got 404 "no longer available to new users", so the default is now `gemini-3.5-flash-lite`, the model Google names in that error. Remaining gap: the cost estimate below still uses the `gemini-2.5-flash` price; re-check it for Flash-Lite.
5. **UI checked locally, not on the live site.** All 17 items in `docs/UI.md` are ticked with evidence and screenshots from headless Chromium against the local app (REVIEW.md, reply to R4). Next step: repeat the four states and the keyboard flow on the deployed site.
6. **Single Render instance on the free plan.** It sleeps after inactivity, and the first request takes tens of seconds. Next step: accept for the course; a paid instance otherwise.
7. **Expired sessions are deleted only when someone uses them.** Unused expired rows stay in `sessions`. Next step: delete rows past `expires_at` on start-up or daily.

## 8. Model feature

- **What leaves the app.** On "Suggest a description", the server sends Google's Gemini API the title, start time, place and the organizer's notes for the event. It sends no user name, e-mail or registration. The prompt is never logged; a provider error is logged as its status code only.
  How I checked: `src/services/suggestions.js` `prompt()`; `test/suggestions.test.js` asserts the prompt does not contain the organizer's name.
- **Cost per request.** At the paid list price for `gemini-2.5-flash` ($0.30 per 1M input tokens, $2.50 per 1M output tokens including thinking; aistudio.google.com/docs/pricing, read on 2026-11-30): a prompt of about 150 input tokens plus up to about 650 output tokens (150 of text, up to 500 of thinking) is about $0.000045 + $0.0016 ≈ **$0.002 per suggestion**, or $2 per 1000. On the free tier it is $0.
- **When the provider is down.** The call has an 8 s timeout. On a timeout, a 429, a network error, a malformed or empty answer, an answer over 600 characters, or no `GEMINI_API_KEY` at all, the user gets a fallback text built from the form ("Puzzle night: 2026-12-05 at 18:00 UTC, Cafe. bring snacks"), labelled as the fallback. The form still saves.
  How I checked: without a key, `curl` to `POST /api/events/suggestion` returned `"source":"fallback"`. Tests with fake clients cover the timeout, 429, empty and too-long cases. **Not checked yet with a real key**: there is no `GEMINI_API_KEY` in the codespace.

## 9. MCP

- **Tools.** `find_lecture` (Exercise 1). Then for ClubSeats: `list_upcoming_events` and `register_for_event` (any member), `cancel_registration` (the member, own registration only), and `list_event_registrations` (organizers of the event's club only).
- **Who may call them.** The MCP server runs as the user whose session token is in `MCP_TOKEN`. Each tool calls the same service function as the HTTP route, so the token grants exactly what that user may do in the web app, for 7 days (the session lifetime), and nothing more. Without a valid token, every project tool answers "sign in".
  How I checked: `test/mcp.test.js` (AC-12, plus the "no token" test); `node mcp-server/check.mjs -- npm run --silent mcp` → 12/12.
- **Deployed?** No. The MCP server is a stdio process started by the agent on the developer's machine (`npm run mcp`), not a network service, so there is nothing to deploy on Render. To use it against production it needs the Neon `DATABASE_URL` and the same `SESSION_SECRET` as the live app, which means a production secret on a laptop. I chose not to do that.
