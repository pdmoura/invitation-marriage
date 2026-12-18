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
  if (fromPath) document.documentElement.classList.add('is-guest'); // no "← Conceitos" for guests

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  // ?slow=4 plays every step four times slower (for reviewing the motion frame by frame).
  const slow = Math.max(1, Number(params.get('slow')) || 1);
  const wait = (ms) => new Promise((r) => setTimeout(r, reduced ? 0 : ms * slow));

  // el.animate() that keeps its end state and resolves when done (instant with reduced motion).
  function anim(el, keyframes, opts = {}) {
    const a = el.animate(keyframes, { fill: 'forwards', ...opts, duration: reduced ? 1 : (opts.duration ?? 600) * slow, delay: (opts.delay ?? 0) * slow });
    return a.finished.then(() => { try { a.commitStyles(); a.cancel(); } catch { /* element left the DOM */ } });
  }

  const tz = 'America/Sao_Paulo';
  const date = new Date(W.date);
  const fmt = (o) => new Intl.DateTimeFormat('pt-BR', { timeZone: tz, ...o }).format(date);
  const weekday = fmt({ weekday: 'long' });
  const dateLong = `${weekday[0].toUpperCase()}${weekday.slice(1)}, ${fmt({ day: 'numeric', month: 'long', year: 'numeric' })}`;
  const deadline = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(W.rsvpDeadline));
  const seatsText = (n) => (n === 1 ? '1 lugar reservado' : `${n} lugares reservados`);

  const DEMO = { name: 'Joana e família', seats: 4, status: 'pending', demo: true };
  let invite = DEMO;

  async function loadInvite() {
    if (!token) return invite;
    try {
      const r = await fetch(`/api/invite/${encodeURIComponent(token)}`);
      if (r.ok) invite = { ...(await r.json()), demo: false };
      // A guest link that doesn't exist (typo, deleted invite) must not show the demo guest.
      else if (fromPath && r.status === 404) location.replace('/?noenvelope');
    } catch { /* offline: keep the demo so the concept still plays */ }
    return invite;
  }

  // Fill every [data-bind] in the page from the wedding config and the invite.
  function bind() {
    const values = {
      first: W.couple.first,
      second: W.couple.second,
      to: invite.name,
      seats: seatsText(invite.seats),
      seatsN: String(invite.seats),
      date: dateLong,
      shortDate: fmt({ day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '.'),
      day: fmt({ day: '2-digit' }),
      month: fmt({ month: 'long' }),
      year: fmt({ year: 'numeric' }),
      weekday,
      ceremonyTime: W.ceremony.time,
      ceremonyPlace: W.ceremony.place,
      ceremonyAddress: W.ceremony.address,
      partyTime: W.party.time,
      partyPlace: W.party.place,
      city: W.cityShort,
      deadline,
    };
    $$('[data-bind]').forEach((el) => { if (values[el.dataset.bind] != null) el.textContent = values[el.dataset.bind]; });
    $$('[data-maps]').forEach((a) => { a.href = W[a.dataset.maps]?.mapsUrl || W.ceremony.mapsUrl; });
    $$('[data-site]').forEach((a) => { a.href = token ? `/c/${token}?noenvelope` : '/?noenvelope'; });
    $$('[data-calendar]').forEach((a) => { a.href = calendarUrl(); });
  }

  function calendarUrl() {
    const start = new Date(W.date);
    const end = new Date(start.getTime() + 8 * 3600e3);
    const z = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
    const q = new URLSearchParams({
      action: 'TEMPLATE',
      text: `Casamento ${W.couple.first} & ${W.couple.second}`,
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
      $('[data-done-title]', done).textContent = answer === 'yes' ? 'Presença confirmada!' : 'Que pena…';
      $('[data-done-text]', done).textContent = answer === 'yes'
        ? `Guardamos ${seatsText(invite.seats).replace(' reservados', '').replace(' reservado', '')} para vocês. Até ${fmt({ day: 'numeric', month: 'long' })}!`
        : 'Obrigado por avisar. Vamos sentir a sua falta.';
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
        toast('Não deu certo agora. Tente de novo em instantes.');
      } finally {
        $$('[data-rsvp]', root).forEach((b) => { b.disabled = false; });
      }
    }));
    $('[data-rsvp-change]', root)?.addEventListener('click', () => { done.hidden = true; ask.hidden = false; });
  }

  /* ---------- Pix sheet ---------- */
  const ICON_PIX = '<svg viewBox="0 0 24 24"><path d="M12 3l9 9-9 9-9-9 9-9Z"/><path d="M8.5 12h7"/></svg>';
  function buildSheet() {
    const el = document.createElement('div');
    el.className = 'sheet';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'pix-title');
    el.innerHTML = `
      <div class="sheet__card paper">
        <button class="sheet__close" type="button" aria-label="Fechar" data-pix-close>×</button>
        <div data-pix-step="choose">
          <h2 id="pix-title">Presentear com Pix</h2>
          <p>Logo depois do casamento a gente se muda para o México, então presente em dinheiro ajuda muito a começar a vida lá. Qualquer valor é bem-vindo, e sem nenhuma obrigação.</p>
          <div class="amounts" role="group" aria-label="Valor">
            ${[100, 200, 300, 500, 800, 1000].map((v) => `<button class="amount" type="button" data-amount="${v}" aria-pressed="false">R$ ${v.toLocaleString('pt-BR')}</button>`).join('')}
          </div>
          <div class="amount-other">
            <label for="pix-other">Outro valor</label>
            <input id="pix-other" inputmode="decimal" placeholder="R$ 0,00" autocomplete="off">
          </div>
          <button class="btn btn--yes" type="button" data-pix-make>${ICON_PIX} Gerar Pix</button>
        </div>
        <div data-pix-step="pay" hidden>
          <h2>Pix de <span data-pix-total></span></h2>
          <p>Abra o app do banco e escaneie, ou copie o código.</p>
          <div class="pix-qr" data-pix-qr></div>
          <div class="pix-code">
            <input readonly data-pix-payload aria-label="Pix copia e cola">
            <button class="btn btn--ghost" type="button" data-pix-copy>Copiar</button>
          </div>
          <p class="pix-key">Chave Pix: <strong data-pix-key></strong></p>
          <div class="stack">
            <button class="btn btn--yes" type="button" data-pix-sent>Já fiz o Pix</button>
            <button class="btn btn--no" type="button" data-pix-back>Mudar o valor</button>
          </div>
        </div>
        <div data-pix-step="thanks" hidden>
          <h2>Obrigado!</h2>
          <p>Assim que o Pix aparecer no banco a gente confere. Muito obrigado pelo carinho.</p>
          <button class="btn btn--yes" type="button" data-pix-close>Fechar</button>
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
        if (!amount) return toast('Escolha um valor.');
        e.currentTarget.disabled = true;
        try {
          const r = await fetch('/api/pix', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ customAmount: amount }) });
          const data = await r.json();
          if (!r.ok) throw new Error(data.error);
          txid = data.txid;
          $('[data-pix-total]', s).textContent = data.total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
          $('[data-pix-qr]', s).innerHTML = data.qrSvg;
          $('[data-pix-payload]', s).value = data.payload;
          $('[data-pix-key]', s).textContent = data.key;
          step('pay');
        } catch (err) {
          toast(err.message || 'Pix indisponível agora.');
        } finally {
          e.currentTarget.disabled = false;
        }
      });
      $('[data-pix-copy]', s).addEventListener('click', async () => {
        const input = $('[data-pix-payload]', s);
        try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
        toast('Código Pix copiado');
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
    $$('[data-pix-open]').forEach((b) => b.addEventListener('click', open));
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
    setupRsvp(document);
    setupPix();
    setupReplay();
    return invite;
  }

  window.Convite = { ready, anim, wait, reduced, $, $$, toast, get invite() { return invite; } };
})();
