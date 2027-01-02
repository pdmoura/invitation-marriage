import { readFileSync } from 'node:fs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../lib/db.js';
import { createApp } from '../lib/app.js';

let db;
let server;
let base;
let cookie = '';
// A made-up place: the real one is only in the couple's database.
const VENUE = {
  date: '2027-07-17T16:00:00-03:00',
  cityShort: 'Pirenópolis, GO',
  ceremony: { time: '16h', place: 'Espaço Jabuticaba', address: 'Rua 7, Pirenópolis', mapsUrl: 'https://maps.app.goo.gl/exemplo' },
  party: { time: '18h', place: 'Espaço Jabuticaba', address: 'Rua 7, Pirenópolis', mapsUrl: 'https://maps.app.goo.gl/exemplo' },
};
const SECRET = /Jabuticaba|16h|18h|T16:|Rua 7|maps\.app|Piren[oó]polis/i;
let checkoutParams;
let stripeSession = {}; // extra fields for the next session read back from Stripe

const fakeStripe = {
  checkout: {
    sessions: {
      async create(params) {
        checkoutParams = params;
        return { id: 'cs_test_123', url: 'https://checkout.stripe.test/cs_test_123' };
      },
      async retrieve(id) {
        return {
          id,
          payment_status: 'paid',
          amount_total: 9900,
          metadata: { ...checkoutParams.metadata, guest_name: 'Tia Cláudia', message: 'Felicidades!', items: '1× Pantalones' },
          ...stripeSession,
        };
      },
    },
  },
};

async function call(path, { method = 'GET', body, auth = false } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...(auth && { Cookie: cookie }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, data, headers: res.headers };
}

before(async () => {
  db = await openDb({ sqliteFile: ':memory:' });
  const app = createApp({
    db,
    stripe: fakeStripe,
    limits: false,
    env: { ADMIN_PASSWORD: 'segredo', PIX_KEY: 'casal@example.com', PIX_RECEIVER_NAME: 'Pedro e Sara', PIX_CITY: 'Pirenopolis', WHATSAPP: '+55 (61) 90000-0000', PIX_UNSIGNED_UNTIL: '' },
  });
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  // Place and times are never in a file: the couple types them in the admin, and they live in the database.
  const { headers } = await call('/api/admin/login', { method: 'POST', body: { password: 'segredo' } });
  cookie = headers.get('set-cookie').split(';')[0];
  assert.equal((await call('/api/admin/site', { method: 'PUT', auth: true, body: { info: VENUE } })).status, 200);
  cookie = '';
});

after(() => server.close());

test('gift list is served in three languages with local photos', async () => {
  const gifts = (await call('/api/gifts')).data;
  const pan = gifts.items.find((i) => i.id === 'frigideira');
  assert.equal(pan.image, '/img/gifts/frigideira.jpg');
  assert.ok(pan.title.pt && pan.title.en && pan.title.es);
  assert.equal((await fetch(`${base}${pan.image}`)).status, 200);
  assert.equal((await fetch(`${base}/img/site/hero.jpg`)).status, 200);
  assert.equal((await fetch(`${base}/vendor/lenis.min.js`)).status, 200);
});

test('admin API requires login', async () => {
  assert.equal((await call('/api/admin/summary')).status, 401);
  assert.equal((await call('/api/admin/login', { method: 'POST', body: { password: 'errada' } })).status, 401);
  const ok = await call('/api/admin/login', { method: 'POST', body: { password: 'segredo' } });
  assert.equal(ok.status, 200);
  cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.equal((await call('/api/admin/me', { auth: true })).status, 200);
});

let invite;

test('admin creates and imports invites with personalized links', async () => {
  const created = await call('/api/admin/invites', { method: 'POST', auth: true, body: { name: 'Família Souza', seats: 4, phone: '61 99999-1111', lang: 'en', currency: 'BRL' } });
  assert.equal(created.data.lang, 'en');
  assert.equal(created.data.gift_mode, 'items');
  assert.equal((await call('/api/admin/invites', { method: 'POST', auth: true, body: { name: 'X', lang: 'fr' } })).status, 400);
  assert.equal(created.status, 201);
  assert.match(created.data.token, /^[a-z0-9]{7}$/);
  assert.equal(created.data.phone, '5561999991111');

  const imported = await call('/api/admin/invites/import', {
    // A header row pasted from a spreadsheet is skipped, not imported as a guest.
    method: 'POST', auth: true, body: { text: 'Nome; Pessoas; WhatsApp\nTio João e Tia Maria; 2; 61 98888-2222; es; simples\nLucas\tl\n;3' },
  });
  assert.equal(imported.data.created, 2);
  assert.equal(imported.data.errors.length, 1);

  const list = await call('/api/admin/invites', { auth: true });
  assert.equal(list.data.length, 3);
  invite = list.data.find((i) => i.name === 'Família Souza');
  const tio = list.data.find((i) => i.name.startsWith('Tio'));
  assert.deepEqual([tio.lang, tio.gift_mode], ['es', 'simple']);
  const tioPublic = (await call(`/api/invite/${tio.token}`)).data;
  assert.deepEqual([tioPublic.lang, tioPublic.giftMode], ['es', 'simple']);
  const switched = await call(`/api/admin/invites/${tio.id}`, { method: 'PATCH', auth: true, body: { gift_mode: 'items', lang: 'pt' } });
  assert.deepEqual([switched.data.lang, switched.data.gift_mode], ['pt', 'items']);
  assert.ok(invite.link.endsWith(`/c/${invite.token}`));
});

