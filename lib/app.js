import express from 'express';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, randomUUID, randomInt } from 'node:crypto';
import { isIP } from 'node:net';
import QRCode from 'qrcode';
import { buildPixPayload } from './pix.js';
import { peopleColumns, peopleOf, storedNames, withoutPeople } from './people.js';
import { BadRequest, CURRENCIES, currencyOf, describeLines, normalizeLang, LANGS, priceCart, publicCatalog } from './catalog.js';
import { parseShareText, parseShareTitle, shareFor, withShare } from './share.js';
import { firstPaint } from './first-paint.js';
import { createGiftList, parseRate } from './gift-list.js';
import { createSite, openPhotos, para, MAX_AUDIO_BYTES, storedPlay } from './site.js';
import { createAuth, checkNewPassword, WeakPassword } from './auth.js';
import { createLimiter, addressKey, networkKey } from './limits.js';
import { keepDetails } from './keep-details.js';
import { whole as wholeText } from './text.js';

const PUBLIC_DIR = new URL('../public', import.meta.url).pathname;
const TOKEN_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

const now = () => new Date().toISOString();
// One line of text: no control characters (the database refuses a NUL) and never half an emoji at the cut.
const cleanText = (value, max) => wholeText(String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)).trim();
// What an invite's code looks like. Nothing else is looked up.
const TOKEN = /^[a-z0-9]{1,20}$/i;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// What every answer says to the browser about how this site may be used: only its own scripts run
// (none written inside a page), nobody else may frame it, and it only talks to Google Fonts and, in
// the admin, the translation service.
const CONTENT_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' https://api.mymemory.translated.net",
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "form-action 'self'",
].join('; ');
// Pages and answers that are one guest's or the couple's: search engines keep out.
const PRIVATE_PATH = /^\/(?:c|admin|obrigado|conceitos|api|media|config\.js)(?:[/.]|$)/i;

function normalizePhone(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (!digits) return null;
  // A Brazilian number without its country code ("+1 305…" already has one).
  if ((digits.length === 10 || digits.length === 11) && !String(value).trim().startsWith('+')) digits = `55${digits}`;
  return digits.slice(0, 15);
}

function parseSeats(value, fallback = 1) {
  const n = Number.parseInt(value, 10);
  if (!Number.isInteger(n)) return fallback;
  if (n < 1 || n > 30) throw new BadRequest('Número de lugares deve ficar entre 1 e 30.');
  return n;
}

function parseLang(value) {
  const lang = String(value ?? 'pt').toLowerCase();
  if (!LANGS.includes(lang)) throw new BadRequest('Idioma inválido (use pt, en ou es).');
  return lang;
}

function parseGiftMode(value) {
  const mode = String(value ?? 'items');
  if (!['items', 'simple'].includes(mode)) throw new BadRequest('Modo de presente inválido.');
  return mode;
}

// null = follow the invite's language (English → dollars, Spanish → pesos).
function parseCurrency(value) {
  if (value === undefined || value === null || value === '') return null;
  const currency = String(value).toUpperCase();
  if (!CURRENCIES.includes(currency)) throw new BadRequest('Moeda inválida (use BRL, USD ou MXN).');
  return currency;
}

// Who is in one invite (a family or a couple): "João, Maria e Pedro" or one per line.
// Stored as one line per person; the invite's name is still what the guest sees.
export function splitNames(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/\n|,|;|\s+e\s+|\s+&\s+|\s+and\s+|\s+y\s+/i);
  return list.map((n) => cleanText(n, 80)).filter(Boolean).slice(0, 30);
}
function parseGuestNames(value) {
  const names = splitNames(value);
  return names.length ? names.join('\n') : null;
}

// The people picked in the admin: { name, phone, from, was }. `from` is the invite they are in now
// and `was` their name there (it can be corrected on the way).
function parsePeople(list) {
  if (!Array.isArray(list)) throw new BadRequest('Lista de pessoas inválida.');
  if (list.length > 30) throw new BadRequest('Um convite vale para até 30 pessoas.');
  return list.map((p) => ({
    name: cleanText(p?.name, 80), phone: normalizePhone(p?.phone), from: p?.from ? String(p.from) : null, was: cleanText(p?.was ?? p?.name, 120),
  }));
}

// "Família Silva: João, Maria e Pedro" → one invite named "Família Silva" for those three.
function parseGroupLine(field) {
  const m = /^([^:]{1,120}):\s*(.+)$/.exec(String(field ?? '').trim());
  if (!m) return { name: field, members: [] };
  return { name: m[1], members: splitNames(m[2]) };
}

// How the invitation opens on the guest's link: one of the full-screen openings in
// public/conceitos. The site's old envelope intro is no longer offered (the couple
// didn't like it); a stored 'classic' from before falls back to the default.
export const OPENINGS = ['envelope', 'fita', 'postal'];
const DEFAULT_OPENING = 'envelope';

function parseOpening(value, { allowDefault = false } = {}) {
  if (allowDefault && (value === null || value === '' || value === 'default')) return null;
  const opening = String(value ?? '');
  if (!OPENINGS.includes(opening)) throw new BadRequest('Abertura inválida.');
  return opening;
}

const VENDOR = fileURLToPath(new URL('../node_modules/lenis/dist', import.meta.url));

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/**
 * @param {object} opts
 * @param {object} opts.db       storage from lib/db.js
 * @param {object} opts.env      environment-like config
 * @param {object} [opts.stripe] Stripe client (optional)
 * @param {boolean} [opts.limits] false turns the request limits off (the tests call from one address)
 */
