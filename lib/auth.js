// Who may use the admin panel: one password, and a signed cookie for the browsers that typed it.
//
// The password starts as ADMIN_PASSWORD (set on the server). The couple can change it in the panel
// (Segurança): the new one is kept in the database as a scrypt hash and the one on the server stops
// working. Forgot it? Change ADMIN_PASSWORD on the server: a value different from the one in use
// when the panel's password was saved takes its place again.
//
// A cookie is `<expires>.<signature>`. The signature's key comes from SESSION_SECRET (or, without
// one, from a random secret kept in the database) and from a "round" that changes with the password
// and with "sair de todos os aparelhos": every cookie signed before that stops working at once.
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { createLimiter } from './limits.js';

const COOKIE = 'wedding_admin';
const KNOWN = 'wedding_known'; // a browser that has already typed the right password once
const TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const KNOWN_MS = 400 * 24 * 60 * 60 * 1000;
export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 200;

const sha256 = (value) => createHash('sha256').update(String(value)).digest();
// The same password typed on a phone and on a computer must be the same bytes.
const norm = (value) => (typeof value === 'string' ? value.normalize('NFKC') : '');

function safeEqual(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/* ---------- password hashes: scrypt$<log2 N>$<r>$<p>$<salt>$<hash> ---------- */

const SCRYPT = { logN: 15, r: 8, p: 1, keylen: 32 };
// One at a time: each hash takes about 32 MB for a moment, and the server is small.
let queue = Promise.resolve();
function derive(password, salt, { logN, r, p, keylen }) {
  const run = () => new Promise((resolve, reject) => {
    scrypt(norm(password), salt, keylen, { N: 2 ** logN, r, p, maxmem: 256 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
  });
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, SCRYPT);
  return ['scrypt', SCRYPT.logN, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password, stored) {
  const [kind, logN, r, p, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const params = { logN: Number(logN), r: Number(r), p: Number(p) };
  // Never run a hash with odd costs, even if the stored text was tampered with.
  if (!(params.logN >= 14 && params.logN <= 17 && params.r === 8 && params.p >= 1 && params.p <= 2)) return false;
  const expected = Buffer.from(hash, 'base64url');
  if (expected.length < 16 || expected.length > 64) return false;
  const key = await derive(password, Buffer.from(salt, 'base64url'), { ...params, keylen: expected.length });
  return safeEqual(key, expected);
}

// Long, and still the first ones anybody tries.
const COMMON = ['1234567890', '12345678910', '123456789012', 'password123', 'qwertyuiop', 'senha12345', 'casamento123', '0123456789', '1q2w3e4r5t', 'abcdefghij', 'qwerty123456', 'iloveyou123'];
const letters = (text) => norm(text).toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');

export class WeakPassword extends Error {}
/** The new password as it will be kept, or a WeakPassword with what to change. */
export function checkNewPassword(value, { couple = [] } = {}) {
  const password = norm(value);
  const size = [...password].length;
  // A space copied along with the password would be part of it, and nobody would see it.
  if (password !== password.trim()) throw new WeakPassword('A senha não pode começar nem terminar com espaço.');
  if (size < MIN_PASSWORD) throw new WeakPassword(`A senha nova precisa de pelo menos ${MIN_PASSWORD} caracteres.`);
  if (size > MAX_PASSWORD) throw new WeakPassword(`A senha nova pode ter até ${MAX_PASSWORD} caracteres.`);
  const low = password.toLowerCase();
  if (new Set(low).size < 5 || COMMON.includes(low) || /^\d+$/.test(low) || /^(.{1,8})\1+$/.test(low)) {
    throw new WeakPassword('Essa senha é fácil de adivinhar. Junte três ou quatro palavras, ou misture letras, números e símbolos.');
  }
  // "pedroesara2027" is the first thing anyone would try.
  const names = couple.map(letters).filter((n) => n.length >= 3);
  const bare = letters(password);
  if (names.length && names.every((n) => bare.includes(n)) && bare.length - names.join('').length <= 4) {
    throw new WeakPassword('Não use só os nomes de vocês: é a primeira coisa que alguém tentaria.');
  }
  return password;
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    // A cookie that is not valid URL encoding is just not ours.
    try { out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim()); } catch { /* skip it */ }
  }
  return out;
}

/**
 * @param {object} opts
 * @param {string} opts.password  ADMIN_PASSWORD
 * @param {string} opts.secret    SESSION_SECRET
 * @param {boolean} opts.secure   cookies only over https
 * @param {{ get(key: string): Promise<string|undefined>, set(key: string, value: string): Promise<unknown>, del(key: string): Promise<unknown> }} opts.store  the settings kept in the database
 * @param {() => number} [opts.now]
 */
export function createAuth({ password, secret, secure, store, now = Date.now }) {
  const envPassword = norm(password);
  const enabled = Boolean(envPassword);
  let own = null; // { hash, changedAt }: the password saved in the panel, while it is the one in use
  let material = null; // the secret every key here comes from
  let key = null; // signs the session cookies of this round

  // One key per purpose, so a signature made for one thing is never valid for another.
  const keyFor = (purpose) => createHmac('sha256', sha256(material)).update(`wedding:${purpose}`).digest();
  async function newRound() {
    const round = randomBytes(18).toString('base64url');
    await store.set('admin_session_round', round);
    key = keyFor(`session:${round}`);
  }

  const ready = (async () => {
    // Without SESSION_SECRET the secret is made here once and kept with the site's data.
    material = String(secret || '').length >= 16 ? String(secret) : await store.get('admin_session_secret');
    if (!material) {
      material = randomBytes(32).toString('base64url');
      await store.set('admin_session_secret', material);
    }
    const round = await store.get('admin_session_round');
    if (round) key = keyFor(`session:${round}`);
    else await newRound();

    if (!enabled) return;
    let saved = null;
    try { saved = JSON.parse((await store.get('admin_password')) || 'null'); } catch { saved = null; }
    if (!saved?.hash) return;
    // Saved while another ADMIN_PASSWORD was on the server: the server's one is back in charge.
    if (await verifyPassword(envPassword, saved.env)) own = { hash: saved.hash, changedAt: saved.changed_at || null };
    else {
      await store.del('admin_password');
      await newRound();
    }
  })();

  // Wrong passwords. From one address: 5 in 15 minutes, then it waits for them to pass. From
  // everywhere: after 20 in 15 minutes the door takes one try every 3 seconds, so a thousand
  // computers guess no faster than one. A browser that has logged in before skips that queue
  // (it keeps its own limit), so the couple can still get in while someone is trying.
  const perAddress = createLimiter({ windowMs: 15 * 60 * 1000, max: 5, now });
  const everyone = createLimiter({ windowMs: 15 * 60 * 1000, max: 20, now });
  const SLOW_MS = 3000;
  let lastTry = 0;

  const sign = (expires) => createHmac('sha256', key).update(String(expires)).digest('base64url');
  const signKnown = (expires) => createHmac('sha256', keyFor('known-browser')).update(String(expires)).digest('base64url');
  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure, path: '/' };
  // `<13 digits>.<43 characters>`, still good for less than `ttl` from now.
  const valid = (value, signer, ttl) => {
    const m = /^(\d{13})\.([\w-]{43})$/.exec(value || '');
    return Boolean(m && Number(m[1]) >= now() && Number(m[1]) <= now() + ttl + 60_000 && safeEqual(m[2], signer(m[1])));
  };

  async function matches(input) {
    const typed = norm(input);
    if (!typed || typed.length > MAX_PASSWORD * 4) return false;
    if (own) return verifyPassword(typed, own.hash);
    return safeEqual(sha256(typed), sha256(envPassword));
  }

  return {
    enabled,
    ready,

    /**
     * { ok, locked, retryAfter }. `who` is the visitor's address key (lib/limits.js) and `req` the
     * request, to know a browser that has logged in before.
     */
    async checkPassword(input, who, req = null) {
      await ready;
      if (!enabled) return { ok: false, locked: false };
      if (perAddress.blocked(who)) return { ok: false, locked: true, retryAfter: perAddress.retryAfter(who) };
      const known = Boolean(req && valid(parseCookies(req.headers.cookie)[KNOWN], signKnown, KNOWN_MS));
      if (!known && everyone.blocked('all')) {
        const wait = lastTry + SLOW_MS - now();
        if (wait > 0) return { ok: false, locked: true, retryAfter: Math.ceil(wait / 1000) };
      }
      // Counted before the answer is known, so tries sent all at once cannot get past the limit.
      lastTry = now();
      perAddress.take(who);
      everyone.take('all');
      const ok = await matches(input);
      if (ok) { perAddress.forget(who); everyone.take('all', -1); }
      return { ok, locked: false };
    },

    issueCookie(res) {
      const expires = now() + TTL_MS;
      res.cookie(COOKIE, `${expires}.${sign(expires)}`, { ...cookieOptions, maxAge: TTL_MS });
      const known = now() + KNOWN_MS;
      res.cookie(KNOWN, `${known}.${signKnown(known)}`, { ...cookieOptions, maxAge: KNOWN_MS });
    },

    clearCookie(res) {
      res.clearCookie(COOKIE, cookieOptions);
    },

    isAdmin(req) {
      if (!enabled || !key) return false;
      return valid(parseCookies(req.headers.cookie)[COOKIE], sign, TTL_MS);
    },

    /** A signature for something this server handed out (`purpose` keeps each use apart). */
    stamp(purpose, text) {
      return createHmac('sha256', keyFor(`stamp:${purpose}`)).update(String(text)).digest('base64url');
    },
    checkStamp(purpose, text, signature) {
      return typeof signature === 'string' && signature.length === 43 && safeEqual(signature, this.stamp(purpose, text));
    },

    /** True when `next` would change nothing: the password just typed, or the one set on the server. */
    isCurrent(current, next) {
      return norm(current) === next || next === envPassword;
    },

    /** What the Segurança screen shows. */
    status() {
      return { ownPassword: Boolean(own), changedAt: own?.changedAt || null, minLength: MIN_PASSWORD, sessionDays: TTL_MS / 864e5 };
    },

    /** Saves a new password (already checked by the caller); every cookie given so far stops working. */
    async setPassword(next) {
      await ready;
      const record = { hash: await hashPassword(next), env: await hashPassword(envPassword), changed_at: new Date(now()).toISOString() };
      await store.set('admin_password', JSON.stringify(record));
      own = { hash: record.hash, changedAt: record.changed_at };
      await newRound();
    },

    /** Every cookie given so far stops working. */
    async signOutEveryone() {
      await ready;
      await newRound();
    },
  };
}
