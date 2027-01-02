// The ribbon opening (fita.html): its own choreography. What every opening shares is in base.js.
(async () => {
  const { $, anim, wait, opened } = Convite;
  const root = document.body;
  await Convite.ready();
  let started = false;

  async function open() {
    if (started) return;
    started = true;
    root.classList.add('is-opening');
    navigator.vibrate?.(10);
    $('[data-hint]').style.visibility = 'hidden';

    // 1. a tug on the bow: it tightens, then lets go
    await anim($('[data-bow]'), [
      { transform: 'scale(1) rotate(0deg)' },
      { transform: 'scale(.92, 1.05) rotate(-3deg)', offset: .4 },
      { transform: 'scale(1.06, .9) rotate(4deg)' },
    ], { duration: 340, easing: 'cubic-bezier(.4,0,.2,1)' });
    anim($('[data-bow]'), [
      { transform: 'scale(1.06,.9) rotate(4deg)', opacity: 1 },
      { transform: 'translate(10%, 70%) scale(.6) rotate(40deg)', opacity: 0 },
    ], { duration: 520, easing: 'cubic-bezier(.5,0,.85,.5)' });
    anim($('[data-tag]'), [
      { transform: 'none', opacity: 1 },
      { transform: 'translate(8%, 6%) rotate(-14deg)', opacity: 1, offset: .35 },
      { transform: 'translate(20%, 140%) rotate(28deg)', opacity: 0 },
    ], { duration: 900, easing: 'cubic-bezier(.45,0,.75,.4)' });

    // 2. the band slides off both sides
    await wait(120);
    anim($('[data-posy]'), [{ transform: 'none', opacity: 1 }, { transform: 'translate(-150%, 12%) rotate(-24deg)', opacity: 0 }], { duration: 820, easing: 'cubic-bezier(.55,0,.6,.9)' });
    anim($('[data-rl]'), [{ transform: 'none', opacity: 1 }, { transform: 'translateX(-120%) rotate(-6deg)', opacity: 0 }], { duration: 760, easing: 'cubic-bezier(.55,0,.6,.9)' });
    await anim($('[data-rr]'), [{ transform: 'none', opacity: 1 }, { transform: 'translateX(120%) rotate(5deg)', opacity: 0 }], { duration: 760, easing: 'cubic-bezier(.55,0,.6,.9)' });

    // 3. the vellum lifts from its top edge and slips away
    await anim($('[data-vellum]'), [
      { transform: 'perspective(1400px) rotateX(0deg) translateY(0)', opacity: 1 },
      { transform: 'perspective(1400px) rotateX(-28deg) translateY(-4%)', opacity: .9, offset: .45 },
      { transform: 'perspective(1400px) rotateX(-62deg) translateY(-38%)', opacity: 0 },
    ], { duration: 900, easing: 'cubic-bezier(.5,0,.3,1)' });
    $('[data-vellum]').hidden = true;
    root.classList.add('is-open');
    await wait(500);
    root.classList.add('is-done');
    opened();
  }

  $('[data-open]').addEventListener('click', open);
  if (new URLSearchParams(location.search).has('auto')) setTimeout(open, 900);
})();
