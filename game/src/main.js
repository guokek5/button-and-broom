// Button & Broom — an original curling game. You skip the red stones against
// a computer skip over a full match of ends: aim the line, choose the handle
// turn, charge the weight, then sweep your stone home. All art is drawn in
// code, all sound is synthesised with WebAudio, nothing is loaded.
import {
  VIEW, SHEET, HOUSE, STONE_R, STONES_PER_END, TEAM_PLAYER, TEAM_AI, PHYSICS,
  makeRng, makeStone, stepStones, clearOutOfPlay, anyMoving, scoreEnd,
  shotStone, simulateShot, chooseAiShot,
} from './logic.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');
const seed = Number(params.get('seed') || 1) || 1;
let rng = makeRng(seed * 7919 + 13);

const TEAM = [
  { name: 'YOU', colour: '#d63a4a', dark: '#8f1f2e', light: '#ff7a86' },
  { name: 'CPU', colour: '#f2b33d', dark: '#a8741a', light: '#ffd27a' },
];
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const DISPLAY = 'Georgia, "Times New Roman", serif';

// ---------------------------------------------------------------- state
const G = {
  screen: 'title',        // title | play | endSummary | gameOver
  phase: 'aim',           // aim | charge | slide | aiThink | aiAim | settle
  paused: false, help: false, muted: false,
  difficulty: 'normal', endsTotal: 8,
  end: 1, hammer: TEAM_PLAYER, throwIndex: 0,
  stones: [], delivered: null, thrown: [0, 0],
  endScores: [], totals: [0, 0],
  aimAngle: -0.05, turn: 1, power: 0.42, chargeDir: 1,
  sweeping: false, aiShot: null, aiTimer: 0, settleTimer: 0,
  message: '', messageSub: '', lastResult: null,
  trail: [], brushTrail: [], particles: [], confetti: [],
  buttons: [], time: 0, shake: 0, extraEnd: false,
};
const mouse = { x: 640, y: 400, down: false };
const keys = new Set();
let sweepHeld = false;

function say(text) { statusEl.textContent = text; }
function setMessage(main, sub = '') { G.message = main; G.messageSub = sub; say(main); }

function currentTeam() {
  const starter = 1 - G.hammer;
  return G.throwIndex % 2 === 0 ? starter : 1 - starter;
}

function startMatch() {
  rng = makeRng((seed * 7919 + 13) ^ (Date.now() & 0xffff));
  G.end = 1; G.endScores = []; G.totals = [0, 0]; G.extraEnd = false;
  G.hammer = rng() < 0.5 ? TEAM_PLAYER : TEAM_AI;
  G.screen = 'play';
  startEnd();
  setMessage(G.hammer === TEAM_PLAYER ? 'You won the toss — you hold the hammer.' : 'CPU won the toss and holds the hammer.',
    'Last stone of the end is a real edge. Make it count.');
}

function startEnd() {
  G.stones = []; G.delivered = null; G.throwIndex = 0; G.thrown = [0, 0];
  G.trail = []; G.brushTrail = []; G.particles = []; G.lastResult = null;
  beginThrow();
}

function beginThrow() {
  G.sweeping = false; sweepHeld = false; G.aiShot = null;
  const team = currentTeam();
  if (team === TEAM_PLAYER) {
    G.phase = 'aim';
    G.aimAngle = -G.turn * 0.055;
    G.power = 0.42;
    const left = STONES_PER_END - G.thrown[TEAM_PLAYER];
    setMessage(`Your stone — ${left} left this end${G.hammer === TEAM_PLAYER && left === 1 ? ' · THE HAMMER' : ''}`,
      'Mouse aims · Q/E handle turn · hold & release for weight');
  } else {
    G.phase = 'aiThink'; G.aiTimer = 0.85;
    setMessage('CPU skip is reading the house…', '');
  }
}

function deliver(team, angle, speed, turn) {
  const stone = makeStone(team, SHEET.hackX, SHEET.centreY);
  stone.vx = Math.cos(angle) * speed;
  stone.vy = Math.sin(angle) * speed;
  stone.turn = turn;
  stone.spin = turn * 0.55;
  stone.moving = true; stone.delivered = true;
  G.stones.push(stone);
  G.delivered = stone;
  G.thrown[team] += 1;
  G.trail = []; G.brushTrail = [];
  G.phase = 'slide';
  audio.slideStart();
  if (team === TEAM_PLAYER) {
    setMessage('Away it goes!', 'Hold mouse / Space to SWEEP it farther');
  }
}

function finishThrow() {
  audio.slideStop();
  clearOutOfPlay(G.stones, G.delivered);
  const hogged = G.delivered && G.delivered.out && !G.delivered.touched && G.delivered.x + STONE_R < SHEET.hogX;
  G.throwIndex += 1;
  if (G.throwIndex >= STONES_PER_END * 2) { finishEnd(); return; }
  if (hogged) setMessage('Hogged! It never crossed the hog line, so it comes off.', '');
  beginThrow();
  if (hogged && currentTeam() === TEAM_PLAYER) {
    setMessage('Hogged! Too light — that one comes off.', 'Give the next one a touch more weight.');
  }
}

function finishEnd() {
  const result = scoreEnd(G.stones);
  G.lastResult = result;
  const row = [0, 0];
  if (result.team >= 0) { row[result.team] = result.points; G.totals[result.team] += result.points; }
  G.endScores.push(row);
  // Hammer passes to the team that did not score; a blank end keeps it.
  if (result.team >= 0) G.hammer = 1 - result.team;
  const tied = G.totals[0] === G.totals[1];
  if (G.end >= G.endsTotal && !tied) {
    G.screen = 'gameOver';
    spawnConfetti();
    audio.chime(G.totals[TEAM_PLAYER] > G.totals[TEAM_AI]);
    setMessage(G.totals[TEAM_PLAYER] > G.totals[TEAM_AI] ? 'You win the match!' : 'CPU wins the match.', '');
  } else {
    G.screen = 'endSummary';
    if (result.team === TEAM_PLAYER) audio.chime(true);
    else if (result.team === TEAM_AI) audio.chime(false);
    setMessage(result.team === -1 ? `End ${G.end} is blank.` :
      `${TEAM[result.team].name} score${result.team === TEAM_PLAYER ? '' : 's'} ${result.points} in end ${G.end}.`, '');
  }
  say(G.message);
}

function nextEnd() {
  if (G.end >= G.endsTotal && G.totals[0] === G.totals[1]) {
    G.endsTotal += 1; G.extraEnd = true;
    G.end += 1; G.screen = 'play'; startEnd();
    setMessage('Tied — extra end! Winner takes the match.', '');
    return;
  }
  G.end += 1; G.screen = 'play'; startEnd();
}

