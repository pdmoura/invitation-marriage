import { existsSync, readFileSync } from 'node:fs';
import { whole } from './text.js';

export class BadRequest extends Error {}

export const LANGS = ['pt', 'en', 'es'];
export const normalizeLang = (lang) => (LANGS.includes(lang) ? lang : 'pt');

// What a guest sees and pays: reais in Portuguese, dollars in English, Mexican pesos in Spanish.
// Prices are kept in reais; an invite may have its own price, in its own currency, and everything
// else is converted at the couple's rates (reais per dollar, reais per peso).
export const CURRENCIES = ['BRL', 'USD', 'MXN'];
export const currencyOfLang = (lang) => ({ en: 'USD', es: 'MXN' }[lang] || 'BRL');
export const currencyOf = (invite) => (CURRENCIES.includes(invite?.currency) ? invite.currency : currencyOfLang(invite?.lang));
// The page's language decides, except on an invite read in its own language: there the couple's choice wins.
export const currencyFor = (invite, lang) => (LANGS.includes(lang) && lang !== normalizeLang(invite?.lang) ? currencyOfLang(lang) : currencyOf(invite));
const SYMBOL = { BRL: 'R$', USD: 'US$', MXN: 'MXN $' };
// Round numbers: whole dollars, pesos in tens. "US$ 88", never "US$ 87.72".
const STEP = { USD: 1, MXN: 10 };
export function convert(reais, currency, rates) {
  const step = STEP[currency];
  return step ? Math.max(step, Math.round(reais / rates[currency] / step) * step) : reais;
}
// Guests give any amount. The top is only what Stripe can take in one payment.
export const CUSTOM_AMOUNT = { min: 0.01, max: 999999.99 };
// Stripe refuses card payments under these (docs.stripe.com/currencies).
export const CARD_MIN = { BRL: 0.5, USD: 0.5, MXN: 10 };
const cents = (value) => Math.round(value * 100) / 100;

const root = new URL('../', import.meta.url);

const CUSTOM_TITLES = { pt: 'Presente com valor livre', en: 'Gift (custom amount)', es: 'Regalo (valor libre)' };

/**
 * Loads data/gifts.json. Titles/descriptions are { pt, en, es }; `title` is kept in Portuguese
 * for the admin panel, `titles` holds every language. Photos live in public/img/gifts/<id>.jpg
 * (the card shows the emoji when a photo is missing).
 */
export function loadCatalog() {
  const catalog = JSON.parse(readFileSync(new URL('data/gifts.json', root), 'utf8'));
  for (const item of catalog.items) {
    item.titles = item.title;
    item.descriptions = item.description;
    item.title = item.titles.pt;
    item.description = item.descriptions.pt;
    if (existsSync(new URL(`public/img/gifts/${item.id}.jpg`, root))) item.image = `/img/gifts/${item.id}.jpg`;
  }
  catalog.itemsById = new Map(catalog.items.map((item) => [item.id, item]));
  return catalog;
}

// The part of a photo that shows, chosen in the admin (Look.frame in public/look.js draws it): the box that
// has to be in view on every screen, { x, y, w, h } in % of the photo. Backgrounds, and photos framed
// before the box, have { x, y, z }: where the visible window sits, from 0 to 100 across and down, and how
// much closer it is. null = the original.
export function parseFocus(value) {
  if (value === null || value === undefined || value === '') return null;
  const tenth = (n) => Math.round(n * 10) / 10;
  if (value.w !== undefined) { // the box that has to show, in % of the photo
    const [x, y, w, h] = [value.x, value.y, value.w, value.h].map((n) => tenth(Number(n)));
    if (![x, y].every((n) => n >= 0) || ![w, h].every((n) => n >= 3) || !(x + w <= 100.1 && y + h <= 100.1)) throw new BadRequest('Enquadramento inválido.');
    return { x, y, w, h };
  }
  const [x, y, z] = [value.x, value.y, value.z ?? 1].map(Number);
  if (![x, y].every((n) => n >= 0 && n <= 100) || !(z >= 1 && z <= 3)) throw new BadRequest('Enquadramento inválido.');
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, z: Math.round(z * 100) / 100 };
}

// A gift's text in every language; one still missing shows the text as the couple wrote it.
function inEveryLang(texts, written) {
  const original = texts[written] || texts.pt;
  return Object.fromEntries(LANGS.map((l) => [l, texts[l] || original]).filter(([, text]) => text));
}

// What the browser needs to render the gift list.
export function publicCatalog(catalog) {
  return {
    currency: catalog.currency,
    rate: catalog.rate,
    customAmount: catalog.customAmount,
    cardMin: catalog.cardMin,
    items: catalog.items.map((i) => ({
      id: i.id, emoji: i.emoji, price: i.price, repeatable: Boolean(i.repeatable), tag: i.tag || null,
      image: i.image || null, ...(i.focus && { focus: i.focus }), title: inEveryLang(i.titles, i.lang), description: inEveryLang(i.descriptions, i.lang),
    })),
  };
}

// Totals are always computed on the server from the catalog, never trusted from the browser.
export function priceCart(catalog, body) {
  const lines = [];
  const items = Array.isArray(body?.items) ? body.items : [];
  if (items.length > 50) throw new BadRequest('Carrinho grande demais.');

  const seen = new Set();
  for (const entry of items) {
    const item = typeof entry?.id === 'string' ? catalog.itemsById.get(entry.id) : null;
    if (!item || seen.has(item.id)) throw new BadRequest('Presente não encontrado.');
    seen.add(item.id);
    const qty = Number.parseInt(entry.qty, 10);
    const maxQty = item.repeatable ? 20 : 5;
    if (!Number.isInteger(qty) || qty < 1 || qty > maxQty) throw new BadRequest('Quantidade inválida.');
    lines.push({ id: item.id, title: item.title, titles: item.titles, unitAmount: item.price, qty });
  }

  if (body?.customAmount !== undefined && body.customAmount !== null && body.customAmount !== '') {
    const value = Math.round(Number(body.customAmount) * 100) / 100;
    const { min, max } = catalog.customAmount;
    if (!Number.isFinite(value) || value < min || value > max) {
      const sign = SYMBOL[catalog.currency] || 'R$';
      throw new BadRequest(value > max ? `O valor máximo é ${sign} ${max}.` : 'Escreva o valor do presente.');
    }
    lines.push({ id: 'valor-livre', title: CUSTOM_TITLES.pt, titles: CUSTOM_TITLES, unitAmount: value, qty: 1 });
  }

  if (lines.length === 0) throw new BadRequest('Escolha pelo menos um presente.');
  const total = cents(lines.reduce((sum, l) => sum + l.unitAmount * l.qty, 0));
  // More than one payment can carry (Stripe's ceiling, and the Pix code's).
  if (total > catalog.customAmount.max) throw new BadRequest(`O valor máximo é ${SYMBOL[catalog.currency] || 'R$'} ${catalog.customAmount.max}.`);
  // In reais too: Pix only exists in reais, and the admin adds every gift up in reais.
  const brlTotal = Math.max(0.01, cents(total * catalog.rate)); // a few centavos of a peso are still a gift
  return { lines, total, brlTotal, brlCents: Math.round(brlTotal * 100) };
}

// Short human-readable summary stored with each gift, e.g. "2× Frigideira…, 1× Cota da lua de mel".
export function describeLines(lines) {
  return whole(lines.map((l) => `${l.qty}× ${l.title}`).join(', ').slice(0, 480));
}