export function createApp({ db, env = {}, stripe = null, limits: limited = true }) {
  const giftList = createGiftList(db);
  const site = createSite(db, { saveImage: giftList.saveImage, dropMedia: giftList.dropImage, whatsapp: env.WHATSAPP });
  const pixEnabled = Boolean(env.PIX_KEY && env.PIX_RECEIVER_NAME && env.PIX_CITY);
  // Until then a "já fiz o Pix" without a signature is still taken: pages opened before the version
  // that signs them went live (2027-01-02). Past that moment this does nothing and can be deleted.
  // Only a full timestamp counts (2027-01-04T03:00:00Z); anything else, empty included, turns it off.
  const unsignedUntil = env.PIX_UNSIGNED_UNTIL ?? '2027-01-04T03:00:00Z';
  const PIX_UNSIGNED_UNTIL = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(unsignedUntil) ? Date.parse(unsignedUntil) || 0 : 0;
  // On Render the site is only ever reached over https.
  const production = env.NODE_ENV === 'production' || env.RENDER === 'true';

  async function getSetting(key, fallback) {
    const row = await db.get('SELECT value FROM settings WHERE key = ?', [key]);
    return row ? row.value : fallback;
  }
  const setSetting = (key, value) =>
    db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, value]);

  const auth = createAuth({
    password: env.ADMIN_PASSWORD,
    secret: env.SESSION_SECRET,
    secure: production,
    store: { get: (key) => getSetting(key), set: setSetting, del: (key) => db.run('DELETE FROM settings WHERE key = ?', [key]) },
  });

  const app = express();
  app.disable('x-powered-by');
  app.set('json escape', true); // no < or > in any JSON answer: it can never be read as a page
  // Before the first request: the gift list is copied into the database on first start, the panel's
  // password and session keys are read, and the official site's place and times move to its database (once).
  app.locals.ready = Promise.all([giftList.ready, auth.ready, db.kind === 'postgres' ? keepDetails(db) : null]);
  // Behind Render's proxy the visitor's address and the https come in headers; anywhere else
  // those headers are whatever the visitor wrote, and are not read.
  app.set('trust proxy', env.RENDER === 'true' || env.TRUST_PROXY === 'true' ? 1 : false);

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': CONTENT_POLICY,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
    });
    // Browsers that came once never try plain http again (not on a developer's http://localhost).
    if (production) res.set('Strict-Transport-Security', 'max-age=31536000');
    if (PRIVATE_PATH.test(req.path)) res.set('X-Robots-Tag', 'noindex, nofollow');
    next();
  });

  // The site's own address: what the couple set, else the one Render gave it. The request's Host
  // header is the last resort (a developer's computer): anyone can write whatever they like in it.
  const ownOrigin = [env.PUBLIC_URL, env.RENDER_EXTERNAL_URL].find((url) => /^https?:\/\//.test(url || ''))?.replace(/\/+$/, '');
  const originOf = (req) => ownOrigin || `${req.protocol}://${req.get('host')}`;

  /* ---------------- limits ---------------- */

  // Who is asking. On Render the site sits behind Cloudflare, which names the visitor in a header
  // nobody outside can set (the last hop of the proxy chain is Cloudflare itself, shared by many).
  const addressOf = (req) => {
    const named = env.RENDER === 'true' ? String(req.get('cf-connecting-ip') || '').trim() : '';
    return isIP(named) ? named : req.ip;
  };
  const visitor = (req) => addressKey(addressOf(req));
  // The network they come from (an IPv6 /48: thousands of "visitors" that are one customer).
  const network = (req) => networkKey(addressOf(req));
  const bucket = (windowMs, max) => createLimiter({ windowMs, max: limited ? max : Infinity });
  // Generous for real guests, also many of them on the party's Wi-Fi or one phone carrier (they share
  // an address): whoever has an invite is counted by the invite. The tight ones are for strangers.
  const limit = {
    api: bucket(5 * MINUTE, 1500), apiNet: bucket(5 * MINUTE, 15_000), // every /api call, per visitor and per network: only stops a flood
    miss: bucket(10 * MINUTE, 30), missNet: bucket(10 * MINUTE, 300), // codes that are nobody's
    rsvp: bucket(10 * MINUTE, 30), // answers, per invite
    pay: bucket(10 * MINUTE, 300), // every payment call, per visitor, before any work (a party's Wi-Fi is one visitor)
    pixCode: bucket(10 * MINUTE, 30), // Pix codes, per invite or visitor (they write nothing: no shared limit)
    pixSentInviteHour: bucket(HOUR, 10), pixSentInviteDay: bucket(DAY, 30),
    pixSentHour: bucket(HOUR, 10), pixSentDay: bucket(DAY, 30), // "já fiz o Pix" without an invite, per visitor (a family shares one)
    pixSentAllHour: bucket(HOUR, 60), pixSentAllDay: bucket(DAY, 300), // and from all of them together
    cardInviteHour: bucket(HOUR, 10), cardInviteDay: bucket(DAY, 30),
    cardTen: bucket(10 * MINUTE, 5), cardDay: bucket(DAY, 15), // card checkouts without an invite, per visitor
    cardAllTen: bucket(10 * MINUTE, 30), cardAllDay: bucket(DAY, 200), // and from all of them together
    confirm: bucket(10 * MINUTE, 20), confirmNet: bucket(10 * MINUTE, 60), confirmAll: bucket(10 * MINUTE, 3000), // questions to Stripe: a few addresses never use up everyone's
  };
  // Takes one from each [bucket, key], in order, and stops at the first that is used up: someone over
  // their own limit never spends what is shared with everybody.
  const spend = (...pairs) => pairs.every(([b, key]) => b.take(key));
  const tooMany = (res, error = 'Muitas tentativas em pouco tempo. Tente de novo daqui a alguns minutos.') => res.status(429).json({ error });

  /* ---------------- data helpers ---------------- */

  async function newToken() {
    for (let attempt = 0; attempt < 10; attempt++) {
      let token = '';
      for (let i = 0; i < 7; i++) token += TOKEN_ALPHABET[randomInt(TOKEN_ALPHABET.length)];
      if (!(await db.get('SELECT id FROM invites WHERE token = ?', [token]))) return token;
    }
    throw new Error('Could not generate a unique invite token');
  }

  async function createInvite({ name, seats, phone, notes, lang, giftMode, guestNames, currency }) {
    const cleanName = cleanText(name, 120);
    if (!cleanName) throw new BadRequest('Informe o nome do convite.');
    const invite = {
      id: randomUUID(),
      token: await newToken(),
      name: cleanName,
      phone: normalizePhone(phone),
      seats: parseSeats(seats),
      notes: cleanText(notes, 300) || null,
      lang: parseLang(lang),
      gift_mode: parseGiftMode(giftMode),
      guest_names: parseGuestNames(guestNames),
      currency: parseCurrency(currency),
      created_at: now(),
    };
    await db.run(
      'INSERT INTO invites (id, token, name, phone, seats, notes, lang, gift_mode, guest_names, currency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [invite.id, invite.token, invite.name, invite.phone, invite.seats, invite.notes, invite.lang, invite.gift_mode, invite.guest_names, invite.currency, invite.created_at],
    );
    return { ...invite, currency: currencyOf(invite) };
  }

  const findInviteByToken = async (token) =>
    (typeof token === 'string' && TOKEN.test(token) ? (await db.get('SELECT * FROM invites WHERE token = ?', [token])) || null : null);
  // The invite a visitor names. Codes that are nobody's are counted: after 30 in ten minutes that
  // visitor gets no invite at all for a while, so a code cannot be found by trying them one by one.
  // A network (an IPv6 /48) can be one home or a carrier's pool shared by many people: holding it
  // back is a deliberate trade, so it is written in the log once per network and window.
  const told = new Map();
  const tell = (what, net) => {
    const at = told.get(`${what}:${net}`) || 0;
    if (Date.now() - at < 10 * MINUTE) return;
    if (told.size > 500) told.clear();
    told.set(`${what}:${net}`, Date.now());
    console.warn(`Limits: the network ${net} reached its ${what} budget and waits`);
  };
  const netBlocked = (bucketOf, what, req) => { const net = network(req); if (!bucketOf.blocked(net)) return false; tell(what, net); return true; };
  const guessing = (req) => !auth.isAdmin(req) && (limit.miss.blocked(visitor(req)) || netBlocked(limit.missNet, 'wrong invite codes', req));
  async function inviteOf(req, token) {
    if (typeof token !== 'string' || !TOKEN.test(token) || guessing(req)) return null;
    const invite = await findInviteByToken(token);
    if (!invite && !auth.isAdmin(req)) { limit.miss.take(visitor(req)); limit.missNet.take(network(req)); }
    return invite;
  }
  // A payment that names an invite while its visitor is shut out for guessing is refused, never
  // carried on as if no invite had been named (other prices, nobody's name on the gift).
  const inviteRefused = (req) => typeof req.body?.invite === 'string' && TOKEN.test(req.body.invite) && guessing(req);
  // The gift list with the prices this invite pays (its own prices, if the couple set any).
  // `lang`: the language the page is in; `currency`: the one its prices were shown in.
  const catalogFor = async (req, { invite: token, lang, currency } = {}) => {
    const invite = await inviteOf(req, token);
    return { invite, catalog: await giftList.catalogFor(invite, { lang, currency }) };
  };

  const defaultOpening = async () => {
    const value = await getSetting('opening', DEFAULT_OPENING);
    return OPENINGS.includes(value) ? value : DEFAULT_OPENING;
  };

  // A card gift is written down when Stripe says it is paid, and only if the session is one this site
  // opened (it always writes brl_cents). One that was never paid leaves no trace.
  async function recordStripeSession(session) {
    const meta = session?.metadata || {};
    const paid = session?.payment_status === 'paid' && meta.brl_cents !== undefined;
    if (!paid) return { paid: false };
    const currency = String(session.currency || 'brl').toUpperCase();
    const charged = session.amount_total ?? 0;
    // A gift in dollars counts in the totals at the rate of the moment it was given.
    const brlCents = currency === 'BRL' ? charged : Number(meta.brl_cents) || 0;
    const invite = meta.invite_token ? await findInviteByToken(meta.invite_token) : null;
    await db.run(
      `INSERT INTO gifts (id, invite_id, guest_name, message, method, amount_cents, items, status, reference, created_at, paid_at, paid_currency, paid_cents)
       VALUES (?, ?, ?, ?, 'card', ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (reference) DO UPDATE SET status = CASE WHEN gifts.status = 'paid' THEN gifts.status ELSE excluded.status END,
         paid_at = COALESCE(gifts.paid_at, excluded.paid_at)`, // a paid gift never goes back, whatever arrives late or twice
      [
        randomUUID(),
        invite?.id ?? null,
        meta.guest_name || invite?.name || null,
        meta.message || null,
        brlCents,
        meta.items || null,
        'paid',
        session.id,
        now(),
        now(),
        currency,
        charged,
      ],
    );
    return { paid: true };
  }

  /* ---------------- Stripe webhook (needs the raw body, so it goes before express.json) ---------------- */

  app.post('/api/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), asyncRoute(async (req, res) => {
    if (!stripe || !env.STRIPE_WEBHOOK_SECRET) return res.status(404).end();
    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], env.STRIPE_WEBHOOK_SECRET);
    } catch {
      return res.status(400).send('Invalid signature');
    }
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
      await recordStripeSession(event.data.object);
    }
    res.json({ received: true });
  }));

  // A flood from one visitor stops here, before any work (Stripe's own calls above are not counted).
  app.use('/api', (req, res, next) => {
    if (auth.isAdmin(req) || spend([limit.api, visitor(req)], [limit.apiNet, network(req)])) return next();
    netBlocked(limit.apiNet, 'requests', req);
    return tooMany(res);
  });

  // The panel's calls come from the panel's own pages. The cookie is already SameSite=Strict; this
  // also refuses a change asked for by a page of another site, whatever a browser does with cookies.
  const fromThisSite = (req) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
    const site = req.get('sec-fetch-site');
    if (site) return site === 'same-origin' || site === 'none';
    const origin = req.get('origin');
    if (!origin) return true; // not a browser
    try { return new URL(origin).host === req.get('host'); } catch { return false; }
  };
  // Gift photos and site photos come as data URLs: allow bigger bodies there, and only once signed in.
  const adminOnly = (req, res, next) => {
    if (!fromThisSite(req)) return res.status(403).json({ error: 'Pedido recusado.' });
    if (!auth.isAdmin(req)) return res.status(401).json({ error: 'Faça login.' });
    next();
  };
  app.use(['/api/admin/catalog', '/api/admin/site/photo', '/api/admin/site/outfits', '/api/admin/invites/:id/share-image'], adminOnly, express.json({ limit: '3mb' }));
  // The song arrives as the raw file (up to 12 MB), with its name in a header.
  app.post('/api/admin/site/music', adminOnly, express.raw({ type: () => true, limit: MAX_AUDIO_BYTES + 1024 }), asyncRoute(async (req, res) => {
    let name = String(req.get('x-file-name') || '');
    try { name = decodeURIComponent(name); } catch { /* not encoded: as it came */ }
    name = name.replace(/\.[a-z0-9]{2,4}$/i, '');
    res.set('Cache-Control', 'no-store');
    res.json(await site.addSong(req.body, req.get('content-type'), name));
  }));
  app.use(express.json({ limit: '50kb' }));

  /* ---------------- pages ---------------- */

  // Pages ask for this version's scripts and styles, so nobody mixes a new page with files their
  // browser kept from before an update.
  const version = String(env.RENDER_GIT_COMMIT || Date.now().toString(36)).slice(0, 10);
  const withVersion = (html) => html.replace(/((?:src|href)="\/(?!config\.js)[\w/.-]+\.(?:js|css))"/g, `$1?v=${version}"`);
  const readPage = async (file) => withVersion(await readFile(path.join(PUBLIC_DIR, file), 'utf8'));

  // A page with its link preview (title, text and photo) filled in: see lib/share.js.
  async function sendPage(req, res, file, kind, invite = null, lang = 'pt') {
    const [html, source] = await Promise.all([readPage(file), site.shareSource()]);
    const origin = originOf(req);
    // A guest's page asks for the wedding's details with their code: see /config.js. The open site never has
    // them, whoever looks at it; only its preview in the admin (?preview) does, for the couple.
    const details = invite ? `?c=${encodeURIComponent(invite.token)}` : req.query.preview === undefined ? '?open' : '';
    const opening = file.match(/^conceitos\/(\w+)\./)?.[1];
    // The photos written into the page follow the same rule as its details: the day's own only for a guest or the couple.
    const shown = invite || (req.query.preview !== undefined && auth.isAdmin(req)) ? source.site : openPhotos(source.site);
    const page = firstPaint(html, shown, opening).replace('src="/config.js"', `src="/config.js${details}"`);
    res.type('html').send(withShare(page, shareFor({ kind, invite, lang, ...source }), { origin, url: origin + req.path }));
  }

  // Personalized invitation link: /c/<token>
  // It opens with the invite's own opening, else the couple's default. `?noenvelope` (the
  // way every opening leads on) always goes to the site itself.
  app.get('/c/:token', asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const invite = await inviteOf(req, req.params.token);
    // A code that is nobody's (a typo, an invite that was removed) leads to the open site.
    if (!invite) return res.redirect(302, '/');
    if (req.query.noenvelope !== undefined) return sendPage(req, res, 'index.html', 'invite', invite);
    const opening = (OPENINGS.includes(invite.opening) && invite.opening) || (await defaultOpening());
    await sendPage(req, res, `conceitos/${opening}.html`, 'invite', invite);
  }));
  // The open site, for people who weren't invited. `/` is in the visitor's language; /pt, /en and /es are
  // the same page in that one, with a preview to match, to send to each person.
  app.get(['/', ...LANGS.map((l) => `/${l}`)], asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-cache');
    await sendPage(req, res, 'index.html', 'site', null, req.path.slice(1, 3) || 'pt');
  }));
  // The gift list on its own page, to share with anyone (also people who weren't invited).
  // Same page as the site; the browser shows only the list. Its own title for link previews.
  app.get('/presentes', asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-cache');
    await sendPage(req, res, 'index.html', 'gifts');
  }));
  for (const page of ['admin', 'obrigado']) {
    app.get(`/${page}`, asyncRoute(async (_req, res) => {
      res.set('Cache-Control', 'no-cache');
      const html = await readPage(`${page}.html`);
      res.type('html').send(page === 'admin' ? html : firstPaint(html, openPhotos((await site.shareSource()).site)).replace('src="/config.js"', 'src="/config.js?open"'));
    }));
  }
  // The wedding's details with the couple's edits from the admin (texts, photos, order, music).
  // Where and at what time it is goes only to guests (?c=<their code>) and to the couple. `?open`: the
  // open site, the same for everyone, also for the couple logged in to the admin.
  app.get('/config.js', asyncRoute(async (req, res) => {
    const invite = await inviteOf(req, req.query.c);
    const guest = Boolean(invite) || (req.query.open === undefined && auth.isAdmin(req));
    // What a guest or the couple gets is theirs alone: nothing between them and the site keeps a copy.
    res.set('Cache-Control', guest ? 'private, no-store' : 'no-cache');
    res.set('Vary', 'Cookie');
    res.type('application/javascript').send(await site.configScript({ guest, invite }));
  }));
  // The three openings and their gallery are for the couple (the panel shows them in frames). A guest's
  // own opening comes from /c/<code>; anyone else has nothing to see there.
  // The address is read the way the file server below will read it (decoded, dots and doubled slashes resolved).
  const OPENING_PAGE = /^\/conceitos(?:\/(?:(?:index|envelope|fita|postal)(?:\.html)?)?)?\/?$/i;
  app.use((req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) || auth.isAdmin(req)) return next();
    let asked;
    // Resolved exactly as the file server does (its own normalize), and only then are backslashes read as slashes.
    try { asked = path.normalize(decodeURIComponent(req.path)).replace(/\\/g, '/'); } catch { return next(); }
    return OPENING_PAGE.test(asked) ? res.redirect(302, '/') : next();
  });
  // Pages and scripts are asked for again on every visit (a short "still the same?" to the server), so
  // a page never runs an older script than the server it talks to; pictures and fonts are kept an hour.
  app.use(express.static(PUBLIC_DIR, {
    extensions: ['html'],
    maxAge: '1h',
    setHeaders: (res, file) => { if (/\.(?:js|css|html)$/i.test(file)) res.set('Cache-Control', 'no-cache'); },
  }));
  // Smooth-scroll library (MIT), served from node_modules.
  app.get('/vendor/lenis.min.js', (_req, res) => res.sendFile('lenis.min.js', { root: VENDOR }));

  /* ---------------- public API ---------------- */

  app.get('/api/gifts', asyncRoute(async (req, res) => {
    const { catalog } = await catalogFor(req, req.query);
    res.set('Cache-Control', 'no-store');
    res.json({
      ...publicCatalog(catalog),
      payments: { pix: pixEnabled, card: Boolean(stripe), stripePix: Boolean(stripe && env.STRIPE_ENABLE_PIX === 'true') },
    });
  }));

  // Photos the couple uploaded for the gift list.
  app.get('/media/:id', asyncRoute(async (req, res) => {
    const media = await giftList.getMedia(req.params.id);
    if (!media) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.set('Accept-Ranges', 'bytes');
    // A file never changes under its name: the name is its version (and nothing is hashed on each request).
    res.set('ETag', `"${req.params.id}"`);
    // An uploaded file is only ever a picture or a song, even if someone opens its address directly.
    // (Opened by itself, the browser's own viewer still shows the picture or plays the song: it keeps
    // its origin to read the file, and no script ever runs: the sandbox allows none, nor does default-src.)
    res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox allow-same-origin");
    res.type(media.mime);
    // Audio players (Safari above all) ask for the song in byte ranges.
    const size = media.body.length;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') || '');
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) return res.status(416).set('Content-Range', `bytes */${size}`).end();
      res.status(206).set('Content-Range', `bytes ${start}-${end}/${size}`);
      return res.send(media.body.subarray(start, end + 1));
    }
    res.send(media.body);
  }));

  app.get('/api/invite/:token', asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (guessing(req)) return tooMany(res);
    const invite = await inviteOf(req, req.params.token);
    if (!invite) return res.status(404).json({ error: 'Convite não encontrado.' });
    // ?preview: the couple looking at it from the admin, which is not the guest opening it.
    if (!invite.opened_at && req.query.preview === undefined) await db.run('UPDATE invites SET opened_at = ? WHERE id = ?', [now(), invite.id]);
    res.json({
      name: invite.name, seats: invite.seats, status: invite.status,
      lang: normalizeLang(invite.lang), giftMode: invite.gift_mode === 'simple' ? 'simple' : 'items',
      currency: currencyOf(invite),
      letter: invite.letter_text ? { title: invite.letter_title || null, text: invite.letter_text } : null,
    });
  }));

  // One tap: the invite is for exactly `seats` people — they either all come or decline.
  app.post('/api/invite/:token/rsvp', asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (guessing(req)) return tooMany(res);
    const invite = await inviteOf(req, req.params.token);
    if (!invite) return res.status(404).json({ error: 'Convite não encontrado.' });
    if (!limit.rsvp.take(invite.id)) return tooMany(res);
    const answer = req.body?.attending;
    if (!['yes', 'no'].includes(answer)) throw new BadRequest('Resposta inválida.');
    const count = answer === 'yes' ? invite.seats : 0;
    await db.run('UPDATE invites SET status = ?, confirmed_count = ?, responded_at = ? WHERE id = ?', [answer, count, now(), invite.id]);
    res.json({ ok: true, status: answer, seats: invite.seats });
  }));

  // Paying: always the currency the browser showed. The openings' quick Pix sends none: it is in reais,
  // like everything a guest types there, unless the invite itself is in another currency.
  const shownIn = (body) => ({ invite: body?.invite, currency: body?.currency });

  app.post('/api/pix', asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!pixEnabled) return res.status(503).json({ error: 'Pix ainda não foi configurado pelos noivos.' });
    const who = visitor(req);
    if (!limit.pay.take(who) || inviteRefused(req)) return tooMany(res);
    const { invite, catalog } = await catalogFor(req, shownIn(req.body));
    const { brlTotal: total } = priceCart(catalog, req.body); // Pix is always in reais
    if (!limit.pixCode.take(invite ? `invite ${invite.id}` : who)) return tooMany(res);
    const txid = 'PRESENTE' + randomBytes(4).toString('hex').toUpperCase();
    // The code carries the receiver's city. Without an invite nobody learns where the couple is
    // (banks find the account by the key; the city in the code is only a label).
    const city = invite ? env.PIX_CITY : env.PIX_CITY_PUBLIC || 'Brasil';
    const payload = buildPixPayload({ key: env.PIX_KEY, name: env.PIX_RECEIVER_NAME, city, amount: total, txid });
    const qrSvg = await QRCode.toString(payload, {
      type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#2b2a26', light: '#ffffff' },
    });
    // `sig` proves the reference came from here, for "já fiz o Pix" (below).
    res.json({ total, payload, qrSvg, txid, sig: auth.stamp('pix', txid), receiver: env.PIX_RECEIVER_NAME, key: env.PIX_KEY });
  }));

  // Guest clicked "Já fiz o Pix": record it as pending until the couple sees it in the bank.
  // Only for a Pix code this site made (its reference comes signed), and a limited number of times:
  // nobody can fill the couple's list with gifts that were never sent.
  app.post('/api/pix/sent', asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!pixEnabled) return res.status(503).json({ error: 'Pix ainda não foi configurado pelos noivos.' });
    const who = visitor(req);
    if (!limit.pay.take(who) || inviteRefused(req)) return tooMany(res);
    const txid = typeof req.body?.txid === 'string' ? req.body.txid : '';
    // A page opened just before this version went live still runs the script of the version before,
    // which sends no signature at all: its note is taken until PIX_UNSIGNED_UNTIL (every limit still applies).
    const fromBefore = req.body?.sig === undefined && Date.now() < PIX_UNSIGNED_UNTIL;
    if (!/^PRESENTE[0-9A-F]{8}$/.test(txid) || !(fromBefore || auth.checkStamp('pix', txid, req.body?.sig))) throw new BadRequest('Referência do Pix inválida.');
    // Already written down (a second tap, a page sent again): nothing more to do, and nothing is spent.
    if (await db.get('SELECT id FROM gifts WHERE reference = ?', [txid])) return res.json({ ok: true });
    const { invite, catalog } = await catalogFor(req, shownIn(req.body));
    const { lines, brlCents } = priceCart(catalog, req.body);
    const allowed = invite
      ? spend([limit.pixSentInviteHour, invite.id], [limit.pixSentInviteDay, invite.id])
      : spend([limit.pixSentHour, who], [limit.pixSentDay, who], [limit.pixSentAllHour, 'all'], [limit.pixSentAllDay, 'all']);
    if (!allowed) return tooMany(res);
    // This one outlives a restart: with too many of the last day still to be checked, no more are
    // written down (the Pix itself, if there was one, is in the bank all the same; the page then asks
    // the giver to tell the couple). Strangers never use up a guest's room.
    const dayAgo = new Date(Date.now() - DAY).toISOString();
    const waiting = await db.get(
      `SELECT COUNT(*) AS n FROM gifts WHERE method = 'pix' AND status = 'pending' AND created_at >= ? AND ${invite ? 'invite_id = ?' : 'invite_id IS NULL'}`,
      invite ? [dayAgo, invite.id] : [dayAgo],
    );
    if (limited && Number(waiting.n) >= (invite ? 20 : 200)) {
      console.warn(`Pix: a "já fiz o Pix" was not written down (${waiting.n} still waiting ${invite ? 'on one invite' : 'without an invite'})`);
      return res.json({ ok: true, recorded: false });
    }
    await db.run(
      `INSERT INTO gifts (id, invite_id, guest_name, message, method, amount_cents, items, status, reference, created_at)
       VALUES (?, ?, ?, ?, 'pix', ?, ?, 'pending', ?, ?)
       ON CONFLICT (reference) DO NOTHING`,
      [
        randomUUID(),
        invite?.id ?? null,
        cleanText(req.body?.name, 80) || invite?.name || null,
        cleanText(req.body?.message, 450) || null,
        brlCents,
        describeLines(lines),
        txid,
        now(),
      ],
    );
    res.json({ ok: true });
  }));

  app.post('/api/checkout', asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!stripe) return res.status(503).json({ error: 'Pagamento com cartão ainda não foi configurado.' });
    const who = visitor(req);
    if (!limit.pay.take(who) || inviteRefused(req)) return tooMany(res);
    const { invite, catalog } = await catalogFor(req, shownIn(req.body));
    const { lines, total, brlCents } = priceCart(catalog, req.body);
    if (total < catalog.cardMin) throw new BadRequest('Valor abaixo do mínimo para cartão.');
    // Each call opens a payment at Stripe: few per invite, fewer for someone without one (this is what
    // keeps anyone from using the site to try stolen cards).
    const allowed = invite
      ? spend([limit.cardInviteHour, invite.id], [limit.cardInviteDay, invite.id])
      : spend([limit.cardTen, who], [limit.cardDay, who], [limit.cardAllTen, 'all'], [limit.cardAllDay, 'all']);
    if (!allowed) {
      if (!invite && (limit.cardAllTen.blocked('all') || limit.cardAllDay.blocked('all'))) console.warn('Card: the shared limit for checkouts without an invite is used up');
      return tooMany(res, 'Muitas tentativas com cartão em pouco tempo. Tente de novo mais tarde, ou use o Pix.');
    }
    const reais = catalog.currency === 'BRL';
    const guestName = cleanText(req.body?.name, 80) || invite?.name || '';
    const message = cleanText(req.body?.message, 450);
    const origin = originOf(req);
    const lang = normalizeLang(req.body?.lang || invite?.lang);

    const allowedTypes = ['card'];
    if (reais && env.STRIPE_ENABLE_PIX === 'true') allowedTypes.push('pix');
    const metadata = {
      guest_name: guestName,
      message,
      invite_token: invite?.token ?? '',
      items: describeLines(lines),
      total: `${catalog.currency} ${total.toFixed(2)}`,
      brl_cents: String(brlCents),
    };

    const order = {
      mode: 'payment',
      expires_at: Math.floor(Date.now() / 1000) + 2 * 60 * 60, // an unpaid checkout closes in two hours, not a day
      locale: { pt: 'pt-BR', en: 'en', es: 'es' }[lang],
      allowed_payment_method_types: allowedTypes,
      line_items: lines.map((line) => ({
        quantity: line.qty,
        price_data: {
          currency: catalog.currency.toLowerCase(),
          unit_amount: Math.round(line.unitAmount * 100),
          product_data: { name: line.titles?.[lang] || line.title },
        },
      })),
      // In dollars or pesos the guest pays exactly what the page showed: no conversion by Stripe on top.
      ...(!reais && { adaptive_pricing: { enabled: false } }),
      ...(reais && env.STRIPE_CARD_INSTALLMENTS === 'true' && { payment_method_options: { card: { installments: { enabled: true } } } }),
      submit_type: 'pay',
      metadata,
      payment_intent_data: {
        description: `Presente de casamento${guestName ? ` de ${guestName}` : ''}`,
        metadata: { guest_name: guestName, message, invite_token: metadata.invite_token },
      },
      success_url: `${origin}/obrigado?metodo=cartao&lang=${lang}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/${invite ? `c/${invite.token}` : lang}#presentes`,
    };
    let session;
    try {
      session = await stripe.checkout.sessions.create(order);
    } catch (err) {
      // What Stripe answered stays in the server's log; the guest only learns it did not work.
      console.error('Stripe checkout failed:', err?.type || '', err?.code || '', err?.message || err);
      return res.status(502).json({ error: 'Não foi possível abrir o pagamento com cartão agora. Tente de novo em instantes, ou use o Pix.' });
    }
    res.json({ url: session.url });
  }));

  // Called by the thank-you page, so card gifts are recorded even without a webhook configured.
  // It only answers whether the gift is paid. A gift already written down is answered from here,
  // without asking Stripe again; the questions that do reach Stripe are limited.
  app.get('/api/checkout/confirm', asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = typeof req.query.session_id === 'string' ? req.query.session_id : '';
    if (!stripe || !/^cs_[A-Za-z0-9_]{1,250}$/.test(id)) return res.status(400).json({ error: 'Sessão inválida.' });
    const known = await db.get('SELECT status FROM gifts WHERE reference = ?', [id]);
    if (known?.status === 'paid') return res.json({ paid: true });
    if (!spend([limit.confirm, visitor(req)], [limit.confirmNet, network(req)], [limit.confirmAll, 'all'])) return tooMany(res);
    let session;
    try {
      session = await stripe.checkout.sessions.retrieve(id);
    } catch (err) {
      if (err?.code === 'resource_missing') return res.status(404).json({ error: 'Sessão não encontrada.' });
      console.error('Stripe session lookup failed:', err?.type || '', err?.code || '', err?.message || err);
      return res.status(503).json({ error: 'Não foi possível confirmar agora.' }); // the page asks again
    }
    res.json(await recordStripeSession(session));
  }));

  /* ---------------- admin API ---------------- */

  // "Try again in N minutes", or in a moment when the wait is short.
  const lockedOut = (res, retryAfter = 60) => res.status(429).set('Retry-After', String(retryAfter))
    .json({ error: retryAfter > 90 ? `Muitas tentativas. Tente de novo em ${Math.ceil(retryAfter / 60)} minutos.` : 'Muitas tentativas. Espere alguns segundos e tente de novo.' });

  app.use('/api/admin', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.post('/api/admin/login', asyncRoute(async (req, res) => {
    if (!fromThisSite(req)) return res.status(403).json({ error: 'Pedido recusado.' });
    if (!auth.enabled) return res.status(503).json({ error: 'Defina ADMIN_PASSWORD no servidor para usar o painel.' });
    const who = visitor(req);
    const { ok, locked, retryAfter } = await auth.checkPassword(req.body?.password, who, req, network(req));
    if (locked) return lockedOut(res, retryAfter);
    if (!ok) {
      console.warn(`Admin: wrong password from ${who}`);
      return res.status(401).json({ error: 'Senha incorreta.' });
    }
    auth.issueCookie(res);
    res.json({ ok: true });
  }));

  app.post('/api/admin/logout', (req, res) => {
    if (!fromThisSite(req)) return res.status(403).json({ error: 'Pedido recusado.' });
    auth.clearCookie(res);
    res.json({ ok: true });
  });

  app.use('/api/admin', adminOnly);

  app.get('/api/admin/me', (_req, res) => res.json({ ok: true }));

  /* ---------------- the panel's own security: password and signed-in browsers ---------------- */

  app.get('/api/admin/security', (_req, res) => res.json(auth.status()));

  // The current password is asked again: a browser left open on the panel cannot lock the couple out.
  // One change at a time: a second one sent together is checked against the password just saved.
  app.post('/api/admin/password', asyncRoute((req, res) => auth.exclusive(async () => {
    const who = visitor(req);
    const { ok, locked, retryAfter } = await auth.checkPassword(req.body?.current, who, req, network(req));
    if (locked) return lockedOut(res, retryAfter);
    if (!ok) {
      console.warn(`Admin: wrong current password on a password change from ${who}`);
      return res.status(403).json({ error: 'A senha atual não confere.' });
    }
    const { info } = await site.shareSource();
    let next;
    try {
      next = checkNewPassword(req.body?.next, { couple: [info.couple?.first, info.couple?.second] });
    } catch (err) {
      if (err instanceof WeakPassword) return res.status(400).json({ error: err.message });
      throw err;
    }
    if (auth.isCurrent(req.body.current, next)) return res.status(400).json({ error: 'A senha nova precisa ser diferente da atual.' });
    await auth.setPassword(next);
    auth.issueCookie(res); // this browser stays in; every other one has to type the new password
    console.log('Admin: the password was changed in the panel');
    res.json(auth.status());
  })));

  // "Sair de todos os aparelhos": every browser but this one has to type the password again.
  app.post('/api/admin/sessions/end', asyncRoute(async (_req, res) => {
    await auth.signOutEveryone();
    auth.issueCookie(res);
    res.json({ ok: true });
  }));

  const adminSettings = async () => ({
    opening: await defaultOpening(),
    openings: OPENINGS,
    ...(await giftList.rates().then((r) => ({ usd_rate: r.USD, mxn_rate: r.MXN }))),
  });
  app.get('/api/admin/settings', asyncRoute(async (_req, res) => {
    res.json(await adminSettings());
  }));

  app.put('/api/admin/settings', asyncRoute(async (req, res) => {
    const { opening, usd_rate: usd, mxn_rate: mxn } = req.body || {};
    if ([opening, usd, mxn].every((v) => v === undefined)) throw new BadRequest('Nada para salvar.');
    const next = {
      opening: opening === undefined ? null : parseOpening(opening),
      usd_rate: usd === undefined ? null : parseRate(usd, 'USD'),
      mxn_rate: mxn === undefined ? null : parseRate(mxn, 'MXN'),
    };
    for (const [key, value] of Object.entries(next)) if (value !== null) await setSetting(key, String(value));
    res.json(await adminSettings());
  }));

  app.get('/api/admin/summary', asyncRoute(async (_req, res) => {
    const invites = await db.all('SELECT seats, status, confirmed_count, opened_at FROM invites');
    const gifts = await db.all('SELECT method, amount_cents, status FROM gifts');
    const sum = (rows, pick) => rows.reduce((acc, row) => acc + Number(pick(row) || 0), 0);
    const by = (status) => invites.filter((i) => i.status === status);
    const paid = gifts.filter((g) => g.status === 'paid');
    const pendingPix = gifts.filter((g) => g.status === 'pending' && g.method === 'pix');

    res.json({
      invites: {
        total: invites.length,
        seats: sum(invites, (i) => i.seats),
        opened: invites.filter((i) => i.opened_at).length,
        confirmedInvites: by('yes').length,
        confirmedPeople: sum(by('yes'), (i) => i.confirmed_count),
        declinedInvites: by('no').length,
        declinedSeats: sum(by('no'), (i) => i.seats),
        pendingInvites: by('pending').length,
        pendingSeats: sum(by('pending'), (i) => i.seats),
      },
      money: {
        receivedCents: sum(paid, (g) => g.amount_cents),
        cardCents: sum(paid.filter((g) => g.method === 'card'), (g) => g.amount_cents),
        pixCents: sum(paid.filter((g) => g.method === 'pix'), (g) => g.amount_cents),
        manualCents: sum(paid.filter((g) => g.method === 'manual'), (g) => g.amount_cents),
        pendingPixCents: sum(pendingPix, (g) => g.amount_cents),
        pendingPixCount: pendingPix.length,
        giftsCount: paid.length,
      },
    });
  }));

  app.get('/api/admin/invites', asyncRoute(async (req, res) => {
    const invites = await db.all('SELECT * FROM invites ORDER BY created_at DESC, name');
    const totals = await db.all(
      `SELECT invite_id, SUM(amount_cents) AS cents FROM gifts WHERE status = 'paid' AND invite_id IS NOT NULL GROUP BY invite_id`,
    );
    const giftByInvite = new Map(totals.map((t) => [t.invite_id, Number(t.cents)]));
    const special = await db.all('SELECT invite_id, currency, COUNT(*) AS n FROM invite_prices GROUP BY invite_id, currency');
    const specialByInvite = new Map(special.map((t) => [`${t.invite_id} ${t.currency}`, Number(t.n)]));
    const origin = originOf(req);
    res.json(invites.map((i) => ({
      ...i, link: `${origin}/c/${i.token}`, gift_cents: giftByInvite.get(i.id) || 0,
      currency: currencyOf(i), music: storedPlay(i.music),
      guests: storedNames(i.guest_names), people: peopleOf(i, splitNames), special_prices: specialByInvite.get(`${i.id} ${currencyOf(i)}`) || 0,
    })));
  }));

  app.post('/api/admin/invites', asyncRoute(async (req, res) => {
    const body = req.body || {};
    const people = parsePeople(body.people || []);
    const { lead, moves } = await planMoves(people, body);
    // Someone who already has an invite of their own and receives this one keeps their link.
    const keep = moves.find((m) => m.ends && m.invite.id === people[lead]?.from)?.invite;
    const statuses = new Set(moves.map((m) => m.invite.status));
    const status = moves.length && statuses.size === 1 && people.every((p) => p.from) ? moves[0].invite.status : 'pending';
    const invite = keep || await createInvite({ ...body, giftMode: body.gift_mode ?? body.giftMode });
    const saved = await saveInvite(invite, { ...body, status, people, lead });
    await applyMoves(moves, saved.id);
    res.status(keep ? 200 : 201).json(saved);
  }));

  // Bulk import: one invite per line, "Name; people; phone; language; gifts" (tabs from a spreadsheet also work).
  // language: pt | en | es — gifts: lista/items (gift list) or simples/simple (just a contribution).
  // A family on one line: "Família Silva: João, Maria e Pedro; ; 61 9…" (people = how many names, unless more is given).
  app.post('/api/admin/invites/import', asyncRoute(async (req, res) => {
    const lines = String(req.body?.text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    // A header row pasted from a spreadsheet ("Nome; Pessoas; …") is not a guest.
    if (/^(nome|name|convidados?|convite)\s*([;\t,]|$)/i.test(lines[0] || '')) lines.shift();
    if (lines.length > 500) throw new BadRequest('Importe no máximo 500 linhas por vez.');
    const created = [];
    const errors = [];
    for (const [idx, line] of lines.entries()) {
      const [first, seats, phone, lang, mode] = line.split(/\t|;/).map((p) => p.trim());
      const { name, members } = parseGroupLine(first);
      try {
        const giftMode = /^(simple|simples)$/i.test(mode || '') ? 'simple' : 'items';
        const people = Math.max(Number.parseInt(seats, 10) || 0, members.length, 1);
        created.push(await createInvite({
          name, seats: people, phone, lang: (lang || 'pt').toLowerCase().slice(0, 2), giftMode, guestNames: members,
        }));
      } catch (err) {
        if (!(err instanceof BadRequest)) throw err;
        errors.push(`Linha ${idx + 1}: ${err.message}`);
      }
    }
    res.json({ created: created.length, errors });
  }));

  // Checks where each picked person comes from, before anything is written. `whole`: invites joined
  // as they are, with their seats without a name too.
  async function planMoves(people, { lead, whole }, target = null) {
    if (people.some((p) => !p.name)) throw new BadRequest('Escreva o nome de cada pessoa.');
    const bySource = new Map();
    for (const p of people) if (p.from && p.from !== target) bySource.set(p.from, [...(bySource.get(p.from) || []), p.was]);
    const moves = [];
    for (const [id, names] of bySource) {
      const invite = await db.get('SELECT * FROM invites WHERE id = ?', [id]);
      const all = invite ? peopleOf(invite, splitNames) : [];
      const gone = [];
      for (const name of names) {
        const person = all.find((p) => p.name === name && !gone.includes(p));
        if (!person) throw new BadRequest(`A lista mudou: ${name} não está mais onde estava. Feche e abra de novo.`);
        gone.push(person);
      }
      const joined = Array.isArray(whole) && whole.includes(id) && gone.length === all.length;
      const left = joined ? null : withoutPeople(invite, all, gone);
      moves.push({ invite, left, ends: !left });
    }
    return { moves, lead: Number.isInteger(lead) && people[lead] ? lead : 0 };
  }

  // Takes the people out of the invites they were in. An invite left with nobody ends: its gifts go along.
  async function applyMoves(moves, target) {
    const notes = moves.filter((m) => m.ends && m.invite.id !== target).map((m) => m.invite.notes).filter(Boolean);
    if (notes.length) {
      const kept = (await db.get('SELECT notes FROM invites WHERE id = ?', [target])).notes;
      await db.run('UPDATE invites SET notes = ? WHERE id = ?', [[...new Set([kept, ...notes].filter(Boolean))].join(' · ').slice(0, 300), target]);
    }
    for (const { invite, left } of moves) {
      if (invite.id === target) continue;
      if (left) {
        await db.run(
          'UPDATE invites SET name = ?, seats = ?, phone = ?, confirmed_count = ?, guest_names = ?, guest_phones = ?, guest_lead = ? WHERE id = ?',
          [left.name, left.seats, left.phone, left.confirmed_count, left.guest_names, left.guest_phones, left.guest_lead, invite.id],
        );
        continue;
      }
      await db.run('UPDATE gifts SET invite_id = ? WHERE invite_id = ?', [target, invite.id]);
      await db.run('DELETE FROM invite_prices WHERE invite_id = ?', [invite.id]);
      await db.run('DELETE FROM invites WHERE id = ?', [invite.id]);
      await giftList.dropImage(invite.share_image);
    }
  }

  async function saveInvite(invite, body) {
    const next = {
      name: body.name !== undefined ? cleanText(body.name, 120) : invite.name,
      phone: body.phone !== undefined ? normalizePhone(body.phone) : invite.phone,
      seats: body.seats !== undefined ? parseSeats(body.seats) : invite.seats,
      notes: body.notes !== undefined ? cleanText(body.notes, 300) || null : invite.notes,
      status: body.status !== undefined ? body.status : invite.status,
      lang: body.lang !== undefined ? parseLang(body.lang) : normalizeLang(invite.lang),
      gift_mode: body.gift_mode !== undefined ? parseGiftMode(body.gift_mode) : invite.gift_mode,
      opening: body.opening !== undefined ? parseOpening(body.opening, { allowDefault: true }) : invite.opening ?? null,
      currency: body.currency !== undefined ? parseCurrency(body.currency) : invite.currency ?? null,
      share_title: body.share_title !== undefined ? parseShareTitle(body.share_title) : invite.share_title ?? null,
      share_text: body.share_text !== undefined ? parseShareText(body.share_text) : invite.share_text ?? null,
      letter_title: body.letter_title !== undefined ? cleanText(body.letter_title, 80) || null : invite.letter_title ?? null,
      letter_text: body.letter_text !== undefined ? para(body.letter_text, 4000) || null : invite.letter_text ?? null,
      music: body.music !== undefined ? await site.parseInvitePlay(body.music) : invite.music ?? null,
    };
    if (!next.name) throw new BadRequest('Informe o nome do convite.');
    Object.assign(next, body.people !== undefined
      ? peopleColumns(body.people, body.lead, next.name)
      : { guest_names: invite.guest_names, guest_phones: invite.guest_phones, guest_lead: invite.guest_lead });
    if (!['pending', 'yes', 'no'].includes(next.status)) throw new BadRequest('Status inválido.');
    next.confirmed_count = next.status === 'yes' ? next.seats : 0;
    const respondedAt = next.status !== invite.status ? (next.status === 'pending' ? null : now()) : invite.responded_at;
    await db.run(
      'UPDATE invites SET name = ?, phone = ?, seats = ?, notes = ?, status = ?, lang = ?, gift_mode = ?, opening = ?, guest_names = ?, guest_phones = ?, guest_lead = ?, currency = ?, share_title = ?, share_text = ?, letter_title = ?, letter_text = ?, music = ?, confirmed_count = ?, responded_at = ? WHERE id = ?',
      [next.name, next.phone, next.seats, next.notes, next.status, next.lang, next.gift_mode, next.opening, next.guest_names, next.guest_phones ?? null, next.guest_lead ?? null, next.currency, next.share_title, next.share_text, next.letter_title, next.letter_text, next.music, next.confirmed_count, respondedAt, invite.id],
    );
    return {
      ...invite, ...next, currency: currencyOf(next), music: storedPlay(next.music), guests: storedNames(next.guest_names),
      people: peopleOf({ ...invite, ...next }, splitNames), responded_at: respondedAt,
    };
  }

  // `people` replaces who is in the invite; the ones who were in another invite leave it.
  // `apart`: people taken out of this one who stay on the list, each with an invite of their own.
  app.patch('/api/admin/invites/:id', asyncRoute(async (req, res) => {
    const invite = await db.get('SELECT * FROM invites WHERE id = ?', [req.params.id]);
    if (!invite) return res.status(404).json({ error: 'Convite não encontrado.' });
    const body = req.body || {};
    if (body.people === undefined) return res.json(await saveInvite(invite, body));
    const people = parsePeople(body.people);
    const apart = parsePeople(body.apart || []);
    if (apart.length && !people.length) throw new BadRequest('Deixe pelo menos uma pessoa neste convite.');
    const { lead, moves } = await planMoves(people, body, invite.id);
    const saved = await saveInvite(invite, { ...body, people, lead });
    await applyMoves(moves, invite.id);
    for (const p of apart) {
      const own = await createInvite({ name: p.name, seats: 1, phone: p.phone, lang: saved.lang, giftMode: saved.gift_mode, currency: saved.currency });
      // The family's answer was theirs too.
      if (invite.status !== 'pending') {
        await db.run('UPDATE invites SET status = ?, confirmed_count = ?, opened_at = ?, responded_at = ? WHERE id = ?',
          [invite.status, invite.status === 'yes' ? 1 : 0, invite.opened_at, invite.responded_at, own.id]);
      }
    }
    res.json(saved);
  }));

  // The photo of this invite's link preview: { image_data } to set it, DELETE to follow the general one.
  const setShareImage = async (req, res, image) => {
    const invite = await db.get('SELECT * FROM invites WHERE id = ?', [req.params.id]);
    if (!invite) return res.status(404).json({ error: 'Convite não encontrado.' });
    const src = image ? await giftList.saveImage(image) : null;
    await db.run('UPDATE invites SET share_image = ? WHERE id = ?', [src, invite.id]);
    await giftList.dropImage(invite.share_image);
    return res.json({ share_image: src });
  };
  app.post('/api/admin/invites/:id/share-image', asyncRoute(async (req, res) => {
    if (!req.body?.image_data) throw new BadRequest('Escolha uma foto.');
    await setShareImage(req, res, req.body.image_data);
  }));
  app.delete('/api/admin/invites/:id/share-image', asyncRoute((req, res) => setShareImage(req, res, null)));

  // Prices this invite pays instead of the normal ones: { itemId: price }.
  app.get('/api/admin/invites/:id/prices', asyncRoute(async (req, res) => {
    res.json(await giftList.invitePrices(await db.get('SELECT * FROM invites WHERE id = ?', [req.params.id])));
  }));
  app.put('/api/admin/invites/:id/prices', asyncRoute(async (req, res) => {
    const invite = await db.get('SELECT * FROM invites WHERE id = ?', [req.params.id]);
    if (!invite) return res.status(404).json({ error: 'Convite não encontrado.' });
    res.json(await giftList.setInvitePrices(invite, req.body?.prices));
  }));

  app.delete('/api/admin/invites/:id', asyncRoute(async (req, res) => {
    await db.run('UPDATE gifts SET invite_id = NULL WHERE invite_id = ?', [req.params.id]);
    await db.run('DELETE FROM invite_prices WHERE invite_id = ?', [req.params.id]);
    const gone = await db.get('SELECT share_image FROM invites WHERE id = ?', [req.params.id]);
    const { changes } = await db.run('DELETE FROM invites WHERE id = ?', [req.params.id]);
    await giftList.dropImage(gone?.share_image);
    res.status(changes ? 204 : 404).end();
  }));

  app.get('/api/admin/invites.csv', asyncRoute(async (req, res) => {
    const rows = await db.all('SELECT * FROM invites ORDER BY name');
    const origin = originOf(req);
    // A text that starts like a formula is kept as text when a spreadsheet opens the file.
    const esc = (v) => `"${String(v ?? '').replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`;
    const statusLabel = { pending: 'Aguardando', yes: 'Confirmado', no: 'Não vai' };
    const header = ['Convite', 'Pessoas', 'Resposta', 'Confirmados', 'Idioma', 'Presentes', 'Moeda', 'Telefone', 'Observações', 'Link', 'Abriu o convite', 'Respondeu em'];
    const csv = [header.map(esc).join(';')]
      .concat(rows.map((r) => [
        r.name, r.seats, statusLabel[r.status], r.confirmed_count, normalizeLang(r.lang).toUpperCase(),
        r.gift_mode === 'simple' ? 'Só contribuição' : 'Lista de presentes', currencyOf(r), r.phone, r.notes,
        `${origin}/c/${r.token}`, r.opened_at ? 'Sim' : 'Não', r.responded_at,
      ].map(esc).join(';')))
      .join('\r\n');
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="convidados.csv"');
    res.send('﻿' + csv);
  }));

  app.get('/api/admin/gifts', asyncRoute(async (_req, res) => {
    const gifts = await db.all(
      `SELECT g.*, i.name AS invite_name FROM gifts g LEFT JOIN invites i ON i.id = g.invite_id ORDER BY g.created_at DESC`,
    );
    res.json(gifts);
  }));

  // Manual entry: cash in an envelope, a Pix sent outside the site, etc.
  app.post('/api/admin/gifts', asyncRoute(async (req, res) => {
    const amount = Math.round(Number(req.body?.amount) * 100);
    if (!Number.isInteger(amount) || amount <= 0 || amount > 100_000_000) throw new BadRequest('Valor inválido.');
    const invite = req.body?.invite_id ? await db.get('SELECT id, name FROM invites WHERE id = ?', [req.body.invite_id]) : null;
    const gift = {
      id: randomUUID(),
      invite_id: invite?.id ?? null,
      guest_name: cleanText(req.body?.guest_name, 80) || invite?.name || null,
      message: cleanText(req.body?.message, 450) || null,
      amount_cents: amount,
      created_at: now(),
    };
    if (!gift.guest_name) throw new BadRequest('Informe quem deu o presente.');
    await db.run(
      `INSERT INTO gifts (id, invite_id, guest_name, message, method, amount_cents, items, status, reference, created_at, paid_at)
       VALUES (?, ?, ?, ?, 'manual', ?, NULL, 'paid', NULL, ?, ?)`,
      [gift.id, gift.invite_id, gift.guest_name, gift.message, gift.amount_cents, gift.created_at, gift.created_at],
    );
    res.status(201).json(gift);
  }));

  app.patch('/api/admin/gifts/:id', asyncRoute(async (req, res) => {
    const status = req.body?.status;
    if (!['pending', 'paid'].includes(status)) throw new BadRequest('Status inválido.');
    const { changes } = await db.run('UPDATE gifts SET status = ?, paid_at = ? WHERE id = ?', [
      status, status === 'paid' ? now() : null, req.params.id,
    ]);
    res.status(changes ? 200 : 404).json({ ok: Boolean(changes) });
  }));

  app.delete('/api/admin/gifts/:id', asyncRoute(async (req, res) => {
    const { changes } = await db.run('DELETE FROM gifts WHERE id = ?', [req.params.id]);
    res.status(changes ? 204 : 404).end();
  }));

  /* ---------------- the site itself: texts, photos, order, music ---------------- */

  app.get('/api/admin/site', asyncRoute(async (_req, res) => res.json(await site.adminSite())));
  app.put('/api/admin/site', asyncRoute(async (req, res) => res.json(await site.save(req.body))));
  app.post('/api/admin/site/photo', asyncRoute(async (req, res) => res.json(await site.setPhoto(String(req.body?.slot), req.body?.image_data, req.body))));
  app.put('/api/admin/site/focus/:slot', asyncRoute(async (req, res) => res.json(await site.setFocus(req.params.slot, req.body?.focus))));
  app.delete('/api/admin/site/photo/:slot', asyncRoute(async (req, res) => res.json(await site.resetPhoto(req.params.slot))));
  app.post('/api/admin/site/outfits', asyncRoute(async (req, res) => res.json(await site.addOutfit(req.body?.image_data))));
  app.put('/api/admin/site/outfits', asyncRoute(async (req, res) => res.json(await site.changeOutfit(req.body))));
  app.delete('/api/admin/site/outfits', asyncRoute(async (_req, res) => res.json(await site.resetOutfits())));
  app.put('/api/admin/site/music', asyncRoute(async (req, res) => res.json(await site.changeSong(req.body))));
  app.put('/api/admin/site/music/play', asyncRoute(async (req, res) => res.json(await site.setPlay(req.body))));

  /* ---------------- gift list (what guests can give) ---------------- */

  app.get('/api/admin/catalog', asyncRoute(async (_req, res) => res.json(await giftList.adminList())));
  app.post('/api/admin/catalog', asyncRoute(async (req, res) => res.status(201).json(await giftList.create(req.body))));
  app.put('/api/admin/catalog/order', asyncRoute(async (req, res) => {
    await giftList.reorder(req.body?.ids);
    res.json(await giftList.adminList());
  }));
  app.patch('/api/admin/catalog/:id', asyncRoute(async (req, res) => {
    const item = await giftList.update(req.params.id, req.body);
    if (!item) return res.status(404).json({ error: 'Presente não encontrado.' });
    res.json(item);
  }));
  app.delete('/api/admin/catalog/:id', asyncRoute(async (req, res) => {
    res.status((await giftList.remove(req.params.id)) ? 204 : 404).end();
  }));

  /* ---------------- errors ---------------- */

  app.use((err, _req, res, _next) => {
    if (err instanceof BadRequest) return res.status(400).json({ error: err.message });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Arquivo grande demais.' });
    // A request that is wrong in itself (a broken address, an unknown encoding): the server's own
    // errors of that kind say so with `expose`. Not Stripe's, which also carry a 4xx status.
    const status = err?.status ?? err?.statusCode;
    if ((err?.expose === true || err instanceof URIError) && status >= 400 && status < 500) return res.status(status).json({ error: 'Pedido inválido.' });
    console.error(err);
    res.status(500).json({ error: 'Algo deu errado. Tente de novo em instantes.' });
  });

  return app;
}
