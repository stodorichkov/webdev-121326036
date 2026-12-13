# ClubSeats

<!-- Exercise 2. Write the non-goals first. Every acceptance criterion must be checkable in under a minute.
     Keep these headings exactly as they are: the self-checks look for them by name.
     The full target is on the course site under Resources → The course project. -->

ClubSeats lets a student club publish events with a limited number of places. Organizers create and
edit events; members browse upcoming events, sign up and cancel; when an event is full nobody else
can sign up.

## Project option
Club events

## Goals
- A member can see every upcoming event of the clubs they belong to, with the number of free places, and sign up or cancel in one click.
- An organizer can create and edit an event of their club and see who is registered for it.
- The capacity of an event is never exceeded, even when two members sign up for the last place at the same time.
- The same rules apply whether a request comes from the web UI, the REST API or the MCP server.

## Non-goals
- No payments, tickets or QR-code check-in at the door.
- No waiting list: when an event is full, sign-up is refused, nobody is queued.
- No e-mail or push notifications and no reminders.
- No recurring events: every event is created on its own.
- No chat, comments or file uploads on events.
- No native mobile app; the web UI is responsive instead.

## Constraints
- Runs on Node 22 with one runtime npm dependency, `pg` (built-in `node:http`, `node:crypto`, `node:test` for the rest).
- Relational database: PostgreSQL (Neon in production) behind the data layer in `src/data/`; the tests run on PGlite, the same PostgreSQL in-process.
- Passwords are never stored as readable text: they are hashed with scrypt and a per-user salt.
- Secrets (session secret, Google client secret, model API key) come only from environment variables or Codespaces secrets, never from a file in git.
- Every endpoint except sign-up, sign-in and the health check requires a signed-in user; authorization is checked in the service layer.

## The model feature
- Model: Google Gemini (`gemini-3.5-flash-lite`, text in, text out), called from the server with `GEMINI_API_KEY`.
- Input: the title, date, place and the organizer's short notes for an event the organizer is creating.
- Output: a suggested event description of at most 600 characters, shown in the form as a labelled suggestion that the organizer can edit or discard; nothing is saved until the organizer presses Save.
- When it fails: the call has an 8-second timeout. On timeout, a 429 rate limit, a network error or an empty/over-long answer, the server returns a deterministic fallback description built from the title, date and place, marked "fallback", and the form still works. The model's text is never trusted for facts: date, place and capacity are always taken from the form fields, not from the model.

## Auth
- Local: e-mail and password; the password is hashed with scrypt and a per-user random salt; a session is a random token in an HttpOnly, SameSite=Lax cookie, stored server-side and expiring after 7 days.
- Provider: Sign in with Google (OAuth 2.0 authorization-code flow, `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`).
- Linking: if Google returns a verified e-mail that matches an existing local account, the Google identity is linked to that same account (one row in `users`, one row in `identities` per provider); an unverified Google e-mail is never linked and the user is told to sign in with the password first.

## MCP tools
<!-- At least three tools your own MCP server exposes over this project's data.
     Each tool calls the same service functions the HTTP API calls, so the same rules apply.
     A description shorter than 20 characters is not a description. -->
| Tool | What it does | Who may call it |
| --- | --- | --- |
| list_upcoming_events | Lists upcoming events of the clubs the signed-in user belongs to, with date, place, capacity and free places | Any signed-in member |
| register_for_event | Signs the signed-in user up for one event by id; refused with a clear message when the event is full, past, or already joined | Any member of the event's club |
| cancel_registration | Cancels the signed-in user's own registration for one event by id, freeing the place | The member who registered |
| list_event_registrations | Lists the members registered for one event, for the organizer to see who is coming | Organizers of the event's club only |

## UI
Plain HTML, CSS and JavaScript served by the Node server (no build step), calling the REST API with `fetch`.
Screens: (1) sign in / sign up, (2) upcoming events list with free places and sign-up buttons,
(3) event detail with registrations (organizer view), (4) create/edit event form with the model suggestion.
Every screen handles loading, empty, error and success; the checklist is in `docs/UI.md`.

