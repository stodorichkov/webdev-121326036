import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Static checks of the Dockerfile: `npm test` does not build images, so the rules a build must
// follow are read from the file itself. The real build is checked by hand (see REVIEW.md, R1).
const lines = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));

test('R1: the non-root user can read the app whatever file modes the build machine had', () => {
  // COPY keeps the modes of the build context. A checkout made with umask 077 (or with odd ACLs, as
  // in the reviewer's codespace) gives 700/756 folders, and `node` then cannot open /app/src/server.js.
  const user = lines.findIndex((l) => /^USER\s+node\b/.test(l));
  assert.ok(user > 0, 'the image runs as node, not root');
  const lastCopy = lines.findLastIndex((l, i) => i < user && /^COPY\b/.test(l));
  const fixed = lines.slice(lastCopy + 1, user).some((l) => /^RUN\s+chmod\s+-R\s+a\+rX\b.*\s\/app\b/.test(l));
  assert.ok(fixed, 'after the last COPY and before USER node, a `RUN chmod -R a+rX… /app` makes the code readable');
});

test('R1: the app code stays read-only for the user it runs as', () => {
  // Making the files readable must not hand them to `node`: a bug in the app should not be able to rewrite it.
  assert.ok(!lines.some((l) => /^COPY\b.*--chown=node/.test(l)), 'no COPY --chown=node');
  const chmod = lines.find((l) => /^RUN\s+chmod\s+-R\b/.test(l)) ?? '';
  assert.match(chmod, /go-w/, 'group and others lose write access');
});