// ---------------------------------------------------------------- audio
const audio = {
  ctx: null, master: null, slideGain: null, sweepGain: null,
  ensure() {
    if (this.ctx || shotMode) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = G.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      this.noise = buffer;
      const mkLoop = (freq, q) => {
        const src = this.ctx.createBufferSource();
        src.buffer = buffer; src.loop = true;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = q;
        const gain = this.ctx.createGain(); gain.gain.value = 0;
        src.connect(filter); filter.connect(gain); gain.connect(this.master);
        src.start();
        return gain;
      };
      this.slideGain = mkLoop(240, 0.7);
      this.sweepGain = mkLoop(2400, 0.6);
    } catch { this.ctx = null; }
  },
  setMuted(m) { if (this.master) this.master.gain.value = m ? 0 : 0.55; },
  slideStart() { /* gain follows speed in update */ },
  slideStop() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.slideGain.gain.setTargetAtTime(0, t, 0.08);
    this.sweepGain.gain.setTargetAtTime(0, t, 0.05);
  },
  slideLevel(speed, sweeping) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.slideGain.gain.setTargetAtTime(Math.min(0.16, speed / 2600), t, 0.06);
    this.sweepGain.gain.setTargetAtTime(sweeping ? 0.11 : 0, t, 0.04);
  },
  clack(strength) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass'; filter.frequency.value = 1600;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.5 * strength + 0.05, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    src.connect(filter); filter.connect(gain); gain.connect(this.master);
    src.start(t, Math.random()); src.stop(t + 0.16);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine'; osc.frequency.value = 2350 + Math.random() * 500;
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.12 * strength, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(og); og.connect(this.master);
    osc.start(t); osc.stop(t + 0.24);
  },
  click() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle'; osc.frequency.value = 660;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(gain); gain.connect(this.master);
    osc.start(t); osc.stop(t + 0.1);
  },
  chime(good) {
    if (!this.ctx) return;
    const notes = good ? [523, 659, 784, 1047] : [392, 330, 262];
    notes.forEach((freq, i) => {
      const t = this.ctx.currentTime + i * 0.13;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine'; osc.frequency.value = freq;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.16, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      osc.connect(gain); gain.connect(this.master);
      osc.start(t); osc.stop(t + 0.75);
    });
  },
};

// ---------------------------------------------------------------- update
function spawnIceSpray(x, y, n, spread = 90) {
  for (let i = 0; i < n; i += 1) {
    const a = rng() * Math.PI * 2, v = 20 + rng() * spread;
    G.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 18, life: 0.45 + rng() * 0.4, t: 0, r: 1 + rng() * 2.4 });
  }
}
function spawnConfetti() {
  const colours = ['#d63a4a', '#f2b33d', '#7ec8e3', '#ffffff', '#3f7fbf'];
  for (let i = 0; i < 160; i += 1) {
    G.confetti.push({
      x: rng() * VIEW.width, y: -20 - rng() * 420,
      vx: (rng() - 0.5) * 46, vy: 62 + rng() * 95,
      rot: rng() * Math.PI, vr: (rng() - 0.5) * 7,
      w: 5 + rng() * 6, h: 8 + rng() * 8, colour: colours[i % colours.length],
    });
  }
}

function update(dt) {
  G.time += dt;
  for (const p of G.particles) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 130 * dt; }
  G.particles = G.particles.filter((p) => p.t < p.life);
  for (const c of G.confetti) {
    c.x += c.vx * dt + Math.sin(G.time * 2 + c.rot) * 22 * dt;
    c.y += c.vy * dt; c.rot += c.vr * dt;
    if (c.y > VIEW.height + 24) { c.y = -24; c.x = rng() * VIEW.width; }
  }
  for (const b of G.brushTrail) b.age += dt;
  G.brushTrail = G.brushTrail.filter((b) => b.age < 3.2);
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 2.4);
  if (G.screen !== 'play' || G.paused || G.help) return;

  if (G.phase === 'charge') {
    G.power += G.chargeDir * dt * 0.62;
    if (G.power >= 1) { G.power = 1; G.chargeDir = -1; }
    if (G.power <= 0.02) { G.power = 0.02; G.chargeDir = 1; }
  } else if (G.phase === 'aiThink') {
    G.aiTimer -= dt;
    if (G.aiTimer <= 0) {
      const left = STONES_PER_END - G.thrown[TEAM_AI];
      G.aiShot = chooseAiShot(G.stones, left, G.hammer === TEAM_AI, G.difficulty, rng);
      G.phase = 'aiAim'; G.aiTimer = 1.0;
      setMessage(`CPU ${G.aiShot.label}…`, '');
    }
  } else if (G.phase === 'aiAim') {
    G.aiTimer -= dt;
    if (G.aiTimer <= 0) deliver(TEAM_AI, G.aiShot.angle, G.aiShot.speed, G.aiShot.turn);
  } else if (G.phase === 'slide') {
    const stone = G.delivered;
    const speed = Math.hypot(stone.vx, stone.vy);
    // Who sweeps: the player for their own stone; the CPU by skill and need.
    if (stone.team === TEAM_PLAYER) {
      G.sweeping = sweepHeld && stone.moving && speed > 26;
    } else {
      const wants = G.aiShot && G.aiShot.kind !== 'takeout' && stone.moving &&
        speed > 55 && speed < 185 && stone.x < HOUSE.x - 30;
      G.sweeping = Boolean(wants && G.aiShot.sweepSkill > 0.3);
    }
    const events = stepStones(G.stones, dt, G.sweeping, stone);
    for (const e of events) {
      audio.clack(e.strength);
      spawnIceSpray(e.x, e.y, Math.round(6 + e.strength * 22));
      if (e.strength > 0.55) G.shake = Math.min(1, e.strength);
    }
    // Stones that leave the sheet are out at once.
    for (const s of G.stones) {
      if (!s.out && (s.x - STONE_R > SHEET.backX || s.y - STONE_R < SHEET.top || s.y + STONE_R > SHEET.bottom)) {
        s.out = true; s.moving = false;
      }
    }
    if (stone.moving) {
      G.trail.push({ x: stone.x, y: stone.y });
      if (G.trail.length > 240) G.trail.shift();
      if (G.sweeping) {
        const dir = Math.atan2(stone.vy, stone.vx);
        const fx = stone.x + Math.cos(dir) * (STONE_R + 9);
        const fy = stone.y + Math.sin(dir) * (STONE_R + 9);
        G.brushTrail.push({ x: fx, y: fy, dir, age: 0, phase: Math.sin(G.time * 26) });
        if (rng() < 0.75) spawnIceSpray(fx, fy, 2, 55);
      }
    }
    audio.slideLevel(stone.moving ? speed : 0, G.sweeping);
    if (!anyMoving(G.stones)) {
      G.phase = 'settle'; G.settleTimer = 0.75; G.sweeping = false;
      audio.slideStop();
    }
  } else if (G.phase === 'settle') {
    G.settleTimer -= dt;
    if (G.settleTimer <= 0) finishThrow();
  }
}

