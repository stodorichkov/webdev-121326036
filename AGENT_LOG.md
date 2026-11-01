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

