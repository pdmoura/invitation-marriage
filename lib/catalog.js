import { existsSync, readFileSync } from 'node:fs';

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
    items: catalog.items.map((i) => ({
      id: i.id, emoji: i.emoji, price: i.price, repeatable: Boolean(i.repeatable), tag: i.tag || null,
      image: i.image || null, title: inEveryLang(i.titles, i.lang), description: inEveryLang(i.descriptions, i.lang),
    })),
  };
}

// Totals are always computed on the server from the catalog, never trusted from the browser.
export function priceCart(catalog, body) {
  const lines = [];
  const items = Array.isArray(body?.items) ? body.items : [];
  if (items.length > 50) throw new BadRequest('Carrinho grande demais.');

  for (const entry of items) {
    const item = catalog.itemsById.get(entry?.id);
    if (!item) throw new BadRequest('Presente não encontrado.');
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
      throw new BadRequest(`Valor livre deve ficar entre ${sign} ${min} e ${sign} ${max}.`);
    }
    lines.push({ id: 'valor-livre', title: CUSTOM_TITLES.pt, titles: CUSTOM_TITLES, unitAmount: value, qty: 1 });
  }

  if (lines.length === 0) throw new BadRequest('Escolha pelo menos um presente.');
  const total = cents(lines.reduce((sum, l) => sum + l.unitAmount * l.qty, 0));
  // In reais too: Pix only exists in reais, and the admin adds every gift up in reais.
  const brlTotal = cents(total * catalog.rate);
  return { lines, total, brlTotal, brlCents: Math.round(brlTotal * 100) };
}

// Short human-readable summary stored with each gift, e.g. "2× Frigideira…, 1× Cota da lua de mel".
export function describeLines(lines) {
  return lines.map((l) => `${l.qty}× ${l.title}`).join(', ').slice(0, 480);
}
