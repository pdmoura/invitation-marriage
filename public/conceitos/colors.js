// The colours of the invitation's opening, chosen by the couple in the admin (Site › Aparência).
// One palette for the three openings: each one uses the colours it has. A colour that wasn't
// chosen keeps the opening's original, and text colours follow by themselves so it stays readable.
// Used by the openings (OpeningColors.apply) and by the admin (lists, defaults, contrast).
window.OpeningColors = (() => {
  // key, name in the admin, and the original colour in each opening that has it
  const KEYS = [
    ['ground', 'Fundo', { envelope: '#9db1bd', fita: '#d9c6aa', postal: '#252c21' }],
    ['envelope', 'Envelope', { envelope: '#eee6d6' }],
    ['paper', 'Papel', { envelope: '#f6f2e9', fita: '#fbf8f1', postal: '#f4efe3' }],
    ['ink', 'Letras', { envelope: '#23231f', fita: '#3a2a20', postal: '#23261d' }],
    ['title', 'Nomes e data', { envelope: '#23231f', fita: '#3a2a20', postal: '#23261d' }],
    ['seal', 'Lacre', { envelope: '#4e5a34' }],
    ['accent', 'Botões e detalhes', { envelope: '#2c3620', fita: '#a4553b', postal: '#2f4a3a' }],
    ['highlight', 'Destaque', { postal: '#e8b532' }],
  ].map(([key, label, original]) => ({ key, label, original }));
  const LABELS = { fita: { accent: 'Fita e botões' } };

  const PALETTES = [
    { id: 'oliva', name: 'Oliva', colors: { ground: '#b9c0a6', envelope: '#f1ead9', paper: '#faf6ec', seal: '#58663a', accent: '#46532d', highlight: '#e2b33c' } },
    { id: 'terracota', name: 'Terracota', colors: { ground: '#dcbfa6', envelope: '#f3e4d3', paper: '#fdf8f0', seal: '#a4482f', accent: '#994a31', highlight: '#e9b44c' } },
    { id: 'vinho', name: 'Vinho', colors: { ground: '#5b2433', envelope: '#efdfd6', paper: '#fbf5ef', seal: '#7c1f35', accent: '#7a2438', highlight: '#e3b778' } },
    { id: 'azul', name: 'Marinho', colors: { ground: '#26364d', envelope: '#e8e6df', paper: '#f8f6f0', seal: '#2f4566', accent: '#2b4468', highlight: '#d9b66a' } },
    { id: 'rosa', name: 'Rosa antigo', colors: { ground: '#dcb9b5', envelope: '#f7e8e4', paper: '#fdf8f5', seal: '#a8606a', accent: '#94505c', highlight: '#e5b98a' } },
    { id: 'lavanda', name: 'Lavanda', colors: { ground: '#b9b4cf', envelope: '#eeeaf3', paper: '#faf8fc', seal: '#665a8c', accent: '#574b7d', highlight: '#dcb95c' } },
  ];

  // Photographed backgrounds (img/fundos/<id>.jpg). `tone` is the photo's own colour: texts on the
  // background follow it, until the couple paints the photo with another "Fundo".
  const TEXTURES = [
    { id: 'linho', name: 'Linho', tone: '#9ca8ae', tile: true },
    { id: 'marmore', name: 'Mármore', tone: '#dfdddb' },
    { id: 'madeira', name: 'Madeira', tone: '#c7af97' },
    { id: 'folhas', name: 'Sombra de folhas', tone: '#e4ceb2' },
    { id: 'flores', name: 'Flores secas', tone: '#ebd4bd' },
    { id: 'azulejo', name: 'Azulejo', tone: '#c6c1c0' },
    { id: 'renda', name: 'Renda', tone: '#bead9e' },
    { id: 'barro', name: 'Barro', tone: '#cd7f5b' },
    { id: 'veludo', name: 'Veludo', tone: '#0b2413' },
  ];
  const textureOf = (id) => TEXTURES.find((x) => x.id === id);
  const textureSrc = (id, mini) => `/conceitos/img/fundos/${id}${mini ? '-mini' : ''}.jpg`;

  const HEX = /^#[0-9a-f]{6}$/i;
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const hex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
  const mix = (a, b, t) => { const [x, y] = [rgb(a), rgb(b)]; return hex(x.map((v, i) => v + (y[i] - v) * t)); };
  const lum = (h) => { const [r, g, b] = rgb(h).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const DARK = '#23231f';
  const LIGHT = '#fbf7ee';
  const inkOn = (bg) => (contrast(bg, DARK) >= contrast(bg, LIGHT) ? DARK : LIGHT);
  // the colour itself when it reads on `bg`, else pushed towards the ink until it does
  function readable(color, bg, min = 4.5) {
    const ink = inkOn(bg);
    for (let t = 0; t < 1; t += 0.08) { const c = mix(color, ink, t); if (contrast(c, bg) >= min) return c; }
    return ink;
  }

  const original = (opening, key) => KEYS.find((k) => k.key === key)?.original[opening];
  const keysFor = (opening) => KEYS.filter((k) => k.original[opening]).map((k) => ({ ...k, label: LABELS[opening]?.[k.key] || k.label }));

  // Photographs (linen, wax, satin) take the new colour and keep their own light and shade.
  const photos = new Map();
  function photo(src) {
    if (!photos.has(src)) {
      photos.set(src, new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const cv = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
          const cx = cv.getContext('2d', { willReadFrequently: true });
          cx.drawImage(img, 0, 0);
          const { data } = cx.getImageData(0, 0, cv.width, cv.height);
          const light = new Float32Array(data.length / 4);
          let sum = 0; let n = 0;
          for (let i = 0; i < light.length; i++) {
            light[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
            if (data[i * 4 + 3] > 128) { sum += light[i]; n++; }
          }
          resolve({ cv, cx, data, light, mean: sum / n || 1 });
        };
        img.onerror = reject;
        img.src = src;
      }));
    }
    return photos.get(src);
  }
  async function repaint(src, color) {
    const { cv, cx, data, light, mean } = await photo(src);
    const c = rgb(color);
    const out = cx.createImageData(cv.width, cv.height);
    for (let i = 0; i < light.length; i++) {
      const r = light[i] / mean;
      const up = r > 1 ? Math.min(1, (r - 1) * 0.35) : 0;
      for (let k = 0; k < 3; k++) out.data[i * 4 + k] = r <= 1 ? c[k] * r : c[k] + (255 - c[k]) * up;
      out.data[i * 4 + 3] = data[i * 4 + 3];
    }
    cx.putImageData(out, 0, 0);
    return cv.toDataURL(/\.jpe?g$/.test(src) ? 'image/jpeg' : 'image/png', 0.86);
  }

  // The photo behind a page: one of TEXTURES, painted with the couple's colour if they chose one, or
  // their own photo ('foto'), which keeps its colours under a veil of that colour (`veil` in %).
  // null when there is none. `ground` is the photo's colour, `base` what the words end up on.
  function backdrop(texture, photo = {}, color = '') {
    if (texture === 'foto') {
      if (!photo.src) return null;
      const tone = HEX.test(photo.tone || '') ? photo.tone : '#8a8a86';
      const ground = color || mix(tone, inkOn(tone) === DARK ? '#ffffff' : '#000000', 0.5); // lightens a light photo, darkens a dark one
      const veil = Math.max(0, Math.min(90, Number(photo.veil) || 0));
      return { ground, base: mix(tone, ground, veil / 100), veil: `${ground}${Math.round(veil * 2.55).toString(16).padStart(2, '0')}`, size: 'cover', url: Promise.resolve(photo.src) };
    }
    const own = textureOf(texture);
    if (!own) return null;
    const src = textureSrc(texture);
    return { ground: color || own.tone, base: color || own.tone, size: own.tile ? '420px' : 'cover', url: color ? repaint(src, color).catch(() => src) : Promise.resolve(src) };
  }

  /* ---------- on the opening page ---------- */
  let turn = 0;
  function apply(opening, colors = {}, texture = '', photo = {}) {
    const mine = ++turn; // only the last choice wins while the couple drags the picker
    const root = document.documentElement;
    const own = Object.fromEntries(keysFor(opening).map((k) => k.key).filter((k) => HEX.test(colors[k] || '')).map((k) => [k, colors[k].toLowerCase()]));
    const val = (k) => own[k] || original(opening, k);
    const set = (name, value) => { if (value) root.style.setProperty(name, value); else root.style.removeProperty(name); };

    // the background: a photo, if they chose one
    const back = backdrop(texture, photo, own.ground);
    const ground = own.ground || back?.ground;
    const behind = back?.base || ground; // what the words end up on
    root.classList.toggle('has-texture', Boolean(back));
    set('--texture-size', back?.size);
    set('--texture-at', texture === 'foto' && photo.at);
    set('--texture-veil', back?.veil);
    if (back) back.url.then((url) => { if (mine === turn) set('--texture', `url("${url}")`); });
    else set('--texture', '');

    set('--ground', ground);
    set('--ground-deep', ground && mix(ground, '#000000', 0.2));
    set('--on-ground', behind && inkOn(behind));
    set('--paper', own.paper);
    set('--paper-edge', own.paper && mix(own.paper, '#000000', 0.08));
    const ink = own.ink || (own.paper && inkOn(own.paper));
    set('--ink', ink);
    set('--muted', ink && readable(mix(ink, val('paper'), 0.3), val('paper')));
    set('--title', own.title);
    set('--accent', own.accent);
    set('--accent-ink', own.accent && inkOn(own.accent));
    set('--link', (own.accent || own.paper) && readable(val('accent'), val('paper')));
    set('--ipe', own.highlight);
    set('--env', own.envelope);
    set('--on-env', own.envelope && readable(mix(inkOn(own.envelope), own.envelope, 0.2), own.envelope));

    // the envelope is drawn in SVG: every tone moves with its base colour
    const base = rgb(original('envelope', 'envelope'));
    document.querySelectorAll('[data-env-tone]').forEach((el) => {
      const attr = el.tagName === 'stop' ? 'stop-color' : 'fill';
      const tone = el.dataset.envTone;
      el.setAttribute(attr, own.envelope ? hex(rgb(tone).map((v, i) => rgb(own.envelope)[i] * v / base[i])) : tone);
    });

    // the photographed pieces
    document.querySelectorAll('[data-tint]').forEach(async (el) => {
      const [key, src] = el.dataset.tint.split('|');
      const isImg = el.tagName === 'IMG';
      const show = (url) => { if (isImg) el.src = url || src; else el.style.setProperty('--photo', url ? `url("${url}")` : ''); };
      if (!own[key]) { if (el.dataset.tinted) { show(''); delete el.dataset.tinted; } el.style.visibility = ''; return; }
      if (isImg && !el.dataset.tinted) el.style.visibility = 'hidden'; // never flash the original colour
      try {
        const url = await repaint(src, own[key]);
        if (mine === turn) { show(url); el.dataset.tinted = '1'; }
      } catch { /* keep the original photo */ }
      el.style.visibility = '';
    });

    const theme = document.querySelector('meta[name="theme-color"]');
    if (theme && behind) theme.content = behind;
  }

  return { KEYS, PALETTES, TEXTURES, textureOf, textureSrc, keysFor, original, apply, backdrop, mix, readable, contrast, inkOn, HEX };
})();
