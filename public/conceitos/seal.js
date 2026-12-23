// A wax seal drawn in SVG: an uneven blob of wax, a pressed ring and a debossed monogram.
// Seal.svg({ initials: ['P', 'S'], wax: ['#6d7f4e', '#34411f', '#1b2210'] }) → markup string.
window.Seal = (() => {
  let n = 0;
  // Fixed jitter so the seal looks hand-poured but identical on every visit.
  const JITTER = [2.6, -1.4, 3.1, .4, -2.2, 1.8, -.6, 2.9, -1.9, .9, 3.4, -1.1, 1.5, -2.6, 2.2, -.3, 1.1, -1.7];

  function blob(r) {
    const pts = JITTER.map((j, i) => {
      const a = (i / JITTER.length) * Math.PI * 2;
      const rr = r + j;
      return [Math.cos(a) * rr, Math.sin(a) * rr];
    });
    // Closed Catmull-Rom → cubic Bézier.
    let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[(i - 1 + pts.length) % pts.length];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      const p3 = pts[(i + 2) % pts.length];
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${c1.map((v) => v.toFixed(2))} ${c2.map((v) => v.toFixed(2))} ${p2.map((v) => v.toFixed(2))}`;
    }
    return d + 'Z';
  }

  function svg({ initials = ['P', 'S'], wax = ['#6f8150', '#36431f', '#1a2110'], font = "'EB Garamond', Georgia, serif" } = {}) {
    const id = `seal${++n}`;
    const [hi, mid, lo] = wax;
    const mono = `${initials[0]}<tspan font-size="15" dy="-2" font-style="italic">&amp;</tspan><tspan dy="2">${initials[1]}</tspan>`;
    return `
<svg viewBox="-56 -56 112 112" aria-hidden="true">
  <defs>
    <radialGradient id="${id}w" cx="38%" cy="32%" r="75%">
      <stop offset="0" stop-color="${hi}"/><stop offset=".55" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/>
    </radialGradient>
    <linearGradient id="${id}p" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${lo}" stop-opacity=".9"/><stop offset="1" stop-color="${hi}" stop-opacity=".55"/>
    </linearGradient>
    <filter id="${id}s" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="2.2" stdDeviation="2" flood-color="#1b170c" flood-opacity=".45"/>
    </filter>
    <filter id="${id}b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter>
    <filter id="${id}t">
      <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="11"/>
      <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .18 0"/>
      <feComposite in2="SourceGraphic" operator="in"/>
    </filter>
  </defs>
  <g filter="url(#${id}s)">
    <path d="${blob(44)}" fill="url(#${id}w)"/>
  </g>
  <path d="${blob(44)}" fill="#000" filter="url(#${id}t)"/>
  <circle r="31" fill="url(#${id}p)"/>
  <circle r="31" fill="none" stroke="${hi}" stroke-opacity=".55" stroke-width="1.4" transform="translate(.7 .9)"/>
  <circle r="31" fill="none" stroke="${lo}" stroke-width="1.2" transform="translate(-.5 -.6)"/>
  <circle r="26.5" fill="none" stroke="${lo}" stroke-opacity=".55" stroke-width=".7" stroke-dasharray="1.2 2.2"/>
  <g font-family="${font}" font-size="25" text-anchor="middle" letter-spacing="-.5">
    <text y="9" fill="${lo}" transform="translate(-.7 -.8)">${mono}</text>
    <text y="9" fill="${hi}" fill-opacity=".8" transform="translate(.7 .8)">${mono}</text>
    <text y="9" fill="${mid}">${mono}</text>
  </g>
  <ellipse cx="-15" cy="-21" rx="15" ry="7.5" fill="#fff" opacity=".22" transform="rotate(-28 -15 -21)" filter="url(#${id}b)"/>
  <ellipse cx="20" cy="27" rx="9" ry="3" fill="#fff" opacity=".1" transform="rotate(-30 20 27)" filter="url(#${id}b)"/>
</svg>`;
  }

  return { svg, blob };
})();
