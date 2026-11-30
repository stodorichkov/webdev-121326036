// Club rules: see the clubs and join one. Knows nothing about HTTP or MCP.
import { ServiceError } from './errors.js';

export function createClubService({ events }) {
  function signedIn(user) {
    if (!user) throw new ServiceError('unauthenticated', 'Sign in to see the clubs');
  }

  return {
    /** AC-14: every club, with the user's role in it (null when not a member) */
    async listClubs(user) {
      signedIn(user);
      return events.clubsForUser(user.id);
    },

    /** AC-14: join a club as a plain member */
    async join(user, clubId) {
      signedIn(user);
      const id = Number(clubId);
      const club = Number.isInteger(id) && id > 0 ? await events.findClub(id) : null;
      if (!club) throw new ServiceError('not_found', 'There is no such club');
      if (!(await events.insertMembership(user.id, club.id))) {
        throw new ServiceError('conflict', `You are already a member of ${club.name}`);
      }
      return { message: `You joined ${club.name}`, club: { id: club.id, name: club.name, role: 'member' } };
    },
  };
}
