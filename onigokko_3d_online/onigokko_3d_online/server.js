const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 3000;

const WORLD_W = 48;
const WORLD_D = 30;
const HALF_W = WORLD_W / 2;
const HALF_D = WORLD_D / 2;
const JAIL = { x: -HALF_W + 5.2, z: -HALF_D + 4.2, w: 8.6, d: 6.4 };
const SPAWN_GATE = { x: HALF_W - 4.2, z: -HALF_D + 4.2, r: 2.0 };

const RUNNER_DEFS = [
  { id: 'orange', name: 'オレンジ', color: 0xffab19, css: '#ffab19', role: 'runner' },
  { id: 'blue',   name: '青',       color: 0x2563ff, css: '#2563ff', role: 'runner' },
  { id: 'red',    name: '赤',       color: 0xff2b2b, css: '#ff2b2b', role: 'cloner' },
  { id: 'yellow', name: '黃',       color: 0xffdf00, css: '#ffdf00', role: 'runner' },
  { id: 'purple', name: '紫',       color: 0xb100ff, css: '#b100ff', role: 'runner' },
  { id: 'pink',   name: 'ピンク',   color: 0xf23bff, css: '#f23bff', role: 'runner' },
  { id: 'gray',   name: '灰色',     color: 0xc6c6c6, css: '#c6c6c6', role: 'runner' },
  { id: 'white',  name: '白',       color: 0xffffff, css: '#ffffff', role: 'runner' },
  { id: 'green',  name: '緑',       color: 0x00df13, css: '#00df13', role: 'runner' },
  { id: 'cyan',   name: '水色',     color: 0x00e5ff, css: '#00e5ff', role: 'runner' },
];

const DIFF_CONFIG = {
  easy:   { label: 'かんたん',   oniSpeed: 6.4, oniMax: 4, spawnInterval: 16,  chaserMult: 1.0,  runnerSpeed: 10.6, dashMult: 1.65 },
  normal: { label: 'ふつう',     oniSpeed: 7.7, oniMax: 6, spawnInterval: 12,  chaserMult: 1.06, runnerSpeed: 10.3, dashMult: 1.62 },
  hard:   { label: 'むずかしい', oniSpeed: 8.9, oniMax: 8, spawnInterval: 9.5, chaserMult: 1.12, runnerSpeed: 10.1, dashMult: 1.58 },
};

const MAP_DEFS = {
  meadow: {
    label: '草原フィールド',
    obstacles: [
      { x: -8.2, z: -2.6, w: 6.0, d: 1.9, h: 1.6, kind: 'wood' },
      { x: 8.2,  z: 4.0,  w: 6.0, d: 1.9, h: 1.6, kind: 'wood' },
      { x: 0,    z: -7.6, w: 2.6, d: 2.6, h: 2.0, kind: 'bush' },
      { x: 0,    z: 8.2,  w: 2.6, d: 2.6, h: 2.0, kind: 'bush' },
    ]
  },
  park: {
    label: '障害物パーク',
    obstacles: [
      { x: -10.5, z: -3.2, w: 6.4, d: 1.9, h: 1.8, kind: 'wood' },
      { x: 10.5,  z: -4.2, w: 6.4, d: 1.9, h: 1.8, kind: 'wood' },
      { x: -9.5,  z: 6.8,  w: 7.4, d: 1.9, h: 1.8, kind: 'wood' },
      { x: 9.5,   z: 6.6,  w: 7.4, d: 1.9, h: 1.8, kind: 'wood' },
      { x: 0,     z: 0.4,  w: 4.0, d: 4.0, h: 2.2, kind: 'bush' },
      { x: 0,     z: -8.5, w: 2.4, d: 5.5, h: 1.8, kind: 'wood' },
      { x: 0,     z: 9.2,  w: 2.4, d: 5.2, h: 1.8, kind: 'wood' },
    ]
  },
  maze: {
    label: '迷路スクエア',
    obstacles: [
      { x: -10.0, z: -4.8, w: 9.5, d: 1.6, h: 2.2, kind: 'wood' },
      { x: 10.0,  z: -4.8, w: 9.5, d: 1.6, h: 2.2, kind: 'wood' },
      { x: -10.0, z: 5.2,  w: 9.5, d: 1.6, h: 2.2, kind: 'wood' },
      { x: 10.0,  z: 5.2,  w: 9.5, d: 1.6, h: 2.2, kind: 'wood' },
      { x: 0,     z: -6.2, w: 1.6, d: 6.6, h: 2.2, kind: 'wood' },
      { x: 0,     z: 6.2,  w: 1.6, d: 6.6, h: 2.2, kind: 'wood' },
      { x: -13.8, z: -1.6, w: 1.6, d: 4.8, h: 2.2, kind: 'wood' },
      { x: 13.8,  z: 1.8,  w: 1.6, d: 4.8, h: 2.2, kind: 'wood' },
      { x: -5.4,  z: 0.2,  w: 2.2, d: 2.2, h: 2.0, kind: 'bush' },
      { x: 5.4,   z: 0.2,  w: 2.2, d: 2.2, h: 2.0, kind: 'bush' },
    ]
  }
};

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function dist(ax, az, bx, bz) { return Math.hypot(bx - ax, bz - az); }
function rand(min, max) { return Math.random() * (max - min) + min; }

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Connected clients map: clientId -> { ws, id, nickname, slotIndex, input }
let nextClientId = 1;
const clients = new Map();
let hostId = null;

