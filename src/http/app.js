// HTTP layer: reads requests, calls services, turns results into status codes. No SQL, no rules.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { ServiceError } from '../services/errors.js';

const COOKIE = 'sid';
const STATE_COOKIE = 'oauth_state';
const STATUS = { invalid: 400, unauthenticated: 401, forbidden: 403, not_found: 404, conflict: 409, rate_limited: 429 };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sessionCookie(token, expiresAt, secure, name = COOKIE) {
  const attrs = [`${name}=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (expiresAt) attrs.push(`Expires=${new Date(expiresAt).toUTCString()}`);
  else attrs.push('Max-Age=0');
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new ServiceError('invalid', 'Request body is too large');
  }
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new ServiceError('invalid', 'Request body is not valid JSON');
  }
}

/** the route whose pattern fits, with its :params; patterns are 'METHOD /path/:name' */
function match(routes, method, pathname) {
  const parts = pathname.split('/');
  for (const [key, route] of Object.entries(routes)) {
    const [m, pattern] = key.split(' ');
    const want = pattern.split('/');
    if (m !== method || want.length !== parts.length) continue;
    const params = {};
    if (want.every((w, i) => (w.startsWith(':') ? ((params[w.slice(1)] = parts[i]), true) : w === parts[i]))) return { route, params };
  }
  return null;
}

/**
 * The caller's address, for the sign-in and sign-up limits. Behind Render the socket and the last
 * X-Forwarded-For entry are Render's own proxies, which change from request to request. Cloudflare sits
 * in front of Render and overwrites CF-Connecting-IP with the real client address, so with trustProxy
 * that header is used. Without trustProxy both headers are ignored, because anyone can send them.
 */
function clientAddress(req, trustProxy) {
  if (!trustProxy) return req.socket.remoteAddress || '';
  const cloudflare = String(req.headers['cf-connecting-ip'] ?? '').trim();
  return cloudflare || String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() || req.socket.remoteAddress || '';
}

export function createApp({ auth, eventService, registrationService, clubService, suggestionService, health, publicDir, secureCookies = false, trustProxy = false }) {
  const routes = {
    // 200 when the database answers, 503 when it does not, so the host and the uptime check can tell
    'GET /health': async () => {
      const result = await health.check();
      return [result.db === 'ok' ? 200 : 503, result];
    },

    'POST /api/auth/signup': async (req) => {
      const { user, session } = await auth.signUp(await readJson(req), { client: clientAddress(req, trustProxy) });
      return [201, { user }, { 'Set-Cookie': sessionCookie(session.token, session.expiresAt, secureCookies) }];
    },

    'POST /api/auth/signin': async (req) => {
      const { user, session } = await auth.signIn(await readJson(req), { client: clientAddress(req, trustProxy) });
      return [200, { user }, { 'Set-Cookie': sessionCookie(session.token, session.expiresAt, secureCookies) }];
    },

    'POST /api/auth/signout': async (req, ctx) => {
      await auth.signOut(ctx.token);
      return [204, undefined, { 'Set-Cookie': sessionCookie('', null, secureCookies) }];
    },

    'GET /api/auth/options': async () => [200, { google: auth.googleAvailable() }],

    // the state cookie ties the callback to the browser that started the sign-in (CSRF)
    'GET /api/auth/google': async () => {
      const state = randomBytes(16).toString('base64url');
      const location = auth.googleSignInUrl(state);
      const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      return [302, undefined, { Location: location, 'Set-Cookie': sessionCookie(state, expires, secureCookies, STATE_COOKIE) }];
    },

    'GET /api/auth/google/callback': async (req, ctx) => {
      const clearState = sessionCookie('', null, secureCookies, STATE_COOKIE);
      const back = (message) => [302, undefined, { Location: `/?auth_error=${encodeURIComponent(message)}`, 'Set-Cookie': clearState }];
      const state = ctx.url.searchParams.get('state');
      if (!state || state !== ctx.cookies[STATE_COOKIE]) return back('The Google sign-in expired. Try again.');
      try {
        const { session } = await auth.signInWithGoogle(ctx.url.searchParams.get('code'));
        return [302, undefined, { Location: '/', 'Set-Cookie': [sessionCookie(session.token, session.expiresAt, secureCookies), clearState] }];
      } catch (err) {
        if (err instanceof ServiceError) return back(err.message);
        throw err;
      }
    },

    'GET /api/me': async (req, ctx) => {
      if (!ctx.user) throw new ServiceError('unauthenticated', 'Not signed in');
      return [200, { user: ctx.user }];
    },

    'GET /api/events': async (req, ctx) => [200, { events: await eventService.listUpcoming(ctx.user) }],

    'POST /api/events': async (req, ctx) => [201, await eventService.create(ctx.user, await readJson(req))],

    'POST /api/events/suggestion': async (req, ctx) => [200, await suggestionService.suggest(ctx.user, await readJson(req))],

    'PUT /api/events/:id': async (req, ctx) => [200, await eventService.update(ctx.user, ctx.params.id, await readJson(req))],

    'GET /api/clubs': async (req, ctx) => [200, { clubs: await clubService.listClubs(ctx.user) }],

    'POST /api/clubs/:id/membership': async (req, ctx) => [201, await clubService.join(ctx.user, ctx.params.id)],

    'POST /api/events/:id/registration': async (req, ctx) => [201, await registrationService.register(ctx.user, ctx.params.id)],

    'DELETE /api/events/:id/registration': async (req, ctx) => [200, await registrationService.cancel(ctx.user, ctx.params.id)],

    'GET /api/events/:id/registrations': async (req, ctx) => [
      200,
      { registrations: await registrationService.listRegistrations(ctx.user, ctx.params.id) },
    ],
  };

  async function serveStatic(pathname, res) {
    const file = pathname === '/' ? 'index.html' : pathname.slice(1);
    const full = normalize(join(publicDir, file));
    if (!full.startsWith(normalize(publicDir)) || !TYPES[extname(full)]) return false;
    try {
      const body = await readFile(full);
      res.writeHead(200, { 'Content-Type': TYPES[extname(full)] });
      res.end(body);
      return true;
    } catch {
      return false;
    }
  }

  return async function handler(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const found = match(routes, req.method, url.pathname);
    try {
      if (!found) {
        if (req.method === 'GET' && !url.pathname.startsWith('/api/') && (await serveStatic(url.pathname, res))) return;
        return send(res, 404, { error: 'There is nothing at this address.' });
      }
      const cookies = parseCookies(req.headers.cookie);
      const token = cookies[COOKIE] || null;
      // /health must not depend on the database to look up who is asking
      const user = url.pathname === '/health' ? null : await auth.userForToken(token);
      const ctx = { token, user, params: found.params, url, cookies };
      const [status, body, headers] = await found.route(req, ctx);
      send(res, status, body, headers);
    } catch (err) {
      if (err instanceof ServiceError) return send(res, STATUS[err.kind] ?? 400, { error: err.message });
      console.error(err);
      send(res, 500, { error: 'Something went wrong on our side. Try again.' });
    }
  };
}
