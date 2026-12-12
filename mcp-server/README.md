# Exercise 1 · MCP server

Your hand-written MCP server lives in this folder. Write it in any language you like. The full task is on the exercise page; this file is the short version plus your notes.

## What is already here

| File | What it is |
|---|---|
| `lectures.json` | The course lectures. Your first tool reads this file. |
| `messages.jsonl` | The messages a client sends, in order, with what your server must answer. |
| `check.mjs` | The self-check. It starts your server, sends those messages and tells you what is wrong. |

## The two tools

1. **`find_lecture`**: everyone writes this one. Input: `number` (1 to 10). It returns the title and topics of that lecture from `lectures.json`. A number outside the range is not a crash and not a protocol error: it is a result with `isError: true` and a readable message.
2. **One of your own**: anything useful that reads local data. Give it a description a model can choose by. Every tool needs one: the self-check applies the same rule to all of them, because a description is the only thing a model reads when it decides what to call.

## Where this goes next

Do not throw this folder away after Exercise 1. From Exercise 3 it becomes **your project's own MCP server**: the same protocol loop, with the tools rewired from `lectures.json` to your real data. Its tools call exactly the same service functions your HTTP routes call, so a tool obeys the same rules an API request does, and it carries a user (the `MCP_TOKEN` in `.env.example`) so it may do what that person may do and no more.

That is the whole design, and it is one sentence: **one set of rules, two front doors.** An MCP tool that writes its own database query is a second way into your data with none of your rules on it, and Exercise 5 is very good at finding those.

Add an `mcp` script to `package.json` (`"mcp": "node mcp-server/server.js"`) so your agent, CI and the lecturer can all start the server the same way.

## Run the self-check

```bash
node mcp-server/check.mjs -- <your start command>
# for example
node mcp-server/check.mjs -- node mcp-server/server.js
node mcp-server/check.mjs -- python3 mcp-server/server.py
# once you have added the mcp script
node mcp-server/check.mjs -- npm run --silent mcp
```

It prints one line per check. Fix the failures yourself: the agent may explain a message or review your handler, but it must not write the protocol code for you.

## How to start it
<!-- The exact command, so the lecturer can run your server too. -->
```bash
npm run mcp:token -- bob@example.com "$DEMO_PASSWORD"   # prints MCP_TOKEN=... (a session of that user)
export MCP_TOKEN=...                                # or a Codespaces secret
npm run mcp                                         # JSON-RPC over stdio; DATABASE_URL and SESSION_SECRET as for npm start
                                                    # (without them only find_lecture works and the other tools say why)
node mcp-server/check.mjs -- npm run --silent mcp   # conformance self-check
```
Tools: `find_lecture` (Exercise 1) and the project tools from `SPEC.md` → MCP tools. Each project tool calls the
same service function as the HTTP route (`src/services/events.js`, `src/services/registrations.js`), wired in `src/compose.js`.

> Written by Claude Code on 2026-11-30 at the student's explicit request ("do everything"), although Exercise 1
> says the student writes the protocol code. The student must read `server.js` and be able to explain every branch.

## Session transcript
<!-- Paste one full session: initialize, the reply, tools/list, one good tools/call, one that fails. -->
As Bob (`MCP_TOKEN` from `npm run mcp:token -- bob@example.com "$DEMO_PASSWORD"`), tool list shortened:
```
→ {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"demo","version":"1"}}}
← {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-11-25","capabilities":{"tools":{}},"serverInfo":{"name":"clubseats","version":"1.0.0"}}}
→ {"jsonrpc":"2.0","method":"notifications/initialized"}
   (no reply)
→ {"jsonrpc":"2.0","id":2,"method":"tools/list"}
← {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"find_lecture",...},{"name":"list_upcoming_events",...},{"name":"register_for_event",...},{"name":"cancel_registration",...},{"name":"list_event_registrations",...}]}}
→ {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"register_for_event","arguments":{"event_id":1}}}
← {"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"{\n  \"message\": \"You are registered\",\n  \"event\": {\n    \"id\": 1,\n    \"freePlaces\": 14,\n    \"registered\": true\n  }\n}"}]}}
→ {"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"register_for_event","arguments":{"event_id":2}}}
← {"jsonrpc":"2.0","id":4,"result":{"content":[{"type":"text","text":"You are already registered for this event"}],"isError":true}}
```

## The description experiment
<!-- Three sentences: what you changed in the description, whether the model chose the tool differently, and why you think so. -->
