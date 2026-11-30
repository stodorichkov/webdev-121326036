// AC-10: a suggested event description. The model is a passed-in client, so tests use a fake one.
// Every call has a timeout and a deterministic fallback; the answer is checked before it is shown,
// and facts (date, place, capacity) are always taken from the form, never from the model.
import { ServiceError } from './errors.js';
import { cleanEvent } from './events.js';

export const TIMEOUT_MS = 8000;
const MAX = 600;

/** the deterministic default, built only from the form fields */
export function fallbackDescription({ title, startsAt, place, notes }) {
  const when = `${startsAt.slice(0, 10)} at ${startsAt.slice(11, 16)} UTC`;
  return `${title}: ${when}, ${place}.${notes ? ` ${notes}` : ''}`.slice(0, MAX);
}

function prompt({ title, startsAt, place, notes }) {
  return [
    'Write a friendly description of a student club event in at most 500 characters, plain text, no markdown.',
    'Do not invent a date, time, place, price or capacity; the page shows those separately.',
    `Title: ${title}`,
    `Starts: ${startsAt}`,
    `Place: ${place}`,
    `Organizer notes: ${notes || '(none)'}`,
  ].join('\n');
}

export function createSuggestionService({ events, model = null, now = () => new Date(), timeoutMs = TIMEOUT_MS }) {
  async function ask(text) {
    const controller = new AbortController();
    let timer;
    const timedOut = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('model timed out'));
      }, timeoutMs);
    });
    try {
      return await Promise.race([model.generate(text, { signal: controller.signal }), timedOut]);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async suggest(user, input) {
      if (!user) throw new ServiceError('unauthenticated', 'Sign in to ask for a suggestion');
      const clubId = Number(input?.clubId);
      const club = Number.isInteger(clubId) && clubId > 0 ? await events.findClub(clubId) : null;
      if (!club) throw new ServiceError('not_found', 'There is no such club');
      if ((await events.roleIn(club.id, user.id)) !== 'organizer') {
        throw new ServiceError('forbidden', `Only organizers of ${club.name} can ask for a description`);
      }
      // capacity is not part of the suggestion; a placeholder lets the same field checks run
      const { title, startsAt, place } = cleanEvent({ ...input, capacity: 1, description: '' }, now());
      const notes = String(input?.notes ?? '').trim().slice(0, 500);
      const fields = { title, startsAt, place, notes };
      const fallback = { description: fallbackDescription(fields), source: 'fallback' };
      if (!model) return fallback;
      try {
        const answer = String((await ask(prompt(fields))) ?? '').trim();
        if (!answer || answer.length > MAX) return fallback;
        return { description: answer, source: 'model' };
      } catch {
        // timeout, 429, network error: the form keeps working with the fallback
        return fallback;
      }
    },
  };
}
