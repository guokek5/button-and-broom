// Button & Broom — pure game logic: sheet geometry, stone physics, scoring and
// the computer skip's shot choice. No DOM, no rendering: main.js draws what
// this module decides, and the same functions are exercised by node tests.
//
// The sheet is drawn sideways (hack on the left, house on the right) in a
// fixed 1280x800 logical space. Distances are stylised rather than to scale:
// a real sheet is far too long and thin to read on one screen.

export const VIEW = { width: 1280, height: 800 };

// Sheet rectangle and the lines that matter for the rules.
export const SHEET = {
  left: 70, right: 1210, top: 168, bottom: 632,
  centreY: 400,
  hackX: 168,          // where every stone is delivered from
  hogX: 430,           // a delivered stone must cross this (or touch a stone)
  teeX: 1012,          // through the centre of the house
  backX: 1178,         // stones fully past this are out of play
};
export const HOUSE = { x: SHEET.teeX, y: SHEET.centreY, radii: [148, 99, 50, 17] };
export const STONE_R = 17;
export const STONES_PER_END = 8;

export const TEAM_PLAYER = 0;
export const TEAM_AI = 1;

// Delivery speeds (px/s). Friction is a constant deceleration, so stopping
// distance is v^2 / (2a): draw weight reaches the button, takeout weight
// carries through the house with plenty left to move another stone.
export const PHYSICS = {
  friction: 52,        // px/s^2 on unswept ice
  sweepFriction: 0.86, // sweeping multiplies friction by this
  sweepCurl: 0.55,     // ...and cuts the curl by more than half
  curlK: 1500,         // lateral accel = curlK / (speed + 55), grows as the stone slows
  restitution: 0.94,   // stone-on-stone, granite is lively
  stopSpeed: 4,        // below this a stone is at rest
  minSpeed: 150,
  maxSpeed: 500,
  drawSpeed: 296,      // stops about on the button from the hack
  guardSpeed: 252,     // stops in front of the house
  takeoutSpeed: 428,   // hits and rolls through
};

/** Deterministic RNG (mulberry32) so ?seed= and screenshot scenes repeat. */
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Speed that stops a stone `distance` px away on unswept ice. */
export function speedForDistance(distance) {
  return Math.sqrt(2 * PHYSICS.friction * Math.max(0, distance));
}

export function makeStone(team, x, y) {
  return {
    team, x, y, vx: 0, vy: 0, turn: 0, angle: 0, spin: 0,
    moving: false, out: false, touched: false, delivered: false,
  };
}

/**
 * Advance every stone by dt seconds. `sweeping` says whether the delivered
 * stone (the only one that may be swept) is being swept this step.
 * Returns a list of collision events {x, y, strength} for sound/particles.
 */
export function stepStones(stones, dt, sweeping, delivered) {
  const events = [];
  // Sub-step so a fast takeout cannot tunnel through a resting stone.
  const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / steps;
  for (let s = 0; s < steps; s += 1) {
    for (const st of stones) {
      if (!st.moving || st.out) continue;
      const speed = Math.hypot(st.vx, st.vy);
      if (speed <= PHYSICS.stopSpeed) { st.vx = 0; st.vy = 0; st.moving = false; continue; }
      const swept = sweeping && st === delivered;
      // Curl: lateral acceleration perpendicular to travel, in the direction
      // of the handle turn, stronger as the stone slows (the classic arc).
      if (st.turn !== 0) {
        const lat = (PHYSICS.curlK / (speed + 55)) * (swept ? PHYSICS.sweepCurl : 1);
        const px = -st.vy / speed, py = st.vx / speed;
        st.vx += px * lat * st.turn * h;
        st.vy += py * lat * st.turn * h;
      }
      // Friction opposes travel.
      const decel = PHYSICS.friction * (swept ? PHYSICS.sweepFriction : 1);
      const ns = Math.max(0, speed - decel * h);
      const scale = speed > 0 ? ns / speed : 0;
      st.vx *= scale; st.vy *= scale;
      st.x += st.vx * h; st.y += st.vy * h;
      st.angle += st.spin * h;
      if (ns <= PHYSICS.stopSpeed) { st.vx = 0; st.vy = 0; st.moving = false; }
    }
    // Collisions: equal masses, exchange the normal component of velocity.
    for (let i = 0; i < stones.length; i += 1) {
      const a = stones[i];
      if (a.out) continue;
      for (let j = i + 1; j < stones.length; j += 1) {
        const b = stones[j];
        if (b.out) continue;
        if (!a.moving && !b.moving) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        const min = STONE_R * 2;
        if (d2 >= min * min || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d, ny = dy / d;
        const overlap = (min - d) / 2;
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const along = rvx * nx + rvy * ny;
        if (along < 0) {
          const impulse = -(1 + PHYSICS.restitution) * along / 2;
          a.vx -= impulse * nx; a.vy -= impulse * ny;
          b.vx += impulse * nx; b.vy += impulse * ny;
          a.moving = Math.hypot(a.vx, a.vy) > PHYSICS.stopSpeed;
          b.moving = Math.hypot(b.vx, b.vy) > PHYSICS.stopSpeed;
          a.touched = true; b.touched = true;
          // A glancing hit sets both stones slowly rotating.
          const tangent = rvx * -ny + rvy * nx;
          a.spin += tangent * 0.004; b.spin -= tangent * 0.004;
          events.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, strength: Math.min(1, -along / 320) });
        }
      }
    }
  }
  return events;
}