// ---------------------------------------------------------------- rendering
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, colour, align = 'left', weight = 600, font = FONT) {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.fillStyle = colour;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

// Pre-rendered pebbled ice so the sheet has grain without per-frame cost.
const iceCanvas = document.createElement('canvas');
iceCanvas.width = SHEET.right - SHEET.left;
iceCanvas.height = SHEET.bottom - SHEET.top;
(function paintIce() {
  const c = iceCanvas.getContext('2d');
  const w = iceCanvas.width, h = iceCanvas.height;
  const grad = c.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#dceef8'); grad.addColorStop(0.5, '#eef7fc'); grad.addColorStop(1, '#d7e9f4');
  c.fillStyle = grad; c.fillRect(0, 0, w, h);
  const r = makeRng(4242);
  // Long frozen streaks along the sheet.
  for (let i = 0; i < 130; i += 1) {
    c.strokeStyle = `rgba(255,255,255,${0.05 + r() * 0.13})`;
    c.lineWidth = 1 + r() * 5;
    const y = r() * h, x = r() * w * 0.6, len = 140 + r() * 520;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + len, y + (r() - 0.5) * 7); c.stroke();
  }
  for (let i = 0; i < 90; i += 1) {
    c.strokeStyle = `rgba(140,180,210,${0.05 + r() * 0.1})`;
    c.lineWidth = 1 + r() * 3;
    const y = r() * h, x = r() * w * 0.7, len = 100 + r() * 420;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + len, y + (r() - 0.5) * 5); c.stroke();
  }
  // Pebble: thousands of tiny frozen droplets catching the light.
  for (let i = 0; i < 5200; i += 1) {
    const x = r() * w, y = r() * h;
    c.fillStyle = r() < 0.62 ? 'rgba(255,255,255,0.5)' : 'rgba(150,190,220,0.35)';
    c.beginPath(); c.arc(x, y, 0.7 + r() * 1.3, 0, Math.PI * 2); c.fill();
  }
  // Faint skate scratches near the house end.
  for (let i = 0; i < 60; i += 1) {
    c.strokeStyle = `rgba(120,160,195,${0.08 + r() * 0.12})`;
    c.lineWidth = 1;
    const x = w * 0.55 + r() * w * 0.45, y = r() * h;
    c.beginPath(); c.moveTo(x, y);
    c.quadraticCurveTo(x + 24, y + (r() - 0.5) * 30, x + 50 + r() * 60, y + (r() - 0.5) * 40);
    c.stroke();
  }
})();

const crowdDots = (() => {
  const r = makeRng(777);
  const dots = [];
  const tones = ['#2c3e5c', '#3a4f73', '#54455e', '#5e4a3a', '#37586b', '#6b4a52', '#46586e'];
  for (let row = 0; row < 4; row += 1) {
    for (let x = 14; x < VIEW.width - 8; x += 17) {
      dots.push({ x: x + (r() - 0.5) * 7, y: 84 + row * 15 + (r() - 0.5) * 4, r: 4.6 + r() * 1.8, c: tones[Math.floor(r() * tones.length)], a: 0.5 + r() * 0.5 });
    }
  }
  return dots;
})();

function drawArena() {
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  grad.addColorStop(0, '#0d1830'); grad.addColorStop(0.55, '#12233f'); grad.addColorStop(1, '#0a1322');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  // Crowd in the dark above the far boards.
  for (const d of crowdDots) {
    ctx.globalAlpha = d.a;
    ctx.fillStyle = d.c;
    ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Arena light beams.
  for (const bx of [210, 640, 1070]) {
    const beam = ctx.createLinearGradient(bx, 58, bx, SHEET.bottom);
    beam.addColorStop(0, 'rgba(190,220,255,0.13)');
    beam.addColorStop(1, 'rgba(190,220,255,0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(bx - 26, 58); ctx.lineTo(bx + 26, 58);
    ctx.lineTo(bx + 190, SHEET.bottom); ctx.lineTo(bx - 190, SHEET.bottom);
    ctx.closePath(); ctx.fill();
  }
}

const BOARDS = [
  ['FROSTLINE', '#14406e', '#bfe0f5'], ['GRANITE & CO.', '#e8eef4', '#20344d'],
  ['NORTHERN ICE', '#7c2233', '#f6d9de'], ['BROOMWORKS', '#e8eef4', '#5a3d16'],
  ['BUTTON & BROOM CLUB', '#173d2c', '#cfe8d8'], ['PEBBLE & SONS', '#e8eef4', '#31435f'],
];
function drawBoards(y) {
  const w = (SHEET.right - SHEET.left) / BOARDS.length;
  BOARDS.forEach(([label, bg, fg], i) => {
    const x = SHEET.left + i * w;
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, 26);
    ctx.strokeStyle = 'rgba(10,20,40,0.35)';
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 25);
    text(label, x + w / 2, y + 14, 13, fg, 'center', 800);
  });
}

