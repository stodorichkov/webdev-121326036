// Entry point: checks the environment, builds the services (src/compose.js) and serves them over HTTP.
// The server listens even while the database is down, so /health can say so (503) instead of the
// host seeing a crash loop; the migrations are retried until the database answers.
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { openServices } from './compose.js';
import { createApp } from './http/app.js';

let services;
try {
  services = openServices(process.env);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const handler = createApp({
  ...services,
  publicDir: fileURLToPath(new URL('../public/', import.meta.url)),
  secureCookies: services.config.publicBaseUrl.startsWith('https://'),
  trustProxy: services.config.trustProxy === true,
});

createServer(handler).listen(services.config.port, () => console.log(`ClubSeats listening on port ${services.config.port}`));

for (let attempt = 1; ; attempt++) {
  try {
    await services.prepare();
    console.log('database ready: migrations applied');
    break;
  } catch (err) {
    console.error(`database not ready (attempt ${attempt}): ${err.message || err.code}; retrying in 5 s`);
    await sleep(5000);
  }
}