/** Remove stones that have left play; returns how many were removed. */
export function clearOutOfPlay(stones, delivered) {
  let removed = 0;
  for (const st of stones) {
    if (st.out || st.moving) continue;
    const pastBack = st.x - STONE_R > SHEET.backX;
    const offSide = st.y - STONE_R < SHEET.top || st.y + STONE_R > SHEET.bottom;
    const hogged = st === delivered && !st.touched && st.x + STONE_R < SHEET.hogX;
    if (pastBack || offSide || hogged) { st.out = true; removed += 1; }
  }
  return removed;
}

export function anyMoving(stones) {
  return stones.some((s) => s.moving && !s.out);
}

/** Stones counting in the house, nearest first. A stone touching the 12-foot counts. */
export function houseStones(stones) {
  return stones
    .filter((s) => !s.out)
    .map((s) => ({ stone: s, dist: Math.hypot(s.x - HOUSE.x, s.y - HOUSE.y) }))
    .filter((e) => e.dist <= HOUSE.radii[0] + STONE_R)
    .sort((a, b) => a.dist - b.dist);
}

/**
 * Curling scoring: only the team with the stone closest to the button scores,
 * one point for each of its stones closer than the opponent's best.
 * Returns { team: 0|1|-1 for a blank end, points, counting: [stones] }.
 */
export function scoreEnd(stones) {
  const ranked = houseStones(stones);
  if (ranked.length === 0) return { team: -1, points: 0, counting: [] };
  const team = ranked[0].stone.team;
  const counting = [];
  for (const entry of ranked) {
    if (entry.stone.team !== team) break;
    counting.push(entry.stone);
  }
  return { team, points: counting.length, counting };
}

/** Who holds shot (closest stone) right now: team, distance, or null. */
export function shotStone(stones) {
  const ranked = houseStones(stones);
  return ranked.length ? { team: ranked[0].stone.team, dist: ranked[0].dist, stone: ranked[0].stone } : null;
}

/**
 * Simulate a delivery on a copy of the stones and report where the delivered
 * stone stops. Used for the aim preview and by the AI to pick a line.
 */
export function simulateShot(stones, angle, speed, turn, sweepPlan) {
  const copies = stones.filter((s) => !s.out).map((s) => ({ ...s, vx: 0, vy: 0, moving: false }));
  const mine = makeStone(-1, SHEET.hackX, SHEET.centreY);
  mine.vx = Math.cos(angle) * speed;
  mine.vy = Math.sin(angle) * speed;
  mine.turn = turn; mine.moving = true; mine.delivered = true;
  copies.push(mine);
  const path = [{ x: mine.x, y: mine.y }];
  let t = 0;
  while (anyMoving(copies) && t < 30) {
    const sweeping = sweepPlan ? sweepPlan(mine, t) : false;
    stepStones(copies, 1 / 60, sweeping, mine);
    t += 1 / 60;
    if (path.length === 0 || Math.hypot(mine.x - path[path.length - 1].x, mine.y - path[path.length - 1].y) > 14) {
      path.push({ x: mine.x, y: mine.y });
    }
  }
  return { stone: mine, stones: copies, path, time: t };
}

const DIFFICULTY = {
  easy: { angleErr: 0.016, speedErr: 0.055, sweep: 0.25 },
  normal: { angleErr: 0.008, speedErr: 0.03, sweep: 0.6 },
  hard: { angleErr: 0.0035, speedErr: 0.014, sweep: 0.9 },
};
export function difficultyParams(name) { return DIFFICULTY[name] || DIFFICULTY.normal; }

