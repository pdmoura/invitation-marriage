(() => {
  const root = document.documentElement;
  root.classList.add('js');
  const cfg = window.WEDDING;
  const $ = (sel, scope = document) => scope.querySelector(sel);
  const $$ = (sel, scope = document) => [...scope.querySelectorAll(sel)];
  const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wide = () => matchMedia('(min-width: 821px)').matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, reduceMotion ? 0 : ms));
  const couple = `${cfg.couple.first} & ${cfg.couple.second}`;
  const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;

  const storage = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
    drop(key) { try { localStorage.removeItem(key); } catch { /* private mode */ } },
  };

  /* ---------------- language ---------------- */
  const LANGS = ['pt', 'en', 'es'];
  const params = new URLSearchParams(location.search);
  const browserLang = (navigator.language || 'pt').slice(0, 2);
  const pathLang = (location.pathname.match(/^\/(pt|en|es)\/?$/) || [])[1]; // the open site, sent in this language
  let lang = [params.get('lang'), pathLang, storage.get('wedding-lang', null)].find((l) => LANGS.includes(l)) || 'pt';
  if (!params.get('lang') && !pathLang && !storage.get('wedding-lang', null) && !location.pathname.startsWith('/c/') && LANGS.includes(browserLang)) lang = browserLang;
  // The couple's own wording (edited in the admin) wins over the built-in texts.
  const SITE = window.SITE || { texts: {}, photos: {}, order: [], hidden: [] };
  const own = (l, key) => SITE.texts?.[l]?.[key];
  // {time}, {city} and {town} in any text are the ceremony's hour and the place, which only guests have.
  const where = () => ({ time: cfg.ceremony?.time || '', city: cfg.cityShort || '', town: String(cfg.cityShort || '').split(',')[0].trim() });
  const PLACE = /\{(time|city|town)\}/g;
  // A text that names the hour or the town, on a site that has none written yet: its plain version (or nothing).
  const BARE = { 'letter.p2': 'letter.p2Public', 'day.title': 'day.titleBare', 'footer.text': 'footer.textBare', 'hero.where': '' };
  const t = (key, vars = {}) => {
    const place = where();
    const text = String(own(lang, key) ?? window.I18N[lang]?.[key] ?? own('pt', key) ?? window.I18N.pt[key] ?? ''); // a text this page's older i18n.js lacks: nothing, never the key
    if (key in BARE && [...text.matchAll(PLACE)].some(([, k]) => !place[k])) return BARE[key] ? t(BARE[key], vars) : '';
    return text.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? place[k] ?? '');
  };
  const locale = () => t('locale');

  const eventDate = new Date(cfg.date);
  const deadline = new Date(`${cfg.rsvpDeadline}T12:00:00-03:00`);
  const fmtDate = (opts, d = eventDate) => {
    const s = new Intl.DateTimeFormat(locale(), { timeZone: 'America/Sao_Paulo', ...opts }).format(d);
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const dayLabel = () => fmtDate({ day: 'numeric', month: 'long' }).replace(/^./, (c) => (lang === 'en' ? c : c.toLowerCase()));
  const deadlineLabel = () => (!cfg.rsvpDeadline ? '' : fmtDate({ day: 'numeric', month: 'long' }, deadline).replace(/^./, (c) => (lang === 'en' ? c : c.toLowerCase())));
  const shortDate = () => fmtDate({ day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '.');
  // "R$ 200", "$35" (dollars) or "$670 MXN" (Mexican pesos): see lib/catalog.js. Pix is always in reais.
  const inMoney = (value, currency) => {
    const digits = { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 };
    if (currency === 'MXN') return `$${new Intl.NumberFormat('es-MX', digits).format(value)}\u00a0MXN`;
    return new Intl.NumberFormat(currency === 'USD' && lang === 'en' ? 'en-US' : 'pt-BR', { style: 'currency', currency, ...digits }).format(value);
  };
  const brl = (value) => inMoney(value, 'BRL');
  const money = (value) => inMoney(value, catalog?.currency || 'BRL');
  const seatsLabel = (n) => `${n} ${n === 1 ? t('seat') : t('seats')}`;
  const pick = (obj) => (obj && typeof obj === 'object' ? obj[lang] || obj.pt : obj);

  function applyLanguage() {
    prepareLooks();
    root.lang = locale();
    $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    $$('[data-i18n="hero.where"], [data-i18n="day.travelTag"]').forEach((el) => { el.hidden = !el.textContent.trim(); }); // nothing written: no empty line
    $$('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
    $$('[data-i18n-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nLabel)); });
    $$('[data-long-date-weekday]').forEach((el) => { el.textContent = fmtDate({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); });
    $$('[data-short-date]').forEach((el) => { el.textContent = shortDate(); });
    $('[data-day-title]').textContent = t('day.title', { day: dayLabel() });
    $$('[data-dresscode]').forEach((el) => { el.textContent = pick(cfg.dressCode); });
    $('[data-rsvp-deadline-line]').textContent = t('letter.deadline', { deadline: deadlineLabel() });
    // No time for the party: it follows the ceremony. Same venue: say so instead of repeating it.
    const samePlace = cfg.party.place === cfg.ceremony.place && cfg.party.address === cfg.ceremony.address;
    $('[data-party-time]').textContent = cfg.party.time || t('day.after');
    $('[data-party-place]').textContent = samePlace ? t('day.samePlace') : cfg.party.place;
    $('[data-party-address]').textContent = samePlace ? cfg.party.place : cfg.party.address;
    $('[data-party-link]').hidden = samePlace;
    $$('[data-langs] [data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    updateCountdown();
    renderReplyAside();
    renderLetter();
    buildSpines();
    if (invite) renderInvite();
    else {
      // Someone without an invitation link: the site, without any of the reply parts (nor a "see you there").
      if (!giftPage) $('.hero__lead').textContent = t('hero.leadPublic');
      $('[data-i18n="footer.title"]').textContent = t('footer.titlePublic');
    }
    if (catalog) renderGifts();
  }

  /* ---------------- the letter: the site's, or one written only for this guest ---------------- */
  function renderLetter() {
    const own = invite?.letter;
    const name = (s) => s.replace(/\{nome\}/gi, () => invite?.name || '').replace(PLACE, (_, k) => where()[k]);
    $('#letter-title').textContent = name(own?.title || t('letter.title'));
    const text = own ? own.text : [t('letter.p1'), t(invite ? 'letter.p2' : 'letter.p2Public'), invite ? t('letter.p3') : ''].join('\n\n');
    $('[data-letter]').replaceChildren(...name(text).split(/\n{2,}/).filter((p) => p.trim()).map((p) => Object.assign(document.createElement('p'), { textContent: p.trim() })));
  }

  /* ---------------- the couple's photos, section order and hidden sections ---------------- */
  window.Look.photos(SITE);
  const mainEl = $('main');
  for (const key of SITE.order || []) { const sec = $(`[data-section="${key}"]`); if (sec) mainEl.append(sec); }
  for (const key of SITE.hidden || []) {
    $$(`[data-section="${key}"]`).forEach((el) => { el.hidden = true; });
    $$(`[data-nav="${key}"]`).forEach((el) => { el.hidden = true; });
  }

  // The admin's preview: the look changes there while the couple is choosing it (look.js).
  window.Look.follow(SITE, () => window.Look.page(SITE), (at) => {
    const target = at === 'top' ? root : at === 'foot' ? $('.back') : $(`[data-section="${at}"]`);
    if (!target || target.hidden) return;
    window.scrollTo({ top: at === 'top' ? 0 : target.getBoundingClientRect().top + scrollY, behavior: 'instant' });
  });

  /* ---------------- static bindings ---------------- */
  function bindDetails() {
    const bindings = { ...cfg, first: cfg.couple.first, second: cfg.couple.second };
    $$('[data-bind]').forEach((el) => { const v = get(bindings, el.dataset.bind); if (v != null) el.textContent = v; });
    $$('[data-href]').forEach((el) => { const v = get(cfg, el.dataset.href); if (v) el.href = v; el.hidden = !v; });
    $('.back__imprint [data-bind="cityShort"]').parentElement.hidden = !cfg.cityShort; // no town written: no lone separator
    const coupleChat = $('[data-whatsapp-couple]');
    coupleChat.hidden = !cfg.whatsapp;
    if (cfg.whatsapp) coupleChat.href = `https://wa.me/${cfg.whatsapp}`;
  }
  bindDetails();

  /* ---------------- countdown, in the bar at the top (contagem.js) ---------------- */
  const day = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  // Guests count to the ceremony. The open site doesn't know its time, so there it goes to the start of the day.
  const countTo = SITE.guest === false ? new Date(`${day(eventDate)}T00:00:00-03:00`) : eventDate;
  const counter = window.Countdown.make($('[data-count]'));
  let countTimer = 0;
  let turnAt = Infinity; // the cards start at zero and turn to today's numbers once the page has arrived
  function updateCountdown({ flip = true } = {}) {
    clearTimeout(countTimer);
    const left = window.Countdown.left(countTo);
    const today = !left && day(Date.now()) === day(eventDate);
    $('[data-count-box]').hidden = !left && !today;
    $('[data-count]').hidden = !left;
    $('[data-count-today]').hidden = !today;
    if (!left) return;
    const [d, h] = left;
    const names = [t(d === 1 ? 'count.day' : 'count.days'), t(h === 1 ? 'count.hour' : 'count.hours'), t('count.min'), t('count.sec')];
    $('[data-count]').setAttribute('aria-label', d ? t(d === 1 ? 'hero.count1' : 'hero.count', { n: d }) : t('count.today'));
    const now = performance.now();
    if (now < turnAt) counter.show(left.map((n, i) => [n > 99 ? '000' : 0, names[i]]), { flip: false });
    else {
      const first = turnAt > 0;
      turnAt = 0;
      counter.show(left.map((n, i) => [n, names[i]]), { flip, roll: first });
      if (first && !document.hidden) { countTimer = setTimeout(updateCountdown, 1400); return; } // the last card settles first
    }
    // right when the second changes; nothing runs while the page is in the background
    if (!document.hidden) countTimer = setTimeout(updateCountdown, now < turnAt ? turnAt - now : ((countTo - Date.now()) % 1000) + 5);
  }
  function startCountdown() {
    turnAt = performance.now() + (root.classList.contains('from-letter') ? 1100 : 400);
    document.addEventListener('visibilitychange', () => updateCountdown({ flip: false }));
    updateCountdown();
  }

  /* ---------------- calendar (.ics) ---------------- */
  $$('[data-add-calendar]').forEach((b) => b.addEventListener('click', () => {
    const end = new Date(eventDate.getTime() + 9 * 3600 * 1000);
    const fmt = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PedroESara//Casamento//PT', 'BEGIN:VEVENT',
      `UID:casamento-${fmt(eventDate)}@pedroesara`, `DTSTAMP:${fmt(new Date())}`, `DTSTART:${fmt(eventDate)}`, `DTEND:${fmt(end)}`,
      `SUMMARY:${t('calendar.title', { couple })}`, `LOCATION:${cfg.ceremony.place}\\, ${cfg.ceremony.address.replace(/,/g, '\\,')}`,
      `DESCRIPTION:${location.origin}${inviteToken ? `/c/${inviteToken}` : ''}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    a.download = 'casamento-pedro-e-sara.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }));

  /* ---------------- smooth scroll: light touch on desktop, native on phones ---------------- */
  let lenis = null;
  function startLenis() {
    if (reduceMotion || !window.Lenis) return;
    lenis = new window.Lenis({ lerp: 0.12, wheelMultiplier: 1, smoothWheel: true, anchors: { offset: -12 } });
    lenis.on('scroll', requestTick);
    playOnFirstSwipe();
    const raf = (time) => { lenis.raf(time); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
  }
  // Browsers only let sound start with a touch, and a swipe that they scroll themselves doesn't count as
  // one. So while the song waits (music.js), Lenis moves the page in the first swipes: then lifting the
  // finger is a touch like any other, and the song starts. After that, scrolling is the phone's own.
  function playOnFirstSwipe() {
    let left = 2;
    addEventListener('touchstart', (e) => {
      const waiting = left > 0 && e.touches.length === 1 && window.songWaits?.();
      // a page still gliding is caught by the finger before it goes back to the phone
      lenis.options.syncTouch = Boolean(waiting) || (lenis.options.syncTouch && lenis.isScrolling === 'smooth' && e.touches.length === 1);
    }, { capture: true, passive: true });
    addEventListener('touchend', () => { if (lenis.options.syncTouch && lenis.isScrolling) left -= 1; }, { passive: true });
  }
  const lockScroll = (on) => {
    if (lenis) (on ? lenis.stop() : lenis.start());
    document.body.style.overflow = on ? 'hidden' : '';
  };

  /* ---------------- signature move: the photograph slowly changes ---------------- */
  const photos = $$('.hero__photo img');
  let photoIndex = 0;
  if (!reduceMotion && photos.length > 1) {
    setInterval(() => {
      if (document.hidden) return;
      photos[photoIndex].classList.remove('is-on');
      photoIndex = (photoIndex + 1) % photos.length;
      photos[photoIndex].classList.add('is-on');
    }, 5600);
  }

  /* ---------------- entrances ---------------- */
  const io = new IntersectionObserver(
    (entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }),
    { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
  );
  const observeReveals = () => $$('[data-reveal]:not(.in)').forEach((el) => io.observe(el));

  /* ---------------- the day: cards fold into spines as you scroll (desktop) ---------------- */
  const deckSection = $('[data-deck]');
  const deckCards = $$('.deck__card', deckSection);
  const SPINE = 120;
  // Along the scroll each card first rests, open and still, and only then gives way to the next.
  // The section's height (styles.css) makes REST about 6 turns of the mouse wheel.
  const REST = 1;
  const MOVE = 0.8;
  const CARD_MS = 750; // and however fast someone scrolls, a card never folds quicker than this
  const deckSteps = deckCards.length - 1;
  const deckLength = deckCards.length * REST + deckSteps * MOVE;
  let deckAt = 0; // which card is open (1.5: halfway from the second to the third)
  let deckTime = 0;
  function deckTarget() {
    const span = deckSection.offsetHeight - innerHeight;
    const along = Math.min(1, Math.max(0, -deckSection.getBoundingClientRect().top / Math.max(1, span))) * deckLength;
    const card = Math.floor(along / (REST + MOVE));
    const x = Math.min(1, Math.max(0, (along - card * (REST + MOVE) - REST) / MOVE));
    return Math.min(deckSteps, card + x * x * (3 - 2 * x));
  }
  function buildSpines() {
    deckCards.forEach((card) => {
      let spine = $('.deck__spine', card);
      if (!spine) { spine = document.createElement('span'); spine.className = 'deck__spine'; spine.setAttribute('aria-hidden', 'true'); spine.innerHTML = '<span></span>'; card.append(spine); }
      spine.firstChild.textContent = `${$('.deck__time', card).textContent} · ${$('h3', card).textContent}`;
    });
  }
  function layoutDeck() {
    if (!wide() || reduceMotion) {
      deckCards.forEach((c) => { c.style.width = ''; c.style.transform = ''; c.classList.remove('is-spine'); [...c.children].forEach((ch) => { ch.style.opacity = ''; ch.style.visibility = ''; }); });
      return;
    }
    const target = deckTarget();
    const r = deckSection.getBoundingClientRect();
    const nowMs = performance.now();
    const most = Math.min(64, nowMs - deckTime) / CARD_MS;
    deckTime = nowMs;
    if (r.bottom < 0 || r.top > innerHeight) deckAt = target; // out of sight: no need to animate
    else deckAt += Math.max(-most, Math.min(most, target - deckAt));
    if (Math.abs(target - deckAt) > 0.0005) requestTick();
    const tt = deckAt;
    const track = $('[data-deck-track]');
    const full = Math.max(560, track.clientWidth - SPINE * tt);
    track.style.setProperty('--full', `${full}px`);
    deckCards.forEach((card, i) => {
      const slideIn = i === 0 ? 1 : Math.min(1, Math.max(0, tt - (i - 1)));
      const squeeze = Math.min(1, Math.max(0, tt - i));
      const width = full - (full - SPINE) * squeeze;
      card.style.width = `${width}px`;
      // it comes in right behind the one that folds, from just outside the screen
      card.style.transform = `translate3d(${(1 - slideIn) * 48}px, 0, 0)`;
      const fade = String(Math.min(1, Math.max(0, (0.8 - squeeze) * 2.2)));
      [...card.children].forEach((child) => {
        if (child.classList.contains('deck__spine')) return;
        child.style.opacity = fade;
        child.style.visibility = Number(fade) < 0.05 ? 'hidden' : '';
      });
      card.classList.toggle('is-spine', squeeze > 0.75);
    });
  }
  deckCards.forEach((card, i) => card.addEventListener('click', (e) => {
    if (!card.classList.contains('is-spine') || e.target.closest('a,button')) return;
    const span = deckSection.offsetHeight - innerHeight;
    const y = deckSection.offsetTop + (span * (i * (REST + MOVE) + REST / 2)) / deckLength;
    if (lenis) lenis.scrollTo(y); else scrollTo({ top: y, behavior: 'smooth' });
  }));

  /* ---------------- what to wear: the dress card opens the couple's ideas ---------------- */
  const looks = $('[data-looks]');
  const looksCard = $('[data-looks-card]');
  const looksFan = $('[data-looks-fan]');
  const looksGrid = $('[data-looks-grid]');
  const looksOne = $('[data-looks-one]');
  const looksStrip = $('[data-looks-strip]');
  const outfits = () => SITE.outfits || [];
  const smallLook = (src) => src.replace(/^(\/img\/traje\/\d+)\.webp$/, '$1-p.webp'); // ours have a small version
  let lookAt = 0;
  function prepareLooks() { // the card only opens when there is something to see
    looksCard.classList.toggle('has-looks', outfits().length > 0);
    $('[data-looks-open]').hidden = !outfits().length;
    $('[data-looks-peek]').hidden = !outfits().length;
    $('[data-looks-tap]').textContent = t(outfits().length === 1 ? 'looks.tap1' : 'looks.tap', { n: outfits().length });
    const few = outfits().slice(0, 3).map(smallLook);
    if ($$('img', looksFan).map((img) => img.getAttribute('src')).join() === few.join()) return;
    looksFan.replaceChildren(...few.map((src) => Object.assign(new Image(), { loading: 'lazy', decoding: 'async', alt: '', src })));
  }
  function renderLooks() {
    const label = (i) => t('looks.photo', { n: i + 1, total: outfits().length });
    const photo = (src, alt, loading) => Object.assign(new Image(), { loading, decoding: 'async', alt, src });
    looksGrid.replaceChildren(...outfits().map((src, i) => {
      const li = document.createElement('li');
      const b = Object.assign(document.createElement('button'), { type: 'button' });
      b.append(photo(smallLook(src), label(i), 'eager'));
      b.addEventListener('click', () => showLook(i));
      li.append(b);
      return li;
    }));
    looksStrip.replaceChildren(...outfits().map((src, i) => {
      const f = document.createElement('figure');
      f.append(photo(src, label(i), 'lazy'));
      return f;
    }));
  }
  function countLooks(i) {
    lookAt = i;
    $('[data-looks-count]').textContent = `${i + 1} / ${outfits().length}`;
    $$('[data-looks-step]').forEach((b) => { b.disabled = i + Number(b.dataset.looksStep) < 0 || i + Number(b.dataset.looksStep) >= outfits().length; });
  }
  function showLook(i, smooth = false) {
    looksGrid.hidden = true;
    looksOne.hidden = false;
    looks.classList.add('is-one');
    looksStrip.scrollTo({ left: i * looksStrip.clientWidth, behavior: smooth && !reduceMotion ? 'smooth' : 'instant' });
    countLooks(i);
    if (!smooth) looksStrip.focus({ preventScroll: true });
  }
  function allLooks() {
    const from = looks.classList.contains('is-one') ? lookAt : -1;
    looksGrid.hidden = false;
    looksOne.hidden = true;
    looks.classList.remove('is-one');
    if (from >= 0) $$('button', looksGrid)[from]?.focus(); // back where they were
  }
  function openLooks() {
    looksCard.classList.add('is-known');
    renderLooks();
    looks.classList.remove('is-one');
    allLooks();
    looks.showModal();
    $('.sheet__panel', looks).scrollTop = 0;
    lockScroll(true);
  }
  function closeLooks() {
    if (!looks.open) return;
    looks.classList.add('closing');
    setTimeout(() => { looks.classList.remove('closing'); looks.close(); }, reduceMotion ? 0 : 260);
  }
  // The whole card opens them, once it's the open one (folded, a click unfolds it: see above).
  looksCard.addEventListener('click', (e) => {
    if (!outfits().length || looksCard.classList.contains('is-spine') || e.target.closest('a,button') || String(getSelection())) return;
    openLooks();
  });
  $('[data-looks-open]').addEventListener('click', openLooks);
  $('[data-looks-peek]').addEventListener('click', () => {
    if (looksCard.classList.contains('is-spine')) return;
    openLooks();
  });
  // They fan out when the card comes into view; the hand rests for good once the guest has opened them.
  new IntersectionObserver(([e]) => looksCard.classList.toggle('is-showing', e.isIntersecting), { threshold: 0.45 }).observe($('.deck__photo', looksCard));
  $('[data-looks-close]').addEventListener('click', closeLooks);
  $('[data-looks-all]').addEventListener('click', allLooks);
  $$('[data-looks-step]').forEach((b) => b.addEventListener('click', () => showLook(Math.min(outfits().length - 1, Math.max(0, lookAt + Number(b.dataset.looksStep))), true)));
  looksStrip.addEventListener('scroll', () => { // swiped with a finger
    if (looksStrip.clientWidth && !looksOne.hidden) { const i = Math.round(looksStrip.scrollLeft / looksStrip.clientWidth); if (i !== lookAt) countLooks(i); }
  }, { passive: true });
  addEventListener('resize', () => { if (looks.open && !looksOne.hidden) showLook(lookAt); });
  looks.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by || looksOne.hidden) return;
    e.preventDefault();
    const i = lookAt + by;
    if (i >= 0 && i < outfits().length) showLook(i, true);
  });
  looks.addEventListener('close', () => lockScroll(false));
  looks.addEventListener('cancel', (e) => { e.preventDefault(); if (looksOne.hidden) closeLooks(); else allLooks(); });
  looks.addEventListener('click', (e) => { if (e.target === looks) closeLooks(); });

  let ticking = false;
  function requestTick() { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }
  function onScroll() {
    root.classList.toggle('is-scrolled', scrollY > 8);
    ticking = false;
    layoutDeck();
  }
  addEventListener('scroll', () => { if (!lenis) requestTick(); }, { passive: true });
  addEventListener('resize', requestTick);

  /* ---------------- toast ---------------- */
  let toastTimer;
  function toast(text) {
    const el = $('[data-toast]');
    clearTimeout(toastTimer);
    // A popover inside the open gift window: the only place that shows above it.
    if (el.showPopover) {
      if (el.matches(':popover-open')) el.hidePopover();
      (dlg.open ? dlg : document.body).append(el);
      el.showPopover();
    }
    el.textContent = text;
    void el.offsetWidth; // so it slides in
    el.classList.add('show');
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
      toastTimer = setTimeout(() => { if (el.showPopover && el.matches(':popover-open')) el.hidePopover(); }, 400);
    }, 3200);
  }

  /* ---------------- personalized invite + one-tap RSVP ---------------- */
  const pathToken = (location.pathname.match(/^\/c\/([a-z0-9]{4,20})\/?$/i) || [])[1];
  // /presentes: the gift list on its own, for anyone (also people who weren't invited).
  const giftPage = /^\/presentes\/?$/.test(location.pathname);
  if (giftPage) {
    root.classList.add('is-giftpage');
    $('[data-invite-greeting]').dataset.i18n = 'giftpage.kicker';
    $('[data-invite-greeting]').hidden = false;
    $('.hero__lead').dataset.i18n = 'giftpage.lead';
  }
  // Only the guest's own link (/c/<code>) is an invitation. The plain address is the open site for everyone,
  // also in a browser that opened an invitation before (it used to remember the code).
  const inviteToken = pathToken;
  storage.drop('wedding-invite');
  const previewing = params.has('preview') && SITE.guest !== false; // the couple, logged in to the admin
  const previewToken = !pathToken && previewing && params.get('preview');
  const giftToken = previewToken || (previewing ? null : inviteToken); // whose prices to show
  if (!inviteToken && !previewing) root.classList.add('is-public'); // from the first frame
  let invite = null;
  let rsvpShown = false;

  function showRsvp(state) {
    $$('[data-rsvp]').forEach((el) => { el.hidden = el.dataset.rsvp !== state; });
  }
  function renderReplyAside() {
    $('[data-reply-aside]').textContent = invite ? t('rsvp.aside', { seats: seatsLabel(invite.seats), deadline: deadlineLabel() }) : '';
  }
  function renderInvite() {
    $('[data-invite-name]').textContent = invite.name;
    const greeting = $('[data-invite-greeting]');
    greeting.textContent = t('hero.greeting', { name: invite.name });
    greeting.hidden = false;
    $('[data-rsvp-reserved]').textContent = t('rsvp.reserved', { seats: seatsLabel(invite.seats) });
    $('[data-seats]').innerHTML = Array.from({ length: invite.seats }, (_, i) => `<span style="--i:${i}">${icon('person')}</span>`).join('');
    $('[data-yes-text]').textContent = invite.seats === 1
      ? t('rsvp.yesText1', { day: dayLabel() })
      : t('rsvp.yesTextN', { n: invite.seats, day: dayLabel() });
    const nameInput = $('[data-donate] input[name=name]');
    if (!nameInput.value) nameInput.value = invite.name;
    renderReplyAside();
    if (!rsvpShown) { showRsvp(invite.status === 'pending' ? 'pending' : invite.status); rsvpShown = true; }
    renderNudge();
  }

  async function loadInvite() {
    // /?preview (from the admin): the site as a guest sees it, with a made-up invite and no saving.
    // /?preview=<code>: the same for a real invite, with its name, language and prices.
    if (previewToken) {
      const res = await fetch(`/api/invite/${encodeURIComponent(previewToken)}?preview`).catch(() => null);
      if (res?.ok) { invite = { ...(await res.json()), preview: true }; if (LANGS.includes(invite.lang)) lang = invite.lang; return; }
    }
    if (previewing && !pathToken) { invite = { name: 'Joana e família', seats: 4, status: 'pending', giftMode: 'items', preview: true }; return; }
    if (!inviteToken) return;
    const res = await fetch(`/api/invite/${encodeURIComponent(inviteToken)}`).catch(() => null);
    if (!res?.ok) return;
    invite = await res.json();
    // The language the couple chose for this guest wins, unless the guest switched it themselves.
    if (pathToken && LANGS.includes(invite.lang) && !params.get('lang') && storage.get(`wedding-lang-override-${pathToken}`, null) == null) lang = invite.lang;
  }

  // The reply, from the section at the end of the page or from the kittens: both always say the same.
  async function sendAnswer(answer, errorEl) {
    const buttons = $$('[data-answer], [data-nudge-answer]');
    buttons.forEach((b) => (b.disabled = true));
    errorEl.textContent = '';
    try {
      if (!invite.preview) {
        const res = await fetch(`/api/invite/${encodeURIComponent(inviteToken)}/rsvp`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ attending: answer }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || t('rsvp.error'));
        invite.status = data.status;
      } else invite.status = answer;
      showRsvp(invite.status);
      nudgeAnswered();
    } catch (err) {
      errorEl.textContent = err instanceof TypeError ? t('rsvp.error') : err.message; // TypeError: no connection
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  }
  $$('[data-answer]').forEach((btn) => btn.addEventListener('click', () => sendAnswer(btn.dataset.answer, $('[data-rsvp-error]'))));
  $$('[data-change-answer]').forEach((b) => b.addEventListener('click', () => showRsvp('pending')));

  /* ---------------- the kittens: keep the reply at hand while the guest looks around ---------------- */
  // They wait in the corner with the envelope and a small question. After a yes they celebrate and he
  // kisses her; after a no they hug for a moment. Then they cuddle, smaller: closed, but one tap away
  // for whoever wants to change the answer. Their question comes back while the mouse is over them.
  // (How they move: gatinhos.js.)
  const nudge = $('[data-nudge]');
  const nudgeCard = $('[data-nudge-card]');
  const nudgeCats = $('[data-nudge-cats]');
  let nudgeAsking = false; // changing an answer already given
  let nudgeTimer = 0;
  const answered = () => invite && invite.status !== 'pending';
  let kittens = null;
  const pose = (name) => {
    if (nudge.dataset.pose === name) return;
    kittens?.go(name === 'home' && nudge.dataset.pose === 'sad' ? 'homeSad' : name);
    nudge.dataset.pose = name;
  };
  function sendHearts() {
    [[-26, 13, 0], [4, 17, 160], [30, 12, 320]].forEach(([x, size, delay]) => {
      const heart = document.createElement('i');
      heart.style.cssText = `--x:${x}px;--s:${size}px;animation-delay:${delay}ms`;
      heart.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 21C5 15.6 2 12.2 2 8.3 2 5.3 4.3 3 7.2 3c1.9 0 3.7 1 4.8 2.7C13.1 4 14.9 3 16.8 3 19.7 3 22 5.3 22 8.3c0 3.9-3 7.3-10 12.7Z"/></svg>';
      heart.addEventListener('animationend', () => heart.remove());
      nudgeCats.append(heart);
    });
  }
  const nudgeOpen = () => nudge.classList.contains('is-open');

  function renderNudge() {
    const done = answered() && !nudgeAsking;
    nudge.classList.toggle('is-yes', invite.status === 'yes');
    $('[data-nudge-title]').textContent = !done ? t(invite.seats === 1 ? 'nudge.one' : 'open.question') : t(invite.status === 'yes' ? 'rsvp.yesTitle' : 'rsvp.noTitle');
    $('[data-nudge-text]').textContent = !done ? (invite.seats === 1 ? t('nudge.oneText') : t('rsvp.reserved', { seats: seatsLabel(invite.seats) }))
      : invite.status === 'yes' ? $('[data-yes-text]').textContent : t('open.doneNoText');
    $('[data-nudge-ask]').hidden = done;
    $('[data-nudge-change]').hidden = !done;
    nudgeCats.setAttribute('aria-label', t(answered() ? 'nudge.see' : 'nudge.open'));
    $('[data-nudge-open]').textContent = t(!answered() ? 'nudge.ask' : invite.status === 'yes' ? 'nudge.done' : 'nudge.rethink');
  }
  function openNudge(open, { focus = true } = {}) {
    clearTimeout(nudgeTimer);
    if (!open) nudgeAsking = false;
    // on the way out the card keeps its words until it has faded
    if (open) renderNudge(); else nudgeTimer = setTimeout(renderNudge, 450);
    nudge.classList.toggle('is-open', open);
    nudgeCats.setAttribute('aria-expanded', String(open));
    if (open) kittens?.perk();
    if (answered() && !nudge.matches('.is-cheering, .is-sad')) pose('home');
    if (focus) (open ? $$('button:not([data-nudge-close])', nudgeCard).find((b) => b.offsetParent) : nudgeCats).focus({ preventScroll: true });
  }
  function nudgeAnswered() {
    const wasOpen = nudgeOpen();
    nudgeAsking = false;
    clearTimeout(nudgeTimer);
    // first the card fades, then the kittens settle down
    const home = () => {
      const focus = nudgeCard.contains(document.activeElement);
      if (wasOpen) openNudge(false, { focus });
      setTimeout(() => { if (nudgeOpen()) return; nudge.classList.remove('is-cheering', 'is-sad'); pose('home'); }, wasOpen && !reduceMotion ? 700 : 0);
    };
    const yes = invite.status === 'yes';
    nudge.classList.toggle('is-cheering', yes);
    nudge.classList.toggle('is-sad', !yes);
    pose(yes ? 'happy' : 'sad');
    renderNudge();
    nudge.classList.add('is-answered');
    if (wasOpen) $('[data-nudge-close]').focus({ preventScroll: true });
    nudgeTimer = setTimeout(home, 5200); // the time their whole reaction takes
  }
  function startNudge() {
    pose(answered() ? 'home' : 'ask');
    kittens = window.Gatinhos.mount($('[data-nudge-stage]'), { mood: nudge.dataset.pose, hearts: sendHearts, still: reduceMotion });
    nudge.classList.toggle('is-answered', answered());
    root.classList.add('has-nudge'); // the music button moves to the other corner
    nudge.hidden = false;
    // They come in with the first move down the page, or by themselves a moment later. On phones they
    // only speak once the page moves: the first screen already has the reply button.
    const comeIn = () => nudge.classList.add('is-in');
    const speak = () => {
      nudge.classList.toggle('is-quiet', innerWidth <= 720 && scrollY < 12);
      if (scrollY >= 12) comeIn();
    };
    speak();
    addEventListener('scroll', speak, { passive: true });
    let awayTimer = 0;
    setTimeout(comeIn, answered() ? 600 : 1200);
    // They step aside where the page itself asks.
    new IntersectionObserver(([e]) => {
      nudge.classList.toggle('is-away', e.isIntersecting);
      clearTimeout(awayTimer);
      awayTimer = setTimeout(() => kittens.sleep(e.isIntersecting), e.isIntersecting ? 900 : 0); // out of sight: nothing moves
      if (e.isIntersecting && nudgeOpen()) openNudge(false, { focus: false });
    }, { rootMargin: '-25% 0px -25% 0px' }).observe($('#rsvp'));
  }
  nudgeCats.addEventListener('click', () => openNudge(!nudgeOpen()));
  $('[data-nudge-open]').addEventListener('click', () => openNudge(true));
  $('[data-nudge-close]').addEventListener('click', () => openNudge(false));
  $('[data-nudge-hush]').addEventListener('click', () => {
    nudge.classList.add('is-hushed', 'is-hushing'); // until the next visit, or the mouse comes back
    nudgeCats.focus({ preventScroll: true });
  });
  nudge.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { nudge.classList.add('is-hover'); kittens?.perk(); } });
  nudge.addEventListener('pointerleave', () => nudge.classList.remove('is-hover', 'is-hushing'));
  $('[data-nudge-change]').addEventListener('click', () => { nudgeAsking = true; clearTimeout(nudgeTimer); nudge.classList.remove('is-cheering', 'is-sad'); pose('ask'); renderNudge(); $('[data-nudge-answer]').focus({ preventScroll: true }); });
  $$('[data-nudge-answer]').forEach((b) => b.addEventListener('click', () => sendAnswer(b.dataset.nudgeAnswer, $('[data-nudge-error]'))));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && nudgeOpen() && !document.querySelector('dialog[open]')) openNudge(false); });

  /* ---------------- language switch (footer) ---------------- */
  $$('[data-langs] [data-lang]').forEach((b) => b.addEventListener('click', () => {
    lang = b.dataset.lang;
    storage.set('wedding-lang', lang);
    if (pathToken) storage.set(`wedding-lang-override-${pathToken}`, lang);
    if (pathLang) history.replaceState(null, '', `/${lang}${location.hash}`); // the address says what is on the page
    applyLanguage();
    loadCatalog().then(() => catalog && renderGifts());
  }));

  /* ---------------- gifts ---------------- */
  let catalog = null;
  let payments = { pix: false, card: false };
  // Prices come in the currency of the language on screen (reais, dollars or pesos), with this
  // family's own prices, if any.
  async function loadCatalog() {
    const asked = lang;
    const q = new URLSearchParams({ lang, ...(giftToken && { invite: giftToken }) });
    const data = await fetch(`/api/gifts?${q}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (data && asked === lang) { catalog = data; payments = data.payments; }
  }
  const grid = $('[data-gift-grid]');

  function giftImage(src, focus) {
    const img = new Image();
    window.Look.frame(img, focus);
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', () => img.remove());
    img.src = src;
    return img;
  }

  function tile({ image, focus, title, price, badge, onClick, idx }) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'tile';
    el.dataset.reveal = '';
    el.style.setProperty('--d', idx % 4);
    el.innerHTML = `
      <span class="tile__photo">${badge ? '<span class="tile__badge"></span>' : ''}</span>
      <span class="tile__strip">
        <span class="tile__title"></span>
        <span class="tile__row"><span class="tile__price"></span><span class="tile__go"><span></span>${icon('arrow')}</span></span>
      </span>`;
    if (image) $('.tile__photo', el).prepend(giftImage(image, focus));
    if (badge) $('.tile__badge', el).textContent = badge;
    $('.tile__title', el).textContent = title;
    $('.tile__price', el).textContent = price;
    $('.tile__go span', el).textContent = t('gifts.give');
    el.addEventListener('click', onClick);
    return el;
  }

  function renderGifts() {
    const simple = invite?.giftMode === 'simple';
    $('[data-gift-simple]').hidden = !simple;
    $$('[data-gift-list]').forEach((el) => { el.hidden = simple; });
    if (!simple) {
      const tiles = catalog.items.map((item, idx) => tile({
        image: item.image, focus: item.focus, title: pick(item.title), price: money(item.price),
        badge: item.tag ? t(`tag.${item.tag}`) : null, onClick: () => openDonate(item), idx,
      }));
      tiles.push(tile({ image: SITE.photos?.mexico || '/img/site/mexico.jpg', focus: SITE.focus?.mexico, title: t('custom.text'), price: t('custom.title'), onClick: () => openDonate(null), idx: tiles.length }));
      grid.replaceChildren(...tiles);
    }
    observeReveals();
  }

  /* ---------------- donate dialog (one step, no cart) ---------------- */
  const dlg = $('[data-donate]');
  const form = $('[data-view="form"]', dlg);
  const pixView = $('[data-view="pix"]', dlg);
  const errorEl = $('[data-donate-error]');
  const amountInput = $('[data-donate-amount]');
  const donate = { item: null, qty: 1, txid: null, sig: null };
  const SUGGESTED = { BRL: [100, 200, 300, 500, 1000], USD: [25, 50, 100, 200, 500], MXN: [300, 500, 1000, 2000, 3000] };

  const abroad = () => Boolean(catalog) && catalog.currency !== 'BRL';
  // What the guest typed, in any of the usual ways: 50, 25,50, 25.50, 1.000 or 1,000.50.
  const typedAmount = () => {
    const [, whole, decimals = ''] = amountInput.value.replace(/[^\d.,]/g, '').match(/^(.*?)(?:[.,](\d{0,2}))?$/);
    return Number(`${whole.replace(/\D/g, '') || 0}.${decimals || 0}`);
  };
  const donateTotal = () => (donate.item ? donate.item.price * donate.qty : typedAmount());
  function refreshTotal() {
    $('[data-donate-qty]').textContent = donate.qty;
    $('[data-donate-total]').textContent = money(donateTotal());
    // Paying a gift in dollars or pesos by Pix: say how much it is in reais before the tap.
    $('[data-pay="pix"] span', form).textContent = t('donate.pix') + (abroad() && donateTotal() ? ` (${brl(Math.round(donateTotal() * catalog.rate * 100) / 100)})` : '');
  }
  function renderAmounts() {
    $('[data-amounts]').replaceChildren(...SUGGESTED[catalog.currency].map((v) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'amount';
      b.textContent = money(v);
      b.dataset.value = v;
      b.addEventListener('click', () => {
        amountInput.value = v;
        $$('.amount', dlg).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        refreshTotal();
      });
      return b;
    }));
  }

  function openDonate(item, coupleGift = false) {
    donate.item = item;
    donate.qty = 1;
    errorEl.textContent = '';
    pixView.hidden = true;
    form.hidden = false;
    const thumb = $('[data-donate-thumb]');
    thumb.innerHTML = item ? '' : icon('gift');
    const img = item?.image || (!item ? SITE.photos?.mexico || '/img/site/mexico.jpg' : null);
    if (img) thumb.append(giftImage(img, item ? item.focus : SITE.focus?.mexico));
    $('[data-donate-title]').textContent = item ? pick(item.title) : coupleGift ? t('donate.couple') : t('donate.custom');
    $('[data-donate-desc]').textContent = item ? pick(item.description) : coupleGift ? t('donate.coupleText') : t('custom.text');
    $('[data-donate-qty-row]').hidden = !item?.repeatable;
    $('[data-donate-amount-row]').hidden = Boolean(item);
    amountInput.value = '';
    amountInput.setAttribute('aria-label', t('donate.other'));
    $('[data-donate-symbol]').textContent = { USD: 'US$', MXN: 'MXN $' }[catalog.currency] || 'R$';
    // Abroad the card is the way to pay, so it comes first.
    const [first, second] = abroad() && payments.card ? ['card', 'pix'] : ['pix', 'card'];
    const pay = (m) => $(`[data-pay="${m}"]`, form);
    pay(first).after(pay(second));
    pay(first).classList.replace('btn--ghost', 'btn--accent');
    pay(second).classList.replace('btn--accent', 'btn--ghost');
    if (!item) renderAmounts();
    $$('[data-pay]', form).forEach((b) => { b.hidden = !payments[b.dataset.pay]; b.disabled = false; });
    $('[data-donate-note]').textContent = payments.pix || payments.card ? '' : t('donate.unavailable');
    refreshTotal();
    dlg.showModal();
    $('.sheet__panel', dlg).scrollTop = 0; // not where the last gift was left
    lockScroll(true);
  }
  function closeDonate() {
    if (!dlg.open) return;
    dlg.classList.add('closing');
    setTimeout(() => { dlg.classList.remove('closing'); dlg.close(); }, reduceMotion ? 0 : 260);
  }
  dlg.addEventListener('close', () => lockScroll(false));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeDonate(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDonate(); });
  $('[data-donate-close]').addEventListener('click', closeDonate);
  $$('[data-qty]', dlg).forEach((b) => b.addEventListener('click', () => {
    donate.qty = Math.min(20, Math.max(1, donate.qty + Number(b.dataset.qty)));
    refreshTotal();
  }));
  amountInput.addEventListener('input', () => {
    $$('.amount', dlg).forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.value) === typedAmount())));
    refreshTotal();
  });
  $('[data-simple-give]').addEventListener('click', () => openDonate(null, true));

  async function post(url, body) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || t('rsvp.error'));
    return data;
  }
  const payload = () => ({
    items: donate.item ? [{ id: donate.item.id, qty: donate.qty }] : [],
    customAmount: donate.item ? undefined : typedAmount(),
    name: form.name.value, message: form.message.value, invite: giftToken || undefined, lang, currency: catalog.currency,
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const method = e.submitter?.dataset.pay || 'pix';
    errorEl.textContent = '';
    if (!donate.item) {
      const v = typedAmount();
      const { max } = catalog.customAmount;
      if (!(v > 0 && v <= max)) { errorEl.textContent = t(v > 0 ? 'donate.amountMax' : 'donate.amountError', { max: money(max) }); amountInput.focus({ preventScroll: true }); errorEl.scrollIntoView({ block: 'nearest' }); return; }
    }
    // Any amount goes by Pix; Stripe refuses card payments under this one.
    if (method === 'card' && donateTotal() < catalog.cardMin) { errorEl.textContent = t(payments.pix ? 'donate.cardMinPix' : 'donate.cardMin', { min: money(catalog.cardMin) }); errorEl.scrollIntoView({ block: 'nearest' }); return; }
    if (!form.name.value.trim()) { form.name.focus(); form.name.reportValidity(); return; }
    try { sessionStorage.setItem('wedding-guest', JSON.stringify({ name: form.name.value, message: form.message.value, code: inviteToken })); } catch { /* ignore */ }
    const btn = e.submitter;
    const label = btn.innerHTML;
    $$('[data-pay]', form).forEach((b) => (b.disabled = true));
    btn.textContent = t('donate.loading');
    try {
      if (method === 'card') {
        const { url } = await post('/api/checkout', payload());
        location.href = url;
        return;
      }
      const pix = await post('/api/pix', payload());
      donate.txid = pix.txid;
      donate.sig = pix.sig; // the server's proof that the reference is its own
      $('[data-pix-total]').textContent = brl(pix.total);
      $('[data-pix-qr]').innerHTML = pix.qrSvg;
      $('[data-pix-payload]').value = pix.payload;
      $('[data-pix-receiver]').textContent = `${pix.receiver} · ${pix.key}`;
      form.hidden = true;
      pixView.hidden = false;
      $('.sheet__panel', dlg).scrollTop = 0;
    } catch (err) {
      errorEl.textContent = err.message;
    } finally {
      btn.innerHTML = label;
      $$('[data-pay]', form).forEach((b) => (b.disabled = false));
    }
  });
  $('[data-pix-back]').addEventListener('click', () => { pixView.hidden = true; form.hidden = false; });
  let copiedTimer;
  $('[data-copy-pix]').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const input = $('[data-pix-payload]');
    try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
    toast(t('pix.copied'));
    btn.textContent = t('pix.copiedShort'); // also right under the finger
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { btn.textContent = t('pix.copy'); }, 3200);
  });
  $('[data-pix-done]').addEventListener('click', async (e) => {
    if (invite?.preview) { closeDonate(); return; } // the couple trying it out: nothing to record
    e.currentTarget.disabled = true;
    // The Pix itself already happened. If the couple's list could not take the note (asked twice, a
    // moment apart), the thank-you page asks the giver to tell them.
    let noted = false;
    for (let tries = 0; tries < 2 && !noted; tries++) {
      if (tries) await new Promise((ok) => { setTimeout(ok, 1500); });
      try {
        const answer = await post('/api/pix/sent', { ...payload(), txid: donate.txid, sig: donate.sig });
        if (answer.recorded === false) break;
        noted = true;
      } catch { /* once more, then go on */ }
    }
    location.href = `/obrigado?metodo=pix&lang=${lang}${noted ? '' : '&aviso=0'}`;
  });

  /* ---------------- boot ---------------- */
  (async () => {
    await loadInvite(); // it also says the guest's language, and so the currency
    // Without an invitation there is nothing to reply to: no mention of it anywhere.
    root.classList.toggle('is-public', !invite);
    if (invite && cfg.cityShort) $('[data-stamp]').textContent = cfg.cityShort.replace(/\s*,\s*/g, ' · ').toUpperCase(); // "TOWN · UF"
    if (invite?.letter) $('[data-section="letter"]').hidden = false; // written for them: always shown
    applyLanguage();
    window.Look.show(giftPage ? [] : $$('.hero__photo .is-on'));
    await loadCatalog();
    if (catalog) renderGifts();
    // The guest's chosen opening lives on their own link; offer it again from the footer.
    if (invite && inviteToken && !invite.preview) {
      const reopen = $('[data-reopen]');
      reopen.href = `/c/${inviteToken}`;
      reopen.hidden = false;
    }
    if (invite) startNudge();
    observeReveals();
    startCountdown();
    startLenis();
    onScroll();
    dispatchEvent(new Event('site-ready')); // the opening waits for it (conceitos/base.js)
  })();
})();
