// Event rules. Knows nothing about HTTP or MCP: both call these functions with a user.
import { ServiceError } from './errors.js';

export function createEventService({ events, now = () => new Date() }) {
  return {
    /** AC-4: upcoming events of the user's clubs, sorted by start time, with free places */
    listUpcoming(user) {
      if (!user) throw new ServiceError('unauthenticated', 'Sign in to see events');
      return events.upcomingForUser(user.id, now().toISOString());
    },
  };
}
