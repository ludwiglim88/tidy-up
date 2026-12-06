/* Tidy Up — web edition. Plain JS, no build step, no external libraries.
   Port of the native macOS SpriteKit game (Levels/Layout/GameScene/Packs/Store).
   Single <canvas>, rAF loop with delta time, cached layers, pooled particles. */
'use strict';

// ---------------------------------------------------------------------------
// Palette & fonts
// ---------------------------------------------------------------------------
const C = {
  outline: '#5b3a2e', cream: '#fff4e0', butter: '#ffe08a', peach: '#ffb38a', coral: '#ff7b7b',
  pink: '#ffa6c9', mint: '#8fe3c0', sky: '#8fd3ff', lilac: '#c7a6ff', cocoa: '#8a5a44',
  grey: '#c9c3cf', gold: '#ffc93c', white: '#ffffff', green: '#3f9e78', bar: '#ffda8f'
};
const FONT = '"ui-rounded", "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", system-ui, -apple-system, "Segoe UI", sans-serif';

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------
const CATALOG = [
  ['plushies', 'Plushies', ['teddy_bear', 'panda_plush', 'bunny_plush']],
  ['books', 'Books', ['book_blue', 'book_green', 'storybook_open']],
  ['hair_accessories', 'Hair Clips', ['hair_bow', 'hair_clip', 'scrunchie']],
  ['toys', 'Toys', ['toy_car', 'rubber_duck', 'toy_robot']],
  ['balls', 'Balls', ['beach_ball', 'star_ball', 'tennis_ball']],
  ['drinks', 'Drinks', ['water_bottle', 'juice_box', 'milk_carton']],
  ['snacks', 'Snacks', ['donut', 'cupcake', 'cookie']],
  ['stationery', 'Stationery', ['pencil_cup', 'scissors', 'crayon']],
  ['shoes', 'Shoes', ['sneaker', 'slipper', 'rain_boot']],
  ['clothes', 'Clothes', ['sock', 't_shirt', 'beanie']],
  ['gadgets', 'Gadgets', ['remote_control', 'headphones', 'game_controller']],
  ['decor', 'Decor', ['potted_plant', 'picture_frame', 'candle']]
].map(a => ({ id: a[0], label: a[1], variants: a[2] }));
const CAT_BY_ID = {};
const CAT_OF_OBJECT = {};
const ALL_OBJECTS = [];
for (const c of CATALOG) {
  CAT_BY_ID[c.id] = c;
  for (const v of c.variants) { CAT_OF_OBJECT[v] = c.id; ALL_OBJECTS.push(v); }
}
const catLabel = id => (CAT_BY_ID[id] ? CAT_BY_ID[id].label : id);
const iconObject = id => (CAT_BY_ID[id] ? CAT_BY_ID[id].variants[0] : id);

// ---------------------------------------------------------------------------
// SplitMix64 (exact port of SeededRNG) using 32-bit halves — no BigInt in the
// hot path. Matches Swift's shuffle (Fisher–Yates, Lemire bounded ints).
// ---------------------------------------------------------------------------
let MUL_HI = 0, MUL_LO = 0;
// (ah:al) * (bh:bl) mod 2^64 -> MUL_HI:MUL_LO
function mul64(ah, al, bh, bl) {
  const a0 = al & 0xffff, a1 = al >>> 16, b0 = bl & 0xffff, b1 = bl >>> 16;
  const p00 = a0 * b0, p01 = a0 * b1, p10 = a1 * b0, p11 = a1 * b1;
  const mid = (p00 >>> 16) + (p01 & 0xffff) + (p10 & 0xffff);
  MUL_LO = (((mid & 0xffff) << 16) | (p00 & 0xffff)) >>> 0;
  const carry = Math.floor(mid / 65536) + Math.floor(p01 / 65536) + Math.floor(p10 / 65536) + p11;
  MUL_HI = (carry + Math.imul(ah, bl) + Math.imul(al, bh)) >>> 0;
}
// full 32x32 -> 64 product of unsigned a, b -> MUL_HI:MUL_LO
function mul32full(a, b) {
  const a0 = a & 0xffff, a1 = a >>> 16, b0 = b & 0xffff, b1 = b >>> 16;
  const p00 = a0 * b0, p01 = a0 * b1, p10 = a1 * b0, p11 = a1 * b1;
  const mid = (p00 >>> 16) + (p01 & 0xffff) + (p10 & 0xffff);
  MUL_LO = (((mid & 0xffff) << 16) | (p00 & 0xffff)) >>> 0;
  MUL_HI = (Math.floor(mid / 65536) + Math.floor(p01 / 65536) + Math.floor(p10 / 65536) + p11) >>> 0;
}
const GOLD_HI = 0x9E3779B9, GOLD_LO = 0x7F4A7C15;

class SeededRNG {
  // seed given as a non-negative Number < 2^53
  constructor(seed, hi, lo) {
    if (hi !== undefined) { this.hi = hi >>> 0; this.lo = lo >>> 0; return; }
    const sHi = Math.floor(seed / 4294967296) >>> 0, sLo = (seed % 4294967296) >>> 0;
    this.hi = (sHi ^ GOLD_HI) >>> 0;
    this.lo = (sLo ^ GOLD_LO) >>> 0;
  }
  clone() { return new SeededRNG(0, this.hi, this.lo); }
  // returns hi in this.rh and lo in this.rl
  next() {
    // state += golden (mod 2^64)
    const lo = this.lo + GOLD_LO;
    this.lo = lo >>> 0;
    this.hi = (this.hi + GOLD_HI + (lo > 0xffffffff ? 1 : 0)) >>> 0;
    let zh = this.hi, zl = this.lo;
    // z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9
    let xl = (zl ^ ((zl >>> 30) | (zh << 2))) >>> 0, xh = (zh ^ (zh >>> 30)) >>> 0;
    mul64(xh, xl, 0xBF58476D, 0x1CE4E5B9); zh = MUL_HI; zl = MUL_LO;
    // z = (z ^ (z >> 27)) * 0x94D049BB133111EB
    xl = (zl ^ ((zl >>> 27) | (zh << 5))) >>> 0; xh = (zh ^ (zh >>> 27)) >>> 0;
    mul64(xh, xl, 0x94D049BB, 0x133111EB); zh = MUL_HI; zl = MUL_LO;
    // z ^ (z >> 31)
    this.rl = (zl ^ ((zl >>> 31) | (zh << 1))) >>> 0;
    this.rh = (zh ^ (zh >>> 31)) >>> 0;
  }
  unit() {
    this.next();
    return (this.rh * 2097152 + (this.rl >>> 11)) * (1.0 / 9007199254740992.0);
  }
  range(a, b) { return a + (b - a) * this.unit(); }
  // Swift: generator.next(upperBound:) (Lemire nearly-divisionless), upper < 2^32
  bounded(upper) {
    this.next();
    let m = this._mulUpper(upper);
    if (this._lowHi === 0 && this._lowLo < upper) {
      const t = Number((18446744073709551616n - BigInt(upper)) % BigInt(upper));
      while (this._lowHi === 0 && this._lowLo < t) { this.next(); m = this._mulUpper(upper); }
    }
    return m;
  }
  _mulUpper(u) {
    mul32full(this.rl, u); const Ll = MUL_LO, Lh = MUL_HI;
    mul32full(this.rh, u); const Hl = MUL_LO, Hh = MUL_HI;
    const s = Hl + Lh;
    this._lowLo = Ll; this._lowHi = s >>> 0;
    return Hh + (s > 0xffffffff ? 1 : 0);
  }
}
function swiftShuffle(arr, rng) {
  let amount = arr.length;
  if (amount <= 1) return arr;
  let cur = 0;
  while (amount > 1) {
    const r = rng.bounded(amount);
    amount -= 1;
    const j = cur + r;
    const t = arr[cur]; arr[cur] = arr[j]; arr[j] = t;
    cur += 1;
  }
  return arr;
}
const shuffled = (arr, rng) => swiftShuffle(arr.slice(), rng);

// ---------------------------------------------------------------------------
// Level tuning & generator (exact port of Levels.swift)
// ---------------------------------------------------------------------------
const Tuning = {
  maxLevel: 100, baseBoxes: 4, extraBoxEvery: 8, maxBoxes: 10,
  itemsPerBox(n) { return n <= 5 ? 4 : n <= 20 ? 5 : n <= 50 ? 6 : 7; },
  clutterRatioStart: 2.5, clutterRatioEnd: 3.2,
  minimumPile(n) { return Math.min(170, 70 + n); },
  pileCap: 200,
  spriteSizeMax: 112, spriteSizeMin: 88, spriteSizePileSmall: 70, spriteSizePileLarge: 200,
  secondsPerItemStart: 4.0, secondsPerItemEnd: 2.6, timeBonus: 15, timeMin: 60, timeMax: 240,
  bigMessEvery: 10, bigMessClutterBonus: 0.15, bigMessTimeBonus: 0.15, bigMessReward: 3, normalReward: 1,
  failuresBeforeHelp: 3, helpTimeBonus: 0.20, helpClutterCut: 0.20,
  t(n) { const c = Math.min(Math.max(n, 1), 100); return (c - 1) / 99; },
  lerp(a, b, t) { return a + (b - a) * Math.min(1, Math.max(0, t)); },
  boxCount(n) { return Math.min(10, 4 + Math.floor((n - 1) / 8)); },
  isBigMess(n) { return n % 10 === 0; }
};
const ROOMS = ['bedroom', 'kitchen', 'living_room'];
const ROOM_TITLES = ['Cozy Bedroom', 'Kitchen', 'Living Room'];
const PREFERRED = [
  ['plushies', 'books', 'toys', 'balls', 'hair_accessories', 'clothes', 'shoes'],
  ['drinks', 'snacks', 'decor', 'gadgets', 'stationery', 'toys'],
  ['gadgets', 'books', 'decor', 'shoes', 'balls', 'plushies', 'snacks', 'clothes']
];
const roomIndex = n => (Math.max(1, n) - 1) % 3;
const swiftRound = v => (v < 0 ? -Math.round(-v) : Math.round(v)); // .toNearestOrAwayFromZero

function makeLevel(number, easier) {
  const n = Math.min(Math.max(1, number), Tuning.maxLevel);
  const seed = n * 0x10000000001B3 + 0xC0FFEE; // exact (< 2^53)
  const rng = new SeededRNG(seed);
  const ri = roomIndex(n);
  const bigMess = Tuning.isBigMess(n);
  const boxCount = Tuning.boxCount(n);
  const target = Tuning.itemsPerBox(n);

  let queue = [];
  if (n === 1) {
    const starters = shuffled(['plushies', 'books', 'toys', 'balls'], rng);
    queue = starters.slice(0, boxCount);
  } else {
    const pref = shuffled(PREFERRED[ri], rng);
    const rest = CATALOG.map(c => c.id).filter(id => pref.indexOf(id) < 0);
    swiftShuffle(rest, rng);
    for (const id of pref.concat(rest)) {
      if (queue.length >= boxCount) break;
      if (queue.indexOf(id) < 0) queue.push(id);
    }
    swiftShuffle(queue, rng);
  }

  const pile = [];
  for (const cat of queue) {
    const c = CAT_BY_ID[cat];
    const variants = shuffled(c.variants, rng);
    for (let i = 0; i < target; i++) pile.push(variants[i % variants.length]);
  }
  const goal = pile.length;

  let ratio = Tuning.lerp(Tuning.clutterRatioStart, Tuning.clutterRatioEnd, Tuning.t(n));
  if (bigMess) ratio *= (1.0 + Tuning.bigMessClutterBonus);
  let clutter = swiftRound(goal * ratio);
  clutter = Math.max(clutter, Tuning.minimumPile(n) - goal);
  if (bigMess) clutter = Math.max(clutter, swiftRound((Tuning.minimumPile(n) - goal) * (1.0 + Tuning.bigMessClutterBonus)));
  if (easier) clutter = swiftRound(clutter * (1.0 - Tuning.helpClutterCut));
  clutter = Math.max(0, Math.min(clutter, Tuning.pileCap - goal));

  const clutterVariants = [];
  for (const c of CATALOG) if (queue.indexOf(c.id) < 0) for (const v of c.variants) clutterVariants.push(v);
  if (clutterVariants.length && clutter > 0) {
    let bag = [];
    for (let i = 0; i < clutter; i++) {
      if (bag.length === 0) bag = shuffled(clutterVariants, rng);
      pile.push(bag.pop());
    }
  }
  swiftShuffle(pile, rng);

  const sizeT = (pile.length - Tuning.spriteSizePileSmall) / (Tuning.spriteSizePileLarge - Tuning.spriteSizePileSmall);
  const size = Tuning.lerp(Tuning.spriteSizeMax, Tuning.spriteSizeMin, sizeT);

  const perItem = Tuning.lerp(Tuning.secondsPerItemStart, Tuning.secondsPerItemEnd, Tuning.t(n));
  let time = goal * perItem + Tuning.timeBonus;
  time = Math.min(Tuning.timeMax, Math.max(Tuning.timeMin, time));
  if (bigMess) time *= (1.0 + Tuning.bigMessTimeBonus);
  if (easier) time *= (1.0 + Tuning.helpTimeBonus);
  const maxTime = Tuning.timeMax * (bigMess ? 1 + Tuning.bigMessTimeBonus : 1) * (easier ? 1 + Tuning.helpTimeBonus : 1);
  time = Math.min(maxTime, Math.max(Tuning.timeMin, swiftRound(time)));

  return {
    number: n, room: ROOMS[ri], roomTitle: ROOM_TITLES[ri], queue, target, timeLimit: time,
    pileObjects: pile, objectSize: size, isBigMess: bigMess, isEasier: !!easier,
    rewardCount: bigMess ? Tuning.bigMessReward : Tuning.normalReward, seed
  };
}