// Shared Game State
const settings = {
  mapKey: 'meadow',
  diffKey: 'normal',
  timeLimit: 100,
};

let phase = 'lobby'; // 'lobby' | 'playing' | 'result'
let obstacles = MAP_DEFS.meadow.obstacles.map(o => ({ ...o }));
let runners = [];
let redClones = [];
let onis = [];
let reviveBtn = null;
let powerup = null;
let timeLeft = 100;
let lastWholeSec = 100;
let elapsed = 0;
let score = 0;
let revivesCount = 0;
let freezeTimer = 0;
let cloneSpawnTimer = 4.2;
let oniSpawnTimer = 10;
let powerupTimer = 6.5;
let lastResult = null;

function broadcast(obj) {
  const data = JSON.stringify(obj);
  for (const c of clients.values()) {
    if (c.ws.readyState === 1) {
      c.ws.send(data);
    }
  }
}

function sendToast(text, tone = 'amber') {
  broadcast({ type: 'toast', text, tone });
}

function sendSfx(name, arg = null) {
  broadcast({ type: 'sfx', name, arg });
}

function getLobbyPayload() {
  const players = [];
  for (const c of clients.values()) {
    players.push({
      id: c.id,
      nickname: c.nickname,
      slotIndex: c.slotIndex,
      isHost: c.id === hostId,
      runnerName: c.slotIndex >= 0 ? RUNNER_DEFS[c.slotIndex].name : '観戦',
      css: c.slotIndex >= 0 ? RUNNER_DEFS[c.slotIndex].css : '#94a3b8',
    });
  }
  return { type: 'lobby', hostId, settings, phase, players };
}

function broadcastLobby() {
  broadcast(getLobbyPayload());
}

function assignFreeSlot(preferredIndex = -1) {
  const used = new Set();
  for (const c of clients.values()) {
    if (c.slotIndex >= 0) used.add(c.slotIndex);
  }
  if (preferredIndex >= 0 && preferredIndex < RUNNER_DEFS.length && !used.has(preferredIndex)) {
    return preferredIndex;
  }
  for (let i = 0; i < RUNNER_DEFS.length; i++) {
    if (!used.has(i)) return i;
  }
  return -1; // spectator if >10 players
}

