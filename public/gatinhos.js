// The two kittens in the corner (app.js, "the kittens"): nine drawings that turn into one another.
//
// Each drawing has the same points marked on it (ears, eyes, paws, veil…). The points on screen are
// pulled by springs to where the next drawing has them, and both drawings are bent to follow those
// points while one dissolves into the other: heads turn and eyes close instead of a picture being
// swapped. The same points breathe, sway and blink while nothing happens.
window.Gatinhos = (() => {
  const SIZE = 418; // the drawings, and the unit of every number below
  const PAD = 26; // room around them for the movement
  const src = (i) => `/img/gatinhos/${i}.webp`;

  // name: [spring speed, damping]. Loose things (ears, veil, tail) arrive later and swing a little.
  const PAW = [15, 0.9], HEAD = [10.5, 0.86], TIP = [9.5, 0.62], BODY = [10, 1], VEIL = [7, 0.62], TAIL = [6.5, 0.7];
  // The groom's head, the bride's head, then what doesn't turn with them.
  const POINTS = [
    ['g', TIP], ['g', HEAD], ['g', HEAD], ['g', TIP], ['g', HEAD], ['g', HEAD], // ears: tip, inner and outer base, twice
    ['g', HEAD], ['g', HEAD], ['g', HEAD], ['g', HEAD], ['g', HEAD], ['g', HEAD], // eyes, nose, mouth, cheek, chin
    ['b', BODY], ['b', BODY], ['t', TAIL], ['t', TAIL], ['f', BODY], ['f', BODY], ['f', BODY], ['f', BODY], // shoulder, tie, tail ×3, hip, feet
    ['n', TIP], ['n', HEAD], ['n', HEAD], ['n', TIP], ['n', HEAD], // ears, rose
    ['n', HEAD], ['n', HEAD], ['n', HEAD], ['n', HEAD], ['n', HEAD], // eyes, nose, mouth, chin
    ['n', HEAD], ['v', VEIL], ['v', VEIL], ['f', BODY], ['f', BODY], ['f', BODY], ['f', BODY], // veil ×3, tail, feet, hip
    ['p', PAW], ['p', PAW], ['p', PAW], ['p', PAW], // paws in the air: his, his wrist, hers ×2 (only from one cheer to the other)
  ];
  const PAWS = 37;
  const RAISED = { 1: [97, 222, 98, 250, 322, 235, 219, 213], 2: [50, 178, 66, 212, 340, 222, 213, 200] };
  const N = POINTS.length;
  const NECK = { g: [150, 222], n: [288, 246] };
  // Where they are in each drawing; the last number moves the whole drawing down to the same floor.
  const POSES = [
    [[36, 78, 91, 84, 50, 148, 187, 39, 147, 68, 203, 98, 120, 157, 185, 138, 166, 170, 165, 198, 56, 195, 150, 225, 95, 235, 168, 234, 66, 261, 19, 315, 55, 370, 66, 310, 125, 368, 195, 368,
      240, 71, 272, 97, 222, 118, 376, 98, 352, 136, 248, 161, 313, 178, 273, 185, 270, 210, 300, 242, 297, 93, 403, 246, 397, 290, 386, 343, 246, 368, 297, 368, 355, 300], 0],
    [[28, 77, 84, 84, 45, 148, 167, 35, 133, 68, 190, 94, 107, 147, 176, 129, 155, 153, 157, 190, 52, 195, 150, 219, 90, 232, 165, 234, 55, 279, 17, 325, 55, 372, 65, 310, 125, 369, 192, 367,
      247, 72, 280, 99, 222, 125, 384, 107, 357, 138, 254, 150, 319, 167, 280, 171, 277, 202, 290, 238, 301, 98, 404, 248, 398, 292, 383, 342, 244, 368, 293, 368, 355, 300], 0],
    [[42, 67, 93, 81, 52, 128, 175, 39, 143, 67, 198, 82, 113, 131, 187, 113, 160, 132, 160, 182, 72, 180, 160, 212, 100, 215, 165, 225, 56, 279, 19, 325, 55, 372, 68, 307, 122, 369, 190, 367,
      240, 80, 274, 104, 221, 132, 382, 114, 356, 142, 250, 148, 320, 170, 280, 171, 277, 205, 285, 240, 301, 102, 403, 253, 398, 300, 387, 343, 244, 369, 293, 369, 355, 300], 0],
    [[38, 94, 82, 92, 58, 160, 160, 25, 127, 62, 186, 73, 167, 159, 209, 127, 210, 160, 207, 185, 62, 185, 140, 219, 95, 225, 172, 238, 65, 253, 20, 310, 50, 358, 64, 304, 115, 366, 200, 364,
      228, 122, 250, 108, 222, 140, 331, 88, 324, 141, 229, 217, 292, 196, 257, 222, 258, 233, 285, 256, 285, 103, 409, 220, 405, 268, 402, 343, 258, 365, 318, 365, 370, 295], 3],
    [[31, 84, 82, 73, 53, 150, 119, 23, 100, 52, 152, 45, 166, 108, 212, 92, 218, 106, 212, 125, 62, 175, 140, 200, 95, 205, 178, 224, 65, 251, 17, 310, 48, 355, 62, 297, 110, 366, 198, 363,
      235, 135, 250, 120, 215, 165, 327, 97, 320, 143, 219, 211, 284, 192, 245, 217, 245, 232, 270, 261, 275, 114, 398, 238, 398, 290, 400, 335, 258, 364, 316, 364, 360, 290], 4],
    [[43, 84, 90, 72, 65, 150, 119, 23, 103, 52, 152, 47, 184, 112, 215, 95, 228, 112, 228, 132, 70, 175, 145, 202, 97, 205, 178, 224, 65, 252, 15, 312, 48, 357, 62, 303, 110, 366, 200, 362,
      232, 135, 250, 120, 215, 165, 322, 98, 311, 144, 208, 217, 271, 200, 234, 223, 236, 235, 262, 262, 270, 114, 397, 238, 397, 290, 398, 340, 257, 364, 312, 364, 360, 290], 4],
    [[17, 99, 70, 81, 45, 155, 202, 33, 148, 57, 207, 100, 114, 157, 189, 139, 166, 170, 169, 188, 50, 190, 150, 221, 92, 230, 167, 242, 72, 271, 20, 325, 55, 383, 67, 320, 108, 382, 197, 380,
      234, 80, 268, 97, 222, 125, 391, 121, 357, 143, 257, 177, 324, 187, 284, 201, 283, 218, 285, 250, 300, 92, 411, 262, 402, 305, 401, 360, 262, 380, 319, 380, 360, 320], -12],
    [[17, 108, 64, 83, 45, 160, 206, 29, 148, 52, 205, 95, 132, 172, 201, 145, 183, 173, 186, 188, 55, 195, 150, 217, 90, 225, 170, 232, 72, 267, 23, 325, 55, 383, 70, 318, 143, 382, 194, 379,
      227, 85, 250, 102, 216, 122, 373, 141, 334, 162, 220, 200, 286, 217, 243, 220, 240, 236, 275, 254, 277, 103, 398, 266, 389, 310, 389, 360, 233, 382, 286, 380, 350, 320], -13],
    [[6, 103, 65, 76, 38, 155, 197, 21, 142, 47, 205, 85, 118, 148, 192, 123, 172, 159, 176, 180, 48, 195, 140, 218, 103, 232, 180, 227, 80, 269, 24, 330, 60, 388, 78, 318, 177, 378, 207, 378,
      248, 74, 280, 98, 228, 115, 396, 160, 361, 163, 239, 173, 311, 196, 261, 205, 258, 220, 290, 253, 300, 98, 400, 281, 396, 322, 390, 360, 245, 382, 300, 392, 345, 320], -16],
  ].map(([at, drop], i) => ({ at: Float64Array.from([...at, ...(RAISED[i] || RAISED[1])]), drop }));
  const FLOOR = 384;
  // Blinking: the closed eyes of another drawing, only where the eyes are. [groom's eyes, bride's eyes]
  const EYES = [6, 7, 25, 26];
  const BLINK = { 0: 2, 1: 2 };

  // What each mood does: [ms, drawing, extra]. The last drawing stays.
  const MOODS = {
    ask: [[0, 0]],
    happy: [[0, 1], [380, 2, 'hop'], [560, 2, 'hearts'], [1280, 1], [1640, 2, 'hop'], [2380, 3], [3080, 4], [3560, 5, 'hearts']],
    sad: [[0, 6], [1350, 7], [2750, 8]],
    home: [[0, 3]],
    homeSad: [[0, 7], [1500, 3]],
  };

  /* ---------- the bending: a thin-plate spline through the points ---------- */
  const GRID = 26;
  const M = N + 3;
  const bend = (r2) => (r2 < 1e-6 ? 0 : r2 * Math.log(r2));
  // For the points `now`, the place each vertex of the grid comes from in every one of `poses`.
  const A = new Float64Array(M * M);
  const piv = new Int32Array(M);
  function factor(now, paws) {
    A.fill(0);
    for (let i = 0; i < N; i++) {
      const xi = now[i * 2] / SIZE, yi = now[i * 2 + 1] / SIZE;
      for (let j = 0; j < i; j++) {
        const dx = xi - now[j * 2] / SIZE, dy = yi - now[j * 2 + 1] / SIZE;
        A[i * M + j] = A[j * M + i] = bend(dx * dx + dy * dy);
      }
      // not exactly through the points: no creases where two of them come close
      A[i * M + i] = i < PAWS || paws ? 0.004 : 1e6;
      A[i * M + N] = A[N * M + i] = 1;
      A[i * M + N + 1] = A[(N + 1) * M + i] = xi;
      A[i * M + N + 2] = A[(N + 2) * M + i] = yi;
    }
    for (let c = 0; c < M; c++) {
      let p = c;
      for (let r = c + 1; r < M; r++) if (Math.abs(A[r * M + c]) > Math.abs(A[p * M + c])) p = r;
      piv[c] = p;
      if (p !== c) for (let k = 0; k < M; k++) { const s = A[c * M + k]; A[c * M + k] = A[p * M + k]; A[p * M + k] = s; }
      for (let r = c + 1; r < M; r++) {
        const f = A[r * M + c] / A[c * M + c];
        A[r * M + c] = f;
        if (f) for (let k = c + 1; k < M; k++) A[r * M + k] -= f * A[c * M + k];
      }
    }
  }
  function solve(b) {
    for (let c = 0; c < M; c++) { const p = piv[c]; if (p !== c) { const s = b[c]; b[c] = b[p]; b[p] = s; } }
    for (let r = 1; r < M; r++) for (let k = 0; k < r; k++) b[r] -= A[r * M + k] * b[k];
    for (let r = M - 1; r >= 0; r--) { for (let k = r + 1; k < M; k++) b[r] -= A[r * M + k] * b[k]; b[r] /= A[r * M + r]; }
    return b;
  }

  const VERT = `#version 300 es
  in vec2 at; in vec2 a; in vec2 b; in vec2 c; uniform vec4 move; out vec2 ua; out vec2 ub; out vec2 uc; out vec2 pos;
  void main() {
    ua = a; ub = b; uc = c; pos = at;
    vec2 p = vec2((at.x - 209.) * move.x + 209., ${FLOOR}. - (${FLOOR}. - at.y) * move.y - move.z);
    p = (p + ${PAD}.) / ${SIZE + PAD * 2}. * 2. - 1.;
    gl_Position = vec4(p.x, -p.y, 0., 1.);
  }`;
  const FRAG = `#version 300 es
  precision highp float;
  uniform sampler2D ta, tb, tc; uniform float mixed, blink; uniform vec2 eyes[4]; uniform vec2 radius;
  in vec2 ua; in vec2 ub; in vec2 uc; in vec2 pos; out vec4 color;
  // Read first, then cut: read only inside the drawing, iPhones pick a wrong size of it along its edge and a thin square shows.
  vec4 pick(sampler2D t, vec2 u) { vec4 c = texture(t, u, -.6); vec2 inside = step(vec2(0.), u) * step(u, vec2(1.)); return c * inside.x * inside.y; }
  void main() {
    color = mix(pick(ta, ua), pick(tb, ub), mixed);
    if (blink > 0.) {
      float near = 9.;
      for (int i = 0; i < 4; i++) near = min(near, length((pos - eyes[i]) / radius));
      color = mix(color, pick(tc, uc), blink * smoothstep(1., .72, near) * color.a);
    }
  }`;

  /* ---------- on the page ---------- */
  // `el` gets the kittens, already in this `mood`. `hearts()` is called when they send some up.
  // `still`: no movement at all.
  function mount(el, { mood: opens = 'ask', hearts = () => {}, still = false, auto = true } = {}) {
    const begin = MOODS[opens].at(-1)[1];
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
    const first = new Image();
    first.alt = '';
    first.src = src(begin);
    el.replaceChildren(first); // until the drawings are ready, and for browsers without WebGL 2
    const swap = (mood) => { first.src = src(MOODS[mood].at(-1)[1]); };
    if (!gl) return { go: swap, perk() {}, sleep() {}, tick() {} };

    /* the drawing machine */
    let prog, textures, buffers, uni, ready = [], alive = false;
    const cells = GRID + 1;
    const grid = new Float32Array(cells * cells * 2);
    for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) { grid[(y * cells + x) * 2] = -4 + (x / GRID) * (SIZE + 8); grid[(y * cells + x) * 2 + 1] = -PAD + (y / GRID) * (SIZE + PAD + 8); }
    const index = new Uint16Array(GRID * GRID * 6);
    for (let y = 0, k = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) { const i = y * cells + x; index.set([i, i + 1, i + cells, i + 1, i + cells + 1, i + cells], k); k += 6; }
    const images = [];
    const loading = [];
    const image = (i) => (loading[i] ??= new Promise((ok, no) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => { images[i] = img; ok(); };
      img.onerror = no;
      img.src = src(i);
    }));

    function setUp() {
      const shader = (type, code) => { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); return s; };
      prog = gl.createProgram();
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
      ['at', 'a', 'b', 'c'].forEach((name, i) => gl.bindAttribLocation(prog, i, name));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
      gl.useProgram(prog);
      uni = Object.fromEntries(['move', 'ta', 'tb', 'tc', 'mixed', 'blink', 'eyes', 'radius'].map((n) => [n, gl.getUniformLocation(prog, n)]));
      buffers = [0, 1, 2, 3].map((i) => {
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, grid, i ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 0, 0);
        return buf;
      });
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
      textures = [];
      ready = [];
      [uni.ta, uni.tb, uni.tc].forEach((u, i) => gl.uniform1i(u, i));
      gl.uniform2f(uni.radius, 34, 30);
      return true;
    }
    function texture(i) { // sent to the graphics card once, the first time it's needed
      if (ready[i]) return textures[i];
      const t = textures[i] = gl.createTexture();
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, images[i]);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 3); // the smaller sizes, never needed here, have colour up to the edge
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      ready[i] = true;
      return t;
    }

    /* the state: where every point is and how fast it moves */
    let from = begin, to = begin, mixed = 1, dissolve = 0.38;
    let time = 0, script = [], since = 0, resting = opens.startsWith('home');
    const now = new Float64Array(N * 2), speed = new Float64Array(N * 2);
    let hop = -1, blink = -1, nextBlink = 3.2, nextTwitch = 5.5, nextKiss = 8;
    const between = (a, b) => a + Math.random() * (b - a);
    const kick = (i, x, y) => { speed[i * 2] += x; speed[i * 2 + 1] += y; };

    // Where a point wants to be: its place in the drawing, plus breathing and a slow sway.
    const target = [0, 0];
    function want(i) {
      const [part] = POINTS[i];
      const pose = POSES[to];
      let x = pose.at[i * 2], y = pose.at[i * 2 + 1] + pose.drop;
      if (still) { target[0] = x; target[1] = y; return target; }
      const breath = Math.sin(time * 1.75);
      if (part === 'g' || part === 'n') {
        const [nx, ny] = NECK[part];
        const turn = part === 'g' ? 0.02 * Math.sin(time * 0.83) + 0.008 * Math.sin(time * 1.9) : 0.018 * Math.sin(time * 0.83 - 0.9) + 0.007 * Math.sin(time * 2.1);
        const dx = x - nx, dy = y - ny;
        x += -dy * turn;
        y += dx * turn - 1.7 * breath;
      } else if (part === 'b') y -= 1.2 * breath;
      else if (part === 't') { x += 3.4 * Math.sin(time * 1.15 + i); y += 2.6 * Math.sin(time * 1.15 + i + 1); }
      else if (part === 'v') { x += 2.2 * Math.sin(time * 0.95 + i); y += 1.2 * Math.sin(time * 1.3 + i); }
      target[0] = x; target[1] = y;
      return target;
    }

    function start(i) {
      if (i === to) return;
      from = to; to = i; mixed = 0; blink = -1;
    }
    // One step of the movement, `dt` seconds long.
    function step(dt) {
      time += dt; since += dt;
      while (script.length && since * 1000 >= script[0][0] && mixed >= 1) {
        const [, i, extra] = script[0];
        if (!images[i]) { image(i).catch(() => {}); break; } // still on its way: the mood waits for it
        script.shift();
        start(i);
        if (extra === 'hop') hop = 0;
        if (extra === 'hearts') hearts();
      }
      mixed = Math.min(1, mixed + dt / dissolve);
      const parts = Math.max(1, Math.ceil(dt / 0.009));
      const h = dt / parts;
      for (let i = 0; i < N; i++) {
        const [, [w, z]] = POINTS[i];
        const [tx, ty] = want(i);
        for (let n = 0; n < parts; n++) {
          speed[i * 2] += (w * w * (tx - now[i * 2]) - 2 * z * w * speed[i * 2]) * h;
          speed[i * 2 + 1] += (w * w * (ty - now[i * 2 + 1]) - 2 * z * w * speed[i * 2 + 1]) * h;
          now[i * 2] += speed[i * 2] * h;
          now[i * 2 + 1] += speed[i * 2 + 1] * h;
        }
      }
      if (hop >= 0 && (hop += dt / 0.72) >= 1) hop = -1;
      if (blink >= 0 && (blink += dt / 0.32) >= 1) blink = -1;
      if (script.length || mixed < 1) return;
      if (time > nextBlink) { if (BLINK[to] !== undefined && images[BLINK[to]]) blink = 0; nextBlink = time + between(2.8, 5.6); }
      if (time > nextTwitch) { const e = [0, 3, 20, 23][Math.floor(Math.random() * 4)]; kick(e, between(-70, 70), 90); nextTwitch = time + between(4, 9); }
      // at rest, now and then, a kiss
      if (resting && time > nextKiss) { since = 0; script = [[0, 4], [520, 5], [3000, 3]]; nextKiss = time + between(13, 20); }
    }

    /* drawing */
    const ease = (t) => t * t * (3 - 2 * t);
    const uv = new Float32Array(grid.length);
    const bx = new Float64Array(M), by = new Float64Array(M);
    function place(slot, i) {
      const { at } = POSES[i];
      bx.fill(0); by.fill(0);
      for (let k = 0; k < N; k++) { bx[k] = at[k * 2] / SIZE; by[k] = at[k * 2 + 1] / SIZE; }
      solve(bx); solve(by);
      for (let v = 0; v < grid.length; v += 2) {
        const x = grid[v] / SIZE, y = grid[v + 1] / SIZE;
        let ux = bx[N] + bx[N + 1] * x + bx[N + 2] * y, uy = by[N] + by[N + 1] * x + by[N + 2] * y;
        for (let k = 0; k < N; k++) {
          const f = kernel[(v >> 1) * N + k];
          ux += bx[k] * f; uy += by[k] * f;
        }
        uv[v] = ux; uv[v + 1] = uy;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[slot + 1]);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, uv);
      const t = texture(i);
      gl.activeTexture(gl.TEXTURE0 + slot);
      gl.bindTexture(gl.TEXTURE_2D, t);
    }
    const kernel = new Float64Array((grid.length / 2) * N);
    let lifted = 0;
    function draw() {
      const px = Math.round(canvas.clientWidth * Math.min(3, devicePixelRatio || 1));
      if (!px) return;
      if (canvas.width !== px) canvas.width = canvas.height = px;
      gl.viewport(0, 0, px, px);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      factor(now, Boolean(RAISED[from] && RAISED[to]));
      for (let v = 0; v < grid.length; v += 2) for (let k = 0; k < N; k++) {
        const dx = (grid[v] - now[k * 2]) / SIZE, dy = (grid[v + 1] - now[k * 2 + 1]) / SIZE;
        kernel[(v >> 1) * N + k] = bend(dx * dx + dy * dy);
      }
      if (mixed < 1) place(0, from);
      place(1, to);
      const lid = blink < 0 ? 0 : Math.min(1, 1.6 * Math.sin(Math.PI * blink));
      if (lid) {
        place(2, BLINK[to]);
        gl.uniform2fv(uni.eyes, EYES.flatMap((e) => [now[e * 2], now[e * 2 + 1]]));
      }
      const up = hop < 0 ? 0 : Math.sin(Math.PI * Math.min(1, Math.max(0, (hop - 0.16) / 0.62)));
      const crouch = hop < 0 ? 0 : 0.045 * (Math.sin(Math.PI * Math.min(1, hop / 0.2)) + Math.sin(Math.PI * Math.min(1, Math.max(0, (hop - 0.76) / 0.24))));
      gl.uniform4f(uni.move, 1 + crouch * 0.7 - up * 0.015, 1 - crouch + up * 0.02, up * 20, 0);
      if (up !== lifted) el.style.setProperty('--up', (lifted = up).toFixed(3));
      gl.uniform1f(uni.mixed, ease(Math.max(0, (mixed - 0.12) / 0.88))); // they start to move first, then change
      gl.uniform1f(uni.blink, lid);
      gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0);
    }

    /* the clock: every frame while something happens, every other one at rest, none out of sight */
    let frame = 0, last = 0, odd = false, asleep = false;
    function loop(t) {
      frame = requestAnimationFrame(loop);
      const calm = mixed >= 1 && !script.length && hop < 0 && blink < 0;
      odd = !odd;
      if (calm && odd) return;
      step(Math.min(0.05, (t - last) / 1000 || 0.016));
      last = t;
      draw();
    }
    function run() {
      const on = alive && auto && !still && !asleep && !document.hidden;
      if (on && !frame) { last = performance.now(); frame = requestAnimationFrame(loop); }
      if (!on && frame) { cancelAnimationFrame(frame); frame = 0; }
    }
    document.addEventListener('visibilitychange', run);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); alive = false; run(); });
    canvas.addEventListener('webglcontextrestored', () => { alive = setUp(); draw(); run(); });

    // Straight to a drawing, with no movement on the way.
    async function jump(i) {
      try { await image(i); } catch { return; }
      if (!alive) return;
      from = to = i; mixed = 1; script = []; speed.fill(0);
      for (let k = 0; k < N; k++) { const [x, y] = want(k); now[k * 2] = x; now[k * 2 + 1] = y; }
      draw();
    }
    function go(mood) {
      resting = mood.startsWith('home');
      nextKiss = time + between(7, 11);
      const steps = MOODS[mood];
      if (still || !alive) { swap(mood); opening.then(() => jump(steps.at(-1)[1])); return; }
      since = 0;
      script = steps.map((s) => [...s]);
      for (const [, i] of steps) image(i).catch(() => {});
    }
    const opening = (async () => {
      if (!setUp()) return;
      await image(begin);
      alive = true;
      for (let k = 0; k < N; k++) { const [x, y] = want(k); now[k * 2] = x; now[k * 2 + 1] = y; }
      el.replaceChildren(canvas);
      draw();
      run();
      rest();
    })().catch(() => {});
    async function rest() { // the others come after the page itself has loaded
      if (still) return;
      if (document.readyState !== 'complete') await new Promise((ok) => addEventListener('load', ok, { once: true }));
      for (const i of [2, 0, 3, 1, 4, 5, 6, 7, 8]) await image(i).catch(() => {});
    }

    return {
      go,
      // a small start, ears up: someone is paying attention to them
      perk() {
        if (still || script.length || hop >= 0) return;
        for (let i = 0; i < N; i++) { const part = POINTS[i][0]; if (part === 'g' || part === 'n') kick(i, 0, -48); }
        kick(0, -40, -40); kick(3, 20, -60); kick(20, -20, -60); kick(23, 40, -40);
        if (blink < 0 && BLINK[to] !== undefined && images[BLINK[to]]) { blink = 0; nextBlink = time + between(2.8, 5.6); }
      },
      sleep(on) { asleep = on; run(); },
      tick(dt) { step(dt); draw(); }, // (with auto: false, to look at it frame by frame)
      loaded: () => Promise.all([opening, ...POSES.map((_, i) => image(i))]),
    };
  }

  return { mount };
})();
