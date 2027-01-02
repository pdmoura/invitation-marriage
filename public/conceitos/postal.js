// The postcard opening (postal.html): its own choreography. What every opening shares is in base.js.
(async () => {
  const { $, anim, wait, opened } = Convite;
  const root = document.body;
  const inner = $('[data-inner]');
  const shadow = $('[data-shadow]');
  await Convite.ready();
  let started = false;

  async function open() {
    if (started) return;
    started = true;
    root.classList.add('is-opening');
    navigator.vibrate?.(8);
    // pick it up, turn it over in the hand, set it down
    anim(shadow, [{ opacity: 1, transform: 'scale(1)' }, { opacity: .35, transform: 'scale(.8) translateY(30%)', offset: .45 }, { opacity: 1, transform: 'scale(1)' }], { duration: 1100, easing: 'ease-in-out' });
    await anim(inner, [
      { transform: 'translateZ(0) rotateX(0deg) rotateY(0deg) rotateZ(0deg)' },
      { transform: 'translateZ(70px) rotateX(7deg) rotateY(27deg) rotateZ(-1.5deg)', offset: .18 },
      { transform: 'translateZ(90px) rotateX(4deg) rotateY(126deg) rotateZ(1deg)', offset: .62 },
      { transform: 'translateZ(0) rotateX(0deg) rotateY(180deg) rotateZ(0deg)' },
    ], { duration: 1100, easing: 'cubic-bezier(.45,.05,.25,1)' });
    root.classList.add('is-open');
    await wait(250);
    root.classList.add('is-done');
    $('[data-hint]').hidden = true;
    opened();
  }

  $('[data-open]').addEventListener('click', open);
  if (new URLSearchParams(location.search).has('auto')) setTimeout(open, 900);
})();