// ---------------------------------------------------------------------------
// Pile layout (port of PileLayout). Works in y-up "scene" coordinates exactly
// like Swift, the caller flips to canvas y-down.
// ---------------------------------------------------------------------------
const PILE = {
  shapeAreaFactor: 3.53, cellFactor: 0.66, minScale: 0.55, maxRotation: 25 * Math.PI / 180,
  lowClutterFraction: 0.40, goalZBias: 0.45, clusterRadius: 40, clusterMaxNeighbours: 2,
  goalCoverFraction: 0.42, candidatesMin: 24, candidatesMax: 90, zBase: 10
};
// region: {cx, cy (y-up), rx, ry}; returns arrays px, py (y-up), rot (SpriteKit ccw), z
function pileLayout(isGoal, sizes, rng, region) {
  const n = isGoal.length;
  const out = { x: new Float64Array(n), y: new Float64Array(n), rot: new Float64Array(n), z: new Float64Array(n) };
  if (n === 0) return out;
  const clutterIdx = [], goalIdx = [];
  for (let i = 0; i < n; i++) (isGoal[i] ? goalIdx : clutterIdx).push(i);
  swiftShuffle(clutterIdx, rng);
  const lowCount = Math.min(clutterIdx.length, Math.trunc(n * PILE.lowClutterFraction));
  const order = clutterIdx.slice(0, lowCount);
  const upper = clutterIdx.slice(lowCount).concat(goalIdx);
  const keyed = [];
  for (const idx of upper) {
    const bias = isGoal[idx] ? PILE.goalZBias : 0.0;
    keyed.push({ index: idx, key: rng.unit() + bias });
  }
  keyed.sort((a, b) => a.key - b.key);
  for (const e of keyed) order.push(e.index);

  let total = 0;
  for (const s of sizes) total += s;
  const avg = total / n;
  const cell = avg * PILE.cellFactor;
  const needed = n * cell * cell;
  const maxArea = PILE.shapeAreaFactor * region.rx * region.ry;
  let scale = Math.sqrt(needed / maxArea);
  scale = Math.min(1.0, Math.max(PILE.minScale, scale));
  const rx = region.rx * scale, ry = region.ry * scale;
  const cx = region.cx, cy = region.cy;

  const placedX = new Float64Array(n), placedY = new Float64Array(n);
  let placedN = 0;
  const goalX = new Float64Array(n), goalY = new Float64Array(n);
  let goalN = 0;
  const clusterR2 = PILE.clusterRadius * PILE.clusterRadius;

  for (let rank = 0; rank < order.length; rank++) {
    const idx = order[rank];
    const cover = sizes[idx] * PILE.goalCoverFraction;
    const cover2 = cover * cover;
    let bestX = cx, bestY = cy, bestScore = -1, found = false;
    let fbX = cx, fbY = cy, fbScore = -1;
    let tries = 0;
    while (tries < PILE.candidatesMax) {
      if (found && tries >= PILE.candidatesMin) break;
      tries += 1;
      // samplePoint
      let px = cx, py = cy;
      for (let k = 0; k < 24; k++) {
        const x = rng.range(-1.0, 1.0);
        const y = rng.range(-1.0, 1.0);
        const ax = Math.abs(x), ay = Math.abs(y);
        if (ax * ax * ax + ay * ay * ay <= 1.0) { px = cx + x * rx; py = cy + y * ry; break; }
      }
      let minD2 = Number.MAX_VALUE;
      let close = 0;
      for (let j = 0; j < placedN; j++) {
        const dx = placedX[j] - px, dy = placedY[j] - py;
        const plain = dx * dx + dy * dy;
        if (plain < clusterR2) close += 1;
        const weighted = dx * dx + dy * dy * 1.3;
        if (weighted < minD2) minD2 = weighted;
      }
      let ok = close <= PILE.clusterMaxNeighbours;
      if (ok) {
        for (let j = 0; j < goalN; j++) {
          const dx = goalX[j] - px, dy = goalY[j] - py;
          if (dx * dx + dy * dy < cover2) { ok = false; break; }
        }
      }
      if (ok && minD2 > bestScore) { bestScore = minD2; bestX = px; bestY = py; found = true; }
      if (minD2 > fbScore) { fbScore = minD2; fbX = px; fbY = py; }
    }
    const posX = found ? bestX : fbX, posY = found ? bestY : fbY;
    placedX[placedN] = posX; placedY[placedN] = posY; placedN++;
    if (isGoal[idx]) { goalX[goalN] = posX; goalY[goalN] = posY; goalN++; }
    out.x[idx] = posX; out.y[idx] = posY;
    out.rot[idx] = rng.range(-1.0, 1.0) * PILE.maxRotation;
    out.z[idx] = PILE.zBase + rank * 2;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Persistence (localStorage with in-memory fallback)
// ---------------------------------------------------------------------------
const BOOSTERS = [
  { key: 'hint', title: 'Hint', tex: 'booster_hint', start: 2 },
  { key: 'magnet', title: 'Magnet', tex: 'booster_magnet', start: 2 },
  { key: 'shuffle', title: 'Shuffle', tex: 'booster_shuffle', start: 2 },
  { key: 'undo', title: 'Undo', tex: 'booster_undo', start: 2 },
  { key: 'extra_slot', title: 'Extra Slot', tex: 'booster_extra_slot', start: 3 }
];
const B_HINT = 0, B_MAGNET = 1, B_SHUFFLE = 2, B_UNDO = 3, B_EXTRA = 4;

const Store = (() => {
  const mem = Object.create(null);
  let ls = null;
  try {
    ls = window.localStorage;
    ls.setItem('tidyup.__probe', '1'); ls.removeItem('tidyup.__probe');
  } catch (e) { ls = null; }
  const P = 'tidyup.';
  function raw(k) {
    if (ls) { try { const v = ls.getItem(P + k); if (v !== null) return v; } catch (e) { /* ignore */ } }
    return k in mem ? mem[k] : null;
  }
  function put(k, v) { mem[k] = String(v); if (ls) { try { ls.setItem(P + k, String(v)); } catch (e) { /* quota / private mode */ } } }
  function del(k) { delete mem[k]; if (ls) { try { ls.removeItem(P + k); } catch (e) { /* ignore */ } } }
  function int(k, d) { const v = raw(k); if (v === null) return d; const n = parseInt(v, 10); return isFinite(n) ? n : d; }
  const clampLvl = v => Math.min(Tuning.maxLevel, Math.max(1, v));
  return {
    get unlockedLevel() { return clampLvl(int('unlockedLevel', 1)); },
    set unlockedLevel(v) { put('unlockedLevel', clampLvl(v)); },
    stars(n) { return int('stars.' + n, 0); },
    recordStars(s, n) { if (s > this.stars(n)) put('stars.' + n, s); },
    failures(n) { return int('fails.' + n, 0); },
    setFailures(v, n) { put('fails.' + n, Math.max(0, v)); },
    boosters(i) { const v = raw('booster.' + BOOSTERS[i].key); if (v === null) return BOOSTERS[i].start; return Math.max(0, parseInt(v, 10) || 0); },
    setBoosters(i, v) { put('booster.' + BOOSTERS[i].key, Math.max(0, Math.min(9999, v))); },
    addBoosters(i, a) { this.setBoosters(i, this.boosters(i) + a); },
    get packs() { return Math.max(0, int('packs', 0)); },
    set packs(v) { put('packs', Math.max(0, Math.min(9999, v))); },
    get soundOn() { const v = raw('soundOn'); return v === null ? true : v === 'true'; },
    set soundOn(b) { put('soundOn', !!b); },
    get idleHintsOn() { const v = raw('idleHints'); return v === null ? true : v === 'true'; },
    set idleHintsOn(b) { put('idleHints', !!b); },
    resetProgress() {
      del('unlockedLevel');
      for (let l = 1; l <= Tuning.maxLevel; l++) { del('stars.' + l); del('fails.' + l); }
      for (const b of BOOSTERS) del('booster.' + b.key);
      del('packs');
    }
  };
})();

function rollPack() {
  const res = [];
  for (let i = 0; i < 3; i++) res.push(Math.random() < 0.30 ? B_EXTRA : Math.floor(Math.random() * 4));
  return res;
}

// ---------------------------------------------------------------------------
// Audio: tiny Web Audio synth, unlocked on the first gesture (iOS)
// ---------------------------------------------------------------------------
const Sound = {
  ctx: null, out: null, noise: null, voices: 0,
  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.out = this.ctx.createGain();
        this.out.gain.value = 0.55;
        // gentle compressor keeps overlapping pops from clipping
        const comp = this.ctx.createDynamicsCompressor();
        this.out.connect(comp); comp.connect(this.ctx.destination);
        const len = Math.floor(this.ctx.sampleRate * 0.5);
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state !== 'running') this.ctx.resume();
      // play a silent buffer inside the gesture (old iOS needs this)
      const b = this.ctx.createBufferSource();
      b.buffer = this.ctx.createBuffer(1, 1, 22050);
      b.connect(this.ctx.destination); b.start(0);
    } catch (e) { /* audio unavailable */ }
  },
  suspend() { try { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); } catch (e) { /* ignore */ } },
  resume() { try { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); } catch (e) { /* ignore */ } },
  tone(f0, f1, dur, type, vol, delay) {
    const c = this.ctx, t = c.currentTime + (delay || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.out);
    o.start(t); o.stop(t + dur + 0.02);
    this.voices++;
    o.onended = () => { this.voices--; };
  },
  hiss(dur, f0, f1, vol, delay) {
    const c = this.ctx, t = c.currentTime + (delay || 0);
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.out);
    s.start(t); s.stop(t + dur + 0.02);
    this.voices++;
    s.onended = () => { this.voices--; };
  },
  play(name) {
    if (!this.ctx || this.ctx.state !== 'running' || !Store.soundOn || this.voices > 24) return;
    switch (name) {
      case 'tap': this.tone(900, 1300, 0.06, 'sine', 0.16); break;
      case 'pop': this.tone(420, 880, 0.09, 'sine', 0.32); this.tone(1320, 1760, 0.05, 'triangle', 0.06, 0.02); break;
      case 'drop': this.tone(520, 300, 0.09, 'sine', 0.22); break;
      case 'boxDone': {
        const notes = [1046.5, 1318.5, 1568, 2093];
        for (let i = 0; i < notes.length; i++) this.tone(notes[i], notes[i], 0.35, 'triangle', 0.14, i * 0.06);
        this.tone(2093, 2093, 0.5, 'sine', 0.05, 0.24);
        break;
      }
      case 'warning': this.tone(660, 620, 0.09, 'square', 0.05); this.tone(660, 620, 0.09, 'square', 0.05, 0.13); break;
      case 'fail': this.tone(392, 196, 0.55, 'triangle', 0.25); this.tone(294, 147, 0.6, 'sine', 0.12, 0.08); break;
      case 'win': {
        const seq = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        for (let i = 0; i < seq.length; i++) this.tone(seq[i], seq[i], 0.28, 'triangle', 0.18, i * 0.09);
        this.tone(1046.5, 1046.5, 0.8, 'sine', 0.1, 0.5); this.tone(1318.5, 1318.5, 0.8, 'sine', 0.08, 0.5);
        this.tone(1568, 1568, 0.8, 'sine', 0.07, 0.5);
        break;
      }
      case 'whoosh': this.hiss(0.32, 400, 2400, 0.22); break;
      case 'star': this.tone(1568, 2349, 0.16, 'sine', 0.14); this.tone(2637, 2637, 0.22, 'sine', 0.05, 0.05); break;
      default: break;
    }
  }
};

// ---------------------------------------------------------------------------
// Easing
// ---------------------------------------------------------------------------
const E = {
  linear: t => t,
  inQuad: t => t * t,
  outQuad: t => t * (2 - t),
  inOut: t => 0.5 - 0.5 * Math.cos(Math.PI * t),           // SpriteKit-like easeInEaseOut
  outCubic: t => { const u = 1 - t; return 1 - u * u * u; },
  inCubic: t => t * t * t,
  inOutCubic: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: t => { const c1 = 1.70158, c3 = c1 + 1, u = t - 1; return 1 + c3 * u * u * u + c1 * u * u; }
};
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + (b - a) * Math.random();
function shortestAngle(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return from + d;
}
// "pop" counter bump: 1 -> peak -> 0.95 -> 1 (0.27 s)
function popCurve(t, peak) {
  if (t < 0) return 1;
  if (t < 0.09) return lerp(1, peak, E.outQuad(t / 0.09));
  if (t < 0.17) return lerp(peak, 0.95, E.inOut((t - 0.09) / 0.08));
  if (t < 0.27) return lerp(0.95, 1, E.outQuad((t - 0.17) / 0.1));
  return 1;
}
// squash & stretch: writes SQX / SQY (0.26 s)
let SQX = 1, SQY = 1;
function squashCurve(t, a) {
  SQX = 1; SQY = 1;
  if (t < 0 || t >= 0.26) return false;
  if (t < 0.07) { const k = t / 0.07; SQX = lerp(1, 1 + a, k); SQY = lerp(1, 1 - a, k); }
  else if (t < 0.16) { const k = (t - 0.07) / 0.09; SQX = lerp(1 + a, 1 - a * 0.4, k); SQY = lerp(1 - a, 1 + a * 0.5, k); }
  else { const k = (t - 0.16) / 0.1; SQX = lerp(1 - a * 0.4, 1, k); SQY = lerp(1 + a * 0.5, 1, k); }
  return true;
}
// pop-in from small with overshoot (0.34 s)
function popInCurve(t, from) {
  if (t <= 0) return from;
  if (t >= 0.34) return 1;
  return lerp(from, 1, E.outBack(t / 0.34));
}
// bob: 0..1..0 smooth with given half period
function bobCurve(time, half) {
  const p = (time % (half * 2)) / half;
  return p < 1 ? E.inOut(p) : 1 - E.inOut(p - 1);
}
function triWave(time, half) {
  const p = (time % (half * 2)) / half;
  return p < 1 ? p : 2 - p;
}

// ---------------------------------------------------------------------------
// Canvas, view & layouts
// ---------------------------------------------------------------------------
const canvas = document.getElementById('game');
let ctx = canvas.getContext('2d', { alpha: false });
const safeProbe = document.getElementById('safe');

const LAYOUT_L = {
  W: 1920, H: 1200, portrait: false,
  gear: { x: 62, y: 45, s: 70 }, timer: { x: 960, y: 45 }, levelRight: 1885,
  boxScale: 0.8, boxes: [[690, 196], [960, 196], [1230, 196]], boxSlide: 420,
  tray: { x: 960, y: 370 }, trayScale: 0.85, warn: { x: 960, y: 450 },
  upNext: { x: 190, y: 238, w: 330, h: 250 },
  boosterSize: 100,
  boosterPos(i) { return [1845, 172 + 128 * i]; },
  pile: { cx: 915, cy: 392, rx: 800, ry: 296 }, // y-up (Swift)
  toast: { x: 960, y: 510 }, banner: { x: 960, y: 680 }, veilH: 440, cx: 960, cy: 600,
  menu: { logo: [960, 160], play: [470, 500], packs: [470, 900], grid: [1310, 700] }
};
const LAYOUT_P = {
  W: 1200, H: 1920, portrait: true,
  gear: { x: 62, y: 45, s: 70 }, timer: { x: 250, y: 45 }, levelRight: 1165,
  boxScale: 0.9, boxes: [[290, 252], [600, 252], [910, 252]], boxSlide: 480,
  tray: { x: 600, y: 476 }, trayScale: 0.85, warn: { x: 600, y: 566 },
  upNext: { x: 195, y: 1772, w: 330, h: 250 },
  boosterSize: 100,
  boosterPos(i) { return [530 + 150 * i, 1756]; },
  pile: { cx: 600, cy: 1920 - 1100, rx: 520, ry: 440 },
  toast: { x: 600, y: 650 }, banner: { x: 600, y: 1000 }, veilH: 610, cx: 600, cy: 960,
  menu: { logo: [600, 200], play: [600, 450], packs: [600, 1722], grid: [600, 1100] }
};

const V = {
  cssW: 1, cssH: 1, dpr: 1, S: 1, OX: 0, OY: 0, L: LAYOUT_L, portrait: false,
  x0: 0, y0: 0, x1: 1920, y1: 1200, version: 0, dirty: true
};

function readSafe() {
  const cs = getComputedStyle(safeProbe);
  return {
    t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0,
    b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0
  };
}

function applyResize() {
  V.dirty = false;
  const w = Math.max(1, document.documentElement.clientWidth || window.innerWidth);
  const h = Math.max(1, document.documentElement.clientHeight || window.innerHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const portrait = h > w * 1.05;
  const L = portrait ? LAYOUT_P : LAYOUT_L;
  const sa = readSafe();
  const aw = Math.max(50, w - sa.l - sa.r), ah = Math.max(50, h - sa.t - sa.b);
  const s = Math.min(aw / L.W, ah / L.H);
  const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
  const changed = bw !== canvas.width || bh !== canvas.height || dpr !== V.dpr || L !== V.L;
  const oriented = L !== V.L;
  V.cssW = w; V.cssH = h; V.dpr = dpr; V.L = L; V.portrait = portrait;
  V.S = s * dpr;
  V.OX = Math.round((sa.l + (aw - L.W * s) / 2) * dpr);
  // top-anchored: spare height goes to the floor below the pile (never above the top bar)
  V.OY = Math.round(sa.t * dpr);
  if (canvas.width !== bw) canvas.width = bw;
  if (canvas.height !== bh) canvas.height = bh;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  V.x0 = -V.OX / V.S; V.y0 = -V.OY / V.S;
  V.x1 = (bw - V.OX) / V.S; V.y1 = (bh - V.OY) / V.S;
  V.cx = L.W / 2; V.cy = (V.y0 + V.y1) / 2;
  if (changed) {
    V.version++;
    clearSpriteCaches();
    if (typeof onViewChanged === 'function') onViewChanged(oriented);
  }
}
window.addEventListener('resize', () => { V.dirty = true; });
window.addEventListener('orientationchange', () => { V.dirty = true; });
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { V.dirty = true; });

function toLogical(clientX, clientY, out) {
  out.x = (clientX * V.dpr - V.OX) / V.S;
  out.y = (clientY * V.dpr - V.OY) / V.S;
  return out;
}
function toClient(x, y) {
  return { x: (x * V.S + V.OX) / V.dpr, y: (y * V.S + V.OY) / V.dpr };
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------
const IMG = Object.create(null);
const UI_NAMES = ['booster_extra_slot', 'booster_hint', 'booster_magnet', 'booster_pack', 'booster_pack_open',
  'booster_shuffle', 'booster_undo', 'box_closed', 'box_open', 'button_home', 'button_next', 'button_play',
  'button_retry', 'counter_pill', 'gear', 'logo', 'panel', 'sparkle', 'star_empty', 'star_full', 'top_bar',
  'tray_4', 'tray_5', 'tray_6', 'tray_7', 'tray_8', 'tray_9'];

function loadImage(key, src) {
  return new Promise(resolve => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const done = () => { IMG[key] = img; resolve(true); };
      if (img.decode) img.decode().then(done, done); else done();
    };
    img.onerror = () => { resolve(false); };
    img.src = src;
  });
}

// Alpha masks for pixel-accurate hit tests (128x128 per object, from 256px art)
const MASK_RES = 128;
const MASKS = Object.create(null);
function buildMasks() {
  const c = document.createElement('canvas');
  c.width = MASK_RES; c.height = MASK_RES;
  const g = c.getContext('2d', { willReadFrequently: true });
  for (const id of ALL_OBJECTS) {
    const img = IMG[id];
    const m = new Uint8Array(MASK_RES * MASK_RES);
    if (img) {
      g.clearRect(0, 0, MASK_RES, MASK_RES);
      g.drawImage(img, 0, 0, MASK_RES, MASK_RES);
      const d = g.getImageData(0, 0, MASK_RES, MASK_RES).data;
      for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3];
    } else {
      const r = MASK_RES * 0.4, h = MASK_RES / 2;
      for (let y = 0; y < MASK_RES; y++) for (let x = 0; x < MASK_RES; x++) {
        m[y * MASK_RES + x] = ((x - h) * (x - h) + (y - h) * (y - h) < r * r) ? 255 : 0;
      }
    }
    MASKS[id] = m;
  }
}

// ---------------------------------------------------------------------------
// Sprite caches: everything is pre-rendered once at its on-screen pixel size.
// A sprite = { cv, w, h } where w/h are logical units.
// ---------------------------------------------------------------------------
let SPR = new Map();
let TXT = new Map();
let UIC = new Map(), OBJC = new Map(), GLC = new Map(), TINTC = new Map();
function clearSpriteCaches() { SPR = new Map(); TXT = new Map(); UIC = new Map(); OBJC = new Map(); GLC = new Map(); TINTC = new Map(); }