## Architecture
<!-- Exercise 3. One request traced through every layer, naming the file for each one,
     plus one place where your own code does not match this layering. -->
> Agent draft (Claude Code, 2026-11-30). The exercise asks the student to write this note; rewrite it in your own words and check every file name.

**One request: Bob presses "Sign up" on the Blitz tournament card.**
1. *Browser*: `public/app.js` `changeRegistration()` disables the button, shows "Signing up…" and sends `POST /api/events/1/registration` through `api()` with the `sid` cookie.
2. *Server entry*: `src/server.js` opens the database (`src/data/db.js` runs the migrations in `src/data/migrations/`), wires repositories → services → `createApp`, and hands the request to the handler.
3. *Route handler*: `src/http/app.js` `match()` picks `'POST /api/events/:id/registration'`, reads the cookie, gets the user from `auth.userForToken()` (`src/services/auth.js`) and calls `registrationService.register(ctx.user, ctx.params.id)`. It contains no rule; it only says "201 on success".
4. *Service*: `src/services/registrations.js` `register()` holds every rule: signed in (else `unauthenticated`), the event exists (`not_found`), the user is a member of its club (`forbidden`), it has not started, is not already joined, is not full (`conflict`).
5. *Data access*: `src/data/registrations.js` `findEventFor()` reads the event, places taken, membership role; `insert()` writes the row and translates a database refusal into `'full'` / `'duplicate'`.
6. *Database*: PostgreSQL table `registrations`; the trigger `registrations_capacity` from `src/data/migrations/pg/002_registration_capacity.sql` locks the event row and refuses a row past capacity.
7. *Back*: the service returns `{ message, event }`; `app.js` sends 201 JSON, or maps a `ServiceError.kind` to 400/401/403/404/409 with `{ error }`. `app.js` in the browser redraws the card with the new free places and shows the message (or the error) on it.

**The second front door.** The MCP tool `register_for_event` in `mcp-server/server.js` takes the user from `MCP_TOKEN`
through `auth.userForToken()` and calls the same `registrationService.register()`; a `ServiceError` becomes a tool result
with `isError: true` and the same message. Both servers build their services in `src/compose.js`.

**Where the code does not follow the layering.**
- *Fixed*: `src/data/seed.js` imported `hashPassword` from `src/services/auth.js` (data → service). It now receives the hash from `src/server.js` and `test/helpers.js`.
- *Kept*: the capacity rule lives twice, in the service and in the database trigger. The service check gives the readable message and covers the normal case; the trigger is the only thing that holds when two processes race for the last place (Goal: "never exceeded"). A test (`AC-6 the service refuses a full event itself…`) makes sure the service check does not silently rely on the trigger.

## Acceptance criteria
<!-- Every criterion carries an id. A test proves it by naming that id in its title, for example
     test('AC-3 a booking that overlaps another is refused with 409', ...).
     Say who acts, what they see, and what must be true in the database. -->
- [AC-1] A visitor who signs up with a new e-mail and a password of at least 8 characters is signed in and sees the events list; the `users` row stores a scrypt hash, never the password.
- [AC-2] A visitor who signs in with a wrong password sees "Wrong e-mail or password" and no session cookie is set.
- [AC-3] A request to `GET /api/events` without a valid session cookie gets 401 and no event data.
- [AC-4] A signed-in member sees only upcoming events (start time in the future) of clubs they belong to, sorted by start time, each with its free places.
- [AC-5] A member who signs up for an event with free places sees "You are registered", and exactly one new row appears in `registrations`.
- [AC-6] A member who signs up for an event with no free places sees "This event is full", and no new row appears in `registrations`.
- [AC-7] A member who cancels their own registration sees the free places grow by one, and their row is gone from `registrations`.
- [AC-8] A member who is not an organizer gets 403 when they try to create or edit an event, and no row in `events` changes.
- [AC-9] An organizer who creates an event with a title, start time, place and capacity of at least 1 sees it in the list of their club's members.
- [AC-10] An organizer who asks for a description suggestion while the model is down gets a fallback description marked "fallback" within 9 seconds, and the form still saves.
- [AC-11] A user who signs in with Google using a verified e-mail that already has a local account ends up in that same account, and `users` still holds one row for that e-mail.
- [AC-12] The MCP tool `register_for_event` refuses a full event with the same message as the HTTP API, and no row appears in `registrations`.