function resolveObstacles(entity) {
  const r = entity.r;
  entity.x = clamp(entity.x, -HALF_W + 0.9 + r, HALF_W - 0.9 - r);
  entity.z = clamp(entity.z, -HALF_D + 0.9 + r, HALF_D - 0.9 - r);
  for (const ob of obstacles) {
    const minX = ob.x - ob.w / 2;
    const maxX = ob.x + ob.w / 2;
    const minZ = ob.z - ob.d / 2;
    const maxZ = ob.z + ob.d / 2;
    const cx = clamp(entity.x, minX, maxX);
    const cz = clamp(entity.z, minZ, maxZ);
    const dx = entity.x - cx;
    const dz = entity.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      const d = Math.sqrt(d2);
      if (d > 0.0001) {
        const ov = r - d;
        entity.x += (dx / d) * ov;
        entity.z += (dz / d) * ov;
      } else {
        const left = Math.abs(entity.x - minX);
        const right = Math.abs(maxX - entity.x);
        const top = Math.abs(entity.z - minZ);
        const bottom = Math.abs(maxZ - entity.z);
        const m = Math.min(left, right, top, bottom);
        if (m === left) entity.x = minX - r;
        else if (m === right) entity.x = maxX + r;
        else if (m === top) entity.z = minZ - r;
        else entity.z = maxZ + r;
      }
    }
  }
}

function isSpotClear(x, z, r) {
  if (Math.abs(x) > HALF_W - 2.0 - r || Math.abs(z) > HALF_D - 2.0 - r) return false;
  if (x < JAIL.x + JAIL.w / 2 + r + 1.2 && z < JAIL.z + JAIL.d / 2 + r + 1.2) return false;
  if (dist(x, z, SPAWN_GATE.x, SPAWN_GATE.z) < 4.5 + r) return false;
  for (const ob of obstacles) {
    if (x > ob.x - ob.w / 2 - r - 0.5 && x < ob.x + ob.w / 2 + r + 0.5 &&
        z > ob.z - ob.d / 2 - r - 0.5 && z < ob.z + ob.d / 2 + r + 0.5) return false;
  }
  return true;
}

function findSafeSpot(r = 1.0, minOniDist = 6.5) {
  for (let i = 0; i < 60; i++) {
    const x = rand(-HALF_W + 3, HALF_W - 3);
    const z = rand(-HALF_D + 3, HALF_D - 3);
    if (!isSpotClear(x, z, r)) continue;
    let ok = true;
    for (const o of onis) {
      if (dist(x, z, o.x, o.z) < minOniDist) { ok = false; break; }
    }
    if (ok) return { x, z };
  }
  return { x: 0, z: 2.5 };
}

function getJailSpot(idx) {
  const col = idx % 5;
  const row = Math.floor(idx / 5);
  return {
    x: JAIL.x - JAIL.w / 2 + 1.3 + col * 1.5,
    z: JAIL.z - JAIL.d / 2 + 1.8 + row * 2.4,
  };
}

function spawnOni(kind = 'wander') {
  const diff = DIFF_CONFIG[settings.diffKey];
  onis.push({
    id: Math.random().toString(36).slice(2, 9),
    kind,
    x: SPAWN_GATE.x + rand(-0.6, 0.6),
    z: SPAWN_GATE.z + rand(-0.6, 0.6),
    r: kind === 'chaser' ? 1.1 : 0.96,
    speed: diff.oniSpeed * (kind === 'chaser' ? diff.chaserMult : rand(0.88, 1.02)),
    targetX: rand(-HALF_W + 5, HALF_W - 5),
    targetZ: rand(-HALF_D + 5, HALF_D - 5),
    aiTimer: 0,
    angle: Math.PI,
    walkPhase: rand(0, Math.PI * 2),
    spawnAnim: 0.7,
  });
}