function makeCanvas(pw, ph) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, pw); c.height = Math.max(1, ph);
  return c;
}
// High quality downscale (halving steps) of an image into ctx rect
function drawImageHQ(g, img, x, y, w, h, pxW, pxH) {
  let src = img, sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
  while (sw > pxW * 2.2 && sh > pxH * 2.2) {
    const nw = Math.ceil(sw / 2), nh = Math.ceil(sh / 2);
    const t = makeCanvas(nw, nh);
    const tg = t.getContext('2d');
    tg.imageSmoothingEnabled = true; tg.imageSmoothingQuality = 'high';
    tg.drawImage(src, 0, 0, nw, nh);
    src = t; sw = nw; sh = nh;
  }
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(src, x, y, w, h);
}
// Render a sprite of logical size w x h (pixel size w*S x h*S)
function renderSprite(w, h, paint) {
  const pw = Math.ceil(w * V.S), ph = Math.ceil(h * V.S);
  const cv = makeCanvas(pw, ph);
  const g = cv.getContext('2d');
  g.setTransform(pw / w, 0, 0, ph / h, 0, 0);
  paint(g, w, h, pw, ph);
  return { cv, w, h };
}
// keyed cache (for rarely-changing constant keys)
function getSprite(key, w, h, paint) {
  let s = SPR.get(key);
  if (s) return s;
  s = renderSprite(w, h, paint);
  SPR.set(key, s);
  return s;
}
// nested caches: no string building / closures on the hit path
function lookup2(map, name, a, b) {
  const arr = map.get(name);
  if (arr) for (let i = 0; i < arr.length; i++) { const e = arr[i]; if (e.a === a && e.b === b) return e.sp; }
  return null;
}
function store2(map, name, a, b, sp) {
  let arr = map.get(name);
  if (!arr) { arr = []; map.set(name, arr); }
  arr.push({ a, b, sp });
  return sp;
}
function uiSpr(name, w, h) {
  return lookup2(UIC, name, w, h) || store2(UIC, name, w, h, renderSprite(w, h, (g, ww, hh, pw, ph) => {
    const img = IMG[name];
    if (img) { g.setTransform(1, 0, 0, 1, 0, 0); drawImageHQ(g, img, 0, 0, pw, ph, pw, ph); }
    else { g.fillStyle = C.grey; roundRectPath(g, 2, 2, ww - 4, hh - 4, Math.min(ww, hh) * 0.2); g.fill(); }
  }));
}
function objSpr(id, size) {
  return lookup2(OBJC, id, size, 0) || store2(OBJC, id, size, 0, renderSprite(size, size, (g, ww, hh, pw, ph) => {
    const img = IMG[id];
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (img) drawImageHQ(g, img, 0, 0, pw, ph, pw, ph);
  }));
}
// tinted silhouette (glow) of an object
function glowSpr(id, size, color) {
  return lookup2(GLC, id, size, color) || store2(GLC, id, size, color, renderSprite(size, size, (g, ww, hh, pw, ph) => {
    const base = objSpr(id, size);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(base.cv, 0, 0, pw, ph);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, pw, ph);
  }));
}
let SHADOW = null, SHADOW_V = -1;
function shadowSpr() {
  if (SHADOW && SHADOW_V === V.version) return SHADOW;
  SHADOW_V = V.version;
  SHADOW = renderSprite(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(74,44,32,0.42)');
    gr.addColorStop(1, 'rgba(74,44,32,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  return SHADOW;
}
function tintedSpr(name, w, h, color) {
  return lookup2(TINTC, name, w, color) || store2(TINTC, name, w, color, renderSprite(w, h, (g, ww, hh, pw, ph) => {
    const base = uiSpr(name, w, h);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(base.cv, 0, 0, pw, ph);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = color; g.fillRect(0, 0, pw, ph);
  }));
}

function roundRectPath(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
// filled rounded panel with outline, as sprite
function panelSpr(key, w, h, r, fill, stroke, lw) {
  return getSprite('panel:' + key + w + 'x' + h, w + lw, h + lw, (g) => {
    roundRectPath(g, lw / 2, lw / 2, w, h, r);
    g.fillStyle = fill; g.fill();
    if (lw > 0) { g.lineWidth = lw; g.strokeStyle = stroke; g.stroke(); }
  });
}

// ---------------------------------------------------------------------------
// Text (cached into sprites; outlined like the SpriteKit OutlinedLabel)
// ---------------------------------------------------------------------------
const measureCtx = makeCanvas(4, 4).getContext('2d');
const fontStr = size => 'bold ' + size + 'px ' + FONT;
function measureText(str, size) {
  measureCtx.font = fontStr(size);
  return measureCtx.measureText(str).width;
}
function fitSize(str, size, maxW) {
  const w = measureText(str, size);
  return w > maxW && w > 0 ? Math.max(12, size * maxW / w) : size;
}
// sw = outline width (0 = none). Two-level cache (string -> style variants).
function textSpr(str, size, fill, stroke, sw) {
  stroke = stroke || null; sw = sw || 0;
  let arr = TXT.get(str);
  if (arr) {
    for (let i = 0; i < arr.length; i++) { const s = arr[i]; if (s.size === size && s.fill === fill && s.stroke === stroke && s.sw === sw) return s; }
  } else {
    if (TXT.size > 500) TXT.clear();
    arr = []; TXT.set(str, arr);
  }
  const tw = measureText(str, size);
  const pad = sw * 2.4 + size * 0.12 + 2;
  const w = tw + pad * 2, h = size * 1.3 + pad * 2;
  const s = renderSprite(w, h, (g) => {
    g.font = fontStr(size);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.miterLimit = 2;
    const cx = w / 2, cy = h / 2 + size * 0.04;
    if (sw > 0) {
      g.fillStyle = stroke; g.strokeStyle = stroke; g.lineWidth = sw * 2;
      g.strokeText(str, cx, cy + sw * 1.9); g.fillText(str, cx, cy + sw * 1.9);
      g.strokeText(str, cx, cy);
    }
    g.fillStyle = fill;
    g.fillText(str, cx, cy);
  });
  s.tw = tw; s.size = size; s.fill = fill; s.stroke = stroke; s.sw = sw;
  arr.push(s);
  return s;
}

// ---------------------------------------------------------------------------
// Drawing helpers. Group transform G (offset/scale/alpha) for popups etc.
// ---------------------------------------------------------------------------
const G = { x: 0, y: 0, s: 1, a: 1 };
function resetG() { G.x = 0; G.y = 0; G.s = 1; G.a = 1; }
function baseT() { ctx.setTransform(V.S * G.s, 0, 0, V.S * G.s, V.OX + V.S * G.x, V.OY + V.S * G.y); }
// draw sprite centred at (x,y) with size w,h, rotation, alpha
function dspr(sp, x, y, w, h, rot, alpha) {
  const a = alpha * G.a;
  if (a <= 0.003) return;
  const S = V.S * G.s;
  const tx = V.OX + V.S * (G.x + G.s * x), ty = V.OY + V.S * (G.y + G.s * y);
  if (rot) {
    const c = Math.cos(rot) * S, s = Math.sin(rot) * S;
    ctx.setTransform(c, s, -s, c, tx, ty);
  } else {
    ctx.setTransform(S, 0, 0, S, tx, ty);
  }
  ctx.globalAlpha = a > 1 ? 1 : a;
  ctx.drawImage(sp.cv, -w * 0.5, -h * 0.5, w, h);
}
// sprite with independent x/y scale (squash) and rotation
function dsprXY(sp, x, y, w, h, rot, sx, sy, alpha) {
  const a = alpha * G.a;
  if (a <= 0.003) return;
  const S = V.S * G.s;
  const tx = V.OX + V.S * (G.x + G.s * x), ty = V.OY + V.S * (G.y + G.s * y);
  const c = Math.cos(rot), s = Math.sin(rot);
  ctx.setTransform(c * S * sx, s * S * sx, -s * S * sy, c * S * sy, tx, ty);
  ctx.globalAlpha = a > 1 ? 1 : a;
  ctx.drawImage(sp.cv, -w * 0.5, -h * 0.5, w, h);
}
// sprite at native logical size, scaled by sc
function dsprN(sp, x, y, sc, rot, alpha) { dspr(sp, x, y, sp.w * sc, sp.h * sc, rot, alpha); }
// text: align 0 centre, 1 right edge at x, -1 left edge at x
function dtext(str, size, fill, stroke, sw, x, y, align, sc, alpha) {
  const sp = textSpr(str, size, fill, stroke, sw);
  sc = sc || 1;
  let cx = x;
  if (align === 1) cx = x - sp.tw * 0.5 * sc;
  else if (align === -1) cx = x + sp.tw * 0.5 * sc;
  dspr(sp, cx, y, sp.w * sc, sp.h * sc, 0, alpha === undefined ? 1 : alpha);
  return sp.tw;
}
function fillRectLogical(x, y, w, h, color, alpha) {
  baseT();
  ctx.globalAlpha = alpha * G.a;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}
function fillScreen(color, alpha) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

// Cover-fit a room image to the whole screen (device pixels) into a context
function drawRoomCover(g, img, pw, ph) {
  if (!img) { g.fillStyle = C.cream; g.fillRect(0, 0, pw, ph); return; }
  const iw = img.naturalWidth, ih = img.naturalHeight;
  const sc = Math.max(pw / iw, ph / ih);
  const dw = iw * sc, dh = ih * sc;
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  // anchor: centre horizontally; vertically centre on the logical game area
  const cy = V.OY + V.S * V.L.H * 0.5;
  let y = cy - dh / 2;
  y = Math.min(0, Math.max(ph - dh, y));
  g.drawImage(img, (pw - dw) / 2, y, dw, dh);
}

// ---------------------------------------------------------------------------
// Tween engine (pooled, property tweens + timers). Hot loop allocation-free.
// ---------------------------------------------------------------------------
const tweens = [];
const tweenPool = [];
function tw(obj, props, dur, ease, delay, onDone, tag) {
  const t = tweenPool.pop() || { keys: [], from: [], to: [] };
  t.obj = obj; t.dur = dur; t.ease = ease || E.linear; t.delay = delay || 0; t.t = 0;
  t.onDone = onDone || null; t.tag = tag || null; t.dead = false; t.started = false;
  t.keys.length = 0; t.to.length = 0; t.from.length = 0;
  if (props) for (const k in props) { t.keys.push(k); t.to.push(props[k]); t.from.push(0); }
  tweens.push(t);
  return t;
}
function wait(obj, delay, fn, tag) { return tw(obj, null, 0, null, delay, fn, tag); }
function killTweens(obj, tag) {
  for (let i = 0; i < tweens.length; i++) {
    const t = tweens[i];
    if (t.obj === obj && (tag === undefined || t.tag === tag)) t.dead = true;
  }
}
function clearTweens() {
  for (let i = 0; i < tweens.length; i++) { tweens[i].obj = null; tweens[i].onDone = null; tweenPool.push(tweens[i]); }
  tweens.length = 0;
}
function updateTweens(dt) {
  const n = tweens.length;
  for (let i = 0; i < n; i++) {
    const t = tweens[i];
    if (t.dead) continue;
    t.t += dt;
    if (t.t < t.delay) continue;
    const o = t.obj, keys = t.keys;
    if (!t.started) {
      t.started = true;
      for (let k = 0; k < keys.length; k++) t.from[k] = o[keys[k]];
    }
    const k01 = t.dur > 0 ? Math.min(1, (t.t - t.delay) / t.dur) : 1;
    const e = t.ease(k01);
    for (let k = 0; k < keys.length; k++) o[keys[k]] = t.from[k] + (t.to[k] - t.from[k]) * e;
    if (k01 >= 1) {
      t.dead = true;
      const fn = t.onDone;
      t.onDone = null;
      if (fn) fn();
    }
  }
  // compact (keeps order)
  let w = 0;
  for (let i = 0; i < tweens.length; i++) {
    const t = tweens[i];
    if (t.dead) { t.obj = null; t.onDone = null; tweenPool.push(t); } else tweens[w++] = t;
  }
  tweens.length = w;
}

// ---------------------------------------------------------------------------
// Particles (pooled sparkles)
// ---------------------------------------------------------------------------
const PMAX = 320;
const parts = [];
for (let i = 0; i < PMAX; i++) parts.push({ on: false, kind: 0, layer: 0, x0: 0, y0: 0, x1: 0, y1: 0, t: 0, dur: 1, peak: 1, spin: 0, size: 46, delay: 0 });
function spawnPart() {
  for (let i = 0; i < PMAX; i++) if (!parts[i].on) return parts[i];
  return null;
}
function sparkleBurst(x, y, count, radius, size, layer, delay) {
  const n = Math.max(1, count);
  for (let i = 0; i < n; i++) {
    const p = spawnPart();
    if (!p) return;
    const ang = i / n * Math.PI * 2 + rand(-0.3, 0.3);
    const dist = radius * rand(0.55, 1.1);
    p.on = true; p.kind = 0; p.layer = layer || 0;
    p.x0 = x; p.y0 = y; p.x1 = x + Math.cos(ang) * dist; p.y1 = y + Math.sin(ang) * dist;
    p.t = 0; p.dur = rand(0.45, 0.75); p.peak = rand(0.7, 1.15); p.spin = rand(-2.5, 2.5);
    p.size = size || 46; p.delay = delay || 0;
  }
}
function twinkle(x, y, layer, size) {
  const p = spawnPart();
  if (!p) return;
  p.on = true; p.kind = 1; p.layer = layer || 0; p.x0 = x; p.y0 = y; p.x1 = x; p.y1 = y;
  p.t = 0; p.dur = 0.4; p.peak = 1; p.spin = 0.8; p.size = size || 60; p.delay = 0;
}
function clearParticles() { for (let i = 0; i < PMAX; i++) parts[i].on = false; }
function updateParticles(dt) {
  for (let i = 0; i < PMAX; i++) {
    const p = parts[i];
    if (!p.on) continue;
    if (p.delay > 0) { p.delay -= dt; continue; }
    p.t += dt;
    if (p.t >= p.dur) p.on = false;
  }
}
function drawParticles(layer) {
  let sp = null;
  for (let i = 0; i < PMAX; i++) {
    const p = parts[i];
    if (!p.on || p.layer !== layer || p.delay > 0) continue;
    if (!sp) sp = uiSpr('sparkle', 64, 64);
    const k = p.t / p.dur;
    let x, y, sc, a, rot;
    if (p.kind === 0) {
      const e = E.outQuad(k);
      x = p.x0 + (p.x1 - p.x0) * e; y = p.y0 + (p.y1 - p.y0) * e;
      sc = k < 0.35 ? lerp(0.2, p.peak, k / 0.35) : lerp(p.peak, 0.1, (k - 0.35) / 0.65);
      a = k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5;
      rot = p.spin * k;
    } else {
      x = p.x0; y = p.y0;
      if (p.t < 0.18) { sc = lerp(0.1, 1, E.outQuad(p.t / 0.18)); a = 1; }
      else { const q = clamp01((p.t - 0.18) / 0.22); sc = lerp(1, 0.2, q); a = 1 - q; }
      rot = p.spin * Math.min(1, p.t / 0.4);
    }
    const s = p.size * sc;
    dspr(sp, x, y, s, s, rot, a);
  }
}

// ---------------------------------------------------------------------------
// Buttons (sprite pill + outlined label baked into one cached sprite)
// ---------------------------------------------------------------------------
class Button {
  constructor(o) {
    this.x = o.x || 0; this.y = o.y || 0; this.w = o.w || 100; this.h = o.h || 100;
    this.img = o.img || null; this.label = o.label || ''; this.font = o.font || 40;
    this.onTap = o.onTap || null; this.enabled = o.enabled !== false; this.visible = true;
    this.alpha = 1; this.scale = 1; this.hover = false; this.pressed = false;
    this.drawFn = o.draw || null; this.pad = o.pad === undefined ? 8 : o.pad; this.round = !!o.round;
    this.name = o.name || this.label || this.img || '';
    this.sound = o.sound !== false;
  }
  update(dt) {
    const target = this.pressed ? 0.92 : this.hover ? 1.07 : 1;
    this.scale += (target - this.scale) * Math.min(1, dt * (this.pressed ? 30 : 16));
  }
  hit(x, y) {
    if (!this.visible || !this.enabled) return false;
    const dx = x - this.x, dy = y - this.y;
    if (this.round) { const r = this.w / 2 + this.pad; return dx * dx + dy * dy <= r * r; }
    return Math.abs(dx) <= this.w / 2 + this.pad && Math.abs(dy) <= this.h / 2 + this.pad;
  }
  sprite() {
    if (this._sp && this._v === V.version && this._l === this.label) return this._sp;
    this._v = V.version; this._l = this.label;
    return (this._sp = renderSprite(this.w, this.h, (g, w, h) => {
      const base = uiSpr(this.img, this.w, this.h);
      g.drawImage(base.cv, 0, 0, w, h);
      if (this.label) {
        const fs = fitSize(this.label, this.font, w * 0.8);
        const ts = textSpr(this.label, fs, C.white, C.outline, Math.max(2, fs * 0.08));
        g.drawImage(ts.cv, w / 2 - ts.w / 2, h / 2 - h * 0.04 - ts.h / 2, ts.w, ts.h);
      }
    }));
  }
  draw(extraScale) {
    if (!this.visible) return;
    const sc = this.scale * (extraScale === undefined ? 1 : extraScale);
    if (this.drawFn) { this.drawFn(this, sc); return; }
    const sp = this.sprite();
    dspr(sp, this.x, this.y, this.w * sc, this.h * sc, 0, this.alpha);
  }
}

// ---------------------------------------------------------------------------
// Offscreen layers: room (bg+veil) and world (room + baked static pile)
// ---------------------------------------------------------------------------
const mainCtx = ctx;
const roomLayer = makeCanvas(1, 1), roomCtx = roomLayer.getContext('2d', { alpha: false });
const worldLayer = makeCanvas(1, 1), worldCtx = worldLayer.getContext('2d', { alpha: false });
function sizeLayers() {
  for (const c of [roomLayer, worldLayer]) {
    if (c.width !== canvas.width) c.width = canvas.width;
    if (c.height !== canvas.height) c.height = canvas.height;
  }
}
// paint: room image cover + veils
function paintRoom(room, veilH, menuDim) {
  sizeLayers();
  const g = roomCtx;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  drawRoomCover(g, IMG[room], roomLayer.width, roomLayer.height);
  if (menuDim) {
    g.globalAlpha = 0.28; g.fillStyle = '#3a2418'; g.fillRect(0, 0, roomLayer.width, roomLayer.height);
    g.globalAlpha = 0.22; g.fillStyle = C.cream; g.fillRect(0, 0, roomLayer.width, roomLayer.height);
  } else if (veilH > 0) {
    const yb = Math.round(V.OY + V.S * veilH);
    g.globalAlpha = 0.32; g.fillStyle = C.cream; g.fillRect(0, 0, roomLayer.width, yb);
    // soft fade edge under the veil
    const gr = g.createLinearGradient(0, yb, 0, yb + V.S * 40);
    gr.addColorStop(0, 'rgba(255,244,224,0.32)'); gr.addColorStop(1, 'rgba(255,244,224,0)');
    g.globalAlpha = 1; g.fillStyle = gr; g.fillRect(0, yb, roomLayer.width, Math.ceil(V.S * 40));
  }
  g.globalAlpha = 1;
}

const ST_PILE = 0, ST_FLY = 1, ST_TRAY = 2, ST_GONE = 3;
const AN_NONE = 0, AN_INTRO = 1, AN_SHUFFLE = 2;
const FK_BOX = 0, FK_TRAY = 1, FK_PILE = 2;
const BX_EMPTY = 0, BX_ARRIVING = 1, BX_OPEN = 2, BX_CLOSING = 3;
const TRAY_DEFAULT = 4, TRAY_MAX = 9, TRAY_ITEM = 98, BOX_ITEM = 96;
const IDLE_HINT_DELAY = 15, CONTINUE_TIME = 30, CONTINUE_RETURN = 3;

const trayNativeW = n => 52 + 144 * n + 40;
function traySlotX(i, n) {
  const L = V.L;
  const k = Math.min(Math.max(0, i), Math.max(0, n - 1));
  return L.tray.x + (118 + 144 * k - trayNativeW(n) * 0.5) * L.trayScale;
}
const fmtTime = s => { s = Math.max(0, s); const m = Math.floor(s / 60), r = s % 60; return m + ':' + (r < 10 ? '0' : '') + r; };

function makeItem(idx, id, size) {
  return {
    idx, id, cat: CAT_OF_OBJECT[id], size, mask: MASKS[id], goal: false, state: ST_PILE,
    lx: 0, ly: 0, lr: 0, ppx: 0, ppy: 0, ppr: 0, z: 0,
    x: 0, y: 0, rot: 0, vs: 1, alpha: 1, offX: 0, offY: 0,
    anim: AN_NONE, at: 0, adur: 0, adelay: 0, ax0: 0, ay0: 0, alift: 0, ar0: 0,
    fk: -1, ft: 0, fdur: 0, fdelay: 0, fx0: 0, fy0: 0, flift: 0, fs0: 1, fs1: 1, fr0: 0, fr1: 0, fbox: null, fphase: 0,
    traySlot: -1, trayOffX: 0, bounceStart: -9, squashStart: -9, squashA: 0, shakeStart: -9,
    hint: 0, hintStart: 0, hoverK: 0, hoverOn: false, baked: false
  };
}

class GameScene {
  constructor(levelNumber) {
    const n = Math.min(Math.max(1, levelNumber), Tuning.maxLevel);
    const easier = Store.failures(n) >= Tuning.failuresBeforeHelp;
    this.name = 'game';
    this.level = makeLevel(n, easier);
    this.timeLeft = this.level.timeLimit;
    this.phase = 'intro'; this.resumePhase = 'playing';
    this.time = 0;
    this.queueIndex = 0; this.completedBoxes = 0;
    this.trayItems = []; this.traySlots = TRAY_DEFAULT;
    this.flying = [];
    this.hovered = null; this.hinted = null;
    this.topPileZ = 0;
    this.lastShownSecond = -1; this.warningLevel = 0; this.idleTime = 0;
    this.idleHintsEnabled = Store.idleHintsOn;
    this.continueUsed = false; this.failureCounted = false; this.isLeaving = false;
    this.popup = null; this.ghost = null; this.pauseOpen = false;
    this.lastRebuild = -1; this.forceRebuild = true;
    this.timerPopStart = -9;
    this.tray = { sqStart: -9, flashStart: -9, pulseStart: 0 };
    this.warn = { text: '', alpha: 0, level: 0 };
    this.toastObj = null; this.bannerObj = null;
    this.packIcons = [];
    this.opener = null;
    this.tmp = { x: 0, y: 0 };
    this.timerText = fmtTime(Math.ceil(this.timeLeft));
    this.levelText = 'Level ' + this.level.number + ' · ' + this.level.roomTitle;
    this.bannerTitle = 'Level ' + this.level.number;
    this.bannerSub = this.level.isBigMess ? 'Big Mess!' : this.level.roomTitle;
    this.bCount = [0, 0, 0, 0, 0]; this.bCountStr = ['', '', '', '', ''];
    this.upSp = null; this.upKey = ''; this.upVer = -1;
    this.barSp = null; this.barVer = -1;

    // boxes
    this.boxes = [];
    for (let i = 0; i < 3; i++) {
      this.boxes.push({ i, cat: null, reserved: 0, landed: 0, target: 0, state: BX_EMPTY, visible: false,
        oy: 0, alpha: 1, closed: false, sqStart: -9, sqA: 0, pillStart: -9, bobDur: 1.1 + i * 0.17,
        label: '', count: '0/0' });
    }

    // items + pile layouts for both orientations (landscape matches Swift exactly)
    const lvl = this.level;
    const objPx = Math.ceil(Math.max(lvl.objectSize * 1.06, TRAY_ITEM) * 1.22 / 4) * 4;
    this.objPx = objPx;
    const rng = new SeededRNG(lvl.seed + 0xABCDEF);
    this.items = [];
    for (let i = 0; i < lvl.pileObjects.length; i++) {
      const id = lvl.pileObjects[i];
      const jitter = rng.range(0.94, 1.06);
      const it = makeItem(i, id, swiftRound(lvl.objectSize * jitter));
      it.goal = lvl.queue.indexOf(it.cat) >= 0;
      this.items.push(it);
    }
    this.applyLayout(this.items, rng, false);
    this.pileOrder = this.items.slice();
    this.sortPile();

    // HUD buttons
    const L = V.L;
    this.gearBtn = new Button({ img: 'gear', w: 70, h: 70, round: true, pad: 14, name: 'gear', onTap: () => this.openPause('main') });
    this.boosterBtns = [];
    for (let i = 0; i < BOOSTERS.length; i++) {
      const b = new Button({ w: 100, h: 100, round: true, pad: 10, name: BOOSTERS[i].title, onTap: () => this.useBooster(i), draw: (btn, sc) => this.drawBooster(btn, sc) });
      b.bi = i; b.badgeStart = -9;
      this.boosterBtns.push(b);
    }
    this.placeHud();
  }

  // ---- layout helpers -----------------------------------------------------
  placeHud() {
    const L = V.L;
    this.gearBtn.x = L.gear.x; this.gearBtn.y = L.gear.y;
    for (let i = 0; i < this.boosterBtns.length; i++) {
      const p = L.boosterPos(i);
      this.boosterBtns[i].x = p[0]; this.boosterBtns[i].y = p[1];
    }
  }
  pileX(o) { return V.portrait ? o.ppx : o.lx; }
  pileY(o) { return V.portrait ? o.ppy : o.ly; }
  pileR(o) { return V.portrait ? o.ppr : o.lr; }
  sortPile() { this.pileOrder.sort((a, b) => a.z - b.z); }

  applyLayout(objs, rng, animated) {
    const isGoal = objs.map(o => o.goal);
    const sizes = objs.map(o => o.size);
    const rngP = rng.clone();
    const pl = pileLayout(isGoal, sizes, rng, LAYOUT_L.pile);
    const pp = pileLayout(isGoal, sizes, rngP, LAYOUT_P.pile);
    let maxZ = PILE.zBase;
    for (let i = 0; i < objs.length; i++) {
      const o = objs[i];
      const ox = o.x, oy = o.y, orot = o.rot;
      o.lx = pl.x[i]; o.ly = LAYOUT_L.H - pl.y[i]; o.lr = -pl.rot[i];
      o.ppx = pp.x[i]; o.ppy = LAYOUT_P.H - pp.y[i]; o.ppr = -pp.rot[i];
      o.z = pl.z[i];
      if (o.z > maxZ) maxZ = o.z;
      if (animated) {
        o.anim = AN_SHUFFLE; o.at = 0; o.adelay = 0; o.adur = 0.5 + (i % 7) * 0.03;
        o.ax0 = ox; o.ay0 = oy; o.ar0 = orot; o.alift = rand(40, 170);
      } else {
        o.x = this.pileX(o); o.y = this.pileY(o); o.rot = this.pileR(o);
      }
    }
    this.topPileZ = Math.max(this.topPileZ, maxZ);
  }

  // ---- lifecycle ------------------------------------------------------------
  enter() {
    this.onView(true);
    // intro drop of the pile
    const count = Math.max(1, this.items.length);
    for (let i = 0; i < this.items.length; i++) {
      const o = this.items[i];
      o.anim = AN_INTRO; o.at = 0; o.adelay = 0.2 + i / count * 0.9; o.adur = 0.34;
      o.alpha = 0; o.vs = 0.2;
    }
    for (let i = 0; i < 3; i++) this.assignNextCategory(this.boxes[i], 0.25 + i * 0.12);
    this.showBanner();
    wait(this, 1.4, () => this.beginPlay());
    this.refreshBadges();
  }
  onView(oriented) {
    this.placeHud();
    this.prewarm();
    paintRoom(this.level.room, V.L.veilH, false);
    this.forceRebuild = true;
    if (oriented) {
      // finish pile animations instantly and remap flights to the new layout
      for (const o of this.items) {
        if (o.state === ST_PILE) {
          if (o.anim !== AN_NONE) { o.anim = AN_NONE; o.alpha = 1; o.offX = 0; o.offY = 0; }
          o.x = this.pileX(o); o.y = this.pileY(o); o.rot = this.pileR(o);
        } else if (o.state === ST_FLY) {
          const fromL = !V.portrait ? LAYOUT_P : LAYOUT_L;
          const sx = V.L.W / fromL.W, sy = V.L.H / fromL.H;
          o.fx0 *= sx; o.fy0 *= sy; o.x *= sx; o.y *= sy;
        } else if (o.state === ST_TRAY) {
          o.trayOffX = 0;
        }
      }
      clearParticles();
      for (const ic of this.packIcons) ic.done = true;
    }
  }
  beginPlay() {
    if (this.phase === 'intro') this.phase = 'playing';
    else if (this.phase === 'paused' && this.resumePhase === 'intro') this.resumePhase = 'playing';
    if (this.level.isEasier && (this.phase === 'playing' || this.phase === 'paused')) this.toast('Made it a little easier!');
  }

  showBanner() {
    const b = { alpha: 0, sc: 0.3, oy: 0, t: 0 };
    this.bannerObj = b;
    tw(b, { alpha: 1 }, 0.15);
    tw(b, { sc: 1 }, 0.34, E.outBack);
    wait(b, 1.0, () => {
      tw(b, { alpha: 0 }, 0.3);
      tw(b, { oy: -50 }, 0.3, E.inQuad, 0, () => { if (this.bannerObj === b) this.bannerObj = null; });
    });
  }

  toast(text) {
    if (this.toastObj) killTweens(this.toastObj);
    const t = { text, alpha: 0, sc: 0.6, oy: 0, fs: fitSize(text, 38, V.L.W - 80) };
    this.toastObj = t;
    tw(t, { alpha: 1 }, 0.12);
    tw(t, { sc: 1 }, 0.34, E.outBack);
    wait(t, 1.62, () => {
      tw(t, { alpha: 0, oy: -30 }, 0.3, E.linear, 0, () => { if (this.toastObj === t) this.toastObj = null; });
    });
  }

  // ---- boxes ------------------------------------------------------------
  assignNextCategory(box, delay) {
    const lvl = this.level;
    if (this.queueIndex >= lvl.queue.length) {
      box.state = BX_EMPTY; box.cat = null; box.visible = false;
      return;
    }
    const cat = lvl.queue[this.queueIndex];
    this.queueIndex += 1;
    box.cat = cat; box.reserved = 0; box.landed = 0; box.target = lvl.target;
    box.state = BX_ARRIVING; box.closed = false; box.sqStart = -9;
    box.label = catLabel(cat); box.count = '0/' + lvl.target;
    killTweens(box);
    box.visible = true; box.alpha = 1;
    box.oy = -V.L.boxSlide;
    tw(box, { oy: 16 }, 0.36, E.inQuad, delay, () => {
      box.sqStart = this.time; box.sqA = 0.1;
      tw(box, { oy: 0 }, 0.16, E.outQuad, 0, () => {
        if (box.state === BX_ARRIVING) box.state = BX_OPEN;
        this.pullFromTray(box);
      });
    });
  }
  acceptingBox(cat) {
    for (const b of this.boxes) if (b.cat === cat && (b.state === BX_OPEN || b.state === BX_ARRIVING) && b.reserved < b.target) return b;
    return null;
  }
  boxDrop(box) {
    const L = V.L, h = L.boxes[box.i];
    this.tmp.x = h[0]; this.tmp.y = h[1] - 75 * L.boxScale;
    return this.tmp;
  }
  itemLanded(box) {
    if (!(box.state === BX_OPEN || box.state === BX_ARRIVING)) return;
    box.landed += 1;
    box.count = box.landed + '/' + box.target;
    box.pillStart = this.time;
    box.sqStart = this.time; box.sqA = 0.08;
    const d = this.boxDrop(box);
    twinkle(d.x + rand(-60, 60), d.y - rand(0, 30), 0);
    Sound.play('pop');
    if (box.landed >= box.target) this.completeBox(box);
  }
  completeBox(box) {
    box.state = BX_CLOSING;
    killTweens(box);
    box.oy = 0;
    wait(box, 0.14, () => {
      box.closed = true; box.sqStart = this.time; box.sqA = 0.16;
      const h = V.L.boxes[box.i];
      sparkleBurst(h[0], h[1], 14, 180, 56, 0);
      Sound.play('boxDone');
      wait(box, 0.5, () => {
        tw(box, { oy: 14 }, 0.1, E.outQuad, 0, () => {
          tw(box, { oy: -V.L.boxSlide }, 0.38, E.inQuad, 0, () => this.boxFinished(box));
          tw(box, { alpha: 0 }, 0.2, E.linear, 0.18);
        });
      });
    });
  }
  boxFinished(box) {
    this.completedBoxes += 1;
    box.state = BX_EMPTY; box.cat = null; box.visible = false;
    if (this.completedBoxes >= this.level.queue.length) { this.win(); return; }
    this.assignNextCategory(box, 0.05);
  }
  pullFromTray(box) {
    if (!box.cat) return;
    let delay = 0.05, pulled = false, i = 0;
    while (i < this.trayItems.length) {
      const o = this.trayItems[i];
      const accepting = (box.state === BX_OPEN || box.state === BX_ARRIVING) && box.reserved < box.target;
      if (o.cat === box.cat && accepting) {
        this.trayItems.splice(i, 1);
        box.reserved += 1;
        this.flyIntoBox(o, box, delay, false);
        delay += 0.09; pulled = true;
      } else i += 1;
    }
    if (pulled) { this.relayoutTray(false); this.updateTrayWarning(); }
  }

  // ---- picking & flights ----------------------------------------------------
  pick(o) {
    if (this.hovered === o) this.hovered = null;
    if (this.hinted === o) this.hinted = null;
    const box = this.acceptingBox(o.cat);
    if (box) {
      box.reserved += 1;
      this.idleTime = 0;
      Sound.play('tap');
      this.flyIntoBox(o, box, 0, true);
    } else if (this.trayItems.length < this.traySlots) {
      this.flyIntoTray(o);
    } else {
      o.shakeStart = this.time;
      this.flashTrayFull();
      this.lose('trayFull');
    }
  }
  prepFlight(o, fromPile) {
    o.anim = AN_NONE; o.hint = 0; o.hoverK = 0; o.hoverOn = false; o.offX = 0; o.offY = 0;
    o.alpha = 1; o.squashStart = -9; o.shakeStart = -9;
    o.fx0 = o.x; o.fy0 = o.y; o.fr0 = o.rot;
    o.fs0 = fromPile ? 1.12 : o.vs;      // press-pop feedback when tapped in the pile
    o.ft = 0; o.fphase = 0;
    if (o.state !== ST_FLY) { o.state = ST_FLY; this.flying.push(o); }
    else { const k = this.flying.indexOf(o); if (k >= 0) { this.flying.splice(k, 1); this.flying.push(o); } }
  }
  flyIntoBox(o, box, delay, fromPile) {
    this.prepFlight(o, fromPile);
    o.fk = FK_BOX; o.fbox = box; o.traySlot = -1;
    o.fdur = 0.36; o.fdelay = delay; o.flift = 150;
    o.fs1 = BOX_ITEM / o.size; o.fr1 = rand(-0.15, 0.15);
  }
  flyIntoTray(o) {
    this.trayItems.push(o);
    this.prepFlight(o, true);
    this.sendToTraySlot(o, this.trayItems.length - 1, 0.34, 140, true);
    Sound.play('tap');
    this.updateTrayWarning();
  }
  sendToTraySlot(o, slot, dur, lift, fresh) {
    if (!fresh) { this.prepFlight(o, false); o.fs0 = o.vs; }
    o.traySlot = slot; o.fk = FK_TRAY; o.fdur = dur; o.fdelay = 0; o.flift = lift;
    o.fs1 = TRAY_ITEM / o.size; o.fr1 = shortestAngle(o.rot, 0);
  }
  relayoutTray(force) {
    for (let i = 0; i < this.trayItems.length; i++) {
      const o = this.trayItems[i];
      if (!force && o.traySlot === i) continue;
      if (o.state === ST_TRAY) {
        const oldX = o.x;
        o.traySlot = i;
        o.trayOffX = oldX - traySlotX(i, this.traySlots);
        killTweens(o, 'tray');
        tw(o, { trayOffX: 0 }, 0.2, E.outQuad, 0, null, 'tray');
      } else {
        this.sendToTraySlot(o, i, 0.24, 30);
      }
    }
  }
  returnToPile(o, delay) {
    this.prepFlight(o, false);
    o.fk = FK_PILE; o.traySlot = -1; o.fdur = 0.42; o.fdelay = delay; o.flift = 120;
    o.fs1 = 1; o.fr1 = shortestAngle(o.rot, this.pileR(o));
  }
  returnTrayItems(count) {
    let k = 0;
    while (k < count && this.trayItems.length) {
      const o = this.trayItems.pop();
      this.returnToPile(o, k * 0.08);
      k++;
    }
    this.relayoutTray(false);
    this.updateTrayWarning();
  }
  flightTarget(o) {
    if (o.fk === FK_BOX) return this.boxDrop(o.fbox);
    if (o.fk === FK_TRAY) { this.tmp.x = traySlotX(o.traySlot, this.traySlots); this.tmp.y = V.L.tray.y; return this.tmp; }
    this.tmp.x = this.pileX(o); this.tmp.y = this.pileY(o); return this.tmp;
  }
  updateFlight(o, dt) {
    if (o.fdelay > 0) {
      o.fdelay -= dt;
      if (o.fdelay > 0) return;
      o.fx0 = o.x; o.fy0 = o.y; o.fr0 = o.rot; o.fs0 = o.vs;
    }
    o.ft += dt;
    if (o.fphase === 0) {
      const k = Math.min(1, o.ft / o.fdur);
      const e = E.inOut(k);
      const tg = this.flightTarget(o);
      const tx = tg.x, ty = tg.y;
      const cx = (o.fx0 + tx) * 0.5, cy = Math.min(o.fy0, ty) - o.flift;
      const u = 1 - e;
      o.x = u * u * o.fx0 + 2 * u * e * cx + e * e * tx;
      o.y = u * u * o.fy0 + 2 * u * e * cy + e * e * ty;
      if (o.fk === FK_BOX) {
        const pk = o.fs1 * 1.18;
        o.vs = k < 0.5 ? lerp(o.fs0, pk, E.outQuad(k / 0.5)) : lerp(pk, o.fs1, E.inQuad((k - 0.5) / 0.5));
      } else if (o.fk === FK_TRAY) {
        o.vs = lerp(o.fs0, o.fs1, E.inOut(k));
      } else {
        o.vs = lerp(o.fs0, o.fs1, E.outQuad(k));
      }
      o.rot = lerp(o.fr0, o.fr1, k);
      if (k >= 1) this.arrive(o);
    } else {
      // dropping into the box
      const k = Math.min(1, o.ft / 0.16);
      const d = this.boxDrop(o.fbox);
      o.x = d.x; o.y = d.y + 48 * E.inQuad(k);
      o.vs = lerp(o.fs1, o.fs1 * 0.55, k);
      o.alpha = 1 - k;
      if (k >= 1) {
        o.state = ST_GONE;
        this.removeFlying(o);
        this.itemLanded(o.fbox);
      }
    }
  }
  removeFlying(o) { const k = this.flying.indexOf(o); if (k >= 0) this.flying.splice(k, 1); }
  arrive(o) {
    if (o.fk === FK_BOX) { o.fphase = 1; o.ft = 0; return; }
    if (o.fk === FK_TRAY) {
      this.removeFlying(o);
      if (this.trayItems.indexOf(o) >= 0) {
        o.state = ST_TRAY; o.trayOffX = 0; o.bounceStart = this.time;
        Sound.play('drop');
      } else {
        // should not happen; put it back on the pile
        o.state = ST_PILE;
      }
      return;
    }
    // back on the pile
    this.removeFlying(o);
    this.topPileZ += 2;
    o.z = this.topPileZ;
    o.state = ST_PILE; o.rot = this.pileR(o); o.vs = 1;
    o.squashStart = this.time; o.squashA = 0.08;
    this.sortPile();
  }

  // ---- tray warning -------------------------------------------------------
  updateTrayWarning() {
    const n = this.trayItems.length, slots = this.traySlots;
    const lvl = n >= slots ? 3 : n >= slots - 1 ? 2 : n >= slots - 2 ? 1 : 0;
    if (lvl === this.warningLevel) return;
    const increased = lvl > this.warningLevel;
    this.warningLevel = lvl;
    const w = this.warn;
    killTweens(w);
    if (lvl === 0) { tw(w, { alpha: 0 }, 0.2); w.level = 0; return; }
    w.level = lvl;
    this.tray.pulseStart = this.time;
    w.text = lvl === 1 ? 'Careful - tray is filling up' : lvl === 2 ? 'Tray almost full!' : 'Tray full! Only matching items now';
    w.alpha = lvl === 1 ? 0.85 : 1.0;
    if (increased) Sound.play('warning');
  }
  flashTrayFull() { this.tray.flashStart = this.time; }

  // ---- input -------------------------------------------------------------
  topItemAt(x, y) {
    const po = this.pileOrder;
    // same order as drawing: live/lifted items are on top of the baked layer
    for (let i = po.length - 1; i >= 0; i--) { const o = po[i]; if (o.state === ST_PILE && (!o.baked || this.isLifted(o)) && this.hitItem(o, x, y)) return o; }
    for (let i = po.length - 1; i >= 0; i--) { const o = po[i]; if (o.state === ST_PILE && o.baked && !this.isLifted(o) && this.hitItem(o, x, y)) return o; }
    return null;
  }
  hitItem(o, x, y) {
    const dx = x - o.x, dy = y - o.y;
    const half = o.size * o.vs * 0.5;
    if (dx > half * 1.42 || dx < -half * 1.42 || dy > half * 1.42 || dy < -half * 1.42) return false;
    const c = Math.cos(o.rot), s = Math.sin(o.rot);
    const lx = (c * dx + s * dy) / o.vs, ly = (-s * dx + c * dy) / o.vs;
    const u = lx / o.size + 0.5, v = ly / o.size + 0.5;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
    return o.mask[((v * MASK_RES) | 0) * MASK_RES + ((u * MASK_RES) | 0)] > 40;
  }
  activeButtons() {
    if (this.popup) return this.popup.buttons;
    return null;
  }
  hudButtonAt(x, y) {
    if (this.gearBtn.hit(x, y)) return this.gearBtn;
    for (const b of this.boosterBtns) if (b.hit(x, y)) return b;
    return null;
  }
  pointerDown(x, y, type) {
    if (this.popup) return popupPointerDown(this.popup, x, y);
    const b = this.hudButtonAt(x, y);
    if (b) return b;
    if (this.phase !== 'playing') return null;
    const o = this.topItemAt(x, y);
    if (o) this.pick(o);
    return null;
  }
  pointerMove(x, y, type) {
    if (type !== 'mouse') return;
    if (this.popup) { popupHover(this.popup, x, y); this.setHovered(null); return; }
    const b = this.hudButtonAt(x, y);
    this.gearBtn.hover = b === this.gearBtn;
    for (const bb of this.boosterBtns) bb.hover = b === bb;
    if (this.phase !== 'playing' || b) { this.setHovered(null); return; }
    this.setHovered(this.topItemAt(x, y));
  }
  setHovered(o) {
    if (o === this.hovered) return;
    if (this.hovered) this.hovered.hoverOn = false;
    if (o) o.hoverOn = true;
    this.hovered = o;
  }
  keyDown(e) {
    if (e.key === 'Escape') {
      if (this.pauseOpen) this.closePause();
      else if (!this.popup) this.openPause('main');
      return;
    }
    if ((e.key === 'C' || e.key === 'c') && e.shiftKey) { if (!this.popup || this.pauseOpen) this.openPause('cheats'); return; }
    if (this.popup) return;
    const k = '12345'.indexOf(e.key);
    if (k >= 0) this.useBooster(k);
  }

  // ---- update -------------------------------------------------------------
  update(dt) {
    this.time += dt;
    if (this.phase === 'playing') {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.refreshTimer();
        this.lose('timeUp');
      } else {
        this.refreshTimer();
        this.idleTime += dt;
        if (this.idleHintsEnabled && this.idleTime >= IDLE_HINT_DELAY && !this.hinted) {
          this.idleTime = 0;
          const o = this.firstFitting();
          if (o) { o.hint = 1; o.hintStart = this.time; this.hinted = o; }
        }
      }
    }
    const items = this.items;
    for (let i = 0; i < items.length; i++) {
      const o = items[i];
      if (o.state === ST_PILE) this.updatePileItem(o, dt);
      else if (o.state === ST_TRAY) {
        o.x = traySlotX(o.traySlot, this.traySlots) + o.trayOffX; o.y = V.L.tray.y; o.rot = 0;
        const bt = this.time - o.bounceStart, s = TRAY_ITEM / o.size;
        o.vs = bt < 0.08 ? lerp(s, s * 1.12, E.outQuad(bt / 0.08)) : bt < 0.2 ? lerp(s * 1.12, s, E.inOut((bt - 0.08) / 0.12)) : s;
      }
    }
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const o = this.flying[i];
      if (o && o.state === ST_FLY) this.updateFlight(o, dt);
    }
    this.gearBtn.update(dt);
    for (const b of this.boosterBtns) b.update(dt);
    if (this.popup) updatePopup(this.popup, dt);
    if (this.ghost) { this.ghost.fade -= dt / 0.15; if (this.ghost.fade <= 0) this.ghost = null; }
    if (this.opener) this.opener.update(dt);
    this.updatePackIcons(dt);
  }
  updatePileItem(o, dt) {
    // hover smoothing
    const ht = o.hoverOn && !o.hint ? 1 : 0;
    o.hoverK += (ht - o.hoverK) * Math.min(1, dt * 14);
    if (o.hoverK < 0.002 && ht === 0) o.hoverK = 0;
    let x = this.pileX(o), y = this.pileY(o), rot = this.pileR(o), vs = 1;
    if (o.anim === AN_INTRO) {
      o.at += dt;
      const t = o.at - o.adelay;
      if (t < 0) { o.alpha = 0; vs = 0.2; y -= 70; }
      else {
        o.alpha = Math.min(1, t / 0.12);
        y -= 70 * (1 - E.inQuad(Math.min(1, t / 0.28)));
        vs = popInCurve(t, 0.2);
        if (t >= 0.34) { o.anim = AN_NONE; o.alpha = 1; vs = 1; y = this.pileY(o); }
      }
    } else if (o.anim === AN_SHUFFLE) {
      o.at += dt;
      const k = Math.min(1, o.at / o.adur), e = E.inOut(k);
      const tx = x, ty = y;
      const cx = (o.ax0 + tx) * 0.5, cy = Math.min(o.ay0, ty) - o.alift;
      const u = 1 - e;
      x = u * u * o.ax0 + 2 * u * e * cx + e * e * tx;
      y = u * u * o.ay0 + 2 * u * e * cy + e * e * ty;
      rot = lerp(o.ar0, shortestAngle(o.ar0, rot), e);
      if (k >= 1) { o.anim = AN_NONE; x = tx; y = ty; rot = this.pileR(o); }
    }
    if (o.hint) {
      const soft = o.hint === 1, half = soft ? 0.7 : 0.4, peak = soft ? 1.05 : 1.1;
      vs *= 1 + (peak - 1) * bobCurve(this.time - o.hintStart, half);
    } else if (o.hoverK > 0) vs *= 1 + 0.06 * o.hoverK;
    if (o.shakeStart > -9) {
      const t = this.time - o.shakeStart;
      if (t >= 0.225) o.shakeStart = -9;
      else {
        // moveBy pattern [1,-2,2,-2,1]*8 over 5 x 0.045 s
        const seg = Math.min(4, Math.floor(t / 0.045)), f = (t - seg * 0.045) / 0.045;
        const pts = SHAKE_PTS;
        x += 8 * lerp(pts[seg], pts[seg + 1], f);
      }
    }
    if (o.squashStart > -9 && this.time - o.squashStart >= 0.26) o.squashStart = -9;
    o.x = x; o.y = y; o.rot = rot; o.vs = vs;
  }
  // items that cannot stay in the baked pile layer (moving / squashing)
  isLive(o) {
    return o.anim !== AN_NONE || o.squashStart > -9 || o.shakeStart > -9;
  }
  // hovered / hinted items are drawn again on top (scale >= 1 covers the baked copy)
  isLifted(o) { return o.hoverK > 0 || o.hint !== 0; }
  prewarm() {
    const L = V.L, bs = L.boxScale, sz = this.objPx;
    const seen = Object.create(null);
    for (const o of this.items) if (!seen[o.id]) { seen[o.id] = 1; objSpr(o.id, sz); }
    for (const c of this.level.queue) objSpr(CAT_BY_ID[c].variants[0], 80);
    uiSpr('box_open', 300 * bs, 260 * bs); uiSpr('box_closed', 300 * bs, 260 * bs);
    uiSpr('counter_pill', 150 * bs, 56 * bs);
    for (let n = TRAY_DEFAULT; n <= TRAY_MAX; n++) uiSpr('tray_' + n, trayNativeW(n) * L.trayScale, 150 * L.trayScale);
    for (const b of BOOSTERS) { uiSpr(b.tex, 100, 100); uiSpr(b.tex, 64, 64); textSpr(b.title, 21, C.white, C.outline, 2.5); }
    uiSpr('sparkle', 64, 64); uiSpr('panel', PANEL_W, PANEL_H); shadowSpr(); timerPillSpr();
    badgeSpr(C.coral); badgeSpr(C.grey);
    for (const s of [128, 156]) { uiSpr('star_empty', s, s); uiSpr('star_full', s, s); }
    for (let i = 0; i <= 9; i++) textSpr(i + '/' + this.level.target, Math.round(35 * bs), C.outline, null, 0);
  }

  refreshTimer() {
    const sec = Math.ceil(this.timeLeft);
    if (sec === this.lastShownSecond) return;
    this.lastShownSecond = sec;
    this.timerText = fmtTime(Math.max(0, sec));
    if (sec <= 20 && sec > 0) this.timerPopStart = this.time;
  }

  // ---- boosters ---------------------------------------------------------------
  firstFitting() {
    const po = this.pileOrder;
    for (let i = po.length - 1; i >= 0; i--) {
      const o = po[i];
      if (o.state === ST_PILE && this.acceptingBox(o.cat)) return o;
    }
    return null;
  }
  useBooster(k) {
    if (this.phase !== 'playing' || this.popup) return;
    const count = Store.boosters(k);
    if (count <= 0) { this.toast('No ' + BOOSTERS[k].title + ' left - win levels to earn more!'); Sound.play('fail'); return; }
    let used = false;
    if (k === B_HINT) used = this.doHint();
    else if (k === B_MAGNET) used = this.doMagnet();
    else if (k === B_SHUFFLE) used = this.doShuffle();
    else if (k === B_UNDO) used = this.doUndo();
    else used = this.doExtraSlot();
    if (used) { Store.setBoosters(k, count - 1); this.refreshBadges(); this.bumpBadge(k); }
  }
  doHint() {
    const o = this.firstFitting();
    if (!o) { this.toast('Nothing fits an open box yet'); return false; }
    if (this.hinted) this.hinted.hint = 0;
    o.hint = 2; o.hintStart = this.time; this.hinted = o;
    sparkleBurst(o.x, o.y, 8, 90, 46, 0);
    Sound.play('star');
    this.idleTime = 0;
    return true;
  }
  doMagnet() {
    const o = this.firstFitting();
    if (!o) { this.toast('Nothing fits an open box yet'); return false; }
    sparkleBurst(o.x, o.y, 10, 100, 46, 0);
    this.pick(o);
    return true;
  }
  doShuffle() {
    const objs = this.items.filter(o => o.state === ST_PILE);
    if (!objs.length) return false;
    this.setHovered(null);
    const seed = Math.floor(Math.random() * 9007199254740990) + 1;
    this.applyLayout(objs, new SeededRNG(seed), true);
    this.sortPile();
    Sound.play('whoosh');
    return true;
  }
  doUndo() {
    let idx = -1;
    for (let i = this.trayItems.length - 1; i >= 0; i--) if (this.trayItems[i].state === ST_TRAY) { idx = i; break; }
    if (idx < 0) { this.toast('Nothing in the tray to undo'); return false; }
    const o = this.trayItems.splice(idx, 1)[0];
    this.returnToPile(o, 0);
    this.relayoutTray(false);
    this.updateTrayWarning();
    Sound.play('whoosh');
    return true;
  }
  doExtraSlot() {
    if (this.traySlots >= TRAY_MAX) { this.toast('The tray is already at its biggest (' + TRAY_MAX + ' slots)'); return false; }
    this.setTraySlots(this.traySlots + 1);
    this.toast('+1 tray slot for this level');
    return true;
  }
  setTraySlots(n) {
    const nc = Math.min(TRAY_MAX, Math.max(TRAY_DEFAULT, n));
    if (nc === this.traySlots) return;
    this.traySlots = nc;
    this.tray.sqStart = this.time;
    sparkleBurst(traySlotX(nc - 1, nc), V.L.tray.y, 8, 90, 46, 0);
    this.relayoutTray(true);
    this.warningLevel = -1;
    this.updateTrayWarning();
    this.refreshBadges();
    Sound.play('boxDone');
  }
  refreshBadges() {
    for (let k = 0; k < BOOSTERS.length; k++) {
      const n = Store.boosters(k);
      this.bCount[k] = n; this.bCountStr[k] = n > 99 ? '99+' : String(n);
    }
  }
  bumpBadge(k) { this.boosterBtns[k].badgeStart = this.time; }

  // ---- win / lose -------------------------------------------------------------
  win() {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.setHovered(null);
    if (this.pauseOpen) this.closePause();
    this.phase = 'over';
    const lvl = this.level;
    const frac = lvl.timeLimit > 0 ? this.timeLeft / lvl.timeLimit : 0;
    const stars = frac >= 0.5 ? 3 : frac >= 0.25 ? 2 : 1;
    Store.recordStars(stars, lvl.number);
    Store.setFailures(0, lvl.number);
    if (Store.unlockedLevel < lvl.number + 1) Store.unlockedLevel = lvl.number + 1;
    const packsEarned = Math.max(1, lvl.rewardCount);
    Store.packs = Store.packs + packsEarned;
    Sound.play('win');
    const L = V.L;
    for (let i = 0; i < 7; i++) {
      const px = L.portrait ? rand(150, 1050) : rand(300, 1620);
      const py = L.portrait ? rand(700, 1500) : rand(400, 950);
      sparkleBurst(px, py, 10, 160, 52, 0, i * 0.1);
    }
    wait(this, 0.95, () => this.showWinPopup(stars, packsEarned));
  }
  lose(reason) {
    if (this.phase !== 'playing') return;
    this.phase = 'over';
    this.setHovered(null);
    if (!this.failureCounted) {
      this.failureCounted = true;
      Store.setFailures(Store.failures(this.level.number) + 1, this.level.number);
    }
    Sound.play('fail');
    wait(this, 0.6, () => this.showLosePopup(reason));
  }

  showWinPopup(stars, packsEarned) {
    if (this.popup || this.isLeaving) return;
    const p = makePopup('win');
    const lvl = this.level;
    p.els.push(popTitle(lvl.isBigMess ? 'Big Mess Cleared!' : 'Room Tidied!'));
    const pos = [[-165, -82], [0, -102], [165, -82]], sizes = [128, 156, 128];
    for (let i = 0; i < 3; i++) {
      p.els.push({ k: 'star', x: pos[i][0], y: pos[i][1], size: sizes[i], full: i < stars, at: 0.35 + i * 0.28, fired: false });
    }
    p.els.push({ k: 'text', s: 'Time left  ' + fmtTime(Math.ceil(this.timeLeft)), size: 28, color: C.cocoa, x: 0, y: 8 });
    p.els.push({ k: 'text', s: packsEarned === 1 ? 'You earned a booster pack!' : 'You earned ' + packsEarned + ' booster packs!', size: 26, color: C.outline, x: -150, y: 70 });
    const bs = [300, 108];
    p.buttons.push(new Button({ img: 'button_home', label: 'Home', w: bs[0], h: bs[1], font: 40, x: -172, y: 222, onTap: () => goHome() }));
    if (lvl.number < Tuning.maxLevel) {
      p.buttons.push(new Button({ img: 'button_next', label: 'Next Level', w: bs[0], h: bs[1], font: 40, x: 172, y: 222, onTap: () => goToLevel(lvl.number + 1) }));
    } else {
      p.buttons.push(new Button({ img: 'button_retry', label: 'Replay', w: bs[0], h: bs[1], font: 40, x: 172, y: 222, onTap: () => goToLevel(lvl.number) }));
    }
    // pack opener inside the panel (absolute logical coords via anchor fn)
    const op = new PackOpener(() => { this.tmp2 = this.tmp2 || { x: 0, y: 0 }; this.tmp2.x = V.cx + 230; this.tmp2.y = V.cy + 86; return this.tmp2; },
      118, 110, (kinds, icons) => this.flyPackIcons(kinds, icons));
    op.popDelay = 1.1;
    p.opener = op;
    this.opener = op;
    this.popup = p;
  }
  flyPackIcons(kinds, icons) {
    for (let i = 0; i < icons.length; i++) {
      const ic = icons[i];
      ic.flyDelay = i * 0.12; ic.flying = true; ic.ft = 0;
      ic.kind = kinds[i];
      this.packIcons.push(ic);
    }
  }
  updatePackIcons(dt) {
    for (let i = this.packIcons.length - 1; i >= 0; i--) {
      const ic = this.packIcons[i];
      if (ic.done) { this.packIcons.splice(i, 1); ic.gone = true; continue; }
      if (ic.flyDelay > 0) { ic.flyDelay -= dt; if (ic.flyDelay <= 0) { ic.fx0 = ic.ax; ic.fy0 = ic.ay; } else continue; }
      if (ic.fx0 === undefined) { ic.fx0 = ic.ax; ic.fy0 = ic.ay; }
      ic.ft += dt;
      const k = Math.min(1, ic.ft / 0.55), e = E.inOut(k);
      const tp = V.L.boosterPos(ic.kind);
      const cx = (ic.fx0 + tp[0]) / 2, cy = Math.min(ic.fy0, tp[1]) - 160;
      const u = 1 - e;
      ic.ax = u * u * ic.fx0 + 2 * u * e * cx + e * e * tp[0];
      ic.ay = u * u * ic.fy0 + 2 * u * e * cy + e * e * tp[1];
      ic.sc = lerp(1, 0.6, k);
      if (k >= 1) {
        ic.done = true; ic.gone = true;
        this.refreshBadges(); this.bumpBadge(ic.kind);
        twinkle(tp[0], tp[1], 1);
        Sound.play('pop');
      }
    }
  }

  showLosePopup(reason) {
    if (this.popup || this.isLeaving) return;
    const p = makePopup('lose');
    p.els.push(popTitle(reason === 'trayFull' ? 'Out of Space!' : "Time's Up!"));
    p.els.push({ k: 'text', s: reason === 'trayFull' ? 'The tray is full.' : 'The clock ran out.', size: 32, color: C.cocoa, x: 0, y: -140 });
    if (!this.continueUsed) {
      p.buttons.push(new Button({ img: 'button_play', label: 'Continue', w: 340, h: 118, font: 44, x: 0, y: -40, onTap: () => this.continueAfterLose(reason) }));
      let free;
      if (reason === 'trayFull') free = this.traySlots < TRAY_MAX ? 'Free: +1 tray slot for this level' : 'Free: ' + CONTINUE_RETURN + ' tray items go back to the pile';
      else free = 'Free: +' + CONTINUE_TIME + ' seconds';
      p.els.push({ k: 'text', s: free, size: 24, color: C.cocoa, x: 0, y: 42 });
    } else {
      p.els.push({ k: 'text', s: 'So close! Give it another go.', size: 30, color: C.cocoa, x: 0, y: -40 });
    }
    if (Store.failures(this.level.number) >= Tuning.failuresBeforeHelp) {
      p.els.push({ k: 'text', s: 'Next try will be a little easier!', size: 24, color: C.green, x: 0, y: 102 });
    }
    p.buttons.push(new Button({ img: 'button_home', label: 'Home', w: 300, h: 108, font: 40, x: -172, y: 222, onTap: () => goHome() }));
    p.buttons.push(new Button({ img: 'button_retry', label: 'Retry', w: 300, h: 108, font: 40, x: 172, y: 222, onTap: () => goToLevel(this.level.number) }));
    this.popup = p;
  }
  dismissPopup() {
    if (this.popup) { this.ghost = this.popup; this.ghost.fade = 1; }
    this.popup = null;
  }
  continueAfterLose(reason) {
    if (this.continueUsed) return;
    this.continueUsed = true;
    this.dismissPopup();
    if (reason === 'trayFull') {
      if (this.traySlots < TRAY_MAX) this.setTraySlots(this.traySlots + 1);
      else this.returnTrayItems(CONTINUE_RETURN);
    } else {
      this.timeLeft += CONTINUE_TIME;
      this.lastShownSecond = -1;
      this.refreshTimer();
      sparkleBurst(V.L.timer.x, V.L.timer.y, 8, 90, 46, 0);
    }
    this.idleTime = 0;
    this.phase = 'playing';
    this.toast(reason === 'trayFull' ? 'More room - you got this!' : '+' + CONTINUE_TIME + ' seconds!');
    if (this.completedBoxes >= this.level.queue.length) this.win();
  }

  // ---- pause & cheats -----------------------------------------------------
  openPause(page) {
    if ((this.popup && !this.pauseOpen) || this.isLeaving) return;
    if (!(this.phase === 'playing' || this.phase === 'paused' || this.phase === 'intro')) return;
    if (this.phase !== 'paused') { this.resumePhase = this.phase; this.phase = 'paused'; }
    this.setHovered(null);
    if (!this.pauseOpen) { this.popup = makePopup('pause'); this.pauseOpen = true; }
    this.showPausePage(page);
  }
  closePause() {
    if (!this.pauseOpen) return;
    this.pauseOpen = false;
    this.dismissPopup();
    if (this.phase === 'paused') this.phase = this.resumePhase;
  }
  showPausePage(page) {
    const p = this.popup;
    p.els.length = 0; p.buttons.length = 0; p.contentT = 0; p.page = page;
    if (page === 'main') this.buildPauseMain(p); else this.buildCheats(p);
  }
  buildPauseMain(p) {
    p.els.push(popTitle('Paused'));
    const W = 300, H = 108, f = 36, l = -172, r = 172;
    const add = (img, label, x, y, fn) => p.buttons.push(new Button({ img, label, w: W, h: H, font: f, x, y, onTap: fn }));
    add('button_play', 'Resume', l, -105, () => this.closePause());
    add('button_next', Store.soundOn ? 'Sound: On' : 'Sound: Off', r, -105, () => { Store.soundOn = !Store.soundOn; this.showPausePage('main'); });
    add('button_next', this.idleHintsEnabled ? 'Idle Hints: On' : 'Idle Hints: Off', l, 30, () => {
      this.idleHintsEnabled = !this.idleHintsEnabled; Store.idleHintsOn = this.idleHintsEnabled; this.idleTime = 0; this.showPausePage('main');
    });
    add('button_retry', 'Cheats', r, 30, () => this.showPausePage('cheats'));
    add('button_retry', 'Restart', l, 165, () => goToLevel(this.level.number));
    add('button_home', 'Home', r, 165, () => goHome());
    p.els.push({ k: 'text', s: 'Level ' + this.level.number + ' · ' + this.level.roomTitle, size: 22, color: C.cocoa, x: 0, y: 268 });
  }
  buildCheats(p) {
    p.els.push(popTitle('Cheats'));
    const xs = [-255, 0, 255], ys = [-140, -55, 30, 115];
    const W = 236, H = 76, f = 28;
    const add = (img, label, x, y, fn) => p.buttons.push(new Button({ img, label, w: W, h: H, font: f, x, y, onTap: fn }));
    for (let i = 0; i < BOOSTERS.length; i++) {
      add('button_next', '+5 ' + BOOSTERS[i].title, xs[i % 3], ys[Math.floor(i / 3)], () => this.cheatAddBoosters([i], 5));
    }
    add('button_play', '+99 All', xs[2], ys[1], () => this.cheatAddBoosters([0, 1, 2, 3, 4], 99));
    add('button_play', '+60s Time', xs[0], ys[2], () => { this.timeLeft += 60; this.lastShownSecond = -1; this.refreshTimer(); this.toast('+60 seconds'); });
    add('button_play', '+3 Packs', xs[1], ys[2], () => { Store.packs = Store.packs + 3; this.toast('+3 booster packs (open them on the menu or after a win)'); });
    add('button_play', 'Tray 9 Slots', xs[2], ys[2], () => { this.setTraySlots(TRAY_MAX); this.toast('Tray is now ' + TRAY_MAX + ' slots'); });
    add('button_retry', 'Unlock All', xs[0], ys[3], () => { Store.unlockedLevel = Tuning.maxLevel; this.toast('All ' + Tuning.maxLevel + ' levels unlocked'); });
    add('button_retry', 'Win Now', xs[1], ys[3], () => this.cheatWin());
    add('button_retry', 'Reset All', xs[2], ys[3], () => { Store.resetProgress(); this.refreshBadges(); this.toast('Progress reset'); });
    p.buttons.push(new Button({ img: 'button_home', label: 'Back', w: 240, h: 84, font: 32, x: 0, y: 210, onTap: () => this.showPausePage('main') }));
    p.els.push({ k: 'text', s: 'Keyboard: Shift+C', size: 20, color: C.cocoa, x: 0, y: 280 });
  }
  cheatAddBoosters(kinds, amount) {
    for (const k of kinds) { Store.addBoosters(k, amount); this.bumpBadge(k); }
    this.refreshBadges();
    this.toast(kinds.length === 1 ? '+' + amount + ' ' + BOOSTERS[kinds[0]].title : '+' + amount + ' of every booster');
  }
  cheatWin() {
    this.closePause();
    if (this.phase === 'over') return;
    this.phase = 'playing';
    for (const box of this.boxes) {
      if (box.state === BX_EMPTY) continue;
      killTweens(box);
      box.oy = 0; box.alpha = 1; box.state = BX_CLOSING; box.closed = true;
      box.count = box.target + '/' + box.target;
      box.sqStart = this.time; box.sqA = 0.16;
      const h = V.L.boxes[box.i];
      sparkleBurst(h[0], h[1], 12, 170, 54, 0);
    }
    this.completedBoxes = this.level.queue.length;
    this.queueIndex = this.level.queue.length;
    this.win();
  }
  onHidden() {
    if (!this.popup && (this.phase === 'playing' || this.phase === 'intro')) this.openPause('main');
  }

  // ---- drawing ----------------------------------------------------------------
  drawPileItem(o, noShadow) {
    const sz = this.objPx;
    const d = o.size * o.vs;
    let sx = 1, sy = 1;
    if (o.squashStart > -9 && squashCurve(this.time - o.squashStart, o.squashA)) { sx = SQX; sy = SQY; }
    const c = Math.cos(o.rot), s = Math.sin(o.rot);
    // soft shadow (child of the item, rotates with it)
    const ox = o.size * 0.04 * o.vs, oy = o.size * 0.34 * o.vs;
    if (!noShadow) dspr(shadowSpr(), o.x + c * ox - s * oy, o.y + s * ox + c * oy, d * 0.72, d * 0.26, o.rot, 0.85 * o.alpha);
    if (o.hint || o.hoverK > 0) {
      let ga, col;
      if (o.hint) {
        const soft = o.hint === 1, half = soft ? 0.7 : 0.4;
        const hi = soft ? 0.55 : 0.95, lo = soft ? 0.1 : 0.4;
        ga = lo + (hi - lo) * bobCurve(this.time - o.hintStart, half);
        col = soft ? '#fff0c0' : '#ffd23f';
      } else { ga = 0.6 * o.hoverK; col = '#fff3b8'; }
      const gs = glowSpr(o.id, sz, col);
      dsprXY(gs, o.x, o.y, d * 1.14, d * 1.14, o.rot, sx, sy, ga * o.alpha);
    }
    dsprXY(objSpr(o.id, sz), o.x, o.y, d, d, o.rot, sx, sy, o.alpha);
  }
  // Re-composite the static pile layer. With a dirty rect (logical coords) only that
  // region is cleared to the room and the items intersecting it are redrawn.
  rebuildWorld(rx0, ry0, rx1, ry1) {
    const partial = rx0 !== undefined;
    ctx = worldCtx;
    resetG();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    let px0 = 0, py0 = 0, pw = worldLayer.width, ph = worldLayer.height;
    if (partial) {
      px0 = Math.max(0, Math.floor(V.OX + rx0 * V.S) - 2); py0 = Math.max(0, Math.floor(V.OY + ry0 * V.S) - 2);
      const px1 = Math.min(worldLayer.width, Math.ceil(V.OX + rx1 * V.S) + 2), py1 = Math.min(worldLayer.height, Math.ceil(V.OY + ry1 * V.S) + 2);
      pw = px1 - px0; ph = py1 - py0;
      if (pw <= 0 || ph <= 0) { ctx = mainCtx; return; }
      ctx.save();
      ctx.beginPath(); ctx.rect(px0, py0, pw, ph); ctx.clip();
      ctx.drawImage(roomLayer, px0, py0, pw, ph, px0, py0, pw, ph);
    } else {
      ctx.drawImage(roomLayer, 0, 0);
    }
    const po = this.pileOrder;
    for (let i = 0; i < po.length; i++) {
      const o = po[i];
      const r = o.size * 0.78 + 4;
      if (partial && (o.x + r < rx0 || o.x - r > rx1 || o.y + r < ry0 || o.y - r > ry1)) continue;
      if (o.state === ST_PILE && !this.isLive(o)) { this.drawPileItem(o, false); o.baked = true; o.bx = o.x; o.by = o.y; }
      else o.baked = false;
    }
    if (partial) ctx.restore();
    ctx = mainCtx;
    this.lastRebuild = this.time;
    PERF.rebuilds++;
  }
  maybeRebuild() {
    let must = false, want = false, animating = false;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const po = this.pileOrder;
    for (let i = 0; i < po.length; i++) {
      const o = po[i];
      let dirty = false, bx = o.x, by = o.y;
      if (o.state !== ST_PILE) { if (o.baked) { must = true; dirty = true; bx = o.bx; by = o.by; } }
      else {
        const live = this.isLive(o);
        if (o.baked && live) { must = true; dirty = true; bx = o.bx; by = o.by; }
        else if (!o.baked && !live) { want = true; dirty = true; }
        if (o.anim !== AN_NONE) animating = true;
      }
      if (dirty) {
        const r = o.size * 0.78 + 4;
        if (bx - r < x0) x0 = bx - r; if (by - r < y0) y0 = by - r;
        if (bx + r > x1) x1 = bx + r; if (by + r > y1) y1 = by + r;
      }
    }
    if (this.forceRebuild) { this.forceRebuild = false; this.rebuildWorld(); return; }
    if (must || (want && (!animating || this.time - this.lastRebuild > 0.3))) {
      if ((x1 - x0) * (y1 - y0) > V.L.W * V.L.H * 0.35) this.rebuildWorld();
      else this.rebuildWorld(x0, y0, x1, y1);
    }
  }

  draw() {
    const L = V.L;
    this.maybeRebuild();
    resetG();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(worldLayer, 0, 0);

    // live pile items (animated / hovered / hinted)
    const po = this.pileOrder;
    for (let i = 0; i < po.length; i++) {
      const o = po[i];
      if (o.state === ST_PILE && (!o.baked || o.hoverK > 0 || o.hint !== 0)) this.drawPileItem(o, o.baked);
    }

    // tray
    const n = this.traySlots, tw0 = trayNativeW(n) * L.trayScale, th = 150 * L.trayScale;
    let tsx = 1, tsy = 1;
    if (squashCurve(this.time - this.tray.sqStart, 0.1)) { tsx = SQX; tsy = SQY; }
    dsprXY(uiSpr('tray_' + n, tw0, th), L.tray.x, L.tray.y, tw0, th, 0, tsx, tsy, 1);
    let tint = 0;
    if (this.warn.level > 0) {
      const strength = this.warn.level === 1 ? 0.25 : 0.5, period = this.warn.level === 1 ? 0.6 : 0.3;
      tint = strength * triWave(this.time - this.tray.pulseStart, period);
    }
    const ft = this.time - this.tray.flashStart;
    if (ft >= 0 && ft < 0.38) tint = Math.max(tint, ft < 0.08 ? 0.85 * ft / 0.08 : lerp(0.85, 0.3, (ft - 0.08) / 0.3));
    if (tint > 0.01) dsprXY(tintedSpr('tray_' + n, tw0, th, C.coral), L.tray.x, L.tray.y, tw0, th, 0, tsx, tsy, tint);
    const sz = this.objPx;
    for (let i = 0; i < this.trayItems.length; i++) {
      const o = this.trayItems[i];
      if (o.state === ST_TRAY) dspr(objSpr(o.id, sz), o.x, o.y, o.size * o.vs, o.size * o.vs, 0, 1);
    }

    // boxes
    for (let i = 0; i < 3; i++) this.drawBox(this.boxes[i]);

    // up next panel + boosters
    this.drawUpNext();
    for (const b of this.boosterBtns) b.draw();

    // top bar
    this.drawTopBar();

    // flying items
    for (let i = 0; i < this.flying.length; i++) {
      const o = this.flying[i];
      const d = o.size * o.vs;
      dspr(objSpr(o.id, sz), o.x, o.y, d, d, o.rot, o.alpha);
    }

    drawParticles(0);

    // warning label
    if (this.warn.alpha > 0.01 && this.warn.text) {
      const br = this.warn.level > 0 ? 1 + 0.07 * bobCurve(this.time - this.tray.pulseStart, 0.3) : 1;
      dtext(this.warn.text, 34, C.coral, C.white, 3, L.warn.x, L.warn.y, 0, br, this.warn.alpha);
    }
    if (this.bannerObj) {
      const b = this.bannerObj, by = L.banner.y + b.oy;
      dtext(this.bannerTitle, 100, C.white, C.outline, 6, L.banner.x, by - 30 * b.sc, 0, b.sc, b.alpha);
      dtext(this.bannerSub, 50, this.level.isBigMess ? C.gold : C.butter, C.outline, 4,
        L.banner.x, by + 54 * b.sc, 0, b.sc, b.alpha);
    }
    if (this.toastObj) {
      const t = this.toastObj;
      dtext(t.text, t.fs, C.white, C.outline, 3, L.toast.x, L.toast.y + t.oy, 0, t.sc, t.alpha);
    }

    // popups
    if (this.ghost) drawPopup(this.ghost, this, Math.max(0, this.ghost.fade));
    if (this.popup) drawPopup(this.popup, this, 1);
    resetG();
    // pack icons flying to the booster badges
    for (const ic of this.packIcons) {
      if (ic.gone) continue;
      dspr(uiSpr(BOOSTERS[ic.kind].tex, 64, 64), ic.ax, ic.ay, 64 * ic.sc, 64 * ic.sc, 0, 1);
    }
    drawParticles(1);
  }

  drawBox(b) {
    if (!b.visible) return;
    const L = V.L, bs = L.boxScale, h = L.boxes[b.i];
    const w = 300 * bs, hh = 260 * bs;
    const bob = -4 * bobCurve(this.time + b.i * 0.37, b.bobDur);
    const x = h[0], y = h[1] + b.oy + bob;
    let sx = 1, sy = 1;
    if (squashCurve(this.time - b.sqStart, b.sqA)) { sx = SQX; sy = SQY; }
    dsprXY(uiSpr(b.closed ? 'box_closed' : 'box_open', w, hh), x, y, w, hh, 0, sx, sy, b.alpha);
    if (b.label) {
      if (b.labelVer !== V.version || b.labelFor !== b.label) { b.labelVer = V.version; b.labelFor = b.label; b.labelSize = fitSize(b.label, Math.round(30 * bs + 2), 180 * bs); }
      const ts = textSpr(b.label, b.labelSize, C.outline, null, 0);
      dsprXY(ts, x, y + 9 * bs * sy, ts.w, ts.h, 0, sx, sy, b.alpha);
    }
    const pw = 150 * bs, ph = 56 * bs;
    const pop = popCurve(this.time - b.pillStart, 1.3);
    const py = y + 84 * bs * sy;
    dsprXY(uiSpr('counter_pill', pw, ph), x, py, pw, ph, 0, sx * pop, sy * pop, b.alpha);
    const cs = textSpr(b.count, Math.round(35 * bs), C.outline, null, 0);
    dsprXY(cs, x, py - 1, cs.w, cs.h, 0, sx * pop, sy * pop, b.alpha);
  }

  drawUpNext() {
    const L = V.L, U = L.upNext;
    const q = this.level.queue, qi = this.queueIndex;
    const cnt = Math.min(3, q.length - qi);
    const key = qi * 1000 + this.completedBoxes;
    if (!this.upSp || this.upVer !== V.version || this.upKey !== key) {
      this.upVer = V.version; this.upKey = key;
      const upcoming = q.slice(qi, qi + 3);
      this.upSp = renderSprite(U.w + 8, U.h + 8, (g, w, h) => {
      roundRectPath(g, 4, 4, U.w, U.h, 30);
      g.fillStyle = 'rgba(255,248,236,0.94)'; g.fill();
      g.lineWidth = 5; g.strokeStyle = C.outline; g.stroke();
      const put = (str, size, color, x, y) => { const t = textSpr(str, size, color, null, 0); g.drawImage(t.cv, x - t.w / 2, y - t.h / 2, t.w, t.h); };
      const cx = w / 2, cy = h / 2;
      put('Up Next', 30, C.outline, cx, cy - U.h / 2 + 34);
      if (!upcoming.length) put(this.completedBoxes >= this.level.queue.length ? 'All done!' : 'Last boxes!', 30, C.cocoa, cx, cy - 4);
      else for (let i = 0; i < upcoming.length; i++) {
        const x = cx + (i - (upcoming.length - 1) * 0.5) * 104;
        put(catLabel(upcoming[i]), 18, C.cocoa, x, cy + 42);
      }
      put('Boxes ' + this.completedBoxes + '/' + this.level.queue.length, 26, C.outline, cx, cy + U.h / 2 - 28);
      });
    }
    const sp = this.upSp;
    dspr(sp, U.x, U.y, sp.w, sp.h, 0, 1);
    for (let i = 0; i < cnt; i++) {
      const x = U.x + (i - (cnt - 1) * 0.5) * 104;
      const half = 0.9 + i * 0.1;
      const r = -0.1 + 0.2 * bobCurve(this.time + (i % 2 ? half : 0), half);
      dspr(objSpr(CAT_BY_ID[q[qi + i]].variants[0], 80), x, U.y - 14, 74, 74, r, 1);
    }
  }

  drawBooster(btn, sc) {
    const k = btn.bi, n = this.bCount[k];
    const maxed = k === B_EXTRA && this.traySlots >= TRAY_MAX;
    const usable = n > 0 && !maxed;
    const sz = 100 * sc;
    dspr(uiSpr(BOOSTERS[k].tex, 100, 100), btn.x, btn.y, sz, sz, 0, usable ? 1 : 0.5);
    dtext(BOOSTERS[k].title, 21, C.white, C.outline, 2.5, btn.x, btn.y + 62 * sc, 0, sc);
    const bp = popCurve(this.time - btn.badgeStart, 1.4) * sc;
    const bx = btn.x + 38 * sc, by = btn.y - 38 * sc;
    dspr(badgeSpr(usable ? C.coral : C.grey), bx, by, 48 * bp, 48 * bp, 0, 1);
    dtext(this.bCountStr[k], n > 99 ? 15 : 21, C.white, null, 0, bx, by, 0, bp);
  }

  drawTopBar() {
    const L = V.L;
    const x0 = Math.floor(V.x0), x1 = Math.ceil(V.x1), w = x1 - x0;
    if (V.y0 < 0) fillRectLogical(x0, V.y0 - 1, w, -V.y0 + 2, C.bar, 1);
    if (!this.barSp || this.barVer !== V.version) {
      this.barVer = V.version;
      this.barSp = renderSprite(w, 90, (g, ww, hh, pw, ph) => {
        const img = IMG.top_bar;
        g.setTransform(1, 0, 0, 1, 0, 0);
        if (img) g.drawImage(img, 0, 0, pw, ph); else { g.fillStyle = C.bar; g.fillRect(0, 0, pw, ph); }
      });
    }
    const bar = this.barSp;
    dspr(bar, x0 + w / 2, 45, w, 90, 0, 1);
    this.gearBtn.draw();
    // timer pill
    const pop = popCurve(this.time - this.timerPopStart, 1.12);
    dspr(timerPillSpr(), L.timer.x, L.timer.y, 216 * pop, 70 * pop, 0, 1);
    const sec = Math.max(0, Math.ceil(this.timeLeft));
    dtext(this.timerText, 42, sec <= 20 ? C.coral : C.outline, null, 0, L.timer.x + 16 * pop, L.timer.y, 0, pop);
    const lw = dtext(this.levelText, 38, C.white, C.outline, 3, L.levelRight, 45, 1, 1);
    if (this.level.isBigMess) {
      const r = -0.05 + 0.1 * bobCurve(this.time, 0.6);
      dspr(bigMessSpr(), L.levelRight - lw - 120, 45, 204, 60, r, 1);
    }
  }
}
const SHAKE_PTS = [0, 1, -1, 1, -1, 0];

function badgeSpr(color) {
  return getSprite(color === C.coral ? 'badge:coral' : 'badge:grey', 48, 48, (g) => {
    g.beginPath(); g.arc(24, 24, 20, 0, Math.PI * 2);
    g.fillStyle = color; g.fill(); g.lineWidth = 4; g.strokeStyle = C.white; g.stroke();
  });
}
function timerPillSpr() {
  return getSprite('timerpill', 216, 70, (g) => {
    roundRectPath(g, 3, 3, 210, 64, 32);
    g.fillStyle = '#fffaf0'; g.fill(); g.lineWidth = 4; g.strokeStyle = C.outline; g.stroke();
    g.beginPath(); g.arc(3 + 34, 35, 14, 0, Math.PI * 2);
    g.fillStyle = C.butter; g.fill(); g.lineWidth = 3; g.stroke();
    g.fillStyle = C.outline; g.fillRect(3 + 34 - 1.5, 35 - 9, 3, 10);
  });
}
function bigMessSpr() {
  return getSprite('bigmess', 204, 60, (g) => {
    roundRectPath(g, 4, 4, 196, 52, 26);
    g.fillStyle = C.gold; g.fill(); g.lineWidth = 4; g.strokeStyle = C.outline; g.stroke();
    const st = uiSpr('star_full', 40, 40);
    g.drawImage(st.cv, 102 - 70 - 20, 30 - 21, 40, 40);
    const t = textSpr('BIG MESS', 25, C.outline, null, 0);
    g.drawImage(t.cv, 102 + 18 - t.w / 2, 30 - t.h / 2, t.w, t.h);
  });
}

// ---------------------------------------------------------------------------
// Popups (panel 820x638 centred on the layout)
// ---------------------------------------------------------------------------
const PANEL_W = 820, PANEL_H = 638;
function makePopup(kind) { return { kind, t: 0, els: [], buttons: [], opener: null, contentT: 1, page: null, fade: 1 }; }
function popTitle(s) { return { k: 'title', s, size: fitSize(s, 54, PANEL_W * 0.85) }; }
function popupScale(p) { return popInCurve(p.t, 0.55); }
function updatePopup(p, dt) {
  p.t += dt; p.contentT += dt;
  for (let i = 0; i < p.buttons.length; i++) p.buttons[i].update(dt);
  for (let i = 0; i < p.els.length; i++) {
    const e = p.els[i];
    if (e.k === 'star' && e.full && !e.fired && p.t >= e.at) {
      e.fired = true;
      Sound.play('star');
      sparkleBurst(V.cx + e.x, V.cy + e.y, 9, 120, 42, 1);
    }
  }
}
function popupLocal(p, x, y, out) {
  const ps = popupScale(p);
  out.x = (x - V.cx) / ps; out.y = (y - V.cy) / ps;
  return out;
}
const tmpLocal = { x: 0, y: 0 };
function popupPointerDown(p, x, y) {
  if (p.opener && p.opener.button.hit(x, y)) return p.opener.button;
  popupLocal(p, x, y, tmpLocal);
  for (let i = 0; i < p.buttons.length; i++) {
    const b = p.buttons[i];
    if (b.hit(tmpLocal.x, tmpLocal.y)) { b.popup = p; return b; }
  }
  return null;
}
function popupHover(p, x, y) {
  popupLocal(p, x, y, tmpLocal);
  for (let i = 0; i < p.buttons.length; i++) p.buttons[i].hover = p.buttons[i].hit(tmpLocal.x, tmpLocal.y);
  if (p.opener) p.opener.button.hover = p.opener.button.hit(x, y);
}
function drawPopup(p, scene, fade) {
  const L = V.L;
  fillScreen('#2e1a12', 0.5 * Math.min(1, p.t / 0.25) * fade);
  const ps = popupScale(p), pa = Math.min(1, p.t / 0.15) * fade;
  G.x = V.cx; G.y = V.cy; G.s = ps; G.a = pa;
  dspr(uiSpr('panel', PANEL_W, PANEL_H), 0, 0, PANEL_W, PANEL_H, 0, 1);
  G.a = pa * Math.min(1, p.contentT / 0.12);
  for (let i = 0; i < p.els.length; i++) {
    const e = p.els[i];
    if (e.k === 'title') dtext(e.s, e.size, C.white, C.outline, 4, 0, -PANEL_H * 0.40, 0, 1);
    else if (e.k === 'text') dtext(e.s, e.size, e.color, null, 0, e.x, e.y, 0, 1);
    else if (e.k === 'star') {
      dspr(uiSpr('star_empty', e.size, e.size), e.x, e.y, e.size, e.size, 0, 1);
      if (e.full && p.t >= e.at) {
        const sc = popInCurve(p.t - e.at, 0.01);
        dspr(uiSpr('star_full', e.size, e.size), e.x, e.y, e.size * sc, e.size * sc, 0, 1);
      }
    }
  }
  for (let i = 0; i < p.buttons.length; i++) p.buttons[i].draw();
  resetG();
  if (p.opener) { G.a = pa; p.opener.draw(); resetG(); }
}

// ---------------------------------------------------------------------------
// Booster pack opener (tap: 3 random boosters, Extra Slot ~30%)
// ---------------------------------------------------------------------------
class PackOpener {
  constructor(anchorFn, size, spread, onOpened) {
    this.anchor = anchorFn; this.size = size; this.spread = spread; this.onOpened = onOpened || null;
    this.t = 0; this.popDelay = 0; this.busy = false; this.isOpen = false; this.sqStart = -9; this.reappear = -9;
    this.icons = [];
    this.button = new Button({ w: size, h: size, pad: 12, name: 'Booster Pack', onTap: () => this.openOne(), draw: () => {} });
    this.refresh();
  }
  refresh() {
    const n = Store.packs;
    this.packs = n; this.countStr = n > 99 ? '99+' : String(n);
    this.caption = n > 0 ? 'Tap to open!' : 'Win levels to earn packs';
    this.button.enabled = n > 0 && !this.busy;
  }
  update(dt) {
    this.t += dt;
    const a = this.anchor();
    this.button.x = a.x; this.button.y = a.y;
    this.button.update(dt);
  }
  openOne() {
    if (this.busy || Store.packs <= 0) return;
    this.busy = true;
    Store.packs = Store.packs - 1;
    const kinds = rollPack();
    for (const k of kinds) Store.addBoosters(k, 1);
    this.button.enabled = false;
    this.packs = Store.packs; this.countStr = String(this.packs);
    this.isOpen = true; this.sqStart = this.t;
    const a = this.anchor();
    sparkleBurst(a.x, a.y, 14, this.size * 1.1, 48, 1);
    Sound.play('boxDone');
    this.caption = '';
    const s = this.size;
    this.icons = kinds.map((k, i) => ({ kind: k, x: 0, y: -s * 0.1, dx: (i - (kinds.length - 1) * 0.5) * this.spread,
      dy: -(s * 0.55 + (i === 1 ? 26 : 0)), start: this.t + 0.08 * i, sc: 0.1, alpha: 1, oy: 0, handed: false, popped: false }));
    wait(this, 0.75, () => {
      const an = this.anchor();
      if (this.onOpened) {
        for (const ic of this.icons) { ic.handed = true; ic.ax = an.x + ic.x; ic.ay = an.y + ic.y; ic.sc = 1; }
        this.onOpened(kinds, this.icons);
      } else {
        for (const ic of this.icons) tw(ic, { alpha: 0, oy: -30 }, 0.3, E.linear, 0.6);
      }
    });
    wait(this, 1.75, () => {
      this.icons = [];
      this.busy = false; this.isOpen = false;
      this.refresh();
      if (Store.packs > 0) this.reappear = this.t;
    });
  }
  draw() {
    const a = this.anchor(), s = this.size;
    let sc = this.button.scale;
    const pt = this.t - this.popDelay;
    if (pt < 0) return;
    sc *= popInCurve(pt, 0.01);
    if (this.reappear > -9) sc *= popInCurve(this.t - this.reappear, 0.2);
    let sx = sc, sy = sc;
    if (squashCurve(this.t - this.sqStart, 0.18)) { sx *= SQX; sy *= SQY; }
    const rot = this.packs > 0 && !this.isOpen ? -0.07 + 0.14 * bobCurve(this.t, 0.5) : 0;
    const alpha = this.packs > 0 || this.isOpen ? 1 : 0.45;
    dsprXY(uiSpr(this.isOpen ? 'booster_pack_open' : 'booster_pack', s, s), a.x, a.y, s, s, rot, sx, sy, alpha);
    if (this.packs > 0) {
      const r = s * 0.15 + 6;
      dspr(packBadgeSpr(r), a.x + s * 0.38 * sc, a.y - s * 0.38 * sc, (r * 2 + 8) * sc, (r * 2 + 8) * sc, 0, 1);
      dtext(this.countStr, Math.round(s * 0.16 + 6), C.white, null, 0, a.x + s * 0.38 * sc, a.y - s * 0.38 * sc, 0, sc);
    }
    if (this.caption) dtext(this.caption, 22, C.cocoa, null, 0, a.x, a.y + s * 0.5 + 16, 0, 1, alpha);
    for (const ic of this.icons) {
      if (ic.handed) continue;
      const t = this.t - ic.start;
      if (t < 0) continue;
      if (!ic.popped && t >= 0.05) { ic.popped = true; Sound.play('pop'); }
      const k = E.outQuad(Math.min(1, t / 0.32));
      ic.x = lerp(0, ic.dx, k); ic.y = lerp(-s * 0.1, ic.dy, k);
      const isc = popInCurve(t, 0.1);
      const isz = s * 0.55 * isc;
      dspr(uiSpr(BOOSTERS[ic.kind].tex, 64, 64), a.x + ic.x, a.y + ic.y + ic.oy, isz, isz, 0, ic.alpha);
      dtext('+1', 26, C.white, C.outline, 2.5, a.x + ic.x + s * 0.2 * isc, a.y + ic.y + ic.oy + s * 0.2 * isc, 0, isc, ic.alpha);
    }
  }
}
function packBadgeSpr(r) {
  return getSprite('packbadge' + r, r * 2 + 8, r * 2 + 8, (g) => {
    g.beginPath(); g.arc(r + 4, r + 4, r, 0, Math.PI * 2);
    g.fillStyle = C.coral; g.fill(); g.lineWidth = 4; g.strokeStyle = C.white; g.stroke();
  });
}

// ---------------------------------------------------------------------------
// Menu: logo, Play, booster packs, paged level select (20 per page)
// ---------------------------------------------------------------------------
const LEVELS_PER_PAGE = 20, GRID_COLS = 5, PAGE_COUNT = Math.ceil(Tuning.maxLevel / LEVELS_PER_PAGE);
const GRID_W = 900, GRID_H = 790;
class MenuScene {
  constructor() {
    this.name = 'menu';
    this.t = 0; this.isLeaving = false;
    this.current = Store.unlockedLevel;
    this.page = Math.min(PAGE_COUNT - 1, Math.max(0, Math.floor((this.current - 1) / LEVELS_PER_PAGE)));
    this.roomName = ROOMS[roomIndex(this.current)];
    this.subText = 'Level ' + this.current + ' · ' + ROOM_TITLES[roomIndex(this.current)];
    this.tmp = { x: 0, y: 0 };
    const ids = ALL_OBJECTS.slice();
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = ids[i]; ids[i] = ids[j]; ids[j] = t; }
    const spots = [[110, 120], [90, 440], [120, 780], [140, 1090], [820, 1110], [1830, 120], [1840, 1070], [1840, 560], [400, 90], [1520, 90], [820, 200], [280, 950]];
    this.floaters = spots.map((p, i) => ({ id: ids[i % ids.length], fx: p[0] / 1920, fy: p[1] / 1200, size: Math.round(rand(110, 150)),
      rot0: rand(-0.3, 0.3), amt: rand(10, 22), dur: rand(1.4, 2.2), delay: 0.05 * i, ph: Math.random() * 3 }));
    this.play = new Button({ img: 'button_play', label: 'Play', w: 420, h: 152, font: 64, name: 'Play', onTap: () => this.startLevel(Store.unlockedLevel) });
    this.left = new Button({ w: 72, h: 72, round: true, pad: 16, name: 'Prev Page', onTap: () => this.changePage(-1), draw: (b, sc) => this.drawArrow(b, sc, false) });
    this.right = new Button({ w: 72, h: 72, round: true, pad: 16, name: 'Next Page', onTap: () => this.changePage(1), draw: (b, sc) => this.drawArrow(b, sc, true) });
    this.opener = new PackOpener(() => { const m = V.L.menu; this.tmp.x = m.packs[0]; this.tmp.y = m.packs[1] + 10; return this.tmp; }, 140, 120, null);
    this.cells = [];
    this.swipeStart = null;
  }
  enter() { this.onView(true); this.rebuildGrid(0); }
  onView() { paintRoom(this.roomName, 0, true); this.place(); }
  place() {
    const m = V.L.menu;
    this.play.x = m.play[0]; this.play.y = m.play[1];
    this.left.x = m.grid[0] - GRID_W / 2 + 44; this.left.y = m.grid[1] + 30;
    this.right.x = m.grid[0] + GRID_W / 2 - 44; this.right.y = m.grid[1] + 30;
    for (const c of this.cells) { const p = this.cellPos(c.i); c.x = p[0]; c.y = p[1]; }
  }
  cellPos(i) {
    const m = V.L.menu, col = i % GRID_COLS, row = Math.floor(i / GRID_COLS);
    return [m.grid[0] + (col - (GRID_COLS - 1) * 0.5) * 150, m.grid[1] + 30 - 225 + row * 150];
  }
  changePage(d) {
    const np = Math.min(PAGE_COUNT - 1, Math.max(0, this.page + d));
    if (np === this.page) return;
    this.page = np;
    this.rebuildGrid(d);
  }
  rebuildGrid(dir) {
    for (const c of this.cells) killTweens(c);
    this.cells = [];
    const first = this.page * LEVELS_PER_PAGE + 1, last = Math.min(Tuning.maxLevel, first + LEVELS_PER_PAGE - 1);
    this.pageText = 'Levels ' + first + '–' + last;
    const unlocked = Store.unlockedLevel;
    for (let n = first; n <= last; n++) {
      const i = n - first, p = this.cellPos(i);
      const c = { i, n, unlocked: n <= unlocked, current: n === unlocked, stars: Store.stars(n), x: p[0], y: p[1], ox: dir * 80, alpha: 0 };
      c.btn = new Button({ w: 100, h: 100, round: true, pad: 12, name: 'Level ' + n, enabled: c.unlocked, onTap: () => this.startLevel(n), draw: () => {} });
      tw(c, { alpha: 1 }, 0.18, E.linear, 0.012 * i);
      tw(c, { ox: 0 }, 0.22, E.outQuad, 0.012 * i);
      this.cells.push(c);
    }
    this.left.enabled = this.page > 0; this.left.alpha = this.left.enabled ? 1 : 0.3;
    this.right.enabled = this.page < PAGE_COUNT - 1; this.right.alpha = this.right.enabled ? 1 : 0.3;
  }
  startLevel(n) {
    if (this.isLeaving) return;
    const lvl = Math.min(Math.max(1, n), Store.unlockedLevel);
    this.isLeaving = true;
    Sound.play('pop');
    goto(() => new GameScene(lvl));
  }
  buttonList() {
    const list = [this.play, this.left, this.right, this.opener.button];
    for (const c of this.cells) { c.btn.x = c.x; c.btn.y = c.y; if (c.unlocked) list.push(c.btn); }
    return list;
  }
  pointerDown(x, y) {
    const m = V.L.menu;
    if (Math.abs(x - m.grid[0]) < GRID_W / 2 && Math.abs(y - m.grid[1]) < GRID_H / 2) { this.swipeStart = { x, y }; } else this.swipeStart = null;
    if (this.opener.button.hit(x, y)) return this.opener.button;
    if (this.play.hit(x, y)) return this.play;
    if (this.left.hit(x, y)) return this.left;
    if (this.right.hit(x, y)) return this.right;
    for (const c of this.cells) { c.btn.x = c.x; c.btn.y = c.y; if (c.unlocked && c.btn.hit(x, y)) return c.btn; }
    return null;
  }
  swipe(x0, y0, x1, y1) {
    if (!this.swipeStart) return false;
    const dx = x1 - this.swipeStart.x, dy = y1 - this.swipeStart.y;
    this.swipeStart = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.3) { this.changePage(dx < 0 ? 1 : -1); return true; }
    return false;
  }
  pointerUp(x, y) { if (this.swipeStart) this.swipe(0, 0, x, y); }
  pointerMove(x, y, type) {
    if (type !== 'mouse') return;
    const list = this.buttonList();
    for (const b of list) b.hover = b.hit(x, y);
  }
  keyDown(e) {
    if (e.key === 'ArrowLeft') this.changePage(-1);
    else if (e.key === 'ArrowRight') this.changePage(1);
    else if (e.key === 'Enter') this.startLevel(Store.unlockedLevel);
    else if ((e.key === 'C' || e.key === 'c') && e.shiftKey) {
      Store.unlockedLevel = Tuning.maxLevel; this.rebuildGrid(0); this.opener.refresh();
    }
  }
  update(dt) {
    this.t += dt;
    this.play.update(dt); this.left.update(dt); this.right.update(dt);
    for (const c of this.cells) c.btn.update(dt);
    this.opener.update(dt);
  }
  cellSpr(c) {
    const key = 'cell:' + c.n + ':' + (c.unlocked ? 1 : 0) + (c.current ? 1 : 0) + c.stars;
    if (c.sp && c.spVer === V.version) return c.sp;
    c.spVer = V.version;
    const big = Tuning.isBigMess(c.n);
    c.sp = getSprite(key, 140, 160, (g) => {
      const cx = 70, cy = 66;
      g.beginPath(); g.arc(cx, cy, 50, 0, Math.PI * 2);
      if (c.unlocked) { g.fillStyle = c.current ? C.butter : C.mint; g.strokeStyle = big ? C.gold : C.outline; g.lineWidth = big ? 8 : 5; }
      else { g.fillStyle = '#d9d4dc'; g.strokeStyle = '#9b93a3'; g.lineWidth = big ? 7 : 5; }
      g.fill(); g.stroke();
      if (big && c.unlocked) { g.beginPath(); g.arc(cx, cy, 44, 0, Math.PI * 2); g.lineWidth = 3; g.strokeStyle = C.outline; g.stroke(); }
      const put = (sp, x, y) => g.drawImage(sp.cv, x - sp.w / 2, y - sp.h / 2, sp.w, sp.h);
      if (c.unlocked) put(textSpr(String(c.n), 40, C.white, C.outline, 3), cx, cy - 2);
      else {
        // lock
        g.lineWidth = 6; g.strokeStyle = '#8a8292'; g.beginPath(); g.arc(cx, cy - 8, 11, Math.PI, 0); g.stroke();
        roundRectPath(g, cx - 17, cy - 13, 34, 26, 6); g.fillStyle = '#a79fb0'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#7d7586'; g.stroke();
        g.beginPath(); g.arc(cx, cy - 1, 4, 0, Math.PI * 2); g.fillStyle = '#6c6475'; g.fill();
        put(textSpr(String(c.n), 20, '#8a8292', null, 0), cx, cy + 30);
      }
      if (big) {
        g.globalAlpha = c.unlocked ? 1 : 0.6;
        g.beginPath(); g.arc(cx + 38, cy - 38, 17, 0, Math.PI * 2); g.fillStyle = C.gold; g.fill(); g.lineWidth = 3; g.strokeStyle = C.outline; g.stroke();
        put(uiSpr('star_full', 24, 24), cx + 38, cy - 38);
        g.globalAlpha = 1;
      }
      if (c.unlocked) for (let s = 0; s < 3; s++) put(uiSpr(s < c.stars ? 'star_full' : 'star_empty', 28, 28), cx + (s - 1) * 30, cy + 62 + (s === 1 ? 4 : 0));
    });
    return c.sp;
  }
  drawArrow(b, sc, right) {
    const sp = getSprite(right ? 'arrowR' : 'arrowL', 84, 84, (g) => {
      g.beginPath(); g.arc(42, 42, 36, 0, Math.PI * 2);
      g.fillStyle = C.butter; g.fill(); g.lineWidth = 5; g.strokeStyle = C.outline; g.stroke();
      g.beginPath();
      const w = 26 * 0.6, h = 36 * 0.6;
      if (right) { g.moveTo(42 - w * 0.5, 42 - h); g.lineTo(42 + w, 42); g.lineTo(42 - w * 0.5, 42 + h); }
      else { g.moveTo(42 + w * 0.5, 42 - h); g.lineTo(42 - w, 42); g.lineTo(42 + w * 0.5, 42 + h); }
      g.closePath(); g.fillStyle = C.outline; g.fill(); g.lineJoin = 'round'; g.lineWidth = 2; g.stroke();
    });
    dspr(sp, b.x, b.y, 84 * sc, 84 * sc, 0, b.alpha);
  }
  draw() {
    const L = V.L, m = L.menu, t = this.t;
    resetG();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    ctx.drawImage(roomLayer, 0, 0);
    // floaters
    for (const f of this.floaters) {
      const ft = t - f.delay;
      if (ft < 0) continue;
      const a = Math.min(1, ft / 0.4);
      const x = f.fx * L.W, y = f.fy * L.H - f.amt * bobCurve(t + f.ph, f.dur);
      const r = f.rot0 + 0.18 * bobCurve(t + f.ph, f.dur * 1.3);
      dspr(objSpr(f.id, 152), x, y, f.size, f.size, r, a);
    }
    // logo
    const lsc = popInCurve(t - 0.1, 0.2);
    if (t >= 0.1 || true) dspr(uiSpr('logo', 780, 260), m.logo[0], m.logo[1] - (t > 0.44 ? 8 * bobCurve(t - 0.44, 1.4) : 0), 780 * lsc, 260 * lsc, 0, 1);
    // play
    let psc = popInCurve(t - 0.2, 0.2);
    if (t > 0.54) psc *= 1 + 0.04 * bobCurve(t - 0.54, 0.7);
    this.play.draw(psc);
    dtext(this.subText, 36, C.white, C.outline, 3, m.play[0], m.play[1] + 112, 0, 1);
    if (Tuning.isBigMess(this.current)) dspr(bigMessSpr(), m.play[0], m.play[1] + 168, 204, 60, -0.05 + 0.1 * bobCurve(t, 0.6), 1);
    // packs card
    dspr(panelSpr('card', 440, 300, 34, 'rgba(255,248,236,0.92)', C.outline, 5), m.packs[0], m.packs[1], 445, 305, 0, 1);
    dtext('Booster Packs', 32, C.outline, null, 0, m.packs[0], m.packs[1] - 118, 0, 1);
    this.opener.draw();
    // grid
    dspr(panelSpr('grid', GRID_W, GRID_H, 40, 'rgba(255,248,236,0.93)', C.outline, 6), m.grid[0], m.grid[1], GRID_W + 6, GRID_H + 6, 0, 1);
    dtext(this.pageText, 38, C.outline, null, 0, m.grid[0], m.grid[1] - GRID_H / 2 + 50, 0, 1);
    for (const c of this.cells) {
      const sp = this.cellSpr(c);
      let y = c.y;
      if (c.current) y -= 6 * bobCurve(t, 0.6);
      const sc = c.btn.scale;
      dspr(sp, c.x + c.ox, y + 14 * sc - 14, 140 * sc, 160 * sc, 0, c.alpha);
    }
    this.left.draw(); this.right.draw();
    // page dots
    for (let i = 0; i < PAGE_COUNT; i++) {
      const sp = getSprite(i === this.page ? 'dotOn' : 'dotOff', 20, 20, (g) => {
        g.beginPath(); g.arc(10, 10, 7, 0, Math.PI * 2); g.fillStyle = i === this.page ? C.coral : '#e6d6c4'; g.fill();
        g.lineWidth = 2.5; g.strokeStyle = C.outline; g.stroke();
      });
      dspr(sp, m.grid[0] + (i - (PAGE_COUNT - 1) / 2) * 30, m.grid[1] + GRID_H / 2 - 32, 20, 20, 0, 1);
    }
    drawParticles(1);
  }
}

