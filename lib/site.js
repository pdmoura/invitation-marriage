// What the couple can change about the site from the admin, kept in settings.site (JSON):
//  - info:   names, date, places, dress code… (merged over public/config.js)
//  - texts:  their own wording for any editable text, per language (over public/i18n.js)
//  - photos: their own photo for any photo slot of the site and the openings
//  - order / hidden: the order of the site's sections, and which ones are hidden
//  - colors: the opening's colours (over each opening's original ones, see public/conceitos/colors.js)
//  - texture: the photographed background of the opening (public/conceitos/img/fundos), or 'foto',
//    the couple's own (photos.openingBack); veil: how much of the background colour covers that one
//  - liner:   the pattern of the envelope's lining (LINERS in public/conceitos/colors.js)
//  - page:   the same for the site itself, { colors, texture, veil, cover } (public/look.js)
//  - focus:  the part of each photo that shows, { slot: { x, y, z } } (parseFocus in lib/catalog.js)
//  - tones:  the average colour of those two photos, so words over them stay readable
//  - fonts:  a font for the titles, the texts or one passage, on the site and the openings (look.js)
//  - share:  the link preview's title and text (its photo is photos.share, see lib/share.js)
//  - music:  a song that plays once the guest opens the invitation
// The browser gets all of it in /config.js as window.SITE, before any page script runs.
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { BadRequest, LANGS, parseFocus } from './catalog.js';
import { parseShare, shareDefaults } from './share.js';

const CONFIG_JS = readFileSync(new URL('../public/config.js', import.meta.url), 'utf8');
// The browser's list of fonts and colours is the only one: run it to know what is valid.
const { FONTS, SPOTS, COLORS: PAGE_COLORS, OWN_PHOTO } = (() => { const w = {}; new Function('window', readFileSync(new URL('../public/look.js', import.meta.url), 'utf8'))(w); return w.Look; })();

const { LINERS } = (() => { const w = {}; new Function('window', readFileSync(new URL('../public/conceitos/colors.js', import.meta.url), 'utf8'))(w); return w.OpeningColors; })();

// Every text the couple may rewrite (the defaults live in public/i18n.js).
export const TEXT_KEYS = [
  'hero.lead', 'hero.where', 'giftpage.lead',
  'letter.title', 'letter.p1', 'letter.p2', 'letter.p2Public', 'letter.p3', 'photo.cap1', 'photo.cap2',
  'day.ceremony', 'day.reception', 'day.dress', 'day.travelTitle', 'day.travelText', 'day.foot',
  'gifts.title', 'gifts.lead', 'simple.title', 'simple.text',
  'nudge.ask', 'rsvp.yesTitle', 'rsvp.noText', 'footer.title', 'footer.text',
  'open.line', 'open.fitaLine', 'open.question', 'open.yes', 'open.no', 'open.doneNoText',
];
export const PHOTO_SLOTS = ['hero1', 'hero2', 'hero3', 'hero4', 'story1', 'story2', 'ceremony', 'reception', 'dress', 'travel', 'mexico', 'postal', 'thanks', 'share', 'shareAuto', 'openingBack', 'pageBack'];
const BACKS = ['openingBack', 'pageBack'];
export const SECTIONS = ['letter', 'day', 'gifts', 'rsvp'];
export const COLOR_KEYS = ['ground', 'envelope', 'paper', 'ink', 'title', 'seal', 'accent', 'highlight', 'liner', 'linerInk'];
const HIDEABLE = ['letter', 'day', 'gifts'];

const AUDIO_TYPES = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/webm': 'webm' };
export const MAX_AUDIO_BYTES = 12 * 1024 * 1024;

// public/config.js is ours: run it once to know the default names, date and places here too.
const DEFAULT_INFO = (() => { const w = {}; new Function('window', CONFIG_JS)(w); return w.WEDDING; })();
function fullInfo(info = {}) {
  const out = { ...DEFAULT_INFO };
  for (const [k, v] of Object.entries(info)) out[k] = v && typeof v === 'object' ? { ...out[k], ...v } : v;
  return out;
}

