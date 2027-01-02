// The link preview: the card WhatsApp, Instagram and iMessage show under a shared link
// (Open Graph tags) and the page's title. Three kinds of link: a guest's invitation, the site and
// the gift list. The couple's general wording lives in settings.site.share; an invite may have its
// own title, text and photo (invites.share_title, share_text, share_image).
import { LANGS } from './catalog.js';

const line = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const MAX_TITLE = 90;
export const MAX_TEXT = 200;
export const DEFAULT_IMAGE = '/img/site/share.jpg';
const LOCALES = { pt: 'pt-BR', en: 'en-US', es: 'es-MX' };

// What each link says when the couple hasn't written their own. {nome} becomes the invite's name.
export function shareDefaults(info) {
  const names = `${info.couple.first} & ${info.couple.second}`;
  const day = (lang, o) => new Intl.DateTimeFormat(LOCALES[lang], { timeZone: 'America/Sao_Paulo', ...o }).format(new Date(info.date));
  const dots = day('pt', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '.');
  const long = { day: 'numeric', month: 'long', year: 'numeric' };
  return {
    invite: {
      pt: { title: `${names} · ${dots}`, text: 'Um convite para {nome}. Toque para abrir.' },
      en: { title: `${names} · ${day('en', long)}`, text: 'An invitation for {nome}. Tap to open.' },
      es: { title: `${names} · ${dots}`, text: 'Una invitación para {nome}. Toca para abrir.' },
    },
    site: {
      pt: { title: `${names} · ${dots}`, text: `Vamos nos casar em ${day('pt', long)}` },
      en: { title: `${names} · ${day('en', long)}`, text: `We are getting married on ${day('en', long)}` },
      es: { title: `${names} · ${dots}`, text: `Nos casamos el ${day('es', long)}` },
    },
    gifts: { title: `Lista de presentes · ${names}`, text: 'Para quem quiser fazer parte do nosso começo no México' },
  };
}

const pair = (src) => {
  const title = line(src?.title, MAX_TITLE);
  const text = line(src?.text, MAX_TEXT);
  return { ...(title && { title }), ...(text && { text }) };
};
const filled = (o) => Object.keys(o).length > 0;
const byLang = (src) => Object.fromEntries(LANGS.map((l) => [l, pair(src?.[l])]).filter(([, p]) => filled(p)));
// The site's wording used to be one for every language: that one is the Portuguese now.
const siteWords = (src) => (src && (src.title !== undefined || src.text !== undefined) ? { pt: src } : src);
export const shareWords = (share = {}) => (share.site ? { ...share, site: siteWords(share.site) } : share);

// Keeps only what was written; the rest follows the defaults (also when names or the date change).
export function parseShare(src = {}) {
  const out = {};
  for (const key of ['invite', 'site']) { const words = byLang(shareWords(src ?? {})[key]); if (filled(words)) out[key] = words; }
  const gifts = pair(src?.gifts);
  if (filled(gifts)) out.gifts = gifts;
  return out;
}
export const parseShareTitle = (v) => line(v, MAX_TITLE) || null;
export const parseShareText = (v) => line(v, MAX_TEXT) || null;

// kind: 'invite' | 'site' | 'gifts'. For an invite, its own words win, then the general ones.
export function shareFor({ kind, site, info, invite = null, lang: asked = 'pt' }) {
  const defaults = shareDefaults(info);
  const lang = [invite?.lang, asked].find((l) => LANGS.includes(l)) || 'pt';
  const base = kind === 'gifts' ? { ...defaults.gifts, ...site.share?.gifts } : { ...defaults[kind][lang], ...shareWords(site.share)[kind]?.[lang] };
  const own = kind === 'invite' ? { title: invite?.share_title, text: invite?.share_text } : {};
  const name = (s) => s.replace(/\{nome\}/gi, () => invite?.name || '');
  // shareAuto: the panel's own crop of the couple's cover photo, so the preview follows the cover.
  const cropped = (kind === 'invite' && invite?.share_image) || site.photos?.share || site.photos?.shareAuto;
  return {
    title: name(own.title || base.title),
    text: name(own.text || base.text),
    image: cropped || site.photos?.hero1 || DEFAULT_IMAGE,
    sized: Boolean(cropped) || !site.photos?.hero1, // those are always 1200×630
    locale: LOCALES[lang].replace('-', '_'),
    names: `${info.couple.first} & ${info.couple.second}`,
  };
}

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Swaps a page's title, description and og:* tags for these ones. Apps need full addresses.
export function withShare(html, share, { origin, url }) {
  const image = /^https?:/.test(share.image) ? share.image : origin + share.image;
  const tags = [
    `<title>${esc(share.title)}</title>`,
    `<meta name="description" content="${esc(share.text)}">`,
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${esc(share.names)}">`,
    `<meta property="og:locale" content="${share.locale}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:title" content="${esc(share.title)}">`,
    `<meta property="og:description" content="${esc(share.text)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    ...(share.sized ? ['<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">'] : []),
    `<meta property="og:image:alt" content="${esc(share.title)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
  ].join('\n  ');
  const clean = html
    .replace(/[ \t]*<meta (?:name="description"|name="twitter:[^"]*"|property="og:[^"]*")[^>]*>\n?/g, '');
  return clean.replace(/<title>[^<]*<\/title>/, () => tags);
}
