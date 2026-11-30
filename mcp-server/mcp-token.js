// Prints an MCP_TOKEN: a session token of one user, made by signing in through the auth service.
//   npm run mcp:token -- alice@example.com password123
import { openServices } from '../src/compose.js';

const [email, password] = process.argv.slice(2);
if (!email || !password) {
  console.error('Usage: npm run mcp:token -- <e-mail> <password>');
  process.exit(2);
}
let services;
try {
  services = openServices(process.env);
  await services.prepare();
  const { user, session } = await services.auth.signIn({ email, password });
  console.error(`Session for ${user.name}, valid until ${session.expiresAt}. Put this in your environment or Codespaces secret:`);
  console.log(`MCP_TOKEN=${session.token}`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await services?.db.close();
}
