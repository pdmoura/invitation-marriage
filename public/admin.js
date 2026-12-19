(() => {
  const cfg = window.WEDDING;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const brl = (cents) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
  const dateFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const people = (n) => `${n} ${n === 1 ? 'pessoa' : 'pessoas'}`;
  const phoneFmt = (digits) => {
    const m = String(digits).match(/^55(\d{2})(\d{4,5})(\d{4})$/);
    return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${digits}`;
  };

  // Small DOM builder: h('td', { className: 'x' }, 'text', childNode)
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) el[k] = v;
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
    return el;
  }

  let toastTimer;
  function toast(text) {
    const el = $('[data-toast]');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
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

  function show(view) {
    $$('[data-view]').forEach((el) => (el.hidden = el.dataset.view !== view));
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
  $('[data-logout]').addEventListener('click', async () => {
    await api('/api/admin/logout', { method: 'POST' }).catch(() => {});
    show('login');
  });

  /* ---------------- tabs ---------------- */
  $$('[data-tab]').forEach((tab) =>
    tab.addEventListener('click', () => {
      $$('[data-tab]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      $$('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== tab.dataset.tab));
    }),
  );

  /* ---------------- summary ---------------- */
  async function loadSummary() {
    const { invites: i, money: m } = await api('/api/admin/summary');
    const set = (key, value) => { const el = $(`[data-s="${key}"]`); if (el) el.textContent = value; };
    set('confirmedPeople', i.confirmedPeople);
    set('seats', i.seats);
    set('confirmedInvites', i.confirmedInvites);
    set('pendingSeats', i.pendingSeats);
    set('declinedSeats', i.declinedSeats);
    set('total', i.total);
    set('opened', i.opened);
    set('pendingInvites', i.pendingInvites);
    set('received', brl(m.receivedCents));
    set('card', brl(m.cardCents));
    set('pix', brl(m.pixCents));
    set('manual', brl(m.manualCents));
    set('pendingPix', brl(m.pendingPixCents));
    set('pendingPixText', m.pendingPixCount
      ? `${m.pendingPixCount} ${m.pendingPixCount === 1 ? 'aviso' : 'avisos'} de Pix — confira no app do banco`
      : 'Nenhum aviso de Pix pendente');
    const pct = (n) => (i.seats ? `${Math.min(100, (n / i.seats) * 100)}%` : '0%');
    $('[data-bar="yes"]').style.width = pct(i.confirmedPeople);
    $('[data-bar="no"]').style.width = pct(i.declinedSeats);
  }

  /* ---------------- invites ---------------- */
  let invites = [];
  let filter = 'all';
  let search = '';
  const selected = new Set(); // invite ids ticked to be merged
  const joinNames = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} e ${list[list.length - 1]}` : list[0] || '');

  // WhatsApp message in the invite's language.
  const LANG_INFO = { pt: { flag: '🇧🇷', locale: 'pt-BR' }, en: { flag: '🇺🇸', locale: 'en-US' }, es: { flag: '🇪🇸', locale: 'es-ES' } };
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

  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg); } catch { prompt('Copie:', text); }
  }

  function statusBadge(inv) {
    if (inv.status === 'yes') return h('span', { className: 'badge badge--yes', textContent: `✓ ${people(inv.confirmed_count)}` });
    if (inv.status === 'no') return h('span', { className: 'badge badge--no', textContent: 'Não vai' });
    return h('span', { className: 'badge badge--pending', textContent: 'Aguardando' });
  }

  function renderInvites() {
    const q = search.toLowerCase();
    const rows = invites.filter((inv) => {
      if (filter === 'unopened' ? inv.opened_at : filter !== 'all' && inv.status !== filter) return false;
      return !q || [inv.name, inv.phone, inv.notes, inv.guest_names].some((v) => String(v || '').toLowerCase().includes(q));
    });
    const tbody = $('[data-invite-rows]');
    tbody.replaceChildren(
      ...rows.map((inv) =>
        h('tr', { className: selected.has(inv.id) ? 'is-picked' : '' },
          h('td', { className: 'pick' },
            h('input', {
              type: 'checkbox', checked: selected.has(inv.id), title: 'Selecionar para juntar', ariaLabel: `Selecionar ${inv.name}`,
              onchange: (e) => { if (e.target.checked) selected.add(inv.id); else selected.delete(inv.id); renderInvites(); },
            })),
          h('td', {},
            h('div', { className: 'cell-title', textContent: inv.name }),
            inv.guests?.length ? h('div', { className: 'cell-guests', textContent: joinNames(inv.guests) }) : null,
            h('div', { className: 'cell-sub', textContent: inv.phone ? phoneFmt(inv.phone) : 'sem WhatsApp' })),
          h('td', { dataset: { label: 'Pessoas' }, textContent: inv.seats }),
          h('td', { dataset: { label: 'Idioma' }, textContent: `${(LANG_INFO[inv.lang] || LANG_INFO.pt).flag} ${(inv.lang || 'pt').toUpperCase()}` }),
          h('td', { dataset: { label: 'Presentes' } },
            inv.gift_mode === 'simple' ? '💛 Só contribuição' : '🎁 Lista',
            inv.special_prices ? h('div', { className: 'cell-sub', textContent: `${inv.special_prices} ${inv.special_prices === 1 ? 'preço especial' : 'preços especiais'}` }) : null),
          h('td', { dataset: { label: 'Resposta' } },
            statusBadge(inv),
            h('div', { className: 'cell-sub', textContent: inv.opened_at ? '👀 abriu o convite' : 'ainda não abriu' })),
          h('td', { dataset: { label: 'Observações' }, className: inv.notes ? '' : 'cell-sub', textContent: inv.notes || '—' }),
          h('td', { dataset: { label: 'Presentes' }, className: 'money', textContent: inv.gift_cents ? brl(inv.gift_cents) : '—' }),
          h('td', {},
            h('div', { className: 'actions' },
              h('button', { className: 'act', type: 'button', textContent: 'Copiar link', onclick: () => copy(inv.link, 'Link copiado!') }),
              h('a', {
                className: 'act act--wa', target: '_blank', rel: 'noopener', textContent: 'Enviar no WhatsApp',
                href: `https://wa.me/${inv.phone || ''}?text=${encodeURIComponent(inviteMessage(inv))}`,
              }),
              h('button', { className: 'act', type: 'button', textContent: 'Editar', onclick: () => editInvite(inv) }),
              h('button', {
                className: 'act act--danger', type: 'button', textContent: 'Excluir',
                onclick: async () => {
                  if (!confirm(`Excluir o convite de ${inv.name}?`)) return;
                  await api(`/api/admin/invites/${inv.id}`, { method: 'DELETE' });
                  toast('Convite excluído');
                  refresh();
                },
              }))),
        ),
      ),
    );
    for (const id of selected) if (!invites.some((i) => i.id === id)) selected.delete(id);
    $('[data-merge-bar]').hidden = selected.size < 2;
    $('[data-merge-count]').textContent = `${selected.size} convites selecionados`;
    $('[data-invite-empty]').hidden = rows.length > 0;
    $('[data-invite-empty]').textContent = invites.length ? 'Nenhum convite com esse filtro.' : 'Nenhum convite ainda. Adicione o primeiro acima 👆';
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

  const ago = (iso) => {
    if (!iso) return '';
    const days = Math.floor((Date.now() - new Date(iso)) / 864e5);
    return days <= 0 ? 'hoje' : days === 1 ? 'ontem' : `há ${days} dias`;
  };

  function renderBoard() {
    const groups = { yes: [], pending: [], no: [] };
    for (const inv of invites) (groups[inv.status] || groups.pending).push(inv);
    const seats = (list, pick = (i) => i.seats) => list.reduce((n, i) => n + Number(pick(i) || 0), 0);
    const count = {
      yes: `${people(seats(groups.yes, (i) => i.confirmed_count))} · ${groups.yes.length} ${groups.yes.length === 1 ? 'convite' : 'convites'}`,
      pending: `${people(seats(groups.pending))} · ${groups.pending.filter((i) => i.opened_at).length} abriram e não responderam`,
      no: `${people(seats(groups.no))} · ${groups.no.length} ${groups.no.length === 1 ? 'convite' : 'convites'}`,
    };
    // Pending: people who opened the link first (they are one nudge away), then the rest.
    groups.pending.sort((a, b) => Boolean(b.opened_at) - Boolean(a.opened_at) || a.name.localeCompare(b.name, 'pt'));
    groups.yes.sort((a, b) => String(b.responded_at).localeCompare(String(a.responded_at)));
    groups.no.sort((a, b) => a.name.localeCompare(b.name, 'pt'));
    for (const key of Object.keys(groups)) {
      $(`[data-board-count="${key}"]`).textContent = count[key];
      const list = $(`[data-board="${key}"]`);
      list.replaceChildren(...groups[key].map((inv) => h('li', { className: 'board__item' },
        h('div', {},
          h('div', { className: 'cell-title', textContent: inv.name }),
          h('div', { className: 'cell-sub', textContent:
            key === 'yes' ? `confirmou ${ago(inv.responded_at)}`
              : key === 'no' ? `respondeu ${ago(inv.responded_at)}`
                : inv.opened_at ? `👀 abriu ${ago(inv.opened_at)}` : 'ainda não abriu o link' })),
        h('div', { className: 'board__right' },
          h('span', { className: 'board__seats', title: 'pessoas', textContent: key === 'yes' ? inv.confirmed_count : inv.seats }),
          key === 'pending' && inv.phone
            ? h('a', { className: 'act act--wa', target: '_blank', rel: 'noopener', textContent: 'Lembrar',
                href: `https://wa.me/${inv.phone}?text=${encodeURIComponent(inv.opened_at ? reminderMessage(inv) : inviteMessage(inv))}` })
            : null),
      )));
      if (!groups[key].length) list.append(h('li', { className: 'board__empty', textContent: key === 'pending' && invites.length ? 'Todo mundo respondeu 🎉' : '—' }));
    }
  }

  $('[data-invite-search]').addEventListener('input', (e) => { search = e.target.value; renderInvites(); });
  $$('[data-invite-filters] [data-filter]').forEach((chip) =>
    chip.addEventListener('click', () => {
      filter = chip.dataset.filter;
      $$('[data-invite-filters] [data-filter]').forEach((c) => c.setAttribute('aria-selected', String(c === chip)));
      renderInvites();
    }),
  );

  $('[data-add-invite]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    try {
      const inv = await api('/api/admin/invites', {
        method: 'POST',
        body: { name: form.name.value, seats: form.seats.value, phone: form.phone.value, lang: form.lang.value, gift_mode: form.gift_mode.value },
      });
      form.name.value = '';
      form.phone.value = '';
      form.name.focus();
      toast(`Convite criado: ${inv.name}`);
      refresh();
    } catch (err) { toast(err.message); }
  });

  let parsed = null; // invites read from an uploaded file, waiting for "Importar"
  const LANG_LABEL = { pt: '🇧🇷 PT', en: '🇺🇸 EN', es: '🇪🇸 ES' };
  function showPreview(list, fileName) {
    parsed = list;
    const box = $('[data-preview]');
    box.hidden = false;
    const total = list.reduce((n, i) => n + i.seats, 0);
    $('[data-preview-title]').textContent = list.length
      ? `${fileName}: ${list.length} convites, ${people(total)}${list.some((i) => i.members?.length) ? ' (famílias juntas num convite só)' : ''}. Confira e toque em Importar.`
      : `${fileName}: não encontrei nomes. A primeira coluna precisa ter o nome do convite.`;
    $('[data-preview-rows]').replaceChildren(...list.slice(0, 50).map((i) => h('tr', {},
      h('td', {}, h('div', { textContent: i.name }), i.members?.length ? h('div', { className: 'cell-guests', textContent: joinNames(i.members) }) : null),
      h('td', { textContent: i.seats }), h('td', { textContent: i.phone || '—' }),
      h('td', { textContent: LANG_LABEL[i.lang] }), h('td', { textContent: i.mode === 'simples' ? '💛 Só contribuição' : '🎁 Lista' }))));
    if (list.length > 50) $('[data-preview-rows]').append(h('tr', {}, h('td', { colSpan: 5, className: 'cell-sub', textContent: `… e mais ${list.length - 50}` })));
    $('[data-import-submit]').textContent = list.length ? `Importar ${list.length} convites` : 'Importar';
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

  $('[data-import-form]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const out = $('[data-import-result]');
    const text = parsed?.length ? GuestImport.toLines(parsed) : form.text.value;
    if (!text.trim()) { out.textContent = 'Escolha uma planilha ou cole a lista.'; return; }
    try {
      const { created, errors } = await api('/api/admin/invites/import', { method: 'POST', body: { text } });
      out.textContent = `${created} convite(s) importado(s).${errors.length ? ' Problemas: ' + errors.join(' · ') : ''}`;
      if (!errors.length) {
        form.text.value = '';
        parsed = null;
        $('[data-preview]').hidden = true;
        $('[data-import-submit]').textContent = 'Importar';
        $('[data-import-file]').value = '';
      }
      toast(`${created} convites importados`);
      refresh();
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
    box.replaceChildren(...OPENINGS.map((o) => {
      const input = h('input', { type: 'radio', name: 'opening-default', value: o.id, checked: o.id === defaultOpening });
      input.addEventListener('change', () => saveOpening(o.id));
      return h('label', { className: 'opening' },
        input,
        h('img', { src: `/img/aberturas/abertura-${o.id}-300w.jpg`, alt: '', width: 300, height: 533, loading: 'lazy' }),
        h('span', { className: 'opening__body' },
          h('strong', {}, o.name, h('span', { className: 'badge badge--yes opening__check', textContent: 'Em uso' })),
          h('p', { textContent: o.text }),
          h('a', { href: o.preview, target: '_blank', rel: 'noopener', textContent: 'Ver como fica ↗', onclick: (e) => e.stopPropagation() })));
    }));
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
      toast(`Abertura salva: ${openingName(defaultOpening)}. Os links já abrem assim.`);
    } catch (err) {
      toast(err.message);
    } finally {
      box.classList.remove('is-saving');
      renderOpenings();
    }
  }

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
    box.replaceChildren(...catalog.map((item) => h('label', { className: 'special__row' },
      h('span', {}, item.title, h('small', { className: 'hint', textContent: ` normal ${brl(Math.round(item.price * 100))}` })),
      h('input', {
        type: 'number', min: 1, step: '0.01', inputMode: 'decimal', name: `price-${item.id}`, placeholder: String(item.price),
        value: prices[item.id] ?? '', dataset: { item: item.id },
      }))));
    const n = Object.keys(prices).length;
    $('[data-special-count]').textContent = n ? `(${n})` : '';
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

  /* ---------- merge: several invites become one (one link for the whole family) ---------- */
  const mergeDialog = $('[data-merge-dialog]');
  const mergeForm = $('[data-merge-form]');
  const picked = () => invites.filter((i) => selected.has(i.id));
  $('[data-merge-clear]').addEventListener('click', () => { selected.clear(); renderInvites(); });
  $('[data-merge-open]').addEventListener('click', () => {
    const list = picked();
    const people = list.flatMap((i) => (i.guests?.length ? i.guests : [i.name]));
    const seats = list.reduce((n, i) => n + Number(i.seats), 0);
    $('[data-merge-who]').textContent = `${joinNames(people)} · ${seats} ${seats === 1 ? 'pessoa' : 'pessoas'}`;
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
      selected.clear();
      toast(`Convite único: ${out.name} (${out.seats} pessoas)`);
      refresh();
    } catch (err) { $('[data-merge-error]').textContent = err.message; }
  });

  /* ---------------- gifts ---------------- */
  const methodLabel = { pix: 'Pix', card: 'Cartão', manual: 'Outro' };

  async function loadGifts() {
    const gifts = await api('/api/admin/gifts');
    const tbody = $('[data-gift-rows]');
    tbody.replaceChildren(
      ...gifts.map((g) =>
        h('tr', {},
          h('td', { dataset: { label: 'Data' }, textContent: dateFmt.format(new Date(g.created_at)) }),
          h('td', {},
            h('div', { className: 'cell-title', textContent: g.guest_name || '—' }),
            g.invite_name && g.invite_name !== g.guest_name ? h('div', { className: 'cell-sub', textContent: `convite: ${g.invite_name}` }) : null,
            g.message ? h('div', { className: 'cell-msg', textContent: `“${g.message}”` }) : null),
          h('td', { dataset: { label: 'Presente' }, textContent: g.items || '—' }),
          h('td', { dataset: { label: 'Forma' }, textContent: methodLabel[g.method] || g.method }),
          h('td', { className: 'right money', textContent: brl(Number(g.amount_cents)) }),
          h('td', { dataset: { label: 'Status' } },
            g.status === 'paid'
              ? h('span', { className: 'badge badge--paid', textContent: '✓ Recebido' })
              : h('span', { className: 'badge badge--pending', textContent: g.method === 'pix' ? 'Conferir no banco' : 'Pendente' })),
          h('td', {},
            h('div', { className: 'actions' },
              g.status !== 'paid'
                ? h('button', { className: 'act act--ok', type: 'button', textContent: 'Confirmar recebimento', onclick: () => setGift(g, 'paid') })
                : g.method !== 'card'
                  ? h('button', { className: 'act', type: 'button', textContent: 'Desfazer', onclick: () => setGift(g, 'pending') })
                  : null,
              h('button', {
                className: 'act act--danger', type: 'button', textContent: 'Excluir',
                onclick: async () => {
                  if (!confirm('Excluir este registro de presente?')) return;
                  await api(`/api/admin/gifts/${g.id}`, { method: 'DELETE' });
                  refresh();
                },
              }))),
        ),
      ),
    );
    $('[data-gift-empty]').hidden = gifts.length > 0;
  }

  async function setGift(g, status) {
    await api(`/api/admin/gifts/${g.id}`, { method: 'PATCH', body: { status } });
    toast(status === 'paid' ? '💰 Presente confirmado!' : 'Marcado como pendente');
    refresh();
  }

  $('[data-add-gift]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    try {
      await api('/api/admin/gifts', {
        method: 'POST',
        body: { guest_name: form.guest_name.value, amount: form.amount.value, message: form.message.value },
      });
      form.reset();
      toast('Presente registrado 💛');
      refresh();
    } catch (err) { toast(err.message); }
  });

  /* ---------------- gift list (catalog) ---------------- */
  let catalog = [];
  const giftPageUrl = `${location.origin}/presentes`;
  $('[data-giftpage-link]').href = giftPageUrl;
  $('[data-giftpage-link]').textContent = giftPageUrl.replace(/^https?:\/\//, '');
  $('[data-copy-giftpage]').addEventListener('click', () => copy(giftPageUrl, 'Link da lista copiado!'));
  const TAG_LABEL = { popular: 'Mais pedido', cheap: 'Barato e útil' };

  async function loadCatalog() {
    catalog = await api('/api/admin/catalog');
    renderCatalog();
  }

  function renderCatalog() {
    const list = $('[data-catalog]');
    list.replaceChildren(...catalog.map((item, idx) => h('li', { className: 'item' },
      h('div', { className: 'item__photo' }, item.image ? h('img', { src: item.image, alt: '', loading: 'lazy' }) : h('span', { textContent: item.emoji || '🎁' })),
      h('div', { className: 'item__body' },
        h('div', { className: 'item__title', textContent: item.title }),
        h('div', { className: 'item__price', textContent: brl(Math.round(item.price * 100)) }),
        h('div', { className: 'item__tags' },
          item.repeatable ? h('span', { className: 'badge badge--no', textContent: 'em cotas' }) : null,
          item.tag ? h('span', { className: 'badge badge--pending', textContent: TAG_LABEL[item.tag] || item.tag }) : null,
          item.special_prices ? h('span', { className: 'badge badge--yes', textContent: `${item.special_prices} com preço especial` }) : null)),
      h('div', { className: 'item__actions' },
        h('button', { className: 'act', type: 'button', textContent: '↑', title: 'Subir', ariaLabel: `Subir ${item.title}`, disabled: idx === 0, onclick: () => move(idx, -1) }),
        h('button', { className: 'act', type: 'button', textContent: '↓', title: 'Descer', ariaLabel: `Descer ${item.title}`, disabled: idx === catalog.length - 1, onclick: () => move(idx, 1) }),
        h('button', { className: 'act', type: 'button', textContent: 'Editar', onclick: () => editItem(item) }),
        h('button', {
          className: 'act act--danger', type: 'button', textContent: 'Excluir',
          onclick: async () => {
            if (!confirm(`Tirar “${item.title}” da lista?${item.special_prices ? ' Os preços especiais dele também saem.' : ''}`)) return;
            await api(`/api/admin/catalog/${item.id}`, { method: 'DELETE' });
            toast('Presente removido da lista');
            loadCatalog();
          },
        })))));
    $('[data-catalog-empty]').hidden = catalog.length > 0;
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
  $('[data-add-item]').addEventListener('click', () => editItem(null));

  // Shrink the photo in the browser (max 1000px, JPEG) so it uploads fast from a phone.
  async function shrink(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.84);
  }
  $('[data-item-file]').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      photo = { data: await shrink(file), remove: false };
      showPhoto(photo.data);
    } catch { toast('Não consegui abrir essa foto. Tente JPG ou PNG.'); }
    e.target.value = '';
  });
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
      loadCatalog();
    } catch (err) {
      $('[data-item-error]').textContent = err.message;
    } finally { btn.disabled = false; }
  });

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
    await Promise.all([loadOpening(), loadCatalog(), refresh()]);
  }

  boot();
})();
