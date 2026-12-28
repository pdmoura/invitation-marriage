// The couple writes a gift in Portuguese, English or Spanish and each guest reads it in the
// invite's language. The panel finds out which language it is and fills in the other two when
// saving, with MyMemory (free, no key, about 5,000 characters a day per internet address).
// It runs in the couple's browser on purpose: the server shares its address with other sites
// on the same host, and with it that daily allowance.
globalThis.GiftTranslate = (() => {
  const LANGS = ['pt', 'en', 'es'];
  const REGION = { pt: 'pt-BR', en: 'en-US', es: 'es-MX' };
  const URL_BASE = 'https://api.mymemory.translated.net/get?';
  const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
  const decode = (text) => text.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name.toLowerCase()] ?? all);

  async function ask(text, from, to, { fetch, timeout = 9000 }) {
    const res = await fetch(URL_BASE + new URLSearchParams({ q: text, langpair: `${from}|${to}` }), { signal: AbortSignal.timeout(timeout) });
    return res.json();
  }

  // The language a text is in, or null when the service can't say. `guess` breaks ties: a word
  // that exists in more than one language ("Mesa") counts as the guess.
  async function detect(text, guess, opts) {
    const data = await ask(text.slice(0, 70), 'Autodetect', guess, opts);
    if (/distinct languages/i.test(String(data.responseData?.translatedText))) return guess;
    if (Number(data.responseStatus) !== 200) return null;
    const found = String(data.responseData?.detectedLanguage || '').slice(0, 2).toLowerCase();
    return LANGS.includes(found) ? found : guess;
  }

  // A date the couple goes on. Alone, the word becomes a day of the calendar ("data"), a visit or a
  // meeting; asked about as a romantic date it comes out right, and "romantic" is taken off again.
  const DATE = { pt: /\bencontros?\b/i, en: /\bdates?\b/i, es: /\bcitas?\b/i };
  const ROMANTIC = { pt: '$& romântico', en: 'romantic $&', es: '$& romántica' };
  const OTHER_DATE = /rom[aáâ]ntic|famil|amig|friend|\b(save the|wedding|due|delivery|birth) dates?\b|\bdates? of\b|\bto date\b/i;

  async function translate(text, from, to, opts) {
    if (DATE[from].test(text) && !OTHER_DATE.test(text)) {
      const plural = /s$/i.test(DATE[from].exec(text)[0]) && from !== 'en' ? 's' : '';
      const out = await translateAs(text.replace(DATE[from], ROMANTIC[from] + plural), text, from, to, opts);
      const plain = out.replace(/\s*\brom[aáâ]ntic[ao]?s?\b/i, '').trim();
      if (plain !== out && DATE[to].test(plain)) return /^\p{Lu}/u.test(text) ? plain[0].toUpperCase() + plain.slice(1) : plain;
    }
    return translateAs(text, text, from, to, opts);
  }

  // `text` is what is asked; `written` is what the couple wrote, whose capital and full stop it keeps.
  async function translateAs(text, written, from, to, opts) {
    const data = await ask(text, REGION[from], REGION[to], opts);
    // The machine's own version first: the others come from old translations people sent in.
    const machine = data.matches?.find((m) => m['created-by'] === 'MT!')?.translation;
    let out = decode(String(machine || data.responseData?.translatedText || '')).replace(/\s+/g, ' ').trim();
    if (Number(data.responseStatus) !== 200 || !out || /^MYMEMORY WARNING/i.test(out)) throw new Error('no translation');
    if (/^\p{Lu}/u.test(written)) out = out[0].toUpperCase() + out.slice(1);
    const end = /[.!?…]$/.exec(written)?.[0];
    if (end && !/[.!?…]$/.test(out)) out += end;
    else if (!end) out = out.replace(/([^.])\.$/, '$1');
    return out;
  }

  /**
   * draft = { title, description, lang } — lang is null to find it out.
   * was   = the saved gift ({ lang, titles, descriptions }) or null for a new one.
   * typed = { title: { en: '…' }, description: { … } }: translations the couple wrote by hand.
   * Only what changed or is missing goes to the service. Returns what to save, plus `failed`:
   * the text is never lost, guests just read it as written until it is translated.
   */
  async function complete(draft, { was = null, typed = {}, fetch = globalThis.fetch, timeout } = {}) {
    const opts = { fetch, timeout };
    const text = { title: draft.title.trim(), description: (draft.description || '').trim() };
    const saved = { title: was?.titles || {}, description: was?.descriptions || {} };
    const same = (field) => Boolean(was) && text[field] === (saved[field][was.lang] || '');
    const guess = was?.lang || 'pt';
    // A gift that was never translated may have been saved with its language unknown: look again.
    const settled = same('title') && same('description') && LANGS.some((l) => l !== guess && saved.title[l]);
    let lang = draft.lang;
    let failed = false;
    if (!lang) {
      if (settled) lang = guess;
      else {
        lang = await detect([text.title, text.description].filter(Boolean).join('. '), guess, opts).catch(() => null);
        if (!lang) { lang = guess; failed = true; }
      }
    }
    const out = { lang, title: {}, description: {}, failed };
    const jobs = [];
    for (const field of ['title', 'description']) {
      if (!text[field]) continue;
      out[field][lang] = text[field];
      for (const to of LANGS) {
        if (to === lang) continue;
        const own = typed[field]?.[to]?.trim();
        const emptied = typed[field]?.[to] !== undefined;
        const kept = !emptied && same(field) && lang === was.lang ? saved[field][to] : '';
        if (own || kept) out[field][to] = own || kept;
        // Without knowing the language there is nothing safe to translate from.
        else if (!failed) jobs.push(translate(text[field], lang, to, opts).then((t) => { out[field][to] = t; }, () => { out.failed = true; }));
      }
    }
    await Promise.all(jobs);
    return out;
  }

  // Languages a saved gift still lacks.
  const missing = (item) => LANGS.filter((l) => (!item.titles[l] && item.titles[item.lang]) || (!item.descriptions[l] && item.descriptions[item.lang]));

  return { LANGS, complete, missing };
})();