// Without an invite nobody gets the place, the times or the texts about them: only the date, the
// letter and the gift list. The page asks again with the guest's code (see app.js, /config.js).
const PLACES = ['cityShort', 'rsvpDeadline', 'ceremony', 'party', 'dressCode'];
const PUBLIC_TEXTS = TEXT_KEYS.filter((k) => /^(letter\.(title|p1|p2Public)|photo\.|gifts\.|giftpage\.|simple\.)/.test(k));
const pickKeys = (o, keys) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => keys.includes(k)));

const now = () => new Date().toISOString();
const line = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const para = (v, max) => String(v ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

function parseInfo(src = {}) {
  const out = {};
  const str = (key, max) => { if (src[key] !== undefined) { const v = line(src[key], max); if (v) out[key] = v; } };
  if (src.couple) {
    const first = line(src.couple.first, 40);
    const second = line(src.couple.second, 40);
    if (first && second) out.couple = { first, second };
  }
  if (src.date !== undefined && src.date !== '') {
    const d = new Date(src.date);
    if (Number.isNaN(d.getTime())) throw new BadRequest('Data do casamento inválida.');
    out.date = String(src.date).slice(0, 40);
  }
  if (src.rsvpDeadline !== undefined && src.rsvpDeadline !== '') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(src.rsvpDeadline)) throw new BadRequest('Prazo de resposta inválido.');
    out.rsvpDeadline = src.rsvpDeadline;
  }
  str('cityShort', 60);
  for (const key of ['ceremony', 'party']) {
    if (!src[key]) continue;
    const place = {};
    for (const [field, max] of [['time', 20], ['place', 120], ['address', 200], ['mapsUrl', 500]]) {
      const v = line(src[key][field], max);
      if (v) place[field] = v;
    }
    if (place.mapsUrl && !/^https:\/\//i.test(place.mapsUrl)) throw new BadRequest('O link do mapa precisa começar com https://');
    if (Object.keys(place).length) out[key] = place;
  }
  if (src.dressCode) {
    const dress = {};
    for (const lang of LANGS) { const v = line(src.dressCode[lang], 200); if (v) dress[lang] = v; }
    if (dress.pt) out.dressCode = dress;
  }
  if (src.whatsapp !== undefined) {
    const digits = phoneDigits(src.whatsapp);
    if (digits) out.whatsapp = digits;
  }
  return out;
}

function parseTexts(src = {}) {
  const out = {};
  for (const lang of LANGS) {
    const own = {};
    for (const [key, value] of Object.entries(src[lang] || {})) {
      if (!TEXT_KEYS.includes(key)) continue;
      const v = para(value, 1500);
      if (v) own[key] = v;
    }
    if (Object.keys(own).length) out[lang] = own;
  }
  return out;
}

function parseColors(src, keys = COLOR_KEYS) {
  const out = {};
  for (const key of keys) {
    const v = src?.[key];
    if (v === undefined || v === null || v === '') continue;
    if (!/^#[0-9a-f]{6}$/i.test(v)) throw new BadRequest('Cor inválida.');
    out[key] = v.toLowerCase();
  }
  return out;
}

// '' = the original background. The list, with names, is in public/conceitos/colors.js; the couple's
// own photo has to be there already.
function parseTexture(value, ownPhoto) {
  const id = String(value || '');
  if (id === OWN_PHOTO) {
    if (!ownPhoto) throw new BadRequest('Escolha primeiro a foto do fundo.');
    return id;
  }
  if (id && !(/^[a-z]{2,20}$/.test(id) && existsSync(new URL(`../public/conceitos/img/fundos/${id}.jpg`, import.meta.url)))) throw new BadRequest('Fundo desconhecido.');
  return id;
}

// the pattern of the envelope's lining ('' = the ipê branches)
function parseLiner(value) {
  const id = String(value || '');
  if (!LINERS.some((x) => x.id === id)) throw new BadRequest('Forro desconhecido.');
  return id;
}

function parseVeil(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 90) throw new BadRequest('Suavização inválida.');
  return Math.round(n);
}

function parsePage(src, ownPhoto) {
  const page = src || {};
  return {
    colors: parseColors(page.colors, PAGE_COLORS.map((c) => c.key)),
    texture: parseTexture(page.texture, ownPhoto),
    ...(page.veil !== undefined && { veil: parseVeil(page.veil) }),
    cover: page.cover !== false,
  };
}

