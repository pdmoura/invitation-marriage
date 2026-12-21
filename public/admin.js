(() => {
  const cfg = window.WEDDING;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const brl = (cents) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
  const dateFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const people = (n) => `${n} ${Number(n) === 1 ? 'pessoa' : 'pessoas'}`;
  const plural = (n, one, many) => `${n} ${Number(n) === 1 ? one : many}`;
  const phoneFmt = (digits) => {
    const m = String(digits).match(/^55(\d{2})(\d{4,5})(\d{4})$/);
    return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${digits}`;
  };

  // Small DOM builder: h('td', { className: 'x' }, 'text', childNode)
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k.includes('-')) el.setAttribute(k, v);
      else if (v !== undefined && v !== null && v !== false) el[k] = v;
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
    return el;
  }
  const NS = 'http://www.w3.org/2000/svg';
  function icon(name, cls = '') {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', `i ${cls}`.trim());
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(NS, 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
  }
  // Replay the staggered entrance on a list (on load and when its tab opens; not on every keystroke).
  function animateList(el) {
    if (!el || reduced) return;
    el.classList.remove('is-animating');
    void el.offsetWidth;
    el.classList.add('is-animating');
    clearTimeout(el._anim);
    el._anim = setTimeout(() => el.classList.remove('is-animating'), 1400);
  }
  const stagger = (list) => list.forEach((el, i) => el.style.setProperty('--i', i));

  let toastTimer;
  function toast(text) {
    const el = $('[data-toast]');
    $('[data-toast-text]').textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
    if (res.status === 401 && path !== '/api/admin/login') { show('login'); throw new Error('Faça login.'); }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Algo deu errado.');
    return data;
  }

  const couple = `${cfg.couple.first} & ${cfg.couple.second}`;
  $$('[data-couple]').forEach((el) => (el.textContent = couple));
  const days = Math.ceil((new Date(cfg.date) - Date.now()) / 864e5);
  if (days > 0) $('[data-countdown]').textContent = `Faltam ${days} dias · ${new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' }).format(new Date(cfg.date))}`;

  function show(view) {
    $$('[data-view]').forEach((el) => (el.hidden = el.dataset.view !== view));
  }

  // Count a number up from 0 the first time it appears.
  function countTo(el, value, format = String) {
    if (!el) return;
    const from = Number(el.dataset.v || 0);
    el.dataset.v = value;
    if (reduced || from === value) { el.textContent = format(value); return; }
    const t0 = performance.now();
    const dur = 900;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = format(Math.round(from + (value - from) * e));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ---------------- login ---------------- */
  $('[data-login-form]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const err = $('[data-login-error]');
    err.textContent = '';
    try {
      await api('/api/admin/login', { method: 'POST', body: { password: form.password.value } });
      form.reset();
      await boot();
    } catch (error) {
      err.textContent = error.message;
    }
  });
  $$('[data-logout]').forEach((b) => b.addEventListener('click', async () => {
    await api('/api/admin/logout', { method: 'POST' }).catch(() => {});
    show('login');
  }));

  /* ---------------- tabs (also kept in the URL hash, so a reload stays put) ---------------- */
  const TAB_HASH = { board: '', invites: 'convidados', catalog: 'lista', gifts: 'recebidos', site: 'site' };
  const TAB_TITLE = { board: 'Início', invites: 'Convidados', catalog: 'Lista de presentes', gifts: 'Recebidos', site: 'Site' };
  function openTab(key, { push = true } = {}) {
    if (!TAB_TITLE[key]) key = 'board';
    $$('[data-tab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === key)));
    $$('[data-panel]').forEach((p) => {
      const on = p.dataset.panel === key;
      p.hidden = !on;
      if (on && !reduced) { p.classList.remove('is-entering'); void p.offsetWidth; p.classList.add('is-entering'); }
    });
    $('[data-page-title]').textContent = TAB_TITLE[key];
    if (push) history.replaceState(null, '', TAB_HASH[key] ? `#${TAB_HASH[key]}` : location.pathname);
    window.scrollTo({ top: 0 });
    const lists = { invites: '[data-invite-rows]', catalog: '[data-catalog]', gifts: '[data-gift-rows]', site: '[data-photos], [data-order], [data-openings]', board: '[data-board-wrap] ul' };
    $$(lists[key]).forEach(animateList);
    if (key === 'board') animateList($('.kpis'));
  }
  $$('[data-tab]').forEach((tab) => tab.addEventListener('click', () => openTab(tab.dataset.tab)));
  $$('[data-go]').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.go)));
  const fromHash = () => Object.keys(TAB_HASH).find((k) => TAB_HASH[k] && TAB_HASH[k] === location.hash.slice(1)) || 'board';
  addEventListener('scroll', () => $('.topbar').classList.toggle('is-scrolled', scrollY > 4), { passive: true });

  /* ---------------- summary ---------------- */
  async function loadSummary() {
    const { invites: i, money: m } = await api('/api/admin/summary');
    const set = (key, value) => $$(`[data-s="${key}"]`).forEach((el) => (el.textContent = value));
    countTo($('[data-s="confirmedPeople"]'), i.confirmedPeople);
    set('seats', i.seats);
    set('confirmedPeopleL', i.confirmedPeople);
    set('pendingSeats', i.pendingSeats);
    set('declinedSeats', i.declinedSeats);
    countTo($('[data-s="total"]'), i.total);
    set('opened', i.opened);
    set('pendingInvites', i.pendingInvites);
    countTo($('[data-s="received"]'), m.receivedCents, brl);
    set('received2', brl(m.receivedCents));
    set('card', brl(m.cardCents)); set('card2', brl(m.cardCents));
    set('pix', brl(m.pixCents)); set('pix2', brl(m.pixCents));
    set('manual', brl(m.manualCents)); set('manual2', brl(m.manualCents));
    set('pendingPix', brl(m.pendingPixCents)); set('pendingPix2', brl(m.pendingPixCents));
    set('pendingPixText', m.pendingPixCount
      ? `${plural(m.pendingPixCount, 'aviso', 'avisos')} de Pix · confira no app do banco`
      : 'Nenhum aviso pendente');
    $('[data-pix-kpi]').classList.toggle('is-on', m.pendingPixCount > 0);
    $('[data-pending-chip]').hidden = !m.pendingPixCount;
    $('[data-count="gifts"]').textContent = m.pendingPixCount || '';
    const pct = (n) => (i.seats ? Math.min(100, (n / i.seats) * 100) : 0);
    const yes = pct(i.confirmedPeople);
    const no = pct(i.declinedSeats);
    // tiny gap between the arcs reads better than touching ends
    requestAnimationFrame(() => {
      $('[data-ring="yes"]').style.strokeDasharray = `${yes ? Math.max(yes - 1.5, .5) : 0} 100`;
      $('[data-ring="no"]').style.strokeDasharray = `${no ? Math.max(no - 1.5, .5) : 0} 100`;
      $('[data-ring="no"]').style.strokeDashoffset = `${-yes}`;
    });
  }

  /* ---------------- invites ---------------- */
  let invites = [];
  let filter = 'all';
  let search = '';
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

  const ago = (iso) => {
    if (!iso) return '';
    const d = Math.floor((Date.now() - new Date(iso)) / 864e5);
    return d <= 0 ? 'hoje' : d === 1 ? 'ontem' : `há ${d} dias`;
  };

  function statusPill(inv) {
    if (inv.status === 'yes') return h('span', { className: 'pill pill--yes' }, icon('check'), people(inv.confirmed_count));
    if (inv.status === 'no') return h('span', { className: 'pill pill--no' }, 'Não vai');
    return h('span', { className: 'pill pill--pending' }, 'Aguardando');
  }

  function toggleSelect(inv) {
    if (selected.has(inv.id)) selected.delete(inv.id); else selected.add(inv.id);
    renderInvites();
  }

  function renderInvites() {
    const q = search.toLowerCase();
    const rows = invites.filter((inv) => {
      if (filter === 'unopened' ? inv.opened_at : filter !== 'all' && inv.status !== filter) return false;
      return !q || [inv.name, inv.phone, inv.notes, inv.guest_names].some((v) => String(v || '').toLowerCase().includes(q));
    });
    const list = $('[data-invite-rows]');
    list.classList.toggle('is-selecting', selecting);
    const items = rows.map((inv) => {
      const lang = (inv.lang || 'pt').toUpperCase();
      const li = h('li', { className: `row inv${selected.has(inv.id) ? ' is-picked' : ''}`, onclick: (e) => { if (e.target.closest('a')) return; if (selecting) toggleSelect(inv); else editInvite(inv); } },
        h('button', {
          className: 'avatar row__av', type: 'button', dataset: { tone: tone(inv.name) },
          'aria-label': selecting ? `Selecionar ${inv.name}` : `Editar ${inv.name}`,
          'aria-pressed': selecting ? String(selected.has(inv.id)) : null,
          onclick: (e) => { e.stopPropagation(); if (selecting) toggleSelect(inv); else editInvite(inv); },
        }, initials(inv.name), icon('check')),
        h('div', { className: 'row__main' },
          h('div', { className: 'row__top' }, h('div', { className: 'name', textContent: inv.name }), statusPill(inv)),
          inv.guests?.length ? h('div', { className: 'row__guests', textContent: joinNames(inv.guests) }) : null,
          h('div', { className: 'meta' },
            h('span', { title: 'Pessoas no convite' }, icon('users'), inv.seats),
            h('span', { title: LANG_INFO[inv.lang]?.name || 'Português' }, icon('globe'), lang),
            h('span', {}, icon(inv.gift_mode === 'simple' ? 'heart' : 'gift'), inv.gift_mode === 'simple' ? 'Só contribuição' : 'Lista'),
            h('span', {}, icon(inv.opened_at ? 'eye' : 'eye-off'), inv.opened_at ? `abriu ${ago(inv.opened_at)}` : 'não abriu'),
            inv.phone ? h('span', {}, icon('chat'), phoneFmt(inv.phone)) : null,
            inv.special_prices ? h('span', { className: 'meta--accent' }, icon('tag'), plural(inv.special_prices, 'preço especial', 'preços especiais')) : null,
            inv.gift_cents ? h('span', { className: 'meta--gold' }, icon('gift'), brl(inv.gift_cents)) : null),
          inv.notes ? h('div', { className: 'row__note', textContent: inv.notes }) : null),
        h('div', { className: 'row__act' },
          h('button', { className: 'act', type: 'button', title: 'Copiar o link do convite', onclick: (e) => { e.stopPropagation(); copy(inv.link, 'Link copiado'); } }, icon('link'), 'Link'),
          h('a', { className: 'act act--wa', target: '_blank', rel: 'noopener', href: waLink(inv, inviteMessage(inv)), title: 'Enviar o convite no WhatsApp' }, icon('chat'), 'WhatsApp'),
          h('button', { className: 'act act--icon', type: 'button', title: 'Editar', 'aria-label': `Editar ${inv.name}`, onclick: (e) => { e.stopPropagation(); editInvite(inv); } }, icon('pencil'))),
      );
      return li;
    });
    stagger(items);
    list.replaceChildren(...items);
    for (const id of selected) if (!invites.some((i) => i.id === id)) selected.delete(id);
    $('[data-merge-bar]').hidden = !selecting;
    $('[data-merge-count]').textContent = selected.size ? `${plural(selected.size, 'convite', 'convites')}` : 'Escolha 2 ou mais';
    $('[data-merge-open]').disabled = selected.size < 2;
    const empty = $('[data-invite-empty]');
    empty.hidden = rows.length > 0;
    $('[data-invite-empty-text]').textContent = invites.length ? 'Nenhum convite com esse filtro.' : 'Nenhum convite ainda. Importe a planilha ou crie o primeiro.';
    const seats = invites.reduce((n, i) => n + Number(i.seats || 0), 0);
    $('[data-invites-sub]').textContent = `${plural(invites.length, 'convite', 'convites')} · ${people(seats)}`;
    $('[data-count="invites"]').textContent = invites.length || '';
  }

  function setSelecting(on) {
    selecting = on;
    if (!on) selected.clear();
    $('[data-select-toggle]').setAttribute('aria-pressed', String(on));
    $('[data-select-hint]').hidden = !on;
    renderInvites();
  }
  $('[data-select-toggle]').addEventListener('click', () => setSelecting(!selecting));

  function renderBoard() {
    const groups = { yes: [], pending: [], no: [] };
    for (const inv of invites) (groups[inv.status] || groups.pending).push(inv);
    const seats = (list, pick = (i) => i.seats) => list.reduce((n, i) => n + Number(pick(i) || 0), 0);
    const count = {
      yes: people(seats(groups.yes, (i) => i.confirmed_count)),
      pending: `${people(seats(groups.pending))} · ${groups.pending.filter((i) => i.opened_at).length} já abriram`,
      no: people(seats(groups.no)),
    };
    // Pending: people who opened the link first (they are one nudge away), then the rest.
    groups.pending.sort((a, b) => Boolean(b.opened_at) - Boolean(a.opened_at) || a.name.localeCompare(b.name, 'pt'));
    groups.yes.sort((a, b) => String(b.responded_at).localeCompare(String(a.responded_at)));
    groups.no.sort((a, b) => a.name.localeCompare(b.name, 'pt'));
    for (const key of Object.keys(groups)) {
      $(`[data-board-count="${key}"]`).textContent = count[key];
      $(`[data-seg-count="${key}"]`).textContent = groups[key].length;
      const list = $(`[data-board="${key}"]`);
      const items = groups[key].map((inv) => h('li', { className: 'board__item' },
        h('span', { className: 'avatar', dataset: { tone: tone(inv.name) }, style: 'width:36px;height:36px;font-size:16px' }, initials(inv.name)),
        h('div', { className: 'who' },
          h('div', { className: 'name', textContent: inv.name }),
          h('div', { className: 'sub' },
            key === 'pending' ? icon(inv.opened_at ? 'eye' : 'eye-off') : icon('clock'),
            key === 'yes' ? `confirmou ${ago(inv.responded_at)}`
              : key === 'no' ? `respondeu ${ago(inv.responded_at)}`
                : inv.opened_at ? `abriu ${ago(inv.opened_at)}` : 'ainda não abriu')),
        h('span', { className: 'seats', title: 'pessoas' }, icon('users'), key === 'yes' ? inv.confirmed_count : inv.seats),
        key === 'pending' && inv.phone
          ? h('a', { className: 'act act--wa act--icon', target: '_blank', rel: 'noopener', title: 'Lembrar no WhatsApp', 'aria-label': `Lembrar ${inv.name} no WhatsApp`,
              href: waLink(inv, inv.opened_at ? reminderMessage(inv) : inviteMessage(inv)) }, icon('bell'))
          : null));
      stagger(items);
      list.replaceChildren(...items);
      if (!groups[key].length) {
        list.append(h('li', { className: 'board__empty' },
          key === 'pending' && invites.length ? [icon('check-circle'), 'Todo mundo respondeu.'] : 'Ninguém por aqui ainda.'));
      }
    }
  }
  $$('[data-seg] [data-seg-key]').forEach((b) => b.addEventListener('click', () => {
    $$('[data-seg] [data-seg-key]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    $('[data-board-wrap]').dataset.show = b.dataset.segKey;
  }));

  $('[data-invite-search]').addEventListener('input', (e) => { search = e.target.value; renderInvites(); });
  $$('[data-invite-filters] [data-filter]').forEach((chip) =>
    chip.addEventListener('click', () => {
      filter = chip.dataset.filter;
      $$('[data-invite-filters] [data-filter]').forEach((c) => c.setAttribute('aria-selected', String(c === chip)));
      renderInvites();
      animateList($('[data-invite-rows]'));
    }),
  );

  /* ---------- dialogs: close on backdrop tap ---------- */
  $$('dialog.sheet').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

  /* ---------- new invite ---------- */
  const addDialog = $('[data-add-dialog]');
  const addForm = $('[data-add-invite]');
  $$('[data-open-add]').forEach((b) => b.addEventListener('click', () => {
    addForm.reset();
    $('[data-add-error]').textContent = '';
    addDialog.showModal();
    setTimeout(() => addForm.name.focus(), 60);
  }));
  addForm.addEventListener('submit', async (e) => {
    if (e.submitter?.value !== 'save') return;
    e.preventDefault();
    try {
      const inv = await api('/api/admin/invites', {
        method: 'POST',
        body: { name: addForm.name.value, guests: addForm.guests.value, seats: addForm.seats.value, phone: addForm.phone.value, lang: addForm.lang.value, gift_mode: addForm.gift_mode.value },
      });
      addDialog.close();
      toast(`Convite criado: ${inv.name}`);
      await refresh();
      if (!$('[data-panel="invites"]').hidden) animateList($('[data-invite-rows]'));
    } catch (err) { $('[data-add-error]').textContent = err.message; }
  });

  /* ---------- import ---------- */
  const importDialog = $('[data-import-dialog]');
  const importForm = $('[data-import-form]');
  let parsed = null; // invites read from an uploaded file, waiting for "Importar"
  $$('[data-open-import]').forEach((b) => b.addEventListener('click', () => { $('[data-import-result]').textContent = ''; importDialog.showModal(); }));
  function resetImport() {
    parsed = null;
    importForm.text.value = '';
    $('[data-preview]').hidden = true;
    $('[data-import-submit] span').textContent = 'Importar';
    $('[data-import-file]').value = '';
  }
  function showPreview(list, fileName) {
    parsed = list;
    const box = $('[data-preview]');
    box.hidden = false;
    const total = list.reduce((n, i) => n + i.seats, 0);
    $('[data-preview-title]').textContent = list.length
      ? `${fileName}: ${plural(list.length, 'convite', 'convites')}, ${people(total)}${list.some((i) => i.members?.length) ? ' · famílias juntas' : ''}`
      : `${fileName}: não encontrei nomes. A primeira coluna precisa ter o nome do convite.`;
    $('[data-preview-rows]').replaceChildren(...list.slice(0, 80).map((i) => h('li', {},
      h('div', {}, h('div', { className: 'name', style: 'font-size:14px', textContent: i.name }),
        h('small', { textContent: [i.members?.length ? joinNames(i.members) : null, i.phone, (i.lang || 'pt').toUpperCase(), i.mode === 'simples' ? 'Só contribuição' : null].filter(Boolean).join(' · ') })),
      h('span', { className: 'seats' }, icon('users'), i.seats))));
    if (list.length > 80) $('[data-preview-rows]').append(h('li', { className: 'hint', textContent: `… e mais ${list.length - 80}` }));
    $('[data-import-submit] span').textContent = list.length ? `Importar ${list.length}` : 'Importar';
    $('[data-import-result]').textContent = '';
  }
  async function takeFile(file) {
    if (!file) return;
    try { showPreview(await GuestImport.readFile(file), file.name); } catch (err) { toast(err.message || 'Não consegui ler o arquivo.'); }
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
  importForm.addEventListener('submit', async (e) => {
    if (e.submitter?.value !== 'save') return;
    e.preventDefault();
    const out = $('[data-import-result]');
    const text = parsed?.length ? GuestImport.toLines(parsed) : importForm.text.value;
    if (!text.trim()) { out.textContent = 'Escolha uma planilha ou cole a lista.'; return; }
    try {
      const { created, errors } = await api('/api/admin/invites/import', { method: 'POST', body: { text } });
      if (errors.length) {
        out.textContent = `${plural(created, 'convite importado', 'convites importados')}. Problemas: ${errors.join(' · ')}`;
      } else {
        resetImport();
        importDialog.close();
      }
      toast(`${plural(created, 'convite importado', 'convites importados')}`);
      await refresh();
      openTab('invites');
    } catch (err) { out.textContent = err.message; }
  });

  /* ---------- opening (how the invitation opens) ---------- */
  const OPENINGS = [
    { id: 'envelope', name: 'Envelope com lacre', text: 'Lacre de cera P&S, forro de ipês e a carta que desdobra em três.', preview: '/conceitos/envelope' },
    { id: 'fita', name: 'Fita e papel vegetal', text: 'Laço de cetim e flores secas do cerrado; o papel vegetal se levanta.', preview: '/conceitos/fita' },
    { id: 'postal', name: 'Postal do cerrado', text: 'A foto de vocês como postal com selo de ipê; vira e mostra o convite.', preview: '/conceitos/postal' },
  ];
  const openingName = (id) => OPENINGS.find((o) => o.id === id)?.name || id;
  let defaultOpening = 'envelope';

  function renderOpenings() {
    const box = $('[data-openings]');
    const cards = OPENINGS.map((o) => {
      const input = h('input', { type: 'radio', name: 'opening-default', value: o.id, checked: o.id === defaultOpening });
      input.addEventListener('change', () => saveOpening(o.id));
      return h('label', { className: 'opening' },
        input,
        h('img', { src: `/img/aberturas/abertura-${o.id}-300w.jpg`, alt: '', width: 300, height: 533, loading: 'lazy' }),
        h('span', { className: 'opening__body' },
          h('strong', { textContent: o.name }),
          h('p', { textContent: o.text }),
          h('a', { href: o.preview, target: '_blank', rel: 'noopener', onclick: (e) => e.stopPropagation() }, 'Ver como fica', icon('external'))),
        h('span', { className: 'pill pill--yes opening__check' }, icon('check'), 'Em uso'));
    });
    stagger(cards);
    box.replaceChildren(...cards);
    // per-invite select in the edit dialog
    const sel = $('[data-opening-select]');
    sel.replaceChildren(
      h('option', { value: '', textContent: `Padrão (${openingName(defaultOpening)})` }),
      ...OPENINGS.map((o) => h('option', { value: o.id, textContent: o.name })));
    renderOverrides();
  }

  function renderOverrides() {
    const own = invites.filter((i) => i.opening && i.opening !== defaultOpening);
    $('[data-opening-overrides]').textContent = own.length
      ? `${own.length} ${own.length === 1 ? 'convite tem' : 'convites têm'} abertura própria: ${own.map((i) => `${i.name} (${openingName(i.opening)})`).join(', ')}.`
      : '';
  }

  async function loadOpening() {
    ({ opening: defaultOpening } = await api('/api/admin/settings'));
    renderOpenings();
  }

  async function saveOpening(id) {
    const box = $('[data-openings]');
    box.classList.add('is-saving');
    try {
      ({ opening: defaultOpening } = await api('/api/admin/settings', { method: 'PUT', body: { opening: id } }));
      toast(`Abertura: ${openingName(defaultOpening)}. Os links já abrem assim.`);
    } catch (err) {
      toast(err.message);
    } finally {
      box.classList.remove('is-saving');
      renderOpenings();
    }
  }

  /* ---------- edit invite ---------- */
  const dialog = $('[data-edit-dialog]');
  const editForm = $('[data-edit-form]');
  let editing = null;
  function editInvite(inv) {
    editing = inv;
    editForm.name.value = inv.name;
    editForm.seats.value = inv.seats;
    editForm.phone.value = inv.phone || '';
    editForm.notes.value = inv.notes || '';
    editForm.lang.value = inv.lang || 'pt';
    editForm.gift_mode.value = inv.gift_mode || 'items';
    editForm.opening.value = inv.opening || '';
    editForm.status.value = inv.status;
    editForm.guests.value = joinNames(inv.guests || []);
    $('[data-edit-error]').textContent = '';
    renderSpecial({});
    dialog.showModal();
    api(`/api/admin/invites/${inv.id}/prices`).then((prices) => { if (editing === inv) renderSpecial(prices); }).catch(() => {});
  }

  // One input per gift: empty = normal price.
  function renderSpecial(prices) {
    const box = $('[data-special-list]');
    box.replaceChildren(...catalog.map((item) => h('div', { className: 'special__row' },
      h('span', {}, item.title, h('small', { textContent: `normal ${brl(Math.round(item.price * 100))}` })),
      h('label', { className: 'field field--prefix' },
        h('span', { className: 'sr-only', textContent: `Preço especial de ${item.title}` }),
        h('i', { textContent: 'R$' }),
        h('input', {
          type: 'number', min: 1, step: '0.01', inputMode: 'decimal', name: `price-${item.id}`, placeholder: String(item.price),
          value: prices[item.id] ?? '', dataset: { item: item.id },
        })))));
    const n = Object.keys(prices).length;
    $('[data-special-count]').textContent = n ? `· ${n}` : '';
    $('[data-special]').open = n > 0;
  }
  editForm.addEventListener('submit', async (e) => {
    if (e.submitter?.value !== 'save') return;
    e.preventDefault();
    try {
      await api(`/api/admin/invites/${editing.id}`, {
        method: 'PATCH',
        body: {
          name: editForm.name.value,
          seats: editForm.seats.value,
          phone: editForm.phone.value,
          notes: editForm.notes.value,
          lang: editForm.lang.value,
          gift_mode: editForm.gift_mode.value,
          opening: editForm.opening.value,
          status: editForm.status.value,
          guests: editForm.guests.value,
        },
      });
      const prices = Object.fromEntries($$('[data-special-list] input').map((i) => [i.dataset.item, i.value]));
      if (Object.keys(prices).length) await api(`/api/admin/invites/${editing.id}/prices`, { method: 'PUT', body: { prices } });
      dialog.close();
      toast('Convite atualizado');
      refresh();
    } catch (err) { $('[data-edit-error]').textContent = err.message; }
  });
  $('[data-edit-delete]').addEventListener('click', async () => {
    if (!editing || !confirm(`Excluir o convite de ${editing.name}? O link dele para de funcionar.`)) return;
    try {
      await api(`/api/admin/invites/${editing.id}`, { method: 'DELETE' });
      dialog.close();
      toast('Convite excluído');
      refresh();
    } catch (err) { $('[data-edit-error]').textContent = err.message; }
  });

  /* ---------- merge: several invites become one (one link for the whole family) ---------- */
  const mergeDialog = $('[data-merge-dialog]');
  const mergeForm = $('[data-merge-form]');
  const picked = () => invites.filter((i) => selected.has(i.id));
  $('[data-merge-clear]').addEventListener('click', () => setSelecting(false));
  $('[data-merge-open]').addEventListener('click', () => {
    const list = picked();
    if (list.length < 2) return;
    const names = list.flatMap((i) => (i.guests?.length ? i.guests : [i.name]));
    const seats = list.reduce((n, i) => n + Number(i.seats), 0);
    $('[data-merge-who]').textContent = `${joinNames(names)} · ${people(seats)}`;
    mergeForm.name.value = list.length === 2 ? joinNames(list.map((i) => i.name)) : list[0].name;
    const sent = list.slice(1).filter((i) => i.opened_at);
    $('[data-merge-note]').textContent = `Fica valendo o link de “${list[0].name}”.`
      + (sent.length ? ` Atenção: ${joinNames(sent.map((i) => i.name))} já ${sent.length === 1 ? 'abriu o link' : 'abriram os links'}; ${sent.length === 1 ? 'esse link deixa' : 'esses links deixam'} de funcionar.` : ' Os outros links deixam de funcionar.');
    $('[data-merge-error]').textContent = '';
    mergeDialog.showModal();
  });
  mergeForm.addEventListener('submit', async (e) => {
    if (e.submitter?.value !== 'save') return;
    e.preventDefault();
    try {
      const out = await api('/api/admin/invites/merge', { method: 'POST', body: { ids: picked().map((i) => i.id), name: mergeForm.name.value } });
      mergeDialog.close();
      toast(`Convite único: ${out.name} (${people(out.seats)})`);
      selected.clear();
      await refresh();
      setSelecting(false);
    } catch (err) { $('[data-merge-error]').textContent = err.message; }
  });

  /* ---------------- received gifts ---------------- */
  const METHOD = { pix: { label: 'Pix', icon: 'pix' }, card: { label: 'Cartão', icon: 'card' }, manual: { label: 'Fora do site', icon: 'cash' } };

  async function loadGifts() {
    const gifts = await api('/api/admin/gifts');
    const list = $('[data-gift-rows]');
    const items = gifts.map((g) => {
      const m = METHOD[g.method] || { label: g.method, icon: 'gift' };
      const paid = g.status === 'paid';
      return h('li', { className: 'row' },
        h('span', { className: `gift-row__icon gift-row__icon--${g.method} row__av` }, icon(m.icon)),
        h('div', { className: 'row__main' },
          h('div', { className: 'row__top' },
            h('div', { className: 'name', textContent: g.guest_name || '—' }),
            h('span', { className: 'amount', textContent: brl(Number(g.amount_cents)) })),
          g.items ? h('div', { className: 'row__guests', textContent: g.items }) : null,
          h('div', { className: 'meta' },
            paid ? h('span', { className: 'pill pill--yes' }, icon('check'), 'Recebido')
              : h('span', { className: 'pill pill--pending' }, g.method === 'pix' ? 'Conferir no banco' : 'Pendente'),
            h('span', {}, icon(m.icon), m.label),
            h('span', {}, icon('calendar'), dateFmt.format(new Date(g.created_at))),
            g.invite_name && g.invite_name !== g.guest_name ? h('span', {}, icon('mail'), g.invite_name) : null),
          g.message ? h('div', { className: 'row__msg', textContent: `“${g.message}”` }) : null),
        h('div', { className: 'row__act' },
          !paid ? h('button', { className: 'act act--ok', type: 'button', onclick: () => setGift(g, 'paid') }, icon('check'), 'Confirmar recebimento')
            : g.method !== 'card' ? h('button', { className: 'act', type: 'button', onclick: () => setGift(g, 'pending') }, icon('undo'), 'Desfazer') : null,
          h('button', {
            className: 'act act--icon act--danger', type: 'button', title: 'Excluir', 'aria-label': 'Excluir este registro',
            onclick: async () => {
              if (!confirm('Excluir este registro de presente?')) return;
              await api(`/api/admin/gifts/${g.id}`, { method: 'DELETE' });
              toast('Registro excluído');
              refresh();
            },
          }, icon('trash'))));
    });
    stagger(items);
    list.replaceChildren(...items);
    $('[data-gift-empty]').hidden = gifts.length > 0;
  }

  async function setGift(g, status) {
    await api(`/api/admin/gifts/${g.id}`, { method: 'PATCH', body: { status } });
    toast(status === 'paid' ? 'Presente confirmado' : 'Marcado como pendente');
    refresh();
  }

  const giftDialog = $('[data-gift-dialog]');
  const giftForm = $('[data-add-gift]');
  $('[data-open-gift]').addEventListener('click', () => { giftForm.reset(); giftDialog.showModal(); setTimeout(() => giftForm.guest_name.focus(), 60); });
  giftForm.addEventListener('submit', async (e) => {
    if (e.submitter?.value !== 'save') return;
    e.preventDefault();
    try {
      await api('/api/admin/gifts', {
        method: 'POST',
        body: { guest_name: giftForm.guest_name.value, amount: giftForm.amount.value, message: giftForm.message.value },
      });
      giftDialog.close();
      toast('Presente registrado');
      await refresh();
      animateList($('[data-gift-rows]'));
    } catch (err) { toast(err.message); }
  });

  /* ---------------- gift list (catalog) ---------------- */
  let catalog = [];
  const giftPageUrl = `${location.origin}/presentes`;
  $('[data-giftpage-link]').href = giftPageUrl;
  $('[data-giftpage-link]').textContent = giftPageUrl.replace(/^https?:\/\//, '');
  $('[data-copy-giftpage]').addEventListener('click', () => copy(giftPageUrl, 'Link da lista copiado'));
  const TAG_LABEL = { popular: 'Mais pedido', cheap: 'Barato e útil' };

  async function loadCatalog() {
    catalog = await api('/api/admin/catalog');
    renderCatalog();
  }

  function renderCatalog() {
    const list = $('[data-catalog]');
    const items = catalog.map((item, idx) => h('li', { className: 'gift' },
      h('div', { className: 'gift__photo' },
        item.image ? h('img', { src: item.image, alt: '', loading: 'lazy' }) : icon('gift'),
        h('span', { className: 'gift__pos', textContent: idx + 1 }),
        h('div', { className: 'gift__tags' },
          item.tag ? h('span', { className: 'pill pill--gold' }, icon('spark'), TAG_LABEL[item.tag] || item.tag) : null)),
      h('div', { className: 'gift__body' },
        h('div', { className: 'gift__title', textContent: item.title }),
        h('div', { className: 'gift__price', textContent: brl(Math.round(item.price * 100)) }),
        h('div', { className: 'gift__meta' },
          item.repeatable ? h('span', {}, icon('layers'), 'em cotas') : null,
          item.special_prices ? h('span', { style: 'color:var(--accent)' }, icon('tag'), plural(item.special_prices, 'preço especial', 'preços especiais')) : null)),
      h('div', { className: 'gift__actions' },
        h('button', { className: 'act act--icon', type: 'button', title: 'Subir', 'aria-label': `Subir ${item.title}`, disabled: idx === 0, onclick: () => move(idx, -1) }, icon('up')),
        h('button', { className: 'act act--icon', type: 'button', title: 'Descer', 'aria-label': `Descer ${item.title}`, disabled: idx === catalog.length - 1, onclick: () => move(idx, 1) }, icon('down')),
        h('button', { className: 'act act--icon', type: 'button', title: 'Editar', 'aria-label': `Editar ${item.title}`, onclick: () => editItem(item) }, icon('pencil')),
        h('button', {
          className: 'act act--icon act--danger', type: 'button', title: 'Excluir', 'aria-label': `Excluir ${item.title}`,
          onclick: async () => {
            if (!confirm(`Tirar “${item.title}” da lista?${item.special_prices ? ' Os preços especiais dele também saem.' : ''}`)) return;
            await api(`/api/admin/catalog/${item.id}`, { method: 'DELETE' });
            toast('Presente removido da lista');
            loadCatalog();
          },
        }, icon('trash')))));
    stagger(items);
    list.replaceChildren(...items);
    $('[data-catalog-empty]').hidden = catalog.length > 0;
    $('[data-catalog-sub]').textContent = plural(catalog.length, 'presente', 'presentes');
    $('[data-count="catalog"]').textContent = catalog.length || '';
  }

  async function move(idx, delta) {
    const ids = catalog.map((i) => i.id);
    [ids[idx], ids[idx + delta]] = [ids[idx + delta], ids[idx]];
    catalog = await api('/api/admin/catalog/order', { method: 'PUT', body: { ids } });
    renderCatalog();
  }

  const itemDialog = $('[data-item-dialog]');
  const itemForm = $('[data-item-form]');
  const preview = $('[data-item-preview]');
  let editingItem = null;
  let photo = { data: null, remove: false };

  function showPhoto(src) {
    preview.hidden = !src;
    if (src) preview.src = src; else preview.removeAttribute('src');
    $('[data-item-nophoto]').hidden = Boolean(src);
    $('[data-item-remove-photo]').hidden = !src;
  }

  function editItem(item) {
    editingItem = item;
    photo = { data: null, remove: false };
    itemForm.reset();
    $('[data-item-heading]').textContent = item ? 'Editar presente' : 'Novo presente';
    $('[data-item-error]').textContent = '';
    if (item) {
      itemForm.title_pt.value = item.titles.pt || '';
      itemForm.desc_pt.value = item.descriptions.pt || '';
      for (const lang of ['en', 'es']) {
        itemForm[`title_${lang}`].value = item.titles[lang] || '';
        itemForm[`desc_${lang}`].value = item.descriptions[lang] || '';
      }
      itemForm.price.value = item.price;
      itemForm.tag.value = item.tag || '';
      itemForm.repeatable.checked = item.repeatable;
    }
    showPhoto(item?.image || null);
    itemDialog.showModal();
  }
  $$('[data-add-item]').forEach((b) => b.addEventListener('click', () => editItem(null)));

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
  $$('[data-item-file]').forEach((input) => input.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      photo = { data: await shrink(file), remove: false };
      showPhoto(photo.data);
    } catch { toast('Não consegui abrir essa foto. Tente JPG ou PNG.'); }
    e.target.value = '';
  }));
  $('[data-item-remove-photo]').addEventListener('click', () => { photo = { data: null, remove: true }; showPhoto(null); });

  itemForm.addEventListener('submit', async (e) => {
    if (e.submitter?.value !== 'save') return;
    e.preventDefault();
    const body = {
      title: { pt: itemForm.title_pt.value, en: itemForm.title_en.value, es: itemForm.title_es.value },
      description: { pt: itemForm.desc_pt.value, en: itemForm.desc_en.value, es: itemForm.desc_es.value },
      price: itemForm.price.value,
      tag: itemForm.tag.value,
      repeatable: itemForm.repeatable.checked,
      ...(photo.data && { image_data: photo.data }),
      ...(photo.remove && { remove_image: true }),
    };
    const btn = $('[data-item-save]');
    btn.disabled = true;
    try {
      await api(editingItem ? `/api/admin/catalog/${editingItem.id}` : '/api/admin/catalog', { method: editingItem ? 'PATCH' : 'POST', body });
      itemDialog.close();
      toast(editingItem ? 'Presente atualizado' : 'Presente adicionado à lista');
      await loadCatalog();
      if (!editingItem) animateList($('[data-catalog]'));
    } catch (err) {
      $('[data-item-error]').textContent = err.message;
    } finally { btn.disabled = false; }
  });

  /* ---------------- the site: texts, photos, order, music, details ---------------- */
  const TEXT_GROUPS = [
    ['Abertura do convite', 'mail', [
      ['open.line', 'Frase abaixo dos nomes · envelope e postal'], ['open.fitaLine', 'Frase abaixo dos nomes · fita'],
      ['open.question', 'Pergunta'], ['open.yes', 'Botão de quem vai'], ['open.no', 'Botão de quem não vai'],
      ['open.doneNoText', 'Depois que alguém diz que não vai'], ['open.pixText', 'Texto do presente em Pix']]],
    ['Capa', 'home', [['hero.lead', 'Frase abaixo dos nomes'], ['hero.where', 'Linha da cerimônia'], ['giftpage.lead', 'Frase da página /presentes']]],
    ['Carta', 'note', [['letter.title', 'Título'], ['letter.p1', 'Primeiro parágrafo'], ['letter.p2', 'Segundo parágrafo'], ['letter.p3', 'Terceiro parágrafo']]],
    ['Legendas das fotos', 'image', [['photo.cap1', 'Foto da esquerda'], ['photo.cap2', 'Foto da direita']]],
    ['O grande dia', 'calendar', [['day.ceremony', 'Cerimônia'], ['day.reception', 'Recepção'], ['day.dress', 'Traje'], ['day.travelTitle', 'Como chegar · título'], ['day.travelText', 'Como chegar · texto'], ['day.foot', 'Linha no fim']]],
    ['Presentes', 'gift', [['gifts.title', 'Título'], ['gifts.lead', 'Texto'], ['simple.title', 'Título de “só contribuição”'], ['simple.text', 'Texto de “só contribuição”']]],
    ['Resposta e fim da página', 'heart', [['rsvp.yesTitle', 'Título de quem confirmou'], ['rsvp.noText', 'Texto de quem não vai'], ['footer.title', 'Despedida'], ['footer.text', 'Texto da despedida']]],
  ];
  const PHOTOS = [
    ['hero1', 'Capa 1', '/img/site/hero.jpg'], ['hero2', 'Capa 2', '/img/site/story-2.jpg'], ['hero3', 'Capa 3', '/img/site/rings.jpg'], ['hero4', 'Capa 4', '/img/site/story-3.jpg'],
    ['story1', 'Carta · esquerda', '/img/site/story-1.jpg', 'photo.cap1'], ['story2', 'Carta · direita', '/img/site/story-2.jpg', 'photo.cap2'],
    ['ceremony', 'Cerimônia', '/img/site/ceremony.jpg'], ['reception', 'Recepção', '/img/site/reception.jpg'], ['dress', 'Traje', '/img/site/toast.jpg'], ['travel', 'Como chegar', '/img/gifts/passagens.jpg'],
    ['mexico', 'Presentes · México', '/img/site/mexico.jpg'], ['postal', 'Abertura · postal', '/img/site/hero.jpg'], ['thanks', 'Página de obrigado', '/img/site/thanks.jpg'],
  ];
  const SECTION_INFO = {
    letter: ['Carta', 'note', 'A carta com as duas fotos'],
    day: ['O grande dia', 'calendar', 'Cerimônia, recepção, traje e como chegar'],
    gifts: ['Presentes', 'gift', 'A lista ou a contribuição'],
    rsvp: ['Confirmar presença', 'check-circle', 'Só para quem tem convite'],
  };
  let site = null; // saved on the server
  let draft = null; // what the couple is typing (texts, order, hidden, info)
  let textLang = 'pt';
  const defaultText = (lang, key) => window.I18N[lang]?.[key] ?? window.I18N.pt[key] ?? '';
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const editable = (s) => ({ texts: { pt: {}, en: {}, es: {}, ...clone(s.texts || {}) }, order: [...s.order], hidden: [...s.hidden], info: infoValues(s) });

  function infoValues(s) {
    const base = clone(cfg); // config.js already carries the saved details
    for (const [k, v] of Object.entries(s.info || {})) base[k] = v && typeof v === 'object' ? { ...base[k], ...v } : v;
    return {
      couple: base.couple, date: base.date, rsvpDeadline: base.rsvpDeadline, cityShort: base.cityShort,
      ceremony: base.ceremony, party: base.party, dressCode: base.dressCode, whatsapp: base.whatsapp,
    };
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const isDirty = () => site && draft && !same(draft, editable(site));
  function checkDirty() { $('[data-save-bar]').hidden = !isDirty(); }
  addEventListener('beforeunload', (e) => { if (isDirty()) e.preventDefault(); });

  async function loadSite() {
    site = await api('/api/admin/site');
    draft = editable(site);
    renderSite();
  }
  function renderSite() { renderTexts(); renderPhotos(); renderOrder(); renderMusic(); renderInfo(); checkDirty(); }

  function openSiteTab(key) {
    $$('[data-site-tab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.siteTab === key)));
    $$('[data-site-panel]').forEach((p) => {
      const on = p.dataset.sitePanel === key;
      p.hidden = !on;
      if (on && !reduced) { p.classList.remove('is-entering'); void p.offsetWidth; p.classList.add('is-entering'); }
    });
    const list = { photos: '[data-photos]', order: '[data-order]', opening: '[data-openings]' }[key];
    if (list) animateList($(list));
  }
  $$('[data-site-tab]').forEach((t) => t.addEventListener('click', () => { openSiteTab(t.dataset.siteTab); t.scrollIntoView({ block: 'nearest', inline: 'center', behavior: reduced ? 'auto' : 'smooth' }); }));

  /* texts: each field shows the text as it is now; typing keeps it as the couple's own version */
  const setText = (key, value) => {
    const texts = draft.texts[textLang];
    if (!value.trim() || value.trim() === defaultText(textLang, key)) delete texts[key]; else texts[key] = value;
    checkDirty();
  };
  function fit(area) { area.style.height = 'auto'; area.style.height = `${area.scrollHeight + 2}px`; }
  function textField(key, label) {
    const field = h('label', { className: 'field text-field' });
    const undo = h('button', { className: 'text-field__undo', type: 'button', title: 'Voltar ao texto original', 'aria-label': `Voltar “${label}” ao texto original` }, icon('undo'), 'original');
    const area = h('textarea', { rows: 1, maxLength: 1500, value: draft.texts[textLang][key] ?? defaultText(textLang, key) });
    const mark = () => { field.classList.toggle('is-own', key in draft.texts[textLang]); };
    area.addEventListener('input', () => { setText(key, area.value); fit(area); mark(); });
    undo.addEventListener('click', (e) => { e.preventDefault(); area.value = defaultText(textLang, key); setText(key, ''); fit(area); mark(); });
    field.append(h('span', {}, label, undo), area);
    mark();
    return field;
  }
  function renderTexts() {
    const open = new Set($$('[data-text-groups] details[open]').map((d) => d.dataset.group));
    const first = !$('[data-text-groups] details');
    $('[data-text-groups]').replaceChildren(...TEXT_GROUPS.map(([title, ico, keys], i) => {
      const d = h('details', { className: 'card text-group', dataset: { group: title }, open: first ? i === 0 : open.has(title) },
        h('summary', {}, icon(ico), h('span', { textContent: title }), icon('down', 'fold__chev')),
        h('div', { className: 'text-group__body' }, keys.map(([key, label]) => textField(key, label))));
      d.addEventListener('toggle', () => { if (d.open) $$('textarea', d).forEach(fit); });
      return d;
    }));
    requestAnimationFrame(() => $$('[data-text-groups] details[open] textarea').forEach(fit));
  }
  $$('[data-text-lang]').forEach((b) => b.addEventListener('click', () => {
    textLang = b.dataset.textLang;
    $$('[data-text-lang]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderTexts();
  }));

  /* photos: saved as soon as they are picked */
  function renderPhotos() {
    const list = $('[data-photos]');
    const items = PHOTOS.map(([slot, label, original, caption]) => {
      const own = site.photos[slot];
      const input = h('input', { type: 'file', accept: 'image/*', hidden: true });
      const card = h('li', { className: `photo${own ? ' is-own' : ''}` },
        h('label', { className: 'photo__frame', title: `Trocar ${label}` }, input,
          h('img', { src: own || original, alt: '', loading: 'lazy' }),
          h('span', { className: 'photo__change' }, icon('upload'), 'Trocar')),
        h('div', { className: 'photo__foot' }, h('b', { textContent: label }),
          own ? h('button', { className: 'text-field__undo', type: 'button', style: 'display:inline-flex', onclick: () => changePhoto(slot, null, card) }, icon('undo'), 'original') : h('small', { textContent: 'original' })));
      if (caption) {
        card.append(h('label', { className: 'field photo__caption' }, h('span', { className: 'sr-only', textContent: `Legenda de ${label}` }),
          h('input', { value: draft.texts.pt[caption] ?? defaultText('pt', caption), maxLength: 80, placeholder: 'Legenda', oninput: (e) => {
            const v = e.target.value;
            for (const l of ['pt', 'en', 'es']) { if (!v.trim() || v.trim() === defaultText(l, caption)) delete draft.texts[l][caption]; else draft.texts[l][caption] = v; }
            checkDirty();
          } })));
      }
      input.addEventListener('change', () => { if (input.files[0]) changePhoto(slot, input.files[0], card); });
      return card;
    });
    stagger(items);
    list.replaceChildren(...items);
  }
  async function changePhoto(slot, file, card) {
    card.classList.add('is-busy');
    try {
      const saved = file
        ? await api('/api/admin/site/photo', { method: 'POST', body: { slot, image_data: await shrink(file, 1800, 1_400_000) } })
        : await api(`/api/admin/site/photo/${slot}`, { method: 'DELETE' });
      site = { ...site, photos: saved.photos };
      renderPhotos();
      toast(file ? 'Foto trocada no site' : 'Foto original de volta');
    } catch (err) {
      card.classList.remove('is-busy');
      toast(err.message === 'Failed to fetch' ? 'Sem conexão. Tente de novo.' : err.message || 'Não consegui abrir essa foto. Tente JPG ou PNG.');
    }
  }

  /* order: up/down, and a switch that hides a part of the site */
  function renderOrder() {
    const fixed = (name, ico, text) => h('li', { className: 'order__row is-fixed' }, h('span', { className: 'order__icon' }, icon(ico)), h('div', {}, h('b', { textContent: name }), h('small', { textContent: text })), icon('lock'));
    const rows = draft.order.map((key, i) => {
      const [name, ico, text] = SECTION_INFO[key];
      const off = draft.hidden.includes(key);
      const shift = (d) => { const o = draft.order; [o[i], o[i + d]] = [o[i + d], o[i]]; renderOrder(); checkDirty(); $(`[data-order] [data-key="${key}"] .act:not(:disabled)`)?.focus(); };
      return h('li', { className: `order__row${off ? ' is-off' : ''}`, dataset: { key } },
        h('span', { className: 'order__icon' }, icon(ico)),
        h('div', {}, h('b', { textContent: name }), h('small', { textContent: text })),
        key === 'rsvp' ? null : h('label', { className: 'switch', title: off ? 'Mostrar' : 'Esconder' },
          h('input', { type: 'checkbox', checked: !off, 'aria-label': `Mostrar ${name}`, onchange: (e) => {
            draft.hidden = e.target.checked ? draft.hidden.filter((k) => k !== key) : [...draft.hidden, key];
            renderOrder(); checkDirty();
          } }), h('span', { className: 'switch__ui', 'aria-hidden': 'true' })),
        h('span', { className: 'order__move' },
          h('button', { className: 'act act--icon', type: 'button', disabled: i === 0, 'aria-label': `Subir ${name}`, onclick: () => shift(-1) }, icon('up')),
          h('button', { className: 'act act--icon', type: 'button', disabled: i === draft.order.length - 1, 'aria-label': `Descer ${name}`, onclick: () => shift(1) }, icon('down'))));
    });
    $('[data-order]').replaceChildren(fixed('Capa', 'home', 'Nomes, data e as fotos que se alternam'), ...rows, fixed('Despedida', 'heart', 'O fim da página'));
  }

  /* music */
  let preview2 = null;
  function renderMusic(busy = '') {
    preview2?.pause();
    preview2 = null;
    const m = site.music;
    const input = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.aac,.ogg,.wav', hidden: true });
    input.addEventListener('change', () => { if (input.files[0]) sendMusic(input.files[0]); });
    const box = $('[data-music]');
    if (!m) {
      box.replaceChildren(h('label', { className: 'drop' }, input,
        h('span', { className: 'drop__icon' }, icon('music')),
        h('strong', { textContent: busy || 'Escolher uma música' }),
        h('span', { textContent: 'MP3 ou M4A do celular ou do computador · até 12 MB' })));
      return;
    }
    const playBtn = h('button', { className: 'music-card__play', type: 'button', 'aria-label': 'Ouvir' }, icon('play'));
    playBtn.addEventListener('click', () => {
      preview2 ||= Object.assign(new Audio(m.src), { onended: () => playBtn.replaceChildren(icon('play')) });
      if (preview2.paused) { preview2.play(); playBtn.replaceChildren(icon('pause')); } else { preview2.pause(); playBtn.replaceChildren(icon('play')); }
    });
    box.replaceChildren(h('div', { className: 'music-card__row' }, playBtn,
      h('div', { className: 'music-card__name' }, h('b', { textContent: busy || m.name }), h('small', { textContent: 'Tocando no convite e no site' })),
      h('div', { className: 'music-card__actions' },
        h('label', { className: 'btn btn--ghost btn--sm' }, input, icon('upload'), 'Trocar'),
        h('button', { className: 'btn btn--danger-quiet btn--sm', type: 'button', onclick: removeMusic }, icon('trash'), 'Tirar'))));
  }
  const AUDIO_EXT = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', wav: 'audio/wav' };
  async function sendMusic(file) {
    if (file.size > 12 * 1024 * 1024) { toast('Música grande demais (até 12 MB).'); return; }
    renderMusic('Enviando a música…');
    try {
      const type = file.type.startsWith('audio/') ? file.type : AUDIO_EXT[file.name.split('.').pop().toLowerCase()] || file.type || 'application/octet-stream';
      const res = await fetch('/api/admin/site/music', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': type, 'X-File-Name': encodeURIComponent(file.name) }, body: file });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Não consegui enviar a música.');
      site = { ...site, music: data.music };
      toast('Música no convite');
    } catch (err) { toast(err.message); }
    renderMusic();
  }
  async function removeMusic() {
    if (!confirm('Tirar a música do convite e do site?')) return;
    const data = await api('/api/admin/site/music', { method: 'DELETE' });
    site = { ...site, music: data.music };
    renderMusic();
    toast('Música removida');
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

  $('[data-site-discard]').addEventListener('click', () => { draft = editable(site); renderSite(); toast('Alterações descartadas'); });
  $('[data-site-save]').addEventListener('click', saveSite);
  async function saveSite() {
    const btn = $('[data-site-save]');
    if (!infoForm.checkValidity()) { openSiteTab('info'); infoForm.reportValidity(); return; }
    btn.disabled = true;
    try {
      site = await api('/api/admin/site', { method: 'PUT', body: draft });
      draft = editable(site);
      renderSite();
      toast('Salvo. O site já está assim.');
    } catch (err) { toast(err.message); } finally { btn.disabled = false; }
  }

  /* ---------------- boot ---------------- */
  async function refresh() {
    const [list] = await Promise.all([api('/api/admin/invites'), loadSummary(), loadGifts()]);
    invites = list;
    renderInvites();
    renderBoard();
    renderOverrides();
  }

  async function boot() {
    try {
      await api('/api/admin/me');
    } catch {
      show('login');
      return;
    }
    show('dashboard');
    stagger($$('.kpis > .kpi'));
    await Promise.all([loadOpening(), loadCatalog(), refresh(), loadSite()]);
    openTab(fromHash(), { push: false });
  }

  boot();
})();