function startMatch() {
  const map = MAP_DEFS[settings.mapKey];
  const diff = DIFF_CONFIG[settings.diffKey];
  obstacles = map.obstacles.map(o => ({ ...o }));
  phase = 'playing';
  lastResult = null;
  timeLeft = settings.timeLimit;
  lastWholeSec = settings.timeLimit;
  elapsed = 0;
  score = 0;
  revivesCount = 0;
  freezeTimer = 0;
  cloneSpawnTimer = 4.2;
  oniSpawnTimer = diff.spawnInterval * 0.72;
  powerupTimer = 6.0;
  redClones = [];
  onis = [];
  reviveBtn = null;
  powerup = null;

  runners = RUNNER_DEFS.map((def, i) => {
    const a = (i / RUNNER_DEFS.length) * Math.PI * 2;
    let x = -6 + Math.cos(a) * 5.2;
    let z = 3.5 + Math.sin(a) * 4.2;
    if (!isSpotClear(x, z, 0.9)) {
      const safe = findSafeSpot(0.95, 5);
      x = safe.x; z = safe.z;
    }
    return {
      ...def,
      idx: i,
      x, z, r: 0.88,
      angle: 0,
      caught: false,
      invuln: 2.0,
      shield: false,
      speedBoost: 0,
      stamina: 100,
      dashing: false,
      dashCooldown: 0,
      walkPhase: rand(0, Math.PI * 2),
      aiTarget: { x, z },
      aiTimer: rand(0.3, 1.2),
      moving: false,
    };
  });

  spawnOni('chaser');
  if (settings.diffKey === 'hard') spawnOni('wander');

  broadcast({ type: 'match_start', settings, obstacles });
  sendToast('オンライン対戦スタート！', 'amber');
  sendSfx('revive');
  broadcastLobby();
}

function getClientForSlot(slotIndex) {
  for (const c of clients.values()) {
    if (c.slotIndex === slotIndex) return c;
  }
  return null;
}

function finishMatch(outcome) {
  phase = 'result';
  const aliveCount = runners.filter(r => !r.caught).length;
  if (outcome === 'win') {
    score += aliveCount * 150;
    sendSfx('win');
  } else {
    sendSfx('lose');
  }
  lastResult = {
    outcome,
    score: Math.floor(score),
    aliveCount,
    total: runners.length,
    revivesCount,
    elapsed: Math.floor(elapsed),
    roster: runners.map(r => {
      const owner = getClientForSlot(r.idx);
      return {
        name: owner ? owner.nickname : `${r.name}(CPU)`,
        css: r.css,
        caught: r.caught,
        isHuman: !!owner,
      };
    }),
  };
  broadcast({ type: 'result', result: lastResult });
  broadcastLobby();
}

