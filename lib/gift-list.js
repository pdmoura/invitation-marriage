// The gift list ("lista de presentes"), kept in the database so the couple can add,
// remove and edit items from the admin: name, description, photo and price. The first
// start copies data/gifts.json into the table; after that the table is the source.
//
// A price can also be changed for one invite (invite_prices): that family sees, and pays,
// its own price, while everyone else sees the item's normal price.
import { existsSync, readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { BadRequest, LANGS, currencyOf, toUsd } from './catalog.js';

const root = new URL('../', import.meta.url);
const MAX_PRICE_CENTS = 100_000_00; // R$ 100.000
const DEFAULT_USD_RATE = 5.7; // reais per dollar until the couple sets theirs
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_IMAGE_BYTES = 1_500_000;
const TAGS = ['popular', 'cheap'];

const now = () => new Date().toISOString();
const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function parsePriceCents(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = typeof value === 'number' ? String(value) : String(value).replace(/[R$\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const cents = Math.round(Number(text) * 100);
  if (!Number.isInteger(cents) || cents < 100 || cents > MAX_PRICE_CENTS) throw new BadRequest('Preço inválido (de 1 a 100.000).');
  return cents;
}

// "5,70" or 5.7 → reais per dollar.
export function parseUsdRate(value) {
  const rate = Math.round(Number(String(value ?? '').trim().replace(',', '.')) * 10000) / 10000;
  if (!Number.isFinite(rate) || rate < 1 || rate > 100) throw new BadRequest('Cotação inválida. Use algo como 5,70.');
  return rate;
}

function slug(text) {
  const base = String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'presente';
  return `${base}-${randomBytes(2).toString('hex')}`;
}

// { pt, en, es } from the admin form; en/es may be empty (the site falls back to pt).
function localized(input, max, { required = false, label = 'nome' } = {}) {
  const src = input && typeof input === 'object' ? input : { pt: input };
  const out = {};
  for (const lang of LANGS) {
    const value = clean(src[lang], max);
    if (value) out[lang] = value;
  }
  if (required && !out.pt) throw new BadRequest(`Informe o ${label} do presente.`);
  return out;
}

function parseJson(text) {
  try { return JSON.parse(text || '{}'); } catch { return {}; }
}

export function createGiftList(db) {
  const file = JSON.parse(readFileSync(new URL('data/gifts.json', root), 'utf8'));
  const meta = { currency: file.currency, customAmount: file.customAmount };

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
    return {
      id: row.id,
      position: Number(row.position),
      emoji: row.emoji,
      price: Number(row.price_cents) / 100,
      repeatable: Boolean(Number(row.repeatable)),
      tag: row.tag || null,
      image: row.image || null,
      title: titles.pt || '',
      titles,
      description: descriptions.pt || '',
      descriptions,
    };
  }

  async function items() {
    await ready;
    return (await db.all('SELECT * FROM catalog_items ORDER BY position, created_at')).map(toItem);
  }

  async function usdRate() {
    const row = await db.get(`SELECT value FROM settings WHERE key = 'usd_rate'`);
    return Number(row?.value) || DEFAULT_USD_RATE;
  }

  // Prices one invite pays instead of the normal ones, in the invite's currency: Map(itemId → price).
  async function overridesFor(invite) {
    if (!invite) return new Map();
    const rows = await db.all('SELECT item_id, price_cents FROM invite_prices WHERE invite_id = ? AND currency = ?', [invite.id, currencyOf(invite)]);
    return new Map(rows.map((r) => [r.item_id, Number(r.price_cents) / 100]));
  }

  // The catalog as one guest sees it (and as their totals are computed on the server).
  async function catalogFor(invite) {
    const [list, own, rate] = await Promise.all([items(), overridesFor(invite), usdRate()]);
    const currency = currencyOf(invite);
    const usd = currency === 'USD';
    for (const item of list) {
      if (own.has(item.id)) item.price = own.get(item.id);
      else if (usd) item.price = toUsd(item.price, rate);
    }
    const { min, max } = meta.customAmount;
    const customAmount = usd ? { min: toUsd(min, rate), max: toUsd(max, rate) } : { min, max };
    return { currency, usdRate: rate, customAmount, items: list, itemsById: new Map(list.map((i) => [i.id, i])) };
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
  let cached = 0;
  async function getMedia(id) {
    if (cache.has(id)) return cache.get(id);
    const row = await db.get('SELECT mime, data FROM media WHERE id = ?', [id]);
    if (!row) return null;
    const media = { mime: row.mime, body: Buffer.from(row.data, 'base64') };
    cache.set(id, media);
    cached += media.body.length;
    for (const [key, value] of cache) {
      if (cached <= 48 * 1024 * 1024 || key === id) break;
      cache.delete(key);
      cached -= value.body.length;
    }
    return media;
  }

  function parseTag(value) {
    if (value === null || value === undefined || value === '') return null;
    if (!TAGS.includes(value)) throw new BadRequest('Destaque inválido.');
    return value;
  }

  async function create(body = {}) {
    await ready;
    const titles = localized(body.title, 80, { required: true });
    const priceCents = parsePriceCents(body.price);
    if (priceCents === null) throw new BadRequest('Informe o preço do presente.');
    const last = await db.get('SELECT MAX(position) AS p FROM catalog_items');
    const row = {
      id: slug(titles.pt),
      position: Number(last?.p ?? -1) + 1,
      price_cents: priceCents,
      repeatable: body.repeatable ? 1 : 0,
      tag: parseTag(body.tag),
      title: JSON.stringify(titles),
      description: JSON.stringify(localized(body.description, 240)),
      image: body.image_data ? await saveImage(body.image_data) : null,
    };
    await db.run(
      `INSERT INTO catalog_items (id, position, emoji, price_cents, repeatable, tag, title, description, image, created_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, row.position, row.price_cents, row.repeatable, row.tag, row.title, row.description, row.image, now()],
    );
    return toItem(await db.get('SELECT * FROM catalog_items WHERE id = ?', [row.id]));
  }

  async function update(id, body = {}) {
    await ready;
    const row = await db.get('SELECT * FROM catalog_items WHERE id = ?', [id]);
    if (!row) return null;
    const next = { ...row };
    if (body.title !== undefined) next.title = JSON.stringify(localized(body.title, 80, { required: true }));
    if (body.description !== undefined) next.description = JSON.stringify(localized(body.description, 240));
    if (body.price !== undefined) {
      next.price_cents = parsePriceCents(body.price);
      if (next.price_cents === null) throw new BadRequest('Informe o preço do presente.');
    }
    if (body.repeatable !== undefined) next.repeatable = body.repeatable ? 1 : 0;
    if (body.tag !== undefined) next.tag = parseTag(body.tag);
    if (body.image_data) {
      next.image = await saveImage(body.image_data);
      await dropImage(row.image);
    } else if (body.remove_image) {
      next.image = null;
      await dropImage(row.image);
    }
    await db.run(
      'UPDATE catalog_items SET title = ?, description = ?, price_cents = ?, repeatable = ?, tag = ?, image = ? WHERE id = ?',
      [next.title, next.description, next.price_cents, next.repeatable, next.tag, next.image, id],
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
      usdRate(),
      db.all('SELECT item_id, COUNT(*) AS n FROM invite_prices GROUP BY item_id'),
    ]);
    const byItem = new Map(counts.map((c) => [c.item_id, Number(c.n)]));
    return list.map((i) => ({ ...i, price_usd: toUsd(i.price, rate), special_prices: byItem.get(i.id) || 0 }));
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

  return { ready, usdRate, catalogFor, adminList, create, update, remove, reorder, getMedia, saveImage, dropImage, invitePrices, setInvitePrices };
}
