// Registration rules: sign up for an event and cancel. Knows nothing about HTTP or MCP: both call these with a user.
import { ServiceError } from './errors.js';

const FULL = 'This event is full';
const ALREADY = 'You are already registered for this event';

export function createRegistrationService({ registrations, now = () => new Date() }) {
  function eventFor(user, eventId) {
    const id = Number(eventId);
    const event = Number.isInteger(id) && id > 0 ? registrations.findEventFor(id, user.id) : null;
    if (!event) throw new ServiceError('not_found', 'There is no such event');
    return event;
  }

  function notStarted(event) {
    if (event.startsAt <= now().toISOString()) throw new ServiceError('conflict', 'This event has already started');
  }

  /** what the caller needs to redraw the event after a change */
  function summary(user, id) {
    const e = registrations.findEventFor(id, user.id);
    return { id: e.id, freePlaces: e.capacity - e.taken, registered: e.registered };
  }

  return {
    /** AC-5, AC-6, AC-15, AC-16 */
    register(user, eventId) {
      const event = eventFor(user, eventId);
      notStarted(event);
      if (event.registered) throw new ServiceError('conflict', ALREADY);
      if (event.taken >= event.capacity) throw new ServiceError('conflict', FULL);
      // the database has the last word when two sign-ups race for the last place (AC-20)
      const outcome = registrations.insert(user.id, event.id);
      if (outcome === 'full') throw new ServiceError('conflict', FULL);
      if (outcome === 'duplicate') throw new ServiceError('conflict', ALREADY);
      return { message: 'You are registered', event: summary(user, event.id) };
    },

    /** AC-7, AC-16 */
    cancel(user, eventId) {
      const event = eventFor(user, eventId);
      notStarted(event);
      if (!registrations.delete(user.id, event.id)) {
        throw new ServiceError('not_found', 'You are not registered for this event');
      }
      return { message: 'Your registration is cancelled', event: summary(user, event.id) };
    },
  };
}
