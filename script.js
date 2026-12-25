(() => {
'use strict';
window.siteReady = true;
document.documentElement.classList.add('js');

const $ = id => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const canObserve = 'IntersectionObserver' in window;

/* ------------------------------------------------------------------
   PIT: a box of real DOM elements moved by Matter.js.
   Used for the tech stack in the hero and the pile in the contact section.
------------------------------------------------------------------- */
const WALL = 1, BAR = 2; // what a body can bump into

class Pit {
  constructor(root, { ceiling = false, jump = 13 } = {}) {
    this.jump = jump;
    this.root = root;
    this.ceiling = ceiling;
    this.items = new Map();
    this.walls = [];
    this.visible = !canObserve;
    this.running = false;
    this.engine = Matter.Engine.create({ enableSleeping: true });
    this.engine.gravity.y = 1.5;
    this.resize();
    if (canObserve) {
      new IntersectionObserver(([e]) => {
        this.visible = e.isIntersecting;
        this.wake();
      }).observe(root);
    }
    this.listen();
  }

  resize() {
    const { Bodies, Composite, Sleeping, Body } = Matter;
    const w = this.root.clientWidth, h = this.root.clientHeight, t = 400;
    this.w = w; this.h = h;
    Composite.remove(this.engine.world, this.walls);
    const wall = (x, y, ww, hh) => Bodies.rectangle(x, y, ww, hh, { isStatic: true, friction: .8, collisionFilter: { category: WALL } });
    this.walls = [
      wall(w / 2, h + t / 2, w + t * 4, t),
      wall(-t / 2, h / 2, t, h * 6),
      wall(w + t / 2, h / 2, t, h * 6),
    ];
    if (this.ceiling) this.walls.push(wall(w / 2, -t / 2, w + t * 4, t));
    Composite.add(this.engine.world, this.walls);
    for (const it of this.items.values()) {
      const { x, y } = it.body.position;
      Sleeping.set(it.body, false);
      Body.setPosition(it.body, { x: clamp(x, it.w / 2, Math.max(it.w / 2, w - it.w / 2)), y: Math.min(y, h - it.h / 2) });
    }
    this.wake();
  }

  add(el, { x, y, w, h, angle = 0, spin = 0, vx = 0, vy = 0 }) {
    const { Bodies, Body, Composite } = Matter;
    const body = Bodies.rectangle(x, y, w, h, { angle, restitution: .28, friction: .5, frictionAir: .012, density: .002, collisionFilter: { category: BAR, mask: WALL | BAR } });
    Body.setAngularVelocity(body, spin);
    Body.setVelocity(body, { x: vx, y: vy });
    Composite.add(this.engine.world, body);
    this.items.set(el, { body, w, h });
    this.wake();
  }

  remove(el) {
    const it = this.items.get(el);
    if (!it) return;
    if (this.held && this.held.el === el) this.letGo();
    Matter.Composite.remove(this.engine.world, it.body);
    this.items.delete(el);
  }

  point(e) {
    const r = this.root.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  grab(el, e) {
    const it = this.items.get(el);
    if (!it) return;
    this.letGo();
    const p = this.point(e), b = it.body;
    Matter.Sleeping.set(b, false);
    const offset = {
      x: clamp(p.x - b.position.x, -it.w / 2, it.w / 2),
      y: clamp(p.y - b.position.y, -it.h / 2, it.h / 2),
    };
    this.held = { el, id: e.pointerId, body: b, rope: Matter.Constraint.create({ pointA: p, bodyB: b, pointB: offset, length: 0, stiffness: .14, damping: .12 }) };
    Matter.Composite.add(this.engine.world, this.held.rope);
    el.classList.add('held');
    this.wake();
  }

  letGo() {
    if (!this.held) return;
    Matter.Composite.remove(this.engine.world, this.held.rope);
    this.held.el.classList.remove('held');
    this.held = null;
  }

  hop(el) {
    const it = this.items.get(el);
    if (!it) return;
    Matter.Sleeping.set(it.body, false);
    // Only the walls can stop it for the first 15 steps, so a bar buried in the pile still jumps out
    it.body.collisionFilter.mask = WALL;
    it.free = 15;
    Matter.Body.setVelocity(it.body, { x: (Math.random() - .5) * 8, y: -this.jump });
    Matter.Body.setAngularVelocity(it.body, (Math.random() - .5) * .25);
    this.wake();
  }

  listen() {
    let start = null;
    this.root.addEventListener('pointerdown', e => {
      const el = e.target.closest && e.target.closest('.bars.live li, .slab');
      if (!el || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (this.beforeGrab) this.beforeGrab(el, e);
      start = { el, x: e.clientX, y: e.clientY, moved: false };
      if (e.pointerType === 'mouse') this.grab(el, e);
    });
    addEventListener('pointermove', e => {
      if (start && !start.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 7) {
        start.moved = true;
        if (e.pointerType !== 'mouse') {
          if (this.onPull) this.onPull(start.el);
          this.grab(start.el, e);
        }
      }
      if (this.held && this.held.id === e.pointerId) {
        // Sideways and upward targets stay near the box so nothing is dragged through a wall
        const p = this.point(e);
        this.held.rope.pointA = { x: clamp(p.x, 0, this.w), y: clamp(p.y, 0, this.h) };
        Matter.Sleeping.set(this.held.body, false);
        this.wake();
      }
    }, { passive: true });
    const end = cancelled => () => {
      if (start && !start.moved && !cancelled) {
        this.letGo();
        if (this.onPull && this.onPull(start.el)) { start = null; return; }
        this.hop(start.el);
      }
      start = null;
      this.letGo();
    };
    addEventListener('pointerup', end(false));
    addEventListener('pointercancel', end(true));
    addEventListener('blur', end(true));
  }

  wake() {
    if (this.running || !this.visible || !this.items.size) return;
    this.running = true;
    this.last = performance.now();
    this.debt = 0;
    requestAnimationFrame(t => this.tick(t));
  }

  tick(now) {
    if (!this.visible) { this.running = false; return; }
    const step = 1000 / 60;
    // Fixed steps, so 120Hz and 144Hz screens don't run the physics faster
    this.debt = Math.min(this.debt + Math.max(0, now - this.last), step * 4);
    this.last = now;
    while (this.debt >= step) {
      for (const it of this.items.values()) {
        const v = it.body.velocity, speed = Math.hypot(v.x, v.y);
        if (speed > 38) Matter.Body.setVelocity(it.body, { x: v.x / speed * 38, y: v.y / speed * 38 });
        if (it.free && !--it.free) it.body.collisionFilter.mask = WALL | BAR;
      }
      Matter.Engine.update(this.engine, step);
      this.debt -= step;
    }
    let busy = !!this.held;
    for (const [el, it] of this.items) {
      const { position: p, angle } = it.body;
      if (p.y > this.h + 300 || p.x < -300 || p.x > this.w + 300) {
        Matter.Body.setPosition(it.body, { x: this.w / 2, y: it.h });
        Matter.Body.setVelocity(it.body, { x: 0, y: 0 });
      }
      el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-50%) rotate(${angle.toFixed(4)}rad)`;
      if (!it.body.isSleeping) busy = true;
    }
    if (this.onTick) this.onTick();
    if (busy) requestAnimationFrame(t => this.tick(t));
    else this.running = false;
  }
}

/* ------------------------------------------------------------------
   BITS: big text built from hundreds of small bars.
   They streak in, get knocked away by the pointer or by thrown bars, then heal.
------------------------------------------------------------------- */
const WIDTHS = [[62.5, 'extra-condensed'], [75, 'condensed'], [87.5, 'semi-condensed'], [100, 'normal'], [112.5, 'semi-expanded'], [125, 'expanded']];

class Bits {
  constructor(root, lines, { colors, pit, rows = 38 }) {
    Object.assign(this, { root, lines, colors, pit, rows, list: [], tear: 0, slow: 0, entered: false, running: false, visible: !canObserve });
    this.mouse = { x: -1e4, y: -1e4, vx: 0, vy: 0 };
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'bits';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d');
    if (!this.ctx) return;
    root.append(this.canvas);
    root.classList.add('drawn');
    this.build();
    pit.onTick = () => this.wake();
    if (canObserve) new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.wake(); }).observe(root);

    const m = this.mouse;
    root.addEventListener('pointermove', e => {
      const r = root.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (m.x > -1e3) { m.vx = clamp(x - m.x, -60, 60); m.vy = clamp(y - m.y, -60, 60); }
      m.x = x; m.y = y;
      this.wake();
    }, { passive: true });
    const gone = () => { m.x = m.y = -1e4; m.vx = m.vy = 0; this.wake(); };
    root.addEventListener('pointerleave', gone);
    root.addEventListener('pointercancel', gone);
    root.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') gone(); });
    root.addEventListener('pointerdown', e => {
      if (e.target.closest('a, button, .bars li, .slab')) return;
      const r = root.getBoundingClientRect();
      this.burst(e.clientX - r.left, e.clientY - r.top);
    });
  }

  // Reads the real text's position and size, then cuts it into rows of bars
  build() {
    if (!this.ctx) return;
    const base = this.root.getBoundingClientRect();
    const W = this.W = this.root.clientWidth, H = this.H = this.root.clientHeight;
    const dpr = this.dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(6e6 / (W * H)));
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    const snap = v => Math.round(v * dpr) / dpr;
    const off = document.createElement('canvas'), o = off.getContext('2d', { willReadFrequently: true });
    this.list = [];
    for (const line of this.lines) {
      const r = line.getBoundingClientRect(), cs = getComputedStyle(line), size = parseFloat(cs.fontSize), text = line.textContent;
      const rh = snap(clamp(size / this.rows, size < 90 ? 2.5 : 4, 9)), gap = Math.max(1 / dpr, snap(rh * .12)), extra = size * .25;
      const want = parseFloat(cs.fontStretch) || 100;
      const width = WIDTHS.reduce((a, b) => Math.abs(b[0] - want) < Math.abs(a[0] - want) ? b : a)[1];
      off.width = Math.ceil(r.width) + 4;
      off.height = Math.ceil(r.height + extra * 2);
      o.font = `900 ${width} ${size}px Archivo, Arial, sans-serif`;
      o.setTransform(r.width / o.measureText(text).width, 0, 0, 1, 0, 0);
      o.fillText(text, 0, extra + r.height / 2 + size * .334);
      const px = o.getImageData(0, 0, off.width, off.height).data;
      const left = r.left - base.left, top = snap(r.top - base.top - extra);
      for (let row = 0; (row + 1) * rh < off.height; row++) {
        const sy = Math.floor((row + .5) * rh) * off.width;
        for (let x = 0, from = -1; x <= off.width; x++) {
          const on = x < off.width && px[(sy + x) * 4 + 3] > 120;
          if (on && from < 0) from = x;
          if (on || from < 0) continue;
          while (from < x) {
            let w = rh * (2 + Math.random() * 8);
            if (x - from - w < rh * 2) w = x - from;
            const hx = left + from, hy = top + row * rh;
            this.list.push({ hx, hy, x: hx, y: hy, w, h: rh - gap, dir: row % 2 ? 1 : -1, far: .5 + Math.random() * .7, vx: 0, vy: 0, a: 0, va: 0, wait: 0 });
            from += w;
          }
          from = -1;
        }
      }
    }
    this.wake();
  }

  enter() {
    this.entered = true;
    this.slow = 95;
    for (const b of this.list) {
      const away = Math.random() * this.W * .8;
      b.x = b.dir < 0 ? -b.w - away : this.W + away;
      b.y = b.hy + (Math.random() - .5) * this.H * .5;
      b.wait = Math.random() * 34 | 0;
    }
    this.wake();
  }

  burst(x, y) {
    const R = clamp(this.W * .22, 130, 340);
    for (const b of this.list) {
      const dx = b.x + b.w / 2 - x, dy = b.y - y, d = Math.hypot(dx, dy) || 1;
      if (d > R) continue;
      const f = (1 - d / R) * 40;
      b.vx += dx / d * f + (Math.random() - .5) * 8;
      b.vy += dy / d * f + (Math.random() - .5) * 8;
      b.va += (Math.random() - .5) * .7;
    }
    this.wake();
  }

  pull(amount) { this.tear = amount; this.wake(); }

  wake() {
    if (this.running || !this.visible || !this.entered) return;
    this.running = true;
    this.busy = true;
    this.last = performance.now();
    this.debt = 0;
    requestAnimationFrame(t => this.tick(t));
  }

  tick(now) {
    if (!this.visible) { this.running = false; return; }
    const step = 1000 / 60;
    this.debt = Math.min(this.debt + Math.max(0, now - this.last), step * 3);
    this.last = now;
    while (this.debt >= step) { this.busy = this.step(); this.debt -= step; }
    this.draw();
    if (this.busy) requestAnimationFrame(t => this.tick(t));
    else this.running = false;
  }

  step() {
    const m = this.mouse, R = clamp(this.W * .085, 56, 135), T = this.tear ** 1.6 * this.W, D = this.slow > 0 ? .77 : .86;
    if (this.slow > 0) this.slow--;
    const hits = [];
    for (const it of this.pit.items.values()) {
      const { velocity: v, position: p, angle, isSleeping } = it.body;
      if (!isSleeping && Math.hypot(v.x, v.y) > 1.6) hits.push({ x: p.x, y: p.y, vx: v.x, vy: v.y, c: Math.cos(angle), s: Math.sin(angle), w: it.w / 2 + 10, h: it.h / 2 + 10 });
    }
    let busy = hits.length > 0 || this.slow > 0;
    for (const b of this.list) {
      if (b.wait > 0) { b.wait--; busy = true; continue; }
      const tx = b.hx + b.dir * b.far * T, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      let ax = (tx - b.x) * .045, ay = (b.hy - b.y) * .045;
      const dx = cx - m.x, dy = cy - m.y, d2 = dx * dx + dy * dy;
      if (d2 < R * R) {
        const d = Math.sqrt(d2) || 1, f = 1 - d / R;
        ax += dx / d * f * 5 + m.vx * f * .22;
        ay += dy / d * f * 5 + m.vy * f * .22;
        b.va += m.vx * f * .0012 * b.dir;
      }
      for (const k of hits) {
        const ex = cx - k.x, ey = cy - k.y;
        if (Math.abs(ex * k.c + ey * k.s) < k.w && Math.abs(ey * k.c - ex * k.s) < k.h) {
          b.vx += (k.vx * 1.1 - b.vx) * .5 + (Math.random() - .5) * 7;
          b.vy += (k.vy * 1.1 - b.vy) * .5 + (Math.random() - .5) * 7;
          b.va += (Math.random() - .5) * .2;
        }
      }
      b.vx = (b.vx + ax) * D;
      b.vy = (b.vy + ay) * D;
      b.va = (b.va - b.a * .06) * .88;
      b.x += b.vx; b.y += b.vy; b.a += b.va;
      if (Math.abs(b.vx) + Math.abs(b.vy) + Math.abs(b.va) * 20 > .05 || Math.abs(tx - b.x) + Math.abs(b.hy - b.y) > .4) busy = true;
      else { b.x = tx; b.y = b.hy; b.vx = b.vy = b.a = b.va = 0; }
    }
    m.vx *= .8; m.vy *= .8;
    return busy;
  }

  draw() {
    const c = this.ctx, k = this.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    for (let pass = 2; pass >= 0; pass--) {
      c.fillStyle = this.colors[pass];
      for (const b of this.list) {
        if (b.wait > 0) continue;
        const d = (b.x - b.hx) ** 2 + (b.y - b.hy) ** 2;
        if ((d < 6 ? 0 : d < 1500 ? 1 : 2) !== pass) continue;
        const streak = Math.min(Math.abs(b.vx) * 1.5, 170), w = b.w + streak + .7;            // the .7 hides seams between neighbours
        if (Math.abs(b.a) < .004) {
          c.setTransform(k, 0, 0, k, 0, 0);
          c.fillRect(b.x - streak / 2, b.y, w, b.h);
        } else {
          const co = Math.cos(b.a) * k, si = Math.sin(b.a) * k;
          c.setTransform(co, si, -si, co, (b.x + b.w / 2) * k, (b.y + b.h / 2) * k);
          c.fillRect(-w / 2, -b.h / 2, w, b.h);
        }
      }
    }
  }
}

/* ------------------------------------------------------------------
   HERO: fit the name to the screen, build it from bars, drop the skills through it
------------------------------------------------------------------- */
const hero = $('hero'), l1 = $('line-1'), l2 = $('line-2'), bars = $('bars'), recover = $('recover'), hint = $('hint');
const hasPhysics = typeof Matter !== 'undefined' && !calm;

function fitName() {
  const cs = getComputedStyle(hero);
  const width = hero.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const CAP = .72;
  const ratio = (line, stretch) => {
    line.style.fontStretch = stretch + '%';
    line.style.fontSize = '100px';
    return line.getBoundingClientRect().width / 100;
  };
  const set = (line, stretch, size) => {
    line.style.fontStretch = stretch + '%';
    line.style.fontSize = size + 'px';
  };
  const phone = innerWidth < 760;
  hero.classList.remove('side');
  if (phone) {
    set(l1, 100, width / ratio(l1, 100));
    set(l2, 66, width / ratio(l2, 66));
  } else {
    // Leaves space for the nav above, and for the hint row and the pile below
    const room = Math.max(innerHeight, 600) - 96 - 62 - 112;
    // Tallest letters that still leave space for the intro next to UDIT
    const firsts = [125, 114, 104].map(u => ({ u, r: ratio(l1, u) }));
    let pick = null;
    for (const s of [62, 66, 70, 74, 80, 88, 96, 104, 112, 125]) {
      const size = width / ratio(l2, s);
      const first = firsts.find(f => width - f.r * size >= 345);
      pick = { s, size, u: (first || firsts[2]).u };
      if (first && size * (CAP * 2 + .1) <= room) break;
    }
    const size = Math.min(pick.size, room / (CAP * 2 + .1));
    set(l1, pick.u, size);
    set(l2, pick.s, size);
    hero.style.setProperty('--intro-x', parseFloat(cs.paddingLeft) + l1.getBoundingClientRect().width + 36 + 'px');
    hero.style.setProperty('--intro-h', size * CAP + 'px');
    // Intro goes beside UDIT only if it really fits there, otherwise it stays below the name
    hero.classList.add('side');
    const [text, buttons] = $('intro').children;
    if (text.offsetHeight + buttons.offsetHeight + 10 > size * CAP) hero.classList.remove('side');
  }
}

function setUpHero() {
  fitName();
  hero.classList.add('ready');
  if (!hasPhysics) {
    bars.classList.add('static');
    addEventListener('resize', fitName);
    return;
  }

  const items = [...bars.children], small = innerWidth < 760, pillH = small ? 40 : 58;
  bars.classList.add('live');
  items.forEach(el => {
    el.style.height = pillH + 'px';
    el.style.fontSize = (small ? 16 : 22) + 'px';
    el._w = Math.ceil(el.getBoundingClientRect().width) + 2;
    el.style.width = el._w + 'px';
    el.classList.add('wait');
  });

  const pit = new Pit(hero, { jump: small ? 18 : 24 });
  const name = new Bits(hero, [l1, l2], { colors: ['#c9deef', '#ffffff', '#0d0507'], pit });
  let timers = [];

  // The skills come down through the name and break it on the way
  function rain() {
    timers.forEach(clearTimeout);
    timers = items.map((el, i) => setTimeout(() => {
      el.classList.remove('wait');
      pit.remove(el);
      pit.add(el, {
        x: clamp(pit.w * ((i * 4 % 9 + .5) / 9), el._w / 2 + 6, pit.w - el._w / 2 - 6), y: -70, w: el._w, h: pillH,
        angle: (Math.random() - .5) * .9, spin: (Math.random() - .5) * .14, vx: (Math.random() - .5) * 6, vy: 15,
      });
    }, i * 130));
  }

  name.enter();
  setTimeout(() => { rain(); hint.hidden = recover.hidden = false; }, 1500);
  recover.addEventListener('click', rain);

  // Until someone plays, a skill jumps through the name now and then
  let shows = 0;
  const show = setInterval(() => {
    if (++shows > 5) { clearInterval(show); return; }
    if (pit.visible && !document.hidden) pit.hop(items[shows * 5 % items.length]);
  }, 5200);
  hero.addEventListener('pointerdown', () => clearInterval(show), { once: true });

  // Scrolling tears the name into strips that lead into the blackout
  const tear = () => name.pull(clamp(scrollY / hero.clientHeight, 0, 1));
  addEventListener('scroll', tear, { passive: true });
  tear();

  // Phones fire resize when the address bar hides, so only react to real size changes
  let w = hero.clientWidth, h = hero.clientHeight;
  addEventListener('resize', () => {
    if (hero.clientWidth === w && hero.clientHeight === h) return;
    fitName();
    w = hero.clientWidth; h = hero.clientHeight;
    name.build();
    pit.resize();
  });
}

const fontsReady = document.fonts
  ? Promise.race([document.fonts.load('900 100px Archivo', 'UDIT'), new Promise(r => setTimeout(r, 1500))]).catch(() => {})
  : Promise.resolve();
fontsReady.then(setUpHero);

/* ------------------------------------------------------------------
   COVERED WORDS: click one, the bar falls off and lands in the contact pile
------------------------------------------------------------------- */
const words = [...document.querySelectorAll('.rx')];
const total = words.length;
const torn = [];
let onTear = () => {};

function updateCount() {
  $('uncover').hidden = torn.length === total;
}

function tear(btn, delay = 0) {
  if (btn._torn) return;
  btn._torn = true;
  const text = btn.textContent;
  const hadFocus = document.activeElement === btn;
  const r = btn.getBoundingClientRect();
  const open = document.createElement('mark');
  open.className = 'rx-open';
  open.textContent = text;
  btn.replaceWith(open);
  if (hadFocus) { open.tabIndex = -1; open.focus({ preventScroll: true }); }

  if (!calm && r.bottom > 0 && r.top < innerHeight && open.animate) {
    const bar = document.createElement('div');
    bar.className = 'falling';
    bar.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    document.body.append(bar);
    const side = Math.random() < .5 ? -1 : 1;
    const drift = side * (30 + Math.random() * 90), turn = side * (40 + Math.random() * 120);
    const anim = bar.animate([
      { transform: 'none', easing: 'cubic-bezier(.2,.6,.4,1)' },
      { transform: `translate(${drift * .25}px,-26px) rotate(${turn * .15}deg)`, offset: .22, easing: 'cubic-bezier(.55,0,.9,.6)' },
      { transform: `translate(${drift}px,${innerHeight - r.top + 80}px) rotate(${turn}deg)` },
    ], { duration: 950, delay, fill: 'backwards' });
    anim.onfinish = anim.oncancel = () => bar.remove();
  }
  torn.push(text);
  updateCount();
  onTear(text);
}

words.forEach(span => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'rx-btn';
  btn.setAttribute('aria-label', 'Covered words. Press to uncover.');
  const inner = document.createElement('span');
  inner.textContent = span.textContent;
  btn.append(inner);
  btn.addEventListener('click', () => tear(btn));
  span.replaceWith(btn);
});
updateCount();
$('uncover').addEventListener('click', () => {
  document.querySelectorAll('.rx-btn').forEach((b, i) => tear(b, i * 60));
  const text = document.querySelector('.about-text .rx-open');
  if (text) { text.tabIndex = -1; text.focus({ preventScroll: true }); }
});

/* ------------------------------------------------------------------
   CONTACT PILE
------------------------------------------------------------------- */
(function pile() {
  const box = $('contact');
  let pit = null, bits = null, arrived = false, open = false;
  // A few tags are always there, so the pile is never empty
  const waiting = [...$('tags').children].slice(0, innerWidth < 760 ? 3 : 6).map(li => li.textContent);
  if (!hasPhysics) return;

  function spawn(text, i) {
    const el = document.createElement('div');
    el.className = 'slab';
    el.textContent = text;
    $('pile').append(el);
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.transform = 'translate(-999px,-999px)';
    pit.add(el, {
      x: clamp(box.clientWidth * (.08 + Math.random() * .84), w / 2 + 4, Math.max(w / 2 + 4, box.clientWidth - w / 2 - 4)),
      y: -60 - i * 110, w, h, angle: (Math.random() - .5) * .8, spin: (Math.random() - .5) * .1, vy: 8,
    });
  }
  const flush = () => { if (open) waiting.splice(0).forEach(spawn); };
  onTear = text => { waiting.push(text); flush(); };

  function start() {
    if (!arrived || !bits) return;
    bits.enter();
    setTimeout(() => { open = true; flush(); }, 1300);
  }
  fontsReady.then(() => {
    pit = new Pit(box, { jump: 17 });
    bits = new Bits(box, [$('talk-1'), $('talk-2')], { colors: ['#5e1224', '#96243f', '#0d0507'], pit, rows: 21 });
    start();
  });
  if (canObserve) {
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { io.disconnect(); arrived = true; start(); }
    }, { threshold: .4 });
    io.observe(box);
  } else arrived = true;

  let w = box.clientWidth, h = box.clientHeight;
  addEventListener('resize', () => {
    if (!pit || (box.clientWidth === w && box.clientHeight === h)) return;
    w = box.clientWidth; h = box.clientHeight;
    bits.build();
    pit.resize();
  });
})();

/* ------------------------------------------------------------------
   PORTRAIT: drawn from redaction bars, wiped away by the pointer.
   One hex digit per cell, 0 is light and f is dark.
------------------------------------------------------------------- */
(function portrait() {
  const COLS = 64, ROWS = 80;
  const DARK = '111111111100000100acbbb999bbccbac9baaca8bbbba9bcdcb8aaa76beeedaa111111011000000100bedee766cdedc87542454464233258875324432aeeed63111111000000000000adccc746bcd87435311223421121355422222229eeed51111000000000000000adcccccccdb5653531134332112125442222122aeeed41100000000000000101acbbbbbbca44343531145232111135442221122aeeed41000000000000000101aba976888413443531144232112124431222122aeeed41000000000000000000aa9aaaaca985442530134142112124331221111aeeed41000000000000001102bdeddeec98acca6651255364233245543443233aeeec5300000000000000102ceeedccbbbdeeeeed82465476455458765555454aeeec750000000000000003cfeeeeffedeffeedded9555476345458764465344beeec64000000000000002bfeefffffffffffffeeddb95465345348764455444beeec64000000000000009feffffffffffffffffffedd7476345348753355444beeec6400000000000004fffffffffffffffffffffffda787345347753355444beeec640000000000000cfffffffffffffffffffffffec9ba445337853355444beeec630000000000004ffffeffffffffffeeffeedeffebbb845337753355454beeec640000000000005ffffffffffffffdccdcba9adffcab845326752355444beeeb640000000000005fffffffffffffda9aa999989ceeb9645326762354454ceeeb640000000000003fffcdfffffeb9888899988778a787545325752254455ceeeb640000000000002ef967cfeed978888888988767b546445315862254455ceeeb540000000000005fa6757deeb8989abba8777765a856544315862254445cedeb440000000000008f886676cd9aaaa99addc866668536544314762254455ceeeb44000000000000ae986886ab78989a988add96656426534314763244455ceeeb44000000000000be887898ca78888ac9789cb6654326534313753244445cddeb43000000000000cf878a88d977788abacb9899ba4215534313753234444cddea44000000000000dfa78aa8c97777789adcaaaabd6215534313763244445cddda44000000000000dfc57a99c98677778999bc9a655315523312653244444cddea43000000000000cfc4578aba9777778989ba79623424533312553134444cddea43000000000000efa5656aaa987777779a9987543333523322553134445cddea43000000000001ff85657aa998777788a86775232433522311442023224ddde943000000000000ee65668a9a9987788999aa64000323532356777677754ccdd9430000000000009b566799a9889878ba9cc8741023234317dccccccddc6cdde933000000000000375667999988898acbaacc742233124218cbbbba9dec6cdde833000000000000056667988989988999aa99632223223218cbbbbbbbbb7ccde8230000000000001666679999999898888879423223213218cbbbbbbdec7ccde8230000000000002666678aaaaaaa9988aa79223223213217dbbbbbbcdc8ccde72200000000000046666779abbcbcba99a964123223212207dbbbbbbcdc8ccdd722000000000034566677888abccccbb99842223223212207dcbbbcbdec99bdd7230000000000665666778889abccccbaa922213112212206dcccbbccccb77ce62200000000235666667888989abcddcbc612223222311206dcabccccbcb756a6220000000143697666678899999aa8776222222222311216d935acddcca85565230000000344499766667889999881000222211222311105da55898acd9b867512000000001447a877667778888aa0001222221222321105dcb86665699ca66611000000000444a977766778889e80000122221222321105ecccb855677aa656310000100045448a8876778889cf60000000221222321104bdddcba6577797663100001323444457997777889aed4300000000022232101668cddddd8556686641000025444454568a877777ace73556100000001132110486878acee855567761110025554444446a877878bda535665000000000012104d9644679cd85556661011016544444497799998ac92754556000000000000004ddc855676787566661322226544436ab866777766559b8656100000000000003dccdc954556666665034445554447aba8842122246899ba86400000120000200dccccdc9655666664001345564589889986224346678898886310016740001306cddccdd986555664031135546986667888644466866766766420015662002313ab9987676555555404422554666656668784477974555555551002566410450366687666645655520335445454555555767658a755455555550004556620450100033356555565520545444454455555657656944545545455201545563155050000001555555552154544444445455565666564454554445544454556418335245110155555555205444444444445545565135445455454444545455545855431423016556555510544444444454444546545454544544444454455554577454120410654555551054444444445444444554535454544544445455455548756433034046555556204444444444444445455453545444444444444545454666544503500565555730544444444454544545545354444444444444454555556654450351036556772054444444444444454554535444544544444444454555666456055303666665205444444444544545455443555444454444444445455476545526440366556610444444444454444544444355544445444444444555536745564744345556661054444444444445454444535554544434444444455554775564674445555676105444444444444545445453554454444444444445545466565467434555567610544434444444454544424354544444444444444554544655566633555566750054443444444545454540335454444444444444455454456565843455556775005544343344454545455553445454443434444445445456766673445555667400543434344445344444534344544444344444454544546976464335555666740044343444434534444454434444444434444445454454586644443555567773004434344443443434445343444444443444444545545458975454465556777300543434444344343444444344434444344445555444545b966663565556777300553434434344343444434344434444344445555444546a667773555556767200553434434344343444434344434434444445555454545b757753655556766200553434434344343444434444434434344445455444545ba556646555566661005534344343443434444343544444343444455554445548667a7565555666610055343433434434344444434343443444444545544445499aa976555556665100543434334344343444304343434434444445455455454ab788665555566651005534343343443434444243434344344454455554454449789765555556564000';
  const frame = $('portrait-frame'), canvas = $('portrait-canvas'), toggle = $('portrait-toggle'), note = $('portrait-note');
  const ctx = canvas.getContext('2d');
  if (!ctx) { canvas.remove(); frame.classList.add('drawn'); return; }
  const dark = Array.from(DARK, c => parseInt(c, 16) / 15);
  const cover = new Float32Array(COLS * ROWS).fill(1);
  const want = new Float32Array(COLS * ROWS).fill(1);
  let cell = 8, grown = calm ? 1 : 0, growing = false, running = false, shown = false, last = null;

  function size() {
    const next = clamp(Math.round(frame.clientWidth * Math.min(devicePixelRatio || 1, 2) / COLS), 4, 18);
    if (next === cell && canvas.width === COLS * cell) return;
    cell = next;
    canvas.width = COLS * cell;
    canvas.height = ROWS * cell;
    draw();
  }

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const pass of [0, 1]) {
      ctx.fillStyle = pass ? '#5e1224' : '#e9f0f6';
      for (let r = 0; r < ROWS; r++) {
        const g = pass ? clamp(grown * 1.8 - r / ROWS * .8, 0, 1) : 1;
        for (let c = 0; c < COLS;) {
          const i = r * COLS + c, k = cover[i], d = pass ? dark[i] : 1;
          let end = c + 1;
          while (end < COLS && cover[r * COLS + end] === k && (!pass || dark[r * COLS + end] === d)) end++;
          const h = cell * k * d * g;
          if (h > .4) ctx.fillRect(c * cell, r * cell + (cell - h) / 2, (end - c) * cell, h);
          c = end;
        }
      }
    }
  }

  function tick() {
    let busy = false;
    if (growing) {
      grown = Math.min(1, grown + 1 / 55);
      if (grown < 1) busy = true; else growing = false;
    }
    for (let i = 0; i < cover.length; i++) {
      const gap = want[i] - cover[i];
      if (!gap) continue;
      if (Math.abs(gap) < .03) cover[i] = want[i];
      else { cover[i] += gap * .2; busy = true; }
    }
    draw();
    if (busy) requestAnimationFrame(tick); else running = false;
  }
  function go() { if (!running) { running = true; requestAnimationFrame(tick); } }

  function setShown(on) {
    shown = on;
    want.fill(on ? 0 : 1);
    toggle.textContent = on ? 'Cover it up' : 'Show the photo';
    note.textContent = on ? 'hi!' : 'wipe me';
    if (calm) { cover.set(want); draw(); } else go();
  }

  function dab(x, y) {
    const R = 6.2;
    for (let r = Math.max(0, Math.floor(y - R)); r <= Math.min(ROWS - 1, y + R); r++)
      for (let c = Math.max(0, Math.floor(x - R * 1.5)); c <= Math.min(COLS - 1, x + R * 1.5); c++)
        if (Math.hypot((c - x) / 1.5, r - y) < R - ((r * 7 + c) % 3) * .5) want[r * COLS + c] = 0;
  }
  function wipe(e) {
    if (shown) return;
    const b = canvas.getBoundingClientRect();
    const p = { x: (e.clientX - b.left) / b.width * COLS, y: (e.clientY - b.top) / b.height * ROWS };
    const from = last || p, steps = Math.ceil(Math.hypot(p.x - from.x, p.y - from.y) / 3) || 1;
    for (let s = 1; s <= steps; s++) dab(from.x + (p.x - from.x) * s / steps, from.y + (p.y - from.y) * s / steps);
    last = p;
    let clear = 0;
    for (let i = 0; i < want.length; i++) if (!want[i]) clear++;
    if (clear / want.length > .55) setShown(true); else go();
  }
  canvas.addEventListener('pointerdown', e => { last = null; wipe(e); });
  canvas.addEventListener('pointermove', wipe);
  canvas.addEventListener('pointerleave', () => { last = null; });
  toggle.addEventListener('click', () => { last = null; setShown(!shown); });

  size();
  frame.classList.add('drawn');
  addEventListener('resize', size);
  if (!calm) {
    const start = () => { growing = true; go(); };
    if (canObserve) {
      const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); start(); } }, { threshold: .25 });
      io.observe(frame);
    } else start();
  }
})();

/* ------------------------------------------------------------------
   DEMO 1: redact as you type
------------------------------------------------------------------- */
(function redactor() {
  const input = $('redact-in'), out = $('redact-out'), count = $('redact-count');
  const RULES = [
    ['email', /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+/gi],
    ['UPI ID', /[A-Z0-9._-]{2,}@[A-Z]{2,}\b/gi],
    ['PAN', /\b[A-Z]{5}\d{4}[A-Z]\b/gi],
    ['IFSC', /\b[A-Z]{4}0[A-Z0-9]{6}\b/gi],
    ['card', /\b(?:\d{4}[ -]?){3}\d{4}\b/g],
    ['phone', /(?:\+91[ -]?|\b91[ -]|\b0|\b)[6-9](?:\d{4}[ -]?\d{5}|\d{2}[ -]\d{3}[ -]\d{4})\b/g],
    ['Aadhaar', /\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b/g],
    ['account', /\b\d{9,18}\b/g],
    ['name', /\b(?:I['’]m|I am|[Mm]y name is|[Tt]his is|[Nn]ame:)\s+([A-Z][a-z]+(?: [A-Z][a-z]+)?)/g],
  ];
  let before = 0;

  function find(text) {
    const hits = [];
    for (const [type, re] of RULES) {
      for (const m of text.matchAll(re)) {
        const end = m.index + m[0].length;
        const start = m[1] ? end - m[1].length : m.index;
        if (!hits.some(h => start < h.end && end > h.start)) hits.push({ type, start, end });
      }
    }
    return hits.sort((a, b) => a.start - b.start);
  }

  function render() {
    const text = input.value, hits = find(text);
    out.textContent = '';
    let at = 0;
    hits.forEach((h, i) => {
      out.append(text.slice(at, h.start));
      const bar = document.createElement('span');
      bar.className = 'out-bar' + (i >= before ? ' new' : '');
      bar.textContent = h.type;
      out.append(bar);
      at = h.end;
    });
    out.append(text.slice(at));
    before = hits.length;
    const line = hits.length === 0 ? 'Nothing private found yet.' : hits.length === 1 ? '1 thing hidden.' : `${hits.length} things hidden.`;
    if (count.textContent !== line) count.textContent = line;
  }
  input.addEventListener('input', render);
  render();
})();

/* ------------------------------------------------------------------
   DEMO 2: keywords in a job description, matched against a resume
------------------------------------------------------------------- */
(function matcher() {
  // Words to look for. Longer names come first so "Next.js" isn't read as something else.
  const WORDS = [
    ['Spring Boot', /\bspring ?boot\b/gi],
    ['Vector databases', /\b(?:vector (?:databases?|dbs?|stores?)|pinecone|chroma(?:db)?|faiss)\b/gi],
    ['Power BI', /\bpower ?bi\b/gi],
    ['Next.js', /\bnext\.?js\b/gi],
    ['Node.js', /\bnode(?:\.?js)?\b/gi],
    ['Express', /\bexpress\.?js\b/gi],
    ['Python', /\bpython\b/gi],
    ['FastAPI', /\bfast ?api\b/gi],
    ['Flask', /\bflask\b/gi],
    ['Django', /\bdjango\b/gi],
    ['C++', /\bc\+\+/gi],
    ['C#', /\bc#|\.net\b/gi],
    ['JavaScript', /\bjavascript\b/gi],
    ['TypeScript', /\btypescript\b/gi],
    ['Java', /\bjava\b/gi],
    ['Go', /\bgolang\b|\bGo\b(?=\s*[,/)]|\s+(?:developer|services?|or\b))/g],
    ['Rust', /\bRust\b/g],
    ['PHP', /\bphp\b/gi],
    ['Ruby', /\bruby\b|\brails\b/gi],
    ['React', /\breact(?:\.?js)?\b/gi],
    ['Angular', /\bangular\b/gi],
    ['Vue', /\bvue(?:\.?js)?\b/gi],
    ['HTML/CSS', /\bhtml5?\b|\bcss3?\b/gi],
    ['PostgreSQL', /\bpostgres(?:ql)?\b/gi],
    ['SQLAlchemy', /\bsqlalchemy\b/gi],
    ['MySQL', /\bmysql\b/gi],
    ['MongoDB', /\bmongo(?:db)?\b/gi],
    ['SQL', /\bsql\b/gi],
    ['Redis', /\bredis\b/gi],
    ['Kafka', /\bkafka\b/gi],
    ['GraphQL', /\bgraphql\b/gi],
    ['REST APIs', /\brest(?:ful)? ?apis?\b|\bRESTful\b|\bREST\b/g],
    ['Git', /\bgit(?:hub|lab)?\b/gi],
    ['Docker', /\bdocker(?:ized)?\b/gi],
    ['Kubernetes', /\bkubernetes\b|\bk8s\b/gi],
    ['Terraform', /\bterraform\b/gi],
    ['CI/CD', /\bci\s?\/\s?cd\b/gi],
    ['AWS', /\baws\b/gi],
    ['Azure', /\bazure\b/gi],
    ['Google Cloud', /\bgcp\b|\bgoogle cloud\b/gi],
    ['Linux', /\blinux\b/gi],
    ['LLMs', /\bllms?\b|\blarge language models?\b|\bgen(?:erative)? ?ai\b/gi],
    ['AI agents', /\bai agents?\b|\bagentic\b/gi],
    ['RAG', /\bRAG\b|\bretrieval[- ]augmented\b/g],
    ['LangChain', /\blangchain\b/gi],
    ['NLP', /\bnlp\b|\bnatural language processing\b/gi],
    ['OCR', /\bocr\b/gi],
    ['spaCy', /\bspacy\b/gi],
    ['PyTorch', /\bpytorch\b/gi],
    ['TensorFlow', /\btensorflow\b/gi],
    ['scikit-learn', /\bscikit-?learn\b|\bsklearn\b/gi],
    ['Pandas', /\bpandas\b/gi],
    ['Spark', /\b(?:py|apache )spark\b/gi],
    ['Tableau', /\btableau\b/gi],
    ['Streamlit', /\bstreamlit\b/gi],
    ['Arduino', /\barduino\b/gi],
    ['Embedded systems', /\bembedded (?:systems?|programming|c)\b/gi],
    ['Encryption', /\bencryption\b|\bcryptography\b/gi],
    ['Data structures', /\bdata structures?\b|\bdsa\b/gi],
  ];
  const cv = $('cv-in'), jd = $('jd-in'), score = $('match-score'), list = $('match-hits');

  function read(text) {
    const found = new Set();
    for (const [label, re] of WORDS) {
      const next = text.replace(re, ' ; ');
      if (next !== text) found.add(label);
      text = next;
    }
    return found;
  }
  function render() {
    const mine = read(cv.value), asked = [...read(jd.value)];
    const yes = asked.filter(w => mine.has(w)), no = asked.filter(w => !mine.has(w));
    score.textContent = asked.length ? `${yes.length} of ${asked.length} match` : 'No keywords found';
    list.textContent = '';
    for (const [labels, miss] of [[yes, false], [no, true]]) for (const label of labels) {
      const li = document.createElement('li');
      li.textContent = miss ? 'Missing: ' + label : label;
      if (miss) li.className = 'miss';
      list.append(li);
    }
  }
  let timer;
  for (const box of [cv, jd]) box.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 150); });
  render();
})();

/* ------------------------------------------------------------------
   DEMO 3: AES-256-GCM with a PBKDF2 key and a fresh salt every time
------------------------------------------------------------------- */
(function locker() {
  const msg = $('lock-msg'), pass = $('lock-pass'), out = $('lock-out'), note = $('lock-note');
  const lockBtn = $('lock-btn'), unlockBtn = $('unlock-btn');
  const subtle = window.crypto && crypto.subtle;
  const SALT = 16, IV = 12;
  let locked = null, times = 0, scramble = 0;
  out.classList.add('empty');

  async function key(password, salt) {
    const base = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 250000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  const b64 = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''));

  function showCipher(salt, rest) {
    clearInterval(scramble);
    out.className = 'paper cipher';
    const mark = document.createElement('mark'), tail = document.createElement('span');
    out.replaceChildren(mark, tail);
    const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const noise = (s, k) => s.slice(0, k) + Array.from(s.slice(k), () => abc[Math.random() * 64 | 0]).join('');
    const paint = f => { mark.textContent = noise(salt, Math.round(salt.length * f)); tail.textContent = noise(rest, Math.round(rest.length * f)); };
    if (calm) return paint(1);
    let step = 0;
    paint(0);
    scramble = setInterval(() => { paint(++step / 14); if (step >= 14) clearInterval(scramble); }, 35);
  }

  async function run(work) {
    if (!subtle) { note.textContent = 'This demo needs a secure (https) page to run.'; return; }
    lockBtn.disabled = unlockBtn.disabled = true;
    try { await work(); }
    catch (err) { note.textContent = 'Something went wrong in your browser. Try again.'; }
    lockBtn.disabled = false;
    unlockBtn.disabled = !locked;
  }

  $('lock-form').addEventListener('submit', e => {
    e.preventDefault();
    if (lockBtn.disabled) return;
    if (!msg.value.trim()) { note.textContent = 'Write a message first.'; msg.focus(); return; }
    if (!pass.value) { note.textContent = 'Add a password first.'; pass.focus(); return; }
    run(async () => {
      const salt = crypto.getRandomValues(new Uint8Array(SALT)), iv = crypto.getRandomValues(new Uint8Array(IV));
      const data = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, await key(pass.value, salt), new TextEncoder().encode(msg.value)));
      locked = { salt, iv, data };
      times++;
      const rest = new Uint8Array(IV + data.length);
      rest.set(iv); rest.set(data, IV);
      showCipher(b64(salt), b64(rest));
      note.textContent = times === 1
        ? 'Encrypted. The black part is the random salt. Encrypt again and the whole thing changes.'
        : 'New salt, new result. Change the password and try to decrypt it.';
    });
  });

  unlockBtn.addEventListener('click', () => run(async () => {
    try {
      const plain = await subtle.decrypt({ name: 'AES-GCM', iv: locked.iv }, await key(pass.value, locked.salt), locked.data);
      clearInterval(scramble);
      out.className = 'paper cipher open';
      out.textContent = new TextDecoder().decode(plain);
      note.textContent = 'Decrypted.';
    } catch (err) {
      note.textContent = 'Wrong password.';
    }
  }));
})();

/* ------------------------------------------------------------------
   DEMO 4: clean and tokenize a sentence
------------------------------------------------------------------- */
(function tokenizer() {
  const STOP = new Set(('a about above after again all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours out over own same she should so some such than that the their theirs them then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours').split(' '));
  const input = $('token-in'), out = $('token-out');
  function render() {
    out.textContent = '';
    const words = input.value.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}+#.'’-]*/gu) || [];
    for (const raw of words) {
      const word = raw.replace(/[.'’-]+$/, '');
      const el = document.createElement('span');
      el.textContent = word;
      if (STOP.has(word)) { el.className = 'stop'; el.setAttribute('aria-hidden', 'true'); }
      out.append(el);
    }
  }
  input.addEventListener('input', render);
  render();
})();

/* ------------------------------------------------------------------
   PROJECT ROWS, and the big bar that hides the rest of them
------------------------------------------------------------------- */
(function projects() {
  document.querySelectorAll('.project-head').forEach(head => head.addEventListener('click', () => {
    const open = head.closest('.project').classList.toggle('open');
    head.setAttribute('aria-expanded', String(open));
  }));

  const more = $('more'), bar = $('more-bar');
  const hidden = [...more.querySelectorAll('.project')];
  if (!hidden.length) return;
  hidden.forEach(p => { p.inert = true; });
  bar.hidden = false;
  bar.addEventListener('click', () => {
    if (bar.dataset.gone) return;
    bar.dataset.gone = 'yes';
    hidden.forEach(p => { p.inert = false; });
    hidden[0].querySelector('.project-head').focus({ preventScroll: true });
    if (calm || !bar.animate) { bar.remove(); return; }
    // One corner lets go, it swings, then drops off the page
    const fall = innerHeight * 1.3;
    const anim = bar.animate([
      { transform: 'rotate(0)', easing: 'cubic-bezier(.5,0,.8,.5)' },
      { transform: 'rotate(7deg)', offset: .28, easing: 'ease-in-out' },
      { transform: 'rotate(4.2deg)', offset: .42, easing: 'ease-in-out' },
      { transform: 'rotate(5.6deg)', offset: .54, easing: 'cubic-bezier(.6,0,.9,.5)' },
      { transform: `translateY(${fall}px) rotate(13deg)` },
    ], { duration: 1500, fill: 'forwards' });
    bar.style.pointerEvents = 'none';
    anim.onfinish = anim.oncancel = () => bar.remove();
  });
})();

/* ------------------------------------------------------------------
   BLACKOUT: roles slide in until the screen is black, then slide off
------------------------------------------------------------------- */
(function blackout() {
  if (calm) return;
  const box = $('blackout'), stage = $('stage'), rows = [...stage.children];
  const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  let queued = false;
  function paint() {
    queued = false;
    const r = box.getBoundingClientRect(), vh = stage.offsetHeight;
    if (r.top > vh || r.bottom < 0) return;
    const q = -r.top / vh;                       // screens scrolled since the stage pinned
    stage.classList.toggle('gone', q > .8);
    rows.forEach((row, i) => {
      const enter = ease((q + .55 - i * .16) / .72);
      const leave = ease((q - .92 - i * .06) / .38);
      const side = i % 2 ? 1 : -1;
      row.style.transform = `translateX(${(side * 101 * (1 - enter) - side * 101 * leave).toFixed(2)}%)`;
    });
  }
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
  box.classList.add('live');
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', ask);
  paint();
})();

/* ------------------------------------------------------------------
   CURTAINS: strips of the next section's colour slide in from both sides.
   Two of them are painted by little F1 cars that cross in the middle.
------------------------------------------------------------------- */
// Seen from above, nose to the right. The colours come from style.css.
const F1_CAR = `<svg viewBox="0 0 324 120">
  <path class="carbon" d="M224 49 207 17Q204 11 196 11H112Q104 11 98 17L80 38 50 45V75L80 82 98 103Q104 109 112 109H196Q204 109 207 103L224 71Z"/>
  <path class="arm" d="M232 50 253 16M247 51 259 16M270 53 264 16M232 70 253 104M247 69 259 104M270 67 264 104M76 50 54 22M60 52 48 22M34 54 42 22M76 70 54 98M60 68 48 98M34 66 42 98"/>
  <g class="carbon"><rect x="237" y="0" width="43" height="19" rx="6"/><rect x="237" y="101" width="43" height="19" rx="6"/><rect x="26" y="0" width="46" height="25" rx="7"/><rect x="26" y="95" width="46" height="25" rx="7"/></g>
  <path class="mark" d="M244 4.5H273M244 14.5H273M244 105.5H273M244 115.5H273M34 5H64M34 20H64M34 100H64M34 115H64"/>
  <path class="rear" d="M4 28H23V92H4Z"/><path class="slot" d="M11 30V90M17 30V90"/>
  <path class="carbon" d="M0 24H31V29H0ZM0 91H31V96H0Z"/>
  <path class="wing" d="M283 6H292Q308 9 314 34L320 60 314 86Q308 111 292 114H283Q294 96 296 78L298 60 296 42Q294 24 283 6Z"/><path class="slot" d="M291 9Q303 24 306 46M291 111Q303 96 306 74"/>
  <path class="carbon" d="M276 2H307V7H276ZM276 113H307V118H276Z"/>
  <path class="body" d="M319 60Q319 55 311 54.5L270 49C250 47 234 46 222 45L206 42 203 27Q202 22 196 22H166C142 23 130 33 112 40 98 46 80 50 36 53V67C80 70 98 74 112 80 130 87 142 97 166 98H196Q202 98 203 93L206 78 222 75C234 74 250 73 270 71L311 65.5Q319 65 319 60Z"/>
  <path class="trim" d="M197 27H168C150 28 139 34 126 40L160 36 199 38ZM197 93H168C150 92 139 86 126 80L160 84 199 82ZM309 57.5 238 54V66L309 62.5Z"/>
  <path class="carbon" d="M200 30H207V41H200ZM200 79H207V90H200ZM206 31H212V38H206ZM206 82H212V89H206Z"/>
  <path class="carbon" d="M172 48C150 46 112 52 44 57V63C112 68 150 74 172 72Z"/>
  <text x="120" y="66.5" text-anchor="middle">UN</text>
  <path class="carbon" d="M217 60C217 51 206 47 191 47 176 47 166 52 166 60 166 68 176 73 191 73 206 73 217 69 217 60Z"/>
  <circle class="helmet" cx="184" cy="60" r="9.5"/><path class="visor" d="M189.5 53Q194.5 60 189.5 67"/>
  <path class="halo" d="M168 49.5C190 43.5 213 49 215 60 213 71 190 76.5 168 70.5M215 60H226"/>
</svg>`;

if (!calm) document.querySelectorAll('.curtain').forEach(curtain => {
  const strips = [...curtain.querySelectorAll('i')], now = strips.map(() => 0);
  const toWine = curtain.classList.contains('to-wine'), rubberDark = toWine ? .42 : .26;
  const sparkColors = toWine ? ['#ffffff', '#c9deef'] : ['#5e1224', '#0d0507'];
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  curtain.append(canvas);
  curtain.classList.add('live');
  // Second strip comes from the right, third from the left, so the cars pass side by side
  const cars = [{ lane: 1, dir: -1, name: 'f1-black' }, { lane: 2, dir: 1, name: 'f1-paint' }].map(c => {
    const el = document.createElement('div');
    el.className = 'f1 ' + c.name;
    el.innerHTML = F1_CAR;
    curtain.append(el);
    return { ...c, el, edge: 0, far: 0, back: false, spin: 0, x: 0 };
  });
  const order = [0, 1.5, 1.5, 3, 4];                      // when each strip starts. Both cars go together and meet in the middle
  let W, H, lane, long, flare, from, to, sparks = [], running = false, resized = false, last = 0, side = 0;

  function measure() {
    W = curtain.clientWidth; H = curtain.clientHeight; lane = H / strips.length;
    long = Math.min(lane * .8 * 2.7, W * .36);            // car length
    from = -(long + 40);                                  // strip edge before it starts, car fully hidden
    to = strips[0].offsetLeft + strips[0].offsetWidth;    // and when it is done, car gone again
    flare = clamp(innerWidth * .06, 38, 110);             // same as --flare in style.css
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cars.forEach(c => { c.el.style.width = long + 'px'; c.edge = c.far = from + (to - from) * now[c.lane]; });
  }

  const goal = (top, i) => {
    const p = clamp((innerHeight * .94 - top - order[i] * lane) / (innerHeight * .7), 0, 1);
    return p * p * (3 - 2 * p);
  };
  const spark = (x, y, vx, vy) => sparks.push({ x, y, vx, vy, w: 5 + Math.random() * 13, h: 2 + Math.random() * 1.6, life: 1, fade: .03 + Math.random() * .04, color: sparkColors[Math.random() * 2 | 0] });

  function frame(t) {
    const r = curtain.getBoundingClientRect(), seen = r.top < innerHeight + 40 && r.bottom > -40;
    const goals = strips.map((_, i) => goal(r.top, i));
    if (!seen && !resized && goals.every((g, i) => g === now[i])) { running = false; return; }
    resized = false;
    const dt = clamp((t - last) / 16.67, .2, 3);
    last = t;
    const ease = seen ? 1 - .86 ** dt : 1;                // out of sight it jumps straight to the end state
    let busy = false;

    strips.forEach((strip, i) => {
      now[i] += (goals[i] - now[i]) * ease;
      if (Math.abs(goals[i] - now[i]) < .0004) now[i] = goals[i]; else busy = true;
      const edge = from + (to - from) * now[i];
      strip.style.transform = `translateX(${((i % 2 ? -1 : 1) * (edge - to)).toFixed(1)}px)`;
    });

    ctx.clearRect(0, 0, W, H);
    let fastest = 0;
    for (const c of cars) {
      const q = now[c.lane], edge = from + (to - from) * q, v = (edge - c.edge) / dt, speed = Math.abs(v);
      c.edge = edge;
      // Off screen it lines up facing in. Scroll back on screen and it does a quick 180.
      if (q < .002 || q > .998) { c.back = q > .5; c.spin = c.back ? 1 : 0; c.far = edge; }
      c.far = c.back ? Math.min(c.far, edge) : Math.max(c.far, edge);
      if (Math.abs(edge - c.far) > 60) { c.back = !c.back; c.far = edge; }
      const facing = c.back ? 1 : 0;
      c.spin += (facing - c.spin) * (1 - .84 ** dt);
      const spinning = Math.abs(facing - c.spin) > .004;
      if (spinning) busy = true; else c.spin = facing;

      const mid = edge + long * .37, y = (c.lane + .5) * lane + Math.sin(t * .09) * Math.min(1, speed / 25) * .8;
      c.x = c.dir > 0 ? mid : W - mid;
      c.el.style.transform = `translate(${c.x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) rotate(${((c.dir > 0 ? 0 : 180) + c.spin * 180).toFixed(1)}deg)`;

      c.el.classList.toggle('left', (c.dir > 0) === (c.spin > .5)); // keeps the initials the right way up

      // Rubber on the road behind the rear tyres
      const x0 = c.x - c.dir * long * .4, x1 = x0 - c.dir * W * .34, tyre = long * .147;
      const rubber = ctx.createLinearGradient(x0, 0, x1, 0);
      rubber.addColorStop(0, 'rgba(13,5,7,0)');
      rubber.addColorStop(Math.min(.9, flare / (W * .34)), `rgba(13,5,7,${(rubberDark * clamp((1 - q) * 7, 0, 1)).toFixed(3)})`);
      rubber.addColorStop(1, 'rgba(13,5,7,0)');
      ctx.fillStyle = rubber;
      for (const off of [-1, 1]) ctx.fillRect(Math.min(x0, x1), y + off * tyre - long * .03, Math.abs(x1 - x0), long * .06);

      const shown = c.x > -long / 2 && c.x < W + long / 2, heading = c.dir * (c.back ? -1 : 1);
      if (seen && shown) {
        fastest = Math.max(fastest, speed);
        for (let n = speed > 6 ? Math.min(4, speed / 12) : 0; n > 0; n--) spark(c.x - heading * long * .46, y + (Math.random() - .5) * long * .22, -heading * (1 + Math.random() * 6) + v * c.dir * .25, (Math.random() - .5) * 3.6);
        if (spinning && Math.abs(facing - c.spin) > .12) spark(c.x, y, (Math.random() - .5) * 14, (Math.random() - .5) * 14);
      }
    }

    // The moment they pass each other
    const passed = Math.sign(cars[0].x - cars[1].x);
    if (side && passed && passed !== side && fastest > 3) for (let n = 0; n < 34; n++) spark((cars[0].x + cars[1].x) / 2, lane * 2, (Math.random() - .5) * 26, (Math.random() - .5) * 7);
    if (passed) side = passed;

    sparks = sparks.filter(s => s.life > 0);
    for (const s of sparks) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= .95 ** dt; s.vy *= .95 ** dt; s.life -= s.fade * dt;
      ctx.globalAlpha = clamp(s.life * 1.6, 0, 1);
      ctx.fillStyle = s.color;
      ctx.fillRect(s.x - s.w / 2, s.y - s.h / 2, s.w, s.h);
    }
    ctx.globalAlpha = 1;

    if (busy || sparks.length) requestAnimationFrame(frame); else running = false;
  }

  const ask = () => { if (!running) { running = true; last = performance.now() - 16; requestAnimationFrame(frame); } };
  measure();
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', () => { measure(); resized = true; ask(); });
  ask();
});

/* ------------------------------------------------------------------
   PAGE: menu, active link, heading wipes, copy email
------------------------------------------------------------------- */
const menu = $('menu'), burger = $('burger');
function closeMenu() {
  menu.classList.remove('open');
  burger.setAttribute('aria-expanded', 'false');
  burger.textContent = 'Menu';
}
burger.addEventListener('click', () => {
  const open = menu.classList.toggle('open');
  burger.setAttribute('aria-expanded', String(open));
  burger.textContent = open ? 'Close' : 'Menu';
});
menu.addEventListener('click', e => { if (e.target.closest('a')) closeMenu(); });
document.addEventListener('click', e => { if (!$('nav').contains(e.target)) closeMenu(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && menu.classList.contains('open')) { closeMenu(); burger.focus(); }
});

const solid = () => $('nav').classList.toggle('solid', scrollY > 30 || menu.classList.contains('open'));
addEventListener('scroll', solid, { passive: true });
new MutationObserver(solid).observe(menu, { attributes: true, attributeFilter: ['class'] });
solid();

const links = [...menu.querySelectorAll('a')];
if (canObserve) {
  const active = new IntersectionObserver(es => es.forEach(e => {
    const link = links.find(a => a.hash === '#' + e.target.id);
    if (!link) return;
    if (e.isIntersecting) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current');
  }), { rootMargin: '-45% 0px -54% 0px' });
  document.querySelectorAll('main > section').forEach(s => active.observe(s));

  const wipes = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('seen'); wipes.unobserve(e.target); }
  }), { threshold: .5 });
  document.querySelectorAll('.wipe').forEach(h => wipes.observe(h));
} else {
  document.querySelectorAll('.wipe').forEach(h => h.classList.add('seen'));
}

const copy = $('copy-email');
let copyTimer;
copy.addEventListener('click', async () => {
  const email = copy.dataset.email;
  let ok = false;
  try { await navigator.clipboard.writeText(email); ok = true; } catch (err) { /* blocked or insecure page */ }
  copy.textContent = ok ? 'Copied' : email;
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { copy.textContent = 'Copy email'; }, ok ? 1800 : 8000);
});
})();
