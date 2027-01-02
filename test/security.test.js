// What keeps strangers out: the panel's door, the answers only guests get, and what a payment call may do.
import http from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../lib/db.js';
import { createApp } from '../lib/app.js';
import { createLimiter, addressKey, networkKey } from '../lib/limits.js';
import { checkNewPassword, hashPassword, verifyPassword, WeakPassword } from '../lib/auth.js';
import { WEDDING } from '../lib/wedding.js';

const PASSWORD = 'segredo';
const PIX = { PIX_KEY: 'casal@example.com', PIX_RECEIVER_NAME: 'Pedro e Sara', PIX_CITY: 'Pirenopolis' };

// A site of its own, as it runs on Render: behind Cloudflare, which names each visitor in a header.
async function start({ env = {}, stripe = null, db, limits = true } = {}) {
  db ??= await openDb({ sqliteFile: ':memory:' });
  const app = createApp({ db, stripe, limits, env: { ADMIN_PASSWORD: PASSWORD, RENDER: 'true', PIX_UNSIGNED_UNTIL: '', ...PIX, ...env } });
  await app.locals.ready;
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  // `from`: the visitor's address; `cookie`: what that browser kept.
  async function call(path, { method = 'GET', body, from = '203.0.113.1', cookie = '', headers = {} } = {}) {
    const res = await fetch(base + path, {
      method,
      redirect: 'manual',
      headers: { 'CF-Connecting-IP': from, ...(body && { 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = text;
    try { data = JSON.parse(text); } catch { /* not json */ }
    // Only the cookies that were set (a cleared one comes back empty).
    const cookies = res.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('='));
    return { status: res.status, data, headers: res.headers, cookies, cookie: cookies.join('; ') };
  }
  const login = (password = PASSWORD, opts = {}) => call('/api/admin/login', { method: 'POST', body: { password }, ...opts });
  return { app, db, base, call, login, close: () => new Promise((resolve) => server.close(resolve)) };
}

// A request exactly as written, without the tidying a browser or fetch does to the address.
const raw = (base, path) => new Promise((resolve, reject) => {
  const { hostname, port } = new URL(base);
  const req = http.request({ hostname, port, path, method: 'GET' }, (res) => {
    let body = '';
    res.on('data', (chunk) => { body += chunk; });
    res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
  });
  req.on('error', reject);
  req.end();
});

test('request limits: a key that is over stays over, and a flood of addresses never shuts the door on everyone else', () => {
  let time = 0;
  const limiter = createLimiter({ windowMs: 1000, max: 2, maxKeys: 3, now: () => time });
  assert.deepEqual([limiter.take('a'), limiter.take('a'), limiter.take('a')], [true, true, false]);
  assert.equal(limiter.blocked('a'), true);
  assert.ok(limiter.retryAfter('a') >= 1);
  for (const key of ['b', 'c', 'd', 'e', 'f', 'g']) limiter.take(key);
  assert.equal(limiter.blocked('a'), true, 'filling the table does not unblock anyone');
  // With the table full, someone new is let through uncounted: a flood cannot make the site refuse real visitors.
  for (let i = 0; i < 5; i++) assert.equal(limiter.take('brand-new'), true);
  assert.equal(limiter.blocked('brand-new'), false);
  assert.equal(limiter.size, 3);
  // The few limiters strangers cannot fill (the panel's door) make late keys share one count instead.
  const door = createLimiter({ windowMs: 1000, max: 2, maxKeys: 3, whenFull: 'pool', now: () => time });
  for (const key of ['a', 'b', 'c']) door.take(key);
  assert.deepEqual([door.take('x'), door.take('y'), door.take('z')], [true, true, false]);
  assert.equal(door.blocked('anyone-else'), true);
  time = 1500;
  assert.equal(limiter.blocked('a'), false);
  assert.equal(limiter.take('a'), true);

  assert.equal(addressKey('203.0.113.9'), '203.0.113.9');
  assert.equal(addressKey('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(addressKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), addressKey('2001:db8:1:2::1'), 'one home network, one key');
  assert.notEqual(addressKey('2001:db8:1:2::1'), addressKey('2001:db8:1:3::1'));
  for (const junk of ['', undefined, 'garbage, 1.2.3.4', '1.2.3.4, 5.6.7.8', '<script>']) assert.equal(addressKey(junk), 'unknown');
  // One customer's whole IPv6 range (a /48) is one network; an IPv4 address is its own.
  assert.equal(networkKey('2001:db8:1:2::1'), networkKey('2001:db8:1:ffff:aaaa::9'));
  assert.notEqual(networkKey('2001:db8:1::1'), networkKey('2001:db8:2::1'));
  assert.equal(networkKey('203.0.113.9'), '203.0.113.9');
  assert.equal(networkKey('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(networkKey('nope'), 'unknown');
});

test('passwords are kept as a slow hash, and weak new ones are refused', async () => {
  const hash = await hashPassword('três palavras juntas');
  assert.match(hash, /^scrypt\$15\$8\$1\$/);
  assert.doesNotMatch(hash, /palavras/);
  assert.notEqual(hash, await hashPassword('três palavras juntas'), 'a new salt each time');
  assert.equal(await verifyPassword('três palavras juntas', hash), true);
  assert.equal(await verifyPassword('tres palavras juntas', hash), false);
  for (const junk of [undefined, '', 'plain', 'scrypt$99$8$1$x$y', `${hash}x`]) assert.equal(await verifyPassword('três palavras juntas', junk), false);

  const couple = ['Pedro', 'Sara'];
  for (const weak of ['curta', '123456789012', 'aaaaaaaaaaaa', 'abababababab', 'senha12345', 'pedroesara', 'PedroSara2027', ' girassol-cerrado-2027', 'girassol-cerrado-2027\n', 'x'.repeat(201), 42, null]) {
    assert.throws(() => checkNewPassword(weak, { couple }), WeakPassword, String(weak));
  }
  assert.equal(checkNewPassword('girassol-cerrado-2027', { couple }), 'girassol-cerrado-2027');
  assert.equal(checkNewPassword('quatro palavras bem simples', { couple }), 'quatro palavras bem simples');
});

test('every answer carries the browser rules: only this site\'s scripts run, nothing else frames it, https stays on', async () => {
  const site = await start();
  for (const path of ['/', '/presentes', '/admin', '/obrigado', '/conceitos/', '/api/gifts', '/config.js']) {
    const { headers } = await site.call(path);
    const policy = headers.get('content-security-policy');
    assert.match(policy, /script-src 'self'(;|$)/, path);
    assert.doesNotMatch(policy.match(/script-src[^;]*/)[0], /unsafe|\*|https?:/, path);
    for (const part of ["default-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'self'", "form-action 'self'"]) assert.ok(policy.includes(part), `${path}: ${part}`);
    assert.equal(headers.get('x-content-type-options'), 'nosniff', path);
    assert.equal(headers.get('x-frame-options'), 'SAMEORIGIN', path);
    assert.match(headers.get('strict-transport-security'), /max-age=31536000/, path);
    assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin', path);
    assert.equal(headers.get('x-powered-by'), null, path);
  }
  // An address that is nothing gets the strictest rule of all.
  assert.equal((await site.call('/nao-existe')).headers.get('content-security-policy'), "default-src 'none'");
  // Private addresses are never listed by a search engine.
  for (const path of ['/admin', '/api/gifts', '/c/abc1234', '/config.js', '/obrigado']) assert.match((await site.call(path)).headers.get('x-robots-tag') || '', /noindex/, path);
  assert.equal((await site.call('/')).headers.get('x-robots-tag'), null);
  await site.close();

  // A developer's http://localhost is not told to use https only.
  const local = await start({ env: { RENDER: '' } });
  assert.equal((await local.call('/')).headers.get('strict-transport-security'), null);
  assert.doesNotMatch((await local.login()).headers.getSetCookie().join(), /Secure/i);
  await local.close();
});

test('no page has a script written in it, so the rule above can stay strict', () => {
  const pages = (dir) => readdirSync(new URL(dir, import.meta.url)).filter((f) => f.endsWith('.html')).map((f) => [f, readFileSync(new URL(dir + f, import.meta.url), 'utf8')]);
  for (const [name, html] of [...pages('../public/'), ...pages('../public/conceitos/')]) {
    for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) assert.match(tag, /\ssrc="\/[^"/][^"]*"/, `${name}: ${tag}`);
    assert.doesNotMatch(html, /\son(click|load|error|submit|input|change)\s*=/i, name);
    assert.doesNotMatch(html, /javascript:/i, name);
  }
});

test('place and times are in no file a browser can ask for, whatever the address looks like', async () => {
  // The file the site starts from names the couple and the day, nothing else.
  for (const key of ['ceremony', 'party']) assert.deepEqual(Object.values(WEDDING[key]).filter(Boolean), [], key);
  assert.equal(WEDDING.cityShort, '');
  assert.equal(WEDDING.whatsapp, '');
  assert.match(WEDDING.date, /T12:00/);

  const site = await start();
  const venue = {
    date: '2027-07-17T16:00:00-03:00', cityShort: 'Pirenópolis, GO',
    ceremony: { time: '16h', place: 'Espaço Jabuticaba', address: 'Rua 7, Pirenópolis', mapsUrl: 'https://maps.app.goo.gl/exemplo' },
    party: { time: '18h', place: 'Espaço Jabuticaba', address: 'Rua 7, Pirenópolis', mapsUrl: 'https://maps.app.goo.gl/exemplo' },
  };
  const secret = /Jabuticaba|16h|18h|T16:|Rua 7|maps\.app|Piren[oó]polis/i;
  const { cookie } = await site.login();
  assert.equal((await site.call('/api/admin/site', { method: 'PUT', cookie, body: { info: venue } })).status, 200);
  const invite = (await site.call('/api/admin/invites', { method: 'POST', cookie, body: { name: 'Bia', seats: 1 } })).data;
  assert.match((await site.call(`/config.js?c=${invite.token}`)).data, secret, 'the guest gets them');

  // A photo of the place is the place: only the guest's page and data carry it, also in what is written into the page itself.
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const placePhoto = (await site.call('/api/admin/site/photo', { method: 'POST', cookie, body: { slot: 'ceremony', image_data: PNG } })).data.photos.ceremony;
  const openPhoto = (await site.call('/api/admin/site/photo', { method: 'POST', cookie, body: { slot: 'hero1', image_data: PNG } })).data.photos.hero1;
  assert.match(placePhoto, /^\/media\//);
  for (const path of ['/', '/en', '/presentes', '/obrigado', '/?preview', '/config.js', '/config.js?open', '/c/naoexiste?noenvelope']) assert.ok(!(await site.call(path)).data.includes(placePhoto), path);
  assert.ok((await site.call('/')).data.includes(openPhoto), 'the photos of the open site are written into it');
  assert.ok((await site.call(`/c/${invite.token}?noenvelope`)).data.includes(placePhoto));
  assert.ok((await site.call(`/config.js?c=${invite.token}`)).data.includes(placePhoto));
  assert.ok((await site.call('/?preview', { cookie })).data.includes(placePhoto), 'the couple previews the guest\'s site');

  // The same file under other spellings of its address: always the open version, or nothing.
  const spellings = ['/config.js', '/%63onfig.js', '/config%2Ejs', '//config.js', '/./config.js', '/conceitos/../config.js', '/conceitos/%2e%2e/config.js',
    '/CONFIG.JS', '/config.js/', '/config.js?c=', '/config.js?c[]=x', `/config.js?c=${invite.token.toUpperCase()}x`, '/wedding.js', '/lib/wedding.js', '/../lib/wedding.js', '/%2e%2e/lib/wedding.js',
    '/conceitos/..%2f..%2flib/wedding.js', '/.env', '/package.json', '/server.js', '/lib/keep-details.js', '/.git/config', '/data/wedding.db'];
  for (const path of spellings) {
    const res = await raw(site.base, path);
    assert.doesNotMatch(res.body, secret, path);
    assert.doesNotMatch(res.body, /ADMIN_PASSWORD|"dependencies"|\[core\]|SQLite format/, path);
  }
  // The openings and their gallery are the couple's: anyone else lands on the open site.
  for (const path of ['/conceitos', '/conceitos/', '/conceitos/index.html', '/conceitos/envelope', '/conceitos/fita.html', '/conceitos/postal?c=x', '/CONCEITOS/Envelope.HTML']) {
    const res = await site.call(path);
    assert.deepEqual([res.status, res.headers.get('location')], [302, '/'], path);
    if (path === path.toLowerCase()) assert.ok([200, 301].includes((await site.call(path, { cookie })).status), `${path} for the couple`);
  }
  assert.equal((await site.call('/conceitos/base.js')).status, 200);
  // The same files under another spelling (the file server decodes and tidies the address) are closed too.
  for (const path of ['/conceitos//index.html', '/%63onceitos/', '/conceitos/%69ndex.html', '/conceitos/%65nvelope', '//conceitos/envelope', '/conceitos/envelope%2Ehtml', '/conceitos%2Fenvelope.html', '/conceitos/./envelope.html', '/conceitos/img/../envelope.html', '/conceitos/%2e/fita', '/conceitos%5Cpostal.html', '/conceitos/a%5Cb/../envelope.html', '/conceitos/a%5Cb%2F..%2Findex.html', '/conceitos/%5C/../', '/a%5Cb/../conceitos/fita', '/conceitos/%5C%2F..%2Fenvelope']) {
    const res = await raw(site.base, path);
    assert.ok(res.status === 302 || res.status >= 400, `${path} -> ${res.status}`);
    assert.doesNotMatch(res.body, /Abrir o convite|Três jeitos/, path);
  }
  // A code that is nobody's shows the open site, never an invitation.
  for (const path of ['/c/naoexiste', '/c/naoexiste?noenvelope', '/c/..%2fapi%2finvite', '/C/naoexiste']) {
    const res = await site.call(path);
    assert.ok([302, 404].includes(res.status), `${path}: ${res.status}`);
    if (res.status === 302) assert.equal(res.headers.get('location'), '/', path);
  }
  const guestPage = await site.call(`/c/${invite.token}`);
  assert.equal(guestPage.status, 200);
  assert.match(guestPage.headers.get('cache-control'), /no-store/);
  assert.match((await site.call(`/config.js?c=${invite.token}`)).headers.get('cache-control'), /no-store/);

  // Someone without an invite pays a Pix code that names no town; a guest's code carries the bank's own.
  const anonymous = (await site.call('/api/pix', { method: 'POST', body: { customAmount: 50 } })).data;
  assert.doesNotMatch(anonymous.payload, /Pirenopolis/i);
  assert.match(anonymous.payload, /6006Brasil/);
  assert.match((await site.call('/api/pix', { method: 'POST', body: { customAmount: 50, invite: invite.token } })).data.payload, /6011Pirenopolis/);
  await site.close();
});

test('nothing under public/ names a map link, and the repository keeps no example of the place', () => {
  const walk = (dir) => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}${e.name}/`) : [`${dir}${e.name}`]));
  for (const file of walk('../public/').filter((f) => /\.(html|js|css|json|txt|svg|webmanifest)$/.test(f))) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /maps\.app\.goo\.gl\/\w|google\.[a-z.]+\/maps\/|goo\.gl\/maps\/\w/i, file);
  }
});

test('the panel\'s door: five wrong passwords and that address waits; the couple still gets in from theirs', async () => {
  const site = await start();
  const thief = '198.51.100.7';
  for (let i = 0; i < 5; i++) assert.equal((await site.login(`errada${i}`, { from: thief })).status, 401);
  const locked = await site.login(PASSWORD, { from: thief });
  assert.equal(locked.status, 429, 'even the right password waits');
  assert.ok(Number(locked.headers.get('retry-after')) > 60);
  assert.match(locked.data.error, /minutos/);
  assert.equal(locked.cookie, '');
  // An address written by the visitor in a header Cloudflare doesn't set changes nothing.
  assert.equal((await site.login(PASSWORD, { from: thief, headers: { 'X-Forwarded-For': '1.2.3.4', 'X-Real-IP': '1.2.3.4', Forwarded: 'for=1.2.3.4' } })).status, 429);
  // Every address of one home's IPv6 network counts as one.
  for (let i = 0; i < 5; i++) await site.login('errada', { from: `2001:db8:5:5::${i + 1}` });
  assert.equal((await site.login(PASSWORD, { from: '2001:db8:5:5:ffff::9' })).status, 429);

  const couple = await site.login(PASSWORD, { from: '203.0.113.50' });
  assert.equal(couple.status, 200);
  const flags = couple.headers.getSetCookie().find((c) => c.startsWith('wedding_admin='));
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(flags.includes(flag), flag);
  assert.equal((await site.call('/api/admin/me', { cookie: couple.cookie })).status, 200);

  // Many addresses guessing at once: the door slows down for strangers, not for a browser it knows.
  for (let i = 0; i < 20; i++) await site.login('errada', { from: `198.51.100.${100 + i}` });
  const stranger = await site.login(PASSWORD, { from: '192.0.2.77' });
  assert.equal(stranger.status, 429);
  assert.ok(Number(stranger.headers.get('retry-after')) <= 3);
  const again = await site.login(PASSWORD, { from: '192.0.2.78', cookie: couple.cookie });
  assert.equal(again.status, 200);
  // That pass ends with "sair de todos os outros aparelhos" and with a new password, like the session itself.
  const ended = await site.call('/api/admin/sessions/end', { method: 'POST', cookie: again.cookie });
  assert.equal((await site.login(PASSWORD, { from: '192.0.2.79', cookie: couple.cookie })).status, 429, 'the old pass no longer skips the queue');
  assert.equal((await site.login(PASSWORD, { from: '192.0.2.80', cookie: ended.cookie })).status, 200);
  await site.close();
});

test('thousands of addresses in one hand (an IPv6 /48) get fifteen tries between them, not five each', async () => {
  const site = await start();
  for (let i = 0; i < 15; i++) assert.equal((await site.login('errada', { from: `2001:db8:77:${i + 1}::1` })).status, 401, `try ${i + 1}`);
  assert.equal((await site.login(PASSWORD, { from: '2001:db8:77:ffff::1' })).status, 429);
  assert.equal((await site.login(PASSWORD, { from: '2001:db8:78::1' })).status, 200, 'another network is not affected');
  await site.close();

  // A network can be a carrier's whole pool: the neighbours' wrong tries never keep out a browser
  // that has logged in before, nor stop it from changing the password.
  const again = await start();
  const couple = await again.login(PASSWORD, { from: '2001:db8:99:1::1' });
  for (let i = 0; i < 15; i++) await again.login('errada', { from: `2001:db8:99:${i + 2}::1` });
  assert.equal((await again.login(PASSWORD, { from: '2001:db8:99:fff::1' })).status, 429, 'a stranger of that network waits');
  assert.equal((await again.login(PASSWORD, { from: '2001:db8:99:ffe::1', cookie: couple.cookie })).status, 200, 'the couple gets in');
  assert.equal((await again.call('/api/admin/password', { method: 'POST', from: '2001:db8:99:1::1', cookie: couple.cookie, body: { current: PASSWORD, next: 'girassol-cerrado-2027' } })).status, 200);
  await again.close();
});

test('a session cookie is only what this server signed, and a broken one is just not a session', async () => {
  const site = await start();
  const { cookie } = await site.login();
  const session = cookie.split('; ').find((c) => c.startsWith('wedding_admin='));
  const [expires, signature] = session.slice('wedding_admin='.length).split('.');
  const forged = [
    'wedding_admin=1', 'wedding_admin=%E0%A4%A', 'wedding_admin=%', `wedding_admin=${Number(expires) + 1}.${signature}`, `wedding_admin=${expires}.${'A'.repeat(43)}`,
    `wedding_admin=${expires}.${signature}x`, `wedding_admin=${'9'.repeat(13)}.${signature}`, 'wedding_admin=; wedding_known=x', `wedding_admin=${signature}`,
    cookie.split('; ').find((c) => c.startsWith('wedding_known=')).replace('wedding_known=', 'wedding_admin='),
  ];
  for (const bad of forged) assert.equal((await site.call('/api/admin/me', { cookie: bad })).status, 401, bad);
  assert.equal((await site.call('/', { cookie: 'wedding_admin=%E0%A4%A; x=%' })).status, 200);
  assert.equal((await site.call('/api/admin/me', { cookie: session })).status, 200);

  // A change asked for by a page of another site is refused, even with the couple's cookie.
  const hidden = { method: 'PUT', cookie: session, body: { hidden: ['gifts'] } };
  assert.equal((await site.call('/api/admin/site', { ...hidden, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await site.call('/api/admin/site', { ...hidden, headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await site.call('/api/admin/site', { ...hidden, headers: { 'Sec-Fetch-Site': 'same-origin' } })).status, 200);
  assert.equal((await site.call('/api/admin/login', { method: 'POST', body: { password: PASSWORD }, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await site.call('/api/admin/logout', { method: 'POST', cookie: session, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await site.call('/api/admin/logout', { method: 'POST', cookie: session })).status, 200);

  // Bodies that are not what they should be are a bad request, never a crash.
  const post = (body, type = 'application/json') => fetch(`${site.base}/api/pix`, { method: 'POST', headers: { 'Content-Type': type }, body });
  assert.equal((await post('{"items":')).status, 400);
  assert.equal((await post('x'.repeat(80_000))).status, 413);
  for (const path of ['/%E0%A4%A', '/c/%E0%A4%A', '/api/invite/%E0%A4%A', '/media/%E0%A4%A']) assert.ok([400, 404].includes((await raw(site.base, path)).status), path);
  await site.close();
});

test('the couple changes the password in the panel, and every other browser has to type the new one', async () => {
  const db = await openDb({ sqliteFile: ':memory:' });
  let site = await start({ db });
  const phone = (await site.login()).cookie;
  const laptop = (await site.login(PASSWORD, { from: '203.0.113.2' })).cookie;
  const change = (body, cookie = phone) => site.call('/api/admin/password', { method: 'POST', cookie, body });
  const next = 'girassol-cerrado-2027';

  assert.equal((await site.call('/api/admin/security')).status, 401);
  assert.equal((await change({ current: PASSWORD, next }, '')).status, 401);
  assert.deepEqual((await site.call('/api/admin/security', { cookie: phone })).data, { ownPassword: false, changedAt: null, minLength: 10, sessionDays: 30 });
  // The current password is asked again; a wrong one doesn't sign this browser out.
  const wrong = await change({ current: 'errada', next });
  assert.equal(wrong.status, 403);
  assert.equal((await site.call('/api/admin/me', { cookie: phone })).status, 200);
  for (const weak of ['curta', '123456789012', 'pedroesara', PASSWORD, '']) assert.equal((await change({ current: PASSWORD, next: weak })).status, 400, weak);
  assert.equal((await change({ current: PASSWORD })).status, 400);

  const changed = await change({ current: PASSWORD, next });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.ownPassword, true);
  assert.ok(Date.parse(changed.data.changedAt) > 0);
  const phoneNow = changed.cookie;
  assert.equal((await site.call('/api/admin/me', { cookie: phoneNow })).status, 200, 'this browser stays in');
  assert.equal((await site.call('/api/admin/me', { cookie: phone })).status, 401, 'its old cookie is gone');
  assert.equal((await site.call('/api/admin/me', { cookie: laptop })).status, 401, 'and so is every other browser');
  assert.equal((await site.login(PASSWORD, { from: '203.0.113.3' })).status, 401, 'the old password is over');
  assert.equal((await site.login(next, { from: '203.0.113.3' })).status, 200);
  // What is stored is a hash, never the password.
  const stored = (await db.get("SELECT value FROM settings WHERE key = 'admin_password'")).value;
  assert.doesNotMatch(stored, /girassol|segredo/);
  assert.match(JSON.parse(stored).hash, /^scrypt\$/);
  for (const row of await db.all('SELECT key, value FROM settings')) assert.doesNotMatch(row.value, /girassol-cerrado|^segredo$/, row.key);

  // "Sair de todos os outros aparelhos": same password, every other cookie stops working.
  const other = (await site.login(next, { from: '203.0.113.4' })).cookie;
  const ended = await site.call('/api/admin/sessions/end', { method: 'POST', cookie: phoneNow });
  assert.equal(ended.status, 200);
  assert.equal((await site.call('/api/admin/me', { cookie: other })).status, 401);
  assert.equal((await site.call('/api/admin/me', { cookie: phoneNow })).status, 401);
  assert.equal((await site.call('/api/admin/me', { cookie: ended.cookie })).status, 200);
  assert.equal((await site.call('/api/admin/sessions/end', { method: 'POST' })).status, 401);
  await site.close();

  // After a restart: the same password, and the browsers that were in stay in.
  site = await start({ db });
  assert.equal((await site.call('/api/admin/me', { cookie: ended.cookie })).status, 200);
  assert.equal((await site.login(PASSWORD)).status, 401);
  assert.equal((await site.login(next, { from: '203.0.113.5' })).status, 200);
  await site.close();

  // Forgotten: a new ADMIN_PASSWORD on the server takes over, and the panel's one is dropped.
  site = await start({ db, env: { ADMIN_PASSWORD: 'outra-do-servidor' } });
  assert.equal((await site.call('/api/admin/me', { cookie: ended.cookie })).status, 401);
  assert.equal((await site.login(next)).status, 401);
  const back = await site.login('outra-do-servidor', { from: '203.0.113.6' });
  assert.equal(back.status, 200);
  assert.equal((await site.call('/api/admin/security', { cookie: back.cookie })).data.ownPassword, false);
  await site.close();
});

test('a new ADMIN_PASSWORD on the server ends every session signed under the old one', async () => {
  const db = await openDb({ sqliteFile: ':memory:' });
  let site = await start({ db, env: { SESSION_SECRET: 'the-same-secret-before-and-after' } });
  const old = await site.login();
  assert.equal((await site.call('/api/admin/me', { cookie: old.cookie })).status, 200);
  await site.close();
  site = await start({ db, env: { SESSION_SECRET: 'the-same-secret-before-and-after', ADMIN_PASSWORD: 'trocada-no-servidor' } });
  assert.equal((await site.call('/api/admin/me', { cookie: old.cookie })).status, 401, 'a cookie from before the change is over');
  assert.equal((await site.call('/api/admin/invites', { cookie: old.cookie })).status, 401);
  assert.equal((await site.login(PASSWORD)).status, 401);
  assert.equal((await site.login('trocada-no-servidor', { from: '203.0.113.9' })).status, 200);
  await site.close();

  // A panel password saved under the old server password is only dropped once the new one is used.
  site = await start({ db, env: { ADMIN_PASSWORD: 'trocada-no-servidor' } });
  const inside = await site.login('trocada-no-servidor');
  await site.call('/api/admin/password', { method: 'POST', cookie: inside.cookie, body: { current: 'trocada-no-servidor', next: 'girassol-cerrado-2027' } });
  await site.close();
  site = await start({ db, env: { ADMIN_PASSWORD: 'outra-vez-trocada' } });
  assert.ok(await db.get("SELECT value FROM settings WHERE key = 'admin_password'"), 'starting alone writes nothing');
  // Removing the old record never decides the login: if the database refuses once, the next right login removes it.
  const run = db.run;
  db.run = async (sql, ...rest) => { if (/^DELETE FROM settings/i.test(sql)) { db.run = run; throw new Error('connection dropped'); } return run(sql, ...rest); };
  assert.equal((await site.login('outra-vez-trocada', { from: '203.0.113.8' })).status, 200);
  db.run = run;
  assert.ok(await db.get("SELECT value FROM settings WHERE key = 'admin_password'"), 'still there after the failed delete');
  assert.equal((await site.login('girassol-cerrado-2027')).status, 401);
  assert.equal((await site.login('outra-vez-trocada', { from: '203.0.113.9' })).status, 200);
  assert.equal(await db.get("SELECT value FROM settings WHERE key = 'admin_password'"), undefined);
  await site.close();

  // Two changes sent at the same moment: one wins, the other is told its "current" password is wrong.
  site = await start({ db, env: { ADMIN_PASSWORD: 'outra-vez-trocada' } });
  const { cookie } = await site.login('outra-vez-trocada');
  const both = await Promise.all(['primeira-nova-senha', 'segunda-nova-senha'].map((next) => site.call('/api/admin/password', { method: 'POST', cookie, body: { current: 'outra-vez-trocada', next } })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 403]);
  await site.close();
});

test('invite codes cannot be found by trying them', async () => {
  const site = await start();
  const { cookie } = await site.login();
  const invite = (await site.call('/api/admin/invites', { method: 'POST', cookie, body: { name: 'Bia', seats: 1 } })).data;
  const guesser = '198.51.100.20';
  for (let i = 0; i < 30; i++) assert.equal((await site.call(`/api/invite/chute${i}`, { from: guesser })).status, 404);
  // After thirty misses that visitor gets nothing for a while, not even with a code that exists.
  assert.equal((await site.call(`/api/invite/${invite.token}`, { from: guesser })).status, 429);
  assert.doesNotMatch((await site.call(`/config.js?c=${invite.token}`, { from: guesser })).data, /"guest":true/);
  assert.equal((await site.call(`/c/${invite.token}`, { from: guesser })).status, 302);
  // A payment that names the invite is refused there too, never taken as coming from nobody.
  assert.equal((await site.call('/api/pix', { method: 'POST', from: guesser, body: { customAmount: 20, invite: invite.token } })).status, 429);
  assert.equal((await site.call('/api/pix', { method: 'POST', from: guesser, body: { customAmount: 20 } })).status, 200);
  // Everyone else, and the couple, go on as before.
  assert.equal((await site.call(`/api/invite/${invite.token}`)).status, 200);
  assert.match((await site.call(`/config.js?c=${invite.token}`)).data, /"guest":true/);
  // Codes are seven of 31 characters, drawn by the system's random source.
  assert.match(invite.token, /^[a-z0-9]{7}$/);
  await site.close();
});

test('"já fiz o Pix" is limited, so nobody fills the couple\'s list with gifts that were never sent', async () => {
  const site = await start();
  const { cookie } = await site.login();
  const invite = (await site.call('/api/admin/invites', { method: 'POST', cookie, body: { name: 'Bia', seats: 1 } })).data;
  const sent = async (from, extra = {}) => {
    const cart = { customAmount: 20, ...extra };
    const code = (await site.call('/api/pix', { method: 'POST', body: cart, from })).data;
    return site.call('/api/pix/sent', { method: 'POST', body: { ...cart, txid: code.txid, sig: code.sig }, from });
  };
  const stranger = '198.51.100.30';
  for (let i = 0; i < 10; i++) assert.equal((await sent(stranger)).status, 200);
  assert.equal((await sent(stranger)).status, 429, 'ten an hour without an invite (a family shares an address)');
  for (let i = 0; i < 10; i++) assert.equal((await sent('198.51.100.31', { invite: invite.token })).status, 200);
  assert.equal((await sent('198.51.100.32', { invite: invite.token })).status, 429, 'ten an hour per invite, from any address');
  const gifts = (await site.call('/api/admin/gifts', { cookie })).data;
  assert.equal(gifts.length, 20);
  // A note without a signature is what the version before sent: taken only until the set moment.
  const grace = await start({ env: { PIX_UNSIGNED_UNTIL: new Date(Date.now() + 60_000).toISOString() } });
  const old = (await grace.call('/api/pix', { method: 'POST', body: { customAmount: 20 } })).data;
  assert.equal((await grace.call('/api/pix/sent', { method: 'POST', body: { customAmount: 20, txid: old.txid } })).status, 200);
  assert.equal((await grace.call('/api/pix/sent', { method: 'POST', body: { customAmount: 20, txid: 'PRESENTE0000AAAA', sig: 'errada' } })).status, 400, 'a wrong signature is never taken');
  await grace.close();
  // Only a full timestamp turns it on: a bare number is not read as a year.
  for (const value of ['48', '9999', '2028', 'never']) {
    const off = await start({ env: { PIX_UNSIGNED_UNTIL: value } });
    const code = (await off.call('/api/pix', { method: 'POST', body: { customAmount: 20 } })).data;
    assert.equal((await off.call('/api/pix/sent', { method: 'POST', body: { customAmount: 20, txid: code.txid } })).status, 400, value);
    await off.close();
  }
  assert.equal((await site.call('/api/pix/sent', { method: 'POST', body: { customAmount: 20, txid: old.txid }, from: '198.51.100.36' })).status, 400);
  // The same note sent again (a second tap) is answered from the list and spends nothing.
  const once = (await site.call('/api/pix', { method: 'POST', body: { customAmount: 20 }, from: '198.51.100.34' })).data;
  for (let i = 0; i < 15; i++) assert.deepEqual((await site.call('/api/pix/sent', { method: 'POST', body: { customAmount: 20, txid: once.txid, sig: once.sig }, from: '198.51.100.34' })).data, { ok: true });
  assert.equal((await site.call('/api/admin/gifts', { cookie })).data.length, 21);
  // Strangers asking for Pix codes never use up a guest's: forty addresses, thirty codes each.
  for (let a = 0; a < 40; a++) for (let i = 0; i < 30; i++) await site.call('/api/pix', { method: 'POST', body: { customAmount: 1 }, from: `192.0.2.${a + 1}` });
  assert.equal((await site.call('/api/pix', { method: 'POST', body: { customAmount: 20, invite: invite.token }, from: '198.51.100.35' })).status, 200);
  assert.ok(gifts.every((g) => g.status === 'pending' && g.method === 'pix'));
  // A signature made for one reference is not valid for another, nor for another site's database.
  const code = (await site.call('/api/pix', { method: 'POST', body: { customAmount: 20 }, from: '198.51.100.33' })).data;
  const twin = await start();
  assert.equal((await twin.call('/api/pix/sent', { method: 'POST', body: { customAmount: 20, txid: code.txid, sig: code.sig } })).status, 400);
  await twin.close();
  await site.close();
});

test('card: only what Stripe says is paid is written down, once, and the calls that open payments are limited', async () => {
  let created = 0;
  let params;
  const sessions = {}; // what Stripe would answer for each id
  const stripe = {
    checkout: {
      sessions: {
        async create(p) { created += 1; params = p; return { id: `cs_test_${created}`, url: `https://checkout.stripe.test/${created}` }; },
        async retrieve(id) {
          if (!sessions[id]) throw Object.assign(new Error(`No such checkout.session: ${id}; request req_123 sk_live_hidden`), { code: 'resource_missing', type: 'StripeInvalidRequestError' });
          return { id, ...sessions[id] };
        },
      },
    },
  };
  const site = await start({ stripe });
  const { cookie } = await site.login();
  const gifts = async () => (await site.call('/api/admin/gifts', { cookie })).data;
  const confirm = (id, from) => site.call(`/api/checkout/confirm?session_id=${id}`, { from });

  const opened = await site.call('/api/checkout', { method: 'POST', body: { customAmount: 80, name: 'Ana <b>' } });
  assert.equal(opened.status, 200);
  assert.ok(params.expires_at - Date.now() / 1000 <= 2 * 60 * 60 + 5, 'an unpaid checkout closes in two hours');
  assert.equal(params.metadata.brl_cents, '8000');
  assert.deepEqual(params.allowed_payment_method_types, ['card']);
  assert.match(params.success_url, /^http:\/\/127\.0\.0\.1:\d+\/obrigado\?/);

  // Not paid: nothing is recorded, and the page only learns that.
  sessions.cs_test_1 = { payment_status: 'unpaid', amount_total: 8000, currency: 'brl', metadata: params.metadata };
  assert.deepEqual((await confirm('cs_test_1')).data, { paid: false });
  assert.equal((await gifts()).length, 0);
  // Paid: recorded once, and the answer carries nothing about the giver.
  sessions.cs_test_1.payment_status = 'paid';
  assert.deepEqual((await confirm('cs_test_1')).data, { paid: true });
  assert.deepEqual((await confirm('cs_test_1')).data, { paid: true });
  assert.equal((await gifts()).length, 1);
  assert.equal((await gifts())[0].amount_cents, 8000);
  // Something late or out of order never takes a paid gift back…
  sessions.cs_test_1.payment_status = 'unpaid';
  await confirm('cs_test_1');
  assert.equal((await gifts())[0].status, 'paid');
  // …a paid session this site did not open is not a gift (other products of the same Stripe account)…
  sessions.cs_other = { payment_status: 'paid', amount_total: 999900, currency: 'brl', metadata: { guest_name: 'Ninguém' } };
  assert.deepEqual((await confirm('cs_other')).data, { paid: false });
  assert.equal((await gifts()).length, 1);
  // …and an id Stripe doesn't know says so without repeating what Stripe answered.
  const missing = await confirm('cs_nao_existe');
  assert.equal(missing.status, 404);
  // A few addresses asking about made-up payments never use up what a real giver needs.
  for (let a = 0; a < 12; a++) for (let i = 0; i < 20; i++) await site.call('/api/checkout/confirm?session_id=cs_inventada', { from: `192.0.2.${a + 100}` });
  assert.equal((await site.call('/api/checkout/confirm?session_id=cs_inventada', { from: '192.0.2.250' })).status, 404, 'someone else is still answered');
  // Stripe out of reach is "ask again", not "no such payment".
  const retrieve = stripe.checkout.sessions.retrieve;
  stripe.checkout.sessions.retrieve = async () => { throw Object.assign(new Error('Too many requests req_123'), { type: 'StripeRateLimitError' }); };
  const busy = await confirm('cs_test_ocupado');
  assert.equal(busy.status, 503);
  assert.doesNotMatch(JSON.stringify(busy.data), /req_123/);
  stripe.checkout.sessions.retrieve = retrieve;
  assert.doesNotMatch(JSON.stringify(missing.data), /req_123|sk_live|No such/);
  for (const bad of ['', 'x', 'cs_../../v1/customers', 'cs_a b', `cs_${'a'.repeat(300)}`]) assert.equal((await confirm(encodeURIComponent(bad))).status, 400, bad);

  // What the page sends can't change the price: unknown gifts, negative or absurd amounts are refused.
  for (const body of [{ items: [{ id: 'nao-existe', qty: 1 }] }, { customAmount: -5 }, { customAmount: 0.1 }, { customAmount: 1e9 }, { items: [{ id: 'frigideira', qty: -1 }] },
    { items: [{ id: 'frigideira', qty: 1 }, { id: 'frigideira', qty: 1 }] }, { items: [{ id: { toString: 1 }, qty: 1 }] }, { items: 'x' }, {}]) {
    const res = await site.call('/api/checkout', { method: 'POST', body, from: '198.51.100.41' });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.equal(created, 1, 'none of those reached Stripe');

  // Five checkouts in ten minutes for someone without an invite (what stops a card tester)…
  const tester = '198.51.100.40';
  for (let i = 0; i < 5; i++) assert.equal((await site.call('/api/checkout', { method: 'POST', body: { customAmount: 10 }, from: tester })).status, 200);
  const stopped = await site.call('/api/checkout', { method: 'POST', body: { customAmount: 10 }, from: tester });
  assert.equal(stopped.status, 429);
  assert.match(stopped.data.error, /Pix/);
  assert.equal(created, 6);
  // …and twenty questions to Stripe.
  for (let i = 0; i < 20; i++) await confirm(`cs_chute${i}`, tester);
  assert.equal((await confirm('cs_chute_final', tester)).status, 429);
  assert.deepEqual((await confirm('cs_test_1', tester)).data, { paid: true }, 'a gift already recorded is answered without asking Stripe');

  // When Stripe refuses, the guest learns it didn't work and nothing more.
  stripe.checkout.sessions.create = async () => { throw Object.assign(new Error('Invalid API Key provided: rk_live_****abcd'), { type: 'StripeAuthenticationError' }); };
  const failed = await site.call('/api/checkout', { method: 'POST', body: { customAmount: 10 }, from: '198.51.100.42' });
  assert.equal(failed.status, 502);
  assert.doesNotMatch(JSON.stringify(failed.data), /rk_live|API Key/);
  await site.close();
});

test('Stripe\'s own notices are taken only with its signature', async () => {
  const events = [];
  const stripe = {
    checkout: { sessions: { async create() { return { id: 'cs_x', url: 'https://x.test' }; }, async retrieve(id) { return { id, payment_status: 'unpaid', metadata: {} }; } } },
    webhooks: {
      constructEvent(body, signature, secret) {
        assert.ok(Buffer.isBuffer(body), 'the signature is checked over the bytes as they arrived');
        if (signature !== 'good' || secret !== 'whsec_test') throw new Error('bad signature');
        return JSON.parse(body.toString());
      },
    },
  };
  const site = await start({ stripe, env: { STRIPE_WEBHOOK_SECRET: 'whsec_test' } });
  const { cookie } = await site.login();
  const notice = (event, signature) => fetch(`${site.base}/api/stripe/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(signature && { 'Stripe-Signature': signature }) }, body: JSON.stringify(event) });
  const paid = { type: 'checkout.session.completed', data: { object: { id: 'cs_live_1', payment_status: 'paid', amount_total: 15000, currency: 'brl', metadata: { brl_cents: '15000', guest_name: 'Tio Zé' } } } };
  assert.equal((await notice(paid)).status, 400);
  assert.equal((await notice(paid, 'forged')).status, 400);
  assert.equal((await site.call('/api/admin/gifts', { cookie })).data.length, 0);
  assert.equal((await notice(paid, 'good')).status, 200);
  assert.equal((await notice(paid, 'good')).status, 200); // Stripe repeats notices
  events.push(...(await site.call('/api/admin/gifts', { cookie })).data);
  assert.equal(events.length, 1);
  assert.deepEqual([events[0].guest_name, events[0].amount_cents, events[0].status, events[0].method], ['Tio Zé', 15000, 'paid', 'card']);
  // Other kinds of notice, and sessions not paid, change nothing.
  await notice({ type: 'checkout.session.completed', data: { object: { id: 'cs_live_2', payment_status: 'unpaid', metadata: { brl_cents: '100' } } } }, 'good');
  await notice({ type: 'charge.refunded', data: { object: { id: 'cs_live_1' } } }, 'good');
  assert.equal((await site.call('/api/admin/gifts', { cookie })).data.length, 1);
  await site.close();

  // Without the secret on the server the address doesn't exist at all.
  const bare = await start({ stripe });
  assert.equal((await fetch(`${bare.base}/api/stripe/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': 'good' }, body: '{}' })).status, 404);
  await bare.close();
});

test('what guests type is stored as text and leaves the server as text', async () => {
  const site = await start({ limits: false });
  const { cookie } = await site.login();
  const nasty = '</script><img src=x onerror=alert(1)>';
  const invite = (await site.call('/api/admin/invites', { method: 'POST', cookie, body: { name: `Bia ${nasty}`, seats: 2 } })).data;
  // JSON answers never carry a < or > as such: read as a page by mistake, they are still only text.
  for (const path of [`/api/invite/${invite.token}`, '/api/gifts', '/api/admin/invites']) {
    const res = await fetch(site.base + path, { headers: { Cookie: cookie, 'CF-Connecting-IP': '203.0.113.1' } });
    assert.match(res.headers.get('content-type'), /application\/json/, path);
    assert.doesNotMatch(await res.text(), /[<>]/, path);
  }
  const page = await site.call(`/c/${invite.token}`);
  assert.doesNotMatch(page.data, /<img src=x/);
  const config = (await site.call(`/config.js?c=${invite.token}`)).data;
  assert.doesNotMatch(config, /<\/script/i);
  // The export opens in a spreadsheet: a name that looks like a formula is written as text.
  await site.call('/api/admin/invites', { method: 'POST', cookie, body: { name: '=HYPERLINK("http://evil.example";"clique")', seats: 1 } });
  await site.call('/api/admin/invites', { method: 'POST', cookie, body: { name: '@SUM(1+1)', seats: 1, notes: '+55 61 90000-0000' } });
  const sheet = await site.call('/api/admin/invites.csv', { cookie });
  assert.equal(sheet.status, 200);
  assert.match(sheet.data, /'=HYPERLINK/);
  assert.match(sheet.data, /'@SUM/);
  for (const cell of String(sheet.data).split(/[\n;]/).map((c) => c.replace(/^"/, ''))) assert.doesNotMatch(cell, /^[=+\-@\t\r]/, cell);
  // Control characters and broken emoji halves are dropped on the way in.
  const odd = await site.call('/api/admin/invites', { method: 'POST', cookie, body: { name: 'Zé\u0000\u0007 da\u202E Silva \ud83d', seats: 1 } });
  assert.equal(odd.status, 201);
  assert.equal(odd.data.name, 'Zé da\u202E Silva');
  const cut = await site.call('/api/admin/invites', { method: 'POST', cookie, body: { name: `${'a'.repeat(119)}\u{1F600}`, seats: 1 } });
  assert.equal(cut.data.name, 'a'.repeat(119), 'half an emoji at the cut is dropped, not shown as a broken character');
  await site.close();
});