function drawSheet() {
  // Apron of darker ice around the sheet.
  ctx.fillStyle = '#b9d4e6';
  rr(SHEET.left - 14, SHEET.top - 14, SHEET.right - SHEET.left + 28, SHEET.bottom - SHEET.top + 28, 14);
  ctx.fill();
  ctx.drawImage(iceCanvas, SHEET.left, SHEET.top);
  ctx.save();
  ctx.beginPath(); ctx.rect(SHEET.left, SHEET.top, SHEET.right - SHEET.left, SHEET.bottom - SHEET.top); ctx.clip();

  // House rings, painted under the ice.
  const ringColours = ['#2f6fb4', '#f4f9fc', '#c63a4a', '#f4f9fc'];
  HOUSE.radii.forEach((radius, i) => {
    ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = ringColours[i]; ctx.fill();
    ctx.strokeStyle = 'rgba(30,60,95,0.25)'; ctx.lineWidth = 1.5; ctx.stroke();
  });
  ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, 5, 0, Math.PI * 2);
  ctx.fillStyle = '#c63a4a'; ctx.fill();
  // Soft sheen across the house.
  const sheen = ctx.createRadialGradient(HOUSE.x - 60, HOUSE.y - 80, 20, HOUSE.x, HOUSE.y, 210);
  sheen.addColorStop(0, 'rgba(255,255,255,0.34)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, HOUSE.radii[0] + 26, 0, Math.PI * 2); ctx.fill();
  text('12 ft', HOUSE.x, HOUSE.y - HOUSE.radii[0] + 13, 12, 'rgba(255,255,255,0.85)', 'center', 700);
  text('4 ft', HOUSE.x, HOUSE.y - HOUSE.radii[2] + 12, 11, 'rgba(255,255,255,0.9)', 'center', 700);

  // Lines: centre, tee, hog, back.
  ctx.strokeStyle = 'rgba(198,58,74,0.4)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(SHEET.left, SHEET.centreY); ctx.lineTo(SHEET.right, SHEET.centreY); ctx.stroke();
  ctx.strokeStyle = 'rgba(40,80,120,0.55)';
  ctx.beginPath(); ctx.moveTo(SHEET.teeX, SHEET.top); ctx.lineTo(SHEET.teeX, SHEET.bottom); ctx.stroke();
  ctx.fillStyle = 'rgba(198,58,74,0.75)';
  ctx.fillRect(SHEET.hogX - 3, SHEET.top, 6, SHEET.bottom - SHEET.top);
  ctx.fillRect(SHEET.backX - 2, SHEET.top, 4, SHEET.bottom - SHEET.top);
  text('HOG LINE', SHEET.hogX, SHEET.top + 16, 11, 'rgba(150,40,55,0.8)', 'center', 800);
  text('BACK LINE', SHEET.backX, SHEET.top + 16, 11, 'rgba(150,40,55,0.8)', 'center', 800);

  // The hack: two footholds the thrower pushes from.
  for (const dy of [-16, 16]) {
    ctx.fillStyle = '#31435f';
    rr(SHEET.hackX - 26, SHEET.centreY + dy - 6, 34, 12, 5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    rr(SHEET.hackX - 26, SHEET.centreY + dy - 6, 34, 4, 2); ctx.fill();
  }
  text('HACK', SHEET.hackX - 8, SHEET.centreY + 52, 11, 'rgba(50,90,130,0.75)', 'center', 800);

  // Brush trail: frosty streaks where the brooms have been.
  for (const b of G.brushTrail) {
    const fade = Math.max(0, 1 - b.age / 3.2);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.dir + Math.PI / 2);
    ctx.fillStyle = `rgba(255,255,255,${0.42 * fade})`;
    rr(-32, -7 + b.phase * 4, 64, 14, 7); ctx.fill();
    ctx.fillStyle = `rgba(170,215,245,${0.4 * fade})`;
    rr(-24, -4 + b.phase * 4, 48, 8, 4); ctx.fill();
    ctx.restore();
  }
  // Delivered stone's path.
  if (G.trail.length > 1) {
    ctx.strokeStyle = 'rgba(70,130,180,0.35)';
    ctx.lineWidth = 3; ctx.setLineDash([2, 7]); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(G.trail[0].x, G.trail[0].y);
    for (const p of G.trail) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(20,45,75,0.5)'; ctx.lineWidth = 2;
  ctx.strokeRect(SHEET.left, SHEET.top, SHEET.right - SHEET.left, SHEET.bottom - SHEET.top);
  drawBoards(SHEET.top - 40);
  drawBoards(SHEET.bottom + 14);
}

function drawStone(stone, opts = {}) {
  const { x, y } = stone;
  const team = TEAM[stone.team];
  // Shadow.
  ctx.fillStyle = 'rgba(25,55,90,0.32)';
  ctx.beginPath(); ctx.ellipse(x + 4, y + 7, STONE_R + 2, STONE_R * 0.82, 0, 0, Math.PI * 2); ctx.fill();
  // Granite body.
  const body = ctx.createRadialGradient(x - 6, y - 7, 3, x, y, STONE_R + 2);
  body.addColorStop(0, '#9aa4ae'); body.addColorStop(0.55, '#6d767f'); body.addColorStop(1, '#454d55');
  ctx.beginPath(); ctx.arc(x, y, STONE_R, 0, Math.PI * 2);
  ctx.fillStyle = body; ctx.fill();
  ctx.strokeStyle = 'rgba(20,28,36,0.65)'; ctx.lineWidth = 1.4; ctx.stroke();
  // Running band highlight low on the stone.
  ctx.beginPath(); ctx.arc(x, y, STONE_R - 2.5, Math.PI * 0.15, Math.PI * 0.85);
  ctx.strokeStyle = 'rgba(230,240,248,0.55)'; ctx.lineWidth = 2.4; ctx.stroke();
  // Speckles that rotate with the stone.
  ctx.save();
  ctx.translate(x, y); ctx.rotate(stone.angle);
  const speck = makeRng(stone.team * 31 + 7);
  for (let i = 0; i < 16; i += 1) {
    const a = speck() * Math.PI * 2, d = 4 + speck() * (STONE_R - 6);
    ctx.fillStyle = speck() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(30,38,46,0.4)';
    ctx.beginPath(); ctx.arc(Math.cos(a) * d, Math.sin(a) * d, 1 + speck() * 1.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // Coloured top cap and handle.
  const cap = ctx.createRadialGradient(x - 3, y - 4, 2, x, y, 11);
  cap.addColorStop(0, team.light); cap.addColorStop(1, team.dark);
  ctx.beginPath(); ctx.arc(x, y, 10.5, 0, Math.PI * 2);
  ctx.fillStyle = cap; ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.save();
  ctx.translate(x, y); ctx.rotate(stone.angle + (stone.turn || 0) * 0.5);
  ctx.fillStyle = team.dark;
  rr(-11, -3.4, 22, 6.8, 3.4); ctx.fill();
  ctx.fillStyle = team.colour;
  rr(-11, -3.4, 22, 3.2, 1.6); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  rr(-9, -2.8, 18, 1.6, 0.8); ctx.fill();
  ctx.restore();
  if (opts.ring) {
    ctx.beginPath(); ctx.arc(x, y, STONE_R + 6 + Math.sin(G.time * 5) * 1.6, 0, Math.PI * 2);
    ctx.strokeStyle = opts.ring; ctx.lineWidth = 3; ctx.stroke();
  }
}

function drawBrooms(stone) {
  // Two sweepers working either side of the stone's nose.
  const dir = Math.atan2(stone.vy, stone.vx);
  for (const side of [-1, 1]) {
    const sway = Math.sin(G.time * 26 + side * 1.7) * 9;
    const bx = stone.x + Math.cos(dir) * (STONE_R + 12) + Math.cos(dir + Math.PI / 2) * (side * 15 + sway * 0.4);
    const by = stone.y + Math.sin(dir) * (STONE_R + 12) + Math.sin(dir + Math.PI / 2) * (side * 15 + sway * 0.4);
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(dir + side * 0.5 + Math.sin(G.time * 26 + side) * 0.16);
    // Shaft reaching back toward the sweeper.
    ctx.strokeStyle = '#7a5a34'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-46, side * 30); ctx.stroke();
    // Brush head.
    ctx.fillStyle = side < 0 ? '#d63a4a' : '#f2b33d';
    rr(-5, -17, 11, 34, 4); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = -14; i <= 14; i += 5) ctx.fillRect(4, i, 5, 2.4);
    ctx.restore();
  }
}

function drawAimPreview() {
  const charging = G.phase === 'charge';
  const speed = PHYSICS.minSpeed + G.power * (PHYSICS.maxSpeed - PHYSICS.minSpeed);
  const sim = simulateShot(G.stones, G.aimAngle, speed, G.turn, null);
  ctx.save();
  ctx.strokeStyle = charging ? 'rgba(214,58,74,0.85)' : 'rgba(50,95,140,0.55)';
  ctx.lineWidth = 3; ctx.setLineDash([1, 10]); ctx.lineCap = 'round';
  ctx.beginPath();
  sim.path.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();
  ctx.setLineDash([]);
  // Ghost of where it would stop (before any contact changes things).
  ctx.globalAlpha = 0.4;
  drawStone({ team: TEAM_PLAYER, x: sim.stone.x, y: sim.stone.y, angle: 0, turn: G.turn });
  ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.arc(sim.stone.x, sim.stone.y, STONE_R + 5, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(214,58,74,0.6)'; ctx.lineWidth = 2; ctx.stroke();
  // Curl direction arrow at the hack.
  const ax = SHEET.hackX + 64, ay = SHEET.centreY + G.turn * 44;
  ctx.strokeStyle = '#31435f'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(ax, SHEET.centreY, 44, G.turn > 0 ? -0.4 : 0.4, G.turn > 0 ? 0.75 : -0.75, G.turn < 0);
  ctx.stroke();
  ctx.fillStyle = '#31435f';
  ctx.save(); ctx.translate(ax + Math.cos(0.75) * 44, ay); ctx.rotate(G.turn > 0 ? 2.2 : -2.2);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-11, -5); ctx.lineTo(-11, 5); ctx.closePath(); ctx.fill();
  ctx.restore();
  text(G.turn > 0 ? 'curls down' : 'curls up', ax + 6, SHEET.centreY + G.turn * 66, 12, '#31435f', 'left', 700);
  ctx.restore();
}

function button(x, y, w, h, label, id, opts = {}) {
  const hover = mouse.x >= x && mouse.x <= x + w && mouse.y >= y && mouse.y <= y + h;
  ctx.fillStyle = opts.active ? '#d63a4a' : hover ? 'rgba(70,110,160,0.95)' : 'rgba(28,48,78,0.92)';
  rr(x, y, w, h, 9); ctx.fill();
  ctx.strokeStyle = opts.active ? '#ff9aa4' : 'rgba(160,200,240,0.45)';
  ctx.lineWidth = 1.4; ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, opts.size || 16, '#f2f7fc', 'center', 700);
  G.buttons.push({ x, y, w, h, id });
  return hover;
}

