import express from 'express';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, randomUUID, randomInt } from 'node:crypto';
import QRCode from 'qrcode';
import { buildPixPayload } from './pix.js';
import { peopleColumns, peopleOf, storedNames, withoutPeople } from './people.js';
import { BadRequest, CURRENCIES, currencyOf, describeLines, normalizeLang, LANGS, priceCart, publicCatalog } from './catalog.js';
import { parseShareText, parseShareTitle, shareFor, withShare } from './share.js';
import { firstPaint } from './first-paint.js';
import { createGiftList, parseRate } from './gift-list.js';
import { createSite, para, MAX_AUDIO_BYTES, storedPlay } from './site.js';
import { createAuth } from './auth.js';

const PUBLIC_DIR = new URL('../public', import.meta.url).pathname;
const TOKEN_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

const now = () => new Date().toISOString();
const cleanText = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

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

const LENIS = fileURLToPath(new URL('../node_modules/lenis/dist/lenis.min.js', import.meta.url));

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/**
 * @param {object} opts
 * @param {object} opts.db       storage from lib/db.js
 * @param {object} opts.env      environment-like config
 * @param {object} [opts.stripe] Stripe client (optional)
 */
export function createApp({ db, env = {}, stripe = null }) {
  const giftList = createGiftList(db);
  const site = createSite(db, { saveImage: giftList.saveImage, dropMedia: giftList.dropImage, whatsapp: env.WHATSAPP });
  const pixEnabled = Boolean(env.PIX_KEY && env.PIX_RECEIVER_NAME && env.PIX_CITY);
  const auth = createAuth({
    password: env.ADMIN_PASSWORD,
    secret: env.SESSION_SECRET,
    secure: env.NODE_ENV === 'production',
  });

  const app = express();
  app.disable('x-powered-by');
  app.locals.ready = giftList.ready; // the gift list is copied into the database on first start
  app.set('trust proxy', 1);

  const originOf = (req) => env.PUBLIC_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;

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

  const findInviteByToken = (token) =>
    typeof token === 'string' && token.length <= 20 ? db.get('SELECT * FROM invites WHERE token = ?', [token]) : null;
  // The gift list with the prices this invite pays (its own prices, if the couple set any).
  // `lang`: the language the page is in; `currency`: the one its prices were shown in.
  const catalogForToken = async ({ invite: token, lang, currency } = {}) => {
    const invite = await findInviteByToken(token);
    return { invite, catalog: await giftList.catalogFor(invite, { lang, currency }) };
  };

  async function getSetting(key, fallback) {
    const row = await db.get('SELECT value FROM settings WHERE key = ?', [key]);
    return row ? row.value : fallback;
  }
  const setSetting = (key, value) =>
    db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, value]);
  const defaultOpening = async () => {
    const value = await getSetting('opening', DEFAULT_OPENING);
    return OPENINGS.includes(value) ? value : DEFAULT_OPENING;
  };

  async function recordStripeSession(session) {
    const paid = session.payment_status === 'paid';
    const meta = session.metadata || {};
    const currency = String(session.currency || 'brl').toUpperCase();
    const charged = session.amount_total ?? 0;
    // A gift in dollars counts in the totals at the rate of the moment it was given.
    const brlCents = currency === 'BRL' ? charged : Number(meta.brl_cents) || 0;
    const invite = meta.invite_token ? await findInviteByToken(meta.invite_token) : null;
    await db.run(
      `INSERT INTO gifts (id, invite_id, guest_name, message, method, amount_cents, items, status, reference, created_at, paid_at, paid_currency, paid_cents)
       VALUES (?, ?, ?, ?, 'card', ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (reference) DO UPDATE SET status = excluded.status, paid_at = excluded.paid_at`,
      [
        randomUUID(),
        invite?.id ?? null,
        meta.guest_name || invite?.name || null,
        meta.message || null,
        brlCents,
        meta.items || null,
        paid ? 'paid' : 'pending',
        session.id,
        now(),
        paid ? now() : null,
        currency,
        charged,
      ],
    );
    return { paid, guestName: meta.guest_name || invite?.name || '' };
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

  // Gift photos and site photos come as data URLs: allow bigger bodies there, and only once signed in.
  const adminOnly = (req, res, next) => (auth.isAdmin(req) ? next() : res.status(401).json({ error: 'Faça login.' }));
  app.use(['/api/admin/catalog', '/api/admin/site/photo', '/api/admin/site/outfits', '/api/admin/invites/:id/share-image'], adminOnly, express.json({ limit: '3mb' }));
  // The song arrives as the raw file (up to 12 MB), with its name in a header.
  app.post('/api/admin/site/music', adminOnly, express.raw({ type: () => true, limit: MAX_AUDIO_BYTES + 1024 }), asyncRoute(async (req, res) => {
    const name = decodeURIComponent(String(req.get('x-file-name') || '')).replace(/\.[a-z0-9]{2,4}$/i, '');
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
    const page = firstPaint(html, source.site, opening).replace('src="/config.js"', `src="/config.js${details}"`);
    res.type('html').send(withShare(page, shareFor({ kind, invite, lang, ...source }), { origin, url: origin + req.path }));
  }

  // Personalized invitation link: /c/<token>
  // It opens with the invite's own opening, else the couple's default. `?noenvelope` (the
  // way every opening leads on) always goes to the site itself.
  app.get('/c/:token', asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const invite = await findInviteByToken(req.params.token);
    if (req.query.noenvelope !== undefined) return sendPage(req, res, 'index.html', invite ? 'invite' : 'site', invite);
    const opening = (invite && OPENINGS.includes(invite.opening) && invite.opening) || (await defaultOpening());
    await sendPage(req, res, `conceitos/${opening}.html`, invite ? 'invite' : 'site', invite);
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
      res.type('html').send(page === 'admin' ? html : firstPaint(html, (await site.shareSource()).site).replace('src="/config.js"', 'src="/config.js?open"'));
    }));
  }
  // The wedding's details with the couple's edits from the admin (texts, photos, order, music).
  // Where and at what time it is goes only to guests (?c=<their code>) and to the couple. `?open`: the
  // open site, the same for everyone, also for the couple logged in to the admin.
  app.get('/config.js', asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.set('Vary', 'Cookie');
    const invite = await findInviteByToken(req.query.c);
    res.type('application/javascript').send(await site.configScript({ guest: Boolean(invite) || (req.query.open === undefined && auth.isAdmin(req)), invite }));
  }));
  app.use(express.static(PUBLIC_DIR, { extensions: ['html'], maxAge: '1h' }));
  // Smooth-scroll library (MIT), served from node_modules.
  app.get('/vendor/lenis.min.js', (_req, res) => res.sendFile(LENIS));

  /* ---------------- public API ---------------- */

  app.get('/api/gifts', asyncRoute(async (req, res) => {
    const { catalog } = await catalogForToken(req.query);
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
    const invite = await findInviteByToken(req.params.token);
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
    const invite = await findInviteByToken(req.params.token);
    if (!invite) return res.status(404).json({ error: 'Convite não encontrado.' });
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
    if (!pixEnabled) return res.status(503).json({ error: 'Pix ainda não foi configurado pelos noivos.' });
    const { catalog } = await catalogForToken(shownIn(req.body));
    const { brlTotal: total } = priceCart(catalog, req.body); // Pix is always in reais
    const txid = 'PRESENTE' + randomBytes(4).toString('hex').toUpperCase();
    const payload = buildPixPayload({ key: env.PIX_KEY, name: env.PIX_RECEIVER_NAME, city: env.PIX_CITY, amount: total, txid });
    const qrSvg = await QRCode.toString(payload, {
      type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#2b2a26', light: '#ffffff' },
    });
    res.json({ total, payload, qrSvg, txid, receiver: env.PIX_RECEIVER_NAME, key: env.PIX_KEY });
  }));

  // Guest clicked "Já fiz o Pix": record it as pending until the couple sees it in the bank.
  app.post('/api/pix/sent', asyncRoute(async (req, res) => {
    const { invite, catalog } = await catalogForToken(shownIn(req.body));
    const { lines, brlCents } = priceCart(catalog, req.body);
    const txid = cleanText(req.body?.txid, 40);
    if (!/^PRESENTE[0-9A-F]{8}$/.test(txid)) throw new BadRequest('Referência do Pix inválida.');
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
    if (!stripe) return res.status(503).json({ error: 'Pagamento com cartão ainda não foi configurado.' });
    const { invite, catalog } = await catalogForToken(shownIn(req.body));
    const { lines, total, brlCents } = priceCart(catalog, req.body);
    if (total < catalog.cardMin) throw new BadRequest('Valor abaixo do mínimo para cartão.');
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

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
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
    });

    res.json({ url: session.url });
  }));

  // Called by the thank-you page, so card gifts are recorded even without a webhook configured.
  app.get('/api/checkout/confirm', asyncRoute(async (req, res) => {
    const id = String(req.query.session_id || '');
    if (!stripe || !/^cs_[A-Za-z0-9_]+$/.test(id)) return res.status(400).json({ error: 'Sessão inválida.' });
    const session = await stripe.checkout.sessions.retrieve(id);
    const result = await recordStripeSession(session);
    res.json(result);
  }));

  /* ---------------- admin API ---------------- */

  app.post('/api/admin/login', (req, res) => {
    if (!auth.enabled) return res.status(503).json({ error: 'Defina ADMIN_PASSWORD no servidor para usar o painel.' });
    const { ok, locked } = auth.checkPassword(req.body?.password, req.ip);
    if (locked) return res.status(429).json({ error: 'Muitas tentativas. Tente de novo em 15 minutos.' });
    if (!ok) return res.status(401).json({ error: 'Senha incorreta.' });
    auth.issueCookie(res);
    res.json({ ok: true });
  });

  app.post('/api/admin/logout', (_req, res) => {
    auth.clearCookie(res);
    res.json({ ok: true });
  });

  app.use('/api/admin', (req, res, next) => {
    if (!auth.isAdmin(req)) return res.status(401).json({ error: 'Faça login.' });
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/admin/me', (_req, res) => res.json({ ok: true }));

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
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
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
    console.error(err);
    res.status(500).json({ error: 'Algo deu errado. Tente de novo em instantes.' });
  });

  return app;
}
