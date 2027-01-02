import Stripe from 'stripe';
import { openDb } from './lib/db.js';
import { createApp } from './lib/app.js';

const env = process.env;
const port = env.PORT || 3000;

const db = await openDb({
  databaseUrl: env.DATABASE_URL,
  sqliteFile: env.SQLITE_FILE || new URL('./data/wedding.db', import.meta.url).pathname,
});
const stripe = env.STRIPE_SECRET_KEY ? new Stripe(env.STRIPE_SECRET_KEY) : null;
const app = createApp({ db, env, stripe });
await app.locals.ready;
// Made-up guests with links anyone can guess (/c/joana): for previews only, never next to real ones.
if (env.SEED_DEMO === 'true' && db.kind === 'postgres') {
  console.warn('  SEED_DEMO ignored: the demo guests never go into the real (Postgres) database.');
} else if (env.SEED_DEMO === 'true') {
  const { seedDemo } = await import('./lib/seed.js');
  console.log(`  Demo invites: ${(await seedDemo(db)).join(', ')}`);
}

// Demo guests an earlier start may have left in the real database are real invitations with public codes.
if (db.kind === 'postgres') {
  const { demoCodes } = await import('./lib/seed.js');
  const codes = demoCodes();
  const left = await db.all(`SELECT token FROM invites WHERE token IN (${codes.map(() => '?').join(', ')})`, codes);
  if (left.length) console.warn(`  Demo invites are in the real guest list (${left.map((r) => r.token).join(', ')}): anyone can open them. Delete them in the panel.`);
}

app.listen(port, (err) => {
  if (err) {
    console.error(`Could not start on port ${port}: ${err.code || err.message}`);
    process.exit(1);
  }
  const pix = env.PIX_KEY && env.PIX_RECEIVER_NAME && env.PIX_CITY;
  console.log(`Wedding site on http://localhost:${port}  (admin: /admin)`);
  console.log(`  Database: ${db.kind}`);
  console.log(`  Pix: ${pix ? 'enabled' : 'disabled (set PIX_KEY, PIX_RECEIVER_NAME, PIX_CITY)'}`);
  console.log(`  Card (Stripe): ${stripe ? 'enabled' : 'disabled (set STRIPE_SECRET_KEY)'}`);
  console.log(`  Admin panel: ${env.ADMIN_PASSWORD ? 'enabled' : 'disabled (set ADMIN_PASSWORD)'}`);
  if (stripe && !env.STRIPE_WEBHOOK_SECRET) console.warn('  Card gifts are only recorded when the guest comes back to the site: set STRIPE_WEBHOOK_SECRET.');
  if (stripe && !env.PUBLIC_URL && !env.RENDER_EXTERNAL_URL) console.warn('  Set PUBLIC_URL: without it the links back from Stripe follow the address each request names.');
});