// ---------------------------------------------------------------------------
// Loading screen
// ---------------------------------------------------------------------------
class LoadingScene {
  constructor() { this.name = 'loading'; this.t = 0; this.progress = 0; this.shown = 0; }
  enter() {}
  onView() {}
  update(dt) { this.t += dt; this.shown += (this.progress - this.shown) * Math.min(1, dt * 10); }
  pointerDown() { return null; }
  pointerMove() {}
  keyDown() {}
  draw() {
    const L = V.L;
    fillScreen(C.cream, 1);
    resetG();
    // soft polka dots
    const cx = L.W / 2, cy = L.H / 2;
    if (IMG.logo) {
      const sc = popInCurve(this.t, 0.4);
      dspr(uiSpr('logo', 780, 260), cx, cy - 170 - 6 * bobCurve(this.t, 0.9), 780 * sc, 260 * sc, 0, 1);
    } else {
      dtext('Tidy Up', 120, C.butter, C.outline, 7, cx, cy - 170, 0, 1);
    }
    // bouncing box
    if (IMG.box_open) {
      const b = bobCurve(this.t, 0.35);
      const sq = 1 - 0.08 * (1 - b);
      dsprXY(uiSpr('box_open', 210, 182), cx, cy + 60 - 40 * b, 210, 182, 0, 2 - sq, sq, 1);
    }
    // progress bar
    const w = 640, h = 44, x = cx - w / 2, y = cy + 210;
    baseT();
    ctx.globalAlpha = 1;
    roundRectPath(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = '#f3e2c8'; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = C.outline;
    const fw = Math.max(h, w * this.shown);
    roundRectPath(ctx, x, y, fw, h, h / 2);
    ctx.fillStyle = C.mint; ctx.fill();
    roundRectPath(ctx, x + 10, y + 7, Math.max(0, fw - 20), 9, 4.5);
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fill();
    roundRectPath(ctx, x, y, w, h, h / 2);
    ctx.stroke();
    dtext('Tidying up... ' + Math.round(this.shown * 100) + '%', 34, C.outline, null, 0, cx, y + h + 46, 0, 1);
  }
}

// ---------------------------------------------------------------------------
// Scene management, transitions
// ---------------------------------------------------------------------------
let scene = new LoadingScene();
const trans = { a: 0, phase: 0, next: null };
let skipDt = true;
function goto(factory) {
  if (trans.phase !== 0) return;
  trans.phase = 1; trans.next = factory;
  if (pressed.btn) { pressed.btn.pressed = false; pressed.btn = null; }
}
function goHome() { if (scene.isLeaving) return; scene.isLeaving = true; goto(() => new MenuScene()); }
function goToLevel(n) { if (scene.isLeaving) return; scene.isLeaving = true; goto(() => new GameScene(n)); }
function updateTransition(dt) {
  if (trans.phase === 1) {
    trans.a += dt / 0.2;
    if (trans.a >= 1) {
      trans.a = 1;
      clearTweens(); clearParticles();
      scene = trans.next();
      trans.next = null;
      scene.enter();
      trans.phase = 2;
      skipDt = true;
    }
  } else if (trans.phase === 2) {
    trans.a -= dt / 0.25;
    if (trans.a <= 0) { trans.a = 0; trans.phase = 0; }
  }
}
function onViewChanged(oriented) {
  if (scene && scene.onView) scene.onView(oriented);
}

// ---------------------------------------------------------------------------
// Input (Pointer Events)
// ---------------------------------------------------------------------------
const ptr = { x: 0, y: 0 };
const pressed = { btn: null, id: -1, x: 0, y: 0 };
let audioPrimed = false;
function primeAudio() { Sound.unlock(); audioPrimed = !!(Sound.ctx && Sound.ctx.state === 'running'); }
function buttonContains(b, x, y) {
  if (b.popup) { popupLocal(b.popup, x, y, tmpLocal); return b.hit(tmpLocal.x, tmpLocal.y); }
  return b.hit(x, y);
}
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (!audioPrimed) primeAudio();
  if (trans.phase !== 0) return;
  toLogical(e.clientX, e.clientY, ptr);
  const b = scene.pointerDown(ptr.x, ptr.y, e.pointerType);
  if (b && !pressed.btn) {
    pressed.btn = b; pressed.id = e.pointerId; pressed.x = ptr.x; pressed.y = ptr.y;
    b.pressed = true;
    if (b.sound) Sound.play('tap');
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  }
}, { passive: false });
canvas.addEventListener('pointermove', (e) => {
  toLogical(e.clientX, e.clientY, ptr);
  if (trans.phase === 0) scene.pointerMove(ptr.x, ptr.y, e.pointerType);
}, { passive: true });
function release(e, cancel) {
  if (!audioPrimed) primeAudio();
  toLogical(e.clientX, e.clientY, ptr);
  const b = pressed.btn;
  if (b && e.pointerId === pressed.id) {
    pressed.btn = null;
    b.pressed = false;
    const swiped = scene.swipe ? scene.swipe(pressed.x, pressed.y, ptr.x, ptr.y) : false;
    if (!cancel && !swiped && trans.phase === 0 && buttonContains(b, ptr.x, ptr.y) && b.onTap) b.onTap();
  } else if (!b && scene.pointerUp) scene.pointerUp(ptr.x, ptr.y);
}
canvas.addEventListener('pointerup', (e) => release(e, false));
canvas.addEventListener('pointercancel', (e) => release(e, true));
canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && trans.phase === 0) scene.pointerMove(-9999, -9999, 'mouse'); });
// iOS: block callouts, magnifier, double-tap zoom, pinch & scroll bounce
canvas.addEventListener('touchstart', (e) => { e.preventDefault(); }, { passive: false });
canvas.addEventListener('touchend', (e) => { e.preventDefault(); if (!audioPrimed) primeAudio(); }, { passive: false });
document.addEventListener('touchmove', (e) => { e.preventDefault(); }, { passive: false });
for (const ev of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick', 'contextmenu', 'selectstart']) {
  document.addEventListener(ev, (e) => { e.preventDefault(); }, { passive: false });
}
window.addEventListener('keydown', (e) => {
  if (!audioPrimed) primeAudio();
  if (e.key === ' ' || e.key.indexOf('Arrow') === 0) e.preventDefault();
  if (trans.phase === 0 && scene.keyDown) scene.keyDown(e);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (scene.onHidden) scene.onHidden();
    Sound.suspend();
  } else {
    Sound.resume();
    skipDt = true;
  }
});

