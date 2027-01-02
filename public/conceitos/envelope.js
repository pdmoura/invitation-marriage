// The envelope opening (envelope.html): its own choreography. What every opening shares is in base.js.
(async () => {
  const { $, $$, play, anim, wait, reduced, opened } = Convite;
  const root = document.body;
  const env = $('[data-env]');
  const wrap = $('[data-env-wrap]');
  const flap = $('[data-flap]');
  const shade = $('[data-shade]');
  const letter = $('[data-letter]');
  const fold = $('[data-fold]');
  $$('[data-seal-half]').forEach((h) => { h.innerHTML = '<img src="/conceitos/img/seal-360w.webp" data-tint="seal|/conceitos/img/seal-360w.webp" alt="" width="360" height="360" decoding="async">'; });

  await Convite.ready();
  let started = false;

  // No choreography: the open letter straight away (a phone set to reduce motion).
  function showOpen() {
    root.classList.add('is-opening', 'is-open', 'is-unfolding', 'is-done');
    $('[data-slot]').append(letter);
    letter.style.transformStyle = 'flat';
    fold.style.transform = 'none';
    wrap.hidden = true;
    opened();
  }

  // One continuous move: each step starts while the one before is still going, and nothing stops
  // halfway. The letter travels once, straight to where it will rest, while the envelope sinks
  // away from under it.
  async function open() {
    if (started) return;
    started = true;
    navigator.vibrate?.(12);
    if (reduced) { showOpen(); return; }
    const [left, right] = $$('[data-seal-half]');
    const slot = $('[data-slot]');

    // The idle float eases out from wherever it was (measured first: everything below is at rest).
    const floating = getComputedStyle(env).transform;
    env.style.animation = 'none';
    const inEnv = letter.getBoundingClientRect();
    const rest = slot.getBoundingClientRect();
    const envTop = env.getBoundingClientRect().top;
    play(env, [{ transform: floating }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.3,0,.3,1)' });
    root.classList.add('is-opening');

    // 1. press and crack the wax
    await anim($('[data-seal]'), [{ transform: 'scale(1)' }, { transform: 'scale(.93)' }], { duration: 130, easing: 'cubic-bezier(.4,0,.2,1)' });
    anim(left, [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: .35 }, { transform: 'translate(-16px, 46px) rotate(-26deg)', opacity: 0 }], { duration: 620, easing: 'cubic-bezier(.45,0,.85,.6)' });
    anim(right, [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: .35 }, { transform: 'translate(18px, 52px) rotate(22deg)', opacity: 0 }], { duration: 680, easing: 'cubic-bezier(.45,0,.85,.6)' });
    await wait(90);

    // 2. the flap swings up; it passes behind the letter exactly when it is edge-on
    const swing = { duration: 900, easing: 'cubic-bezier(.5,0,.2,1)' };
    play(flap, [{ transform: 'perspective(1100px) rotateX(0deg)' }, { transform: 'perspective(1100px) rotateX(180deg)' }], swing);
    play(flap, [{ zIndex: 4 }, { zIndex: 4, offset: .5 }, { zIndex: 1, offset: .5 }, { zIndex: 1 }], swing);
    play(shade, [{ opacity: 0 }, { opacity: .22, offset: .45 }, { opacity: 0 }], swing);
    await wait(430);

    // 3. the letter glides to its place while the envelope sinks. Inside the envelope it moves by
    //    the difference of the two, so on screen it follows one single curve from start to end.
    const travel = rest.top - inEnv.top;
    const clear = inEnv.bottom - envTop + 6; // how far it must come out before it is free
    const out = clear * 1.55;
    const sink = Math.max(travel + out, 120);
    const rise = travel - sink;
    const glide = { duration: 1500, easing: 'cubic-bezier(.5,0,.16,1)' };
    const tilt = (y) => [
      { transform: `translateY(${y(0)}px) rotate(0deg)` },
      { transform: `translateY(${y(.5)}px) rotate(-1.1deg)`, offset: .5 },
      { transform: `translateY(${y(1)}px) rotate(0deg)` },
    ];
    play(wrap, [{ transform: 'none' }, { transform: `translateY(${sink}px)` }], glide);
    const inside = play(letter, tilt((p) => rise * p), glide);
    const free = clear / -rise;
    await new Promise((done) => {
      (function check() { if ((inside.effect.getComputedTiming().progress ?? 1) >= free) done(); else requestAnimationFrame(check); })();
    });

    // 4. out of the envelope: from here the page carries it, at the same point of the same curve
    const at = inside.currentTime;
    inside.cancel();
    slot.append(letter);
    root.classList.add('is-open', 'is-unfolding');
    const settle = play(letter, tilt((p) => -travel * (1 - p)), glide);
    settle.currentTime = at;
    settle.finished.then(() => settle.cancel());
    play(env, [{ transform: 'none', opacity: 1 }, { transform: 'rotate(4deg)', opacity: 0 }], { duration: 520, easing: 'cubic-bezier(.4,0,.8,.6)' })
      .finished.then(() => { wrap.hidden = true; });

    // 5. the second half unfolds while it is still settling
    const unfold = { duration: 880, delay: 80, easing: 'cubic-bezier(.4,0,.15,1)' };
    anim($('.crease'), [{ opacity: .9 }, { opacity: .12 }], unfold);
    await anim(fold, [{ transform: 'translateZ(-1px) rotateX(-180deg)' }, { transform: 'translateZ(0) rotateX(0deg)' }], unfold);
    letter.style.transformStyle = 'flat'; // flat again: crisper text, cheaper to scroll
    root.classList.add('is-done');
    opened();
  }

  $('[data-open]').addEventListener('click', open);
  // In the admin, choosing the lining lifts the flap to show it; choosing anything else lowers it.
  let peeking = false;
  const look = () => {
    const peek = Convite.looking === 'liner';
    if (started) { if (peek) location.reload(); return; }
    if (peek === peeking) return;
    peeking = peek;
    root.classList.toggle('is-peeking', peek);
    const swing = { duration: 620, easing: 'cubic-bezier(.5,0,.2,1)' };
    const [from, to] = peek ? [0, 180] : [180, 0];
    play(flap, [{ transform: `perspective(1100px) rotateX(${from}deg)` }, { transform: `perspective(1100px) rotateX(${to}deg)` }], swing);
    play(flap, [{ zIndex: peek ? 4 : 1 }, { zIndex: peek ? 4 : 1, offset: .5 }, { zIndex: peek ? 1 : 4, offset: .5 }, { zIndex: peek ? 1 : 4 }], swing);
  };
  addEventListener('look-at', look);
  look();
  if (new URLSearchParams(location.search).has('auto')) setTimeout(open, 900);
})();