### Slice 1: sign-in and the upcoming events list
- [AC-1], [AC-2], [AC-3], [AC-4] above.
- [AC-13] A signed-in member who presses "Sign out" is returned to the sign-in screen, and a later `GET /api/events` with the old cookie gets 401.

### Added after slice 1
- [AC-14] A signed-in user sees the list of clubs and can join one as a member; the club's upcoming events then appear in their events list, and one row appears in `memberships` with role `member`.

### Slice 2: signing up for an event and cancelling
- [AC-5], [AC-6], [AC-7] above, over `POST /api/events/:id/registration` (sign-up answers 201; a full event answers 409 "This event is full") and `DELETE /api/events/:id/registration` (cancelling answers 200 with the new free places; cancelling a registration that does not exist answers 404).
- [AC-15] A member who signs up for an event they are already registered for gets 409 "You are already registered for this event", and `registrations` still holds one row for them.
- [AC-16] A member who signs up for or cancels a registration of an event that has already started gets 409 "This event has already started", and no row in `registrations` changes.
- [AC-17] A signed-in user who is not a member of the event's club gets 403 when they try to sign up, and no row appears in `registrations`.
- [AC-18] A request to any of the three registration endpoints without a valid session cookie gets 401, and no row in `registrations` changes.
- [AC-19] Through `GET /api/events/:id/registrations`, an organizer of the event's club sees the registered members (name, e-mail, time of sign-up) of that event; a member who is not an organizer of that club gets 403 and no names; an unknown event gets 404.
- [AC-20] The database itself refuses a registration past the capacity (trigger from migration `002_registration_capacity.sql`), so two sign-ups for the last place cannot both succeed even if they bypass the service.

## Traceability
<!-- Filled in from Exercise 3 onward: each AC id, and the test that names it. -->
| Criterion | Test |
| --- | --- |
| AC-1 | `test/services.test.js` "AC-1 sign-up stores a scrypt hash…"; `test/http.test.js` "AC-1 sign-up over HTTP…" |
| AC-2 | `test/services.test.js` "AC-2 a wrong password…"; `test/http.test.js` "AC-2 a wrong password is 401…" |
| AC-3 | `test/http.test.js` "AC-3 GET /api/events without a session cookie is 401…" |
| AC-4 | `test/services.test.js` "AC-4 a member sees only upcoming events…"; `test/http.test.js` "AC-4 a signed-in member…" |
| AC-13 | `test/services.test.js` and `test/http.test.js` "AC-13 …" |
| AC-5 | `test/registrations.test.js` "AC-5 …"; `test/http.test.js` "AC-5 …" |
| AC-6 | `test/registrations.test.js` "AC-6 …"; `test/http.test.js` "AC-6 …" |
| AC-7 | `test/registrations.test.js` "AC-7 …"; `test/http.test.js` "AC-7 …" |
| AC-15 | `test/registrations.test.js` "AC-15 …"; `test/http.test.js` "AC-15 …" |
| AC-16 | `test/registrations.test.js` "AC-16 …" |
| AC-17 | `test/registrations.test.js` "AC-17 …"; `test/http.test.js` "AC-17 …" |
| AC-18 | `test/registrations.test.js` "AC-18 …"; `test/http.test.js` "AC-18 …" |
| AC-19 | `test/registrations.test.js` "AC-19 …"; `test/http.test.js` "AC-19 …" |
| AC-20 | `test/migrations.test.js` "AC-20 …" |
| AC-8 | `test/events.test.js` "AC-8 …"; `test/http.test.js` "AC-8 a member gets 403 for POST /api/events…" |
| AC-9 | `test/events.test.js` "AC-9 …"; `test/http.test.js` "AC-9 POST /api/events by an organizer is 201…" |
| AC-10 | `test/suggestions.test.js` "AC-10 …" (fake model clients); `test/http.test.js` "AC-10 with the model down…" |
| AC-11 | `test/google.test.js` "AC-11 …" (fake Google provider) |
| AC-12 | `test/mcp.test.js` "AC-12 register_for_event refuses a full event with the same message as the HTTP API…" |
| AC-14 | `test/clubs.test.js` "AC-14 …"; `test/http.test.js` "AC-14 GET /api/clubs…" |