test('guest opens the personalized link and confirms in one tap', async () => {
  const page = await call(`/c/${invite.token}`);
  assert.equal(page.status, 200);
  assert.match(page.data, /<html/);

  const info = await call(`/api/invite/${invite.token}`);
  assert.deepEqual([info.data.name, info.data.seats, info.data.status], ['Família Souza', 4, 'pending']);
  assert.equal((await call('/api/invite/naoexiste')).status, 404);

  const bad = await call(`/api/invite/${invite.token}/rsvp`, { method: 'POST', body: { attending: 'maybe' } });
  assert.equal(bad.status, 400);

  // One tap confirms exactly the seats the couple reserved — guests can't change the number.
  const ok = await call(`/api/invite/${invite.token}/rsvp`, { method: 'POST', body: { attending: 'yes', count: 99 } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.seats, 4);
  assert.equal((await call(`/api/invite/${invite.token}`)).data.status, 'yes');

  const summary = await call('/api/admin/summary', { auth: true });
  assert.equal(summary.data.invites.total, 3);
  assert.equal(summary.data.invites.seats, 4 + 2 + 1);
  assert.equal(summary.data.invites.confirmedPeople, 4);
  assert.equal(summary.data.invites.opened, 2); // Família Souza + Tio (fetched above)
  assert.equal(summary.data.invites.pendingSeats, 3);
});

test('pix gift is pending until the couple confirms it', async () => {
  const cart = { items: [{ id: 'frigideira', qty: 2 }], customAmount: 50, invite: invite.token, name: '' };
  const pix = await call('/api/pix', { method: 'POST', body: cart });
  assert.equal(pix.data.total, 110);
  assert.match(pix.data.payload, /^000201/);

  // Only a code this site made for this visit is recorded: not an invented one, not one without its signature.
  const sent = { ...cart, txid: pix.data.txid, sig: pix.data.sig };
  assert.equal((await call('/api/pix/sent', { method: 'POST', body: { ...sent, txid: 'hack' } })).status, 400);
  assert.equal((await call('/api/pix/sent', { method: 'POST', body: { ...cart, txid: pix.data.txid } })).status, 400);
  assert.equal((await call('/api/pix/sent', { method: 'POST', body: { ...sent, txid: 'PRESENTEBEEF0001' } })).status, 400);
  assert.equal((await call('/api/pix/sent', { method: 'POST', body: { ...sent, sig: `${pix.data.sig.slice(0, -1)}${pix.data.sig.endsWith('A') ? 'B' : 'A'}` } })).status, 400);
  assert.equal((await call('/api/pix/sent', { method: 'POST', body: sent })).status, 200);
  await call('/api/pix/sent', { method: 'POST', body: sent }); // duplicate click is ignored

  let gifts = (await call('/api/admin/gifts', { auth: true })).data;
  assert.equal(gifts.length, 1);
  assert.equal(gifts[0].guest_name, 'Família Souza');
  assert.equal(gifts[0].status, 'pending');
  let money = (await call('/api/admin/summary', { auth: true })).data.money;
  assert.equal(money.pendingPixCents, 11000);
  assert.equal(money.receivedCents, 0);

  await call(`/api/admin/gifts/${gifts[0].id}`, { method: 'PATCH', auth: true, body: { status: 'paid' } });
  money = (await call('/api/admin/summary', { auth: true })).data.money;
  assert.equal(money.receivedCents, 11000);
  assert.equal(money.pixCents, 11000);
});

test('card checkout is priced on the server and recorded once paid', async () => {
  const res = await call('/api/checkout', {
    method: 'POST', body: { items: [{ id: 'spiderman', qty: 1 }], invite: invite.token, name: 'Tia Cláudia' },
  });
  assert.equal(res.data.url, 'https://checkout.stripe.test/cs_test_123');
  assert.equal(checkoutParams.line_items[0].price_data.unit_amount, 9900);
  assert.equal(checkoutParams.locale, 'en'); // the invite's language
  assert.equal(checkoutParams.line_items[0].price_data.product_data.name, 'Spider-Man pants for the groom');
  assert.equal(checkoutParams.line_items[0].price_data.currency, 'brl');
  assert.equal(checkoutParams.metadata.invite_token, invite.token);

  await call('/api/checkout/confirm?session_id=cs_test_123');
  await call('/api/checkout/confirm?session_id=cs_test_123'); // reload of the thank-you page doesn't duplicate

  const money = (await call('/api/admin/summary', { auth: true })).data.money;
  assert.equal(money.cardCents, 9900);
  assert.equal(money.receivedCents, 11000 + 9900);
  const list = (await call('/api/admin/invites', { auth: true })).data;
  assert.equal(list.find((i) => i.id === invite.id).gift_cents, 11000 + 9900);
});

test('manual gifts, edits and CSV export', async () => {
  const gift = await call('/api/admin/gifts', { method: 'POST', auth: true, body: { guest_name: 'Vó Lúcia', amount: '300' } });
  assert.equal(gift.status, 201);
  const edited = await call(`/api/admin/invites/${invite.id}`, { method: 'PATCH', auth: true, body: { seats: 3 } });
  assert.equal(edited.data.confirmed_count, 3); // confirmed invites always count all their seats
  const ok = await call(`/api/admin/invites/${invite.id}`, { method: 'PATCH', auth: true, body: { status: 'no' } });
  assert.equal(ok.data.confirmed_count, 0);
  const csv = await call('/api/admin/invites.csv', { auth: true });
  assert.match(csv.data, /Família Souza/);
  assert.equal((await call('/api/admin/invites.csv')).status, 401);
});

test('the couple picks how the invitation opens, for everyone or per guest', async () => {
  const titleOf = async (path) => (await call(path)).data.match(/<title>([^<]*)/)[1];
  const created = await call('/api/admin/invites', { method: 'POST', auth: true, body: { name: 'Prima Bia', seats: 1 } });
  const { id, token } = created.data;

  // Default: the wax-seal envelope; the old site intro and unknown openings are refused.
  assert.equal((await call('/api/admin/settings', { auth: true })).data.opening, 'envelope');
  assert.deepEqual((await call('/api/admin/settings', { auth: true })).data.openings, ['envelope', 'fita', 'postal']);
  assert.equal((await call('/api/admin/settings', { method: 'PUT', auth: true, body: { opening: 'classic' } })).status, 400);
  assert.equal((await call('/api/admin/settings', { method: 'PUT', body: { opening: 'fita' } })).status, 401);
  assert.equal((await call('/api/admin/settings', { method: 'PUT', auth: true, body: { opening: 'balão' } })).status, 400);
  assert.match((await call(`/c/${token}`)).data, /data-seal/);

  // A new default changes every link at once…
  await call('/api/admin/settings', { method: 'PUT', auth: true, body: { opening: 'fita' } });
  assert.match((await call(`/c/${token}`)).data, /data-bow/);
  // …the full site is still one tap away…
  assert.doesNotMatch((await call(`/c/${token}?noenvelope`)).data, /data-bow/);
  // …and neither it nor the main address opens with the old envelope intro.
  for (const path of ['/', `/c/${token}?noenvelope`]) assert.doesNotMatch((await call(path)).data, /data-intro|show-intro/);
  // …and the page still looks like the wedding in a WhatsApp preview.
  assert.equal(await titleOf(`/c/${token}`), 'Pedro &amp; Sara · 17.07.2027');

  // One guest can get another opening; "" goes back to the default.
  const own = await call(`/api/admin/invites/${id}`, { method: 'PATCH', auth: true, body: { opening: 'postal' } });
  assert.equal(own.data.opening, 'postal');
  assert.match((await call(`/c/${token}`)).data, /class="stamp"/);
  assert.equal((await call(`/api/admin/invites/${id}`, { method: 'PATCH', auth: true, body: { opening: 'x' } })).status, 400);
  await call(`/api/admin/invites/${id}`, { method: 'PATCH', auth: true, body: { opening: '' } });
  assert.match((await call(`/c/${token}`)).data, /data-bow/);

  await call('/api/admin/settings', { method: 'PUT', auth: true, body: { opening: 'envelope' } });
  await call(`/api/admin/invites/${id}`, { method: 'DELETE', auth: true });
});

const inviteList = async () => (await call('/api/admin/invites', { auth: true })).data;
const byName = async (name) => (await inviteList()).find((i) => i.name === name);
const importList = (text) => call('/api/admin/invites/import', { method: 'POST', auth: true, body: { text } });
const pick = (invite, name = invite.name, extra = {}) => ({ name, from: invite.id, was: name, phone: invite.people.find((p) => p.name === name).phone, ...extra });
const removeAll = async (names) => { for (const i of await inviteList()) if (names.includes(i.name)) await call(`/api/admin/invites/${i.id}`, { method: 'DELETE', auth: true }); };

test('a family imported on one line becomes one invite', async () => {
  const imported = await importList('Família Lima: João, Maria e Pedro; ; 61 98888-7777\nTia Rosa; 1');
  assert.equal(imported.data.created, 2);
  const lima = await byName('Família Lima');
  assert.equal(lima.seats, 3);
  assert.deepEqual(lima.guests, ['João', 'Maria', 'Pedro']);
  assert.deepEqual(lima.people.map((p) => p.name), ['João', 'Maria', 'Pedro']);
  assert.match(lima.link, /\/c\/[a-z0-9]{7}$/);
  assert.deepEqual((await byName('Tia Rosa')).people, [{ name: 'Tia Rosa', phone: null, seats: 1, lead: true }]);
  await removeAll(['Família Lima', 'Tia Rosa']);
});

test('people on the list are grouped into one invite, and whoever receives it keeps their link', async () => {
  await importList('Ana Reis; 1; 61 98888-0001\nBeto Reis; 1; 61 98888-0002\nCaio Reis; 1\nDora Reis; 1\nEva; 1');
  const [ana, beto, caio, dora] = await Promise.all(['Ana Reis', 'Beto Reis', 'Caio Reis', 'Dora Reis'].map(byName));
  const betoPix = (await call('/api/pix', { method: 'POST', body: { customAmount: 50, invite: beto.token, name: 'Beto' } })).data;
  await call('/api/pix/sent', { method: 'POST', body: { customAmount: 50, txid: betoPix.txid, sig: betoPix.sig, invite: beto.token, name: 'Beto' } });

  await call(`/api/admin/invites/${caio.id}`, { method: 'PATCH', auth: true, body: { notes: 'Mesa 3' } });

  // Beto leads: his link stays, the other three end, and one more person is written by hand.
  const made = await call('/api/admin/invites', {
    method: 'POST', auth: true,
    body: { name: 'Família Reis', seats: 5, phone: beto.phone, lang: 'pt', people: [pick(ana), pick(beto), pick(caio), pick(dora), { name: 'Lia' }], lead: 1 },
  });
  assert.equal(made.status, 200);
  assert.equal(made.data.id, beto.id);
  assert.equal((await call(`/api/invite/${beto.token}`)).data.name, 'Família Reis');
  assert.equal((await call(`/api/invite/${beto.token}`)).data.phone, undefined);
  for (const gone of [ana, caio, dora]) assert.equal((await call(`/api/invite/${gone.token}`)).status, 404);
  let family = await byName('Família Reis');
  assert.equal(family.seats, 5);
  assert.equal(family.notes, 'Mesa 3');
  assert.equal(family.phone, '5561988880002');
  assert.deepEqual(family.people.map((p) => [p.name, p.phone, p.lead]), [
    ['Ana Reis', '5561988880001', false], ['Beto Reis', '5561988880002', true], ['Caio Reis', null, false], ['Dora Reis', null, false], ['Lia', null, false],
  ]);
  const gifts = (await call('/api/admin/gifts', { auth: true })).data;
  assert.equal(gifts.find((g) => g.reference === betoPix.txid).invite_id, beto.id);

  // Ana moves to another invite: she takes her number, and the family goes on without her.
  const eva = await byName('Eva');
  const moved = await call(`/api/admin/invites/${eva.id}`, {
    method: 'PATCH', auth: true, body: { name: 'Eva e Ana', seats: 2, phone: '', people: [{ name: 'Eva' }, pick(family, 'Ana Reis', { name: 'Ana' })], lead: 0 },
  });
  assert.deepEqual(moved.data.people.map((p) => [p.name, p.phone]), [['Eva', null], ['Ana', '5561988880001']]);
  family = await byName('Família Reis');
  assert.deepEqual(family.guests, ['Beto Reis', 'Caio Reis', 'Dora Reis', 'Lia']);
  assert.equal(family.seats, 4);
  assert.equal(family.phone, '5561988880002');
  assert.equal(family.people.find((p) => p.lead).name, 'Beto Reis');

  // Taken out of the family, Dora stays on the list with an invite of her own; Lia is off it.
  await call(`/api/invite/${beto.token}/rsvp`, { method: 'POST', body: { attending: 'yes' } });
  const smaller = await call(`/api/admin/invites/${family.id}`, {
    method: 'PATCH', auth: true, body: { seats: 2, people: [{ name: 'Beto Reis', phone: family.phone }, { name: 'Caio Reis' }], lead: 0, apart: [{ name: 'Dora Reis' }] },
  });
  assert.equal(smaller.data.confirmed_count, 2);
  const alone = await byName('Dora Reis');
  assert.notEqual(alone.token, dora.token);
  assert.deepEqual([alone.seats, alone.status, alone.confirmed_count], [1, 'yes', 1]);
  assert.equal(await byName('Lia'), undefined);

  // The one who received it leaves a couple: the other one is what remains, under their own name.
  const target = await byName('Dora Reis');
  await call(`/api/admin/invites/${target.id}`, { method: 'PATCH', auth: true, body: { name: 'Dora e Beto', seats: 2, people: [{ name: 'Dora Reis' }, pick(await byName('Família Reis'), 'Beto Reis')], lead: 0 } });
  const rest = await byName('Caio Reis');
  assert.deepEqual([rest.id, rest.seats, rest.phone, rest.guest_names, rest.confirmed_count], [family.id, 1, null, null, 1]);
  await removeAll(['Eva e Ana', 'Dora e Beto', 'Caio Reis']);
});

test('a number from abroad keeps its country code, alone or in a family', async () => {
  await importList('John Doe; 1; +1 (305) 555-0101; en\nZeca; 1; 61 98888-0009');
  const john = await byName('John Doe');
  assert.equal(john.phone, '13055550101');
  const saved = await call(`/api/admin/invites/${john.id}`, {
    method: 'PATCH', auth: true, body: { name: 'John e Zeca', seats: 2, phone: '(61) 98888-0009', people: [{ name: 'John Doe', phone: '+13055550101' }, pick(await byName('Zeca'))], lead: 1 },
  });
  assert.deepEqual(saved.data.people.map((p) => p.phone), ['13055550101', '5561988880009']);
  await removeAll(['John e Zeca']);
});

test('grouping refuses what no longer matches the list, and writes nothing', async () => {
  await importList('Gil; 1\nHugo; 1\nJoana e família; 4\nRui & Tina; 2');
  const [gil, hugo, joana, couple] = await Promise.all(['Gil', 'Hugo', 'Joana e família', 'Rui & Tina'].map(byName));
  const post = (body) => call('/api/admin/invites', { method: 'POST', auth: true, body: { name: 'X', seats: 2, ...body } });
  assert.equal((await post({ people: [pick(gil), { name: 'Hugo', from: hugo.id, was: 'Outro' }] })).status, 400);
  assert.equal((await post({ people: [pick(gil), { name: 'Hugo', from: 'nope' }] })).status, 400);
  assert.equal((await post({ people: [pick(gil), { name: '  ' }] })).status, 400);
  assert.equal((await post({ people: 'Gil' })).status, 400);
  assert.equal((await post({ seats: 31, people: [pick(gil), pick(hugo)] })).status, 400);
  assert.equal((await call(`/api/admin/invites/${gil.id}`, { method: 'PATCH', auth: true, body: { people: [], apart: [{ name: 'Gil' }] } })).status, 400);
  assert.deepEqual((await inviteList()).filter((i) => ['Gil', 'Hugo', 'X'].includes(i.name)).map((i) => i.name).sort(), ['Gil', 'Hugo']);

  // Without names written down: a couple is two people, "e família" stays one entry for its 4 seats.
  assert.deepEqual(couple.people.map((p) => p.name), ['Rui', 'Tina']);
  assert.deepEqual(joana.people.map((p) => [p.name, p.seats]), [['Joana e família', 4]]);
  // Only Rui goes: the couple's invite is Tina's now.
  await call(`/api/admin/invites/${gil.id}`, { method: 'PATCH', auth: true, body: { name: 'Gil e Rui', seats: 2, people: [{ name: 'Gil' }, pick(couple, 'Rui')], lead: 0 } });
  assert.deepEqual([(await byName('Tina')).id, (await byName('Tina')).seats], [couple.id, 1]);

  // Five seats and only one name: that person leaves and the other four stay, unless the whole invite is joined.
  await call(`/api/admin/invites/${joana.id}`, { method: 'PATCH', auth: true, body: { seats: 5, people: [{ name: 'Bento' }] } });
  let big = await byName('Joana e família');
  await call(`/api/admin/invites/${hugo.id}`, { method: 'PATCH', auth: true, body: { name: 'Hugo e Bento', seats: 2, people: [{ name: 'Hugo' }, pick(big, 'Bento')], lead: 0 } });
  big = await byName('Joana e família');
  assert.deepEqual([big.seats, big.guest_names], [4, null]);
  await call(`/api/admin/invites/${joana.id}`, { method: 'PATCH', auth: true, body: { people: [{ name: 'Luísa' }] } });
  const tina = await byName('Tina');
  big = await byName('Joana e família');
  const joined = await post({ name: 'Todos', seats: 5, whole: [big.id, tina.id], people: [pick(tina), pick(big, 'Luísa')], lead: 0 });
  assert.equal(joined.data.id, tina.id);
  assert.equal(await byName('Joana e família'), undefined);
  await removeAll(['Gil e Rui', 'Hugo e Bento', 'Todos']);
});

test('the couple edits the gift list: add with a photo, change, reorder, remove', async () => {
  assert.equal((await call('/api/admin/catalog')).status, 401);
  const before = (await call('/api/admin/catalog', { auth: true })).data;
  assert.ok(before.length >= 10);

  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const created = await call('/api/admin/catalog', {
    method: 'POST', auth: true,
    body: { title: { pt: 'Jantar em Oaxaca', en: 'Dinner in Oaxaca' }, description: { pt: 'Mole e mezcal.' }, price: '350,50', image_data: png },
  });
  assert.equal(created.status, 201);
  const item = created.data;
  assert.equal(item.price, 350.5);
  assert.match(item.image, /^\/media\/.+\.png$/);
  const photo = await fetch(base + item.image);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get('content-type'), 'image/png');

  // Guests see it right away, in their language (one still missing shows the couple's own words).
  let pub = (await call('/api/gifts')).data.items.find((i) => i.id === item.id);
  assert.equal(pub.title.en, 'Dinner in Oaxaca');
  assert.equal(pub.title.es, 'Jantar em Oaxaca');
  assert.equal(pub.description.en, 'Mole e mezcal.');
  assert.equal(pub.price, 350.5);

  const changed = await call(`/api/admin/catalog/${item.id}`, { method: 'PATCH', auth: true, body: { price: 400, repeatable: true, remove_image: true } });
  assert.equal(changed.data.price, 400);
  assert.equal(changed.data.image, null);
  assert.equal((await fetch(base + item.image)).status, 404);
  assert.equal((await call(`/api/admin/catalog/${item.id}`, { method: 'PATCH', auth: true, body: { price: 0 } })).status, 400);
  assert.equal((await call('/api/admin/catalog', { method: 'POST', auth: true, body: { title: '', price: 10 } })).status, 400);
  assert.equal((await call('/api/admin/catalog', { method: 'POST', auth: true, body: { title: 'X', price: 10, image_data: 'data:text/html;base64,PGI+' } })).status, 400);

  const ids = (await call('/api/admin/catalog', { auth: true })).data.map((i) => i.id);
  const reordered = await call('/api/admin/catalog/order', { method: 'PUT', auth: true, body: { ids: [item.id, ...ids.filter((id) => id !== item.id)] } });
  assert.equal(reordered.data[0].id, item.id);
  assert.equal((await call('/api/gifts')).data.items[0].id, item.id);

  // Totals use the new price.
  const pix = await call('/api/pix', { method: 'POST', body: { items: [{ id: item.id, qty: 2 }] } });
  assert.equal(pix.data.total, 800);

  assert.equal((await call(`/api/admin/catalog/${item.id}`, { method: 'DELETE', auth: true })).status, 204);
  assert.equal((await call('/api/pix', { method: 'POST', body: { items: [{ id: item.id, qty: 1 }] } })).status, 400);
  assert.equal((await call('/api/admin/catalog', { auth: true })).data.length, before.length);
});

