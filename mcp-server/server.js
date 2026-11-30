// The project's MCP server: JSON-RPC 2.0 over stdio, one message per line.
// Every project tool calls the same service function as the HTTP route, with the user behind MCP_TOKEN,
// so a tool may do exactly what that person may do in the web app. No tool touches the database.
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ServiceError } from '../src/services/errors.js';

const PROTOCOL = '2025-11-25';
const lectures = JSON.parse(readFileSync(new URL('./lectures.json', import.meta.url), 'utf8'));

const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
const toolError = (message) => ({ ...text(message), isError: true });
const eventIdSchema = {
  type: 'object',
  properties: { event_id: { type: 'integer', minimum: 1, description: 'The id of the event, as list_upcoming_events shows it' } },
  required: ['event_id'],
};

/** a handler for one parsed JSON-RPC message; returns the reply, or null for a notification */
export function createMcpHandler({ services, token }) {
  // looked up on every call, so an expired or signed-out session stops working at once
  const user = () => services.auth.userForToken(token);
  const as = async (fn) => fn(await user());

  const tools = {
    find_lecture: {
      description: 'Finds one lecture of the web development course by its number (1 to 10) and returns its title and topics.',
      inputSchema: { type: 'object', properties: { number: { type: 'integer', minimum: 1, maximum: 10, description: 'Lecture number, 1 to 10' } }, required: ['number'] },
      run: ({ number }) => {
        const lecture = lectures.find((l) => l.number === number);
        if (!lecture) return toolError(`There is no lecture ${number}. The course has lectures 1 to ${lectures.length}.`);
        return text(`Lecture ${lecture.number}: ${lecture.title}. Topics: ${lecture.topics}`);
      },
    },
    list_upcoming_events: {
      description: 'Lists the upcoming ClubSeats events of the clubs the signed-in user belongs to, with id, date, place, capacity and free places.',
      inputSchema: { type: 'object', properties: {} },
      run: async () => text(await as((u) => services.eventService.listUpcoming(u))),
    },
    register_for_event: {
      description: 'Signs the signed-in user up for one ClubSeats event by id. Refused with a clear message when the event is full, has started, or is already joined.',
      inputSchema: eventIdSchema,
      run: async ({ event_id: id }) => text(await as((u) => services.registrationService.register(u, id))),
    },
    cancel_registration: {
      description: "Cancels the signed-in user's own registration for one ClubSeats event by id, which frees the place for someone else.",
      inputSchema: eventIdSchema,
      run: async ({ event_id: id }) => text(await as((u) => services.registrationService.cancel(u, id))),
    },
    list_event_registrations: {
      description: 'Lists the members registered for one ClubSeats event (name, e-mail, time of sign-up). Only organizers of the event\'s club may call it.',
      inputSchema: eventIdSchema,
      run: async ({ event_id: id }) => text({ registrations: await as((u) => services.registrationService.listRegistrations(u, id)) }),
    },
  };

  const reply = (id, result) => ({ jsonrpc: '2.0', id, result });
  const fail = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

  return async function handle(message) {
    const { id, method, params } = message ?? {};
    const isNotification = id === undefined || id === null;
    if (message?.jsonrpc !== '2.0' || typeof method !== 'string') return isNotification ? null : fail(id, -32600, 'Invalid request');
    if (isNotification) return null;

    switch (method) {
      case 'initialize':
        return reply(id, { protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'clubseats', version: '1.0.0' } });
      case 'ping':
        return reply(id, {});
      case 'tools/list':
        return reply(id, { tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) });
      case 'tools/call': {
        const tool = Object.hasOwn(tools, params?.name ?? '') ? tools[params.name] : null;
        if (!tool) return fail(id, -32602, `Unknown tool: ${params?.name}`);
        try {
          return reply(id, await tool.run(params.arguments ?? {}));
        } catch (err) {
          // a refused rule is a tool result the model can read, not a protocol error
          if (err instanceof ServiceError) return reply(id, toolError(err.message));
          console.error(err);
          return reply(id, toolError('Something went wrong on the server. Try again.'));
        }
      }
      default:
        return fail(id, -32601, `Method not found: ${method}`);
    }
  };
}

/** stands in for the services when the database cannot be opened: every project tool answers why */
function unavailable(reason) {
  const fail = () => {
    throw new ServiceError('unavailable', `The ClubSeats database is not available: ${reason}`);
  };
  const any = new Proxy({}, { get: () => fail });
  return { auth: { userForToken: async () => null }, eventService: any, registrationService: any };
}

/** reads stdin line by line and writes one reply per request; logs only to stderr */
export function serve({ services, token, input = process.stdin, output = process.stdout }) {
  const handle = createMcpHandler({ services, token });
  const lines = createInterface({ input });
  // replies go out in the order the requests came in
  let queue = Promise.resolve();
  lines.on('line', (line) => {
    if (!line.trim()) return;
    queue = queue.then(async () => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      }
      const answer = await handle(message);
      if (answer) output.write(`${JSON.stringify(answer)}\n`);
    });
  });
  lines.done = () => new Promise((resolve) => lines.on('close', () => queue.then(resolve)));
  return lines;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { openServices } = await import('../src/compose.js');
  if (!process.env.MCP_TOKEN) console.error('MCP_TOKEN is not set: the ClubSeats tools will answer "sign in". Run: npm run mcp:token -- <e-mail> <password>');
  let services;
  try {
    services = openServices(process.env);
    await services.prepare();
  } catch (err) {
    // without a database the lecture tool still works and the project tools say why they cannot
    console.error(`ClubSeats data is not available (${err.message}); only find_lecture will work.`);
    services = unavailable(err.message);
  }
  const lines = serve({ services, token: process.env.MCP_TOKEN || null });
  lines.done().then(() => services.db?.close?.());
}
