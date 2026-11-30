// Entry point: builds the services (src/compose.js) and serves them over HTTP.
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { openServices } from './compose.js';
import { createApp } from './http/app.js';

const port = Number(process.env.PORT ?? 3000);

const handler = createApp({
  ...openServices(process.env),
  publicDir: fileURLToPath(new URL('../public/', import.meta.url)),
  secureCookies: (process.env.PUBLIC_BASE_URL ?? '').startsWith('https://'),
});

createServer(handler).listen(port, () => console.log(`ClubSeats listening on http://localhost:${port}`));