function tick(dt) {
  if (phase !== 'playing') return;

  const diff = DIFF_CONFIG[settings.diffKey];
  elapsed += dt;
  timeLeft = Math.max(0, timeLeft - dt);

  const whole = Math.ceil(timeLeft);
  if (whole < lastWholeSec) {
    lastWholeSec = whole;
    if (whole <= 10 && whole > 0) sendSfx('tick', whole <= 5);
  }
  if (freezeTimer > 0) freezeTimer = Math.max(0, freezeTimer - dt);

  const aliveRunners = runners.filter(r => !r.caught);
  const humanRunnersAlive = runners.some(r => !r.caught && getClientForSlot(r.idx));
  if (aliveRunners.length > 0) {
    score += dt * (10 + aliveRunners.length * 1.5);
  }

  if (timeLeft <= 0) {
    const anyHumanPlaying = [...clients.values()].some(c => c.slotIndex >= 0);
    finishMatch(humanRunnersAlive || !anyHumanPlaying ? 'win' : 'caught_timeup');
    return;
  }
  if (aliveRunners.length === 0) {
    finishMatch('all_caught');
    return;
  }

  // Oni spawning
  oniSpawnTimer -= dt;
  if (oniSpawnTimer <= 0 && onis.length < diff.oniMax) {
    const nextKind = onis.filter(o => o.kind === 'chaser').length < 2 && onis.length >= 2 ? 'chaser' : 'wander';
    spawnOni(nextKind);
    sendSfx('oniSpawn');
    sendToast(nextKind === 'chaser' ? '追跡鬼が参戦！' : '新しい鬼が出現！', 'red');
    oniSpawnTimer = diff.spawnInterval;
  }

  // Red clones
  const redRunner = runners.find(r => r.role === 'cloner' && !r.caught);
  if (redRunner) {
    cloneSpawnTimer -= dt;
    if (cloneSpawnTimer <= 0 && redClones.length < 6) {
      redClones.push({
        id: Math.random().toString(36).slice(2, 9),
        x: redRunner.x, z: redRunner.z, r: 0.65,
        targetX: rand(-HALF_W + 4, HALF_W - 4),
        targetZ: rand(-HALF_D + 4, HALF_D - 4),
        aiTimer: 0.2, life: 16, angle: 0, walkPhase: 0,
      });
      sendSfx('clone');
      cloneSpawnTimer = 5.4;
    }
  }
  for (let i = redClones.length - 1; i >= 0; i--) {
    const c = redClones[i];
    c.life -= dt;
    c.aiTimer -= dt;
    if (c.aiTimer <= 0 || dist(c.x, c.z, c.targetX, c.targetZ) < 1.6) {
      c.targetX = rand(-HALF_W + 4, HALF_W - 4);
      c.targetZ = rand(-HALF_D + 4, HALF_D - 4);
      c.aiTimer = rand(1.0, 2.0);
    }
    const a = Math.atan2(c.targetX - c.x, c.targetZ - c.z);
    c.x += Math.sin(a) * 8.2 * dt;
    c.z += Math.cos(a) * 8.2 * dt;
    c.angle = a;
    c.walkPhase += dt * 12;
    resolveObstacles(c);
    let popped = false;
    for (const o of onis) {
      if (dist(c.x, c.z, o.x, o.z) < c.r + o.r) { popped = true; break; }
    }
    if (popped || c.life <= 0) redClones.splice(i, 1);
  }

  // Powerups
  powerupTimer -= dt;
  if (!powerup && powerupTimer <= 0) {
    const pos = findSafeSpot(1.0, 5.0);
    const kinds = ['speed', 'shield', 'freeze'];
    powerup = { x: pos.x, z: pos.z, r: 1.05, kind: kinds[Math.floor(Math.random() * kinds.length)], ttl: 16 };
    powerupTimer = rand(12, 18);
  }
  if (powerup) {
    powerup.ttl -= dt;
    if (powerup.ttl <= 0) powerup = null;
  }

  // Runners
  runners.forEach((r, idx) => {
    if (r.invuln > 0) r.invuln = Math.max(0, r.invuln - dt);
    if (r.speedBoost > 0) r.speedBoost = Math.max(0, r.speedBoost - dt);
    if (r.dashCooldown > 0) r.dashCooldown = Math.max(0, r.dashCooldown - dt);

    if (r.caught) {
      const spot = getJailSpot(idx);
      r.x = spot.x + Math.sin(elapsed * 2 + idx) * 0.12;
      r.z = spot.z;
      r.angle = elapsed * 0.8 + idx;
      r.moving = false;
      return;
    }

    const owner = getClientForSlot(idx);
    let ix = 0, iz = 0, wantDash = false;
    if (owner) {
      ix = clamp(Number(owner.input.ix) || 0, -1, 1);
      iz = clamp(Number(owner.input.iz) || 0, -1, 1);
      wantDash = !!owner.input.dash;
    } else {
      let nearestOni = null, minD = Infinity;
      for (const o of onis) {
        const d = dist(r.x, r.z, o.x, o.z);
        if (d < minD) { minD = d; nearestOni = o; }
      }
      if (nearestOni && minD < 8.5) {
        ix = (r.x - nearestOni.x) / (minD || 1) - r.x * 0.03;
        iz = (r.z - nearestOni.z) / (minD || 1) - r.z * 0.03;
        if (minD < 4.5 && r.stamina > 30) wantDash = true;
      } else if (reviveBtn && (idx % 3 === 0 || dist(r.x, r.z, reviveBtn.x, reviveBtn.z) < 9.5)) {
        ix = reviveBtn.x - r.x; iz = reviveBtn.z - r.z;
      } else {
        r.aiTimer -= dt;
        if (r.aiTimer <= 0 || dist(r.x, r.z, r.aiTarget.x, r.aiTarget.z) < 1.8) {
          r.aiTarget = findSafeSpot(r.r, 6.0);
          r.aiTimer = rand(1.1, 2.3);
        }
        ix = r.aiTarget.x - r.x; iz = r.aiTarget.z - r.z;
      }
    }

    const mag = Math.hypot(ix, iz);
    if (mag > 0.01) { ix /= mag; iz /= mag; }
    r.moving = mag > 0.05;

    if (wantDash && r.moving && r.stamina > 8 && r.dashCooldown <= 0) {
      r.dashing = true;
      r.stamina = Math.max(0, r.stamina - 46 * dt);
      if (r.stamina <= 1) r.dashCooldown = 0.7;
    } else {
      r.dashing = false;
      r.stamina = Math.min(100, r.stamina + 24 * dt);
    }

    let spd = diff.runnerSpeed * (owner ? 1.04 : 0.90);
    if (r.dashing) spd *= diff.dashMult;
    if (r.speedBoost > 0) spd *= 1.32;

    r.x += ix * spd * dt;
    r.z += iz * spd * dt;
    if (r.moving) {
      r.angle = Math.atan2(ix, iz);
      r.walkPhase += dt * (r.dashing ? 18 : 11);
    }
    resolveObstacles(r);

    // Revive button
    if (reviveBtn && dist(r.x, r.z, reviveBtn.x, reviveBtn.z) < r.r + reviveBtn.r) {
      let revived = 0;
      runners.forEach(rr => {
        if (rr.caught) {
          rr.caught = false;
          rr.invuln = 3.2;
          const p = findSafeSpot(rr.r, 6.5);
          rr.x = p.x; rr.z = p.z;
          revived++;
        }
      });
      if (revived > 0) {
        revivesCount++;
        score += 250 + revived * 80;
        const label = owner ? owner.nickname : r.name;
        sendToast(`${label}が押した！ 全員復活！`, 'emerald');
        sendSfx('revive');
      }
      reviveBtn = null;
    }

    // Powerup
    if (powerup && dist(r.x, r.z, powerup.x, powerup.z) < r.r + powerup.r + 0.15) {
      const label = owner ? owner.nickname : r.name;
      if (powerup.kind === 'speed') {
        r.speedBoost = 5.0; sendSfx('pickup'); sendToast(`${label} スピードUP！`, 'amber');
      } else if (powerup.kind === 'shield') {
        r.shield = true; sendSfx('pickup'); sendToast(`${label} バリア獲得！`, 'sky');
      } else {
        freezeTimer = 3.6; sendSfx('freeze'); sendToast('鬼が一時フリーズ！', 'sky');
      }
      if (owner) score += 120;
      powerup = null;
    }
  });

  // Oni
  const speedScale = freezeTimer > 0 ? 0.1 : (1 + Math.min(0.28, elapsed / 240));
  onis.forEach(o => {
    if (o.spawnAnim > 0) { o.spawnAnim = Math.max(0, o.spawnAnim - dt); return; }
    let tx = o.targetX, tz = o.targetZ;
    if (o.kind === 'chaser') {
      let best = null, bestD = Infinity;
      for (const r of runners) {
        if (r.caught) continue;
        let d = dist(o.x, o.z, r.x, r.z);
        if (getClientForSlot(r.idx)) d *= 0.88;
        if (d < bestD) { bestD = d; best = r; }
      }
      for (const c of redClones) {
        const d = dist(o.x, o.z, c.x, c.z) * 0.92;
        if (d < bestD) { bestD = d; best = c; }
      }
      if (best) { tx = best.x; tz = best.z; }
    } else {
      o.aiTimer -= dt;
      if (o.aiTimer <= 0 || dist(o.x, o.z, o.targetX, o.targetZ) < 1.8) {
        if (Math.random() < 0.55 && aliveRunners.length > 0) {
          const pick = aliveRunners[Math.floor(Math.random() * aliveRunners.length)];
          o.targetX = clamp(pick.x + rand(-4, 4), -HALF_W + 3, HALF_W - 3);
          o.targetZ = clamp(pick.z + rand(-4, 4), -HALF_D + 3, HALF_D - 3);
        } else {
          o.targetX = rand(-HALF_W + 3, HALF_W - 3);
          o.targetZ = rand(-HALF_D + 3, HALF_D - 3);
        }
        o.aiTimer = rand(1.1, 2.2);
      }
      tx = o.targetX; tz = o.targetZ;
    }

    const dx = tx - o.x, dz = tz - o.z;
    const d = Math.hypot(dx, dz) || 1;
    const spd = o.speed * speedScale;
    o.x += (dx / d) * spd * dt;
    o.z += (dz / d) * spd * dt;
    o.angle = Math.atan2(dx, dz);
    if (freezeTimer <= 0) o.walkPhase += dt * 10;
    resolveObstacles(o);

    if (freezeTimer <= 0) {
      runners.forEach((r, rIdx) => {
        if (r.caught || r.invuln > 0) return;
        if (dist(o.x, o.z, r.x, r.z) < o.r + r.r - 0.15) {
          const owner = getClientForSlot(rIdx);
          const label = owner ? owner.nickname : r.name;
          if (r.shield) {
            r.shield = false; r.invuln = 2.0;
            sendSfx('shieldBreak'); sendToast(`${label} バリア防御！`, 'sky');
          } else {
            r.caught = true; r.dashing = false;
            const spot = getJailSpot(rIdx);
            r.x = spot.x; r.z = spot.z;
            sendSfx('capture'); sendToast(`${label} リタイア！`, 'red');
            if (!reviveBtn) {
              const p = findSafeSpot(1.5, 6.0);
              reviveBtn = { x: p.x, z: p.z, r: 1.45 };
              sendToast('復活ボタンが出現！', 'sky');
            }
          }
        }
      });
    }
  });

  // Oni separation
  for (let i = 0; i < onis.length; i++) {
    for (let j = i + 1; j < onis.length; j++) {
      const a = onis[i], b = onis[j];
      const d = dist(a.x, a.z, b.x, b.z);
      const minSep = a.r + b.r + 0.35;
      if (d > 0.01 && d < minSep) {
        const push = (minSep - d) * 0.5;
        const nx = (b.x - a.x) / d, nz = (b.z - a.z) / d;
        a.x -= nx * push; a.z -= nz * push;
        b.x += nx * push; b.z += nz * push;
      }
    }
  }
}

