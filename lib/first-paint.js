// A page as the couple made it from its very first paint. The HTML files carry the original design (its
// background colour, the example photos); before a page is sent, those give way to the couple's own, so the
// browser never downloads or shows the original first. The rest waits for the scripts: Look.show in public/look.js.
import { readFileSync } from 'node:fs';
import { esc } from './share.js';

const { Look, OpeningColors } = (() => {
  const w = {};
  for (const file of ['conceitos/colors.js', 'look.js']) new Function('window', readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8'))(w);
  return w;
})();

// The background of an opening ('envelope', 'fita', 'postal') or of the site (''): its colour, which
// phones also give to the browser's bar, and its photo, if they chose one.
function background(site, opening) {
  const { colors = {}, texture = '', veil } = (opening ? site : site.page) || {};
  const slot = opening ? 'openingBack' : 'pageBack';
  const photo = { src: site.photos?.[slot], tone: site.tones?.[slot], veil: veil ?? (opening ? Look.VEIL.opening : Look.VEIL.page) };
  const back = OpeningColors.backdrop(texture, photo, colors.ground);
  return {
    color: back?.base || colors.ground,
    photo: back && (texture === Look.OWN_PHOTO ? photo.src : OpeningColors.textureSrc(texture)),
  };
}

export function firstPaint(html, site = {}, opening = '') {
  const { color, photo } = background(site, opening);
  let page = html.replace(/(data-(?:photo|for)="(\w+)" (?:src|href)=")[^"]*"/g, (all, start, slot) => (site.photos?.[slot] ? `${start}${esc(site.photos[slot])}"` : all));
  if (color) page = page.replace(/(<meta name="theme-color" content=")[^"]*"/, (_, start) => `${start}${esc(color)}"`);
  if (photo) page = page.replace('<link rel="stylesheet" href="/', (link) => `<link rel="preload" as="image" fetchpriority="high" href="${esc(photo)}">\n  ${link}`);
  return page;
}