function drawHammerIcon(x, y, colour) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(-0.6);
  ctx.fillStyle = colour;
  rr(-2.4, -3, 4.8, 17, 2); ctx.fill();
  rr(-9, -11, 18, 9, 2.5); ctx.fill();
  ctx.restore();
}

function drawScoreboard() {
  // Top bar: identity, scoreboard, end/hammer, small controls.
  ctx.fillStyle = 'rgba(8,16,30,0.88)';
  ctx.fillRect(0, 0, VIEW.width, 64);
  ctx.fillStyle = 'rgba(140,190,235,0.25)';
  ctx.fillRect(0, 64, VIEW.width, 1.5);
  text('BUTTON & BROOM', 22, 25, 19, '#f2f7fc', 'left', 700, DISPLAY);
  text('C U R L I N G', 23, 47, 11, '#8fb6d9', 'left', 700);

  const cols = Math.max(G.endsTotal, G.endScores.length);
  const cellW = Math.min(34, 380 / cols);
  const tableX = 640 - (cols * cellW + 118) / 2;
  const labelW = 62, totalW = 52;
  // Header numbers.
  for (let i = 0; i < cols; i += 1) {
    const x = tableX + labelW + i * cellW;
    const current = G.screen !== 'title' && i === G.end - 1;
    if (current) { ctx.fillStyle = 'rgba(214,58,74,0.35)'; rr(x + 1, 6, cellW - 2, 52, 5); ctx.fill(); }
    text(String(i + 1), x + cellW / 2, 15, 11, current ? '#ffd9dd' : '#7e9dbd', 'center', 700);
  }
  text('TOTAL', tableX + labelW + cols * cellW + totalW / 2, 15, 11, '#7e9dbd', 'center', 700);
  [TEAM_PLAYER, TEAM_AI].forEach((team, row) => {
    const y = row === 0 ? 33 : 52;
    ctx.fillStyle = TEAM[team].colour;
    ctx.beginPath(); ctx.arc(tableX + 9, y, 6.5, 0, Math.PI * 2); ctx.fill();
    text(TEAM[team].name, tableX + 21, y, 13, '#f2f7fc', 'left', 800);
    for (let i = 0; i < cols; i += 1) {
      const x = tableX + labelW + i * cellW;
      const score = G.endScores[i] ? G.endScores[i][team] : null;
      text(score === null ? '·' : String(score), x + cellW / 2, y, 15,
        score ? '#ffffff' : '#5d7896', 'center', score ? 800 : 400);
    }
    text(String(G.totals[team]), tableX + labelW + cols * cellW + totalW / 2, y, 19, '#ffffff', 'center', 800);
    if (G.hammer === team && G.screen !== 'title') {
      drawHammerIcon(tableX + labelW + cols * cellW + totalW + 16, y, TEAM[team].colour);
    }
  });

  // End + hammer readout, right of the board.
  const rx = 966;
  text(G.screen === 'title' ? `${G.endsTotal} ENDS` : `END ${Math.min(G.end, G.endsTotal)} / ${G.endsTotal}${G.extraEnd ? ' +' : ''}`,
    rx, 24, 17, '#f2f7fc', 'left', 800);
  if (G.screen !== 'title') {
    text(`HAMMER: ${TEAM[G.hammer].name}`, rx, 46, 12.5, TEAM[G.hammer].light, 'left', 800);
  } else {
    text(G.difficulty.toUpperCase(), rx, 46, 12.5, '#8fb6d9', 'left', 800);
  }
  button(1128, 12, 40, 40, G.muted ? '✕' : '♪', 'mute', { size: 17 });
  button(1176, 12, 40, 40, '?', 'help', { size: 18 });
  if (G.screen === 'play') button(1080, 12, 40, 40, '❚❚', 'pause', { size: 13 });
}

function weightLabel(power) {
  const speed = PHYSICS.minSpeed + power * (PHYSICS.maxSpeed - PHYSICS.minSpeed);
  if (speed < 215) return 'too light — hog risk';
  if (speed < 272) return 'guard weight';
  if (speed < 322) return 'draw weight';
  if (speed < 385) return 'firm draw / hit-and-roll';
  return 'takeout weight';
}

