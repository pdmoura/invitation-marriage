// Small request limits kept in memory. The site runs as one server, so counting here is enough;
// the counts start again when the server restarts.
import { isIP } from 'node:net';

/**
 * Counts hits per key inside a fixed window.
 * @param {object} opts
 * @param {number} opts.windowMs  how long a count lasts
 * @param {number} opts.max       hits allowed per key in one window
 * @param {number} [opts.maxKeys] keys remembered at once (the oldest is dropped beyond that)
 * @param {() => number} [opts.now]
 */
export function createLimiter({ windowMs, max, maxKeys = 20_000, now = Date.now }) {
  const hits = new Map(); // key → { count, reset }
  // When the memory for keys is full of counts still running, new keys share this one: the limit
  // gets stricter under a flood of addresses, never looser (nobody's count is forgotten early).
  const OVERFLOW = Symbol('overflow');

  function entry(key) {
    const t = now();
    let e = hits.get(key);
    if (e && e.reset > t) return e;
    if (e) hits.delete(key);
    if (key !== OVERFLOW && hits.size >= maxKeys) {
      for (const [k, v] of hits) if (v.reset <= t) hits.delete(k);
      if (hits.size >= maxKeys) return entry(OVERFLOW);
    }
    e = { count: 0, reset: t + windowMs };
    hits.set(key, e);
    return e;
  }
  const live = (key) => {
    const e = hits.get(key) ?? (hits.size >= maxKeys ? hits.get(OVERFLOW) : undefined);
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

// One key per visitor: the address itself for IPv4, the /64 network for IPv6 (one home or phone
// gets a whole /64, so counting single addresses there would be no limit at all). Anything that is
// not an address counts as one and the same visitor.
export function addressKey(ip) {
  const value = String(ip || '').trim();
  const kind = isIP(value);
  if (kind === 4) return value;
  if (kind !== 6) return 'unknown';
  const [head, tail = ''] = value.split('%')[0].split('::');
  const mapped = /^(?:0*:)*:?ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(value);
  if (mapped) return mapped[1];
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = value.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return `${groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`;
}
