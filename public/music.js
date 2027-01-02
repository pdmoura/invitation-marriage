// Background music chosen by the couple in the admin (window.SITE.music: the songs, which one starts
// and what comes after it; an invite can have its own way, see musicOf in lib/site.js).
// It starts by itself as soon as the browser lets it: right away where sound is allowed, otherwise
// with the guest's first touch (on the openings, the tap that opens the invitation), and fades in.
// A small round button pauses it, until they come back another day. The opening turns into the site
// without loading another page, so the song never stops (conceitos/base.js).
(() => {
  const music = window.SITE?.music;
  if (!music?.songs?.length) return;
  const { songs, start, then } = music;

  const VOLUME = 0.35; // in the background
  const inPreview = window.self !== window.top; // in the admin it only plays when asked to
  const KEY_OFF = 'wedding-music-off';
  const KEY_AT = 'wedding-music-at';
  const store = {
    get: (s, k) => { try { return s.getItem(k); } catch { return null; } },
    set: (s, k, v) => { try { s.setItem(k, v); } catch { /* private mode */ } },
  };
  const lang = (document.documentElement.lang || 'pt').slice(0, 2);
  const label = (key) => {
    const own = window.SITE?.texts?.[lang]?.[key];
    const dict = window.I18N?.[lang] || window.I18N?.pt;
    return own || dict?.[key] || { 'music.play': 'Tocar a música', 'music.pause': 'Pausar a música' }[key];
  };

  // Where they were, if the page loads again during the visit: the same song (also a random one), same place.
  const how = `${start} ${then}`;
  let kept = {};
  try { kept = JSON.parse(store.get(sessionStorage, KEY_AT)) || {}; } catch { /* nothing kept */ }
  if (kept.how !== how) kept = {};
  let at = songs.findIndex((s) => s.src === kept.src);
  if (at < 0) { kept = {}; at = start === 'random' ? Math.floor(Math.random() * songs.length) : Math.max(0, songs.findIndex((s) => s.src === start)); }

  const audio = new Audio();
  audio.src = songs[at].src;
  audio.loop = then === 'loop' || songs.length === 1;
  audio.preload = 'auto';
  audio.volume = 0;
  const startAt = Number(kept.time) || 0;
  if (startAt) audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = startAt % (audio.duration || Infinity); } catch { /* not seekable yet */ } }, { once: true });

  const style = document.createElement('style');
  style.textContent = `
    .music-btn { position: fixed; z-index: 60; right: max(14px, env(safe-area-inset-right)); bottom: max(14px, env(safe-area-inset-bottom));
      width: 46px; height: 46px; border-radius: 50%; border: 1px solid rgb(0 0 0 / .08); padding: 0; cursor: pointer;
      display: grid; place-items: center; color: #2c3620; background: rgb(255 253 248 / .86);
      -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
      box-shadow: 0 1px 2px rgb(0 0 0 / .08), 0 10px 26px -10px rgb(0 0 0 / .35);
      opacity: 0; transform: translateY(10px) scale(.9); transition: opacity .5s, transform .5s cubic-bezier(.22,1,.36,1); }
    .music-btn.is-ready { opacity: 1; transform: none; }
    .music-btn:active { transform: scale(.92); }
    .music-btn .bars { display: flex; align-items: flex-end; gap: 2.5px; height: 16px; }
    .music-btn .bars i { width: 3px; height: 100%; border-radius: 2px; background: currentColor; transform-origin: bottom; transform: scaleY(.25); }
    .music-btn.is-playing .bars i { animation: music-bar 1s ease-in-out infinite; }
    .music-btn.is-playing .bars i:nth-child(2) { animation-delay: -.35s; animation-duration: .8s; }
    .music-btn.is-playing .bars i:nth-child(3) { animation-delay: -.6s; animation-duration: 1.15s; }
    .music-btn.is-playing .bars i:nth-child(4) { animation-delay: -.15s; animation-duration: .9s; }
    .music-btn .bars, .music-btn svg { grid-area: 1 / 1; transition: opacity .3s, scale .3s; }
    .music-btn svg { width: 21px; height: 21px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
    .music-btn svg .cut { stroke-dasharray: 26; stroke-dashoffset: 26; transition: stroke-dashoffset .35s; }
    .music-btn.is-off svg .cut { stroke-dashoffset: 0; }
    .music-btn:not(.is-playing) .bars, .music-btn.is-playing svg { opacity: 0; scale: .6; }
    @keyframes music-bar { 0%, 100% { transform: scaleY(.25); } 50% { transform: scaleY(1); } }
    @media (prefers-reduced-motion: reduce) { .music-btn.is-playing .bars i { animation: none; transform: scaleY(.7); } }
  `;
  document.head.append(style);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'music-btn';
  btn.innerHTML = '<span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>'
    + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6.2" cy="18" r="2.8"/><circle cx="17.2" cy="16" r="2.8"/><path class="cut" d="M3.5 3.5l17 17"/></svg>';
  const sync = () => {
    const playing = !audio.paused && wantsMusic();
    btn.classList.toggle('is-playing', playing);
    btn.classList.toggle('is-off', !playing && !wantsMusic()); // a crossed note only when they turned it off
    btn.setAttribute('aria-pressed', String(playing));
    btn.setAttribute('aria-label', label(playing ? 'music.pause' : 'music.play'));
    btn.title = `${label(playing ? 'music.pause' : 'music.play')}${songs[at].name ? ` · ${songs[at].name}` : ''}`;
  };

  // iPhones ignore audio.volume (it is always 1): there the sound goes through a gain of its own.
  const fixedVolume = audio.volume !== 0;
  let sound = null; // { ctx, gain }
  function route() { // only inside a touch: that is when iPhones let it start
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!fixedVolume || !Ctx) return;
    if (!sound) {
      try {
        // the song plays as it always did, also with the phone on silent
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
        const ctx = new Ctx();
        const gain = ctx.createGain();
        gain.gain.value = audio.paused ? 0 : VOLUME;
        ctx.createMediaElementSource(audio).connect(gain).connect(ctx.destination);
        sound = { ctx, gain };
      } catch { return; }
    }
    if (sound.ctx.state !== 'running') sound.ctx.resume().catch(() => {});
  }
  const getVolume = () => (sound ? sound.gain.gain.value : audio.volume);
  const setVolume = (v) => { if (sound) sound.gain.gain.value = v; else audio.volume = v; };

  let fadeTimer;
  function fadeTo(target, ms = 1600, done) {
    clearInterval(fadeTimer);
    const from = getVolume();
    const t0 = performance.now();
    fadeTimer = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      setVolume(Math.max(0, Math.min(1, from + (target - from) * k)));
      if (k >= 1) { clearInterval(fadeTimer); done?.(); }
    }, 40);
  }

  let going = false; // asked to play, so the next song plays too
  async function play(touched = false) {
    going = true;
    if (touched) route();
    try {
      await audio.play();
      fadeTo(VOLUME);
    } catch { /* still blocked: the next touch tries again */ }
    sync();
  }
  function pause() {
    going = false;
    sync();
    fadeTo(0, 400, () => { audio.pause(); sync(); });
  }
  let chosen = false; // off for this visit, when the browser keeps nothing
  const wantsMusic = () => !chosen && store.get(sessionStorage, KEY_OFF) !== '1';

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const off = !audio.paused && wantsMusic();
    chosen = off;
    store.set(sessionStorage, KEY_OFF, off ? '1' : '');
    if (off) pause(); else play(true);
  });
  // The next of the list, and after the last one the first again. One that doesn't load is skipped.
  let failed = 0;
  function next() {
    at = (at + 1) % songs.length;
    audio.src = songs[at].src;
    if (going) play();
  }
  audio.addEventListener('ended', next);
  audio.addEventListener('playing', () => { failed = 0; });
  audio.addEventListener('error', () => { if (++failed < songs.length) next(); });
  audio.addEventListener('play', sync);
  audio.addEventListener('pause', sync);

  // Any touch starts it until it is really playing (capture phase: before the page reacts to it).
  const TOUCHES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];
  const touched = (e) => {
    if (btn.contains(e.target) || !wantsMusic()) return; // the button decides for itself
    if (audio.paused) play(true);
    else if (fixedVolume) route(); // also after a call, which stops it
    else TOUCHES.forEach((t) => removeEventListener(t, touched, true));
  };
  if (!inPreview) TOUCHES.forEach((t) => addEventListener(t, touched, true));
  window.songWaits = () => !inPreview && audio.paused && wantsMusic(); // the site's first swipe starts it (app.js)

  // Keep the place in the song for the next page (the invitation again, the thank-you's way back).
  const keep = () => store.set(sessionStorage, KEY_AT, JSON.stringify({ how, src: songs[at].src, time: audio.currentTime }));
  setInterval(() => { if (!audio.paused) keep(); }, 1000);
  addEventListener('pagehide', keep);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !audio.paused) { audio.pause(); audio.dataset.resume = '1'; }
    else if (!document.hidden && audio.dataset.resume) { delete audio.dataset.resume; play(true); }
  });

  const mount = () => {
    document.body.append(btn);
    sync();
    requestAnimationFrame(() => btn.classList.add('is-ready'));
    if (!inPreview && wantsMusic()) play(); // some browsers wait for a touch
  };
  if (document.body) mount(); else addEventListener('DOMContentLoaded', mount);
})();