test('a gift can be written in Spanish or English, and is shown in each guest\'s language', async () => {
  const add = (body) => call('/api/admin/catalog', { method: 'POST', auth: true, body: { price: 100, ...body } });
  const shown = async (id) => (await call('/api/gifts')).data.items.find((i) => i.id === id);
  // Saved while the translator was out of reach: everyone reads the Spanish, the couple's panel too.
  const comal = await add({ lang: 'es', title: { es: 'Comal para tortillas' }, description: { es: 'Para los domingos.' } });
  assert.equal(comal.status, 201);
  assert.equal(comal.data.lang, 'es');
  assert.equal(comal.data.title, 'Comal para tortillas');
  assert.match(comal.data.id, /^comal-para-tortillas-/);
  assert.deepEqual((await shown(comal.data.id)).title, { pt: 'Comal para tortillas', en: 'Comal para tortillas', es: 'Comal para tortillas' });
  // The text in the language it was written in is the one that can't be missing.
  assert.equal((await add({ lang: 'es', title: { pt: 'Chapa' } })).status, 400);
  // Translated later.
  const full = await call(`/api/admin/catalog/${comal.data.id}`, { method: 'PATCH', auth: true, body: { lang: 'es', title: { es: 'Comal para tortillas', pt: 'Chapa para tortilhas', en: 'Tortilla griddle' } } });
  assert.equal(full.data.title, 'Chapa para tortilhas');
  assert.deepEqual((await shown(comal.data.id)).title, { pt: 'Chapa para tortilhas', en: 'Tortilla griddle', es: 'Comal para tortillas' });
  // Changing something else leaves the language alone.
  assert.equal((await call(`/api/admin/catalog/${comal.data.id}`, { method: 'PATCH', auth: true, body: { price: 120 } })).data.lang, 'es');
  await call(`/api/admin/catalog/${comal.data.id}`, { method: 'DELETE', auth: true });
});

