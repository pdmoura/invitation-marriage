// Shared behaviour for the opening concepts: who the invite is for, the move from the letter to the
// site and a few animation helpers. Each concept page only choreographs its reveal.
(() => {
  const W = window.WEDDING;
  const params = new URLSearchParams(location.search);
  // On a real guest link (/c/<token>) the server serves this page as the chosen opening;
  // in the gallery the token comes as ?c=<token>.
  // Only what a real code looks like is ever used: it goes into addresses this page asks for.
  const fromPath = location.pathname.match(/^\/c\/([^/?#]+)/i);
  const code = fromPath ? fromPath[1] : params.get('c') || '';
  const token = /^[a-z0-9]{4,20}$/i.test(code) ? code : '';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Without a valid invite there is no place or time to show: on to the site. (The couple, logged in
  // to the admin, see every opening with a made-up guest.)
  if (window.SITE?.guest === false) location.replace(token && !fromPath ? `/c/${encodeURIComponent(token)}` : '/');
  if (window.self !== window.top) document.documentElement.classList.add('in-frame');
  if (fromPath || params.has('embed')) document.documentElement.classList.add('is-guest'); // no "← Conceitos" for guests or in the admin preview

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const ours = $$('style, link[rel="stylesheet"]', document.head); // the opening's own styles: out when the site comes in
  // ?slow=4 plays every step four times slower (for reviewing the motion frame by frame).
  const slow = Math.max(1, Number(params.get('slow')) || 1);
  const wait = (ms) => new Promise((r) => setTimeout(r, reduced ? 0 : ms * slow));

  // el.animate() that keeps its end state (instant with reduced motion). play() gives the Animation
  // itself, for a step that has to know where it is; anim() resolves when it's done.
  const play = (el, keyframes, opts = {}) => el.animate(keyframes, { fill: 'forwards', ...opts, duration: reduced ? 1 : (opts.duration ?? 600) * slow, delay: reduced ? 0 : (opts.delay ?? 0) * slow });
  function anim(el, keyframes, opts = {}) {
    const a = play(el, keyframes, opts);
    return a.finished.then(() => { try { a.commitStyles(); a.cancel(); } catch { /* element left the DOM */ } });
  }

  // Language: the one the couple chose for this guest (or ?lang=), with the couple's own wording first.
  const LANGS = ['pt', 'en', 'es'];
  const SITE = window.SITE || {};
  let lang = LANGS.includes(params.get('lang')) ? params.get('lang') : 'pt';
  const own = (l, key) => SITE.texts?.[l]?.[key];
  const I18N = window.I18N || { pt: {} };
  const t = (key, vars = {}) => String(own(lang, key) ?? I18N[lang]?.[key] ?? own('pt', key) ?? I18N.pt?.[key] ?? key)
    .replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
  const locale = () => I18N[lang]?.locale || 'pt-BR';

  const tz = 'America/Sao_Paulo';
  const date = new Date(W.date);
  const fmt = (o) => new Intl.DateTimeFormat(locale(), { timeZone: tz, ...o }).format(date);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const dateLong = () => cap(fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));

  // The couple's background, colours and fonts. In the admin's preview they change while the couple
  // is choosing.
  const paint = () => {
    const { opening } = document.body.dataset;
    window.OpeningColors.apply(opening, SITE.colors, SITE.texture, { src: SITE.photos?.openingBack, tone: SITE.tones?.openingBack, at: window.Look.at(SITE.focus?.openingBack), veil: SITE.veil ?? window.Look.VEIL.opening }, SITE.liner);
    window.Look.applyFonts(opening, SITE.fonts);
  };
  paint();
  let looking = ''; // what they are changing, for the page that shows it (the envelope's lining)
  window.Look.follow(SITE, paint, (at) => { looking = at; dispatchEvent(new CustomEvent('look-at', { detail: at })); });

  // How to open it, shown: a hand cursor clicking the label (base.css). The label opens the
  // invitation as well.
  const mouse = !matchMedia('(pointer: coarse)').matches;
  $('[data-hint]').insertAdjacentHTML('beforeend', `<span class="cue" aria-hidden="true"><span class="cue__ring"></span>
    <svg class="cue__hand" viewBox="0 0 24 24"><path d="M7 15l-1-1V4a2 2 0 0 1 4 0v5a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82Z"/><path d="M10 9v2.5M14 10v1.5M18 11v1" fill="none"/></svg></span>`);
  $('[data-hint]').addEventListener('click', () => $('[data-open]').click());

  const DEMO = { name: 'Joana e família' };
  let invite = DEMO;

  async function loadInvite() {
    if (!token) return invite;
    try {
      const r = await fetch(`/api/invite/${encodeURIComponent(token)}`);
      if (r.ok) invite = await r.json();
      if (!params.get('lang') && LANGS.includes(invite.lang)) lang = invite.lang;
      // A guest link that doesn't exist (typo, deleted invite) must not show the demo guest.
      else if (fromPath && r.status === 404) location.replace('/');
    } catch { /* offline: keep the demo so the concept still plays */ }
    return invite;
  }

  // Fill every [data-bind] in the page from the wedding config and the invite,
  // every [data-i18n] with the text in the guest's language, and the couple's photos.
  function bind() {
    document.documentElement.lang = locale();
    $$('[data-i18n]').forEach((el) => { el.innerText = t(mouse ? el.dataset.i18n.replace('open.hint', 'open.click') : el.dataset.i18n); });
    $$('[data-i18n-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nLabel)); });
    window.Look.photos(SITE);
    // No time for the party: it follows the ceremony. Same venue: say so instead of repeating it.
    const samePlace = W.party.place === W.ceremony.place && W.party.address === W.ceremony.address;
    const values = {
      first: W.couple.first,
      second: W.couple.second,
      to: invite.name,
      date: dateLong(),
      shortDate: fmt({ day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '.'),
      day: fmt({ day: '2-digit' }),
      month: fmt({ month: 'long' }),
      year: fmt({ year: 'numeric' }),
      weekday: fmt({ weekday: 'long' }),
      ceremonyTime: W.ceremony.time,
      ceremonyPlace: W.ceremony.place,
      ceremonyAddress: W.ceremony.address,
      partyTime: W.party.time || t('open.after'),
      partyPlace: samePlace ? t('open.samePlace') : W.party.place,
      city: W.cityShort,
      // the postcard: the town after the date, and "TOWN · UF" on the postmark
      town: W.cityShort ? ` · ${W.cityShort.split(',')[0].trim()}` : '',
      postmark: W.cityShort ? W.cityShort.replace(/\s*,\s*/g, ' · ').toUpperCase() : null,
    };
    $$('[data-bind]').forEach((el) => { if (values[el.dataset.bind] != null) el.textContent = values[el.dataset.bind]; });
    $$('[data-maps]').forEach((a) => { const url = W[a.dataset.maps]?.mapsUrl || W.ceremony.mapsUrl; if (url) a.href = url; a.hidden = !url; });
    $$('[data-maps="party"]').forEach((a) => { a.hidden = samePlace; });
    $$('[data-party-at]').forEach((el) => { el.style.display = W.party.time ? 'inline' : 'none'; });
    $$('[data-party-after]').forEach((el) => { el.style.display = W.party.time ? 'none' : ''; });
    if (!W.party.time) $$('[data-i18n="open.receptionAt"]').forEach((el) => { el.textContent = t('open.reception'); });
    // Without a real invite (the gallery, the admin's preview) the site shows the same made-up guest.
    $$('[data-site]').forEach((a) => { a.href = token ? `/c/${encodeURIComponent(token)}?noenvelope` : `/?preview${params.has('embed') ? '&embed' : ''}&lang=${lang}`; });
  }

  /* ---------- from the letter to the full site ---------- */
  // The letter shows only names, date and place. After a moment to read it, it comes closer and
  // becomes the site, where the guest looks around and replies whenever they like.
  const PAUSE = 4500; // time to read the letter
  const embedded = window.self !== window.top;
  const alone = !reduced && (!embedded || params.has('embed')); // it goes on by itself, no button needed
  let leaving = false;
  let push = null;

  // The site takes the place of the opening in this same page: nothing loads again and the song goes
  // on. Its page, styles, scripts and first photo are fetched while the guest reads.
  const listening = new AbortController(); // what the opening listens to, until it leaves
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: listening.signal });
  const arrives = (el) => new Promise((ok, no) => { el.onload = ok; el.onerror = no; });
  let site = null;
  const prepare = () => (site ??= (async () => {
    const res = await fetch($('[data-site]').href, { credentials: 'same-origin' });
    // Only the site's own page may take this page's place: never another address, never data.
    const { origin, pathname } = new URL(res.url);
    const isPage = origin === location.origin && (pathname === '/' || /^\/c\/[a-z0-9]{4,20}$/i.test(pathname));
    if (!res.ok || !isPage || !/^text\/html\b/i.test(res.headers.get('content-type') || '')) throw new Error('site');
    const page = new DOMParser().parseFromString(await res.text(), 'text/html');
    // The couple's photos from the start, not the example ones first.
    $$('[data-photo]', page).forEach((img) => { const src = SITE.photos?.[img.dataset.photo]; if (src) img.setAttribute('src', src); });
    const styles = $$('style, link[rel="stylesheet"]', page.head).map((el) => {
      const copy = document.importNode(el, true);
      copy.media = 'not all'; // loaded, but without touching the opening
      const done = el.matches('link') ? arrives(copy) : null;
      document.head.append(copy);
      // a font that doesn't come is no reason to wait
      return done && (el.getAttribute('href').startsWith('/') ? done : done.catch(() => {})).then(() => copy) || copy;
    });
    const here = new Set([...document.scripts].map((s) => s.src && new URL(s.src).pathname));
    // The site's scripts are files of this site. Anything else in the page is left out (and a script
    // written inside the page would not run: the site's security policy only allows files).
    const ownFile = (s) => s.hasAttribute('src') && new URL(s.getAttribute('src'), location.href).origin === location.origin;
    const scripts = $$('script', page).filter((s) => ownFile(s) && !here.has(new URL(s.getAttribute('src'), location.href).pathname));
    const code = scripts.map((s) => {
      const link = Object.assign(document.createElement('link'), { rel: 'preload', as: 'script', href: s.getAttribute('src') });
      document.head.append(link);
      return arrives(link);
    });
    const photo = new Image();
    photo.src = $('[data-photo="hero1"]', page)?.getAttribute('src') || '/img/site/hero.jpg';
    const soon = (p, ms) => Promise.race([p, new Promise((ok) => setTimeout(ok, ms))]);
    const [sheets] = await Promise.all([soon(Promise.all(styles), 8000), Promise.all(code), soon(photo.decode().catch(() => {}), 2500)]);
    if (!sheets) throw new Error('styles');
    return { page, styles: sheets, scripts };
  })());

  // Everything of the opening out, everything of the site in. Resolves once the site has filled itself in.
  async function become({ page, styles, scripts }, href) {
    listening.abort();
    const { documentElement: html, body } = document;
    history.replaceState(null, '', href); // "back" never lands on an opening that would lead here again
    const song = $('.music-btn');
    html.removeAttribute('style');
    html.className = '';
    html.lang = page.documentElement.lang;
    [...body.attributes].forEach(({ name }) => body.removeAttribute(name));
    [...page.body.attributes].forEach(({ name, value }) => body.setAttribute(name, value));
    document.title = page.title;
    $('meta[name="theme-color"]')?.setAttribute('content', $('meta[name="theme-color"]', page)?.content || '');
    ours.forEach((el) => el.remove());
    styles.forEach((el) => el.removeAttribute('media'));
    scripts.forEach((s) => s.remove());
    body.replaceChildren(...[...page.body.childNodes].map((n) => document.importNode(n, true)));
    if (song) body.append(song);
    window.Look.page(); // the couple's colours and fonts in the same step as the new page, never a frame later
    if (SITE.guest === false) html.classList.add('is-public');
    scrollTo(0, 0);
    const filled = new Promise((ok) => { addEventListener('site-ready', ok, { once: true }); setTimeout(ok, 900); });
    for (const s of scripts) {
      const run = document.createElement('script');
      run.src = s.getAttribute('src');
      run.async = false;
      document.head.append(run);
    }
    await filled;
  }

  // The letter turns into the card at the top of the site (a view transition: see "from the letter"
  // in styles.css). Where the browser can't, the letter comes closer and fades and the site rises.
  async function leave() {
    if (leaving) return;
    leaving = true;
    const { href } = $('[data-site]');
    if (embedded) { location.href = href; return; } // the admin's preview
    let next;
    try { next = await prepare(); } catch { location.replace(href); return; } // the old way, rather than not at all
    const { body, documentElement: html } = document;
    if (reduced) { await become(next, href); return; }
    if (!document.startViewTransition) {
      await play($('.stage'), [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.16)' }], { duration: 560, easing: 'cubic-bezier(.5,0,.8,.5)' }).finished;
      await become(next, href);
      return;
    }
    if (body.classList.contains('is-open')) body.classList.add('is-leaving');
    const vt = document.startViewTransition(async () => {
      const ready = become(next, href);
      html.classList.add('from-letter', 'is-arriving');
      await ready;
    });
    vt.ready.catch(() => {});
    vt.finished.finally(() => html.classList.remove('is-arriving'));
  }
  const showButton = () => document.body.classList.add('has-button');
  function setupLeave() {
    $$('[data-site], [data-skip]').forEach((a) => a.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      leave();
    }));
  }

  // Each opening calls this once the letter is open. The letter drifts closer while the time runs,
  // and both stop while the guest is touching it or is in another tab (the map). Someone moving by
  // keyboard, or with animations turned off, gets a button instead.
  function opened() {
    if (!embedded) prepare().catch(() => {});
    if (!alone) { showButton(); $('[data-site]').focus({ preventScroll: true }); return; }
    // it keeps moving past the pause, so nothing stands still while the site's page arrives
    push = play($('[data-vt="letter"]'), [{ transform: 'none' }, { transform: 'scale(1.09)' }], { duration: PAUSE * 1.5, easing: 'cubic-bezier(.45,0,.9,.75)' });
    let stopped = false;
    let time = 0;
    let last = performance.now();
    let held = false;
    const hold = () => { held = true; if (push.playState === 'running') push.pause(); };
    const go = () => { if (stopped || document.hidden) return; held = false; if (push.playState === 'paused') push.play(); };
    on(window, 'pointerdown', hold);
    on(window, 'pointerup', go);
    on(window, 'pointercancel', go);
    on(document, 'visibilitychange', () => (document.hidden ? hold() : go()));
    on(window, 'keydown', (e) => { if (e.key === 'Tab') { stopped = true; hold(); showButton(); } });
    (function tick(at) {
      if (leaving) return;
      if (!held) time += Math.min(at - last, 100);
      last = at;
      if (time >= PAUSE * slow) leave(); else requestAnimationFrame(tick);
    })(last);
  }

  // Replay from the gallery or the "rever" link.
  function setupReplay() {
    $$('[data-replay]').forEach((b) => b.addEventListener('click', () => location.reload()));
    on(window, 'message', (e) => { if (e.data === 'replay') location.reload(); });
  }

  async function ready() {
    await Promise.all([loadInvite(), document.fonts?.ready]);
    bind();
    paint(); // pieces a page adds by script (the seal)
    setupReplay();
    setupLeave();
    return invite;
  }

  window.Convite = { ready, opened, play, anim, wait, reduced, $, $$, t, get invite() { return invite; }, get looking() { return looking; } };
})();