function drawBottomPanel() {
  const y = 676;
  ctx.fillStyle = 'rgba(8,16,30,0.82)';
  rr(56, y, VIEW.width - 112, 104, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(140,190,235,0.3)'; ctx.lineWidth = 1.2; ctx.stroke();

  // Stones remaining, both teams.
  [TEAM_PLAYER, TEAM_AI].forEach((team, row) => {
    const py = y + 30 + row * 40;
    text(TEAM[team].name, 84, py, 13, TEAM[team].light, 'left', 800);
    for (let i = 0; i < STONES_PER_END; i += 1) {
      const x = 138 + i * 27;
      const left = i < STONES_PER_END - G.thrown[team];
      ctx.beginPath(); ctx.arc(x, py, 10, 0, Math.PI * 2);
      ctx.fillStyle = left ? TEAM[team].colour : 'rgba(120,140,165,0.28)';
      ctx.fill();
      ctx.beginPath(); ctx.arc(x, py, 4.6, 0, Math.PI * 2);
      ctx.fillStyle = left ? TEAM[team].dark : 'rgba(90,110,135,0.35)';
      ctx.fill();
    }
    if (G.hammer === team && G.screen === 'play') {
      drawHammerIcon(138 + STONES_PER_END * 27 + 8, py, TEAM[team].colour);
      text('hammer', 138 + STONES_PER_END * 27 + 22, py, 12, TEAM[team].light, 'left', 700);
    }
  });

  // Message.
  text(G.message, 640, y + 34, 20, '#f2f7fc', 'center', 700);
  if (G.messageSub) text(G.messageSub, 640, y + 60, 13.5, '#9fc0dd', 'center', 500);

  // Power meter (aim/charge) or sweep indicator (slide).
  const mx = 884, mw = 300, my = y + 58;
  if (G.screen === 'play' && (G.phase === 'aim' || G.phase === 'charge')) {
    text('WEIGHT', mx, y + 26, 11, '#8fb6d9', 'left', 800);
    text(weightLabel(G.power), mx + mw, y + 26, 12.5, '#ffd9dd', 'right', 700);
    const grad = ctx.createLinearGradient(mx, 0, mx + mw, 0);
    grad.addColorStop(0, '#3f7fbf'); grad.addColorStop(0.42, '#57b06a');
    grad.addColorStop(0.72, '#f2b33d'); grad.addColorStop(1, '#d63a4a');
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    rr(mx, my - 9, mw, 18, 9); ctx.fill();
    ctx.save(); rr(mx, my - 9, mw, 18, 9); ctx.clip();
    ctx.fillStyle = grad; ctx.fillRect(mx, my - 9, mw * G.power, 18);
    ctx.restore();
    for (const [speed, label] of [[PHYSICS.guardSpeed, 'guard'], [PHYSICS.drawSpeed, 'draw'], [PHYSICS.takeoutSpeed, 'takeout']]) {
      const px = mx + ((speed - PHYSICS.minSpeed) / (PHYSICS.maxSpeed - PHYSICS.minSpeed)) * mw;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(px - 1, my - 13, 2, 26);
      text(label, px, my + 24, 10.5, '#8fb6d9', 'center', 600);
    }
    if (G.phase === 'charge') text('release to throw!', mx + mw / 2, y + 92, 12.5, '#ffd9dd', 'center', 700);
  } else if (G.screen === 'play' && G.phase === 'slide') {
    const mine = G.delivered && G.delivered.team === TEAM_PLAYER;
    text(mine ? (G.sweeping ? 'SWEEPING!' : 'hold mouse / Space to sweep') : (G.sweeping ? 'CPU sweepers at work' : 'CPU stone running…'),
      mx + mw / 2, y + 40, 17, G.sweeping ? '#ffd27a' : '#cfe2f2', 'center', 800);
    const speed = G.delivered ? Math.hypot(G.delivered.vx, G.delivered.vy) : 0;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    rr(mx, my - 7, mw, 14, 7); ctx.fill();
    ctx.fillStyle = '#7ec8e3';
    rr(mx, my - 7, mw * Math.min(1, speed / PHYSICS.maxSpeed), 14, 7); ctx.fill();
    text('stone speed', mx + mw / 2, my + 24, 11, '#8fb6d9', 'center', 600);
  }
}

function panel(w, h) {
  const x = (VIEW.width - w) / 2, y = (VIEW.height - h) / 2;
  ctx.fillStyle = 'rgba(6,12,24,0.55)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.fillStyle = 'rgba(13,26,46,0.96)';
  rr(x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(140,190,235,0.45)'; ctx.lineWidth = 1.6; ctx.stroke();
  return { x, y };
}

function drawTitle() {
  const { x, y } = panel(620, 520);
  const cx = VIEW.width / 2;
  text('BUTTON & BROOM', cx, y + 74, 54, '#f2f7fc', 'center', 700, DISPLAY);
  text('—  C U R L I N G  —', cx, y + 118, 17, '#8fb6d9', 'center', 700);
  text('Skip the red stones. Read the ice, call the turn,', cx, y + 156, 16.5, '#cfe2f2', 'center', 500);
  text('sweep it home — and steal the end if you can.', cx, y + 180, 16.5, '#cfe2f2', 'center', 500);
  // Mini stones as decoration.
  drawStone({ team: TEAM_PLAYER, x: cx - 120, y: y + 226, angle: 0.4, turn: 1 });
  drawStone({ team: TEAM_AI, x: cx + 120, y: y + 226, angle: -0.7, turn: -1 });
  text('vs', cx, y + 226, 20, '#8fb6d9', 'center', 700, DISPLAY);

  text('DIFFICULTY', cx - 190, y + 282, 12, '#8fb6d9', 'center', 800);
  ['easy', 'normal', 'hard'].forEach((d, i) => {
    button(cx - 272 + i * 112, y + 298, 104, 42, d[0].toUpperCase() + d.slice(1), `diff:${d}`,
      { active: G.difficulty === d, size: 15 });
  });
  text('ENDS', cx + 196, y + 282, 12, '#8fb6d9', 'center', 800);
  [4, 6, 8].forEach((n, i) => {
    button(cx + 96 + i * 72, y + 298, 64, 42, String(n), `ends:${n}`, { active: G.endsTotal === n, size: 16 });
  });
  button(cx - 150, y + 368, 300, 60, '▶  PLAY MATCH', 'play', { size: 21 });
  button(cx - 150, y + 442, 300, 46, 'How to play', 'help', { size: 16 });
  text('Mouse + keyboard · sound on for the granite clack', cx, y + 502, 12.5, '#7e9dbd', 'center', 500);
  void x;
}

function drawEndSummary() {
  const result = G.lastResult;
  const { y } = panel(560, 330);
  const cx = VIEW.width / 2;
  const headline = result.team === -1 ? `End ${G.end} — blank` :
    result.team === TEAM_PLAYER ? `You score ${result.points}!` : `CPU scores ${result.points}`;
  text(headline, cx, y + 62, 40, result.team === TEAM_PLAYER ? '#ff9aa4' : '#f2f7fc', 'center', 700, DISPLAY);
  text(result.team === -1
    ? 'Nobody counts. The hammer stays where it is.'
    : 'Only the closest stone’s team counts — one point per stone inside the opponent’s best.',
    cx, y + 104, 14.5, '#cfe2f2', 'center', 500);
  text(`Match score   YOU ${G.totals[0]} — ${G.totals[1]} CPU`, cx, y + 148, 21, '#ffffff', 'center', 800);
  const last = G.end >= G.endsTotal;
  const tied = G.totals[0] === G.totals[1];
  text(last && tied ? 'All square — one extra end decides it.'
    : `Hammer next end: ${TEAM[G.hammer].name}${G.hammer === TEAM_PLAYER ? ' (last stone is yours)' : ''}`,
    cx, y + 184, 15, '#9fc0dd', 'center', 600);
  button(cx - 140, y + 222, 280, 56, last && tied ? 'PLAY EXTRA END' : `END ${G.end + 1}  ▶`, 'nextEnd', { size: 19 });
  text('or press Enter', cx, y + 302, 12.5, '#7e9dbd', 'center', 500);
}

function drawGameOver() {
  const { y } = panel(620, 400);
  const cx = VIEW.width / 2;
  const won = G.totals[TEAM_PLAYER] > G.totals[TEAM_AI];
  text(won ? '🏆 YOU WIN' : 'CPU WINS', cx, y + 72, 52, won ? '#ffd27a' : '#f2f7fc', 'center', 700, DISPLAY);
  text(`Final score   YOU ${G.totals[0]} — ${G.totals[1]} CPU`, cx, y + 132, 24, '#ffffff', 'center', 800);
  text(won ? 'The button was yours all match. The club buys the first round.'
    : 'Out-skipped this time. The ice will be keen again tomorrow.',
    cx, y + 172, 15.5, '#cfe2f2', 'center', 500);
  // Per-end recap.
  const cellW = Math.min(40, 460 / Math.max(1, G.endScores.length));
  const startX = cx - (G.endScores.length * cellW) / 2;
  G.endScores.forEach((row, i) => {
    const x = startX + i * cellW;
    text(String(i + 1), x + cellW / 2, y + 212, 11, '#7e9dbd', 'center', 700);
    text(String(row[0]), x + cellW / 2, y + 234, 16, row[0] ? '#ff9aa4' : '#5d7896', 'center', 800);
    text(String(row[1]), x + cellW / 2, y + 258, 16, row[1] ? '#ffd27a' : '#5d7896', 'center', 800);
  });
  button(cx - 150, y + 292, 300, 56, 'PLAY AGAIN', 'again', { size: 19 });
  text('or press Enter', cx, y + 372, 12.5, '#7e9dbd', 'center', 500);
}

function drawHelp() {
  const { x, y } = panel(760, 600);
  const cx = VIEW.width / 2;
  text('How to play', cx, y + 52, 36, '#f2f7fc', 'center', 700, DISPLAY);
  const lines = [
    ['The game', 'You and the CPU alternate stones, 8 each per end. The team with the'],
    ['', 'hammer throws last. Only the team closest to the button scores —'],
    ['', 'one point for each of its stones nearer than the opponent’s best.'],
    ['Aim', 'Move the mouse to set the line. The dotted arc shows the curl.'],
    ['Handle', 'Q / E (or A / D) flips the turn: the stone curls up or down the sheet.'],
    ['Weight', 'Hold mouse or Space to charge, release to throw. Guard weight'],
    ['', 'stops in front of the house, draw weight reaches the button,'],
    ['', 'takeout weight removes an opponent stone. Too light = hogged.'],
    ['Sweep', 'Hold mouse or Space while your stone runs. Sweeping carries it'],
    ['', 'farther and straightens the curl — rescue a light stone, or hold'],
    ['', 'the line on a takeout. Watch the frosty brush trail you leave.'],
    ['Tactics', 'Guard your shot stone, draw behind cover, freeze onto theirs,'],
    ['', 'or take them out. The CPU does the same — harder skips miss less.'],
    ['Keys', '←/→ fine aim · P pause · R restart · M mute · H help'],
  ];
  lines.forEach(([head, body], i) => {
    const ly = y + 104 + i * 31;
    if (head) text(head, x + 56, ly, 15.5, '#ffd27a', 'left', 800);
    text(body, x + 168, ly, 15.5, '#dcebf7', 'left', 500);
  });
  button(cx - 110, y + 528, 220, 48, 'Back to the ice', 'closeHelp', { size: 16 });
}

function drawPause() {
  const { y } = panel(440, 340);
  const cx = VIEW.width / 2;
  text('Paused', cx, y + 58, 38, '#f2f7fc', 'center', 700, DISPLAY);
  button(cx - 130, y + 104, 260, 52, 'Resume', 'resume', { size: 18 });
  button(cx - 130, y + 168, 260, 52, 'Restart match', 'restart', { size: 18 });
  button(cx - 130, y + 232, 260, 52, 'Quit to title', 'quit', { size: 18 });
}

function draw() {
  G.buttons = [];
  ctx.save();
  if (G.shake > 0) {
    const s = G.shake * 5;
    ctx.translate((rng() - 0.5) * s, (rng() - 0.5) * s);
  }
  drawArena();
  drawSheet();

  // Aim aids under the stones.
  if (G.screen === 'play' && (G.phase === 'aim' || G.phase === 'charge')) {
    drawStone({ team: TEAM_PLAYER, x: SHEET.hackX, y: SHEET.centreY, angle: G.turn * 0.5, turn: G.turn });
    drawAimPreview();
  }
  if (G.screen === 'play' && G.phase === 'aiAim' && G.aiShot) {
    const sim = simulateShot(G.stones, G.aiShot.angle, G.aiShot.speed, G.aiShot.turn, null);
    ctx.strokeStyle = 'rgba(242,179,61,0.65)';
    ctx.lineWidth = 3; ctx.setLineDash([1, 10]); ctx.lineCap = 'round';
    ctx.beginPath();
    sim.path.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke(); ctx.setLineDash([]);
    drawStone({ team: TEAM_AI, x: SHEET.hackX, y: SHEET.centreY, angle: G.aiShot.turn * 0.5, turn: G.aiShot.turn });
  }

  const counting = G.lastResult && (G.screen === 'endSummary' || G.screen === 'gameOver')
    ? new Set(G.lastResult.counting) : new Set();
  const shot = G.screen === 'play' ? shotStone(G.stones) : null;
  const sorted = [...G.stones].filter((s) => !s.out).sort((a, b) => a.y - b.y);
  for (const stone of sorted) {
    drawStone(stone, { ring: counting.has(stone) ? 'rgba(255,210,90,0.95)' : null });
    if (shot && shot.stone === stone && G.phase !== 'slide') {
      text('SHOT', stone.x, stone.y - STONE_R - 13, 10.5, TEAM[stone.team].dark, 'center', 800);
    }
  }
  if (G.screen === 'play' && G.phase === 'slide' && G.sweeping && G.delivered && G.delivered.moving) {
    drawBrooms(G.delivered);
  }
  // Ice spray.
  for (const p of G.particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  drawScoreboard();
  drawBottomPanel();
  if (G.screen === 'title') drawTitle();
  if (G.screen === 'endSummary') drawEndSummary();
  if (G.screen === 'gameOver') {
    for (const c of G.confetti) {
      ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
      ctx.fillStyle = c.colour; ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }
    drawGameOver();
  }
  if (G.paused && G.screen === 'play') drawPause();
  if (G.help) drawHelp();
}

// ---------------------------------------------------------------- input
let viewScale = 1, viewOX = 0, viewOY = 0;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  viewScale = Math.min(canvas.width / VIEW.width, canvas.height / VIEW.height);
  viewOX = (canvas.width - VIEW.width * viewScale) / 2;
  viewOY = (canvas.height - VIEW.height * viewScale) / 2;
}
window.addEventListener('resize', resize);
resize();

function toGame(e) {
  const rect = canvas.getBoundingClientRect();
  const px = (e.clientX - rect.left) * (canvas.width / rect.width);
  const py = (e.clientY - rect.top) * (canvas.height / rect.height);
  mouse.x = (px - viewOX) / viewScale;
  mouse.y = (py - viewOY) / viewScale;
}

function pressButton(id) {
  audio.ensure(); audio.click();
  if (id.startsWith('diff:')) G.difficulty = id.slice(5);
  else if (id.startsWith('ends:')) G.endsTotal = Number(id.slice(5));
  else if (id === 'play' || id === 'again' || id === 'restart') { G.paused = false; startMatch(); }
  else if (id === 'nextEnd') nextEnd();
  else if (id === 'help') G.help = true;
  else if (id === 'closeHelp') G.help = false;
  else if (id === 'pause') G.paused = true;
  else if (id === 'resume') G.paused = false;
  else if (id === 'quit') { G.paused = false; G.screen = 'title'; G.stones = []; G.endScores = []; G.totals = [0, 0]; }
  else if (id === 'mute') { G.muted = !G.muted; audio.setMuted(G.muted); }
}

function pointerDown(e) {
  if (shotMode) return;
  toGame(e);
  audio.ensure();
  if (audio.ctx && audio.ctx.state === 'suspended') audio.ctx.resume();
  mouse.down = true;
  const hit = [...G.buttons].reverse().find((b) =>
    mouse.x >= b.x && mouse.x <= b.x + b.w && mouse.y >= b.y && mouse.y <= b.y + b.h);
  if (hit) { pressButton(hit.id); return; }
  if (G.screen !== 'play' || G.paused || G.help) return;
  if (G.phase === 'aim') {
    G.phase = 'charge'; G.power = 0.02; G.chargeDir = 1;
  } else if (G.phase === 'slide') {
    sweepHeld = true;
  }
}
function pointerUp() {
  if (shotMode) return;
  mouse.down = false;
  sweepHeld = false;
  if (G.screen === 'play' && G.phase === 'charge' && !G.paused && !G.help) {
    const speed = PHYSICS.minSpeed + G.power * (PHYSICS.maxSpeed - PHYSICS.minSpeed);
    deliver(TEAM_PLAYER, G.aimAngle, speed, G.turn);
  }
}
canvas.addEventListener('pointerdown', pointerDown);
window.addEventListener('pointerup', pointerUp);
canvas.addEventListener('pointermove', (e) => {
  toGame(e);
  if (G.screen === 'play' && G.phase === 'aim' && !G.paused && !G.help) {
    const angle = Math.atan2(mouse.y - SHEET.centreY, Math.max(60, mouse.x - SHEET.hackX));
    G.aimAngle = Math.max(-0.17, Math.min(0.17, angle));
  }
});

window.addEventListener('keydown', (e) => {
  if (shotMode) return;
  const key = e.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) e.preventDefault();
  if (e.repeat) return;
  keys.add(key);
  audio.ensure();
  if (key === 'm') { G.muted = !G.muted; audio.setMuted(G.muted); return; }
  if (key === 'h') { G.help = !G.help; return; }
  if (G.help) { if (key === 'escape' || key === 'enter') G.help = false; return; }
  if (key === 'p' || key === 'escape') {
    if (G.screen === 'play') G.paused = !G.paused;
    return;
  }
  if (G.paused) return;
  if (key === 'r' && G.screen !== 'title') { startMatch(); return; }
  if (key === 'enter') {
    if (G.screen === 'title' || G.screen === 'gameOver') startMatch();
    else if (G.screen === 'endSummary') nextEnd();
    return;
  }
  if (G.screen !== 'play') return;
  if (key === 'q' || key === 'a') G.turn = -1;
  if (key === 'e' || key === 'd') G.turn = 1;
  if (key === 'arrowleft') G.aimAngle = Math.max(-0.17, G.aimAngle - 0.004);
  if (key === 'arrowright') G.aimAngle = Math.min(0.17, G.aimAngle + 0.004);
  if (key === 'arrowup') G.turn = -1;
  if (key === 'arrowdown') G.turn = 1;
  if (key === ' ') {
    if (G.phase === 'aim') { G.phase = 'charge'; G.power = 0.02; G.chargeDir = 1; }
    else if (G.phase === 'slide') sweepHeld = true;
  }
  if (key === 's' && G.phase === 'slide') sweepHeld = true;
});
window.addEventListener('keyup', (e) => {
  const key = e.key.toLowerCase();
  keys.delete(key);
  if (key === 's') sweepHeld = mouse.down && G.phase === 'slide';
  if (key === ' ') {
    sweepHeld = false;
    if (G.screen === 'play' && G.phase === 'charge' && !G.paused && !G.help) {
      const speed = PHYSICS.minSpeed + G.power * (PHYSICS.maxSpeed - PHYSICS.minSpeed);
      deliver(TEAM_PLAYER, G.aimAngle, speed, G.turn);
    }
  }
});

// ---------------------------------------------------------------- screenshots
// ?shot=start|play|end&seed=1 stages a deterministic scene through the real
// renderer: title over a dressed sheet, a live end with a stone being swept,
// and the final result. Input and audio stay off in shot mode.
function place(team, x, y, angle = 0) {
  const s = makeStone(team, x, y);
  s.angle = angle; s.touched = true;
  G.stones.push(s);
  return s;
}
function stageShot(name) {
  rng = makeRng(seed * 7919 + 13);
  G.difficulty = 'normal'; G.endsTotal = 8;
  if (name === 'play') {
    G.screen = 'play'; G.phase = 'slide'; G.end = 3; G.hammer = TEAM_PLAYER;
    G.endScores = [[2, 0], [0, 3]]; G.totals = [2, 3];
    G.thrown = [5, 5]; G.throwIndex = 9;
    place(TEAM_AI, HOUSE.x - 118, HOUSE.y - 96, 0.6);          // corner guard
    place(TEAM_PLAYER, HOUSE.x - 168, HOUSE.y + 58, -0.4);     // centre guard
    place(TEAM_PLAYER, HOUSE.x - 18, HOUSE.y + 30, 1.2);       // shot stone
    place(TEAM_AI, HOUSE.x + 44, HOUSE.y - 38, 2.1);
    place(TEAM_PLAYER, HOUSE.x + 88, HOUSE.y + 66, 0.2);
    place(TEAM_AI, HOUSE.x - 62, HOUSE.y - 118, -1.1);
    place(TEAM_AI, HOUSE.x + 128, HOUSE.y - 12, 0.9);
    place(TEAM_PLAYER, HOUSE.x + 30, HOUSE.y + 122, 2.8);
    const running = place(TEAM_PLAYER, 648, 366, 0.8);
    running.vx = 196; running.vy = 14; running.turn = 1; running.moving = true; running.delivered = true;
    G.delivered = running;
    G.sweeping = true;
    G.aiShot = null;
    // The path it has curled along, and the brush trail behind the brooms.
    for (let i = 0; i <= 52; i += 1) {
      const t = i / 52;
      const x = SHEET.hackX + (648 - SHEET.hackX) * t;
      const y = SHEET.centreY - 58 * Math.sin(t * Math.PI * 0.62) + 24 * t * t;
      G.trail.push({ x, y });
      if (i > 16) G.brushTrail.push({ x: x + 26, y: y - 3, dir: 0.05, age: (52 - i) * 0.035, phase: Math.sin(i * 0.95) });
    }
    setMessage('Away it goes!', 'Hold mouse / Space to SWEEP it farther');
  } else if (name === 'aim') {
    G.screen = 'play'; G.phase = 'aim'; G.end = 2; G.hammer = TEAM_AI;
    G.endScores = [[0, 2]]; G.totals = [0, 2];
    G.thrown = [3, 4]; G.throwIndex = 7;
    place(TEAM_AI, HOUSE.x - 14, HOUSE.y - 22, 0.9);           // CPU shot stone
    place(TEAM_PLAYER, HOUSE.x + 58, HOUSE.y + 48, 2.0);
    place(TEAM_AI, HOUSE.x - 176, HOUSE.y - 44, -0.5);         // guard to curl around
    place(TEAM_PLAYER, HOUSE.x - 96, HOUSE.y + 104, 1.3);
    place(TEAM_AI, HOUSE.x + 112, HOUSE.y - 66, 2.6);
    G.turn = 1; G.aimAngle = -0.062; G.power = 0.42;
    setMessage('Your stone — 5 left this end',
      'Mouse aims · Q/E handle turn · hold & release for weight');
  } else if (name === 'end') {
    G.screen = 'gameOver'; G.end = 8; G.hammer = TEAM_AI;
    G.endScores = [[2, 0], [0, 1], [1, 0], [0, 2], [3, 0], [0, 1], [1, 0], [0, 1]];
    G.totals = [7, 5]; G.thrown = [8, 8];
    place(TEAM_PLAYER, HOUSE.x - 8, HOUSE.y + 14, 0.5);
    place(TEAM_PLAYER, HOUSE.x + 52, HOUSE.y - 44, 1.9);
    place(TEAM_AI, HOUSE.x + 96, HOUSE.y + 40, -0.8);
    place(TEAM_AI, HOUSE.x - 120, HOUSE.y - 70, 2.4);
    place(TEAM_PLAYER, HOUSE.x - 190, HOUSE.y + 44, 0.1);
    G.lastResult = scoreEnd(G.stones);
    spawnConfetti();
    for (const c of G.confetti) c.y = rng() * VIEW.height;
    setMessage('You win the match!', '');
  } else {
    G.screen = 'title'; G.end = 1; G.hammer = TEAM_PLAYER;
    G.endScores = []; G.totals = [0, 0]; G.thrown = [0, 0];
    place(TEAM_PLAYER, HOUSE.x - 26, HOUSE.y + 36, 0.7);
    place(TEAM_AI, HOUSE.x + 58, HOUSE.y - 52, 2.2);
    place(TEAM_PLAYER, HOUSE.x - 176, HOUSE.y - 30, -0.3);
    place(TEAM_AI, HOUSE.x + 118, HOUSE.y + 84, 1.4);
    setMessage('Welcome to the club.', '');
  }
  G.time = 2.4; // a fixed clock so pulsing rings and brooms sit still
}
if (shotMode) stageShot(shotMode);

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0a1220';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(viewScale, 0, 0, viewScale, viewOX, viewOY);
  if (!shotMode) update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