// 30 Hz simulation + snapshot broadcast
setInterval(() => {
  tick(1 / 30);
  if (phase === 'playing' && clients.size > 0) {
    broadcast({
      type: 'snapshot',
      timeLeft: Number(timeLeft.toFixed(1)),
      score: Math.floor(score),
      freezeTimer: Number(freezeTimer.toFixed(2)),
      reviveBtn,
      powerup: powerup ? { x: powerup.x, z: powerup.z, kind: powerup.kind } : null,
      runners: runners.map(r => {
        const owner = getClientForSlot(r.idx);
        return {
          idx: r.idx,
          x: Number(r.x.toFixed(2)),
          z: Number(r.z.toFixed(2)),
          angle: Number(r.angle.toFixed(2)),
          caught: r.caught,
          invuln: r.invuln > 0,
          shield: r.shield,
          stamina: Math.round(r.stamina),
          moving: r.moving,
          walkPhase: Number(r.walkPhase.toFixed(2)),
          nick: owner ? owner.nickname : '',
        };
      }),
      redClones: redClones.map(c => ({
        id: c.id,
        x: Number(c.x.toFixed(2)),
        z: Number(c.z.toFixed(2)),
        angle: Number(c.angle.toFixed(2)),
        walkPhase: Number(c.walkPhase.toFixed(2)),
      })),
      onis: onis.map(o => ({
        id: o.id,
        kind: o.kind,
        x: Number(o.x.toFixed(2)),
        z: Number(o.z.toFixed(2)),
        angle: Number(o.angle.toFixed(2)),
        walkPhase: Number(o.walkPhase.toFixed(2)),
        spawnAnim: Number(o.spawnAnim.toFixed(2)),
      })),
    });
  }
}, 1000 / 30);

