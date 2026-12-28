import { loadConfig } from './config.ts';
import { openDatabase } from './db.ts';
import { createApp } from './app.ts';
import { restoreApiUrl } from './vercel-route.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';

// The build script bundles this source into api/index.mjs for Vercel.
const config = loadConfig();
if (!config.production || !config.databaseUrl) {
  throw new Error('The Vercel API requires NODE_ENV=production and DATABASE_URL.');
}
const db = await openDatabase(config);
const migration = await db.query('SELECT version FROM schema_migrations WHERE version=1');
if (!migration.rows.length) throw new Error('Run database migrations before deploying the API.');

const app = createApp(db, config);
export default function handler(req: IncomingMessage, res: ServerResponse) {
  req.url = restoreApiUrl(req.url || '/');
  app(req, res);
}
