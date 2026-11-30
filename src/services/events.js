// Event rules. Knows nothing about HTTP or MCP: both call these functions with a user.
import { ServiceError } from './errors.js';

const MAX_DESCRIPTION = 600;

/** the fields of an event, trimmed and checked; throws 'invalid' with a sentence a person can read */
export function cleanEvent(input, now) {
  const title = String(input?.title ?? '').trim();
  const place = String(input?.place ?? '').trim();
  const description = String(input?.description ?? '').trim();
  const capacity = Number(input?.capacity);
  const time = Date.parse(input?.startsAt ?? '');
  if (!title || title.length > 120) throw new ServiceError('invalid', 'Enter a title of at most 120 characters');
  if (Number.isNaN(time)) throw new ServiceError('invalid', 'Enter the date and time the event starts');
  if (time <= now.getTime()) throw new ServiceError('invalid', 'The event must start in the future');
  if (!place || place.length > 200) throw new ServiceError('invalid', 'Enter the place of at most 200 characters');
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000) {
    throw new ServiceError('invalid', 'The capacity must be a whole number of at least 1');
  }
  if (description.length > MAX_DESCRIPTION) throw new ServiceError('invalid', `The description can be at most ${MAX_DESCRIPTION} characters`);
  return { title, startsAt: new Date(time).toISOString(), place, capacity, description };
}

export function createEventService({ events, now = () => new Date() }) {
  function signedIn(user) {
    if (!user) throw new ServiceError('unauthenticated', 'Sign in to see events');
  }

  async function organizerOf(user, club, action) {
    if ((await events.roleIn(club.id, user.id)) !== 'organizer') {
      throw new ServiceError('forbidden', `Only organizers of ${club.name} can ${action}`);
    }
  }

  const byId = (id) => {
    const n = Number(id);
    return Number.isInteger(n) && n > 0 ? n : null;
  };

  return {
    /** AC-4: upcoming events of the user's clubs, sorted by start time, with free places */
    async listUpcoming(user) {
      signedIn(user);
      return events.upcomingForUser(user.id, now().toISOString());
    },

    /** AC-8, AC-9: an organizer creates an event in their club */
    async create(user, input) {
      signedIn(user);
      const id = byId(input?.clubId);
      const club = id ? await events.findClub(id) : null;
      if (!club) throw new ServiceError('not_found', 'There is no such club');
      await organizerOf(user, club, 'create its events');
      const fields = cleanEvent(input, now());
      const created = await events.insertEvent({ clubId: club.id, ...fields });
      return { message: 'The event is published', event: await events.findEvent(created) };
    },

    /** AC-8: an organizer edits an event of their club; the capacity never drops below the places taken */
    async update(user, eventId, input) {
      signedIn(user);
      const id = byId(eventId);
      const event = id ? await events.findEvent(id) : null;
      if (!event) throw new ServiceError('not_found', 'There is no such event');
      await organizerOf(user, { id: event.clubId, name: event.clubName }, 'edit its events');
      const fields = cleanEvent(input, now());
      if (fields.capacity < event.taken) {
        throw new ServiceError('conflict', `The capacity cannot be lower than the ${event.taken} members already registered`);
      }
      await events.updateEvent(event.id, fields);
      return { message: 'The event is saved', event: await events.findEvent(event.id) };
    },
  };
}
