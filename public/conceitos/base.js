// Shared behaviour for the opening concepts: who the invite is for, the one-tap reply,
// the Pix sheet and a few animation helpers. Each concept page only choreographs its reveal.
(() => {
  const W = window.WEDDING;
  const params = new URLSearchParams(location.search);
  // On a real guest link (/c/<token>) the server serves this page as the chosen opening;
  // in the gallery the token comes as ?c=<token>.
  const fromPath = location.pathname.match(/^\/c\/([^/?#]+)/);
  const token = fromPath ? decodeURIComponent(fromPath[1]) : params.get('c') || '';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (window.self !== window.top) document.documentElement.classList.add('in-frame');
  if (fromPath || params.has('embed')) document.documentElement.classList.add('is-guest'); // no "← Conceitos" for guests or in the admin preview

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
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
  const deadline = () => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(W.rsvpDeadline));
  const seatsText = (n) => (n === 1 ? t('open.seats1') : t('open.seatsN', { n }));
  const seatsShort = (n) => `${n} ${t(n === 1 ? 'seat' : 'seats')}`;

  // The couple's colours. In the admin's preview they change while the couple is choosing.
  const paint = (colors) => window.OpeningColors?.apply(document.body.dataset.opening, colors);
  paint(SITE.colors);
  if (params.has('embed')) {
    addEventListener('message', (e) => { if (e.origin === location.origin && e.data?.colors) { SITE.colors = e.data.colors; paint(e.data.colors); } });
    if (window.self !== window.top) window.parent.postMessage('opening-ready', location.origin);
  }

  const DEMO = { name: 'Joana e família', seats: 4, status: 'pending', demo: true };
  let invite = DEMO;

  async function loadInvite() {
    if (!token) return invite;
    try {
      const r = await fetch(`/api/invite/${encodeURIComponent(token)}`);
      if (r.ok) invite = { ...(await r.json()), demo: false };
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
    $$('[data-i18n]').forEach((el) => { el.innerText = t(el.dataset.i18n); });
    $$('[data-i18n-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nLabel)); });
    $$('[data-deadline]').forEach((el) => { el.textContent = t('open.deadline', { deadline: deadline() }); });
    for (const [slot, src] of Object.entries(SITE.photos || {})) {
      $$(`img[data-photo="${slot}"]`).forEach((img) => { img.src = src; });
      $$(`[data-photo-bg="${slot}"]`).forEach((el) => { el.style.backgroundImage = `url("${src}")`; });
    }
    // No time for the party: it follows the ceremony. Same venue: say so instead of repeating it.
    const samePlace = W.party.place === W.ceremony.place && W.party.address === W.ceremony.address;
    const values = {
      first: W.couple.first,
      second: W.couple.second,
      to: invite.name,
      seats: seatsText(invite.seats),
      seatsN: String(invite.seats),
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
      deadline: deadline(),
    };
    $$('[data-bind]').forEach((el) => { if (values[el.dataset.bind] != null) el.textContent = values[el.dataset.bind]; });
    $$('[data-maps]').forEach((a) => { a.href = W[a.dataset.maps]?.mapsUrl || W.ceremony.mapsUrl; });
    $$('[data-maps="party"]').forEach((a) => { a.hidden = samePlace; });
    $$('[data-party-at]').forEach((el) => { el.style.display = W.party.time ? 'inline' : 'none'; });
    $$('[data-party-after]').forEach((el) => { el.style.display = W.party.time ? 'none' : ''; });
    if (!W.party.time) $$('[data-i18n="open.receptionAt"]').forEach((el) => { el.textContent = t('open.reception'); });
    $$('[data-site]').forEach((a) => { a.href = token ? `/c/${token}?noenvelope` : '/'; });
    $$('[data-calendar]').forEach((a) => { a.href = calendarUrl(); });
  }

  function calendarUrl() {
    const start = new Date(W.date);
    const end = new Date(start.getTime() + 8 * 3600e3);
    const z = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
    const q = new URLSearchParams({
      action: 'TEMPLATE',
      text: t('calendar.title', { couple: `${W.couple.first} & ${W.couple.second}` }),
      dates: `${z(start)}/${z(end)}`,
      location: `${W.ceremony.place}, ${W.ceremony.address}`,
    });
    return `https://calendar.google.com/calendar/render?${q}`;
  }

  /* ---------- one-tap reply ---------- */
  function setupRsvp(root) {
    const ask = $('[data-rsvp-ask]', root);
    const done = $('[data-rsvp-done]', root);
    const show = (answer) => {
      ask.hidden = true;
      done.hidden = false;
      $('[data-done-title]', done).textContent = t(answer === 'yes' ? 'open.doneYes' : 'open.doneNo');
      $('[data-done-text]', done).textContent = answer === 'yes'
        ? t('open.doneYesText', { seats: seatsShort(invite.seats), day: fmt({ day: 'numeric', month: 'long' }) })
        : t('open.doneNoText');
      if (!reduced) done.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'ease-out' });
    };
    if (invite.status === 'yes' || invite.status === 'no') show(invite.status);

    $$('[data-rsvp]', root).forEach((btn) => btn.addEventListener('click', async () => {
      const answer = btn.dataset.rsvp;
      $$('[data-rsvp]', root).forEach((b) => { b.disabled = true; });
      try {
        if (!invite.demo) {
          const r = await fetch(`/api/invite/${encodeURIComponent(token)}/rsvp`, {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ attending: answer }),
          });
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Erro');
        }
        invite.status = answer;
        navigator.vibrate?.(answer === 'yes' ? [12, 40, 12] : 10);
        show(answer);
      } catch (err) {
        toast(t('rsvp.error'));
      } finally {
        $$('[data-rsvp]', root).forEach((b) => { b.disabled = false; });
      }
    }));
    $('[data-rsvp-change]', root)?.addEventListener('click', () => { done.hidden = true; ask.hidden = false; });
  }

  /* ---------- Pix sheet ---------- */
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ICON_PIX = '<svg viewBox="0 0 24 24"><path d="M12 3l9 9-9 9-9-9 9-9Z"/><path d="M8.5 12h7"/></svg>';
  function buildSheet() {
    const el = document.createElement('div');
    el.className = 'sheet';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'pix-title');
    el.innerHTML = `
      <div class="sheet__card paper">
        <button class="sheet__close" type="button" aria-label="${t('open.close')}" data-pix-close>×</button>
        <div data-pix-step="choose">
          <h2 id="pix-title">${esc(t('open.pix'))}</h2>
          <p>${esc(t('open.pixText'))}</p>
          <div class="amounts" role="group" aria-label="${esc(t('donate.amount'))}">
            ${[100, 200, 300, 500, 800, 1000].map((v) => `<button class="amount" type="button" data-amount="${v}" aria-pressed="false">R$ ${v.toLocaleString('pt-BR')}</button>`).join('')}
          </div>
          <div class="amount-other">
            <label for="pix-other">${esc(t('donate.other'))}</label>
            <input id="pix-other" inputmode="decimal" placeholder="R$ 0,00" autocomplete="off">
          </div>
          <button class="btn btn--yes" type="button" data-pix-make>${ICON_PIX} ${esc(t('open.pixMake'))}</button>
        </div>
        <div data-pix-step="pay" hidden>
          <h2 data-pix-total></h2>
          <p>${esc(t('pix.hint'))}</p>
          <div class="pix-qr" data-pix-qr></div>
          <div class="pix-code">
            <input readonly data-pix-payload aria-label="Pix copia e cola">
            <button class="btn btn--ghost" type="button" data-pix-copy>${esc(t('pix.copy'))}</button>
          </div>
          <p class="pix-key">${esc(t('open.pixKey'))} <strong data-pix-key></strong></p>
          <div class="stack">
            <button class="btn btn--yes" type="button" data-pix-sent>${esc(t('pix.done'))}</button>
            <button class="btn btn--no" type="button" data-pix-back>${esc(t('pix.back'))}</button>
          </div>
        </div>
        <div data-pix-step="thanks" hidden>
          <h2>${esc(t('thanks.title'))}</h2>
          <p>${esc(t('thanks.pixText'))}</p>
          <button class="btn btn--yes" type="button" data-pix-close>${esc(t('open.close'))}</button>
        </div>
      </div>`;
    document.body.append(el);
    return el;
  }

  function setupPix() {
    let sheet = null;
    let amount = null;
    let txid = null;
    const step = (name) => $$('[data-pix-step]', sheet).forEach((s) => { s.hidden = s.dataset.pixStep !== name; });
    const close = () => sheet.classList.remove('is-on');
    const open = () => {
      sheet ||= init();
      step('choose');
      sheet.classList.add('is-on');
    };
    function init() {
      const s = buildSheet();
      s.addEventListener('click', (e) => { if (e.target === s || e.target.closest('[data-pix-close]')) close(); });
      addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
      const other = $('#pix-other', s);
      $$('[data-amount]', s).forEach((b) => b.addEventListener('click', () => {
        $$('[data-amount]', s).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        amount = Number(b.dataset.amount);
        other.value = '';
      }));
      other.addEventListener('input', () => {
        $$('[data-amount]', s).forEach((x) => x.setAttribute('aria-pressed', 'false'));
        amount = Number(other.value.replace(/[^\d,.]/g, '').replace(/\./g, '').replace(',', '.')) || null;
      });
      $('[data-pix-make]', s).addEventListener('click', async (e) => {
        if (!amount) return toast(t('open.pickAmount'));
        const btn = e.currentTarget; // currentTarget is gone after the first await
        btn.disabled = true;
        try {
          const r = await fetch('/api/pix', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ customAmount: amount }) });
          const data = await r.json();
          if (!r.ok) throw new Error(data.error);
          txid = data.txid;
          $('[data-pix-total]', s).textContent = t('open.pixOf', { total: data.total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) });
          $('[data-pix-qr]', s).innerHTML = data.qrSvg;
          $('[data-pix-payload]', s).value = data.payload;
          $('[data-pix-key]', s).textContent = data.key;
          step('pay');
        } catch (err) {
          toast(err.message || t('donate.unavailable'));
        } finally {
          btn.disabled = false;
        }
      });
      $('[data-pix-copy]', s).addEventListener('click', async () => {
        const input = $('[data-pix-payload]', s);
        try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
        toast(t('pix.copied'));
      });
      $('[data-pix-back]', s).addEventListener('click', () => step('choose'));
      $('[data-pix-sent]', s).addEventListener('click', async () => {
        try {
          await fetch('/api/pix/sent', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ customAmount: amount, txid, invite: invite.demo ? undefined : token }),
          });
        } catch { /* the transfer itself already happened */ }
        step('thanks');
      });
      return s;
    }
    // The quick Pix is in reais: an invite in dollars goes to its gifts, priced in dollars, on the site.
    const go = invite.currency === 'USD' ? () => { location.href = `/c/${token}?noenvelope#presentes`; } : open;
    $$('[data-pix-open]').forEach((b) => b.addEventListener('click', go));
  }

  let toastEl;
  function toast(text) {
    toastEl ||= Object.assign(document.createElement('div'), { className: 'toast', role: 'status' });
    document.body.append(toastEl);
    toastEl.textContent = text;
    toastEl.classList.add('is-on');
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => toastEl.classList.remove('is-on'), 2600);
  }

  // Replay from the gallery or the "rever" link.
  function setupReplay() {
    $$('[data-replay]').forEach((b) => b.addEventListener('click', () => location.reload()));
    addEventListener('message', (e) => { if (e.data === 'replay') location.reload(); });
  }

  async function ready() {
    await Promise.all([loadInvite(), document.fonts?.ready]);
    bind();
    paint(SITE.colors); // pieces a page adds by script (the seal)
    setupRsvp(document);
    setupPix();
    setupReplay();
    return invite;
  }

  window.Convite = { ready, play, anim, wait, reduced, $, $$, toast, t, get invite() { return invite; } };
})();