// ---------------------------------------------------------------------------
// Frame timing stats (exposed through window.__tidy.perf)
// ---------------------------------------------------------------------------
const PERF = {
  N: 2400, idx: 0, n: 0, iv: new Float32Array(2400), work: new Float32Array(2400), last: 0, rebuilds: 0,
  reset() { this.idx = 0; this.n = 0; this.rebuilds = 0; this.last = 0; },
  push(interval, work) {
    this.iv[this.idx] = interval; this.work[this.idx] = work;
    this.idx = (this.idx + 1) % this.N; if (this.n < this.N) this.n++;
  },
  stats() {
    const pick = (arr) => {
      const a = Array.prototype.slice.call(arr, 0, this.n).sort((x, y) => x - y);
      if (!a.length) return { avg: 0, p95: 0, max: 0 };
      const sum = a.reduce((s, v) => s + v, 0);
      return { avg: +(sum / a.length).toFixed(3), p95: +a[Math.min(a.length - 1, Math.floor(a.length * 0.95))].toFixed(3), max: +a[a.length - 1].toFixed(3) };
    };
    return { frames: this.n, frameInterval: pick(this.iv), workMs: pick(this.work), worldRebuilds: this.rebuilds };
  }
};

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
let lastNow = 0, pollCount = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const t0 = performance.now();
  if (!V.dirty && (++pollCount % 30) === 0) {
    const w = document.documentElement.clientWidth, h = document.documentElement.clientHeight;
    if (w !== V.cssW || h !== V.cssH || Math.min(window.devicePixelRatio || 1, 2) !== V.dpr) V.dirty = true;
  }
  if (V.dirty) applyResize();
  let dt = (now - lastNow) / 1000;
  const interval = now - lastNow;
  lastNow = now;
  if (skipDt || !(dt > 0)) { dt = 1 / 60; skipDt = false; }
  if (dt > 0.1) dt = 0.1;
  updateTweens(dt);
  updateParticles(dt);
  scene.update(dt);
  updateTransition(dt);
  scene.draw();
  if (trans.a > 0) fillScreen(C.cream, trans.a);
  ctx.globalAlpha = 1;
  if (interval > 0 && interval < 1000) PERF.push(interval, performance.now() - t0);
}

