// Guest list import for the admin: reads a spreadsheet the couple already has
// (Excel .xlsx, Google Sheets/Excel .csv, .tsv or .txt) and turns it into the
// "Nome; pessoas; telefone; idioma; presentes" lines the import endpoint takes.
// People who share a "Família" (or "Grupo") value become one invite with one link.
window.GuestImport = (() => {
  // Checked in this order, so "Família" is the group even when it comes before "Nome".
  const FIELDS = {
    group: /^(fam[ií]lia|grupo|group|family|household|n[uú]cleo)/i,
    name: /^(nome|nomes|convidado|convidados|convite|name|guest)/i,
    seats: /^(pessoas|lugares|qtd|quantidade|quant|n[º°]|seats|people|guests|total)/i,
    phone: /^(telefone|whats|whatsapp|celular|fone|phone|tel)/i,
    lang: /^(idioma|l[ií]ngua|lang|language)/i,
    mode: /^(presente|presentes|gift|modo)/i,
  };

  /* ---------- .xlsx: a zip of XML files, unzipped with the browser's own inflate ---------- */
  async function unzip(buffer) {
    const view = new DataView(buffer);
    let eocd = -1;
    for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Arquivo .xlsx inválido.');
    const count = view.getUint16(eocd + 10, true);
    let p = view.getUint32(eocd + 16, true);
    const files = {};
    const dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      const method = view.getUint16(p + 10, true);
      const size = view.getUint32(p + 20, true);
      const nameLen = view.getUint16(p + 28, true);
      const extraLen = view.getUint16(p + 30, true);
      const commentLen = view.getUint16(p + 32, true);
      const local = view.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(buffer, p + 46, nameLen));
      files[name] = { method, size, local };
      p += 46 + nameLen + extraLen + commentLen;
    }
    return async (name) => {
      const f = files[name];
      if (!f) return null;
      const start = f.local + 30 + view.getUint16(f.local + 26, true) + view.getUint16(f.local + 28, true);
      const data = new Uint8Array(buffer, start, f.size);
      if (f.method === 0) return dec.decode(data);
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).text();
    };
  }

  const colIndex = (ref) => {
    const letters = ref.replace(/\d+/g, '');
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };

  async function readXlsx(file) {
    const read = await unzip(await file.arrayBuffer());
    const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
    const shared = [];
    const ss = await read('xl/sharedStrings.xml');
    if (ss) for (const si of xml(ss).getElementsByTagName('si')) shared.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
    // first sheet in workbook order
    let sheetPath = 'xl/worksheets/sheet1.xml';
    const wb = await read('xl/workbook.xml');
    const rels = await read('xl/_rels/workbook.xml.rels');
    if (wb && rels) {
      const first = xml(wb).getElementsByTagName('sheet')[0];
      const rid = first?.getAttribute('r:id') || first?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      const target = [...xml(rels).getElementsByTagName('Relationship')].find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target');
      if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    }
    const sheet = await read(sheetPath);
    if (!sheet) throw new Error('Não encontrei a planilha dentro do arquivo.');
    const rows = [];
    for (const row of xml(sheet).getElementsByTagName('row')) {
      const cells = [];
      for (const c of row.getElementsByTagName('c')) {
        const t = c.getAttribute('t');
        const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
        let value = v;
        if (t === 's') value = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') value = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
        cells[colIndex(c.getAttribute('r') || 'A')] = value;
      }
      rows.push([...cells].map((x) => x ?? ''));
    }
    return rows;
  }

  /* ---------- text files: CSV (comma or semicolon, quoted), TSV, one-per-line ---------- */
  function decode(buffer) {
    const utf8 = new TextDecoder('utf-8').decode(buffer);
    // Excel on Windows often saves CSV in Windows-1252: accents come out as U+FFFD in UTF-8.
    return utf8.includes('�') ? new TextDecoder('windows-1252').decode(buffer) : utf8;
  }
  function parseDelimited(text) {
    const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
    const sample = lines.slice(0, 5).join('\n');
    const delim = sample.includes('\t') ? '\t' : sample.includes(';') ? ';' : sample.includes(',') ? ',' : null;
    if (!delim) return lines.map((l) => [l.trim()]);
    return lines.map((line) => {
      const out = [];
      let cur = '';
      let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
          if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === delim) { out.push(cur); cur = ''; } else cur += ch;
      }
      out.push(cur);
      return out.map((c) => c.trim());
    });
  }

  /* ---------- rows → invites ---------- */
  const LANG = (v) => {
    const s = String(v || '').toLowerCase();
    if (/^(en|ing|eng)/.test(s)) return 'en';
    if (/^(es|esp|spa)/.test(s)) return 'es';
    return 'pt';
  };
  const MODE = (v) => (/^(simples|simple|s[oó]|contrib)/i.test(String(v || '').trim()) ? 'simples' : 'lista');

  function toInvites(rows) {
    rows = rows.filter((r) => r.some((c) => String(c).trim()));
    if (!rows.length) return [];
    let map = { name: 0, seats: 1, phone: 2, lang: 3, mode: 4, group: -1 };
    const header = rows[0].map((c) => String(c).trim());
    const found = {};
    header.forEach((h, i) => {
      for (const [key, re] of Object.entries(FIELDS)) if (found[key] === undefined && re.test(h)) { found[key] = i; break; }
    });
    // A sheet with only a "Família" column: each row is already one invite.
    if (found.name === undefined && found.group !== undefined) { found.name = found.group; delete found.group; }
    if (found.name !== undefined) { map = { ...Object.fromEntries(Object.keys(map).map((k) => [k, -1])), ...found }; rows = rows.slice(1); }
    const at = (r, i) => (i >= 0 ? String(r[i] ?? '').trim() : '');
    const people = rows
      .map((r) => ({
        name: at(r, map.name),
        group: at(r, map.group),
        seats: Number.parseInt(at(r, map.seats), 10) || 1,
        phone: at(r, map.phone),
        lang: LANG(at(r, map.lang)),
        mode: MODE(at(r, map.mode)),
      }))
      .filter((p) => p.name);

    // Same family → one invite: named after the family, everyone listed, people added up.
    const invites = [];
    const byGroup = new Map();
    for (const p of people) {
      const key = p.group.toLowerCase().replace(/\s+/g, ' ');
      if (!key) { invites.push({ name: p.name, members: [], seats: p.seats, phone: p.phone, lang: p.lang, mode: p.mode }); continue; }
      let inv = byGroup.get(key);
      if (!inv) {
        inv = { name: p.group, members: [], seats: 0, phone: '', lang: p.lang, mode: p.mode };
        byGroup.set(key, inv);
        invites.push(inv);
      }
      inv.members.push(p.name);
      inv.seats += p.seats;
      inv.phone ||= p.phone;
    }
    return invites;
  }

  async function readFile(file) {
    const rows = /\.xlsx$/i.test(file.name) ? await readXlsx(file) : parseDelimited(decode(await file.arrayBuffer()));
    return toInvites(rows);
  }

  const safe = (v) => String(v).replace(/[;\t:]/g, ' ').trim();
  const toLines = (invites) =>
    invites.map((i) => [
      i.members?.length ? `${safe(i.name)}: ${i.members.map((m) => safe(m).replace(/,/g, ' ')).join(', ')}` : safe(i.name),
      i.seats, safe(i.phone), i.lang, i.mode,
    ].join('; ')).join('\n');

  const TEMPLATE = '﻿Nome;Família;Pessoas;WhatsApp;Idioma;Presentes\n'
    + 'João Silva;Família Silva;1;61 99999-1111;pt;lista\nMaria Silva;Família Silva;1;;pt;lista\nPedrinho Silva;Família Silva;1;;pt;lista\n'
    + 'Joana e família;;4;61 98888-2222;pt;lista\nJohn and Mary;;2;+1 555 123 4567;en;simples\nFamilia García;;3;;es;lista\n';

  return { readFile, toInvites, parseDelimited, toLines, TEMPLATE };
})();
