// The countdown: cards that flip over like the ones of an old station clock. Each digit has two still
// halves and a leaf that falls over the seam: its front shows the old number, its back the new one.
// Countdown.make(el) returns { show(parts, { flip }) }, parts being [[196, 'dias'], [14, 'horas'], …].
window.Countdown = (() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = (cls, ...kids) => { const e = document.createElement('span'); e.className = cls; e.append(...kids); return e; };

  function makeDigit() {
    const half = (cls) => { const number = el('flip__number', '0'); return { box: el(`flip__half ${cls}`, number), number }; };
    const top = half('flip__half--top'), bottom = half('flip__half--bottom');
    const front = half('flip__half--top flip__leaf'), back = half('flip__half--bottom flip__leaf');
    const box = el('flip', top.box, bottom.box, front.box, back.box);
    let now = '0';
    let moving = [];
    const settle = () => { moving.forEach((a) => a.cancel()); moving = []; box.classList.remove('is-flipping'); bottom.number.textContent = now; };
    return {
      box,
      set(next, { flip = true, delay = 0 } = {}) {
        if (next === now) return;
        settle();
        const old = now;
        now = next;
        top.number.textContent = next;
        if (!flip || still || !box.animate) { bottom.number.textContent = next; return; }
        front.number.textContent = old;
        back.number.textContent = next;
        box.classList.add('is-flipping');
        moving = [
          front.box.animate([{ transform: 'rotateX(0)', filter: 'brightness(1)' }, { transform: 'rotateX(-90deg)', filter: 'brightness(.62)' }],
            { duration: 260, delay, easing: 'cubic-bezier(.55, .05, .9, .5)', fill: 'both' }),
          back.box.animate([
            { transform: 'rotateX(90deg)', filter: 'brightness(1.3)', easing: 'cubic-bezier(.2, .6, .4, 1)' },
            { transform: 'rotateX(0)', filter: 'brightness(1)', offset: 0.62, easing: 'ease-out' },
            { transform: 'rotateX(13deg)', filter: 'brightness(1.06)', offset: 0.8, easing: 'ease-in' }, // the card settles
            { transform: 'rotateX(0)', filter: 'brightness(1)' },
          ], { duration: 400, delay: delay + 260, fill: 'both' }),
        ];
        moving[1].onfinish = settle;
      },
    };
  }

  function make(root) {
    let units = [];
    let shape = '';
    function build(lengths) {
      units = lengths.map((n) => {
        const digits = Array.from({ length: n }, makeDigit);
        const label = el('count__label');
        return { digits, label, box: el('count__unit', el('count__digits', ...digits.map((d) => d.box)), label) };
      });
      root.replaceChildren(...units.map((u) => u.box));
    }
    return {
      // `roll`: the first time, every card turns from zero, one after the other
      show(parts, { flip = true, roll = false } = {}) {
        const texts = parts.map(([n]) => String(n).padStart(2, '0'));
        const wanted = texts.map((s) => s.length).join();
        if (wanted !== shape) { build(texts.map((s) => s.length)); flip = roll; shape = wanted; }
        let i = 0;
        units.forEach((unit, u) => {
          if (unit.label.textContent !== parts[u][1]) unit.label.textContent = parts[u][1];
          unit.digits.forEach((digit, d) => { digit.set(texts[u][d], { flip, delay: roll ? 70 * i : 0 }); i += 1; });
        });
      },
    };
  }

  // What is left until `target`, or null once it is there.
  function left(target, now = Date.now()) {
    const s = Math.ceil((target - now) / 1000);
    return s > 0 ? [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60] : null;
  }
  return { make, left };
})();