// ---------------------------------------------------------------------------
// Boot: preload & decode every image behind the loading screen
// ---------------------------------------------------------------------------
async function boot() {
  applyResize();
  requestAnimationFrame((t) => { lastNow = t; frame(t); });
  await Promise.all([loadImage('logo', 'assets/ui/logo.png'), loadImage('box_open', 'assets/ui/box_open.png')]);
  const jobs = [];
  for (const n of UI_NAMES) if (!IMG[n]) jobs.push(['ui', n]);
  for (const r of ROOMS) jobs.push(['room', r]);
  for (const id of ALL_OBJECTS) jobs.push(['obj', id]);
  let done = 0;
  const total = jobs.length;
  const loading = scene;
  await Promise.all(jobs.map(j => {
    const src = j[0] === 'ui' ? 'assets/ui/' + j[1] + '.png' : j[0] === 'room' ? 'assets/rooms/' + j[1] + '.jpg' : 'assets/objects/' + j[1] + '.png';
    return loadImage(j[1], src).then(() => { done++; loading.progress = done / total * 0.95; });
  }));
  buildMasks();
  loading.progress = 1;
  await new Promise(r => setTimeout(r, 380));
  goto(() => new MenuScene());
}

// ---------------------------------------------------------------------------
// Debug / test hook (read-only helpers + tap coordinates; harmless)
// ---------------------------------------------------------------------------
window.__tidy = {
  scene: () => scene.name,
  state() {
    const s = { scene: scene.name, orientation: V.portrait ? 'portrait' : 'landscape', transition: trans.phase };
    if (scene.name === 'game') {
      const g = scene;
      Object.assign(s, {
        level: g.level.number, phase: g.phase, timeLeft: +g.timeLeft.toFixed(2), traySlots: g.traySlots,
        tray: g.trayItems.map(o => o.cat), completedBoxes: g.completedBoxes, queue: g.level.queue.slice(), target: g.level.target,
        boxes: g.boxes.map(b => ({ cat: b.cat, landed: b.landed, reserved: b.reserved, state: b.state, closed: b.closed })),
        pile: g.items.filter(o => o.state === ST_PILE).length, flying: g.flying.length,
        popup: g.popup ? (g.popup.kind + (g.popup.page ? ':' + g.popup.page : '')) : null,
        boosters: g.bCount.slice(), hinted: g.hinted ? g.hinted.id : null, warning: g.warningLevel
      });
    } else if (scene.name === 'menu') {
      Object.assign(s, { page: scene.page, pageText: scene.pageText, unlocked: Store.unlockedLevel, packs: Store.packs });
    }
    return s;
  },
  items() {
    if (scene.name !== 'game') return [];
    const g = scene, out = [];
    for (let i = g.pileOrder.length - 1; i >= 0; i--) {
      const o = g.pileOrder[i];
      if (o.state !== ST_PILE) continue;
      let found = null;
      const c = Math.cos(o.rot), s = Math.sin(o.rot);
      for (let gy = 1; gy < 10 && !found; gy++) for (let gx = 1; gx < 10 && !found; gx++) {
        const u = gx / 10, v = gy / 10;
        if (o.mask[((v * MASK_RES) | 0) * MASK_RES + ((u * MASK_RES) | 0)] < 150) continue;
        const lx = (u - 0.5) * o.size * o.vs, ly = (v - 0.5) * o.size * o.vs;
        const x = o.x + c * lx - s * ly, y = o.y + s * lx + c * ly;
        if (g.topItemAt(x, y) === o) found = toClient(x, y);
      }
      out.push({ id: o.id, cat: o.cat, z: o.z, fits: !!g.acceptingBox(o.cat), hittable: !!found, x: found ? found.x : null, y: found ? found.y : null });
    }
    return out;
  },
  buttons() {
    let list = [];
    const abs = (b, p) => {
      if (p) { const ps = popupScale(p); return toClient(V.cx + b.x * ps, V.cy + b.y * ps); }
      return toClient(b.x, b.y);
    };
    if (scene.name === 'game') {
      const g = scene;
      if (g.popup) {
        list = g.popup.buttons.map(b => Object.assign({ name: b.name, enabled: b.enabled }, abs(b, g.popup)));
        if (g.popup.opener) list.push(Object.assign({ name: 'Booster Pack', enabled: g.popup.opener.button.enabled }, abs(g.popup.opener.button)));
      } else {
        list = [g.gearBtn].concat(g.boosterBtns).map(b => Object.assign({ name: b.name, enabled: b.enabled }, abs(b)));
      }
    } else if (scene.name === 'menu') {
      list = scene.buttonList().map(b => Object.assign({ name: b.name, enabled: b.enabled }, abs(b)));
    }
    return list;
  },
  perf: () => PERF.stats(),
  perfReset: () => PERF.reset(),
  level: (n) => { const l = makeLevel(n, false); return { queue: l.queue, target: l.target, pile: l.pileObjects.length, time: l.timeLimit, size: l.objectSize }; }
};

boot();