function parseFonts(src) {
  const out = {};
  for (const { key } of SPOTS) {
    const id = src?.[key];
    if (!id) continue;
    if (!FONTS.some((f) => f.id === id)) throw new BadRequest('Letra desconhecida.');
    out[key] = id;
  }
  return out;
}

function parseOrder(order) {
  if (order === undefined) return undefined;
  if (!Array.isArray(order)) throw new BadRequest('Ordem inválida.');
  const seen = order.filter((s) => SECTIONS.includes(s));
  if (new Set(seen).size !== seen.length) throw new BadRequest('Ordem inválida.');
  return [...seen, ...SECTIONS.filter((s) => !seen.includes(s))];
}

const phoneDigits = (v) => {
  const digits = String(v ?? '').replace(/\D/g, '');
  return (digits.length === 10 || digits.length === 11 ? `55${digits}` : digits).slice(0, 15);
};

export function createSite(db, { saveImage, dropMedia, whatsapp }) {
  // The couple's number comes from the server (config.js is public on GitHub); the admin can change it.
  const configJs = `${CONFIG_JS}\nwindow.WEDDING.whatsapp = ${JSON.stringify(phoneDigits(whatsapp))};`;

  async function read() {
    const row = await db.get(`SELECT value FROM settings WHERE key = 'site'`);
    try { return { ...JSON.parse(row?.value || '{}') }; } catch { return {}; }
  }
  const write = (site) => db.run(
    `INSERT INTO settings (key, value) VALUES ('site', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [JSON.stringify(site)],
  );

  // The wedding for someone without an invite: names, the day (not the time) and the couple's number.
  const publicInfo = (info) => {
    const nowhere = { time: '', place: '', address: '', mapsUrl: '' };
    return {
      info: {},
      wedding: {
        ...info, date: `${info.date.slice(0, 10)}T12:00:00-03:00`, whatsapp: info.whatsapp || phoneDigits(whatsapp),
        ...Object.fromEntries(PLACES.map((k) => [k, ''])), ceremony: nowhere, party: nowhere, dressCode: { pt: '' },
      },
    };
  };

  // What the browser sees as window.SITE (no internal ids).
  async function publicSite() {
    const s = await read();
    return {
      info: s.info || {},
      texts: s.texts || {},
      photos: s.photos || {},
      focus: s.focus || {},
      colors: s.colors || {},
      texture: s.texture || '',
      liner: s.liner || '',
      ...(s.veil !== undefined && { veil: s.veil }),
      tones: s.tones || {},
      page: { colors: {}, texture: '', cover: true, ...s.page },
      fonts: s.fonts || {},
      order: s.order || SECTIONS,
      hidden: s.hidden || [],
      music: s.music ? { src: s.music.src, name: s.music.name } : null,
    };
  }

  // The same plus what only the admin needs.
  async function adminSite() {
    const s = await read();
    return { ...(await publicSite()), share: s.share || {}, shareDefaults: shareDefaults(fullInfo(s.info)) };
  }
  // For the pages' link previews.
  async function shareSource() {
    const s = await read();
    return { site: s, info: fullInfo(s.info) };
  }

  // public/config.js, then the couple's edits on top of it.
  async function configScript({ guest = false } = {}) {
    const site = await publicSite();
    let base = configJs;
    if (!guest) {
      const { info, wedding } = publicInfo(fullInfo(site.info));
      base = `window.WEDDING = ${JSON.stringify(wedding).replace(/</g, '\\u003c')};`;
      site.info = info;
      site.texts = Object.fromEntries(LANGS.map((l) => [l, pickKeys(site.texts[l], PUBLIC_TEXTS)]));
    }
    const json = JSON.stringify({ ...site, guest }).replace(/</g, '\\u003c');
    return `${base}\n;window.SITE = ${json};\n(function (W, S) {\n  for (var k in S.info) W[k] = (S.info[k] && typeof S.info[k] === 'object' && !Array.isArray(S.info[k])) ? Object.assign({}, W[k], S.info[k]) : S.info[k];\n})(window.WEDDING, window.SITE);\n`;
  }

  async function save(body = {}) {
    const site = await read();
    if (body.info !== undefined) site.info = parseInfo(body.info);
    if (body.texts !== undefined) site.texts = parseTexts(body.texts);
    if (body.colors !== undefined) site.colors = parseColors(body.colors);
    if (body.texture !== undefined) site.texture = parseTexture(body.texture, site.photos?.openingBack);
    if (body.liner !== undefined) site.liner = parseLiner(body.liner);
    if (body.veil !== undefined) site.veil = parseVeil(body.veil);
    if (body.page !== undefined) site.page = parsePage(body.page, site.photos?.pageBack);
    if (body.fonts !== undefined) site.fonts = parseFonts(body.fonts);
    if (body.share !== undefined) site.share = parseShare(body.share);
    const order = parseOrder(body.order);
    if (order) site.order = order;
    if (body.hidden !== undefined) {
      if (!Array.isArray(body.hidden)) throw new BadRequest('Seções inválidas.');
      site.hidden = [...new Set(body.hidden.filter((s) => HIDEABLE.includes(s)))];
    }
    await write(site);
    return adminSite();
  }

  function putFocus(site, slot, value) {
    const { [slot]: _, ...rest } = site.focus || {};
    const focus = parseFocus(value);
    site.focus = focus ? { ...rest, [slot]: focus } : rest;
  }

  async function setPhoto(slot, dataUrl, { tone, focus } = {}) {
    if (!PHOTO_SLOTS.includes(slot)) throw new BadRequest('Foto desconhecida.');
    const back = BACKS.includes(slot);
    const { ground } = back ? parseColors({ ground: tone }) : {};
    const site = await read();
    putFocus(site, slot, focus);
    const src = await saveImage(dataUrl);
    const old = site.photos?.[slot];
    site.photos = { ...site.photos, [slot]: src };
    if (back) site.tones = { ...site.tones, [slot]: ground };
    await write(site);
    if (old) await dropMedia(old);
    return adminSite();
  }

  // Another part of the photo that is already there (theirs or the example one).
  async function setFocus(slot, focus) {
    if (!PHOTO_SLOTS.includes(slot)) throw new BadRequest('Foto desconhecida.');
    const site = await read();
    putFocus(site, slot, focus);
    await write(site);
    return adminSite();
  }

  async function resetPhoto(slot) {
    if (!PHOTO_SLOTS.includes(slot)) throw new BadRequest('Foto desconhecida.');
    const site = await read();
    const old = site.photos?.[slot];
    if (site.photos) delete site.photos[slot];
    if (site.focus) delete site.focus[slot];
    // a background without its photo goes back to the original one
    if (site.tones) delete site.tones[slot];
    if (slot === 'openingBack' && site.texture === OWN_PHOTO) site.texture = '';
    if (slot === 'pageBack' && site.page?.texture === OWN_PHOTO) site.page.texture = '';
    await write(site);
    if (old) await dropMedia(old);
    return adminSite();
  }

  async function setMusic(buffer, mime, name) {
    const type = String(mime || '').split(';')[0].trim().toLowerCase();
    if (!AUDIO_TYPES[type]) throw new BadRequest('Use um arquivo de áudio MP3, M4A, AAC, OGG ou WAV.');
    if (!buffer?.length) throw new BadRequest('Arquivo de música vazio.');
    if (buffer.length > MAX_AUDIO_BYTES) throw new BadRequest('Música grande demais (até 12 MB).');
    const id = `${randomUUID()}.${AUDIO_TYPES[type]}`;
    await db.run('INSERT INTO media (id, mime, data, created_at) VALUES (?, ?, ?, ?)', [id, type === 'audio/mp3' ? 'audio/mpeg' : type, buffer.toString('base64'), now()]);
    const site = await read();
    const old = site.music?.src;
    site.music = { src: `/media/${id}`, name: line(name, 120) || 'Música' };
    await write(site);
    if (old) await dropMedia(old);
    return adminSite();
  }

  async function removeMusic() {
    const site = await read();
    const old = site.music?.src;
    delete site.music;
    await write(site);
    if (old) await dropMedia(old);
    return adminSite();
  }

  return { adminSite, shareSource, configScript, save, setPhoto, setFocus, resetPhoto, setMusic, removeMusic };
}