wss.on('connection', (ws) => {
  const id = String(nextClientId++);
  const client = {
    ws,
    id,
    nickname: `Player${id}`,
    slotIndex: -1,
    input: { ix: 0, iz: 0, dash: false },
  };
  clients.set(id, client);
  if (!hostId) hostId = id;

  ws.send(JSON.stringify({ type: 'welcome', id, runnerDefs: RUNNER_DEFS }));
  broadcastLobby();

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }

    if (msg.type === 'join') {
      const nick = String(msg.nickname || '').trim().slice(0, 12) || `Player${id}`;
      client.nickname = nick;
      client.slotIndex = assignFreeSlot(Number.isInteger(msg.slotIndex) ? msg.slotIndex : -1);
      broadcastLobby();
      if (phase === 'playing') {
        ws.send(JSON.stringify({ type: 'match_start', settings, obstacles }));
      }
      sendToast(`${nick} が参加しました！`, 'sky');
    } else if (msg.type === 'select_slot' && phase === 'lobby') {
      const idx = Number(msg.slotIndex);
      if (idx === -1) {
        client.slotIndex = -1;
        broadcastLobby();
      } else if (idx >= 0 && idx < RUNNER_DEFS.length) {
        const taken = [...clients.values()].some(c => c.id !== id && c.slotIndex === idx);
        if (!taken) {
          client.slotIndex = idx;
          broadcastLobby();
        }
      }
    } else if (msg.type === 'settings' && id === hostId && phase === 'lobby') {
      if (MAP_DEFS[msg.mapKey]) settings.mapKey = msg.mapKey;
      if (DIFF_CONFIG[msg.diffKey]) settings.diffKey = msg.diffKey;
      if (msg.timeLimit === 60 || msg.timeLimit === 100) settings.timeLimit = msg.timeLimit;
      broadcastLobby();
    } else if (msg.type === 'start' && id === hostId) {
      startMatch();
    } else if (msg.type === 'back_lobby' && id === hostId) {
      phase = 'lobby';
      broadcastLobby();
    } else if (msg.type === 'input') {
      client.input.ix = clamp(Number(msg.ix) || 0, -1, 1);
      client.input.iz = clamp(Number(msg.iz) || 0, -1, 1);
      client.input.dash = !!msg.dash;
    }
  });

  ws.on('close', () => {
    const name = client.nickname;
    clients.delete(id);
    if (hostId === id) {
      const first = clients.keys().next();
      hostId = first.done ? null : first.value;
    }
    if (clients.size === 0) {
      phase = 'lobby';
    } else {
      sendToast(`${name} が退出しました`, 'amber');
    }
    broadcastLobby();
  });
});

function getLocalIPs() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('===============================================');
  console.log(' 鬼ごっこ REMIX 3D ローカルオンラインサーバー');
  console.log('===============================================');
  console.log(` ホストPC:  http://localhost:${PORT}`);
  const ips = getLocalIPs();
  if (ips.length) {
    ips.forEach(ip => console.log(` 同じWi-Fi: http://${ip}:${PORT}`));
  } else {
    console.log(' 同じWi-FiのIPが見つかりませんでした。');
  }
  console.log(' 終了するには Ctrl+C を押してください。');
  console.log('===============================================');
});
