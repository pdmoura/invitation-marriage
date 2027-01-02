(() => {
  const cfg = window.WEDDING;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const brl = (cents) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
  // What guests abroad see and pay: dollars in English, Mexican pesos in Spanish.
  const MONEY = {
    BRL: { sign: 'R$', name: 'reais', price: (item) => item.price },
    USD: { sign: 'US$', name: 'dólares', tag: 'Em dólar', price: (item) => item.price_usd },
    MXN: { sign: 'MXN $', name: 'pesos mexicanos', tag: 'Em peso mexicano', price: (item) => item.price_mxn },
  };
  const LANG_MONEY = { pt: 'BRL', en: 'USD', es: 'MXN' };
  const inMoney = (cents, currency) => (currency === 'BRL' ? brl(cents)
    : `${MONEY[currency].sign}\u00a0${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(cents / 100)}`);
  const people = (n) => `${n} ${Number(n) === 1 ? 'pessoa' : 'pessoas'}`;
  const plural = (n, one, many) => `${n} ${Number(n) === 1 ? one : many}`;
  const phoneFmt = (digits) => {
    if (!digits) return '';
    const m = String(digits).match(/^55(\d{2})(\d{4,5})(\d{4})$/);
    return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${digits}`;
  };
  const sum = (list, pick) => list.reduce((n, x) => n + Number(pick(x) || 0), 0);

  // Small DOM builder: h('li', { className: 'x' }, 'text', childNode)
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k.includes('-')) { if (v !== null && v !== undefined) el.setAttribute(k, v); }
      else if (v !== undefined && v !== null && v !== false) el[k] = v;
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
    return el;
  }
  const NS = 'http://www.w3.org/2000/svg';
  function icon(name, cls = '') {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', `i ${name === 'whatsapp' || name === 'pix' ? 'i--brand' : ''} ${cls}`.replace(/\s+/g, ' ').trim());
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(NS, 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
  }
  // Staggered entrance, only when a list first shows (never while typing in the search).
  function animateList(el) {
    if (!el || reduced) return;
    [...el.children].forEach((c, i) => c.style.setProperty('--i', i));
    el.classList.remove('is-animating');
    void el.offsetWidth;
    el.classList.add('is-animating');
    clearTimeout(el._anim);
    el._anim = setTimeout(() => el.classList.remove('is-animating'), 800);
  }

  // A popover, so it also shows above an open sheet. `action` = { label, run } for "Desfazer".
  let toastTimer;
  function toast(text, action) {
    const el = $('[data-toast]');
    const btn = $('[data-toast-action]');
    $('[data-toast-text]').textContent = text;
    btn.hidden = !action;
    if (action) { btn.textContent = action.label; btn.onclick = () => { el.hidePopover(); action.run(); }; }
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { if (el.matches(':popover-open')) el.hidePopover(); }, action ? 6000 : 3200);
  }

  async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch(path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
      });
    } catch { throw new Error('Sem conexão. Confira a internet e tente de novo.'); }
    if (res.status === 401 && path !== '/api/admin/login') { show('login'); throw new Error('Entre de novo com a senha.'); }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Algo deu errado. Tente de novo.');
    return data;
  }

  const couple = `${cfg.couple.first} & ${cfg.couple.second}`;
  $$('[data-couple]').forEach((el) => (el.textContent = couple));
  const weddingDay = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' }).format(new Date(cfg.date));
  const calendarDay = (d) => Date.parse(new Date(d).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }));
  const days = (calendarDay(cfg.date) - calendarDay(Date.now())) / 864e5;
  $('[data-hero-date]').textContent = [weddingDay, cfg.cityShort].filter(Boolean).join(' · ');
  $('[data-hero-title]').textContent = days > 1 ? `Faltam ${days} dias` : days === 1 ? 'É amanhã!' : days === 0 ? 'É hoje!' : couple;
  $('[data-days]').textContent = days > 1 ? `Faltam ${days} dias` : weddingDay;

  // The open site's address in each language, to send to people who weren't invited.
  const openLink = (lang) => `${location.origin}/${lang}`;
  $$('[data-open-link]').forEach((el) => { el.value = openLink(el.dataset.openLink).replace(/^https?:\/\//, ''); el.addEventListener('focus', () => el.select()); });
  $$('[data-open-copy]').forEach((b) => b.addEventListener('click', () => copy(openLink(b.dataset.openCopy), 'Link geral copiado')));

  function show(view) {
    if (view === 'login') { $$('dialog[open]').forEach((d) => d.close()); if ($('[data-toast]').matches(':popover-open')) $('[data-toast]').hidePopover(); }
    $$('[data-view]').forEach((el) => (el.hidden = el.dataset.view !== view));
  }

  // Count a number up from its last value.
  function countTo(el, value, format = String) {
    const from = Number(el.dataset.v || 0);
    el.dataset.v = value;
    if (reduced || from === value) { el.textContent = format(value); return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 600));
      el.textContent = format(Math.round(from + (value - from) * (1 - Math.pow(1 - k, 3))));
      if (k < 1 && Number(el.dataset.v) === value) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ---------------- sheets: open, close with a guard for unsaved edits, confirm ---------------- */
  const snapshot = (dialog) => JSON.stringify([...new FormData($('form', dialog))].filter(([, v]) => typeof v === 'string'));
  function openSheet(dialog, focusEl) {
    dialog.showModal();
    const body = $('.sheet__body', dialog);
    if (body) body.scrollTop = 0;
    dialog._touched = false;
    dialog._snap = snapshot(dialog);
    if (focusEl && matchMedia('(hover: hover)').matches) focusEl.focus();
  }
  async function closeSheet(dialog) {
    const dirty = dialog._touched || (dialog._snap !== undefined && dialog._snap !== snapshot(dialog));
    if (dirty && !(await ask({ title: 'Descartar o que você mudou?', text: 'As alterações desta tela ainda não foram salvas.', yes: 'Descartar', no: 'Continuar editando' }))) return;
    dialog.close();
  }
  function ask({ title, text = '', yes = 'Confirmar', no = 'Cancelar', danger = false }) {
    const d = $('[data-ask]');
    $('[data-ask-title]').textContent = title;
    $('[data-ask-text]').textContent = text;
    $('[data-ask-no]').textContent = no;
    const btn = $('[data-ask-yes]');
    btn.textContent = yes;
    btn.className = `btn ${danger ? 'btn--solid-danger' : 'btn--primary'}`;
    d.returnValue = '';
    d.showModal();
    return new Promise((resolve) => d.addEventListener('close', () => resolve(d.returnValue === 'yes'), { once: true }));
  }
  $$('dialog.sheet:not([data-ask])').forEach((d) => {
    // Only a press that starts on the backdrop closes it (not a text selection that ends outside).
    let pressed = false;
    d.addEventListener('pointerdown', (e) => { pressed = e.target === d; });
    d.addEventListener('click', (e) => { if (e.target === d && pressed) closeSheet(d); });
    d.addEventListener('cancel', (e) => { if (e.target === d) { e.preventDefault(); closeSheet(d); } });
    $$('[data-close]', d).forEach((b) => b.addEventListener('click', () => closeSheet(d)));
  });
  $$('.stepper').forEach((s) => $$('[data-step]', s).forEach((b) => b.addEventListener('click', () => {
    const input = $('input', s);
    input.value = Math.min(Number(input.max), Math.max(Number(input.min), (Number(input.value) || 0) + Number(b.dataset.step)));
  })));
  // Runs a save with its button locked, so a double tap never saves twice.
  async function busy(btn, run) {
    if (btn?.disabled) return;
    if (btn) btn.disabled = true;
    try { await run(); } finally { if (btn) btn.disabled = false; }
  }

  /* ---------------- login ---------------- */
  $('[data-login-form]').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const err = $('[data-login-error]');
    err.textContent = '';
    busy(e.submitter, async () => {
      try {
        await api('/api/admin/login', { method: 'POST', body: { password: form.password.value } });
        if (window.SITE?.guest === false) { location.reload(); return; } // the wedding's details only come after the password
        form.reset();
        await boot();
      } catch (error) { err.textContent = error.message; form.password.select(); }
    });
  });
  $('[data-show-password]').addEventListener('click', (e) => {
    const input = $('[data-login-form]').password;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    e.currentTarget.setAttribute('aria-pressed', String(!showing));
    e.currentTarget.setAttribute('aria-label', showing ? 'Mostrar a senha' : 'Esconder a senha');
    e.currentTarget.replaceChildren(icon(showing ? 'eye' : 'eye-off'));
  });
  $$('[data-logout]').forEach((b) => b.addEventListener('click', async () => {
    await api('/api/admin/logout', { method: 'POST' }).catch(() => {});
    show('login');
  }));

  /* ---------------- sections live in the URL (#convidados, #site/fotos): back, reload and links work ---------------- */
  const TABS = { inicio: 'board', convidados: 'invites', lista: 'catalog', recebidos: 'gifts', site: 'site', seguranca: 'security' };
  const TITLE = { board: 'Início', invites: 'Convidados', catalog: 'Lista de presentes', gifts: 'Recebidos', site: 'Site e convite', security: 'Segurança' };
  const SITE_TABS = { textos: 'texts', fotos: 'photos', ordem: 'order', musica: 'music', data: 'info', aparencia: 'look', abertura: 'opening', previa: 'share' };
  const ENTER = { board: ['[data-todo]', '[data-board]', '[data-feed]', '.stats'], invites: ['[data-invite-rows]'], catalog: ['[data-catalog]'], gifts: ['[data-gift-rows]'], site: [], security: [] };
  let currentTab = null;
  function route() {
    const [first, second] = decodeURIComponent(location.hash.slice(1)).split('/');
    const key = TABS[first] || 'board';
    if (key !== currentTab) {
      currentTab = key;
      $$('[data-tab]').forEach((t) => { if (t.dataset.tab === key) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
      $$('[data-panel]').forEach((p) => {
        p.hidden = p.dataset.panel !== key;
        p.classList.toggle('is-entering', !p.hidden && !reduced);
      });
      document.title = `${TITLE[key]} · ${couple}`;
      window.scrollTo(0, 0);
      ENTER[key].forEach((sel) => animateList($(sel)));
      if (key !== 'invites' && selecting) setSelecting(false);
    }
    if (key === 'site') openSiteTab(SITE_TABS[second] || 'texts');
    if (key === 'security') loadSecurity();
    checkDirty();
  }
  addEventListener('hashchange', route);
  $('[data-skip]').addEventListener('click', (e) => { e.preventDefault(); $('#conteudo').focus(); });
  $$('[data-go]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.goFilter) setFilter(b.dataset.goFilter);
    location.hash = Object.keys(TABS).find((k) => TABS[k] === b.dataset.go);
  }));

  /* ---------------- security: the panel's password and the browsers that are signed in ---------------- */
  const passwordForm = $('[data-password-form]');
  const passwordError = $('[data-password-error]');
  const STRENGTH_TIP = $('[data-strength-text]').textContent;
  let minPassword = 10;
  function showSecurity(state) {
    minPassword = state.minLength;
    passwordForm.next.minLength = minPassword;
    $('[data-session-days]').textContent = state.sessionDays;
    const when = state.changedAt && new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(state.changedAt));
    $('[data-password-state]').textContent = state.ownPassword
      ? `Vocês trocaram a senha${when ? ` em ${when}` : ''}. A mesma senha abre o painel para vocês dois.`
      : 'O painel ainda usa a primeira senha, a que foi definida no servidor. Troquem por uma só de vocês.';
  }
  async function loadSecurity() {
    try { showSecurity(await api('/api/admin/security')); } catch (err) { toast(err.message); }
  }
  // How hard a password is to guess, roughly: its length and how varied it is. 0 = too short to save.
  function strengthOf(value) {
    const size = [...value].length;
    if (size < minPassword) return 0;
    const kinds = [/[a-zà-ÿ]/, /[A-ZÀ-Ý]/, /\d/, /[^\p{L}\d]/u].filter((re) => re.test(value)).length;
    if (new Set(value.toLowerCase()).size < 6 || /^\d+$/.test(value)) return 1;
    if (size >= 16 || (size >= 12 && kinds >= 3)) return 3;
    return size >= 12 || kinds >= 3 ? 2 : 1;
  }
  passwordForm.next.addEventListener('input', () => {
    const { value } = passwordForm.next;
    const level = strengthOf(value);
    $('[data-strength]').dataset.strength = value ? Math.max(level, 1) : 0;
    $('[data-strength-text]').textContent = !value ? STRENGTH_TIP
      : level === 0 ? `Faltam ${minPassword - [...value].length} caracteres para o mínimo de ${minPassword}.`
        : ['', 'Fraca: deixem mais comprida, ou misturem palavras, números e símbolos.', 'Boa. Com mais uma palavra fica forte.', 'Forte.'][level];
  });
  const peek = (btn, show) => {
    $('input', btn.parentElement).type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? 'Esconder a senha' : 'Mostrar a senha');
    btn.replaceChildren(icon(show ? 'eye-off' : 'eye'));
  };
  $$('[data-peek]', passwordForm).forEach((btn) => btn.addEventListener('click', () => peek(btn, btn.getAttribute('aria-pressed') !== 'true')));
  passwordForm.addEventListener('submit', (e) => {
    e.preventDefault();
    passwordError.textContent = '';
    const { current, next, again } = passwordForm;
    if (next.value !== again.value) { passwordError.textContent = 'As duas senhas novas não são iguais.'; again.focus(); return; }
    busy(e.submitter, async () => {
      try {
        showSecurity(await api('/api/admin/password', { method: 'POST', body: { current: current.value, next: next.value } }));
        passwordForm.reset();
        $$('[data-peek]', passwordForm).forEach((btn) => peek(btn, false));
        next.dispatchEvent(new Event('input'));
        toast('Senha trocada. Os outros aparelhos foram desconectados.');
      } catch (error) { passwordError.textContent = error.message; }
    });
  });
  $('[data-sessions-end]').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const sure = await ask({ title: 'Sair de todos os outros aparelhos?', text: 'Quem estiver com o painel aberto em outro celular ou computador vai precisar digitar a senha de novo. Este aparelho continua dentro.', yes: 'Sair dos outros' });
    if (!sure) return;
    busy(btn, async () => {
      try {
        await api('/api/admin/sessions/end', { method: 'POST' });
        toast('Pronto. Só este aparelho continua conectado.');
      } catch (error) { toast(error.message); }
    });
  });

  /* ---------------- numbers ---------------- */
  let money = null;
  // Segmented bar: parts sized by value.
  function split(attr, values) {
    for (const [key, v] of Object.entries(values)) {
      const el = $(`[data-${attr}="${key}"]`);
      el.style.flexGrow = v;
      el.classList.toggle('is-on', v > 0);
      el.hidden = !v;
    }
  }
  const meter = (key, k) => { $(`[data-meter="${key}"]`).style.transform = `translateX(${-100 + Math.min(1, k || 0) * 100}%)`; };
  async function loadSummary() {
    const { invites: i, money: m } = await api('/api/admin/summary');
    money = m;
    const set = (key, value) => $$(`[data-s="${key}"]`).forEach((el) => (el.textContent = value));
    const count = (key, value, f) => countTo($(`[data-s="${key}"]`), value, f);
    count('confirmedPeople', i.confirmedPeople);
    count('pendingSeats', i.pendingSeats);
    count('opened', i.opened);
    count('received', m.receivedCents, brl);
    set('seats', people(i.seats));
    set('total', i.total);
    set('pendingText', i.pendingInvites ? `em ${plural(i.pendingInvites, 'convite', 'convites')}` : 'Todos responderam');
    set('giftsText', m.giftsCount ? plural(m.giftsCount, 'presente', 'presentes') : 'Nenhum presente ainda');
    meter('yes', i.confirmedPeople / i.seats);
    meter('opened', i.opened / i.total);
    split('split-part', { yes: i.confirmedPeople, pending: i.pendingSeats, no: i.declinedSeats });
    $('[data-split]').setAttribute('aria-label', `${i.confirmedPeople} pessoas vão, ${i.pendingSeats} ainda não responderam, ${i.declinedSeats} não vão`);
    set('received2', brl(m.receivedCents));
    set('card', brl(m.cardCents)); set('pix', brl(m.pixCents)); set('manual', brl(m.manualCents));
    split('money-part', { card: m.cardCents, pix: m.pixCents, manual: m.manualCents });
    set('pendingPix', brl(m.pendingPixCents));
    set('pendingPixText', m.pendingPixCount ? `${plural(m.pendingPixCount, 'aviso', 'avisos')}. Confira no app do banco e confirme abaixo.` : 'Nenhum aviso esperando.');
    $('[data-pending-card]').classList.toggle('is-on', m.pendingPixCount > 0);
    $('[data-count="gifts"]').textContent = m.pendingPixCount || '';
  }

  /* ---------------- guests ---------------- */
  let invites = [];
  let gifts = [];
  let filter = 'all';
  let search = '';
  let sort = 'recent';
  let group = 'all';
  let selecting = false;
  const selected = new Set(); // invite ids ticked to be merged
  const joinNames = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} e ${list[list.length - 1]}` : list[0] || '');
  const initials = (name) => {
    const words = String(name).replace(/^(fam[ií]lia|tio|tia|vó|vô|vo|dona|seu)\s+/i, '').split(/\s+|&/).filter((w) => w && !/^(e|y|and|de|da|do|dos|das)$/i.test(w));
    return ((words[0]?.[0] || '') + (words[1]?.[0] || '')).toUpperCase() || '·';
  };
  const tone = (s) => [...String(s)].reduce((n, c) => n + c.charCodeAt(0), 0) % 5;

  // WhatsApp message in the invite's language.
  const LANG_INFO = { pt: { name: 'Português', locale: 'pt-BR' }, en: { name: 'English', locale: 'en-US' }, es: { name: 'Español', locale: 'es-ES' } };
  function inviteMessage(inv) {
    const lang = LANG_INFO[inv.lang] ? inv.lang : 'pt';
    const date = new Intl.DateTimeFormat(LANG_INFO[lang].locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' }).format(new Date(cfg.date));
    const n = inv.seats;
    const msg = {
      pt: [`Olá, ${inv.name}! 💍`, `${couple} vão se casar no dia ${date}, em ${cfg.cityShort}.`, `Reservamos lugar para ${n} ${n === 1 ? 'pessoa' : 'pessoas'}. Abra o seu convite e confirme em um toque:`],
      en: [`Hi ${inv.name}! 💍`, `${couple} are getting married on ${date}, in ${cfg.cityShort}, Brazil.`, `We have saved ${n} ${n === 1 ? 'seat' : 'seats'} for you. Open your invitation and RSVP in one tap:`],
      es: [`¡Hola, ${inv.name}! 💍`, `${couple} se casan el ${date}, en ${cfg.cityShort}, Brasil.`, `Reservamos ${n} ${n === 1 ? 'lugar' : 'lugares'} para ustedes. Abre tu invitación y confirma con un toque:`],
    }[lang];
    return [...msg, inv.link].join('\n');
  }
  // Gentle nudge for people who haven't answered yet, in their language.
  function reminderMessage(inv) {
    const lang = LANG_INFO[inv.lang] ? inv.lang : 'pt';
    const deadline = new Intl.DateTimeFormat(LANG_INFO[lang].locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(cfg.rsvpDeadline));
    const msg = {
      pt: [`Oi, ${inv.name}! 😊`, `Passando para lembrar de confirmar presença no casamento de ${couple} até ${deadline}. É um toque só:`],
      en: [`Hi ${inv.name}! 😊`, `Just a reminder to RSVP for ${couple}'s wedding by ${deadline}. It takes one tap:`],
      es: [`¡Hola, ${inv.name}! 😊`, `Te recordamos confirmar tu asistencia a la boda de ${couple} antes del ${deadline}. Es un solo toque:`],
    }[lang];
    return [...msg, inv.link].join('\n');
  }
  const waLink = (inv, text) => `https://wa.me/${inv.phone || ''}?text=${encodeURIComponent(text)}`;

  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg); } catch { prompt('Copie:', text); }
  }
  const needsNudge = (inv) => inv.status === 'pending' && inv.opened_at;

  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); } catch {
      // http or an old browser: copy through a temporary field
      const area = h('textarea', { value: text, style: 'position:fixed;opacity:0' });
      ($('dialog[open]') || document.body).append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    toast(msg);
  }

  const ago = (iso) => {
    if (!iso) return '';
    const day = (d) => new Date(d).toLocaleDateString('en-CA');
    const d = Math.round((new Date(day(Date.now())) - new Date(day(iso))) / 864e5);
    return d <= 0 ? 'hoje' : d === 1 ? 'ontem' : `há ${d} dias`;
  };
  const activity = (inv) => (inv.status !== 'pending' && inv.responded_at ? `Respondeu ${ago(inv.responded_at)}` : inv.opened_at ? `Abriu ${ago(inv.opened_at)}` : 'Ainda não abriu');
  const LANG_NAME = { pt: 'Português', en: 'Inglês', es: 'Espanhol' };

  function statusPill(inv) {
    if (inv.status === 'yes') return h('span', { className: 'pill pill--yes' }, icon('check'), 'Vai');
    if (inv.status === 'no') return h('span', { className: 'pill pill--no' }, icon('x'), 'Não vai');
    return h('span', { className: 'pill pill--pending' }, icon('clock'), 'Aguardando');
  }
  const avatar = (name) => h('span', { className: 'avatar', dataset: { tone: tone(name) }, 'aria-hidden': 'true' }, h('span', { textContent: initials(name) }), icon('check'));

  const FILTERS = {
    all: () => true,
    yes: (i) => i.status === 'yes',
    pending: (i) => i.status === 'pending',
    no: (i) => i.status === 'no',
    unopened: (i) => !i.opened_at,
  };
  const SORTS = {
    recent: () => 0, // the server already sends the newest first
    name: (a, b) => a.name.localeCompare(b.name, 'pt'),
    answer: (a, b) => String(b.responded_at || '').localeCompare(String(a.responded_at || '')),
    seats: (a, b) => b.seats - a.seats,
  };
  const GROUPS = { all: () => true, family: (i) => i.seats > 1, single: (i) => i.seats === 1 };
  const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  function toggleSelect(inv) {
    if (selected.has(inv.id)) selected.delete(inv.id); else selected.add(inv.id);
    renderInvites();
    $(`[data-invite-rows] [data-id="${inv.id}"] .inv__who`)?.focus({ preventScroll: true });
  }

  function renderInvites() {
    const q = plain(search);
    const digits = search.replace(/\D/g, '');
    const rows = invites
      .filter((inv) => FILTERS[filter](inv) && GROUPS[group](inv) && (!q || [inv.name, inv.notes, inv.guest_names].some((v) => plain(v).includes(q)) || (digits.length > 2 && String(inv.phone || '').includes(digits))))
      .sort(SORTS[sort]);
    const list = $('[data-invite-rows]');
    list.classList.toggle('is-selecting', selecting);
    list.replaceChildren(...rows.map((inv) => {
      const open = () => (selecting ? toggleSelect(inv) : editInvite(inv));
      const lead = inv.people.length > 1 && inv.people.find((p) => p.lead);
      const extra = [
        lead ? h('span', {}, icon('send'), `${lead.name} recebe`) : null,
        MONEY[inv.currency]?.tag ? h('span', {}, icon('circle-dollar-sign'), MONEY[inv.currency].tag) : null,
        inv.letter_text ? h('span', {}, icon('sticky-note'), 'Carta própria') : null,
        inv.special_prices ? h('span', {}, icon('tag'), plural(inv.special_prices, 'preço próprio', 'preços próprios')) : null,
        inv.gift_cents ? h('span', {}, icon('gift'), `Deu ${brl(inv.gift_cents)}`) : null,
      ].filter(Boolean);
      return h('li', {
        className: `inv${selected.has(inv.id) ? ' is-picked' : ''}`, dataset: { id: inv.id },
        onclick: (e) => { if (!e.target.closest('a, button')) open(); },
      },
      h('button', { className: 'inv__who', type: 'button', onclick: open, 'aria-pressed': selecting ? String(selected.has(inv.id)) : null },
        avatar(inv.name),
        h('span', { className: 'who__text' }, h('b', { textContent: inv.name }), h('small', { textContent: [inv.guests.length > 1 ? joinNames(inv.guests) : '', inv.notes].filter(Boolean).join(' · ') || (inv.phone ? phoneFmt(inv.phone) : '') }),
          extra.length ? h('span', { className: 'inv__extra' }, extra) : null)),
      h('span', { className: 'inv__status' }, statusPill(inv)),
      h('div', { className: 'inv__info' },
        h('span', { className: 'inv__cell', title: people(inv.seats) }, icon('users'), inv.status === 'yes' && inv.confirmed_count !== inv.seats ? `${inv.confirmed_count} de ${inv.seats}` : inv.seats),
        h('span', { className: 'inv__cell' }, `${LANG_NAME[inv.lang] || 'Português'}, ${inv.gift_mode === 'simple' ? 'contribuição' : 'lista'}`),
        h('span', { className: 'inv__cell' }, icon(inv.status !== 'pending' && inv.responded_at ? 'reply' : inv.opened_at ? 'eye' : 'eye-off'), activity(inv))),
      h('div', { className: 'inv__act' },
        h('a', { className: 'btn btn--wa-soft', target: '_blank', rel: 'noopener', href: waLink(inv, needsNudge(inv) ? reminderMessage(inv) : inviteMessage(inv)), 'aria-label': `${needsNudge(inv) ? 'Lembrar' : 'Enviar convite para'} ${inv.name} no WhatsApp` }, icon('whatsapp'), needsNudge(inv) ? 'Lembrar' : 'Enviar'),
        h('button', { className: 'btn', type: 'button', 'aria-label': `Copiar o link de ${inv.name}`, onclick: () => copy(inv.link, `Link de ${inv.name} copiado`) }, icon('link'), 'Link'),
        h('button', { className: 'icon-btn icon-btn--line', type: 'button', 'aria-label': `Editar ${inv.name}`, title: 'Editar', onclick: open }, icon('pencil'))));
    }));
    for (const id of selected) if (!invites.some((i) => i.id === id)) selected.delete(id);
    $('[data-merge-bar]').hidden = !selecting;
    $('[data-merge-count]').textContent = selected.size ? plural(selected.size, 'convite', 'convites') : 'Escolha 2 ou mais';
    $('[data-merge-open]').disabled = selected.size < 2;
    for (const key of Object.keys(FILTERS)) $(`[data-filter-count="${key}"]`).textContent = invites.filter(FILTERS[key]).length;
    $('.inv-head').classList.toggle('sr-only', !rows.length);
    $('[data-invite-empty]').hidden = rows.length > 0;
    $('[data-invite-empty-title]').textContent = invites.length ? 'Nada encontrado' : 'Nenhum convite ainda';
    $('[data-invite-empty-text]').textContent = invites.length ? 'Nenhum convite combina com a busca e os filtros.' : 'Importe a planilha de convidados ou crie o primeiro convite.';
    $('[data-empty-import]').hidden = invites.length > 0;
    $('[data-empty-clear]').hidden = !invites.length;
    $('[data-invites-sub]').textContent = `${plural(invites.length, 'convite', 'convites')} para ${people(sum(invites, (i) => i.seats))}`;
    $('[data-count="invites"]').textContent = invites.length || '';
  }

  function setFilter(key) {
    filter = key;
    $$('[data-invite-filters] [data-filter]').forEach((c) => {
      c.setAttribute('aria-selected', String(c.dataset.filter === key));
      if (c.dataset.filter === key) c.parentElement.scrollTo({ left: c.offsetLeft - 60, behavior: reduced ? 'auto' : 'smooth' });
    });
    renderInvites();
    animateList($('[data-invite-rows]'));
  }
  $$('[data-invite-filters] [data-filter]').forEach((c) => c.addEventListener('click', () => setFilter(c.dataset.filter)));
  $('[data-invite-search]').addEventListener('input', (e) => { search = e.target.value; renderInvites(); });
  $('[data-invite-group]').addEventListener('change', (e) => { group = e.target.value; renderInvites(); });
  $('[data-invite-sort]').addEventListener('change', (e) => { sort = e.target.value; renderInvites(); });
  $('[data-empty-clear]').addEventListener('click', () => { search = ''; group = 'all'; $('[data-invite-group]').value = 'all'; $('[data-invite-search]').value = ''; setFilter('all'); });
  $('[data-empty-import]').addEventListener('click', () => openImport());

  function setSelecting(on) {
    selecting = on;
    if (!on) selected.clear();
    $('[data-select-toggle]').setAttribute('aria-pressed', String(on));
    $('[data-select-hint]').hidden = !on;
    renderInvites();
  }
  $('[data-select-toggle]').addEventListener('click', () => setSelecting(!selecting));

  /* ---------------- home ---------------- */
  let segment = 'pending';
  function renderBoard() {
    const groups = { yes: invites.filter(FILTERS.yes), pending: invites.filter(FILTERS.pending), no: invites.filter(FILTERS.no) };
    // Waiting: whoever opened the link comes first, they are one nudge away.
    groups.pending.sort((a, b) => Boolean(b.opened_at) - Boolean(a.opened_at) || a.name.localeCompare(b.name, 'pt'));
    groups.yes.sort(SORTS.answer);
    groups.no.sort(SORTS.answer);
    for (const key of Object.keys(groups)) $(`[data-seg-count="${key}"]`).textContent = groups[key].length;
    const rows = groups[segment].slice(0, 7);
    $('[data-board]').replaceChildren(...(rows.length ? rows.map((inv) => h('li', {},
      h('button', { className: 'who', type: 'button', onclick: () => editInvite(inv) }, avatar(inv.name),
        h('span', { className: 'who__text' }, h('b', { textContent: inv.name }), h('small', { textContent: `${people(segment === 'yes' ? inv.confirmed_count : inv.seats)} · ${activity(inv).toLowerCase()}` }))),
      segment === 'pending'
        ? h('a', { className: 'btn btn--sm btn--wa-soft', target: '_blank', rel: 'noopener', href: waLink(inv, inv.opened_at ? reminderMessage(inv) : inviteMessage(inv)), 'aria-label': `${inv.opened_at ? 'Lembrar' : 'Enviar convite para'} ${inv.name} no WhatsApp` }, icon('whatsapp'), inv.opened_at ? 'Lembrar' : 'Enviar')
        : statusPill(inv)))
      : [h('li', { className: 'people__empty' }, segment === 'pending' && invites.length ? 'Todo mundo já respondeu.' : 'Ninguém por aqui ainda.')]));
  }
  $$('[data-seg] [data-seg-key]').forEach((b) => b.addEventListener('click', () => {
    segment = b.dataset.segKey;
    $$('[data-seg] [data-seg-key]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderBoard();
    animateList($('[data-board]'));
  }));

  // What is worth doing now, most urgent first; every line goes to the place where it gets done.
  function renderTodo() {
    const unopened = invites.filter((i) => !i.opened_at && i.status === 'pending');
    const nudge = invites.filter(needsNudge);
    const jobs = [
      money?.pendingPixCount && { ico: 'pix', tone: 'pix', title: `Conferir ${plural(money.pendingPixCount, 'Pix', 'Pix')} de ${brl(money.pendingPixCents)}`, text: 'O convidado avisou que mandou', to: 'recebidos' },
      nudge.length && { ico: 'bell', tone: 'pending', title: `Lembrar ${plural(nudge.length, 'convite', 'convites')}`, text: 'Abriram e ainda não responderam', to: 'convidados', filter: 'pending' },
      unopened.length && { ico: 'send', tone: 'yes', title: `Enviar ${plural(unopened.length, 'convite', 'convites')}`, text: 'Ninguém abriu o link ainda', to: 'convidados', filter: 'unopened' },
      !invites.length && { ico: 'user-plus', tone: 'brand', title: 'Colocar os convidados', text: 'Importe a planilha ou crie um a um', to: 'convidados' },
      site && draft && (!draft.info.ceremony.place || /^local da/i.test(draft.info.ceremony.place)) && { ico: 'map-pin', tone: 'brand', title: 'Colocar os locais da festa', text: 'Os convidados ainda não veem onde é nem a que horas', to: 'site/data' },
      site && !Object.keys(site.photos).some((k) => !/Back$/.test(k)) && { ico: 'image', tone: 'brand', title: 'Colocar as fotos de vocês', text: 'O site ainda usa fotos de exemplo', to: 'site/fotos' },
      site && !site.music && { ico: 'music', tone: '', title: 'Escolher uma música', text: 'Toca quando o convite abre', to: 'site/musica' },
    ].filter(Boolean);
    $('[data-todo-count]').textContent = jobs.length || '';
    $('[data-todo]').replaceChildren(...(jobs.length ? jobs.map((j) => h('li', {},
      h('a', { href: `#${j.to}`, onclick: () => { if (j.filter) setFilter(j.filter); } },
        h('span', { className: `ico ${j.tone ? `ico--${j.tone}` : ''}` }, icon(j.ico)),
        h('div', {}, h('b', { textContent: j.title }), h('small', { textContent: j.text })),
        icon('chevron-right'))))
      : [h('li', { className: 'todo__done' }, h('span', { className: 'ico ico--yes' }, icon('check')), h('div', {}, h('b', { textContent: 'Tudo em dia' }), h('small', { textContent: 'Nada esperando por vocês agora.' })))]));
  }

  function renderFeed() {
    const events = [
      ...invites.filter((i) => i.status === 'yes' && i.responded_at).map((i) => ({ at: i.responded_at, ico: 'check', tone: 'yes', who: i.name, text: `confirmou ${people(i.confirmed_count)}` })),
      ...invites.filter((i) => i.status === 'no' && i.responded_at).map((i) => ({ at: i.responded_at, ico: 'x', tone: '', who: i.name, text: 'não vai poder ir' })),
      ...invites.filter(needsNudge).map((i) => ({ at: i.opened_at, ico: 'mail-open', tone: 'pending', who: i.name, text: 'abriu o convite' })),
      ...gifts.map((g) => ({ at: g.created_at, ico: 'gift', tone: 'brand', who: g.guest_name || 'Alguém', text: g.status === 'paid' ? `deu ${brl(Number(g.amount_cents))}` : `avisou um Pix de ${brl(Number(g.amount_cents))}` })),
    ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 6);
    $('[data-feed]').replaceChildren(...(events.length ? events.map((e) => h('li', {},
      h('span', { className: `ico ${e.tone ? `ico--${e.tone}` : ''}` }, icon(e.ico)),
      h('p', {}, h('b', { textContent: e.who }), ` ${e.text}`),
      h('time', { dateTime: e.at, textContent: ago(e.at) })))
      : [h('li', { className: 'people__empty' }, h('p', { textContent: 'As respostas e os presentes aparecem aqui.' }))]));
  }

  /* ---------- who is in an invite: people picked from the list or written by hand, and who receives it ---------- */
  const lastName = (name) => { const w = name.trim().split(/\s+/); return w.length > 1 ? w[w.length - 1] : ''; };
  // "Família Silva", "Ana e Paulo", "Ana e família": what the guest reads, until the couple writes their own.
  function inviteName(names, lead, lang) {
    if (names.length < 2) return names[0] || '';
    const surnames = names.map(lastName).filter(Boolean);
    const last = surnames[0];
    if (surnames.length > 1 && lastName(lead) && surnames.every((n) => plain(n) === plain(last))) return { pt: `Família ${last}`, en: `${last} family`, es: `Familia ${last}` }[lang];
    const and = { pt: 'e', en: 'and', es: 'y' }[lang];
    return names.length === 2 ? names.join(` ${and} `) : `${lead} ${and} ${{ pt: 'família', en: 'family', es: 'familia' }[lang]}`;
  }

  // One per form. `changed(invite)` runs after each change (with the invite of the first person picked).
  function peopleEditor(root, form, changed) {
    const f = form.elements;
    const stepper = f.seats;
    let inv = null; // the invite being edited, or null for a new one
    let rows = []; // { name, phone, seats, own, from, was }
    let out = []; // people of this invite taken out of it
    let stay = true; // they stay on the list, with an invite of their own
    let lead = null;
    let whole = []; // invites being joined as they are
    let autoName = null; // the name we last suggested: only that one is replaced
    let autoSeats = false;
    let places = 1; // the seats, which reach 0 while everybody is being changed (the field stops at 1)
    let statusBefore = null; // the answer before someone with another answer came in

    const hidden = h('input', { type: 'hidden', name: 'people' });
    const list = h('ul', { className: 'members' });
    const blank = h('p', { className: 'members__blank' });
    const gone = h('div', { className: 'members__gone', hidden: true });
    const note = h('p', { className: 'tip', hidden: true, role: 'status' });
    const add = h('button', { className: 'btn members__add', type: 'button', onclick: () => pickPeople(rows, inv, take) }, icon('user-plus'), 'Escolher da lista de convidados');
    root.append(h('span', { textContent: 'Quem está neste convite' }), list, blank, gone, add, note, hidden);

    const source = (id) => invites.find((i) => i.id === id);
    const taken = (id) => rows.filter((r) => r.from === id);
    const isWhole = (i) => whole.includes(i.id) && taken(i.id).length === i.people.length;
    // An invite with nobody left in it ends (the server does the same sum).
    const ends = (i) => isWhole(i) || (taken(i.id).length === i.people.length && i.seats <= sum(taken(i.id), (r) => r.seats));
    const sources = () => [...new Set(rows.map((r) => r.from).filter(Boolean))].map(source).filter(Boolean);
    const setSeats = (n) => { places = n; stepper.value = Math.min(30, Math.max(1, n)); };
    const setLead = (row) => {
      if (row === lead) return;
      if (lead) lead.phone = f.phone.value; // the number typed belongs to who was receiving
      const typed = !lead && f.phone.value;
      lead = row || null;
      f.phone.value = lead?.phone || typed || '';
    };

    function suggest() {
      if (f.name.value.trim() && f.name.value !== autoName) return;
      if (!rows.length) { if (!inv) { f.name.value = ''; autoName = null; } return; }
      autoName = inviteName(rows.map((r) => r.name.trim()).filter(Boolean), lead?.name.trim(), f.lang.value);
      f.name.value = autoName;
    }
    // Joining someone who answered differently: nobody can be confirmed without having said so.
    function settleStatus() {
      if (!inv) return;
      const mixed = sources().some((i) => i.status !== (statusBefore ?? f.status.value));
      if (mixed && statusBefore === null) { statusBefore = f.status.value; f.status.value = 'pending'; }
      if (!mixed && statusBefore !== null) { f.status.value = statusBefore; statusBefore = null; }
    }

    function describe() {
      const lines = [];
      const all = sources();
      const ending = all.filter(ends);
      const keep = !inv && lead?.from ? ending.find((i) => i.id === lead.from) : null;
      const lost = ending.filter((i) => i !== keep);
      if (rows.length > 1 && lead) lines.push(`Vocês mandam um link só, para ${lead.name}, que responde por todos.`);
      for (const i of all.filter((x) => !ends(x))) lines.push(`${joinNames(taken(i.id).map((r) => r.was))} sai${taken(i.id).length > 1 ? 'em' : ''} do convite ${i.name}.`);
      const opened = lost.filter((i) => i.opened_at);
      if (keep?.opened_at && all.length > 1) lines.push(`O link que ${keep.name} já abriu continua valendo.`);
      if (opened.length) lines.push(`${joinNames(opened.map((i) => i.name))} já abri${opened.length > 1 ? 'ram os links antigos, que param' : 'u o link antigo, que para'} de funcionar.`);
      else if (lost.length) lines.push(lost.length > 1 ? `Os convites separados de ${joinNames(lost.map((i) => i.name))} deixam de existir.` : `O convite separado de ${lost[0].name} deixa de existir.`);
      const answers = new Set(all.map((i) => i.status));
      const waits = inv ? statusBefore !== null
        : [...answers].some((s) => s !== 'pending') && (answers.size > 1 || rows.some((r) => !r.from));
      if (waits) lines.push('Como nem todos deram a mesma resposta, o convite volta para Aguardando.');
      note.hidden = !lines.length;
      note.className = `tip${opened.length || waits ? ' tip--warn' : ''}`;
      note.replaceChildren(icon(opened.length || waits ? 'triangle-alert' : 'send'), h('span', { textContent: lines.join(' ') }));
    }

    function render() {
      if (!rows.includes(lead)) setLead(rows[0]);
      list.hidden = !rows.length;
      list.replaceChildren(...rows.map((r) => {
        const from = r.from && source(r.from);
        const sub = [r.seats > 1 ? `vale por ${r.seats}` : '', from && from.people.length > 1 ? `estava em ${from.name}` : '', rows.length > 1 && r === lead ? 'Recebe o convite' : r.phone].filter(Boolean).join(' · ');
        return h('li', { className: r === lead && rows.length > 1 ? 'is-lead' : '' },
          h('span', { className: 'avatar', dataset: { tone: tone(r.name) }, 'aria-hidden': 'true', textContent: initials(r.name) }),
          h('span', { className: 'members__who' },
            h('input', { value: r.name, maxLength: 80, autocomplete: 'off', 'aria-label': 'Nome da pessoa', oninput: (e) => { r.name = e.target.value; suggest(); describe(); sync(); } }),
            sub ? h('small', { textContent: sub }) : null),
          rows.length > 1 ? h('button', { className: 'members__lead', type: 'button', 'aria-pressed': String(r === lead), 'aria-label': `${r.name} recebe o convite`, title: 'Recebe o convite', onclick: () => { setLead(r); update(); $$('.members__lead', list)[rows.indexOf(r)]?.focus(); } }, icon('send'), h('span', { textContent: 'Recebe' })) : null,
          h('button', { className: 'icon-btn', type: 'button', 'aria-label': `Tirar ${r.name} deste convite`, title: 'Tirar', onclick: () => drop(r) }, icon('x')));
      }));
      const unnamed = places - sum(rows, (r) => r.seats);
      blank.hidden = !(unnamed > 0 && (inv || rows.length));
      blank.textContent = rows.length ? `Mais ${people(unnamed)} sem nome.` : `${people(unnamed)}, ainda sem nome.`;
      gone.hidden = !out.length;
      gone.replaceChildren(...(out.length ? [
        ...out.map((r) => h('p', {}, h('span', {}, h('b', { textContent: r.name }), ' sai deste convite'), h('button', { className: 'link', type: 'button', onclick: () => { out = out.filter((x) => x !== r); rows.push(r); setSeats(places + 1); update(); } }, 'Desfazer'))),
        h('label', { className: 'members__stay' }, h('input', { type: 'checkbox', checked: stay, onchange: (e) => { stay = e.target.checked; sync(); } }), h('span', { textContent: out.length > 1 ? 'Continuam na lista, cada um com seu convite' : 'Continua na lista, com um convite separado' })),
      ] : []));
      $('[data-phone-of]', form).textContent = rows.length > 1 && lead?.name ? `WhatsApp de ${lead.name}` : 'WhatsApp';
      const optional = $('[data-phone-of] + em', form);
      if (optional) optional.hidden = rows.length > 1;
      describe();
      sync();
    }
    const sync = () => { hidden.value = JSON.stringify([rows.map((r) => [r.name, r.from]), rows.indexOf(lead), out.map((r) => r.name), stay]); };
    function update(first) { suggest(); render(); changed(first); }

    function take(picked) {
      const first = !rows.length && picked.find((p) => p.from);
      for (const p of picked) {
        const free = places > sum(rows, (r) => r.seats);
        rows.push({ name: p.name, was: p.name, phone: phoneFmt(p.phone), seats: p.seats || 1, from: p.from || null });
        // A name written by hand can fill a place that had none.
        if (autoSeats) setSeats(sum(rows, (r) => r.seats)); else if (p.from || !free) setSeats(places + (p.seats || 1));
      }
      if (!rows.includes(lead)) setLead(rows.find((r) => r.phone) || rows[0]);
      settleStatus();
      update(first ? source(first.from) : undefined);
      add.focus();
    }
    function drop(r) {
      rows = rows.filter((x) => x !== r);
      if (r.own) out.push(r);
      setSeats(autoSeats ? sum(rows, (x) => x.seats) : places - r.seats);
      settleStatus();
      update();
      add.focus();
    }

    // The invite's name and its only person are the same thing until someone changes one of them.
    f.name.addEventListener('input', () => {
      if (rows.length === 1 && autoName !== null && rows[0].name === autoName && rows[0].own) { rows[0].name = f.name.value; autoName = f.name.value; render(); }
    });
    f.phone.addEventListener('input', () => { if (lead) lead.phone = f.phone.value; });
    form.addEventListener('change', (e) => { if (e.target.name === 'lang') { suggest(); changed(); } if (e.target.name === 'status') { statusBefore = null; describe(); } });
    const typedSeats = () => { autoSeats = false; places = Number(stepper.value) || 1; render(); };
    stepper.addEventListener('input', typedSeats);
    stepper.parentElement.addEventListener('click', (e) => { if (e.target.closest('[data-step]')) typedSeats(); });

    return {
      set(invite, joined = []) {
        inv = invite;
        out = [];
        stay = true;
        statusBefore = null;
        whole = joined.map((i) => i.id);
        // Without names the invite is its own only entry; for several seats that is not a person to list.
        rows = invite ? invite.people.filter((p) => p.seats === 1).map((p) => ({ ...p, phone: phoneFmt(p.phone), was: p.name, own: true, from: null }))
          : joined.flatMap((i) => i.people.map((p, n) => ({ name: p.name, was: p.name, phone: phoneFmt(p.phone), from: i.id, seats: p.seats + (n ? 0 : Math.max(0, i.seats - sum(i.people, (x) => x.seats))) })));
        lead = rows[invite ? Math.max(0, invite.people.findIndex((p) => p.lead)) : 0] || null;
        if (joined.length) lead = rows.find((r) => r.phone) || lead;
        if (!invite) f.phone.value = lead?.phone || '';
        else if (lead && !lead.phone) lead.phone = phoneFmt(invite.phone);
        autoSeats = !invite;
        places = Number(stepper.value);
        if (joined.length) setSeats(sum(joined, (i) => i.seats));
        autoName = invite ? (rows.length && inviteName(rows.map((r) => r.name), lead.name, invite.lang) === invite.name ? invite.name : null) : '';
        if (joined.length) { const kept = joined.find((i) => i.id === lead.from); for (const k of ['lang', 'gift_mode', 'currency']) f[k].value = kept[k]; suggest(); }
        render();
      },
      value: () => ({
        people: rows.map((r) => ({ name: r.name, phone: r === lead ? f.phone.value : r.phone, from: r.from, was: r.was })),
        lead: Math.max(0, rows.indexOf(lead)),
        whole: invites.filter(isWhole).map((i) => i.id),
        ...(inv && { apart: stay ? out.map((r) => ({ name: r.name, phone: r.phone })) : [] }),
      }),
    };
  }

  /* the guest list, person by person: who has no family yet first, then each family */
  const pickDialog = $('[data-pick]');
  const pickSearch = $('[data-pick-search]');
  let pickState = null; // { items, on, fresh, done }
  function pickPeople(already, inv, done) {
    const used = new Set(already.filter((r) => r.from).map((r) => `${r.from} ${r.was}`));
    const items = invites.filter((i) => i.id !== inv?.id).flatMap((i) => i.people.map((p) => ({ ...p, from: i.id, invite: i, key: `${i.id} ${p.name}` }))).filter((p) => !used.has(p.key));
    items.sort((a, b) => a.name.localeCompare(b.name, 'pt'));
    pickState = { items, on: new Set(), fresh: [], done };
    pickSearch.value = '';
    renderPick();
    openSheet(pickDialog, pickSearch);
  }
  function togglePick(p, on = !pickState.on.has(p)) { if (on) pickState.on.add(p); else pickState.on.delete(p); }
  function writeName() {
    for (const name of pickSearch.value.split(/,|;/).map((n) => n.trim().slice(0, 80)).filter(Boolean)) { const p = { name, fresh: true }; pickState.fresh.push(p); pickState.on.add(p); }
    pickSearch.value = '';
    renderPick();
    pickSearch.focus();
  }
  function pickRow(p) {
    const i = p.invite;
    const info = [p.seats > 1 ? `vale por ${p.seats}` : '', p.phone ? phoneFmt(p.phone) : '', i && i.status !== 'pending' ? (i.status === 'yes' ? 'já confirmou' : 'disse que não vai') : ''].filter(Boolean).join(' · ');
    return h('label', { className: 'pick__row' },
      h('input', { type: 'checkbox', checked: pickState.on.has(p), onchange: (e) => { togglePick(p, e.target.checked); renderPick(true); } }),
      h('span', { className: 'who__text' }, h('b', { textContent: p.name }), h('small', { textContent: info })));
  }
  function renderPick(keepFocus) {
    const { items, on, fresh } = pickState;
    const q = plain(pickSearch.value.trim());
    const focus = keepFocus && [...$$('input, button', $('[data-pick-list]'))].indexOf(document.activeElement);
    const top = $('[data-pick-list]').scrollTop;
    const hit = items.filter((p) => !q || plain(p.name).includes(q) || plain(p.invite.name).includes(q));
    const alone = hit.filter((p) => p.invite.people.length === 1);
    const families = [...new Set(hit.filter((p) => p.invite.people.length > 1).map((p) => p.invite))].sort((a, b) => a.name.localeCompare(b.name, 'pt'));
    const section = (title, rows, all) => h('section', {}, h('header', {}, h('h3', { textContent: title }), all || null), ...rows);
    const parts = [];
    const write = q && !items.some((p) => plain(p.name) === q) && (h('button', { className: 'pick__new', type: 'button', onclick: writeName }, icon('plus'), h('span', {}, 'Adicionar ', h('b', { textContent: pickSearch.value.trim() }), ', que não está na lista')));
    if (fresh.length) parts.push(section('Novos', fresh.map(pickRow)));
    if (alone.length) parts.push(section('Sem família', alone.map(pickRow)));
    for (const i of families) {
      const members = hit.filter((p) => p.invite === i);
      const every = members.every((p) => on.has(p));
      parts.push(section(i.name, members.map(pickRow), members.length > 1 ? h('button', { className: 'link', type: 'button', 'aria-label': `${every ? 'Desmarcar' : 'Marcar'} todos de ${i.name}`, onclick: () => { members.forEach((p) => togglePick(p, !every)); renderPick(true); } }, every ? 'Desmarcar todos' : 'Marcar todos') : null));
    }
    if (write) parts.push(write);
    if (!parts.length) parts.push(h('p', { className: 'pick__none', textContent: 'Não há mais ninguém na lista. Escreva um nome acima para adicionar.' }));
    $('[data-pick-list]').replaceChildren(...parts);
    if (keepFocus) { $('[data-pick-list]').scrollTop = top; $$('input, button', $('[data-pick-list]'))[focus]?.focus({ preventScroll: true }); }
    $('[data-pick-yes]').disabled = !on.size;
    $('[data-pick-yes]').textContent = on.size ? `Adicionar ${people(on.size)}` : 'Adicionar';
  }
  pickSearch.addEventListener('input', () => renderPick());
  pickSearch.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    // One match is who they mean; a new name only when nobody on the list has it.
    const q = plain(pickSearch.value.trim());
    if (!q) return;
    const found = pickState.items.filter((p) => plain(p.name).includes(q) || plain(p.invite.name).includes(q));
    const only = found.length === 1 ? found[0] : found.find((p) => plain(p.name) === q);
    if (only) { togglePick(only, true); pickSearch.value = ''; renderPick(); } else if (!found.length) writeName();
  });
  $('[data-pick-form]').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!pickState.on.size) return;
    pickDialog.close();
    pickState.done([...pickState.on]);
  });

  /* ---------- new invite ---------- */
  const addDialog = $('[data-add-dialog]');
  const addForm = $('[data-add-invite]');
  const addPeople = peopleEditor($('[data-people="add"]'), addForm, (first) => {
    // Someone from the list brings the language and gifts their invite already had.
    if (first && !optionsTouched) for (const k of ['lang', 'gift_mode', 'currency']) addForm.elements[k].value = first[k] || addForm.elements[k].value;
  });
  // `joined`: whole invites that become one ("Juntar família").
  function openAdd(joined = []) {
    addForm.reset();
    optionsTouched = false;
    currencyPicked = false;
    $('[data-add-error]').textContent = '';
    $('[data-add-title]').textContent = joined.length ? 'Juntar família' : 'Novo convite';
    $('[data-add-save]').textContent = joined.length ? 'Juntar em um convite' : 'Criar convite';
    addPeople.set(null, joined);
    openSheet(addDialog);
  }
  $$('[data-open-add]').forEach((b) => b.addEventListener('click', () => openAdd()));
  // Each language starts in its own currency, until the couple picks one.
  let currencyPicked = false;
  let optionsTouched = false;
  addForm.addEventListener('change', (e) => {
    if (['lang', 'gift_mode', 'currency'].includes(e.target.name)) optionsTouched = true;
    if (e.target.name === 'currency') currencyPicked = true;
    if (e.target.name === 'lang' && !currencyPicked) addForm.elements.currency.value = LANG_MONEY[e.target.value];
  });
  addForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = addForm.elements;
    busy(e.submitter, async () => {
      try {
        const inv = await api('/api/admin/invites', {
          method: 'POST',
          body: { ...addPeople.value(), name: f.name.value, seats: f.seats.value, phone: f.phone.value, lang: f.lang.value, gift_mode: f.gift_mode.value, currency: f.currency.value },
        });
        await refresh();
        addDialog.close();
        if (selecting) setSelecting(false);
        toast(inv.people.length > 1 ? `${inv.name}: um convite para ${people(inv.seats)}` : 'Convite criado. Agora é só enviar.');
        const made = invites.find((i) => i.id === inv.id);
        if (made) editInvite(made); // its link and the WhatsApp button are right there
      } catch (err) { $('[data-add-error]').textContent = err.message; $('[data-add-error]').scrollIntoView({ block: 'nearest' }); }
    });
  });

  /* ---------- import ---------- */
  const importDialog = $('[data-import-dialog]');
  const importForm = $('[data-import-form]');
  let parsed = null; // invites read from an uploaded file, waiting for "Importar"
  function resetImport() {
    parsed = null;
    importForm.reset();
    $('[data-preview]').hidden = true;
    $('[data-import-submit] span').textContent = 'Importar';
    $('[data-import-result]').textContent = '';
  }
  function openImport() { resetImport(); openSheet(importDialog); }
  $$('[data-open-import]').forEach((b) => b.addEventListener('click', openImport));
  function showPreview(list, fileName) {
    parsed = list;
    $('[data-preview]').hidden = false;
    $('[data-preview-title]').textContent = list.length
      ? `${plural(list.length, 'convite', 'convites')} para ${people(sum(list, (i) => i.seats))}, em ${fileName}`
      : `Não encontrei nomes em ${fileName}. A primeira coluna precisa ter o nome do convite.`;
    $('[data-preview-rows]').replaceChildren(...list.slice(0, 80).map((i) => h('li', {},
      h('div', {}, h('b', { textContent: i.name }),
        h('small', { textContent: [i.members?.length ? joinNames(i.members) : null, i.phone, LANG_NAME[i.lang || 'pt'], i.mode === 'simples' ? 'Só contribuição' : null].filter(Boolean).join(' · ') })),
      h('span', { className: 'n' }, people(i.seats)))));
    if (list.length > 80) $('[data-preview-rows]').append(h('li', { textContent: `… e mais ${list.length - 80}` }));
    $('[data-preview-rows]').hidden = !list.length;
    $('[data-import-submit] span').textContent = list.length ? `Importar ${plural(list.length, 'convite', 'convites')}` : 'Importar';
    $('[data-import-result]').textContent = '';
  }
  async function takeFile(file) {
    if (!file) return;
    try { showPreview(await GuestImport.readFile(file), file.name); } catch (err) { $('[data-import-result]').textContent = err.message || 'Não consegui ler o arquivo.'; }
  }
  const drop = $('[data-drop]');
  $('[data-import-file]').addEventListener('change', (e) => takeFile(e.target.files[0]));
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('is-over')));
  drop.addEventListener('drop', (e) => { e.preventDefault(); takeFile(e.dataTransfer.files[0]); });
  $('[data-template]').addEventListener('click', (e) => {
    e.preventDefault();
    const a = h('a', { href: URL.createObjectURL(new Blob([GuestImport.TEMPLATE], { type: 'text/csv;charset=utf-8' })), download: 'convidados-modelo.csv' });
    a.click();
    URL.revokeObjectURL(a.href);
  });
  importForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const out = $('[data-import-result]');
    const text = parsed?.length ? GuestImport.toLines(parsed) : importForm.elements.text.value;
    if (!text.trim()) { out.textContent = 'Escolha uma planilha ou cole a lista.'; return; }
    busy(e.submitter, async () => {
      try {
        const { created, errors } = await api('/api/admin/invites/import', { method: 'POST', body: { text } });
        await refresh();
        if (errors.length) { out.textContent = `${plural(created, 'convite importado', 'convites importados')}. Faltou: ${errors.join(' · ')}`; return; }
        importDialog.close();
        toast(plural(created, 'convite importado', 'convites importados'));
        setFilter('all');
        location.hash = 'convidados';
      } catch (err) { out.textContent = err.message; }
    });
  });

  /* ---------- opening (how the invitation opens) ---------- */
  const OPENINGS = [
    { id: 'envelope', name: 'Envelope com lacre', text: 'O lacre de cera se parte e a carta se desdobra.' },
    { id: 'fita', name: 'Fita e papel vegetal', text: 'O laço de cetim se solta e o papel se levanta.' },
    { id: 'postal', name: 'Postal do cerrado', text: 'A foto de vocês vira e mostra o convite.' },
  ];
  const openingName = (id) => OPENINGS.find((o) => o.id === id)?.name || id;
  let defaultOpening = 'envelope';
  let rates = { USD: 0, MXN: 0 }; // reais per dollar and per Mexican peso

  function renderOpenings() {
    $('[data-openings]').replaceChildren(...OPENINGS.map((o) => h('label', { className: 'card opening' },
      h('input', { type: 'radio', name: 'opening-default', value: o.id, checked: o.id === defaultOpening, onchange: () => saveOpening(o.id) }),
      h('img', { src: `/img/aberturas/abertura-${o.id}-300w.jpg`, alt: '', width: 300, height: 533, loading: 'lazy' }),
      h('span', { className: 'opening__body' },
        h('span', { className: 'pill pill--brand' }, icon('check'), 'Em uso'),
        h('b', { textContent: o.name }),
        h('p', { textContent: o.text }),
        h('a', { className: 'link', href: `/conceitos/${o.id}`, target: '_blank', rel: 'noopener', onclick: (e) => e.stopPropagation() }, 'Ver animação', icon('external-link'))))));
    $('[data-opening-select]').replaceChildren(
      h('option', { value: '', textContent: `Igual aos outros (${openingName(defaultOpening)})` }),
      ...OPENINGS.map((o) => h('option', { value: o.id, textContent: o.name })));
    renderOverrides();
  }
  function renderOverrides() {
    const own = invites.filter((i) => i.opening && i.opening !== defaultOpening);
    $('[data-opening-overrides]').textContent = own.length ? `Com abertura própria: ${own.map((i) => `${i.name} (${openingName(i.opening)})`).join(', ')}.` : '';
  }
  async function loadOpening() {
    const s = await api('/api/admin/settings');
    ({ opening: defaultOpening } = s);
    rates = { USD: s.usd_rate, MXN: s.mxn_rate };
    renderRate();
    renderOpenings();
  }
  async function saveOpening(id) {
    const box = $('[data-openings]');
    box.classList.add('is-saving');
    try {
      ({ opening: defaultOpening } = await api('/api/admin/settings', { method: 'PUT', body: { opening: id } }));
      toast(`Os convites agora abrem com ${openingName(defaultOpening).toLowerCase()}`);
    } catch (err) { toast(err.message); } finally {
      box.classList.remove('is-saving');
      renderOpenings();
      renderLook();
      updatePreview();
    }
  }

  /* ---------- one invite: send it, change it ---------- */
  const dialog = $('[data-edit-dialog]');
  const editForm = $('[data-edit-form]');
  let editing = null;
  // The share buttons follow what is typed (a new phone works before saving).
  function renderShare() {
    const f = editForm.elements;
    let phone = f.phone.value.replace(/\D/g, '');
    if ((phone.length === 10 || phone.length === 11) && !f.phone.value.trim().startsWith('+')) phone = `55${phone}`;
    const inv = { ...editing, name: f.name.value || editing.name, lang: f.lang.value, seats: Number(f.seats.value) || editing.seats, phone };
    const nudge = editing.opened_at && f.status.value === 'pending';
    $('[data-edit-wa]').href = waLink(inv, nudge ? reminderMessage(inv) : inviteMessage(inv));
    $('[data-edit-wa] span').textContent = nudge ? 'Lembrar' : 'Enviar convite';
  }
  const editPeople = peopleEditor($('[data-people="edit"]'), editForm, () => { renderShare(); paintOwnShare(); });
  function editInvite(inv) {
    editing = inv;
    const f = editForm.elements;
    f.name.value = inv.name;
    f.seats.value = inv.seats;
    f.phone.value = inv.phone ? phoneFmt(inv.phone) : '';
    f.notes.value = inv.notes || '';
    f.lang.value = inv.lang || 'pt';
    f.gift_mode.value = inv.gift_mode || 'items';
    f.currency.value = inv.currency;
    specialCurrency = inv.currency;
    ownPrices = { BRL: {}, USD: {}, MXN: {} };
    f.opening.value = inv.opening || '';
    fillInviteMusic(inv.music);
    f.status.value = inv.status;
    $('[data-edit-error]').textContent = '';
    $('[data-edit-title]').textContent = inv.name;
    $('[data-edit-sub]').textContent = activity(inv);
    $('[data-edit-avatar]').textContent = initials(inv.name);
    $('[data-edit-avatar]').dataset.tone = tone(inv.name);
    $('[data-edit-link]').value = inv.link;
    $('[data-edit-open]').href = `/conceitos/${inv.opening || defaultOpening}?embed&lang=${inv.lang || 'pt'}`;
    $('[data-edit-gifts]').href = `/?preview=${inv.token}#presentes`;
    f.share_title.value = inv.share_title || '';
    f.share_text.value = inv.share_text || '';
    f.share_photo.value = '';
    ownPhoto = inv.share_image || null;
    $('[data-own-share]').open = Boolean(inv.share_title || inv.share_text || inv.share_image);
    for (const r of f.letter_own) r.checked = r.value === (inv.letter_text ? 'own' : ''); // setting the group's value to '' would choose nothing
    f.letter_title.value = inv.letter_title || '';
    f.letter_text.value = inv.letter_text || '';
    $('[data-own-letter]').open = Boolean(inv.letter_text);
    $('[data-letter-see]').href = `/?preview=${inv.token}#historia`;
    editPeople.set(inv);
    renderOwnLetter();
    renderOwnShare();
    renderShare();
    renderSpecial();
    openSheet(dialog);
    api(`/api/admin/invites/${inv.id}/prices`).then((prices) => {
      if (editing !== inv || !Object.keys(prices).length) return;
      const clean = dialog._snap === snapshot(dialog);
      ownPrices[inv.currency] = { ...prices, ...typedPrices() };
      if (specialCurrency === inv.currency) renderSpecial();
      if (clean) dialog._snap = snapshot(dialog);
    }).catch(() => {});
  }
  editForm.addEventListener('input', () => { renderShare(); paintOwnShare(); });

  // This invite's own letter. Choosing it starts from the site's letter, in the invite's language.
  const siteText = (l, key) => site?.texts?.[l]?.[key] ?? window.I18N[l][key];
  // {time}, {city} and {town} are filled in as the guest's site does, so a letter started from this one carries the real words.
  const placeWords = () => {
    const now = infoValues(site || {}); // what is saved now, not what the panel loaded with
    return { time: now.ceremony?.time || '', city: now.cityShort || '', town: String(now.cityShort || '').split(',')[0].trim() };
  };
  const siteLetter = (l) => ['letter.p1', 'letter.p2', 'letter.p3'].map((k) => siteText(l, k)).join('\n\n').replace(/\{(time|city|town)\}/g, (_, k) => placeWords()[k]);
  function renderOwnLetter() {
    const f = editForm.elements;
    const own = f.letter_own.value === 'own';
    $('[data-letter-fields]').hidden = !own;
    $('[data-letter-standard]').hidden = own;
    $('[data-letter-standard]').textContent = siteLetter(f.lang.value);
    f.letter_title.placeholder = siteText(f.lang.value, 'letter.title');
    $('[data-letter-state]').textContent = own ? 'Própria' : 'Padrão';
  }
  editForm.addEventListener('change', (e) => {
    if (e.target.name === 'letter_own') {
      const f = editForm.elements;
      if (e.target.value === 'own' && !f.letter_text.value.trim()) f.letter_text.value = siteLetter(f.lang.value);
      renderOwnLetter();
      if (e.target.value === 'own') f.letter_text.focus();
    }
    if (e.target.name === 'lang') renderOwnLetter();
  });

  // This invite's own link preview. Empty fields follow the general one (Site › Prévia do link).
  let ownPhoto = null; // the photo on the card: a saved path, a new data URL, or null for the general one
  function paintOwnShare() {
    if (!site) return;
    const f = editForm.elements;
    const general = shareNow('invite', f.lang.value);
    const named = (s) => s.replace(/\{nome\}/gi, () => f.name.value || editing.name);
    f.share_title.placeholder = named(general.title);
    f.share_text.placeholder = named(general.text);
    $('[data-own-share-card]').replaceChildren(linkCard({
      title: named(f.share_title.value.trim() || general.title),
      text: named(f.share_text.value.trim() || general.text),
      image: ownPhoto || sharePhoto(),
    }));
    $('[data-own-share-state]').textContent = ownPhoto || f.share_title.value.trim() || f.share_text.value.trim() ? 'Própria' : 'Geral';
  }
  function renderOwnShare() {
    paintOwnShare();
    const set = (photo) => { ownPhoto = photo; editForm.elements.share_photo.value = photo === (editing.share_image || null) ? '' : photo ? 'new' : 'remove'; renderOwnShare(); };
    $('[data-own-share-photo]').replaceChildren(photoButtons({
      own: Boolean(ownPhoto), label: 'a foto deste convite', back: 'Usar a geral', pick: set, reset: () => set(null),
    }));
  }
  editForm.addEventListener('change', (e) => { if (e.target.name === 'lang') paintOwnShare(); });
  editForm.addEventListener('click', (e) => { if (e.target.closest('[data-step]')) renderShare(); });
  $('[data-edit-copy]').addEventListener('click', () => copy(editing.link, 'Link copiado'));
  $('[data-edit-link]').addEventListener('focus', (e) => e.target.select());

  // One input per gift, in the invite's currency: empty = normal price. Each currency keeps what was typed.
  let ownPrices = { BRL: {}, USD: {}, MXN: {} };
  let specialCurrency = 'BRL';
  const typedPrices = () => Object.fromEntries($$('[data-special-list] input').filter((i) => i.value !== '').map((i) => [i.dataset.item, i.value]));
  function renderCurrency() {
    const f = editForm.elements;
    const money = MONEY[f.currency.value];
    const simple = f.gift_mode.value === 'simple';
    $('[data-special]').hidden = simple;
    $('[data-currency-hint]').textContent = simple
      ? `O convidado escolhe quanto dar, em ${money.name}.`
      : money.tag ? `Sem preço próprio, vale a cotação: ${money.sign} 1 = R$ ${rateText(f.currency.value)}.` : '';
  }
  editForm.addEventListener('change', (e) => {
    if (e.target.name === 'currency') {
      ownPrices[specialCurrency] = typedPrices();
      specialCurrency = e.target.value;
      renderSpecial();
      $('[data-special]').open = true;
    }
    if (e.target.name === 'gift_mode') renderCurrency();
  });
  function renderSpecial() {
    const prices = ownPrices[specialCurrency];
    const { sign, name, price: normal } = MONEY[specialCurrency];
    renderCurrency();
    $('[data-special-list]').replaceChildren(...catalog.map((item) => h('label', { className: 'special__row' },
      h('span', {}, item.title, h('small', { textContent: `Normal ${inMoney(Math.round(normal(item) * 100), specialCurrency)}` })),
      h('span', { className: 'input-group' }, h('i', { textContent: sign }),
        h('input', { type: 'number', min: 1, step: '0.01', inputMode: 'decimal', name: `price-${item.id}`, placeholder: String(normal(item)), value: prices[item.id] ?? '', dataset: { item: item.id }, 'aria-label': `Preço de ${item.title} neste convite, em ${name}` })))));
    const n = Object.keys(prices).length;
    $('[data-special-count]').textContent = n || '';
    $('[data-special]').open = n > 0;
  }
  // The invite's own song: '' is the same as the others.
  function fillInviteMusic(own) {
    const f = editForm.elements;
    const { songs, start, then } = site?.music || { songs: [] };
    $('[data-invite-music]').hidden = !songs.length;
    f.music_start.replaceChildren(h('option', { value: '', textContent: `Igual aos outros (${songs.length ? playShort(start) : ''})` }), ...playOptions());
    f.music_start.value = own?.start || '';
    f.music_then.value = own?.then || then || 'next';
    paintInviteThen();
  }
  const paintInviteThen = () => { $('[data-invite-then]').hidden = !editForm.elements.music_start.value || (site?.music?.songs.length || 0) < 2; };
  editForm.elements.music_start.addEventListener('change', paintInviteThen);
  editForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = editForm.elements;
    busy(e.submitter, async () => {
      try {
        await api(`/api/admin/invites/${editing.id}`, {
          method: 'PATCH',
          body: Object.assign(editPeople.value(), !$('[data-invite-music]').hidden && { music: f.music_start.value ? { start: f.music_start.value, then: f.music_then.value } : '' }, Object.fromEntries(['name', 'seats', 'phone', 'notes', 'lang', 'gift_mode', 'currency', 'opening', 'status', 'share_title', 'share_text', 'letter_title', 'letter_text'].map((k) => [k, k.startsWith('letter_') && f.letter_own.value !== 'own' ? '' : f[k].value]))),
        });
        const prices = Object.fromEntries($$('[data-special-list] input').map((i) => [i.dataset.item, i.value]));
        if (Object.keys(prices).length) await api(`/api/admin/invites/${editing.id}/prices`, { method: 'PUT', body: { prices } });
        if (f.share_photo.value === 'new') await api(`/api/admin/invites/${editing.id}/share-image`, { method: 'POST', body: { image_data: ownPhoto } });
        if (f.share_photo.value === 'remove') await api(`/api/admin/invites/${editing.id}/share-image`, { method: 'DELETE' });
        dialog.close();
        toast('Convite salvo');
        await refresh();
      } catch (err) { $('[data-edit-error]').textContent = err.message; $('[data-edit-error]').scrollIntoView({ block: 'nearest' }); }
    });
  });
  $('[data-edit-delete]').addEventListener('click', async () => {
    if (!(await ask({ title: `Excluir o convite de ${editing.name}?`, text: 'O link deixa de funcionar e a resposta some. Não dá para desfazer.', yes: 'Excluir convite', no: 'Manter', danger: true }))) return;
    try {
      await api(`/api/admin/invites/${editing.id}`, { method: 'DELETE' });
      dialog.close();
      toast('Convite excluído');
      await refresh();
    } catch (err) { $('[data-edit-error]').textContent = err.message; }
  });

  /* ---------- several invites become one: everyone in them, in the new-invite sheet ---------- */
  $('[data-merge-clear]').addEventListener('click', () => setSelecting(false));
  $('[data-merge-open]').addEventListener('click', () => openAdd(invites.filter((i) => selected.has(i.id))));

  /* ---------------- received gifts ---------------- */
  const METHOD = { pix: { label: 'Pix', icon: 'pix', tone: 'pix' }, card: { label: 'Cartão', icon: 'credit-card', tone: '' }, manual: { label: 'Fora do site', icon: 'banknote', tone: 'yes' } };
  const dayFmt = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  async function loadGifts() {
    gifts = await api('/api/admin/gifts');
    // What still needs a look comes first.
    const rows = [...gifts].sort((a, b) => (a.status === 'paid') - (b.status === 'paid') || new Date(b.created_at) - new Date(a.created_at));
    $('[data-gift-rows]').replaceChildren(...rows.map((g) => {
      const m = METHOD[g.method] || { label: g.method, icon: 'gift', tone: '' };
      const paid = g.status === 'paid';
      const who = g.guest_name || 'Sem nome';
      return h('li', { className: paid ? '' : 'is-pending' },
        h('span', { className: `ico ${m.tone ? `ico--${m.tone}` : ''}` }, icon(m.icon)),
        h('div', { className: 'gifts__main' },
          h('b', { textContent: who }),
          g.items ? h('p', { textContent: g.items }) : null,
          g.message ? h('p', { className: 'gifts__msg', textContent: g.message }) : null,
          h('div', { className: 'gifts__meta' }, h('span', { textContent: `${m.label}, ${dayFmt.format(new Date(g.created_at))}` }),
            g.invite_name && g.invite_name !== g.guest_name ? h('span', { textContent: `Convite: ${g.invite_name}` }) : null)),
        h('span', { className: 'gifts__amount' }, MONEY[g.paid_currency]?.tag ? [inMoney(Number(g.paid_cents), g.paid_currency), h('small', { textContent: `≈ ${brl(Number(g.amount_cents))}` })] : brl(Number(g.amount_cents))),
        h('div', { className: 'gifts__act' },
          paid ? h('span', { className: 'pill pill--yes' }, icon('check'), 'Recebido')
            : h('button', { className: 'btn btn--sm btn--primary', type: 'button', onclick: (e) => busy(e.currentTarget, () => setGift(g, 'paid')) }, icon('check'), 'Confirmar que chegou'),
          paid && g.method !== 'card' ? h('button', { className: 'icon-btn icon-btn--sm', type: 'button', title: 'Voltar para pendente', 'aria-label': `Voltar o presente de ${who} para pendente`, onclick: () => setGift(g, 'pending') }, icon('undo-2')) : null,
          h('button', { className: 'icon-btn icon-btn--sm', type: 'button', title: 'Excluir', 'aria-label': `Excluir o presente de ${who}`, onclick: () => deleteGift(g, who) }, icon('trash-2'))));
    }));
    $('[data-gift-empty]').hidden = gifts.length > 0;
  }
  async function deleteGift(g, who) {
    if (!(await ask({ title: `Excluir o presente de ${who}?`, text: `${brl(Number(g.amount_cents))} saem do total. Não dá para desfazer.`, yes: 'Excluir presente', no: 'Manter', danger: true }))) return;
    try { await api(`/api/admin/gifts/${g.id}`, { method: 'DELETE' }); toast('Presente excluído'); await refresh(); } catch (err) { toast(err.message); }
  }
  async function setGift(g, status, undo = true) {
    try {
      await api(`/api/admin/gifts/${g.id}`, { method: 'PATCH', body: { status } });
      toast(status === 'paid' ? `${brl(Number(g.amount_cents))} confirmados` : 'De volta para pendente', undo ? { label: 'Desfazer', run: () => setGift(g, status === 'paid' ? 'pending' : 'paid', false) } : null);
      await refresh();
    } catch (err) { toast(err.message); }
  }

  const giftDialog = $('[data-gift-dialog]');
  const giftForm = $('[data-add-gift]');
  $$('[data-open-gift]').forEach((b) => b.addEventListener('click', () => { giftForm.reset(); $('[data-gift-error]').textContent = ''; openSheet(giftDialog, giftForm.elements.guest_name); }));
  giftForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = giftForm.elements;
    busy(e.submitter, async () => {
      try {
        await api('/api/admin/gifts', { method: 'POST', body: { guest_name: f.guest_name.value, amount: f.amount.value, message: f.message.value } });
        giftDialog.close();
        toast('Presente registrado');
        await refresh();
      } catch (err) { $('[data-gift-error]').textContent = err.message; }
    });
  });

  /* ---------------- gift list (catalog) ---------------- */
  let catalog = [];
  const giftPageUrl = `${location.origin}/presentes`;
  $('[data-giftpage-link]').href = giftPageUrl;
  $('[data-giftpage-link]').textContent = giftPageUrl.replace(/^https?:\/\//, '');
  $('[data-copy-giftpage]').addEventListener('click', () => copy(giftPageUrl, 'Link da lista copiado'));
  const TAG_LABEL = { popular: 'Mais pedido', cheap: 'Barato e útil' };

  // The rates: turn normal prices into dollars and pesos for whoever reads in English or Spanish.
  const rateText = (currency) => rates[currency].toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  const rateInput = (currency) => $(`[data-rate="${currency}"]`);
  const sameRates = () => ['USD', 'MXN'].every((c) => rateInput(c).value.trim() === rateText(c));
  function renderRate() { for (const c of ['USD', 'MXN']) rateInput(c).value = rateText(c); $('[data-rate-save]').disabled = true; }
  $('[data-rate-form]').addEventListener('input', () => { $('[data-rate-save]').disabled = sameRates(); });
  $('[data-rate-form]').addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('[data-rate-save]'), async () => {
      try {
        const s = await api('/api/admin/settings', { method: 'PUT', body: { usd_rate: rateInput('USD').value, mxn_rate: rateInput('MXN').value } });
        rates = { USD: s.usd_rate, MXN: s.mxn_rate };
        renderRate();
        await loadCatalog();
        toast('Cotação salva. Os preços em dólar e em peso já estão atualizados.');
      } catch (err) { toast(err.message); }
    }).then(() => { $('[data-rate-save]').disabled = sameRates(); });
  });

  async function loadCatalog() {
    catalog = await api('/api/admin/catalog');
    renderCatalog();
  }
  const framed = (img, focus) => { Look.frame(img, focus); return img; };
  function renderCatalog() {
    $('[data-catalog]').replaceChildren(...catalog.map((item, idx) => h('li', { className: 'card good', dataset: { id: item.id } },
      h('button', { className: 'good__open', type: 'button', 'aria-label': `Editar ${item.title}`, onclick: () => editItem(item) },
        h('span', { className: 'good__photo' }, item.image ? framed(h('img', { src: item.image, alt: '', loading: 'lazy' }), item.focus) : icon('gift')),
        item.tag ? h('span', { className: 'pill' }, TAG_LABEL[item.tag] || item.tag) : null,
        h('span', { className: 'good__text' },
          h('b', { textContent: item.title }),
          h('span', { className: 'good__price' }, brl(Math.round(item.price * 100)), h('small', { textContent: `${inMoney(item.price_usd * 100, 'USD')} · ${inMoney(item.price_mxn * 100, 'MXN')}` })),
          h('span', { className: 'good__meta', textContent: [item.repeatable ? 'Em cotas' : '', GiftTranslate.missing(item).length ? 'Falta traduzir' : '', item.special_prices ? plural(item.special_prices, 'preço próprio', 'preços próprios') : ''].filter(Boolean).join(' · ') }))),
      h('div', { className: 'good__foot' }, h('span', { textContent: `${idx + 1}º da lista` }),
        h('button', { className: 'icon-btn', type: 'button', title: 'Mostrar antes', 'aria-label': `Mostrar ${item.title} antes`, disabled: idx === 0, onclick: () => move(idx, -1) }, icon('chevron-left')),
        h('button', { className: 'icon-btn', type: 'button', title: 'Mostrar depois', 'aria-label': `Mostrar ${item.title} depois`, disabled: idx === catalog.length - 1, onclick: () => move(idx, 1) }, icon('chevron-right'))))));
    $('[data-catalog-empty]').hidden = catalog.length > 0;
    const untranslated = catalog.filter((i) => GiftTranslate.missing(i).length).length;
    $('[data-translate-bar]').hidden = !untranslated;
    $('[data-translate-title]').textContent = untranslated === 1 ? 'Falta traduzir 1 presente' : `Falta traduzir ${untranslated} presentes`;
    $('[data-catalog-sub]').textContent = `${plural(catalog.length, 'presente', 'presentes')}. Toque em um para editar.`;
    $('[data-count="catalog"]').textContent = catalog.length || '';
  }
  // Gifts from before translations, or saved while the translator was out of reach.
  $('[data-translate-all]').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const todo = catalog.filter((i) => GiftTranslate.missing(i).length);
    let left = 0;
    try {
      for (const item of todo) {
        const { failed, ...text } = await GiftTranslate.complete({ title: item.titles[item.lang] || item.title, description: item.descriptions[item.lang] || '', lang: null }, { was: item });
        await api(`/api/admin/catalog/${item.id}`, { method: 'PATCH', body: text });
        if (failed) { left = 1; break; }
      }
      await loadCatalog();
      toast(left ? 'O tradutor não respondeu a tudo. O limite dele é por dia: tente de novo mais tarde.' : 'Tudo traduzido');
    } catch (err) { toast(err.message); }
  }));
  async function move(idx, delta) {
    const { id } = catalog[idx];
    const ids = catalog.map((i) => i.id);
    [ids[idx], ids[idx + delta]] = [ids[idx + delta], ids[idx]];
    try {
      catalog = await api('/api/admin/catalog/order', { method: 'PUT', body: { ids } });
      renderCatalog();
      const btns = $$(`[data-catalog] [data-id="${id}"] .icon-btn`);
      const next = btns[delta < 0 ? 0 : 1];
      (next?.disabled ? btns[delta < 0 ? 1 : 0] : next)?.focus({ preventScroll: true });
    } catch (err) { toast(err.message); }
  }

  const itemDialog = $('[data-item-dialog]');
  const itemForm = $('[data-item-form]');
  let editingItem = null;
  const WRITTEN_IN = { pt: 'português', en: 'inglês', es: 'espanhol' };
  let photo = { data: null, remove: false, focus: null };
  function showPhoto(src) {
    const img = $('[data-item-preview]');
    img.hidden = !src;
    Look.frame(img, photo.focus);
    $('[data-item-frame]').hidden = !src;
    if (src) img.src = src; else img.removeAttribute('src');
    $('[data-item-nophoto]').hidden = Boolean(src);
    $('[data-item-change]').hidden = !src;
    $('[data-item-remove-photo]').hidden = !src;
  }
  function editItem(item) {
    editingItem = item;
    photo = { data: null, remove: false, focus: item?.focus || null };
    itemForm.reset();
    const f = itemForm.elements;
    $('[data-item-heading]').textContent = item ? 'Editar presente' : 'Novo presente';
    $('[data-item-delete]').hidden = !item;
    $('[data-item-error]').textContent = '';
    if (item) {
      f.title.value = item.titles[item.lang] || item.title;
      f.desc.value = item.descriptions[item.lang] || '';
      f.price.value = item.price;
      f.tag.value = item.tag || '';
      f.repeatable.checked = item.repeatable;
    }
    // The two translations, to read over and correct; a new gift has none yet.
    for (const lang of GiftTranslate.LANGS) {
      $(`[data-tr="${lang}"]`, itemForm).hidden = !item || lang === item.lang;
      f[`title_${lang}`].value = item?.titles[lang] || '';
      f[`desc_${lang}`].value = item?.descriptions[lang] || '';
    }
    f.lang.options[0].textContent = item ? `Descobrir sozinho (${WRITTEN_IN[item.lang]})` : 'Descobrir sozinho';
    $('[data-item-langs-hint]').textContent = item
      ? 'Dá para corrigir as traduções aqui. Se você mudar o nome ou a descrição lá em cima, eles são traduzidos de novo.'
      : 'Só escolha se quiser garantir. As traduções aparecem aqui depois de salvar.';
    $('[data-item-langs]').open = false;
    showPhoto(item?.image || null);
    openSheet(itemDialog, item ? null : f.title);
  }
  $$('[data-add-item]').forEach((b) => b.addEventListener('click', () => editItem(null)));
  $('[data-item-file]').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = await shrink(file);
      const pic = new Image();
      pic.src = data;
      await pic.decode();
      // a photo that already has the list's shape (4 by 5) shows whole: nothing to choose
      const whole = Math.abs(pic.naturalWidth / pic.naturalHeight - 0.8) < 0.03;
      const focus = whole ? null : await askFrame({ src: data, kind: 'gift' });
      if (whole || focus) {
        photo = { data, remove: false, focus };
        itemDialog._touched = true;
        showPhoto(data);
      }
    } catch { $('[data-item-error]').textContent = 'Não consegui abrir essa foto. Tente JPG ou PNG.'; }
    e.target.value = '';
  });
  $('[data-item-frame]').addEventListener('click', async () => {
    const focus = await askFrame({ src: $('[data-item-preview]').src, focus: photo.focus, kind: 'gift' });
    if (!focus) return;
    photo.focus = focus;
    itemDialog._touched = true;
    Look.frame($('[data-item-preview]'), focus);
  });
  $('[data-item-remove-photo]').addEventListener('click', () => { photo = { data: null, remove: true, focus: null }; itemDialog._touched = true; showPhoto(null); });
  $('[data-item-delete]').addEventListener('click', async () => {
    const item = editingItem;
    if (!(await ask({ title: `Tirar “${item.title}” da lista?`, text: `${item.special_prices ? 'Os preços próprios dele nos convites também saem. ' : ''}Não dá para desfazer.`, yes: 'Tirar da lista', no: 'Manter', danger: true }))) return;
    try {
      await api(`/api/admin/catalog/${item.id}`, { method: 'DELETE' });
      itemDialog.close();
      toast('Presente fora da lista');
      await loadCatalog();
    } catch (err) { $('[data-item-error]').textContent = err.message; }
  });
  itemForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = itemForm.elements;
    const item = editingItem;
    // A translation counts as the couple's own only when they changed it here.
    const typed = { title: {}, description: {} };
    for (const lang of GiftTranslate.LANGS) {
      if (!item || lang === item.lang) continue;
      if (f[`title_${lang}`].value !== (item.titles[lang] || '')) typed.title[lang] = f[`title_${lang}`].value;
      if (f[`desc_${lang}`].value !== (item.descriptions[lang] || '')) typed.description[lang] = f[`desc_${lang}`].value;
    }
    const draft = { title: f.title.value, description: f.desc.value, lang: f.lang.value || null };
    const body = {
      price: f.price.value,
      tag: f.tag.value,
      repeatable: f.repeatable.checked,
      ...(photo.data && { image_data: photo.data }),
      ...(photo.remove ? { remove_image: true } : { image_focus: photo.focus }),
    };
    busy($('[data-item-save]'), async () => {
      try {
        $('[data-item-save]').textContent = 'Salvando…';
        const { failed, ...text } = await GiftTranslate.complete(draft, { was: item, typed });
        const saved = await api(item ? `/api/admin/catalog/${item.id}` : '/api/admin/catalog', { method: item ? 'PATCH' : 'POST', body: { ...body, ...text } });
        itemDialog.close();
        const done = item ? 'Presente salvo' : 'Presente na lista';
        const others = GiftTranslate.LANGS.filter((l) => l !== saved.lang).map((l) => WRITTEN_IN[l]).join(' e ');
        const rewritten = !item || item.lang !== saved.lang || item.titles[item.lang] !== saved.titles[saved.lang] || item.descriptions[item.lang] !== saved.descriptions[saved.lang];
        toast(failed ? `${done}, mas a tradução não saiu agora. Dá para tentar de novo na lista.` : rewritten ? `${done}: escrito em ${WRITTEN_IN[saved.lang]}, traduzido para ${others}` : done);
        await loadCatalog();
      } catch (err) { $('[data-item-error]').textContent = err.message; } finally { $('[data-item-save]').textContent = 'Salvar'; }
    });
  });

  // Shrink the photo in the browser (JPEG) so it uploads fast from a phone.
  async function shrink(file, max = 1000, maxChars = 1_400_000) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let out = '';
    for (const q of [0.84, 0.74, 0.62, 0.5]) { out = canvas.toDataURL('image/jpeg', q); if (out.length * 0.75 <= maxChars) break; }
    return out;
  }

  /* ---------------- the site: texts, photos, order, music, details ---------------- */
  /* icons: image-plus chevron-right triangle-alert reply eye eye-off link tag calendar-days gift heart house image mail-open sticky-note circle-check map-pin music send bell pix whatsapp user-plus credit-card banknote check x lock pause play */
  const TEXT_GROUPS = [
    ['Abertura do convite', 'mail-open', [
      ['open.line', 'Frase abaixo dos nomes · envelope e postal'], ['open.fitaLine', 'Frase abaixo dos nomes · fita']]],
    ['Capa', 'house', [['hero.lead', 'Frase abaixo dos nomes'], ['hero.where', 'Linha da cerimônia'], ['giftpage.lead', 'Frase da página /presentes']]],
    ['Carta', 'sticky-note', [['letter.title', 'Título'], ['letter.p1', 'Primeiro parágrafo'], ['letter.p2', 'Segundo parágrafo'], ['letter.p2Public', 'Segundo parágrafo no site aberto, para quem não tem convite'], ['letter.p3', 'Terceiro parágrafo']]],
    ['Legendas das fotos', 'image', [['photo.cap1', 'Foto da esquerda'], ['photo.cap2', 'Foto da direita']]],
    ['O grande dia', 'calendar-days', [['day.ceremony', 'Cerimônia'], ['day.reception', 'Recepção'], ['day.dress', 'Traje'], ['day.travelTag', 'Como chegar · etiqueta (ex.: 35 km)'], ['day.travelTitle', 'Como chegar · título'], ['day.travelText', 'Como chegar · texto']]],
    ['Presentes', 'gift', [['gifts.title', 'Título'], ['gifts.lead', 'Texto'], ['simple.title', 'Título de “só contribuição”'], ['simple.text', 'Texto de “só contribuição”']]],
    ['Resposta e fim da página', 'heart', [['nudge.ask', 'Pergunta dos gatinhos no canto'], ['open.question', 'Pergunta para famílias'], ['open.yes', 'Botão de quem vai'], ['open.no', 'Botão de quem não vai'], ['open.doneNoText', 'Depois que alguém diz que não vai'], ['rsvp.yesTitle', 'Título de quem confirmou'], ['rsvp.noText', 'Texto de quem não vai'], ['footer.title', 'Despedida'], ['footer.text', 'Texto da despedida']]],
  ];
  const PHOTO_GROUPS = [
    ['Capa', [['hero1', 'Primeira foto', '/img/site/hero.jpg'], ['hero2', 'Segunda foto', '/img/site/story-2.jpg'], ['hero3', 'Terceira foto', '/img/site/rings.jpg'], ['hero4', 'Quarta foto', '/img/site/story-3.jpg']]],
    ['Carta', [['story1', 'Foto da esquerda', '/img/site/story-1.jpg', 'photo.cap1'], ['story2', 'Foto da direita', '/img/site/story-2.jpg', 'photo.cap2']]],
    ['O grande dia', [['ceremony', 'Cerimônia', '/img/site/ceremony.jpg'], ['reception', 'Recepção', '/img/site/reception.jpg'], ['dress', 'Traje', '/img/site/toast.jpg'], ['travel', 'Como chegar', '/img/gifts/passagens.jpg']]],
    ['Outras', [['mexico', 'Presentes, México', '/img/site/mexico.jpg'], ['postal', 'Abertura postal', '/img/site/hero.jpg'], ['thanks', 'Página de obrigado', '/img/site/thanks.jpg']]],
  ];
  const SECTION_INFO = {
    letter: { name: 'Carta', ico: 'sticky-note', text: 'A carta com as duas fotos' },
    day: { name: 'O grande dia', ico: 'calendar-days', text: 'Cerimônia, recepção, traje e como chegar' },
    gifts: { name: 'Presentes', ico: 'gift', text: 'A lista ou a contribuição' },
    rsvp: { name: 'Confirmar presença', ico: 'circle-check', text: 'Só aparece para quem tem convite' },
  };
  let site = null; // saved on the server
  let draft = null; // what the couple is typing (texts, order, hidden, info)
  let textLang = 'pt';
  let siteTab = 'texts';
  const defaultText = (lang, key) => window.I18N[lang]?.[key] ?? window.I18N.pt[key] ?? '';
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const editable = (s) => ({ texts: { pt: {}, en: {}, es: {}, ...clone(s.texts || {}) }, order: [...s.order], hidden: [...s.hidden], colors: { ...s.colors }, texture: s.texture || '', liner: s.liner || '', veil: s.veil ?? Look.VEIL.opening, page: { ...s.page, colors: { ...s.page.colors }, veil: s.page.veil ?? Look.VEIL.page }, fonts: { ...s.fonts }, share: shareValues(s.share), info: infoValues(s) });

  function infoValues(s) {
    const base = clone(cfg); // config.js already carries the saved details
    for (const [k, v] of Object.entries(s.info || {})) base[k] = v && typeof v === 'object' ? { ...base[k], ...v } : v;
    return {
      couple: base.couple, date: base.date, rsvpDeadline: base.rsvpDeadline, cityShort: base.cityShort,
      ceremony: base.ceremony, party: base.party, dressCode: base.dressCode, whatsapp: base.whatsapp,
    };
  }
  // the same choices in another order are not a change
  const inOrder = (x) => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
  const isDirty = () => Boolean(site && draft) && inOrder(draft) !== inOrder(editable(site));
  // Edits stay while you look at other sections; the bar shows only where they are.
  function checkDirty() { $('[data-save-bar]').hidden = currentTab !== 'site' || !isDirty(); }
  addEventListener('beforeunload', (e) => { if (isDirty()) e.preventDefault(); });

  async function loadSite() {
    // Coming back after being signed out elsewhere: what was typed and not yet saved stays, part by
    // part, on top of what is saved now (so what the other one saved meanwhile is not put back).
    const before = site && isDirty() ? editable(site) : null;
    const typed = draft;
    site = await api('/api/admin/site');
    draft = editable(site);
    if (before) for (const part of Object.keys(typed)) if (inOrder(typed[part]) !== inOrder(before[part])) draft[part] = typed[part];
    renderSite();
  }
  function renderSite() {
    renderTexts(); renderPhotos(); renderOutfits(); renderOrder(); renderMusic(); renderInfo(); renderHero(); renderLook(); renderShareEditor();
    checkDirty();
  }
  function renderHero() { $$('[data-hero-photo]').forEach((img) => { img.src = site.photos.hero1 || '/img/site/hero.jpg'; Look.frame(img, site.focus.hero1 || startOf('hero1')); }); }

  function openSiteTab(key) {
    const changed = key !== siteTab;
    siteTab = key;
    $$('[data-site-tab]').forEach((t) => {
      const on = t.dataset.siteTab === key;
      if (on) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current');
      if (on) t.parentElement.scrollTo({ left: t.offsetLeft - 80, behavior: reduced ? 'auto' : 'smooth' });
    });
    $$('[data-site-panel]').forEach((p) => {
      p.hidden = p.dataset.sitePanel !== key;
      p.classList.toggle('is-entering', !p.hidden && !reduced);
    });
    if (changed) window.scrollTo(0, Math.min(scrollY, $('.studio').offsetTop - 80));
    if (key === 'texts') fitAll();
    if (draft) renderLook();
    updatePreview();
  }

  /* live preview (wide screens): the real site as a guest sees it */
  const roomForPreview = matchMedia('(min-width: 1360px)');
  function updatePreview(force = false) {
    if (currentTab === 'site' && siteTab === 'look') { showLookPreview(); renderFonts(); }
    if (currentTab !== 'site' || !roomForPreview.matches || !site) return; // before the data arrives the chosen opening is not known
    const frame = $('[data-preview-frame]');
    const url = siteTab === 'look' ? lookUrl(textLang) : ['opening', 'music', 'share'].includes(siteTab) ? `/conceitos/${defaultOpening}?embed&lang=${textLang}` : `/?preview&embed&lang=${textLang}`;
    if (force && frame.dataset.url === url) { frame.src = url; return; } // it may have gone on to the site
    if (frame.dataset.url !== url) { frame.dataset.url = url; frame.src = url; }
  }
  roomForPreview.addEventListener('change', () => updatePreview());
  $('[data-preview-reload]').addEventListener('click', (e) => {
    const b = e.currentTarget;
    b.classList.add('is-spinning');
    setTimeout(() => b.classList.remove('is-spinning'), 700);
    updatePreview(true);
  });

  /* texts: each field shows the text as it is now; typing keeps it as the couple's own version */
  const setText = (key, value) => {
    const texts = draft.texts[textLang];
    if (!value.trim() || value.trim() === defaultText(textLang, key)) delete texts[key]; else texts[key] = value;
    checkDirty();
  };
  function fit(area) { area.style.height = 'auto'; area.style.height = `${area.scrollHeight + 2}px`; }
  function fitAll() { requestAnimationFrame(() => $$('[data-text-groups] details[open] textarea').forEach(fit)); }
  function textField(key, label) {
    const id = `t-${key}`;
    const area = h('textarea', { id, rows: 1, maxLength: 1500, value: draft.texts[textLang][key] ?? defaultText(textLang, key) });
    const mark = () => field.classList.toggle('is-own', key in draft.texts[textLang]);
    const undo = h('button', { className: 'undo', type: 'button', 'aria-label': `Voltar “${label}” ao texto original`, onclick: () => { area.value = defaultText(textLang, key); setText(key, ''); fit(area); mark(); area.focus(); } }, icon('undo-2'), 'Texto original');
    const field = h('div', { className: 'field text-field' }, h('div', { className: 'text-field__label' }, h('label', { htmlFor: id, style: 'font-weight:500;font-size:14px', textContent: label }), undo), area);
    area.addEventListener('input', () => { setText(key, area.value); fit(area); mark(); });
    mark();
    return field;
  }
  function renderTexts() {
    const box = $('[data-text-groups]');
    const first = !box.children.length;
    const open = new Set($$('details[open]', box).map((d) => d.dataset.group));
    box.replaceChildren(...TEXT_GROUPS.map(([title, ico, keys], i) => {
      const own = keys.filter(([key]) => key in draft.texts[textLang]).length;
      const d = h('details', { className: 'fold', dataset: { group: title }, open: first ? i === 0 : open.has(title) },
        h('summary', {}, icon(ico), h('span', { textContent: title }), h('small', { textContent: own ? plural(own, 'mudado', 'mudados') : '' }), icon('chevron-down', 'chev')),
        h('div', { className: 'fold__body' }, keys.map(([key, label]) => textField(key, label))));
      d.addEventListener('toggle', () => { if (d.open) $$('textarea', d).forEach(fit); });
      return d;
    }));
    fitAll();
  }
  $$('[data-text-lang]').forEach((b) => b.addEventListener('click', () => {
    textLang = b.dataset.textLang;
    $$('[data-text-lang]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderTexts();
    updatePreview();
  }));

  /* the part of a photo that shows: a box over the whole photo, as when choosing a profile picture. The
     site keeps the box in view on every screen (Look.seen), and the same frames are shown under it, so
     what they see is what guests get. A background fills the screen: there the photo itself is dragged. */
  /* "mexico" is quoted: the icon build reads unquoted ones ending in "ico" */
  const PHONE = 'Celular', TABLET = 'Tablet', COMPUTER = 'Computador';
  const FRAMES = { // [where, width / height, how big here, what covers its lower edge in %]
    hero: [[PHONE, 1.09, 1, 8], [TABLET, 1.75, 0.72, 7], [COMPUTER, 0.86, 1]],
    portrait: [['Na carta', 0.8, 1]],
    day: [[PHONE, 16 / 9, 1], [COMPUTER, 1.15, 0.72]],
    mexico: [['Na lista', 0.8, 1], ['Só contribuição', 4 / 3, 0.62]],
    postal: [['No postal', 0.72, 1]],
    thanks: [[PHONE, 4 / 3, 1], [COMPUTER, 0.86, 0.8]],
    back: [[PHONE, 0.5, 1], [COMPUTER, 1.6, 0.6]],
    gift: [['Na lista de presentes', 0.8, 1]],
  };
  const FRAME_OF = { hero1: 'hero', hero2: 'hero', hero3: 'hero', hero4: 'hero', story1: 'portrait', story2: 'portrait', ceremony: 'day', reception: 'day', dress: 'day', travel: 'day', 'mexico': 'mexico', postal: 'postal', thanks: 'thanks', pageBack: 'back', openingBack: 'back' };
  const MIDDLE = { x: 50, y: 50, z: 1 };
  const startOf = (slot) => ({ ...MIDDLE, ...({ hero1: { y: 75 }, postal: { y: 100 } }[slot]) }); // as in styles.css and postal.html
  async function askFrame({ src, focus, start = MIDDLE, kind }) {
    const pic = new Image();
    pic.src = src;
    try { await pic.decode(); } catch { throw new Error('Não consegui abrir essa foto. Tente JPG ou PNG.'); }
    if (kind !== 'back') return askBox({ src, pic, focus, start, kind });
    const d = $('[data-frame]');
    $('[data-cut]').hidden = true;
    $('[data-frame-hint]').textContent = 'Arraste a foto até aparecer o que vocês querem.';
    const now = { ...(focus || start) };
    const imgs = [];
    const paint = () => imgs.forEach((img) => Look.frame(img, now));
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    // how many pixels of the photo are left over in this frame, across and down
    const spare = (box) => {
      const s = Math.max(box.clientWidth / pic.naturalWidth, box.clientHeight / pic.naturalHeight) * now.z;
      return [pic.naturalWidth * s - box.clientWidth, pic.naturalHeight * s - box.clientHeight];
    };
    const moveBy = (box, dx, dy) => {
      const [w, h1] = spare(box);
      if (w > 1) now.x = clamp(now.x - (dx / w) * 100, 0, 100);
      if (h1 > 1) now.y = clamp(now.y - (dy / h1) * 100, 0, 100);
      paint();
    };
    const frame = ([label, ratio, size, foot]) => {
      const img = h('img', { src, alt: '', draggable: false });
      imgs.push(img);
      const box = h('div', { className: 'frame__box', tabIndex: 0, role: 'group', 'aria-label': `${label}: arraste a foto ou use as setas do teclado`, style: `aspect-ratio:${ratio}` }, img, foot ? h('i', { style: `height:${foot}%`, 'aria-hidden': 'true' }) : null);
      let was = null;
      box.addEventListener('pointerdown', (e) => { if (!e.isPrimary) return; box.setPointerCapture(e.pointerId); was = e; });
      box.addEventListener('pointermove', (e) => { if (!was || !e.isPrimary) return; moveBy(box, e.clientX - was.clientX, e.clientY - was.clientY); was = e; });
      for (const type of ['pointerup', 'pointercancel']) box.addEventListener(type, () => { was = null; });
      box.addEventListener('keydown', (e) => {
        const step = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
        if (step) { e.preventDefault(); moveBy(box, ...step); }
      });
      return h('figure', { style: `flex:${ratio * size} 1 0` }, box, h('figcaption', { textContent: label }));
    };
    const list = FRAMES[kind];
    const box = $('[data-frames]');
    box.style.maxWidth = `calc(46svh * ${list.reduce((sum, [, ratio, size]) => sum + ratio * size, 0)})`;
    box.replaceChildren(...list.map(frame));
    $('[data-frame-reset]').onclick = () => { Object.assign(now, start); paint(); };
    paint();
    d.showModal();
    return new Promise((resolve) => {
      let answer = null;
      $('[data-frame-yes]').onclick = () => { answer = { x: Math.round(now.x * 10) / 10, y: Math.round(now.y * 10) / 10, z: 1 }; d.close(); };
      $('[data-frame-no]').onclick = () => d.close();
      d.onclose = () => { box.replaceChildren(); resolve(answer); };
    });
  }
  // The box over the whole photo. It moves with a finger, the mouse or the arrows; the corners, two
  // fingers, the wheel or + and − change its size.
  function askBox({ src, pic, focus, start, kind }) {
    const d = $('[data-frame]');
    const area = $('[data-cut]');
    const box = $('[data-cut-box]');
    const list = FRAMES[kind];
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const { naturalWidth: pw, naturalHeight: ph } = pic;
    // what shows today in the first frame, a little inside of it
    const today = ({ x, y, z }) => {
      const s = Math.max(list[0][1] / pw, 1 / ph) * z;
      const [w, h1] = [(list[0][1] / s / pw) * 100, (1 / s / ph) * 100];
      const inside = 0.92;
      return { x: ((100 - w) * x) / 100 + (w * (1 - inside)) / 2, y: ((100 - h1) * y) / 100 + (h1 * (1 - inside)) / 2, w: w * inside, h: h1 * inside };
    };
    const first = today(start);
    const now = { ...(!focus ? first : focus.w === undefined ? today(focus) : focus) };
    const shots = list.map(([label, ratio, size, foot]) => {
      const img = h('img', { src, alt: '', draggable: false });
      const shot = h('div', { className: 'frame__box frame__box--see', style: `aspect-ratio:${ratio}${foot ? `;--covered:${foot}%` : ''}` }, img, foot ? h('i', { style: `height:${foot}%`, 'aria-hidden': 'true' }) : null);
      return [img, h('figure', { style: `flex:${ratio * size} 1 0` }, shot, h('figcaption', { textContent: label }))];
    });
    const paint = () => {
      Object.assign(box.style, { left: `${now.x}%`, top: `${now.y}%`, width: `${now.w}%`, height: `${now.h}%` });
      shots.forEach(([img]) => Look.frame(img, { ...now }));
    };
    const LEAST = 12;
    const moveBy = (dx, dy) => { now.x = clamp(now.x + dx, 0, 100 - now.w); now.y = clamp(now.y + dy, 0, 100 - now.h); paint(); };
    const growBy = (k) => { // around its middle, with the same shape
      const by = clamp(k, LEAST / Math.min(now.w, now.h), Math.min(100 / now.w, 100 / now.h));
      const [w, h1] = [now.w * by, now.h * by];
      now.x = clamp(now.x + (now.w - w) / 2, 0, 100 - w); now.y = clamp(now.y + (now.h - h1) / 2, 0, 100 - h1);
      now.w = w; now.h = h1;
      paint();
    };
    const pull = (corner, dx, dy) => {
      const [right, low] = [now.x + now.w, now.y + now.h];
      if (corner.includes('w')) { now.x = clamp(now.x + dx, 0, right - LEAST); now.w = right - now.x; } else now.w = clamp(now.w + dx, LEAST, 100 - now.x);
      if (corner.includes('n')) { now.y = clamp(now.y + dy, 0, low - LEAST); now.h = low - now.y; } else now.h = clamp(now.h + dy, LEAST, 100 - now.y);
      paint();
    };
    const down = new Map();
    let corner = '';
    const gap = () => { const [a, b] = [...down.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    area.onpointerdown = (e) => {
      e.preventDefault();
      box.focus({ preventScroll: true });
      area.setPointerCapture(e.pointerId);
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (down.size > 1) { corner = ''; return; }
      corner = e.target.dataset.corner || '';
      if (corner || box.contains(e.target)) return;
      const r = area.getBoundingClientRect(); // outside of it: it comes to the finger
      moveBy(((e.clientX - r.left) / r.width) * 100 - now.x - now.w / 2, ((e.clientY - r.top) / r.height) * 100 - now.y - now.h / 2);
    };
    area.onpointermove = (e) => {
      const was = down.get(e.pointerId);
      if (!was) return;
      const before = down.size === 2 && gap();
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (before) { growBy(gap() / before); return; }
      if (down.size > 1) return;
      const by = [((e.clientX - was.x) / area.clientWidth) * 100, ((e.clientY - was.y) / area.clientHeight) * 100];
      if (corner) pull(corner, ...by); else moveBy(...by);
    };
    area.onpointerup = area.onpointercancel = (e) => down.delete(e.pointerId);
    area.onwheel = (e) => { e.preventDefault(); growBy(e.deltaY < 0 ? 1.05 : 0.95); };
    box.onkeydown = (e) => {
      const step = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }[e.key];
      const size = { '+': 1.05, '=': 1.05, '-': 0.95 }[e.key];
      if (!step && !size) return;
      e.preventDefault();
      if (step) moveBy(...step); else growBy(size);
    };
    box.setAttribute('aria-label', 'Parte que aparece: use as setas para mover, + e − para mudar o tamanho');
    $('[data-frame-hint]').textContent = 'Deixe os rostos, ou o mais importante, dentro da moldura: é o que aparece em qualquer tela. Puxe os cantos para mudar o tamanho.';
    $('[data-cut-photo]').src = src;
    area.hidden = false;
    const frames = $('[data-frames]');
    frames.style.maxWidth = `calc(19svh * ${list.reduce((sum, [, ratio, size]) => sum + ratio * size, 0)})`;
    frames.replaceChildren(...shots.map(([, figure]) => figure));
    $('[data-frame-reset]').onclick = () => { Object.assign(now, first); paint(); };
    paint();
    d.showModal();
    paint();
    box.focus({ preventScroll: true });
    return new Promise((resolve) => {
      let answer = null;
      const tenth = (n) => Math.round(n * 10) / 10;
      $('[data-frame-yes]').onclick = () => {
        const [x, y] = [tenth(now.x), tenth(now.y)];
        answer = { x, y, w: Math.min(tenth(now.w), tenth(100 - x)), h: Math.min(tenth(now.h), tenth(100 - y)) };
        d.close();
      };
      $('[data-frame-no]').onclick = () => d.close();
      d.onclose = () => { frames.replaceChildren(); area.hidden = true; $('[data-cut-photo]').removeAttribute('src'); down.clear(); resolve(answer); };
    });
  }
  // The same for a file that was just picked: null when they gave up on it.
  async function askFrameFile(file, options) {
    const src = URL.createObjectURL(file);
    try { return await askFrame({ src, ...options }); } finally { URL.revokeObjectURL(src); }
  }

  /* photos: saved as soon as they are picked */
  function photoCard([slot, label, original, caption]) {
    const own = site.photos[slot];
    const input = h('input', { type: 'file', accept: 'image/*', className: 'sr-only', 'aria-label': `Trocar a foto: ${label}` });
    const img = h('img', { src: own || original, alt: '', loading: 'lazy' });
    Look.frame(img, site.focus[slot] || startOf(slot));
    const card = h('li', { className: 'card shot' },
      h('label', { className: 'shot__frame' }, input, img, h('span', { className: 'shot__change' }, icon('upload'), 'Trocar')),
      h('button', { className: 'shot__change shot__adjust', type: 'button', 'aria-label': `Escolher a parte que aparece: ${label}`, onclick: () => reframe(slot, own || original, card) }, icon('crop'), 'Ajustar'),
      h('div', { className: 'shot__foot' }, h('span', { textContent: label }),
        own ? h('button', { className: 'undo', type: 'button', 'aria-label': `Voltar ${label} à foto de exemplo`, onclick: () => changePhoto(slot, null, card) }, icon('undo-2'), 'Desfazer') : null));
    if (caption) {
      card.append(h('label', { className: 'field shot__caption' }, h('span', { textContent: 'Legenda' }),
        h('input', { value: draft.texts.pt[caption] ?? defaultText('pt', caption), maxLength: 80, oninput: (e) => {
          const v = e.target.value;
          for (const l of ['pt', 'en', 'es']) { if (!v.trim() || v.trim() === defaultText(l, caption)) delete draft.texts[l][caption]; else draft.texts[l][caption] = v; }
          renderTexts();
          checkDirty();
        } })));
    }
    input.addEventListener('change', () => { if (input.files[0]) changePhoto(slot, input.files[0], card); });
    return card;
  }
  function renderPhotos() {
    $('[data-photos]').replaceChildren(...PHOTO_GROUPS.flatMap(([title, slots]) => [h('h3', { className: 'shots-title', textContent: title }), h('ul', { className: 'shots' }, slots.map(photoCard))]));
  }
  // Ideas of what to wear, behind the dress card: saved at once, like the other photos.
  function renderOutfits() {
    const list = site.outfits;
    const input = h('input', { type: 'file', accept: 'image/*', multiple: true, className: 'sr-only', 'aria-label': 'Adicionar fotos de looks' });
    const add = h('li', { className: 'card shot shot--add' }, h('label', { className: 'shot__frame' }, input, icon('plus'), h('span', { textContent: 'Adicionar fotos' })));
    input.addEventListener('change', () => { if (input.files.length) addOutfits([...input.files], add); });
    $('[data-outfits]').replaceChildren(...list.map((src, i) => {
      const n = i + 1;
      const act = (body, done) => changeOutfits(() => api('/api/admin/site/outfits', { method: 'PUT', body: { src, ...body } }), card, done);
      const card = h('li', { className: 'card shot shot--look' },
        h('div', { className: 'shot__frame' }, h('img', { src: src.replace(/^(\/img\/traje\/\d+)\.webp$/, '$1-p.webp'), alt: `Ideia ${n}`, loading: 'lazy' })),
        h('div', { className: 'shot__foot' },
          h('button', { className: 'icon-btn icon-btn--sm', type: 'button', title: 'Mostrar antes', 'aria-label': `Mostrar a ideia ${n} antes`, disabled: i === 0, onclick: () => act({ move: -1 }) }, icon('chevron-left')),
          h('button', { className: 'icon-btn icon-btn--sm', type: 'button', title: 'Mostrar depois', 'aria-label': `Mostrar a ideia ${n} depois`, disabled: n === list.length, onclick: () => act({ move: 1 }) }, icon('chevron-right')),
          h('button', { className: 'icon-btn icon-btn--sm shot__out', type: 'button', title: 'Tirar', 'aria-label': `Tirar a ideia ${n}`, onclick: async () => { if (await ask({ title: 'Tirar esta foto?', text: 'Ela deixa de aparecer nas ideias de looks.', yes: 'Tirar', danger: true })) act({ remove: true }, 'Foto tirada das ideias'); } }, icon('trash-2'))));
      return card;
    }), add);
    $('[data-outfits-reset]').hidden = !site.outfitsChanged;
  }
  async function changeOutfits(send, card, done) {
    card?.classList.add('is-busy');
    try {
      const saved = await send();
      site = { ...site, outfits: saved.outfits, outfitsChanged: saved.outfitsChanged };
      if (done) toast(done);
    } catch (err) { toast(err.message); }
    renderOutfits();
    updatePreview(true);
  }
  const addOutfits = (files, card) => changeOutfits(async () => {
    let saved;
    for (const file of files) {
      let image_data;
      try { image_data = await shrink(file, 1800, 1_400_000); } catch { throw new Error(`Não consegui abrir ${file.name}. Tente JPG ou PNG.`); }
      saved = await api('/api/admin/site/outfits', { method: 'POST', body: { image_data } });
      site = { ...site, outfits: saved.outfits, outfitsChanged: saved.outfitsChanged }; // kept even if the next one fails
    }
    return saved;
  }, card, files.length > 1 ? `${files.length} fotos adicionadas` : 'Foto adicionada');
  $('[data-outfits-reset]').addEventListener('click', async () => {
    if (await ask({ title: 'Voltar às fotos originais?', text: 'As fotos de looks que vocês adicionaram são apagadas.', yes: 'Voltar', danger: true })) changeOutfits(() => api('/api/admin/site/outfits', { method: 'DELETE' }), null, 'Voltaram as fotos originais');
  });
  const askSlot = (slot) => ({ start: startOf(slot), kind: FRAME_OF[slot] });
  // The link's preview is cut from the cover photo, around the same part.
  async function followCover(source) {
    const auto = source
      ? await api('/api/admin/site/photo', { method: 'POST', body: { slot: 'shareAuto', image_data: cropPhoto(await createImageBitmap(source), site.focus.hero1 || startOf('hero1')) } })
      : await api('/api/admin/site/photo/shareAuto', { method: 'DELETE' });
    site = { ...site, photos: auto.photos };
  }
  async function reframe(slot, src, card) {
    try {
      const focus = await askFrame({ src, focus: site.focus[slot], ...askSlot(slot) });
      if (!focus) return;
      card?.classList.add('is-busy');
      site = { ...site, focus: (await api(`/api/admin/site/focus/${slot}`, { method: 'PUT', body: { focus } })).focus };
      if (slot === 'hero1' && site.photos.hero1) await followCover(await (await fetch(src)).blob());
      if (card) { renderPhotos(); renderHero(); renderShareEditor(); updatePreview(true); } else sendLook('top');
      toast('Pronto. A foto já aparece assim no site.');
    } catch (err) {
      card?.classList.remove('is-busy');
      toast(err.message);
    }
  }
  async function changePhoto(slot, file, card) {
    try {
      const focus = file && await askFrameFile(file, askSlot(slot));
      if (file && !focus) return;
      card.classList.add('is-busy');
      let image_data;
      if (file) { try { image_data = await shrink(file, 1800, 1_400_000); } catch { throw new Error('Não consegui abrir essa foto. Tente JPG ou PNG.'); } }
      const saved = file
        ? await api('/api/admin/site/photo', { method: 'POST', body: { slot, image_data, focus } })
        : await api(`/api/admin/site/photo/${slot}`, { method: 'DELETE' });
      site = { ...site, photos: saved.photos, focus: saved.focus };
      if (slot === 'hero1') await followCover(file);
      renderPhotos();
      renderHero();
      renderShareEditor();
      renderTodo();
      updatePreview(true);
      toast(file ? 'Foto trocada no site' : 'Voltou a foto de exemplo');
    } catch (err) {
      card.classList.remove('is-busy');
      toast(err.message);
    }
  }

  /* order: up/down, and a switch that hides a part of the site */
  function renderOrder() {
    const fixed = (name, ico, text) => h('li', { className: 'is-fixed' }, h('span', { className: 'ico' }, icon(ico)), h('div', { className: 'order__text' }, h('b', { textContent: name }), h('small', { textContent: text })), icon('lock'));
    const rows = draft.order.map((key, i) => {
      const { name, ico, text } = SECTION_INFO[key];
      const off = draft.hidden.includes(key);
      const shift = (d) => {
        const o = draft.order;
        [o[i], o[i + d]] = [o[i + d], o[i]];
        renderOrder(); checkDirty();
        const btns = $$(`[data-order] [data-key="${key}"] .icon-btn`);
        const next = btns[d < 0 ? 0 : 1];
        (next.disabled ? btns[d < 0 ? 1 : 0] : next).focus({ preventScroll: true });
      };
      return h('li', { className: off ? 'is-off' : '', dataset: { key } },
        h('span', { className: 'ico' }, icon(ico)),
        h('div', { className: 'order__text' }, h('b', { textContent: name }), h('small', { textContent: off ? 'Escondida' : text })),
        key === 'rsvp' ? null : h('label', { className: 'switch' },
          h('input', { type: 'checkbox', checked: !off, role: 'switch', 'aria-label': `Mostrar ${name} no site`, onchange: (e) => {
            draft.hidden = e.target.checked ? draft.hidden.filter((k) => k !== key) : [...draft.hidden, key];
            renderOrder(); checkDirty();
            $(`[data-order] [data-key="${key}"] input`).focus({ preventScroll: true });
          } }), h('i', { 'aria-hidden': 'true' })),
        h('span', { className: 'order__move' },
          h('button', { className: 'icon-btn', type: 'button', disabled: i === 0, 'aria-label': `Subir ${name}`, onclick: () => shift(-1) }, icon('chevron-up')),
          h('button', { className: 'icon-btn', type: 'button', disabled: i === draft.order.length - 1, 'aria-label': `Descer ${name}`, onclick: () => shift(1) }, icon('chevron-down'))));
    });
    $('[data-order]').replaceChildren(fixed('Capa', 'house', 'Nomes, data e as fotos que se alternam'), ...rows, fixed('Despedida', 'heart', 'O fim da página'));
  }

  /* the look: background, colours and fonts, of the site or of the opening, seen live in the preview */
  const { PALETTES, TEXTURES, LINERS, linerColors, linerCss, textureSrc, backdrop, keysFor, original, mix, contrast, inkOn, HEX } = window.OpeningColors;
  const { FONTS, SPOTS, ORIGINAL_FONTS, OWN_PHOTO, VEIL, fontOf } = Look;
  let lookScope = 'page';
  const onPage = () => lookScope === 'page';
  const look = () => (onPage() ? draft.page : draft); // both have { colors, texture, veil }
  const backSlot = () => (onPage() ? 'pageBack' : 'openingBack');
  const lookKeys = () => (onPage() ? Look.COLORS : keysFor(defaultOpening));
  const firstColor = (key) => (onPage() ? Look.COLORS.find((c) => c.key === key).original : original(defaultOpening, key));
  function colorNow(key) {
    const { colors, texture, veil } = look();
    if (colors[key]) return colors[key];
    if (key === 'linerInk') return linerColors(colors, draft.liner).ink;
    const { follows } = lookKeys().find((c) => c.key === key) || {};
    if (follows) return colorNow(follows);
    if (key === 'title') return colorNow('ink');
    if (key === 'button' && colors.accent) return inkOn(colors.accent);
    if (key === 'ink' && colors.paper) return inkOn(colors.paper);
    const back = key === 'ground' && backdrop(texture, { src: site.photos[backSlot()], tone: site.tones[backSlot()], veil });
    return back?.ground || firstColor(key);
  }
  $$('[data-look-scope]').forEach((b) => b.addEventListener('click', () => setScope(b.dataset.lookScope)));
  $('[data-look-opening]').addEventListener('click', () => setScope('opening'));
  function setScope(scope) {
    lookScope = scope;
    $$('[data-look-scope]').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.lookScope === scope)));
    renderLook();
    updatePreview();
  }

  /* background: the couple's photo, or one of ours */
  function photoInput(label) {
    const input = h('input', { type: 'file', accept: 'image/*', className: 'sr-only', 'aria-label': label });
    input.addEventListener('change', () => { const file = input.files[0]; input.value = ''; if (file) sendBackPhoto(file); });
    return input;
  }
  function renderTextures() {
    const now = look();
    const src = site.photos[backSlot()];
    const pick = (id, name, style) => h('button', { className: 'texture', type: 'button', 'aria-pressed': String(now.texture === id), dataset: { texture: id }, onclick: () => {
      now.texture = id;
      delete now.colors.ground; // a new background comes in its own colour
      changedLook('top');
      $(`[data-textures] [data-texture="${id}"]`).focus({ preventScroll: true });
    } }, h('i', { style, 'aria-hidden': 'true' }), h('span', { textContent: name }));
    // the envelope's own background is the linen
    const linen = !onPage() && defaultOpening === 'envelope';
    const list = TEXTURES.filter((x) => x.id !== 'linho' || !linen || now.texture === 'linho');
    $('[data-textures]').replaceChildren(
      pick('', 'Original', linen ? `background-image:url(${textureSrc('linho', true)})` : `background:${firstColor('ground')}`),
      src ? pick(OWN_PHOTO, 'Foto de vocês', `background-image:url(${src})`)
        : h('label', { className: 'texture texture--add' }, photoInput('Escolher uma foto para o fundo'), h('i', { 'aria-hidden': 'true' }, icon('image-plus')), h('span', { textContent: 'Sua foto' })),
      ...list.map((x) => pick(x.id, x.name, `background-image:url(${textureSrc(x.id, true)})`)));

    const box = $('[data-backdrop]');
    const own = now.texture === OWN_PHOTO;
    box.hidden = !own && !(onPage() && now.texture);
    box.replaceChildren(...[
      own && h('div', { className: 'photo-buttons' }, h('label', { className: 'btn btn--sm' }, photoInput('Trocar a foto do fundo'), icon('image'), 'Trocar foto'),
        h('button', { className: 'btn btn--sm', type: 'button', onclick: () => reframe(backSlot(), src) }, icon('crop'), 'Ajustar'),
        h('button', { className: 'btn btn--sm btn--danger', type: 'button', onclick: removeBackPhoto }, icon('trash-2'), 'Tirar')),
      own && h('label', { className: 'veil' }, h('span', { textContent: 'Suavizar a foto' }),
        h('input', { type: 'range', min: 0, max: 90, step: 5, value: now.veil, oninput: (e) => { now.veil = Number(e.target.value); sendLook('top'); checkDirty(); } }),
        h('small', { textContent: 'Mais suave, as letras aparecem melhor.' })),
      onPage() && h('label', { className: 'switch' }, h('span', {}, h('b', { textContent: 'Na página toda' }), h('small', { textContent: 'Também atrás da carta e dos presentes' })),
        h('input', { type: 'checkbox', role: 'switch', checked: now.cover, onchange: (e) => { now.cover = e.target.checked; renderColors(); sendLook('letter'); checkDirty(); } }), h('i', { 'aria-hidden': 'true' })),
    ].filter(Boolean));
  }
  // the photo's average colour: words over it are chosen dark or light by it
  async function toneOf(file) {
    const bitmap = await createImageBitmap(file);
    const cx = Object.assign(document.createElement('canvas'), { width: 24, height: 24 }).getContext('2d');
    cx.drawImage(bitmap, 0, 0, 24, 24);
    const { data } = cx.getImageData(0, 0, 24, 24);
    const sum = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += data[i + k];
    return `#${sum.map((v) => Math.round(v / 576).toString(16).padStart(2, '0')).join('')}`;
  }
  async function sendBackPhoto(file) {
    const slot = backSlot();
    const now = look();
    const box = $('[data-textures]');
    try {
      const focus = await askFrameFile(file, askSlot(slot));
      if (!focus) return;
      box.classList.add('is-busy');
      let image_data, tone;
      try { [image_data, tone] = await Promise.all([shrink(file, 1800, 1_400_000), toneOf(file)]); } catch { throw new Error('Não consegui abrir essa foto. Tente JPG ou PNG.'); }
      const saved = await api('/api/admin/site/photo', { method: 'POST', body: { slot, image_data, tone, focus } });
      const live = (slot === 'pageBack' ? site.page : site).texture === OWN_PHOTO;
      site = { ...site, photos: saved.photos, tones: saved.tones, focus: saved.focus };
      now.texture = OWN_PHOTO;
      delete now.colors.ground;
      changedLook('top');
      toast(live ? 'Foto do fundo trocada' : 'Foto no fundo. Salve para valer no site.');
    } catch (err) { toast(err.message); }
    box.classList.remove('is-busy');
  }
  async function removeBackPhoto() {
    const slot = backSlot();
    const now = look();
    if (!(await ask({ title: 'Tirar a foto do fundo?', text: 'O fundo volta a ser o original. Para usar a foto de novo, é só escolher outra vez.', yes: 'Tirar foto', no: 'Manter', danger: true }))) return;
    try {
      const saved = await api(`/api/admin/site/photo/${slot}`, { method: 'DELETE' });
      site = { ...site, photos: saved.photos, tones: saved.tones, focus: saved.focus, texture: saved.texture, page: saved.page };
      now.texture = '';
      changedLook('top');
      toast('Foto do fundo removida');
    } catch (err) { toast(err.message); }
  }

  /* the envelope's lining: a pattern and its colours */
  function renderLiner() {
    const box = $('[data-liner]');
    box.hidden = onPage() || defaultOpening !== 'envelope';
    if (box.hidden) return;
    $('[data-liners]').replaceChildren(...LINERS.map(({ id, name }) => h('button', { className: 'texture', type: 'button', 'aria-pressed': String(draft.liner === id), dataset: { liner: id }, onclick: () => {
      draft.liner = id;
      changedLook('liner');
      $(`[data-liners] [data-liner="${id}"]`).focus({ preventScroll: true });
    } }, h('i', { style: linerCss(id, draft.colors), 'aria-hidden': 'true' }), h('span', { textContent: name }))));
  }

  function renderColors() {
    renderLiner();
    const now = look();
    const keys = lookKeys();
    const same = (colors) => keys.every(({ key }) => (now.colors[key] || '') === (colors[key] || ''));
    const dots = onPage() ? ['ground', 'accent', 'sage', 'blush'] : keys.filter((c) => !c.liner).map(({ key }) => key).filter((key) => !['paper', 'ink', 'title'].includes(key)).slice(0, 4);
    const palette = (name, colors, chosen) => h('button', { className: 'palette', type: 'button', 'aria-pressed': String(same(chosen)), onclick: () => { now.colors = { ...chosen }; changedLook(); } },
      h('span', { className: 'palette__dots', 'aria-hidden': 'true' }, dots.map((key) => h('i', { style: `background:${colors[key]}` }))),
      h('span', { textContent: name }));
    const originals = Object.fromEntries(keys.map(({ key }) => [key, firstColor(key)]));
    const at = document.activeElement?.closest?.('[data-palettes]') ? $$('[data-palettes] button').indexOf(document.activeElement) : -1;
    $('[data-palettes]').replaceChildren(palette('Original', originals, {}), ...(onPage() ? Look.PALETTES : PALETTES).map((p) => palette(p.name, p.colors, p.colors)));
    if (at >= 0) $$('[data-palettes] button')[at].focus({ preventScroll: true });
    const swatch = ({ key, label, at: place }) => {
      const id = `color-${key}`;
      const input = h('input', { type: 'color', id, value: colorNow(key), 'aria-label': label });
      const code = h('input', { type: 'text', className: 'swatches__code', value: colorNow(key), maxLength: 7, spellcheck: false, autocapitalize: 'off', autocomplete: 'off', 'aria-label': `Código da cor: ${label.toLowerCase()}` });
      const row = h('li', { className: key in now.colors ? 'is-own' : '' }, input,
        h('div', {}, h('label', { htmlFor: id, textContent: label }), code),
        h('button', { className: 'icon-btn', type: 'button', 'aria-label': `Voltar ${label.toLowerCase()} à cor original`, onclick: () => { delete now.colors[key]; changedLook(place); $(`#${id}`).focus({ preventScroll: true }); } }, icon('undo-2')));
      // while dragging or typing: only this row and the preview move, so the picker stays open
      const choose = (color) => { now.colors[key] = color; row.classList.add('is-own'); sendLook(place); checkDirty(); };
      input.addEventListener('input', () => { code.value = input.value; choose(input.value); });
      input.addEventListener('change', () => { renderColors(); $(`#${id}`).focus({ preventScroll: true }); });
      code.addEventListener('input', () => {
        const color = `#${code.value.trim().replace(/^#/, '')}`.toLowerCase();
        if (HEX.test(color)) { input.value = color; choose(color); }
      });
      code.addEventListener('change', renderColors);
      return row;
    };
    const parts = keys.filter((c) => c.part);
    $('[data-swatches]').replaceChildren(...keys.filter((c) => !c.part && !c.liner).map(swatch), ...(parts.length ? [h('li', { className: 'swatches__title' }, h('h4', { textContent: 'Fundo de cada parte' })), ...parts.map(swatch)] : []));
    $('[data-liner-swatches]').replaceChildren(...keys.filter((c) => c.liner && !(c.key === 'linerInk' && draft.liner === 'liso')).map((c) => swatch({ ...c, at: 'liner' })));
    const warn = [
      now.colors.button && contrast(colorNow('button'), colorNow('accent')) < 3 && 'As letras dos botões quase somem neles: escolha uma cor mais diferente da cor dos botões.',
      contrast(colorNow('accent'), colorNow('paper')) < 1.6 && 'O botão quase some no papel: escolha uma cor mais forte para os botões.',
      now.colors.ink && contrast(colorNow('ink'), colorNow('paper')) < 4 && 'As letras quase somem no papel: escolha uma cor mais forte para as letras.',
      now.colors.title && contrast(colorNow('title'), colorNow('paper')) < 2.5 && 'Os nomes quase somem no papel: escolha uma cor mais forte para eles.',
    ].filter(Boolean);
    if (onPage() && now.texture && now.cover) $('[data-swatches]').append(h('li', {}, h('p', { className: 'hint', textContent: 'Com a imagem na página toda, o fundo de cada parte fica atrás dela. Para ver essas cores, desligue “Na página toda” lá em cima.' })));
    $('[data-swatches]').append(...warn.map((text) => h('li', { className: 'swatches__warn', textContent: text })));
  }

  /* fonts: one for titles, one for texts, and any passage on its own */
  const spotOf = (key) => SPOTS.find((x) => x.key === key);
  const placeOf = (key) => ['letter', 'day', 'gifts'].find((k) => key.startsWith(k)) || 'top';
  const fontNow = (key) => fontOf(draft.fonts[key]) || fontOf(draft.fonts[spotOf(key).kind]) || fontOf(ORIGINAL_FONTS.page[spotOf(key).kind]);
  function renderFonts() {
    if (!draft) return;
    const row = ({ key, label, general }) => {
      const font = fontNow(key);
      const name = draft.fonts[key] ? font.name : general ? 'Original' : `Igual aos ${spotOf(key).kind === 'title' ? 'títulos' : 'textos'}`;
      return h('li', {}, h('button', { type: 'button', dataset: { font: key }, className: draft.fonts[key] ? 'is-own' : '', onclick: () => openFonts(key) },
        h('span', {}, h('small', { textContent: label }), h('b', { style: `font-family:${Look.stack(font)}`, textContent: name })), icon('chevron-right')));
    };
    $('[data-fonts-general]').replaceChildren(...SPOTS.filter((x) => x.general).map(row));
    $('[data-fonts-spots]').replaceChildren(...SPOTS.filter((x) => !x.general).map(row));
    const own = SPOTS.filter((x) => !x.general && draft.fonts[x.key]).length;
    $('[data-fonts-count]').textContent = own ? plural(own, 'mudado', 'mudados') : '';
    if (siteTab === 'look') Look.load(Object.values(draft.fonts).concat('bebas', 'ebgaramond'));
  }
  function openFonts(key) {
    const { label, kind, general } = spotOf(key);
    const { couple, date } = draft.info;
    const sample = key === 'date' ? String(date).slice(0, 10).split('-').reverse().join('.') : key === 'buttons' ? 'Confirmar presença' : key === 'guest' ? 'Joana e família' : kind === 'title' ? `${couple.first} & ${couple.second}` : 'Vão se casar e querem você lá';
    const dialog = $('[data-font-dialog]');
    const option = (id, font, name) => h('button', { type: 'button', className: 'fontlist__item', 'aria-pressed': String((draft.fonts[key] || '') === id), onclick: () => {
      if (id) draft.fonts[key] = id; else delete draft.fonts[key];
      dialog.close();
      renderFonts();
      sendLook(placeOf(key));
      checkDirty();
      $(`[data-font="${key}"]`).focus({ preventScroll: true });
    } }, h('b', { style: `font-family:${Look.stack(font)};font-size:${Math.round(Math.min(30, 24 * (kind === 'title' ? 5.4 / font.title : 17 / font.text)))}px`, textContent: sample }), h('small', { textContent: name }), icon('check'));
    const base = general ? fontOf(ORIGINAL_FONTS.page[kind]) : fontNow(kind);
    const groups = [...new Set(FONTS.map((f) => f.group))];
    if (kind === 'title') groups.unshift(groups.pop());
    $('[data-font-title]').textContent = label;
    $('[data-font-list]').replaceChildren(
      option('', base, general ? 'Original' : `Igual aos ${kind === 'title' ? 'títulos' : 'textos'}`),
      ...groups.flatMap((g) => [h('h3', { textContent: { Clássica: 'Clássicas', Manuscrita: 'Manuscritas', Moderna: 'Modernas' }[g] || 'De título' }), ...FONTS.filter((f) => f.group === g).map((f) => option(f.id, f, f.name))]));
    Look.load(FONTS.map((f) => f.id));
    dialog.showModal();
    $('.sheet__body', dialog).scrollTop = 0;
    $('.fontlist [aria-pressed="true"]', dialog)?.scrollIntoView({ block: 'nearest' });
  }

  /* the same look on the other side: what they chose for the opening goes to the site, or back */
  const sideOf = (scope) => (scope === 'page' ? draft.page : draft);
  const palettesOf = (scope) => (scope === 'page' ? Look.PALETTES : PALETTES);
  const keysOf = (scope) => (scope === 'page' ? Look.COLORS : keysFor(defaultOpening)).map((c) => c.key);
  function lookFor(to) {
    const from = to === 'page' ? 'opening' : 'page';
    const { colors, texture, veil } = sideOf(from);
    const ready = palettesOf(from).find((p) => keysOf(from).every((k) => (p.colors[k] || '') === (colors[k] || '')));
    const twin = ready && palettesOf(to).find((p) => p.name === ready.name)?.colors;
    const mine = Object.fromEntries(keysOf(to).filter((k) => colors[k]).map((k) => [k, colors[k]]));
    // the site has two more: soft tints of the paper with their buttons' colour
    if (to === 'page' && !twin && (colors.accent || colors.paper)) {
      const [accent, paper] = ['accent', 'paper'].map((k) => colors[k] || original(defaultOpening, k));
      Object.assign(mine, { sage: mix(paper, accent, 0.16), blush: mix(paper, accent, 0.26) });
    }
    const next = { ...(twin || mine) };
    // the site has no lining: the one they chose stays
    if (to === 'opening') for (const k of ['liner', 'linerInk']) if (draft.colors[k]) next[k] = draft.colors[k];
    return { colors: next, texture, veil };
  }
  function renderCopy() {
    const to = lookScope;
    const next = lookFor(to);
    const now = look();
    // only what both sides have: a different seal, lining or part of the page is not another look
    const both = keysOf('page').filter((k) => keysOf('opening').includes(k));
    const same = next.texture === now.texture && both.every((k) => (next.colors[k] || '') === (now.colors[k] || ''));
    const box = $('[data-look-copy]');
    box.hidden = same || !(Object.keys(next.colors).length || next.texture);
    if (box.hidden) return;
    box.replaceChildren(h('span', {}, h('b', { textContent: onPage() ? 'A abertura está com outro visual' : 'O site está com outro visual' }), h('small', { textContent: 'O mesmo fundo e as mesmas cores, com um toque.' })),
      h('button', { className: 'btn btn--sm', type: 'button', onclick: () => copyLook(to, next) }, icon('palette'), onPage() ? 'Usar no site todo' : 'Usar na abertura'));
  }
  async function copyLook(to, next) {
    const slot = to === 'page' ? 'pageBack' : 'openingBack';
    const other = to === 'page' ? 'openingBack' : 'pageBack';
    try {
      if (next.texture === OWN_PHOTO) { // each side keeps its own copy of the photo
        const blob = await (await fetch(site.photos[other])).blob();
        const saved = await api('/api/admin/site/photo', { method: 'POST', body: { slot, image_data: await shrink(blob, 1800, 1_400_000), tone: site.tones[other], focus: site.focus[other] } });
        site = { ...site, photos: saved.photos, tones: saved.tones, focus: saved.focus };
      }
      Object.assign(sideOf(to), next);
      changedLook('top');
      toast('Visual copiado. Salve para valer no site.');
    } catch (err) { toast(err.message); }
  }

  function renderLook() {
    if (!draft) return;
    renderCopy();
    renderTextures();
    renderColors();
    renderFonts();
  }
  function changedLook(at) { renderCopy(); renderTextures(); renderColors(); sendLook(at); checkDirty(); }
  const lookFrames = () => [$('[data-colors-preview] iframe'), $('[data-preview-frame]')];
  let lookTick = 0;
  let lookAt = '';
  let lookLast = ''; // where the preview was, for when it loads again
  function sendLook(at) {
    if (at) lookAt = at;
    cancelAnimationFrame(lookTick);
    lookTick = requestAnimationFrame(() => {
      if (!draft) return;
      const { colors, texture, liner, veil, page, fonts } = draft;
      const message = { look: { colors, texture, liner, veil, page, fonts, photos: site.photos, tones: site.tones, focus: site.focus }, at: lookAt };
      lookFrames().forEach((f) => {
        // the invitation was opened in the preview and went on to the site: back to the envelope
        const gone = lookAt && !onPage() && f.dataset.url?.startsWith('/conceitos/') && !f.contentWindow?.location.pathname.startsWith('/conceitos/');
        if (gone) f.src = f.dataset.url; else f.contentWindow?.postMessage(message, location.origin);
      });
      if (lookAt) lookLast = lookAt;
      lookAt = '';
    });
  }
  addEventListener('message', (e) => { if (e.origin === location.origin && e.data === 'look-ready') sendLook(onPage() ? '' : lookLast); });
  const lookUrl = (lang) => (onPage() ? `/?preview&embed&lang=${lang}` : `/conceitos/${defaultOpening}?embed&lang=${lang}`);
  function showLookPreview() {
    if (roomForPreview.matches) return; // the big preview is on screen
    const frame = $('[data-colors-preview] iframe');
    const url = lookUrl('pt');
    if (frame.dataset.url !== url) { frame.dataset.url = url; frame.src = url; }
  }

  /* the link's preview: the card WhatsApp shows. Same rules as lib/share.js. */
  const shareValues = (s = {}) => {
    const pair = (p) => ({ title: p?.title || '', text: p?.text || '' });
    return { invite: { pt: pair(s.invite?.pt), en: pair(s.invite?.en), es: pair(s.invite?.es) }, site: { pt: pair(s.site?.pt), en: pair(s.site?.en), es: pair(s.site?.es) }, gifts: pair(s.gifts) };
  };
  let shareKind = 'invite';
  let shareLang = 'pt';
  const shareOwn = (kind, lang, from = draft.share) => (kind === 'gifts' ? from.gifts : from[kind][lang]);
  const shareBase = (kind, lang) => (kind === 'gifts' ? site.shareDefaults.gifts : site.shareDefaults[kind][lang]);
  function shareNow(kind, lang) {
    const own = shareOwn(kind, lang);
    const base = shareBase(kind, lang);
    return { title: own.title.trim() || base.title, text: own.text.trim() || base.text };
  }
  const sharePhoto = () => site.photos.share || site.photos.shareAuto || site.photos.hero1 || '/img/site/share.jpg';
  const linkCard = ({ title, text, image }) => h('div', { className: 'linkcard' },
    h('img', { src: image, alt: '', width: 1200, height: 630 }),
    h('div', { className: 'linkcard__text' }, h('b', { textContent: title }), h('span', { textContent: text }), h('small', { textContent: location.host })));

  function photoButtons({ own, label, back, pick, reset }) {
    const input = h('input', { type: 'file', accept: 'image/*', className: 'sr-only', 'aria-label': `Trocar ${label}` });
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      try { const photo = await askCrop(file); if (photo) await pick(photo); } catch (err) { toast(err.message); }
    });
    return h('div', { className: 'photo-buttons' }, h('label', { className: 'btn btn--sm' }, input, icon('image'), 'Trocar foto'),
      own ? h('button', { className: 'btn btn--sm', type: 'button', onclick: reset }, icon('undo-2'), back) : null);
  }

  // 1200×630, the size every app asks for, and light enough for WhatsApp to show it large.
  function cropPhoto(bitmap, focus) {
    const { x, y, z = 1 } = Look.seen(focus, bitmap.width, bitmap.height, 1200, 630);
    const W = 1200, H = 630;
    const scale = Math.max(W / bitmap.width, H / bitmap.height) * z;
    const w = W / scale, hh = H / scale;
    const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, (bitmap.width - w) * (x / 100), (bitmap.height - hh) * (y / 100), w, hh, 0, 0, W, H);
    let out = '';
    for (const q of [0.86, 0.78, 0.68, 0.55]) { out = canvas.toDataURL('image/jpeg', q); if (out.length * 0.75 <= 290_000) break; }
    return out;
  }
  async function askCrop(file) {
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw new Error('Não consegui abrir essa foto. Tente JPG ou PNG.'); }
    const d = $('[data-crop]');
    const img = $('[data-crop-img]');
    const range = $('[data-crop-range]');
    const frame = $('[data-crop-frame]');
    const url = URL.createObjectURL(file);
    const tall = bitmap.width / bitmap.height < 1200 / 630;
    const fits = Math.abs(bitmap.width / bitmap.height - 1200 / 630) < 0.01;
    const paint = () => { img.style.objectPosition = tall ? `50% ${range.value}%` : `${range.value}% 50%`; };
    img.src = url;
    range.value = tall ? 40 : 50;
    $('.crop__move', d).hidden = fits;
    paint();
    range.oninput = paint;
    frame.onpointerdown = (e) => {
      if (fits) return;
      frame.setPointerCapture(e.pointerId);
      const box = frame.getBoundingClientRect();
      const start = tall ? e.clientY : e.clientX;
      const from = Number(range.value);
      const scale = Math.max(box.width / bitmap.width, box.height / bitmap.height);
      const spare = tall ? bitmap.height * scale - box.height : bitmap.width * scale - box.width;
      frame.onpointermove = (m) => { range.value = from - (((tall ? m.clientY : m.clientX) - start) / spare) * 100; paint(); };
      frame.onpointerup = frame.onpointercancel = () => { frame.onpointermove = null; };
    };
    d.showModal();
    return new Promise((resolve) => {
      let photo = null;
      $('[data-crop-yes]').onclick = () => { photo = cropPhoto(bitmap, { x: range.value, y: range.value }); d.close(); };
      $('[data-crop-no]').onclick = () => d.close();
      d.onclose = () => { URL.revokeObjectURL(url); img.removeAttribute('src'); resolve(photo); };
    });
  }

  const paintShare = () => {
    const now = shareNow(shareKind, shareLang);
    const guest = { pt: 'Joana e família', en: 'John & Mary', es: 'Ana y familia' }[shareLang];
    const named = (s) => s.replace(/\{nome\}/gi, shareKind === 'invite' ? guest : '');
    $('[data-share-card]').replaceChildren(linkCard({ title: named(now.title), text: named(now.text), image: sharePhoto() }));
  };
  function renderShareEditor() {
    if (!draft) return;
    paintShare();
    $('[data-share-langs]').hidden = shareKind === 'gifts';
    const own = shareOwn(shareKind, shareLang);
    const base = shareBase(shareKind, shareLang);
    const field = (key, label, max, rows) => {
      const id = `share-${key}`;
      const input = h(rows ? 'textarea' : 'input', { id, maxLength: max, value: own[key] || base[key], autocomplete: 'off', ...(rows && { rows }) });
      const mark = () => box.classList.toggle('is-own', Boolean(own[key]));
      const undo = h('button', { className: 'undo', type: 'button', 'aria-label': `Voltar “${label}” ao texto original`, onclick: () => { own[key] = ''; input.value = base[key]; mark(); paintShare(); checkDirty(); input.focus(); } }, icon('undo-2'), 'Texto original');
      const box = h('div', { className: 'field text-field' }, h('div', { className: 'text-field__label' }, h('label', { htmlFor: id, style: 'font-weight:500;font-size:14px', textContent: label }), undo), input);
      input.addEventListener('input', () => { const v = input.value.trim(); own[key] = v && v !== base[key] ? input.value : ''; mark(); paintShare(); checkDirty(); });
      mark();
      return box;
    };
    $('[data-share-fields]').replaceChildren(field('title', 'Título', 90), field('text', 'Texto', 200, 2),
      ...(shareKind === 'invite' ? [h('p', { className: 'hint' }, 'Escreva ', h('code', { textContent: '{nome}' }), ' onde entra o nome do convite.')] : []));
    $('[data-share-photo]').replaceChildren(photoButtons({
      own: Boolean(site.photos.share), label: 'a foto da prévia', back: 'Usar a da capa',
      pick: (image) => setSharePhoto(image), reset: () => setSharePhoto(null),
    }));
  }
  async function setSharePhoto(image) {
    try {
      const saved = image
        ? await api('/api/admin/site/photo', { method: 'POST', body: { slot: 'share', image_data: image } })
        : await api('/api/admin/site/photo/share', { method: 'DELETE' });
      site = { ...site, photos: saved.photos };
      renderShareEditor();
      toast(image ? 'Foto da prévia trocada' : 'A prévia usa a foto da capa');
    } catch (err) { toast(err.message); }
  }
  $$('input[name="share-kind"]').forEach((r) => r.addEventListener('change', () => { shareKind = r.value; renderShareEditor(); }));
  $$('[data-share-lang]').forEach((b) => b.addEventListener('click', () => {
    shareLang = b.dataset.shareLang;
    $$('[data-share-lang]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderShareEditor();
  }));

  /* music: the songs, and how they play */
  let player = null;
  const clock = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');
  const songName = (src) => site.music?.songs.find((s) => s.src === src)?.name;
  function playName(start) { return { first: 'A primeira da lista', random: 'Uma sorteada a cada visita' }[start] || songName(start) || 'A primeira da lista'; }
  const playShort = (start) => songName(start) || playName(start).toLowerCase();
  function playOptions() {
    return [...['first', 'random'].map((v) => h('option', { value: v, textContent: playName(v) })),
      h('optgroup', { label: 'Sempre esta' }, ...(site.music?.songs || []).map((s) => h('option', { value: s.src, textContent: s.name })))];
  }
  function renderMusic(status = '') {
    player?.pause();
    player = null;
    const songs = site.music?.songs || [];
    const input = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.aac,.ogg,.wav', multiple: true, className: 'sr-only', 'aria-label': 'Adicionar músicas' });
    input.addEventListener('change', () => { if (input.files.length) sendSongs([...input.files]); });
    $('[data-music]').replaceChildren(...songs.map((s, i) => songCard(s, i, songs.length)),
      h('label', { className: `drop${songs.length ? ' drop--more' : ''}` }, input, h('span', { className: 'drop__icon' }, icon(songs.length ? 'plus' : 'music')),
        h('strong', { textContent: status || (songs.length ? 'Adicionar mais músicas' : 'Escolher músicas') }), h('span', { textContent: 'MP3 ou M4A, até 12 MB cada' })));
    renderPlay();
  }
  function songCard(song, i, total) {
    const bar = h('i');
    const time = h('small', { textContent: total > 1 ? `${i + 1}ª da lista` : 'Tocando no convite e no site' });
    const btn = h('button', { className: 'track__play', type: 'button', 'aria-label': `Ouvir ${song.name}` }, icon('play'));
    let mine = null;
    const paint = () => { btn.replaceChildren(icon(mine.paused ? 'play' : 'pause')); btn.setAttribute('aria-label', `${mine.paused ? 'Ouvir' : 'Pausar'} ${song.name}`); };
    btn.addEventListener('click', () => {
      if (!mine) {
        mine = new Audio(song.src);
        ['play', 'pause', 'ended'].forEach((t) => mine.addEventListener(t, paint));
        mine.addEventListener('timeupdate', () => {
          bar.style.transform = `translateX(${-100 + (mine.currentTime / mine.duration || 0) * 100}%)`;
          time.textContent = `${clock(mine.currentTime)} de ${clock(mine.duration)}`;
        });
        mine.addEventListener('error', () => toast('Este navegador não conseguiu tocar a música.'));
      }
      if (player !== mine) player?.pause(); // one at a time
      player = mine;
      if (mine.paused) mine.play().catch(() => {}); else mine.pause();
    });
    const card = h('div', { className: 'card track' }, btn,
      h('div', { className: 'track__main' }, h('b', { textContent: song.name }), time, h('span', { className: 'meter' }, bar)),
      h('div', { className: 'track__act' },
        ...(total > 1 ? [
          h('button', { className: 'icon-btn icon-btn--sm', type: 'button', title: 'Subir', 'aria-label': `Subir ${song.name}`, disabled: i === 0, onclick: () => changeSongs(card, { src: song.src, move: -1 }) }, icon('chevron-up')),
          h('button', { className: 'icon-btn icon-btn--sm', type: 'button', title: 'Descer', 'aria-label': `Descer ${song.name}`, disabled: i === total - 1, onclick: () => changeSongs(card, { src: song.src, move: 1 }) }, icon('chevron-down')),
        ] : []),
        h('button', { className: 'icon-btn icon-btn--sm', type: 'button', title: 'Tirar', 'aria-label': `Tirar ${song.name}`, onclick: () => removeSong(song, card, total) }, icon('trash-2'))));
    return card;
  }
  function renderPlay() {
    const m = site.music;
    $('[data-play]').hidden = !m;
    if (!m) return;
    $('[data-play-start]').replaceChildren(...playOptions());
    $('[data-play-start]').value = m.start;
    $$('[name="play-then"]').forEach((r) => { r.checked = r.value === m.then; });
    const many = m.songs.length > 1;
    $('[data-play] .choice').hidden = !many;
    $('[data-play-hint]').textContent = !many ? 'Com uma música só, ela se repete. Adicione outras para sortear ou tocar em sequência.'
      : m.then === 'loop' ? 'A música se repete até o convidado sair ou pausar.' : 'Quando ela acaba, tocam as outras na ordem da lista, e depois começa de novo.';
    renderOwnSongs();
  }
  function renderOwnSongs() {
    const own = invites.filter((i) => i.music);
    $('[data-play-own]').textContent = own.length ? `Com música própria: ${own.map((i) => `${i.name} (${playShort(i.music.start)})`).join(', ')}.` : '';
  }
  async function changeSongs(card, body, done) {
    card.classList.add('is-busy');
    try {
      const { music } = await api('/api/admin/site/music', { method: 'PUT', body });
      site = { ...site, music };
      if (body.remove) await refresh(); // invites that had it follow the site again
      if (done) toast(done);
    } catch (err) { toast(err.message); }
    renderMusic();
    renderTodo();
    updatePreview(true);
  }
  async function removeSong(song, card, total) {
    const text = total > 1 ? 'Ela sai da lista, e os convites que começavam com ela passam a tocar como os outros.' : 'O convite e o site ficam em silêncio. Para voltar, é só enviar de novo.';
    if (await ask({ title: `Tirar “${song.name}”?`, text, yes: 'Tirar música', no: 'Manter', danger: true })) changeSongs(card, { src: song.src, remove: true }, 'Música tirada');
  }
  async function savePlay() {
    const start = $('[data-play-start]').value;
    const then = $('[name="play-then"]:checked')?.value || 'next';
    try {
      const { music } = await api('/api/admin/site/music/play', { method: 'PUT', body: { start, then } });
      site = { ...site, music };
      toast('Pronto. Já toca assim.');
      updatePreview(true);
    } catch (err) { toast(err.message); }
    renderPlay();
  }
  $('[data-play-start]').addEventListener('change', savePlay);
  $$('[name="play-then"]').forEach((r) => r.addEventListener('change', savePlay));
  const AUDIO_EXT = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', wav: 'audio/wav' };
  async function sendSongs(files) {
    let sent = 0;
    try {
      for (const file of files) {
        if (file.size > 12 * 1024 * 1024) throw new Error(`“${file.name}” passa de 12 MB. Escolha um arquivo menor.`);
        renderMusic(files.length > 1 ? `Enviando ${sent + 1} de ${files.length}…` : 'Enviando a música…');
        const type = file.type.startsWith('audio/') ? file.type : AUDIO_EXT[file.name.split('.').pop().toLowerCase()] || file.type || 'application/octet-stream';
        const res = await fetch('/api/admin/site/music', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': type, 'X-File-Name': encodeURIComponent(file.name) }, body: file });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Não consegui enviar a música. Tente de novo.');
        site = { ...site, music: data.music };
        sent += 1;
      }
      toast(sent > 1 ? `${sent} músicas adicionadas` : 'Música adicionada');
    } catch (err) { toast(err.message === 'Failed to fetch' ? 'Sem conexão. Confira a internet e tente de novo.' : err.message); }
    renderMusic();
    renderTodo();
    updatePreview(true);
  }

  /* date, places, dress code */
  const infoForm = $('[data-info-form]');
  function renderInfo() {
    const i = draft.info;
    const set = (name, v) => { infoForm.elements[name].value = v || ''; };
    set('first', i.couple.first); set('second', i.couple.second);
    set('date', String(i.date).slice(0, 16)); set('rsvpDeadline', i.rsvpDeadline); set('cityShort', i.cityShort);
    for (const k of ['ceremony', 'party']) for (const f of ['time', 'place', 'address', 'mapsUrl']) set(`${k}.${f}`, i[k][f]);
    for (const l of ['pt', 'en', 'es']) set(`dressCode.${l}`, i.dressCode[l]);
    set('whatsapp', i.whatsapp);
  }
  infoForm.addEventListener('input', (e) => {
    const { name, value } = e.target;
    const i = draft.info;
    if (name === 'first' || name === 'second') i.couple[name] = value;
    else if (name === 'date') { if (value) i.date = `${value}:00-03:00`; }
    else if (name.includes('.')) { const [a, b] = name.split('.'); i[a][b] = value; }
    else i[name] = value;
    checkDirty();
  });
  infoForm.addEventListener('submit', (e) => { e.preventDefault(); saveSite(); });

  $('[data-site-discard]').addEventListener('click', async () => {
    if (!(await ask({ title: 'Descartar as alterações?', text: 'Os textos, o fundo, as cores, as letras, a prévia do link, a ordem e os dados voltam a ser como estão no site.', yes: 'Descartar', no: 'Continuar editando' }))) return;
    draft = editable(site);
    renderSite();
    sendLook();
  });
  $('[data-site-save]').addEventListener('click', saveSite);
  function saveSite() {
    if (!infoForm.checkValidity()) { location.hash = 'site/data'; setTimeout(() => infoForm.reportValidity(), 60); return; }
    busy($('[data-site-save]'), async () => {
      try {
        site = await api('/api/admin/site', { method: 'PUT', body: draft });
        draft = editable(site);
        renderSite();
        renderTodo();
        if (siteTab !== 'look') updatePreview(true); // the look is already on screen
        toast('Salvo. O site já está assim.');
      } catch (err) { toast(err.message); }
    });
  }

  /* ---------------- boot ---------------- */
  async function refresh() {
    const [list] = await Promise.all([api('/api/admin/invites'), loadSummary(), loadGifts()]);
    invites = list;
    renderInvites();
    renderBoard();
    renderTodo();
    renderFeed();
    renderOverrides();
    if (site) renderOwnSongs();
  }

  async function boot() {
    try {
      await api('/api/admin/me');
    } catch {
      show('login');
      return;
    }
    show('dashboard');
    currentTab = null;
    route();
    try {
      await Promise.all([loadOpening(), loadCatalog(), refresh(), loadSite()]);
      renderTodo();
      ENTER[currentTab].forEach((sel) => animateList($(sel)));
      updatePreview();
    } catch (err) { toast(err.message); }
  }

  boot();
})();
