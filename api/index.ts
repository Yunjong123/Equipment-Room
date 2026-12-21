import { loadConfig } from '../server/config.ts';
import { openDatabase } from '../server/db.ts';
import { createApp } from '../server/app.ts';
import { restoreApiUrl } from './route.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';

// Vercel invokes this Express app for /api/*; the local server entrypoint keeps app.listen().
const config = loadConfig();
if (!config.production || !config.databaseUrl) {
  throw new Error('The Vercel API requires NODE_ENV=production and DATABASE_URL.');
}
const db = await openDatabase(config);
const migration = await db.query('SELECT version FROM schema_migrations WHERE version=1');
if (!migration.rows.length) throw new Error('Run database migrations before deploying the API.');

const app = createApp(db, config);
export default function handler(req: IncomingMessage, res: ServerResponse) {
  // Vercel passes the wildcard as a query parameter and may expose the rewritten path.
  req.url = restoreApiUrl(req.url || '/');
  app(req, res);
}