## Spec vs result
<!-- After the agent builds the slice: which criteria passed, which it missed or reinterpreted, and what you changed in this spec because of it. -->
Slice 1 built by Claude Code on 2026-11-01. Checked with `npm test` (19 tests) and by hand with curl against `npm start`.
**The student still has to repeat these checks in the browser through the Codespaces port and confirm or correct this note.**

- AC-1 passed: sign-up returns 201 with an HttpOnly cookie; `users.password_hash` is `scrypt$<salt>$<hash>` (checked with `sqlite3`).
- AC-2 passed: wrong password gives 401 "Wrong e-mail or password" and no `Set-Cookie`.
- AC-3 passed: `GET /api/events` with no cookie, a forged cookie, or a signed-out cookie gives 401.
- AC-4 passed: Bob sees only the two upcoming Chess Club events, sorted, with free places 15 and 0; the past event and the Hiking Club event are hidden.
- AC-13 passed: sign-out returns 204, clears the cookie and deletes the session row.
- Reinterpreted: AC-1 says the new user "sees the events list". They do, but it is always empty, because nothing in the spec let a user join a club. **Spec change:** added AC-14 (join a club).
- Missed: no browser check of the four UI states was done by the agent; `docs/UI.md` is still unticked.
- Layering slip, to fix in Exercise 3: `src/data/seed.js` imports `hashPassword` from the service layer.
- Constraint changed in practice: development uses SQLite through `DATABASE_PATH`, not the `DATABASE_URL` that `.env.example` shipped with; both are now listed.

Slice 2 built by Claude Code on 2026-11-30. Checked with `npm test` (44 tests), `npm run coverage` (100% of services) and curl against `npm start`.
- AC-5, AC-6, AC-7, AC-15 – AC-20 passed in tests and by curl (201 sign-up, 409 already registered, 401 without cookie, 403 for the Hiking Club event and for Bob asking who is coming, 200 for Alice).
- Reinterpreted: AC-7 did not say what cancelling a registration that does not exist returns; chosen 404 "You are not registered for this event" and written into slice 2.
- Found by the regression proof: with the service's "full" check commented out, the old tests still passed because the trigger answered the same message. Added a test that the service refuses before the insert.
- Missed: the UI was not checked in a real browser (no browser in the codespace); `docs/UI.md` is still unticked.

The rest of the spec built by Claude Code on 2026-11-30 (same session). Checked with `npm test` (77 tests), coverage, `node mcp-server/check.mjs` (12/12) and curl.
- AC-8, AC-9 passed: Alice creates an event (201), Bob gets 403 and no row changes; editing cannot drop the capacity below the places taken (409, an addition).
- AC-10 passed with fakes and by curl without a key: the fallback "Puzzle night: 2026-12-05 at 18:00 UTC, Cafe. bring snacks", marked `fallback`. **Never run against the real Gemini API** (no key in this codespace).
- AC-11 passed with a fake Google provider only. **Never run against real Google**: it needs `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` and the redirect URI `<PUBLIC_BASE_URL>/api/auth/google/callback` registered in Google Cloud.
- AC-12 passed: the MCP tool and `POST /api/events/:id/registration` return the same "This event is full".
- AC-14 passed: joining a club returns 201, joining again 409, and the club's events appear.
- Reinterpreted: AC-11 does not say what a new, verified Google e-mail does; chosen: it creates an account with no password. An unverified new e-mail is refused too, not only an unverified matching one.
