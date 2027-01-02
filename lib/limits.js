// Small request limits kept in memory. The site runs as one server, so counting here is enough;
// the counts start again when the server restarts (a free server also sleeps when nobody visits, so
// an hour or a day here is "while the server stays up", never a promise).
import { isIP } from 'node:net';

/**
 * Counts hits per key inside a fixed window.
 * @param {object} opts
 * @param {number} opts.windowMs  how long a count lasts
 * @param {number} opts.max       hits allowed per key in one window
 * @param {number} [opts.maxKeys] keys remembered at once
 * @param {'pass'|'pool'} [opts.whenFull] what a key that no longer fits gets while the memory is full
 *   of counts still running: 'pass' lets it through uncounted (nobody can shut the door on everyone
 *   else by arriving from thousands of addresses; whatever has an effect keeps a shared limit
 *   behind it), 'pool' makes all of them share one count (for the few limiters strangers cannot fill).
 * @param {() => number} [opts.now]
 */
export function createLimiter({ windowMs, max, maxKeys = 20_000, whenFull = 'pass', now = Date.now }) {
  const hits = new Map(); // key → { count, reset }
  const OVERFLOW = Symbol('overflow');
  let swept = -Infinity;

  function entry(key) {
    const t = now();
    let e = hits.get(key);
    if (e && e.reset > t) return e;
    if (e) hits.delete(key);
    if (key !== OVERFLOW && hits.size >= maxKeys) {
      // Ended counts are thrown out at most once a second: under a flood this stays cheap.
      if (t - swept >= 1000) {
        swept = t;
        for (const [k, v] of hits) if (v.reset <= t) hits.delete(k);
      }
      if (hits.size >= maxKeys) return whenFull === 'pool' ? entry(OVERFLOW) : { count: 0, reset: t + windowMs };
    }
    e = { count: 0, reset: t + windowMs };
    hits.set(key, e);
    return e;
  }
  const live = (key) => {
    const e = hits.get(key) ?? (whenFull === 'pool' && hits.size >= maxKeys ? hits.get(OVERFLOW) : undefined);
    return e && e.reset > now() ? e : null;
  };

  return {
    /** Counts one hit. False when the key is over its limit. */
    take(key, cost = 1) {
      const e = entry(key);
      e.count = Math.max(0, e.count + cost);
      return e.count <= max;
    },
    /** True when the key has used its whole limit (does not count a hit). */
    blocked(key) {
      const e = live(key);
      return Boolean(e && e.count >= max);
    },
    /** Hits counted for the key in the window that is running. */
    count(key) { return live(key)?.count ?? 0; },
    /** Seconds until the key's window ends. */
    retryAfter(key) {
      const e = live(key);
      return e ? Math.max(1, Math.ceil((e.reset - now()) / 1000)) : 1;
    },
    forget(key) { hits.delete(key); },
    get size() { return hits.size; },
  };
}

// The eight groups of an IPv6 address, lower case and without leading zeros; null if it is not one.
function groupsOf(value) {
  if (isIP(value) !== 6) return null;
  const [head, tail = ''] = value.split('%')[0].split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = value.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return groups.map((g) => g.toLowerCase().replace(/^0+(?=.)/, ''));
}
const mappedV4 = (value) => /^(?:0*:)*:?ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(value)?.[1];

// One key per visitor: the address itself for IPv4, the /64 network for IPv6 (one home or phone
// gets a whole /64, so counting single addresses there would be no limit at all). Anything that is
// not an address counts as one and the same visitor.
export function addressKey(ip) {
  const value = String(ip || '').trim();
  if (isIP(value) === 4) return value;
  const groups = groupsOf(value);
  if (!groups) return 'unknown';
  return mappedV4(value) || `${groups.slice(0, 4).join(':')}::/64`;
}

// The wider network a visitor comes from: for IPv6 the /48 one customer or one rented server gets
// (65,536 "visitors" by the key above), for IPv4 the address itself.
export function networkKey(ip) {
  const value = String(ip || '').trim();
  if (isIP(value) === 4) return value;
  const groups = groupsOf(value);
  if (!groups) return 'unknown';
  return mappedV4(value) || `${groups.slice(0, 3).join(':')}::/48`;
}
