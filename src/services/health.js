// Is the app able to serve? Used by GET /health, which Render and the course check call.
// A database that hangs is as down as one that refuses, so the check gives up after timeoutMs.
export function createHealthService({ db, timeoutMs = 3000 }) {
  return {
    async check() {
      let timer;
      const late = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer within ${timeoutMs} ms`)), timeoutMs);
      });
      const answered = await Promise.race([db.ping(), late]).then(
        () => true,
        (err) => {
          // the reason goes to the log only; the response says just "down".
          // A refused connection is an AggregateError with an empty message and a code.
          console.error('health: the database does not answer:', err.message || err.code);
          return false;
        },
      );
      clearTimeout(timer);
      return answered ? { status: 'ok', db: 'ok' } : { status: 'error', db: 'down' };
    },
  };
}