function gauss(rng) {
  // Box-Muller, one value.
  const u = Math.max(1e-9, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/**
 * Choose the AI's shot. Strategy, in plain terms:
 *  - opponent holds shot with a stone in the house -> takeout (hit and stay),
 *    unless it is buried behind a guard, then draw around / freeze.
 *  - we hold shot -> guard in front of it, or draw a second counter.
 *  - house empty -> draw to the button (with hammer, a corner guard first).
 * Returns { angle, speed, turn, kind, label } with difficulty error applied.
 */
export function chooseAiShot(stones, stonesLeft, hasHammer, difficulty, rng) {
  const params = difficultyParams(difficulty);
  const ranked = houseStones(stones);
  const guards = stones.filter((s) => !s.out && s.x > SHEET.hogX && s.x < HOUSE.x - HOUSE.radii[0] - STONE_R);
  const myShot = ranked.length > 0 && ranked[0].stone.team === TEAM_AI;
  const oppShot = ranked.length > 0 && ranked[0].stone.team === TEAM_PLAYER;
  let kind = 'draw';
  let targetX = HOUSE.x, targetY = HOUSE.y;
  let speed = PHYSICS.drawSpeed;

  const buried = (stone) => guards.some((g) => Math.abs(g.y - stone.y) < STONE_R * 1.7 && g.x < stone.x - STONE_R);
  if (oppShot && !buried(ranked[0].stone)) {
    kind = 'takeout';
    targetX = ranked[0].stone.x; targetY = ranked[0].stone.y;
    speed = PHYSICS.takeoutSpeed;
  } else if (oppShot) {
    // Buried shot stone: draw in beside it and hope to out-count, or freeze on it.
    kind = 'freeze';
    targetX = ranked[0].stone.x - STONE_R * 1.4;
    targetY = ranked[0].stone.y + (ranked[0].stone.y < HOUSE.y ? STONE_R * 1.2 : -STONE_R * 1.2);
    speed = speedForDistance(targetX - SHEET.hackX) * 1.01;
  } else if (myShot && stonesLeft > 1 && guards.length < 2) {
    kind = 'guard';
    targetX = HOUSE.x - HOUSE.radii[0] - 86;
    targetY = ranked[0].stone.y;
    speed = speedForDistance(targetX - SHEET.hackX);
  } else if (!ranked.length && hasHammer && stonesLeft >= 6) {
    kind = 'guard';
    targetX = HOUSE.x - HOUSE.radii[0] - 70;
    targetY = HOUSE.y + (rng() < 0.5 ? -1 : 1) * 78;
    speed = speedForDistance(targetX - SHEET.hackX);
  } else if (myShot) {
    kind = 'draw';
    targetX = HOUSE.x + 26; targetY = HOUSE.y + (ranked[0].stone.y < HOUSE.y ? 44 : -44);
    speed = speedForDistance(Math.hypot(targetX - SHEET.hackX, targetY - SHEET.centreY));
  } else {
    kind = 'draw';
    targetX = HOUSE.x - 8; targetY = HOUSE.y;
    speed = PHYSICS.drawSpeed;
  }

  // Pick the turn that curls toward the target, then solve the aim line by
  // trying a small fan of angles in simulation and keeping the closest stop
  // (for a takeout, the line that moves the target stone furthest).
  const victimIndex = ranked.length ? stones.filter((s) => !s.out).indexOf(ranked[0].stone) : -1;
  const turn = targetY >= SHEET.centreY ? 1 : -1;
  const baseAngle = Math.atan2(targetY - SHEET.centreY, targetX - SHEET.hackX);
  let best = null;
  for (let i = -14; i <= 14; i += 1) {
    const angle = baseAngle + i * 0.004;
    const sim = simulateShot(stones, angle, speed, turn, null);
    let cost;
    if (kind === 'takeout') {
      const victim = sim.stones[victimIndex];
      const moved = victim ? Math.hypot(victim.x - targetX, victim.y - targetY) : 0;
      const stayed = Math.hypot(sim.stone.x - HOUSE.x, sim.stone.y - HOUSE.y);
      cost = -Math.min(moved, 300) * 1.6 + stayed * 0.8;
    } else {
      cost = Math.hypot(sim.stone.x - targetX, sim.stone.y - targetY);
    }
    if (!best || cost < best.cost) best = { angle, cost };
  }
  const angle = best.angle + gauss(rng) * params.angleErr;
  const finalSpeed = speed * (1 + gauss(rng) * params.speedErr);
  const labels = {
    draw: 'draws to the house', guard: 'puts up a guard',
    takeout: 'calls the takeout', freeze: 'freezes onto your stone',
  };
  return { angle, speed: finalSpeed, turn, kind, label: labels[kind], sweepSkill: params.sweep };
}
