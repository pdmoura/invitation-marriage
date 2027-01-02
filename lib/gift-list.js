// The gift list ("lista de presentes"), kept in the database so the couple can add,
// remove and edit items from the admin: name, description, photo and price. The first
// start copies data/gifts.json into the table; after that the table is the source.
//
// A price can also be changed for one invite (invite_prices): that family sees, and pays,
// its own price, while everyone else sees the item's normal price.
import { existsSync, readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { BadRequest, CARD_MIN, CURRENCIES, CUSTOM_AMOUNT, LANGS, convert, currencyFor, currencyOf, normalizeLang, parseFocus } from './catalog.js';
import { whole } from './text.js';

const root = new URL('../', import.meta.url);
const MAX_PRICE_CENTS = 100_000_00; // R$ 100.000
const DEFAULT_RATES = { USD: 5.7, MXN: 0.3 }; // reais per dollar and per Mexican peso until the couple sets theirs
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_IMAGE_BYTES = 1_500_000;
const TAGS = ['popular', 'cheap'];

const now = () => new Date().toISOString();
const clean = (value, max) => whole(String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)).trim();

export function parsePriceCents(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = typeof value === 'number' ? String(value) : String(value).replace(/[R$\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const cents = Math.round(Number(text) * 100);
  if (!Number.isInteger(cents) || cents < 100 || cents > MAX_PRICE_CENTS) throw new BadRequest('Preço inválido (de 1 a 100.000).');
  return cents;
}

// "5,70" or 5.7 → reais per dollar; "0,30" → reais per peso. The limits catch a rate typed upside down.
const RATE_LIMITS = { USD: [1, 100, '5,70'], MXN: [0.03, 0.99, '0,30'] };
export function parseRate(value, currency) {
  const rate = Math.round(Number(String(value ?? '').trim().replace(',', '.')) * 10000) / 10000;
  const [min, max, example] = RATE_LIMITS[currency];
  if (!Number.isFinite(rate) || rate < min || rate > max) throw new BadRequest(`Cotação inválida. Use algo como ${example}.`);
  return rate;
}

function slug(text) {
  const base = String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'presente';
  return `${base}-${randomBytes(2).toString('hex')}`;
}

// { pt, en, es } from the admin form. `lang` is the one the couple wrote in, the only one that must
// be there: the site shows it in place of a missing translation. Translations may run a bit longer.
function localized(input, max, lang, { required = false, label = 'nome' } = {}) {
  const src = input && typeof input === 'object' ? input : { [lang]: input };
  const out = {};
  for (const l of LANGS) {
    const value = clean(src[l], l === lang ? max : Math.round(max * 1.5));
    if (value) out[l] = value;
  }
  if (required && !out[lang]) throw new BadRequest(`Informe o ${label} do presente.`);
  return out;
}

const focusJson = (value) => { const focus = parseFocus(value); return focus && JSON.stringify(focus); };

function parseJson(text) {
  try { return JSON.parse(text || '{}'); } catch { return {}; }
}

export function createGiftList(db) {
  const file = JSON.parse(readFileSync(new URL('data/gifts.json', root), 'utf8'));

  // Copy data/gifts.json in once. A flag in settings stops it coming back if the couple
  // later removes every item on purpose.
  const ready = (async () => {
    if (await db.get(`SELECT value FROM settings WHERE key = 'catalog_seeded'`)) return;
    const existing = await db.get('SELECT COUNT(*) AS n FROM catalog_items');
    if (!Number(existing.n)) {
      for (const [position, item] of file.items.entries()) {
        const image = existsSync(new URL(`public/img/gifts/${item.id}.jpg`, root)) ? `/img/gifts/${item.id}.jpg` : null;
        await db.run(
          `INSERT INTO catalog_items (id, position, emoji, price_cents, repeatable, tag, title, description, image, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
          [item.id, position, item.emoji || null, Math.round(item.price * 100), item.repeatable ? 1 : 0, item.tag || null,
            JSON.stringify(item.title), JSON.stringify(item.description || {}), image, now()],
        );
      }
    }
    await db.run(`INSERT INTO settings (key, value) VALUES ('catalog_seeded', '1') ON CONFLICT (key) DO NOTHING`);
  })();

  function toItem(row) {
    const titles = parseJson(row.title);
    const descriptions = parseJson(row.description);
    const lang = normalizeLang(row.lang);
    return {
      id: row.id,
      position: Number(row.position),
      emoji: row.emoji,
      price: Number(row.price_cents) / 100,
      repeatable: Boolean(Number(row.repeatable)),
      tag: row.tag || null,
      image: row.image || null,
      focus: row.image && row.image_focus ? parseJson(row.image_focus) : null,
      lang,
      title: titles.pt || titles[lang] || '',
      titles,
      description: descriptions.pt || descriptions[lang] || '',
      descriptions,
    };
  }

  async function items() {
    await ready;
    return (await db.all('SELECT * FROM catalog_items ORDER BY position, created_at')).map(toItem);
  }

  // Reais per unit of each currency.
  async function rates() {
    const rows = await db.all(`SELECT key, value FROM settings WHERE key IN ('usd_rate', 'mxn_rate')`);
    const own = Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]));
    return { BRL: 1, USD: own.usd_rate || DEFAULT_RATES.USD, MXN: own.mxn_rate || DEFAULT_RATES.MXN };
  }

  // Prices one invite pays instead of the normal ones, in the invite's currency: Map(itemId → price).
  async function overridesFor(invite) {
    if (!invite) return new Map();
    const rows = await db.all('SELECT item_id, price_cents FROM invite_prices WHERE invite_id = ? AND currency = ?', [invite.id, currencyOf(invite)]);
    return new Map(rows.map((r) => [r.item_id, Number(r.price_cents) / 100]));
  }

  // The catalog as one guest sees it (and as their totals are computed on the server): in the
  // currency of the language they read it in or, when paying, the one the prices were shown in.
  async function catalogFor(invite, { lang, currency: shown } = {}) {
    const [list, own, rate] = await Promise.all([items(), overridesFor(invite), rates()]);
    const currency = CURRENCIES.includes(shown) ? shown : currencyFor(invite, lang);
    const native = currencyOf(invite); // the one its own prices were typed in
    for (const item of list) {
      if (!own.has(item.id)) item.price = convert(item.price, currency, rate);
      else if (native === currency) item.price = own.get(item.id);
      else item.price = convert(Math.round(own.get(item.id) * rate[native] * 100) / 100, currency, rate);
    }
    return { currency, rate: rate[currency], customAmount: CUSTOM_AMOUNT, cardMin: CARD_MIN[currency], items: list, itemsById: new Map(list.map((i) => [i.id, i])) };
  }

  async function saveImage(dataUrl) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw new BadRequest('Foto inválida (use JPG, PNG ou WebP).');
    if (Buffer.byteLength(m[2], 'base64') > MAX_IMAGE_BYTES) throw new BadRequest('Foto grande demais (até 1,5 MB).');
    const id = `${randomUUID()}.${IMAGE_TYPES[m[1]]}`;
    await db.run('INSERT INTO media (id, mime, data, created_at) VALUES (?, ?, ?, ?)', [id, m[1], m[2], now()]);
    return `/media/${id}`;
  }
  async function dropImage(path) {
    const id = /^\/media\/([\w.-]+)$/.exec(path || '')?.[1];
    if (!id) return;
    await db.run('DELETE FROM media WHERE id = ?', [id]);
    const hit = cache.get(id);
    if (hit) { cache.delete(id); cached -= hit.body.length; }
  }

  // Media never changes once stored (a new upload gets a new id), so recent ones stay in memory:
  // a song is fetched in pieces (range requests) and must not be decoded again for each piece.
  const cache = new Map();
  const loading = new Map(); // id → the read that is under way, shared by everyone asking for it
  let cached = 0;
  async function getMedia(id) {
    // Only what an id looks like ever reaches the database (and the answer's headers).
    if (typeof id !== 'string' || !/^[\w-]{1,64}\.[a-z0-9]{2,5}$/.test(id)) return null;
    if (cache.has(id)) return cache.get(id);
    if (!loading.has(id)) {
      loading.set(id, (async () => {
        const row = await db.get('SELECT mime, data FROM media WHERE id = ?', [id]);
        if (!row) return null;
        const media = { mime: row.mime, body: Buffer.from(row.data, 'base64') };
        if (!cache.has(id)) {
          cache.set(id, media);
          cached += media.body.length;
        }
        for (const [key, value] of cache) {
          if (cached <= 48 * 1024 * 1024 || key === id) break;
          cache.delete(key);
          cached -= value.body.length;
        }
        return cache.get(id) || media;
      })().finally(() => loading.delete(id)));
    }
    return loading.get(id);
  }

  function parseTag(value) {
    if (value === null || value === undefined || value === '') return null;
    if (!TAGS.includes(value)) throw new BadRequest('Destaque inválido.');
    return value;
  }

  async function create(body = {}) {
    await ready;
    const lang = normalizeLang(body.lang);
    const titles = localized(body.title, 80, lang, { required: true });
    const priceCents = parsePriceCents(body.price);
    if (priceCents === null) throw new BadRequest('Informe o preço do presente.');
    const last = await db.get('SELECT MAX(position) AS p FROM catalog_items');
    const row = {
      id: slug(titles.pt || titles[lang]),
      position: Number(last?.p ?? -1) + 1,
      price_cents: priceCents,
      repeatable: body.repeatable ? 1 : 0,
      tag: parseTag(body.tag),
      lang,
      title: JSON.stringify(titles),
      description: JSON.stringify(localized(body.description, 240, lang)),
      image_focus: focusJson(body.image_data ? body.image_focus : null),
      image: body.image_data ? await saveImage(body.image_data) : null,
    };
    await db.run(
      `INSERT INTO catalog_items (id, position, emoji, price_cents, repeatable, tag, lang, title, description, image, image_focus, created_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.position, row.price_cents, row.repeatable, row.tag, row.lang, row.title, row.description, row.image, row.image_focus, now()],
    );
    return toItem(await db.get('SELECT * FROM catalog_items WHERE id = ?', [row.id]));
  }

  async function update(id, body = {}) {
    await ready;
    const row = await db.get('SELECT * FROM catalog_items WHERE id = ?', [id]);
    if (!row) return null;
    const next = { ...row };
    if (body.title !== undefined) {
      if (LANGS.includes(body.lang)) next.lang = body.lang;
      next.title = JSON.stringify(localized(body.title, 80, next.lang, { required: true }));
    }
    if (body.description !== undefined) next.description = JSON.stringify(localized(body.description, 240, next.lang));
    if (body.price !== undefined) {
      next.price_cents = parsePriceCents(body.price);
      if (next.price_cents === null) throw new BadRequest('Informe o preço do presente.');
    }
    if (body.repeatable !== undefined) next.repeatable = body.repeatable ? 1 : 0;
    if (body.tag !== undefined) next.tag = parseTag(body.tag);
    // a new photo starts from its middle, unless it came with its own framing
    if (body.image_focus !== undefined || body.image_data || body.remove_image) next.image_focus = focusJson(body.remove_image ? null : body.image_focus);
    if (body.image_data) {
      next.image = await saveImage(body.image_data);
      await dropImage(row.image);
    } else if (body.remove_image) {
      next.image = null;
      await dropImage(row.image);
    }
    await db.run(
      'UPDATE catalog_items SET lang = ?, title = ?, description = ?, price_cents = ?, repeatable = ?, tag = ?, image = ?, image_focus = ? WHERE id = ?',
      [next.lang, next.title, next.description, next.price_cents, next.repeatable, next.tag, next.image, next.image_focus, id],
    );
    return toItem({ ...next });
  }

  async function remove(id) {
    await ready;
    const row = await db.get('SELECT image FROM catalog_items WHERE id = ?', [id]);
    if (!row) return false;
    await db.run('DELETE FROM invite_prices WHERE item_id = ?', [id]);
    await db.run('DELETE FROM catalog_items WHERE id = ?', [id]);
    await dropImage(row.image);
    return true;
  }

  async function reorder(ids) {
    await ready;
    if (!Array.isArray(ids) || ids.length > 500) throw new BadRequest('Ordem inválida.');
    for (const [position, id] of ids.entries()) await db.run('UPDATE catalog_items SET position = ? WHERE id = ?', [position, String(id)]);
  }

  // Admin view: every item with how many invites pay a special price for it.
  async function adminList() {
    const [list, rate, counts] = await Promise.all([
      items(),
      rates(),
      db.all('SELECT item_id, COUNT(*) AS n FROM invite_prices GROUP BY item_id'),
    ]);
    const byItem = new Map(counts.map((c) => [c.item_id, Number(c.n)]));
    return list.map((i) => ({ ...i, price_usd: convert(i.price, 'USD', rate), price_mxn: convert(i.price, 'MXN', rate), special_prices: byItem.get(i.id) || 0 }));
  }

  async function invitePrices(invite) {
    return Object.fromEntries(await overridesFor(invite));
  }

  // { itemId: price | '' } in the invite's currency — an empty value goes back to the normal price.
  async function setInvitePrices(invite, prices) {
    const inviteId = invite.id;
    const currency = currencyOf(invite);
    if (!prices || typeof prices !== 'object') throw new BadRequest('Preços inválidos.');
    const known = new Set((await items()).map((i) => i.id));
    for (const [itemId, value] of Object.entries(prices)) {
      if (!known.has(itemId)) throw new BadRequest('Presente não encontrado.');
      const cents = parsePriceCents(value);
      if (cents === null) await db.run('DELETE FROM invite_prices WHERE invite_id = ? AND item_id = ?', [inviteId, itemId]);
      else {
        await db.run(
          `INSERT INTO invite_prices (invite_id, item_id, price_cents, currency) VALUES (?, ?, ?, ?)
           ON CONFLICT (invite_id, item_id) DO UPDATE SET price_cents = excluded.price_cents, currency = excluded.currency`,
          [inviteId, itemId, cents, currency],
        );
      }
    }
    return invitePrices(invite);
  }

  return { ready, rates, catalogFor, adminList, create, update, remove, reorder, getMedia, saveImage, dropImage, invitePrices, setInvitePrices };
}