test('the panel finds the language of a gift and fills in the other two', async () => {
  await import('../public/gift-translate.js');
  const { complete, missing } = globalThis.GiftTranslate;
  let asked = [];
  let down = false;
  const service = (found) => async (url) => {
    const q = new URL(url).searchParams;
    const [from, to] = q.get('langpair').split('|');
    asked.push(`${from}>${to}`);
    if (down) return { json: async () => ({ responseStatus: 429, responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.' } }) };
    if (from === 'Autodetect' && found === to) return { json: async () => ({ responseStatus: '403', responseData: { translatedText: 'PLEASE SELECT TWO DISTINCT LANGUAGES' } }) };
    return { json: async () => ({ responseStatus: 200, responseData: { translatedText: 'someone&#39;s old text', detectedLanguage: found }, matches: [{ 'created-by': 'MateCat', translation: 'wrong' }, { 'created-by': 'MT!', translation: `${q.get('q').toLowerCase()} [${to}] &amp; co` }] }) };
  };

  // Written in Spanish: found out, and translated into the other two.
  const es = await complete({ title: ' Comal ', description: 'Para los domingos.', lang: null }, { fetch: service('es') });
  assert.equal(es.lang, 'es');
  assert.equal(es.failed, false);
  assert.deepEqual(es.title, { es: 'Comal', pt: 'Comal [pt-BR] & co', en: 'Comal [en-US] & co' });
  assert.equal(es.description.pt, 'Para los domingos. [pt-BR] & co.');
  // The service says "same language" when the text is already in the one asked for.
  assert.equal((await complete({ title: 'Batedeira', lang: null }, { fetch: service('pt') })).lang, 'pt');

  // Editing: only what changed is translated again, and a correction by hand stays.
  const was = { lang: 'es', titles: es.title, descriptions: es.description };
  assert.deepEqual(missing(was), []);
  asked = [];
  const same = await complete({ title: 'Comal', description: 'Para los domingos.', lang: null }, { was, typed: { title: { en: 'Griddle' } }, fetch: service('es') });
  assert.deepEqual(asked, []);
  assert.deepEqual(same.title, { es: 'Comal', pt: 'Comal [pt-BR] & co', en: 'Griddle' });
  const changed = await complete({ title: 'Comal grande', description: 'Para los domingos.', lang: 'es' }, { was, fetch: service('es') });
  assert.deepEqual(asked.sort(), ['es-MX>en-US', 'es-MX>pt-BR']);
  assert.equal(changed.title.pt, 'Comal grande [pt-BR] & co');
  assert.equal(changed.description.pt, es.description.pt);
  // A translation emptied by hand is done again.
  asked = [];
  await complete({ title: 'Comal', description: 'Para los domingos.', lang: null }, { was, typed: { title: { pt: '' } }, fetch: service('es') });
  assert.deepEqual(asked, ['es-MX>pt-BR']);

  // Out of allowance: the text is kept as written and the gift shows up as not translated.
  down = true;
  const lost = await complete({ title: 'Molcajete nuevo', lang: null }, { fetch: service('es') });
  assert.deepEqual(lost, { lang: 'pt', title: { pt: 'Molcajete nuevo' }, description: {}, failed: true });
  // An old translation of a text that changed doesn't stay behind.
  assert.deepEqual((await complete({ title: 'Otro', description: '', lang: 'es' }, { was, fetch: service('es') })).title, { es: 'Otro' });
  down = false;
  const later = { lang: 'pt', titles: lost.title, descriptions: {} };
  assert.deepEqual(missing(later), ['en', 'es']);
  const again = await complete({ title: 'Molcajete nuevo', lang: null }, { was: later, fetch: service('es') });
  assert.equal(again.lang, 'es');
  assert.equal(again.title.es, 'Molcajete nuevo');
});

test('a date the couple goes on is not a day of the calendar', async () => {
  await import('../public/gift-translate.js');
  const answers = {
    'Pizza romantic Date': ['Encontro romântico com pizza', 'Cita romántica con pizza'],
    'Dos citas románticas': ['Dois encontros românticos', 'Two romantic dates'],
    'Save the date cards': ['Cartões "reserve a data"', 'Tarjetas'],
    'Romantic date': ['Encontro romântico', 'Cita romántica'],
  };
  const fetch = async (url) => {
    const q = new URL(url).searchParams;
    const [, to] = q.get('langpair').split('|');
    const translatedText = answers[q.get('q')][to === 'pt-BR' ? 0 : 1];
    return { json: async () => ({ responseStatus: 200, responseData: { translatedText } }) };
  };
  const title = async (text, lang) => (await globalThis.GiftTranslate.complete({ title: text, lang }, { fetch })).title;
  assert.deepEqual(await title('Pizza Date', 'en'), { en: 'Pizza Date', pt: 'Encontro com pizza', es: 'Cita con pizza' });
  assert.deepEqual(await title('Dos citas', 'es'), { es: 'Dos citas', pt: 'Dois encontros', en: 'Two dates' });
  assert.equal((await title('Save the date cards', 'en')).pt, 'Cartões "reserve a data"');
  assert.equal((await title('Romantic date', 'en')).es, 'Cita romántica'); // written that way: it stays
});

test('one family can get its own price for a gift', async () => {
  const fam = (await call('/api/admin/invites', { method: 'POST', auth: true, body: { name: 'Padrinhos', seats: 2 } })).data;
  const other = (await call('/api/admin/invites', { method: 'POST', auth: true, body: { name: 'Vizinhos', seats: 2 } })).data;
  const normal = (await call('/api/gifts')).data.items.find((i) => i.id === 'passagens').price;

  const saved = await call(`/api/admin/invites/${fam.id}/prices`, { method: 'PUT', auth: true, body: { prices: { passagens: '1.500', frigideira: '' } } });
  assert.deepEqual(saved.data, { passagens: 1500 });
  assert.equal((await call(`/api/admin/invites/${fam.id}/prices`, { method: 'PUT', auth: true, body: { prices: { nada: 10 } } })).status, 400);
  assert.equal((await call(`/api/admin/invites/${fam.id}/prices`, { method: 'PUT', auth: true, body: { prices: { passagens: -5 } } })).status, 400);

  // That family sees and pays its price; everyone else (and the public page) keeps the normal one.
  const priceFor = async (token) => (await call(`/api/gifts${token ? `?invite=${token}` : ''}`)).data.items.find((i) => i.id === 'passagens').price;
  assert.equal(await priceFor(fam.token), 1500);
  assert.equal(await priceFor(other.token), normal);
  assert.equal(await priceFor(null), normal);
  const body = { items: [{ id: 'passagens', qty: 1 }] };
  assert.equal((await call('/api/pix', { method: 'POST', body: { ...body, invite: fam.token } })).data.total, 1500);
  assert.equal((await call('/api/pix', { method: 'POST', body: { ...body, invite: other.token } })).data.total, normal);
  await call('/api/checkout', { method: 'POST', body: { ...body, invite: fam.token, name: 'Padrinho' } });
  assert.equal(checkoutParams.line_items[0].price_data.unit_amount, 150000);

  const row = (await call('/api/admin/invites', { auth: true })).data.find((i) => i.id === fam.id);
  assert.equal(row.special_prices, 1);
  assert.equal((await call('/api/admin/catalog', { auth: true })).data.find((i) => i.id === 'passagens').special_prices, 1);

  // Clearing it goes back to normal.
  await call(`/api/admin/invites/${fam.id}/prices`, { method: 'PUT', auth: true, body: { prices: { passagens: '' } } });
  assert.equal(await priceFor(fam.token), normal);
  for (const id of [fam.id, other.id]) await call(`/api/admin/invites/${id}`, { method: 'DELETE', auth: true });
});

test('each language has its currency, and what is charged is what was shown', async () => {
  const add = async (body) => (await call('/api/admin/invites', { method: 'POST', auth: true, body: { seats: 2, ...body } })).data;
  const list = async (q) => (await call(`/api/gifts?${q}`)).data;
  const price = (l, id = 'passagens') => l.items.find((i) => i.id === id).price;
  await call('/api/admin/settings', { method: 'PUT', auth: true, body: { usd_rate: '5,00', mxn_rate: '0,30' } });
  assert.equal((await call('/api/admin/settings', { method: 'PUT', auth: true, body: { mxn_rate: '3,30' } })).status, 400); // upside down
  // Anyone at the gift list: reais, dollars, pesos (in tens).
  assert.deepEqual([(await list('lang=pt')).currency, price(await list('lang=pt'))], ['BRL', 500]);
  assert.deepEqual([(await list('lang=en')).currency, price(await list('lang=en'))], ['USD', 100]);
  assert.deepEqual([(await list('lang=es')).currency, price(await list('lang=es'))], ['MXN', 1670]);

  // A Spanish invite starts in pesos; its own price is kept, and follows the guest to another language.
  const garcia = await add({ name: 'García', lang: 'es' });
  assert.equal(garcia.currency, 'MXN');
  await call(`/api/admin/invites/${garcia.id}/prices`, { method: 'PUT', auth: true, body: { prices: { passagens: '1000' } } });
  assert.equal(price(await list(`lang=es&invite=${garcia.token}`)), 1000);
  assert.equal(price(await list(`lang=pt&invite=${garcia.token}`)), 300);
  assert.equal(price(await list(`lang=en&invite=${garcia.token}`)), 60);
  // The couple's choice for an invite holds in the invite's own language.
  const ana = await add({ name: 'Ana', lang: 'es', currency: 'BRL' });
  assert.equal((await list(`lang=es&invite=${ana.token}`)).currency, 'BRL');

  const cart = { items: [{ id: 'passagens', qty: 1 }], invite: garcia.token, name: 'G', currency: 'MXN', lang: 'es' };
  await call('/api/checkout', { method: 'POST', body: cart });
  assert.deepEqual([checkoutParams.line_items[0].price_data.currency, checkoutParams.line_items[0].price_data.unit_amount], ['mxn', 100000]);
  assert.equal(checkoutParams.metadata.brl_cents, '30000');
  assert.equal((await call('/api/pix', { method: 'POST', body: cart })).data.total, 300);
  await call('/api/checkout', { method: 'POST', body: { ...cart, invite: undefined, currency: 'USD', lang: 'en' } });
  assert.deepEqual([checkoutParams.line_items[0].price_data.currency, checkoutParams.line_items[0].price_data.unit_amount], ['usd', 10000]);
  assert.equal((await call('/api/pix', { method: 'POST', body: { customAmount: 50 } })).data.total, 50); // the openings' Pix: reais
  for (const i of [garcia, ana]) await call(`/api/admin/invites/${i.id}`, { method: 'DELETE', auth: true });
});

test('guests give any amount: Pix has no minimum, the card only Stripe\'s', async () => {
  const pix = (body) => call('/api/pix', { method: 'POST', body });
  for (const amount of [0.01, 1, 5.5, 200000]) assert.equal((await pix({ customAmount: amount })).data.total, amount);
  assert.equal((await pix({ customAmount: 0.01, currency: 'MXN' })).data.total, 0.01); // less than a centavo in reais
  for (const amount of [0, -5, 'abc', 1000000]) assert.equal((await pix({ customAmount: amount })).status, 400, String(amount));
  const card = (customAmount, currency) => call('/api/checkout', { method: 'POST', body: { customAmount, currency, name: 'A' } });
  for (const [amount, currency] of [[0.5, 'BRL'], [0.5, 'USD'], [10, 'MXN']]) {
    assert.equal((await card(amount - 0.01, currency)).status, 400, currency);
    assert.equal((await card(amount, currency)).status, 200, currency);
    assert.equal(checkoutParams.line_items[0].price_data.unit_amount, amount * 100);
  }
});

test('an invite in dollars sees and pays dollars, with its own prices or the couple\'s rate', async () => {
  const add = async (body) => (await call('/api/admin/invites', { method: 'POST', auth: true, body: { seats: 2, ...body } })).data;
  const john = await add({ name: 'John & Mary', lang: 'en' });
  const ana = await add({ name: 'Ana' });
  assert.deepEqual([john.currency, ana.currency], ['USD', 'BRL']); // English starts in dollars
  assert.equal((await add({ name: 'Kate', lang: 'en', currency: 'BRL' })).currency, 'BRL');
  assert.equal((await call(`/api/admin/invites/${ana.id}`, { method: 'PATCH', auth: true, body: { currency: 'EUR' } })).status, 400);

  // The rate turns normal prices into whole dollars.
  assert.equal((await call('/api/admin/settings', { method: 'PUT', auth: true, body: { usd_rate: 'abc' } })).status, 400);
  assert.equal((await call('/api/admin/settings', { method: 'PUT', auth: true, body: { usd_rate: '5,50' } })).data.usd_rate, 5.5);
  assert.equal((await call('/api/admin/settings', { auth: true })).data.opening, 'envelope'); // untouched
  const listFor = async (token) => (await call(`/api/gifts${token ? `?invite=${token}` : ''}`)).data;
  const price = (list, id) => list.items.find((i) => i.id === id).price;
  let list = await listFor(john.token);
  assert.equal(list.currency, 'USD');
  assert.equal(price(list, 'passagens'), 91); // 500 / 5.50
  assert.deepEqual([list.customAmount, list.cardMin], [{ min: 0.01, max: 999999.99 }, 0.5]);
  assert.equal((await listFor(null)).currency, 'BRL');
  assert.equal(price(await listFor(ana.token), 'passagens'), 500);

  // The couple's own dollar price for this invite is what is shown and charged.
  assert.deepEqual((await call(`/api/admin/invites/${john.id}/prices`, { method: 'PUT', auth: true, body: { prices: { passagens: '120.50' } } })).data, { passagens: 120.5 });
  list = await listFor(john.token);
  assert.equal(price(list, 'passagens'), 120.5);
  const cart = { items: [{ id: 'passagens', qty: 2 }], invite: john.token, name: 'John' };
  await call('/api/checkout', { method: 'POST', body: cart });
  assert.equal(checkoutParams.line_items[0].price_data.currency, 'usd');
  assert.equal(checkoutParams.line_items[0].price_data.unit_amount, 12050);
  assert.deepEqual(checkoutParams.adaptive_pricing, { enabled: false });
  assert.deepEqual([checkoutParams.allowed_payment_method_types, checkoutParams.payment_method_types], [['card'], undefined]); // Stripe removed the old name
  assert.equal(checkoutParams.metadata.brl_cents, String(24100 * 5.5));
  // Pix only exists in reais: the same gift at the couple's rate.
  assert.equal((await call('/api/pix', { method: 'POST', body: cart })).data.total, 1325.5);

  // Recorded in dollars, counted in reais.
  const before = (await call('/api/admin/summary', { auth: true })).data.money.cardCents;
  stripeSession = { currency: 'usd', amount_total: 24100 };
  await call('/api/checkout/confirm?session_id=cs_test_usd');
  stripeSession = {};
  const gift = (await call('/api/admin/gifts', { auth: true })).data.find((g) => g.reference === 'cs_test_usd');
  assert.deepEqual([gift.paid_currency, Number(gift.paid_cents), Number(gift.amount_cents)], ['USD', 24100, 132550]);
  assert.equal((await call('/api/admin/summary', { auth: true })).data.money.cardCents, before + 132550);

  // Moving the invite to reais never reads its dollar prices as reais.
  await call(`/api/admin/invites/${john.id}`, { method: 'PATCH', auth: true, body: { currency: 'BRL' } });
  list = await listFor(john.token);
  assert.deepEqual([list.currency, price(list, 'passagens')], ['BRL', 500]);
  assert.equal((await call('/api/admin/invites', { auth: true })).data.find((i) => i.id === john.id).special_prices, 0);

  for (const i of (await call('/api/admin/invites', { auth: true })).data) {
    if (['John & Mary', 'Ana', 'Kate'].includes(i.name)) await call(`/api/admin/invites/${i.id}`, { method: 'DELETE', auth: true });
  }
  await call(`/api/admin/gifts/${gift.id}`, { method: 'DELETE', auth: true });
});

test('the gift list has its own public page', async () => {
  const page = await call('/presentes');
  assert.equal(page.status, 200);
  assert.match(page.data, /<title>Lista de presentes · Pedro &amp; Sara<\/title>/);
  assert.match(page.data, /data-gift-grid/);
});

/* ---------------- the couple edits the site ---------------- */

// As the couple (or a guest, with ?c=<code>) gets it; `public: true` as anyone else does.
const siteConfig = async ({ code, open = false } = {}) => {
  const js = (await call(`/config.js${code ? `?c=${code}` : ''}`, { auth: !code && !open })).data;
  const window = {};
  new Function('window', js)(window); // same thing the browser does
  return window;
};
const login = async () => {
  const res = await fetch(`${base}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'segredo' }) });
  assert.equal(res.status, 200);
  cookie = res.headers.get('set-cookie').split(';')[0];
};
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('place, times and the couple\'s number go to guests and to the couple, never to someone without an invite', async () => {
  await login();
  const { data: inv } = await call('/api/admin/invites', { method: 'POST', auth: true, body: { name: 'Bia', seats: 1 } });
  await call('/api/admin/site', { method: 'PUT', auth: true, body: { texts: { pt: { 'hero.where': 'Às 16h no Jabuticaba', 'day.travelText': 'Vans às 15h', 'letter.p1': 'Oi' } } } });
  const secret = new RegExp(`${SECRET.source}|15h|900000000|911111111`, 'i');
  await call('/api/admin/site', { method: 'PUT', auth: true, body: { info: { ...VENUE, whatsapp: '(61) 91111-1111' } } });
  assert.equal((await siteConfig({ code: inv.token })).WEDDING.whatsapp, '5561911111111');
  assert.equal((await siteConfig({ open: true })).WEDDING.whatsapp, '');
  assert.doesNotMatch((await call('/config.js')).data, secret);
  await call('/api/admin/site', { method: 'PUT', auth: true, body: { info: VENUE } });
  // Nothing a stranger can ask for carries them: pages, scripts, texts, the openings, a code that doesn't exist.
  const asked = ['/config.js', '/config.js?open', '/config.js?c=nao-existe', '/config.js?c=../x', '/', '/pt', '/en', '/es', '/presentes', '/obrigado', '/c/nao-existe', '/c/nao-existe?noenvelope',
    '/i18n.js', '/app.js', '/conceitos/base.js', '/conceitos/envelope.html', '/conceitos/fita.html', '/conceitos/postal.html', '/conceitos/', '/api/gifts', '/api/invite/nao-existe'];
  for (const path of asked) assert.doesNotMatch(String((await call(path)).data.error ?? (await call(path)).data), secret, path);
  const open = await siteConfig({ open: true });
  assert.equal(open.SITE.guest, false);
  assert.equal(open.SITE.texts.pt['letter.p1'], 'Oi');
  assert.equal(open.WEDDING.date.slice(0, 10), '2027-07-17');
  for (const conf of [await siteConfig(), await siteConfig({ code: inv.token })]) {
    assert.equal(conf.SITE.guest, true);
    assert.match(conf.WEDDING.ceremony.place, /Jabuticaba/);
    assert.equal(conf.WEDDING.whatsapp, '5561900000000');
    assert.equal(conf.SITE.texts.pt['day.travelText'], 'Vans às 15h');
  }
  // The guest's own pages ask with their code; the open site doesn't.
  for (const q of ['', '?noenvelope']) assert.match((await call(`/c/${inv.token}${q}`)).data, new RegExp(`src="/config\\.js\\?c=${inv.token}"`));
  assert.match((await call('/')).data, /src="\/config\.js\?open"/);
  await call('/api/admin/site', { method: 'PUT', auth: true, body: { texts: {} } });
  await call(`/api/admin/invites/${inv.id}`, { method: 'DELETE', auth: true });
});

test('every page asks for the scripts and styles of this version', async () => {
  for (const path of ['/', '/presentes', '/admin', '/obrigado', '/c/nao-existe']) {
    const files = [...(await call(path)).data.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css)[^"]*)"/g)].map((m) => m[1]);
    assert.ok(files.length > 2, path);
    for (const f of files) {
      assert.match(f, /^\/config\.js|\?v=\w+$/, `${path} ${f}`);
      assert.equal((await fetch(base + f)).status, 200, f);
    }
  }
});

test('one invite can have its own letter', async () => {
  await login();
  const { data: inv } = await call('/api/admin/invites', { method: 'POST', auth: true, body: { name: 'Madrinha Lu', seats: 1 } });
  const letter = async () => (await call(`/api/invite/${inv.token}?preview`)).data.letter;
  const save = (body) => call(`/api/admin/invites/${inv.id}`, { method: 'PATCH', auth: true, body });
  assert.equal(await letter(), null); // the site's letter
  await save({ letter_title: ' Para  você ', letter_text: 'Lu,\r\n\r\n\r\n\r\nobrigado por tudo.\nBeijo' });
  assert.deepEqual(await letter(), { title: 'Para você', text: 'Lu,\n\nobrigado por tudo.\nBeijo' });
  await save({ seats: 2 }); // editing something else keeps it
  assert.equal((await letter()).title, 'Para você');
  await save({ letter_title: '', letter_text: '' });
  assert.equal(await letter(), null);
  await call(`/api/admin/invites/${inv.id}`, { method: 'DELETE', auth: true });
});

test('site editing needs the admin password', async () => {
  assert.equal((await call('/api/admin/site')).status, 401);
  assert.equal((await call('/api/admin/site', { method: 'PUT', body: { hidden: ['gifts'] } })).status, 401);
  assert.equal((await call('/api/admin/site/photo', { method: 'POST', body: { slot: 'hero1', image_data: PNG } })).status, 401);
  assert.equal((await fetch(`${base}/api/admin/site/music`, { method: 'POST', headers: { 'Content-Type': 'audio/mpeg' }, body: Buffer.alloc(64) })).status, 401);
});

test('texts, order, hidden parts and details reach the public site', async () => {
  await login();
  const saved = await call('/api/admin/site', {
    method: 'PUT',
    auth: true,
    body: {
      texts: { pt: { 'photo.cap1': 'Nosso começo', 'not.a.key': 'x' }, en: { 'photo.cap1': 'Our start' } },
      order: ['gifts', 'letter', 'day', 'rsvp'],
      hidden: ['day', 'rsvp'],
      info: { ceremony: { place: 'Igreja </script> Matriz' } },
    },
  });
  assert.equal(saved.status, 200);
  const { SITE, WEDDING } = await siteConfig();
  assert.equal(SITE.texts.pt['photo.cap1'], 'Nosso começo');
  assert.equal(SITE.texts.en['photo.cap1'], 'Our start');
  assert.equal(SITE.texts.pt['not.a.key'], undefined);
  assert.deepEqual(SITE.order, ['gifts', 'letter', 'day', 'rsvp']);
  assert.deepEqual(SITE.hidden, ['day']); // the reply can never be hidden
  assert.equal(WEDDING.ceremony.place, 'Igreja </script> Matriz');
  assert.ok(WEDDING.rsvpDeadline && WEDDING.couple.first, 'details not sent keep their value');
  assert.equal((await call('/api/admin/site', { method: 'PUT', auth: true, body: { info: { ceremony: { mapsUrl: 'javascript:alert(1)' } } } })).status, 400);
  await call('/api/admin/site', { method: 'PUT', auth: true, body: { info: VENUE } });
});

test('the invitation shows names, date and place, and leads on to the site', async () => {
  assert.equal('opening_reply' in (await call('/api/admin/settings', { auth: true })).data, false);
  const read = (f) => readFileSync(new URL(`../public/conceitos/${f}`, import.meta.url), 'utf8');
  for (const page of ['envelope.html', 'fita.html', 'postal.html']) {
    const html = read(page);
    assert.doesNotMatch(html, /data-rsvp|data-pix-open|data-calendar/, page); // the reply and the gifts are on the site
    for (const part of ['data-site', 'data-skip', 'data-vt="letter"']) assert.ok(html.includes(part), `${page}: ${part}`);
    assert.ok(read(page.replace('.html', '.js')).includes('opened()'), `${page}: opened()`);
  }
});

test("the envelope's lining: a pattern and two colours of its own", async () => {
  const put = (body) => call('/api/admin/site', { method: 'PUT', auth: true, body });
  assert.equal((await siteConfig()).SITE.liner, '');
  assert.equal((await put({ liner: 'nowhere' })).status, 400);
  const { data } = await put({ liner: 'folhas', colors: { liner: '#F3E4D3', linerInk: '#7a2438' } });
  assert.equal(data.liner, 'folhas');
  assert.deepEqual((await siteConfig()).SITE.colors, { liner: '#f3e4d3', linerInk: '#7a2438' });
  // saving something else doesn't touch it
  assert.equal((await put({ texts: {} })).data.liner, 'folhas');

  // until it is chosen, its colour goes along with the buttons' and the pattern never disappears in it
  const w = {};
  new Function('window', readFileSync(new URL('../public/conceitos/colors.js', import.meta.url), 'utf8'))(w);
  const { LINERS, linerColors, linerCss, contrast } = w.OpeningColors;
  assert.equal(linerColors({ accent: '#7a2438' }).ground, '#7a2438');
  assert.equal(linerColors({ accent: '#7a2438', liner: '#f3e4d3' }).ground, '#f3e4d3');
  for (const { id } of LINERS.slice(2)) {
    const { ground, ink } = linerColors({ liner: '#e8c060' }, id);
    assert.ok(contrast(ground, ink) > 1.7, id);
    assert.match(linerCss(id, {}), /^background:#35391d url/);
  }
  await put({ liner: '', colors: {} });
});

test('the couple\'s number comes from the server, and the party follows the ceremony without a time', async () => {
  const put = (info) => call('/api/admin/site', { method: 'PUT', auth: true, body: { info } });
  await put({});
  let { WEDDING } = await siteConfig();
  assert.equal(WEDDING.whatsapp, '5561900000000');
  assert.equal(WEDDING.party.time, '');

  await put({ whatsapp: '(61) 91111-1111', party: { time: '19h' } });
  ({ WEDDING } = await siteConfig());
  assert.equal(WEDDING.whatsapp, '5561911111111');
  assert.equal(WEDDING.party.time, '19h');

  await put({ whatsapp: '', party: { time: '' } }); // emptied in the admin: back to the defaults
  ({ WEDDING } = await siteConfig());
  assert.equal(WEDDING.whatsapp, '5561900000000');
  assert.equal(WEDDING.party.time, '');
  await put(VENUE);
});

test('the opening background is one of ours, and goes back to the original', async () => {
  const put = (texture) => call('/api/admin/site', { method: 'PUT', auth: true, body: { texture } });
  const { OpeningColors } = await (async () => { const w = {}; new Function('window', (await call('/conceitos/colors.js')).data)(w); return w; })();
  assert.ok(OpeningColors.TEXTURES.length >= 8);
  for (const { id } of OpeningColors.TEXTURES) { // every one in the admin exists, with its thumbnail
    assert.equal((await put(id)).status, 200, id);
    for (const mini of [false, true]) assert.equal((await fetch(base + OpeningColors.textureSrc(id, mini))).status, 200, id);
  }
  assert.equal((await siteConfig()).SITE.texture, OpeningColors.TEXTURES.at(-1).id);
  for (const bad of ['nenhum', '../paper', 'linho-mini']) assert.equal((await put(bad)).status, 400, bad);
  assert.equal((await put('')).data.texture, '');
});

test('the opening colours are saved, checked and put back', async () => {
  assert.deepEqual((await siteConfig()).SITE.colors, {});
  const saved = await call('/api/admin/site', { method: 'PUT', auth: true, body: { colors: { ground: '#5B2433', seal: '#7c1f35', nope: '#000000', accent: '' } } });
  assert.equal(saved.status, 200);
  assert.deepEqual((await siteConfig()).SITE.colors, { ground: '#5b2433', seal: '#7c1f35' });
  for (const bad of ['red', '#fff', '#12345g', 'url(x)']) {
    assert.equal((await call('/api/admin/site', { method: 'PUT', auth: true, body: { colors: { ground: bad } } })).status, 400);
  }
  await call('/api/admin/site', { method: 'PUT', auth: true, body: { hidden: [] } }); // other edits leave the colours alone
  assert.equal((await siteConfig()).SITE.colors.ground, '#5b2433');
  await call('/api/admin/site', { method: 'PUT', auth: true, body: { colors: {} } });
  assert.deepEqual((await siteConfig()).SITE.colors, {});

  // the lists in the browser and in the server are the same, and the ready-made sets stay readable
  const window = {};
  new Function('window', await (await fetch(`${base}/conceitos/colors.js`)).text())(window);
  const { KEYS, PALETTES, contrast, inkOn, HEX } = window.OpeningColors;
  const { COLOR_KEYS } = await import('../lib/site.js');
  assert.deepEqual(KEYS.map((k) => k.key), COLOR_KEYS);
  for (const { name, colors } of PALETTES) {
    assert.deepEqual(Object.keys(colors), COLOR_KEYS.filter((k) => !['ink', 'title', 'liner', 'linerInk'].includes(k)), name); // letters follow the paper, the lining the buttons
    assert.ok(Object.values(colors).every((c) => HEX.test(c)), name);
    assert.ok(contrast(colors.accent, inkOn(colors.accent)) >= 4.5, `${name}: button text`);
    assert.ok(contrast(colors.ground, inkOn(colors.ground)) >= 4.5, `${name}: text on the background`);
  }
});

test('the couple can put their own photo behind the site and the opening', async () => {
  await login();
  const save = (body) => call('/api/admin/site', { method: 'PUT', auth: true, body });
  const photo = (body) => call('/api/admin/site/photo', { method: 'POST', auth: true, body: { image_data: PNG, ...body } });
  // not before the photo is there, and only with a real colour
  assert.equal((await save({ texture: 'foto' })).status, 400);
  assert.equal((await save({ page: { texture: 'foto' } })).status, 400);
  assert.equal((await photo({ slot: 'pageBack', tone: 'red' })).status, 400);

  assert.equal((await photo({ slot: 'pageBack', tone: '#AABBCC' })).status, 200);
  assert.equal((await photo({ slot: 'openingBack', tone: '#112233' })).status, 200);
  assert.equal((await save({ texture: 'foto', veil: 20, page: { texture: 'foto', veil: 45, cover: false, colors: { sage: '#ABCDEF', nope: '#000000' } } })).status, 200);
  for (const bad of [{ veil: 95 }, { veil: 'x' }, { page: { veil: -1 } }, { page: { colors: { sage: 'blue' } } }, { page: { texture: 'nenhum' } }]) assert.equal((await save(bad)).status, 400);
  const { SITE } = await siteConfig();
  assert.equal(SITE.texture, 'foto');
  assert.equal(SITE.veil, 20);
  assert.deepEqual(SITE.tones, { pageBack: '#aabbcc', openingBack: '#112233' });
  assert.deepEqual(SITE.page, { colors: { sage: '#abcdef' }, texture: 'foto', veil: 45, cover: false });
  assert.equal((await fetch(base + SITE.photos.pageBack)).status, 200);

  // without its photo, each background goes back to the original; the colours stay
  await call('/api/admin/site/photo/pageBack', { method: 'DELETE', auth: true });
  await call('/api/admin/site/photo/openingBack', { method: 'DELETE', auth: true });
  const after = (await siteConfig()).SITE;
  assert.equal(after.texture, '');
  assert.equal(after.page.texture, '');
  assert.deepEqual(after.page.colors, { sage: '#abcdef' });
  assert.deepEqual(after.tones, {});
  await save({ page: {} });
});

test('fonts are chosen from the list, in general or for one passage', async () => {
  await login();
  const save = (fonts) => call('/api/admin/site', { method: 'PUT', auth: true, body: { fonts } });
  assert.equal((await save({ title: 'playfair', names: 'greatvibes', nope: 'lora', text: '' })).status, 200);
  assert.deepEqual((await siteConfig()).SITE.fonts, { title: 'playfair', names: 'greatvibes' });
  assert.equal((await save({ title: 'Comic Sans' })).status, 400);
  await call('/api/admin/site', { method: 'PUT', auth: true, body: { hidden: [] } }); // other edits leave them alone
  assert.equal((await siteConfig()).SITE.fonts.title, 'playfair');
  await save({});
  assert.deepEqual((await siteConfig()).SITE.fonts, {});
  // every page that uses the look loads it
  for (const page of ['/', '/obrigado', '/conceitos/envelope', '/conceitos/fita', '/conceitos/postal', '/admin']) assert.match((await call(page)).data, /src="\/look\.js/, page);
});

test('a site photo can be changed and put back', async () => {
  await login();
  assert.equal((await call('/api/admin/site/photo', { method: 'POST', auth: true, body: { slot: 'nope', image_data: PNG } })).status, 400);
  const saved = await call('/api/admin/site/photo', { method: 'POST', auth: true, body: { slot: 'story1', image_data: PNG } });
  assert.equal(saved.status, 200);
  const url = (await siteConfig()).SITE.photos.story1;
  const img = await fetch(base + url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  await call('/api/admin/site/photo/story1', { method: 'DELETE', auth: true });
  assert.equal((await siteConfig()).SITE.photos.story1, undefined);
  assert.equal((await fetch(base + url)).status, 404);
});

test('the ideas of what to wear: shown to guests only, and the couple adds, moves and removes them', async () => {
  await login();
  const outfits = async () => (await siteConfig()).SITE.outfits;
  const original = await outfits();
  assert.equal(original.length, 8);
  for (const src of original) for (const file of [src, src.replace('.webp', '-p.webp')]) assert.equal((await fetch(base + file)).status, 200, file);
  const change = (method, body, auth = true) => call('/api/admin/site/outfits', { method, auth, body });
  for (const [method, body] of [['POST', { image_data: PNG }], ['PUT', { src: original[0], remove: true }], ['DELETE']]) assert.equal((await change(method, body, false)).status, 401);

  const added = (await change('POST', { image_data: PNG })).data;
  assert.equal(added.outfits.length, 9);
  assert.equal(added.outfitsChanged, true);
  const mine = added.outfits[8];
  assert.equal((await fetch(base + mine)).status, 200);
  assert.deepEqual((await change('PUT', { src: mine, move: -1 })).data.outfits, [...original.slice(0, 7), mine, original[7]]);
  await change('PUT', { src: original[0], move: -1 }); // already the first one
  assert.equal((await outfits())[0], original[0]);
  assert.equal((await change('PUT', { src: original[0], move: 5 })).status, 400);
  assert.equal((await change('PUT', { src: '/media/other.png', remove: true })).status, 400);
  await change('PUT', { src: original[1], remove: true });
  await change('PUT', { src: mine, remove: true });
  assert.equal((await fetch(base + mine)).status, 404);
  assert.deepEqual(await outfits(), original.filter((_, i) => i !== 1));

  // all of them out: the card opens nothing; and back to the first ones
  for (const src of await outfits()) await change('PUT', { src, remove: true });
  assert.deepEqual(await outfits(), []);
  const back = (await change('DELETE')).data;
  assert.deepEqual([back.outfits, back.outfitsChanged], [original, false]);

  // someone without an invite doesn't get them
  const w = {};
  new Function('window', await (await fetch(`${base}/config.js`)).text())(w);
  assert.deepEqual(w.SITE.outfits, []);
});

test('the part of a photo that shows is chosen for the site and for the gifts', async () => {
  await login();
  const photo = (body) => call('/api/admin/site/photo', { method: 'POST', auth: true, body: { image_data: PNG, ...body } });
  const frame = (slot, focus) => call(`/api/admin/site/focus/${slot}`, { method: 'PUT', auth: true, body: { focus } });
  const focus = async () => (await siteConfig()).SITE.focus;
  assert.equal((await call('/api/admin/site/focus/hero2', { method: 'PUT', body: { focus: { x: 1, y: 1 } } })).status, 401);
  assert.equal((await photo({ slot: 'hero2', focus: { x: 50, y: 100, z: 1.504 } })).status, 200);
  assert.deepEqual(await focus(), { hero2: { x: 50, y: 100, z: 1.5 } });
  assert.equal((await frame('ceremony', { x: 12.34, y: 0 })).status, 200); // the example photo too
  assert.deepEqual((await focus()).ceremony, { x: 12.3, y: 0, z: 1 });
  for (const bad of [{ x: -1, y: 0 }, { x: 0, y: 101 }, { x: 0, y: 0, z: 9 }, { x: 'a', y: 1 }, 'top', {}]) assert.equal((await frame('hero2', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await frame('nope', { x: 1, y: 1 })).status, 400);
  assert.equal((await frame('hero2', { x: 31.64, y: 59.7, w: 50.8, h: 37.5 })).status, 200); // the box that has to show
  assert.deepEqual((await focus()).hero2, { x: 31.6, y: 59.7, w: 50.8, h: 37.5 });
  for (const bad of [{ x: 60, y: 0, w: 50, h: 50 }, { x: 0, y: 0, w: 1, h: 50 }, { x: -2, y: 0, w: 50, h: 50 }, { x: 0, y: 0, w: 50 }]) assert.equal((await frame('hero2', bad)).status, 400, JSON.stringify(bad));
  await photo({ slot: 'hero2' }); // another photo starts from the middle
  assert.equal((await focus()).hero2, undefined);
  await call('/api/admin/site/photo/hero2', { method: 'DELETE', auth: true });
  await call('/api/admin/site/photo/ceremony', { method: 'DELETE', auth: true });
  assert.deepEqual(await focus(), {});

  const gift = (await call('/api/admin/catalog', { method: 'POST', auth: true, body: { title: 'Jantar a dois', price: 100, image_data: PNG, image_focus: { x: 50, y: 80, z: 1 } } })).data;
  const seen = async () => (await call('/api/gifts')).data.items.find((i) => i.id === gift.id).focus;
  const patch = (body) => call(`/api/admin/catalog/${gift.id}`, { method: 'PATCH', auth: true, body });
  assert.deepEqual(await seen(), { x: 50, y: 80, z: 1 });
  await patch({ price: 120 });
  assert.deepEqual(await seen(), { x: 50, y: 80, z: 1 });
  await patch({ image_focus: { x: 50, y: 20, z: 2 } });
  assert.deepEqual(await seen(), { x: 50, y: 20, z: 2 });
  assert.equal((await patch({ image_focus: { x: 500, y: 20 } })).status, 400);
  await patch({ image_data: PNG });
  assert.equal(await seen(), undefined);
  await call(`/api/admin/catalog/${gift.id}`, { method: 'DELETE', auth: true });
});

test('the box chosen on a photo is in view whatever the shape of the screen', () => {
  const w = {};
  new Function('window', 'document', readFileSync(new URL('../public/look.js', import.meta.url), 'utf8'))(w, {});
  const [pw, ph] = [1200, 1600]; // a tall photo, with the couple at the bottom
  const box = { x: 40, y: 62, w: 24, h: 22 };
  for (const [fw, fh, covered] of [[296, 282, 28], [366, 371, 28], [740, 317, 28], [796, 614, 28], [702, 828, 0], [1262, 1008, 0], [1000, 400, 0], [200, 900, 0]]) {
    const { x, y, z } = w.Look.seen(box, pw, ph, fw, fh, covered);
    const scale = Math.max(fw / pw, fh / ph) * z;
    const left = ((pw - fw / scale) * x) / 100, top = ((ph - fh / scale) * y) / 100;
    const [l, t, r, b] = [(box.x * pw) / 100, (box.y * ph) / 100, ((box.x + box.w) * pw) / 100, ((box.y + box.h) * ph) / 100];
    assert.ok(z >= 1 && z <= 3 && left <= l && top <= t && left + fw / scale >= r && top + (fh - covered) / scale >= b, `${fw}x${fh}`);
  }
  const old = { x: 50, y: 20, z: 2 };
  assert.equal(w.Look.seen(old, pw, ph, 300, 300), old); // framed before the box existed
});

test('every colour of the site reaches the page', async () => {
  // look.js and colors.js as the browser runs them, on a page that only keeps the variables
  const vars = {};
  const page = { documentElement: { style: { setProperty: (k, v) => { vars[k] = v; }, removeProperty: (k) => { delete vars[k]; } }, classList: { toggle() {} } }, querySelector: () => null };
  const w = {};
  for (const file of ['conceitos/colors.js', 'look.js']) new Function('window', 'document', readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8'))(w, page);
  w.Look.page({});
  assert.deepEqual(vars, {}); // nothing chosen: the original design
  const colors = Object.fromEntries(w.Look.COLORS.map(({ key }, i) => [key, `#${(0x204060 + i * 0x0a0b0c).toString(16)}`]));
  w.Look.page({ page: { colors } });
  const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  for (const [key, value] of Object.entries(colors)) {
    const name = Object.keys(vars).find((k) => vars[k] === value && css.includes(`var(${k}`)) || (key === 'mark' && '--mark-paper');
    assert.ok(name, `${key} is used by the page`);
  }
  assert.ok(vars['--mark-paper'] && vars['--title-day'] && vars['--on-day']);
});

test('songs: several, in any order, each streamed by range (Safari needs it), and one by one removed', async () => {
  await login();
  const song = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(5000, 7)]);
  const send = (type, body, name = 'Nossa canção.mp3') => fetch(`${base}/api/admin/site/music`, { method: 'POST', headers: { 'Content-Type': type, 'X-File-Name': encodeURIComponent(name), Cookie: cookie }, body });
  const change = (body) => call('/api/admin/site/music', { method: 'PUT', auth: true, body });
  const play = (body) => call('/api/admin/site/music/play', { method: 'PUT', auth: true, body });
  const names = async () => (await siteConfig()).SITE.music?.songs.map((s) => s.name) ?? null;
  assert.equal((await send('text/html', Buffer.from('<h1>'))).status, 400);
  assert.equal((await send('audio/mpeg', song)).status, 200);
  const { music } = (await siteConfig()).SITE;
  assert.deepEqual([music.songs[0].name, music.start, music.then], ['Nossa canção', 'first', 'next']);
  const { src } = music.songs[0];
  const part = await fetch(base + src, { headers: { Range: 'bytes=0-1' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 0-1/${song.length}`);
  assert.equal((await part.arrayBuffer()).byteLength, 2);
  assert.equal((await fetch(base + src, { headers: { Range: 'bytes=999999-' } })).status, 416);

  await send('audio/mpeg', song, 'Segunda.mp3');
  await send('audio/mpeg', song, 'Terceira.mp3');
  assert.deepEqual(await names(), ['Nossa canção', 'Segunda', 'Terceira']);
  await change({ src, move: 1 });
  assert.deepEqual(await names(), ['Segunda', 'Nossa canção', 'Terceira']);
  assert.equal((await change({ src: '/media/other.mp3', remove: true })).status, 400);

  // how they play: everywhere, and in one invite
  assert.equal((await play({ start: 'nope', then: 'loop' })).status, 400);
  assert.equal((await play({ start: 'random', then: 'never' })).status, 400);
  assert.equal((await play({ start: 'random', then: 'loop' })).status, 200);
  const { data: invite } = await call('/api/admin/invites', { method: 'POST', auth: true, body: { name: 'Com música', seats: 1 } });
  const patch = (body) => call(`/api/admin/invites/${invite.id}`, { method: 'PATCH', auth: true, body });
  const config = async (query = '') => { const w = {}; new Function('window', await (await fetch(`${base}/config.js${query}`)).text())(w); const m = w.SITE.music; return m && [m.start, m.then]; };
  const mine = `?c=${invite.token}`;
  assert.deepEqual(await config(mine), ['random', 'loop']);
  assert.equal((await patch({ music: { start: '/media/other.mp3', then: 'loop' } })).status, 400);
  assert.deepEqual((await patch({ music: { start: src, then: 'next' } })).data.music, { start: src, then: 'next' });
  assert.deepEqual(await config(mine), [src, 'next']);
  assert.deepEqual(await config(), ['random', 'loop']);
  await patch({ name: 'Com música, outro nome' });
  assert.deepEqual(await config(mine), [src, 'next']); // saving something else keeps it

  // the song goes: the site and the invite stop asking for it
  await play({ start: src, then: 'loop' });
  await change({ src, remove: true });
  assert.equal((await fetch(base + src)).status, 404);
  assert.deepEqual(await config(), ['first', 'loop']);
  assert.deepEqual(await config(mine), ['first', 'loop']);
  assert.equal((await call('/api/admin/invites', { auth: true })).data.find((i) => i.id === invite.id).music, null);
  for (const s of (await siteConfig()).SITE.music.songs) await change({ src: s.src, remove: true });
  assert.equal(await names(), null);
  await call(`/api/admin/invites/${invite.id}`, { method: 'DELETE', auth: true });
});

test('the single song from before there could be several keeps playing', async () => {
  const before = await db.get("SELECT value FROM settings WHERE key = 'site'");
  await db.run("INSERT INTO settings (key, value) VALUES ('site', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [JSON.stringify({ music: { src: '/media/old.mp3', name: 'Antiga' } })]);
  assert.deepEqual((await siteConfig()).SITE.music, { songs: [{ src: '/media/old.mp3', name: 'Antiga' }], start: 'first', then: 'next' });
  await db.run("UPDATE settings SET value = ? WHERE key = 'site'", [before?.value ?? '{}']);
});

test('no page tells visitors to ask for an invite, and every editable text exists in the three languages', async () => {
  const { readFile } = await import('node:fs/promises');
  const { TEXT_KEYS } = await import('../lib/site.js');
  const read = (f) => readFile(new URL(`../public/${f}`, import.meta.url), 'utf8');
  for (const f of ['index.html', 'app.js', 'i18n.js', 'conceitos/envelope.html', 'conceitos/fita.html', 'conceitos/postal.html']) {
    assert.doesNotMatch(await read(f), /nolink|pe[cç]a o seu link|não encontrou o seu convite|ask us for your/i, f);
  }
  const window = {};
  new Function('window', await read('i18n.js'))(window);
  for (const l of ['pt', 'en', 'es']) for (const k of TEXT_KEYS) assert.ok(window.I18N[l][k], `${l} ${k}`);
});

test('each link has its own preview: general wording, a guest\'s own, and photos', async () => {
  await login();
  const page = async (path) => (await call(path)).data;
  const og = (html, name) => html.match(new RegExp(`<meta property="og:${name}" content="([^"]*)"`))?.[1];
  const { data: inv } = await call('/api/admin/invites', { method: 'POST', auth: true, body: { name: 'Tia "Lu" <b>&', seats: 2, lang: 'en' } });
  const link = `/c/${inv.token}`;

  // Defaults: in the guest's language, with the name (safely written) and full addresses.
  let html = await page(link);
  assert.equal(og(html, 'description'), 'An invitation for Tia &quot;Lu&quot; &lt;b&gt;&amp;. Tap to open.');
  assert.equal(og(html, 'image'), `${base}/img/site/share.jpg`);
  assert.equal(og(html, 'url'), base + link);
  assert.equal((html.match(/og:title/g) || []).length, 1);
  assert.match(og(await page('/presentes'), 'title'), /Lista de presentes/);
  // People without an invite never read about one.
  for (const path of ['/', '/presentes', '/c/nao-existe']) assert.doesNotMatch(og(await page(path), 'description'), /convite|invit/i, path);

  // The couple's general wording…
  const share = { invite: { en: { title: 'We are getting married!', text: '{nome}, come!' } }, site: { title: '  Nosso   site ' }, extra: 1 };
  assert.equal((await call('/api/admin/site', { method: 'PUT', body: { share } })).status, 401);
  const saved = await call('/api/admin/site', { method: 'PUT', auth: true, body: { share } });
  assert.deepEqual(saved.data.share, { invite: share.invite, site: { pt: { title: 'Nosso site' } } }); // (the old way, one for all: the Portuguese)
  assert.equal(og(await page(link), 'title'), 'We are getting married!');
  assert.match(og(await page(link), 'description'), /^Tia .*, come!$/);
  assert.equal(og(await page('/'), 'title'), 'Nosso site');

  // …and this guest's own words and photo win.
  const own = await call(`/api/admin/invites/${inv.id}`, { method: 'PATCH', auth: true, body: { share_title: 'For my godmother' } });
  assert.equal(own.data.share_title, 'For my godmother');
  const image = `/api/admin/invites/${inv.id}/share-image`;
  assert.equal((await call(image, { method: 'POST', body: { image_data: PNG } })).status, 401);
  assert.equal((await call(image, { method: 'POST', auth: true, body: { image_data: 'x' } })).status, 400);
  const { share_image: src } = (await call(image, { method: 'POST', auth: true, body: { image_data: PNG } })).data;
  html = await page(link);
  assert.equal(og(html, 'title'), 'For my godmother');
  assert.equal(og(html, 'image'), base + src);
  assert.match(og(await page(`${link}?noenvelope`), 'title'), /godmother/);
  // Editing something else keeps them; clearing goes back to the general ones; nothing is left behind.
  await call(`/api/admin/invites/${inv.id}`, { method: 'PATCH', auth: true, body: { seats: 3 } });
  assert.equal(og(await page(link), 'title'), 'For my godmother');
  await call(`/api/admin/invites/${inv.id}`, { method: 'PATCH', auth: true, body: { share_title: '' } });
  assert.equal(og(await page(link), 'title'), 'We are getting married!');
  await call(`/api/admin/invites/${inv.id}`, { method: 'DELETE', auth: true });
  assert.equal((await fetch(base + src)).status, 404);
  // The guest's own data and the public settings don't carry any of this.
  assert.equal((await siteConfig()).SITE.share, undefined);
  await call('/api/admin/site', { method: 'PUT', auth: true, body: { share: {} } });
});

test('the general link: the same open site for everyone, one address per language, and each invite has its own', async () => {
  await login();
  const secret = SECRET;
  const og = (html, name) => html.match(new RegExp(`<meta property="og:${name}" content="([^"]*)"`))?.[1];
  // Also for the couple, logged in: what they see there is what people get.
  for (const path of ['/', '/pt', '/en', '/es', '/presentes']) assert.match((await call(path, { auth: true })).data, /src="\/config\.js\?open"/, path);
  const open = (await call('/config.js?open', { auth: true })).data;
  assert.doesNotMatch(open, secret);
  assert.match(open, /"guest":false/);
  // Their preview as a guest is another address, and only works logged in.
  assert.match((await call('/?preview')).data, /src="\/config\.js"/);
  assert.match((await call('/config.js', { auth: true })).data, secret);
  assert.doesNotMatch((await call('/config.js')).data, secret);

  // The card WhatsApp shows follows the language of the address, with the couple's words for each.
  assert.match(og((await call('/pt')).data, 'description'), /^Vamos nos casar em 17 de julho/);
  assert.match(og((await call('/en')).data, 'description'), /^We are getting married on July 17/);
  assert.match(og((await call('/es')).data, 'description'), /^Nos casamos el 17 de julio/);
  assert.equal(og((await call('/en')).data, 'locale'), 'en_US');
  await call('/api/admin/site', { method: 'PUT', auth: true, body: { share: { site: { en: { title: 'Our day' } } } } });
  assert.equal(og((await call('/en')).data, 'title'), 'Our day');
  assert.notEqual(og((await call('/pt')).data, 'title'), 'Our day');
  await call('/api/admin/site', { method: 'PUT', auth: true, body: { share: {} } });
  assert.equal((await call('/fr')).status, 404);

  // Same name, different links; each opens its own.
  const two = await Promise.all([1, 2].map(async () => (await call('/api/admin/invites', { method: 'POST', auth: true, body: { name: 'Família Lima', seats: 2 } })).data));
  assert.notEqual(two[0].token, two[1].token);
  for (const { token } of two) assert.match((await call(`/c/${token}`)).data, new RegExp(`config\\.js\\?c=${token}"`));
});

test('pages are sent with the couple\'s photos and colours, never the original ones first', async () => {
  const { firstPaint } = await import('../lib/first-paint.js');
  const read = (file) => readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
  const look = { photos: { hero1: '/media/a.jpg', postal: '/media/p.jpg' }, colors: { ground: '#5b2433' }, texture: 'folhas', page: { colors: { ground: '#26364d' } } };
  const home = firstPaint(read('index.html'), look);
  assert.match(home, /<link rel="preload" as="image" data-for="hero1" href="\/media\/a\.jpg">/);
  assert.match(home, /data-photo="hero1" src="\/media\/a\.jpg"/);
  assert.match(home, /data-photo="hero2" src="\/img\/site\/story-2\.jpg"/); // not changed: the original
  assert.match(home, /name="theme-color" content="#26364d"/);
  const card = firstPaint(read('conceitos/postal.html'), look, 'postal');
  assert.match(card, /name="theme-color" content="#5b2433"/);
  assert.match(card, /as="image" fetchpriority="high" href="\/conceitos\/img\/fundos\/folhas\.jpg"/);
  assert.match(card, /data-photo="postal" src="\/media\/p\.jpg"/);
  assert.equal(firstPaint(read('index.html')), read('index.html'));
  // every page a guest sees starts covered, and its look is applied before the body
  for (const file of ['index.html', 'obrigado.html', 'conceitos/envelope.html', 'conceitos/fita.html', 'conceitos/postal.html']) {
    assert.match(read(file), /<html lang="pt-BR" class="is-loading(?: is-public)?">[\s\S]*<script src="\/(look-page|conceitos\/first)\.js"[^>]*><\/script>[\s\S]*<\/head>/, file);
  }
});
