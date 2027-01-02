// Demo data for previews (enabled with SEED_DEMO=true). Creates a few invites with fixed,
// easy links like /c/joana so the site can be tried right after a deploy, plus some answers,
// gifts and one special price so the admin looks like it will in real use. Never enable in production.
import { randomUUID } from 'node:crypto';

// Their codes are written here, for anyone to read: fine on a preview, never next to real guests.
export const demoCodes = () => DEMO_INVITES.map(([token]) => token);
const DEMO_INVITES = [
  // token, name, people, language, gift style, who is in it, answer
  ['joana', 'Joana e família', 4, 'pt', 'items', 'Joana\nCarlos\nLuísa\nBento', 'yes'],
  ['tiojoao', 'Tio João e Tia Maria', 2, 'pt', 'simple', 'João\nMaria', 'pending'],
  ['john', 'John & Mary', 2, 'en', 'items', 'John\nMary', 'pending'],
  ['garcia', 'Familia García', 3, 'es', 'simple', 'Lupita\nJavier\nSofía', 'yes'],
  ['silva', 'Família Silva', 3, 'pt', 'items', 'Ana Silva\nPaulo Silva\nCaio Silva', 'no'],
  ['vobia', 'Vó Bia', 1, 'pt', 'items', null, 'pending'],
];

const DEMO_GIFTS = [
  // reference, invite token, guest, method, cents, items, status, message
  ['demo-card-1', 'joana', 'Joana', 'card', 50000, '1× Cota das passagens da lua de mel', 'paid', 'Boa viagem, casal!'],
  ['demo-pix-1', 'garcia', 'Lupita García', 'pix', 20000, '1× Valor livre', 'pending', '¡Felicidades!'],
  ['demo-manual-1', null, 'Tia Cláudia', 'manual', 30000, null, 'paid', 'Envelope na festa'],
];

export async function seedDemo(db) {
  const at = (daysAgo) => new Date(Date.now() - daysAgo * 864e5).toISOString();
  for (const [i, [token, name, seats, lang, giftMode, guests, status]] of DEMO_INVITES.entries()) {
    const { changes } = await db.run(
      `INSERT INTO invites (id, token, name, seats, lang, gift_mode, guest_names, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (token) DO NOTHING`,
      [randomUUID(), token, name, seats, lang, giftMode, guests, at(20)],
    );
    if (!changes || status === 'pending') continue;
    await db.run(
      'UPDATE invites SET status = ?, confirmed_count = ?, opened_at = ?, responded_at = ? WHERE token = ?',
      [status, status === 'yes' ? seats : 0, at(6 - i), at(5 - i), token],
    );
  }
  await db.run(`UPDATE invites SET opened_at = ? WHERE token = 'john' AND opened_at IS NULL`, [at(2)]);

  for (const [reference, token, guest, method, cents, items, status, message] of DEMO_GIFTS) {
    const invite = token ? await db.get('SELECT id FROM invites WHERE token = ?', [token]) : null;
    await db.run(
      `INSERT INTO gifts (id, invite_id, guest_name, message, method, amount_cents, items, status, reference, created_at, paid_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (reference) DO NOTHING`,
      [randomUUID(), invite?.id ?? null, guest, message, method, cents, items, status, reference, at(3), status === 'paid' ? at(3) : null],
    );
  }

  // Joana's family sees the honeymoon flights share for R$ 300 instead of the normal price.
  const joana = await db.get(`SELECT id FROM invites WHERE token = 'joana'`);
  const flights = await db.get(`SELECT id FROM catalog_items WHERE id = 'passagens'`);
  if (joana && flights) {
    await db.run(
      `INSERT INTO invite_prices (invite_id, item_id, price_cents) VALUES (?, ?, 30000) ON CONFLICT (invite_id, item_id) DO NOTHING`,
      [joana.id, flights.id],
    );
  }
  // A made-up place and hour, so the guests' part of the site has something to show (the real ones
  // are written in the admin and live only in the real database).
  const row = await db.get(`SELECT value FROM settings WHERE key = 'site'`);
  let site = {};
  try { site = JSON.parse(row?.value || '{}') || {}; } catch { site = {}; }
  if (!site.info?.ceremony) {
    const place = { place: 'Espaço das Acácias', address: 'Rua das Acácias, 100, Cidade Exemplo, GO', mapsUrl: 'https://maps.google.com/?q=Cidade+Exemplo' };
    site.info = { ...site.info, date: '2027-07-17T16:00:00-03:00', cityShort: 'Cidade Exemplo, GO', ceremony: { time: '16h', ...place }, party: place };
    await db.run(`INSERT INTO settings (key, value) VALUES ('site', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, [JSON.stringify(site)]);
  }
  return DEMO_INVITES.map(([token]) => `/c/${token}`);
}
