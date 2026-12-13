import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceError } from '../src/services/errors.js';
import { createSuggestionService, fallbackDescription, TIMEOUT_MS } from '../src/services/suggestions.js';
import { createGeminiClient, geminiFromEnv } from '../src/providers/gemini.js';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { clubId, makeServices, NOW } from './helpers.js';

// Every model here is a fake client: tests never call the provider.
const fakeModel = (answer) => ({ calls: [], async generate(prompt, opts) { this.calls.push({ prompt, opts }); return typeof answer === 'function' ? answer() : answer; } });
const never = { generate: () => new Promise(() => {}) };

const later = '2026-11-20T17:30:00.000Z';
async function setup(model, timeoutMs) {
  const s = await makeServices({ model, modelTimeoutMs: timeoutMs });
  const signIn = async (email) => (await s.auth.signIn({ email, password: DEMO_PASSWORD })).user;
  const chess = await clubId(s.db, 'Chess Club');
  return { ...s, alice: await signIn('alice@example.com'), bob: await signIn('bob@example.com'), form: { clubId: chess, title: 'Endgame night', startsAt: later, place: 'Room 1201', notes: 'Bring a board' } };
}

const rejects = (promise, kind, message) =>
  assert.rejects(promise, (err) => err instanceof ServiceError && err.kind === kind && (!message || err.message === message));

test('AC-10 the model answer is shown as a suggestion, and the prompt holds only the form fields', async () => {
  const model = fakeModel('  Sharpen your endgames with friends.  ');
  const { suggestionService, alice, form } = await setup(model);
  assert.deepEqual(await suggestionService.suggest(alice, form), { description: 'Sharpen your endgames with friends.', source: 'model' });
  const { prompt, opts } = model.calls[0];
  assert.match(prompt, /Endgame night/);
  assert.match(prompt, /Bring a board/);
  assert.doesNotMatch(prompt, /alice|Alice/, 'no personal data of the organizer goes to the provider');
  assert.ok(opts.signal instanceof AbortSignal, 'the call can be aborted');
});

test('AC-10 when the model does not answer in time, the fallback comes back marked "fallback"', async () => {
  const { suggestionService, alice, form } = await setup(never, 30);
  const started = Date.now();
  const result = await suggestionService.suggest(alice, form);
  assert.equal(result.source, 'fallback');
  assert.equal(result.description, 'Endgame night: 2026-11-20 at 17:30 UTC, Room 1201. Bring a board');
  assert.ok(Date.now() - started < 9000);
  assert.equal(TIMEOUT_MS, 8000, 'the real timeout stays under the 9 seconds of AC-10');
});

test('AC-10 a rate limit, an empty or an over-long answer, or no key at all gives the fallback', async () => {
  const cases = [
    fakeModel(() => { throw new Error('model provider answered 429'); }),
    fakeModel(''),
    fakeModel(null),
    fakeModel('x'.repeat(601)),
    null,
  ];
  for (const model of cases) {
    const { suggestionService, alice, form } = await setup(model);
    assert.equal((await suggestionService.suggest(alice, form)).source, 'fallback');
  }
});

test('AC-10 only an organizer of the club may ask, with a valid title, future start and place', async () => {
  const { suggestionService, alice, bob, form } = await setup(fakeModel('ok text'));
  await rejects(suggestionService.suggest(null, form), 'unauthenticated');
  await rejects(suggestionService.suggest(bob, form), 'forbidden', 'Only organizers of Chess Club can ask for a description');
  await rejects(suggestionService.suggest(alice, { ...form, clubId: 9999 }), 'not_found');
  await rejects(suggestionService.suggest(alice, null), 'not_found');
  await rejects(suggestionService.suggest(alice, { ...form, title: '' }), 'invalid');
  await rejects(suggestionService.suggest(alice, { ...form, startsAt: NOW.toISOString() }), 'invalid', 'The event must start in the future');
});

test('AC-10 the fallback is built from the form only and fits the 600-character limit', () => {
  assert.equal(fallbackDescription({ title: 'T', startsAt: later, place: 'P', notes: '' }), 'T: 2026-11-20 at 17:30 UTC, P.');
  assert.equal(fallbackDescription({ title: 'T', startsAt: later, place: 'P', notes: 'n'.repeat(700) }).length, 600);
});

test('AC-10 the suggestion service uses the real clock and the 8 s timeout by default', async () => {
  const events = { findClub: async () => ({ id: 1, name: 'C' }), roleIn: async () => 'organizer' };
  const service = createSuggestionService({ events, model: fakeModel('fine') });
  const result = await service.suggest({ id: 1 }, { clubId: 1, title: 'T', startsAt: '2999-01-01T10:00:00Z', place: 'P' });
  assert.deepEqual(result, { description: 'fine', source: 'model' });
});

test('AC-10 the Gemini client sends the prompt, reads the text, and reports a failed status without the body', async () => {
  const seen = [];
  const fetch = async (url, init) => {
    seen.push({ url, init });
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Hello ' }, { text: 'there' }, {}] } }] }) };
  };
  const client = createGeminiClient({ apiKey: 'test-key', fetch });
  assert.equal(await client.generate('prompt'), 'Hello there');
  assert.match(seen[0].url, /models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(seen[0].init.headers['x-goog-api-key'], 'test-key');
  assert.equal(JSON.parse(seen[0].init.body).contents[0].parts[0].text, 'prompt');

  const empty = createGeminiClient({ apiKey: 'k', model: 'm', fetch: async () => ({ ok: true, json: async () => ({}) }) });
  assert.equal(await empty.generate('p'), '');
  const garbled = createGeminiClient({ apiKey: 'k', fetch: async () => ({ ok: true, json: async () => { throw new SyntaxError('bad json'); } }) });
  assert.equal(await garbled.generate('p'), '');
  const limited = createGeminiClient({ apiKey: 'k', fetch: async () => ({ ok: false, status: 429 }) });
  await assert.rejects(limited.generate('p'), /answered 429/);

  assert.equal(geminiFromEnv({}), null);
  assert.equal(typeof geminiFromEnv({ GEMINI_API_KEY: 'k', MODEL_NAME: 'x' }).generate, 'function');
});
