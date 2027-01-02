// How the site looks beyond the opening's own colours: the fonts (site and openings) and the
// site's background and colours, chosen by the couple in the admin (Site › Aparência).
// Whatever wasn't chosen keeps the original design in styles.css and conceitos/*.html.
// Used by the site and the openings (page, fonts), by the admin (lists, samples) and by
// lib/site.js (which ids are valid). Nothing here touches the page until it is called.
window.Look = (() => {
  const ITALIC = ':ital,wght@0,400;0,500;1,400;1,500';
  // `title` and `text`: how wide "Pedro & Sara" and a sentence are in each font, in ems. Every
  // font is resized by them, so a wide one never overflows the card that a narrow one fits.
  const FONTS = [
    ['ebgaramond', 'EB Garamond', 'Clássica', ITALIC, 4.97, 15.99],
    ['cormorant', 'Cormorant Garamond', 'Clássica', ITALIC, 5.11, 16.62],
    ['playfair', 'Playfair Display', 'Clássica', ITALIC, 5.95, 19.38],
    ['lora', 'Lora', 'Clássica', ITALIC, 5.99, 20.11],
    ['bodoni', 'Bodoni Moda', 'Clássica', ITALIC, 6.14, 19.99],
    ['dmserif', 'DM Serif Display', 'Clássica', ':ital@0;1', 5.73, 19.17],
    ['greatvibes', 'Great Vibes', 'Manuscrita', '', 4.93, 12.04],
    ['parisienne', 'Parisienne', 'Manuscrita', '', 5.73, 15.47],
    ['allura', 'Allura', 'Manuscrita', '', 4.84, 14.42],
    ['pinyon', 'Pinyon Script', 'Manuscrita', '', 5.04, 15.1],
    ['dancing', 'Dancing Script', 'Manuscrita', ':wght@400;500', 4.88, 15.36],
    ['caveat', 'Caveat', 'Manuscrita', ':wght@400;500', 4.6, 14.49],
    ['montserrat', 'Montserrat', 'Moderna', ITALIC, 6.35, 21.81],
    ['jost', 'Jost', 'Moderna', ITALIC, 5.6, 18.76],
    ['josefin', 'Josefin Sans', 'Moderna', ITALIC, 6.09, 20.05],
    ['raleway', 'Raleway', 'Moderna', ITALIC, 5.97, 20.43],
    ['bebas', 'Bebas Neue', 'De título', '', 4.27, 14.49],
    ['cinzel', 'Cinzel', 'De título', ':wght@400;500', 6.78, 23.68],
    ['marcellus', 'Marcellus', 'De título', '', 5.86, 19.87],
    ['italiana', 'Italiana', 'De título', '', 5.87, 18.73],
  ].map(([id, name, group, axes, title, text]) => ({ id, name, group, axes, title, text }));
  const fontOf = (id) => FONTS.find((f) => f.id === id);

  // Where a font can be chosen: in general, then passage by passage (which follow the general one).
  const SPOTS = [
    ['title', 'Títulos', 'title'],
    ['text', 'Textos', 'text'],
    ['names', 'Nomes de vocês', 'title'],
    ['date', 'Data do casamento', 'title'],
    ['guest', 'Nome do convidado', 'text'],
    ['lead', 'Frase do convite', 'text'],
    ['letterTitle', 'Título da carta', 'title'],
    ['letterText', 'Texto da carta', 'text'],
    ['dayTitle', 'Títulos de “O grande dia”', 'title'],
    ['dayText', 'Textos de “O grande dia”', 'text'],
    ['giftsTitle', 'Título dos presentes', 'title'],
    ['giftsText', 'Textos dos presentes', 'text'],
    ['buttons', 'Botões', 'text'],
  ].map(([key, label, kind]) => ({ key, label, kind, general: key === kind }));

  // The fonts of the original design, by page. `max`: the ribbon's card is full to the edge, so there
  // no font may grow, and scripts sit on tighter lines.
  const ORIGINAL_FONTS = {
    page: { title: 'bebas', text: 'ebgaramond' },
    envelope: { title: 'bebas', text: 'ebgaramond' },
    fita: { title: 'cormorant', text: 'cormorant', max: 0.92 },
    postal: { title: 'dmserif', text: 'ebgaramond' },
  };

  const fontsUrl = (fonts) => `https://fonts.googleapis.com/css2?${fonts.map((f) => `family=${f.name.replace(/ /g, '+')}${f.axes}`).join('&')}&display=swap`;
  const loaded = new Set();
  function load(ids) {
    const fonts = [...new Set(ids)].filter((id) => !loaded.has(id)).map(fontOf).filter(Boolean);
    if (!fonts.length) return;
    fonts.forEach((f) => loaded.add(f.id));
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: fontsUrl(fonts) });
    window.OpeningColors?.busy(new Promise((done) => { link.onload = done; link.onerror = done; }));
    document.head.append(link);
  }
  const stack = (f) => `'${f.name}', ${f.group === 'Manuscrita' ? 'cursive' : f.group === 'Moderna' ? 'sans-serif' : 'Georgia, serif'}`;

  const setter = () => { const { style } = document.documentElement; return (name, value) => { if (value) style.setProperty(name, value); else style.removeProperty(name); }; };

  // For each spot: --f-<spot> the family, --k-<spot> its size against the original, and for titles
  // --l- line height, --s- letter spacing and --c- capitals (only the fonts made for them).
  function applyFonts(where, chosen = {}) {
    const set = setter();
    const original = ORIGINAL_FONTS[where];
    const used = [];
    for (const { key, kind } of SPOTS) {
      const font = fontOf(chosen?.[key]) || fontOf(chosen?.[kind]);
      if (font) used.push(font.id);
      const same = !font || font.id === original[kind];
      const size = same ? 1 : Math.min(original.max || 1.25, Math.max(0.6, (fontOf(original[kind])[kind] / font[kind]) * (kind === 'title' ? 0.94 : 1))); // titles are set tighter than their font
      set(`--f-${key}`, font && stack(font));
      set(`--k-${key}`, !same && size.toFixed(3));
      if (kind !== 'title') continue;
      set(`--l-${key}`, !same && (original.max ? '0.98' : font.group === 'Manuscrita' ? '1.15' : '1.04'));
      set(`--s-${key}`, !same && '0');
      set(`--c-${key}`, !same && font.id !== 'bebas' && 'none');
    }
    load(used);
  }

  // The part of a photo that has to show, chosen in the admin: a box ({ x, y, w, h }, in % of the photo).
  // Whatever the shape of the frame, the photo comes as close as it can with the whole box in view; in a
  // frame too narrow or too low for it, the middle or upper part of the box shows. Photos chosen before the box (and
  // the backgrounds) have { x, y, z }: the visible window sits at x% and y% of what is left over, z times
  // closer. `seen` turns the first into the second for a photo of pw × ph in a frame of fw × fh, whose
  // last `covered` pixels are behind something.
  const at = (f) => f && `${f.x}% ${f.y}%`;
  function seen(f, pw, ph, fw, fh, covered = 0) {
    if (!f || f.w === undefined) return f;
    const cover = Math.max(fw / pw, fh / ph);
    const clear = fh - covered;
    const [w, h] = [(f.w / 100) * pw, (f.h / 100) * ph];
    const z = Math.min(3, Math.max(1, (Math.min(fw / w, clear / h) * 0.92) / cover)); // with some air around it
    const scale = cover * z;
    const place = (start, size, photo, window, view) => {
      const from = start + (size - view) * (size > view ? 0.3 : 0.5); // too big for it: its upper part, where the faces are
      const left = photo - window;
      return left < 0.5 ? 50 : Math.min(100, Math.max(0, (from / left) * 100));
    };
    return { x: place((f.x / 100) * pw, w, pw, fw / scale, fw / scale), y: place((f.y / 100) * ph, h, ph, fh / scale, clear / scale), z };
  }
  // The box depends on the frame, so it is worked out again when the frame changes or the photo arrives.
  const boxes = new WeakMap();
  const fit = (img) => {
    const { naturalWidth: pw, naturalHeight: ph, clientWidth: fw, clientHeight: fh } = img;
    if (!boxes.has(img) || !pw || !fw || !fh) return;
    const cut = getComputedStyle(img).getPropertyValue('--covered').trim();
    put(img, seen(boxes.get(img), pw, ph, fw, fh, cut.endsWith('%') ? (parseFloat(cut) / 100) * fh : parseFloat(cut) || 0));
  };
  const sizes = window.ResizeObserver && new ResizeObserver((all) => all.forEach((e) => fit(e.target)));
  const arrived = (e) => fit(e.currentTarget);
  function frame(img, f) {
    if (f?.w === undefined) {
      if (boxes.delete(img)) sizes?.unobserve(img);
      put(img, f);
      return;
    }
    const known = boxes.has(img);
    boxes.set(img, f);
    if (!known) { img.addEventListener('load', arrived); sizes?.observe(img); }
    fit(img);
  }
  function put(img, f) {
    const { style } = img;
    const out = f ? 1 - 1 / f.z : 0;
    style.objectPosition = style.transformOrigin = at(f) || '';
    style.scale = out ? f.z : '';
    style.clipPath = out ? `inset(${[f.y, 100 - f.x, 100 - f.y, f.x].map((v) => `${(v * out).toFixed(3)}%`).join(' ')})` : ''; // no bigger than its frame
  }
  // Every photo of the page that the couple changed (`photos`) or framed (`focus`).
  function photos(SITE, root = document) {
    root.querySelectorAll('[data-photo]').forEach((img) => {
      const { photo: slot } = img.dataset;
      if (SITE.photos?.[slot]) img.src = SITE.photos[slot];
      frame(img, SITE.focus?.[slot]);
    });
  }

  /* ---------- the site's colours and background ---------- */
  // `follows`: until it is chosen, it is the same as this other colour. `part`: one part's background.
  const COLORS = [
    { key: 'ground', label: 'Fundo', original: '#a6b3bc', at: 'top' },
    { key: 'paper', label: 'Papel e cartões', original: '#eeeeea', at: 'top' },
    { key: 'ink', label: 'Letras', original: '#1c1c1c', at: 'top' },
    { key: 'title', label: 'Nomes e títulos', original: '#1c1c1c', at: 'top', follows: 'ink' },
    { key: 'mark', label: 'Destaques: o “&” e os ícones', original: '#2c3620', at: 'top', follows: 'accent' },
    { key: 'accent', label: 'Botões e faixa', original: '#2c3620', at: 'top' },
    { key: 'button', label: 'Letras dos botões', original: '#e3e2da', at: 'top' },
    { key: 'sage', label: 'Carta', original: '#b7c8be', at: 'letter', part: true },
    { key: 'day', label: 'O grande dia', original: '#a6b3bc', at: 'day', part: true, follows: 'ground' },
    { key: 'blush', label: 'Presentes', original: '#d6c4b8', at: 'gifts', part: true },
    { key: 'reply', label: 'Confirmar presença', original: '#2c3620', at: 'rsvp', part: true, follows: 'accent' },
    { key: 'foot', label: 'Fim da página', original: '#a6b3bc', at: 'foot', part: true, follows: 'ground' },
  ];
  const PALETTES = [
    { name: 'Oliva', colors: { ground: '#b9c0a6', paper: '#faf6ec', accent: '#46532d', sage: '#d5dac3', blush: '#e6dcc4' } },
    { name: 'Terracota', colors: { ground: '#dcbfa6', paper: '#fdf8f0', accent: '#994a31', sage: '#ecd8c4', blush: '#e3c4ad' } },
    { name: 'Vinho', colors: { ground: '#5b2433', paper: '#fbf5ef', accent: '#7a2438', sage: '#ecd9d3', blush: '#dfc3bd' } },
    { name: 'Marinho', colors: { ground: '#26364d', paper: '#f8f6f0', accent: '#2b4468', sage: '#cfd8e3', blush: '#e4dccb' } },
    { name: 'Rosa antigo', colors: { ground: '#dcb9b5', paper: '#fdf8f5', accent: '#94505c', sage: '#f0dcd8', blush: '#e8cdb9' } },
    { name: 'Lavanda', colors: { ground: '#b9b4cf', paper: '#faf8fc', accent: '#574b7d', sage: '#d9d5e8', blush: '#ead9d4' } },
  ];
  // the couple's own photo as a background: `texture` says so with this id, the photo is in `photos`
  const OWN_PHOTO = 'foto';
  const VEIL = { page: 45, opening: 0 }; // how much of the background colour covers it, in %

  // SITE = window.SITE: { page: { colors, texture, veil, cover }, photos, tones, fonts }
  let turn = 0;
  function applyPage(SITE) {
    const { HEX, mix, inkOn, readable, contrast, backdrop, busy, arrived } = window.OpeningColors;
    const mine = ++turn; // only the last choice wins while the couple drags the picker
    const set = setter();
    const page = SITE.page || {};
    const own = Object.fromEntries(COLORS.filter(({ key }) => HEX.test(page.colors?.[key] || '')).map(({ key }) => [key, page.colors[key]]));
    const val = (key) => own[key] || COLORS.find((c) => c.key === key).original;
    const back = backdrop(page.texture, { src: SITE.photos?.pageBack, tone: SITE.tones?.pageBack, veil: page.veil ?? VEIL.page }, own.ground);

    const covered = Boolean(back) && page.cover !== false;
    const { classList } = document.documentElement;
    classList.toggle('has-backdrop', Boolean(back));
    classList.toggle('is-covered', covered);
    set('--backdrop-size', back?.size);
    set('--backdrop-at', page.texture === OWN_PHOTO && at(SITE.focus?.pageBack));
    set('--backdrop-veil', back?.veil);
    if (back) busy(back.url.then(arrived).then((url) => { if (mine === turn) set('--backdrop', `url("${url}")`); }));
    else set('--backdrop', '');

    const ground = own.ground || back?.ground;
    const base = back?.base || ground; // what the eye sees behind the words
    const ink = own.ink || (own.paper && inkOn(own.paper));
    const on = (bg) => (contrast(ink || val('ink'), bg) >= 4.5 ? ink || val('ink') : inkOn(bg));
    const changed = Boolean(ground || Object.keys(own).length);
    const set2 = (name, value) => set(name, changed && value);

    set('--ground', ground);
    set('--ground-2', ground && mix(ground, '#ffffff', 0.14));
    set('--slate-light', ground && mix(ground, '#ffffff', 0.45));
    set('--base', base);
    set('--paper', own.paper);
    set('--paper-2', own.paper && mix(own.paper, inkOn(own.paper), 0.07));
    set('--balloon', own.paper);
    set('--ink', ink);
    set('--muted', ink && readable(mix(ink, val('paper'), 0.28), val('paper')));
    set('--accent', own.accent);
    set('--accent-2', own.accent && mix(own.accent, inkOn(own.accent), 0.12));
    set('--accent-ink', own.button || (own.accent && inkOn(own.accent)));
    set('--strong', own.accent); // the dark buttons follow the others once a colour is chosen
    set('--strong-ink', own.accent && (own.button || inkOn(own.accent)));
    set('--sage', own.sage);
    set('--blush', own.blush);
    set('--title', own.title);
    // the parts of the page: over a photo that covers it all, none has its own background
    const behind = (key) => (!covered && own[key]) || base || val('ground');
    set('--day', !covered && own.day);
    set('--foot', !covered && own.foot);
    set('--reply', own.reply);
    set('--reply-ink', own.reply && inkOn(own.reply));
    // words and marks over each colour stay readable, whatever was chosen
    set2('--on-base', on(base || val('ground')));
    set2('--on-sage', on(val('sage')));
    set2('--on-blush', on(val('blush')));
    set2('--on-slate', on(ground ? mix(ground, '#ffffff', 0.45) : '#c9d2d8'));
    set2('--on-day', on(behind('day')));
    const mark = own.mark || val('accent');
    const least = own.mark ? 1.8 : 3; // a colour they picked stays as it is, unless it would vanish
    set2('--mark-paper', readable(mark, val('paper'), least));
    set2('--mark-sage', readable(mark, val('sage'), least));
    set2('--mark-foot', readable(mark, behind('foot'), least));
    set('--title-day', own.title && readable(own.title, behind('day'), 3));
    set('--title-gifts', own.title && readable(own.title, covered ? base : val('blush'), 3));

    const theme = document.querySelector('meta[name="theme-color"]');
    if (theme) theme.content = base || val('ground');
  }

  function page(SITE = window.SITE || {}) {
    applyFonts('page', SITE.fonts);
    applyPage(SITE);
  }
  // The same for an opening: its background, colours and fonts.
  function opening(name, SITE = window.SITE || {}) {
    window.OpeningColors.apply(name, SITE.colors, SITE.texture, { src: SITE.photos?.openingBack, tone: SITE.tones?.openingBack, at: at(SITE.focus?.openingBack), veil: SITE.veil ?? VEIL.opening }, SITE.liner);
    applyFonts(name, SITE.fonts);
  }

  // Every page starts covered by its own background colour (html.is-loading, in the styles) and only shows
  // once it is as the couple made it: their colours, fonts, words and first photos. Nobody sees the
  // original design, or pieces arriving, first. On a slow connection it waits `most` ms for what is missing.
  async function show(images = [], most = 3000) {
    const { documentElement: html, body } = document;
    if (!html.classList.contains('is-loading')) return;
    const complete = async () => {
      await window.OpeningColors.painted();
      void body.offsetHeight; // the words ask for their fonts
      await Promise.allSettled([document.fonts?.ready, ...[...images].map((img) => img.decode())]);
    };
    await Promise.race([complete(), new Promise((ok) => setTimeout(ok, most))]);
    const covered = getComputedStyle(body).opacity === '0';
    html.classList.remove('is-loading');
    if (covered && !matchMedia('(prefers-reduced-motion: reduce)').matches) body.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 480, easing: 'ease-out' });
  }

  // In the admin's preview (?embed) the page changes while the couple is choosing, and goes to the
  // part they are changing.
  function follow(SITE, paint, go) {
    if (window.self === window.top || !new URLSearchParams(location.search).has('embed')) return;
    addEventListener('message', (e) => {
      if (e.origin !== location.origin || !e.data?.look) return;
      Object.assign(SITE, e.data.look);
      paint();
      if (e.data.at) go?.(e.data.at);
    });
    window.parent.postMessage('look-ready', location.origin);
  }

  return { FONTS, SPOTS, COLORS, PALETTES, ORIGINAL_FONTS, OWN_PHOTO, VEIL, fontOf, stack, load, applyFonts, page, opening, show, photos, frame, seen, at, follow };
})();
