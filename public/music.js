// Background music chosen by the couple in the admin (window.SITE.music).
// Browsers only let sound start after a tap, so it begins with the guest's first touch
// (on the openings, that is the tap that opens the invitation) and fades in. A small round
// button in the corner pauses it; the choice and the position carry over between pages.
(() => {
  const music = window.SITE?.music;
  if (!music?.src) return;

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

  const audio = new Audio();
  audio.src = music.src;
  audio.loop = true;
  audio.preload = 'auto';
  audio.volume = 0;
  const startAt = Number(store.get(sessionStorage, KEY_AT)) || 0;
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
    .music-btn:not(.is-playing)::after { content: ''; position: absolute; width: 24px; height: 1.6px; background: currentColor; transform: rotate(-45deg); border-radius: 2px; }
    @keyframes music-bar { 0%, 100% { transform: scaleY(.25); } 50% { transform: scaleY(1); } }
    @media (prefers-reduced-motion: reduce) { .music-btn.is-playing .bars i { animation: none; transform: scaleY(.7); } }
  `;
  document.head.append(style);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'music-btn';
  btn.innerHTML = '<span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
  const sync = () => {
    const playing = !audio.paused;
    btn.classList.toggle('is-playing', playing);
    btn.setAttribute('aria-pressed', String(playing));
    btn.setAttribute('aria-label', label(playing ? 'music.pause' : 'music.play'));
    btn.title = `${label(playing ? 'music.pause' : 'music.play')}${music.name ? ` · ${music.name}` : ''}`;
  };

  let fadeTimer;
  function fadeTo(target, ms = 1600, done) {
    clearInterval(fadeTimer);
    const from = audio.volume;
    const t0 = performance.now();
    fadeTimer = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      audio.volume = Math.max(0, Math.min(1, from + (target - from) * k));
      if (k >= 1) { clearInterval(fadeTimer); done?.(); }
    }, 40);
  }

  async function play() {
    try {
      await audio.play();
      fadeTo(0.55);
    } catch { /* still blocked: the next tap tries again */ }
    sync();
  }
  function pause() {
    fadeTo(0, 400, () => { audio.pause(); sync(); });
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (audio.paused) { store.set(localStorage, KEY_OFF, ''); play(); }
    else { store.set(localStorage, KEY_OFF, '1'); pause(); }
  });
  audio.addEventListener('play', sync);
  audio.addEventListener('pause', sync);

  const wantsMusic = () => store.get(localStorage, KEY_OFF) !== '1';
  // Start on the first real touch anywhere (capture phase: before the page reacts to it).
  const firstTouch = () => {
    ['pointerdown', 'keydown', 'touchend'].forEach((t) => removeEventListener(t, firstTouch, true));
    if (wantsMusic() && audio.paused) play();
  };
  ['pointerdown', 'keydown', 'touchend'].forEach((t) => addEventListener(t, firstTouch, true));

  // Keep the place in the song for the next page (opening → full site).
  setInterval(() => { if (!audio.paused) store.set(sessionStorage, KEY_AT, String(audio.currentTime)); }, 1000);
  addEventListener('pagehide', () => store.set(sessionStorage, KEY_AT, String(audio.currentTime)));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !audio.paused) { audio.pause(); audio.dataset.resume = '1'; }
    else if (!document.hidden && audio.dataset.resume) { delete audio.dataset.resume; play(); }
  });

  const mount = () => {
    document.body.append(btn);
    sync();
    requestAnimationFrame(() => btn.classList.add('is-ready'));
    // Coming from the opening with the song already on: browsers usually allow carrying on.
    if (startAt && wantsMusic()) play();
  };
  if (document.body) mount(); else addEventListener('DOMContentLoaded', mount);
})();
