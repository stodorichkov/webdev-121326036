// Counts attempts per key (here: per client address) in a fixed window and refuses past the limit.
// In memory: the app runs as one instance, and a restart forgetting the counts is acceptable.
import { ServiceError } from './errors.js';

export function createRateLimiter({ limit, windowMs, now }) {
  const hits = new Map(); // key → { count, resetAt }

  const current = (key, t) => {
    const entry = hits.get(key);
    return entry && entry.resetAt > t ? entry : null;
  };

  return {
    /** throws rate_limited when the key has used up its attempts in this window */
    check(key) {
      if ((current(key, now().getTime())?.count ?? 0) >= limit) {
        throw new ServiceError('rate_limited', `Too many attempts. Try again in ${Math.round(windowMs / 60000)} minutes.`);
      }
    },
    record(key) {
      const t = now().getTime();
      const entry = current(key, t);
      if (entry) return void entry.count++;
      // forget the windows that have ended, so the map holds only the last window's addresses
      for (const [k, e] of hits) if (e.resetAt <= t) hits.delete(k);
      hits.set(key, { count: 1, resetAt: t + windowMs });
    },
  };
}
