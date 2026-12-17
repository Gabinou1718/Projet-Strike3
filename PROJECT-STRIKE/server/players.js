// Joueurs côté serveur : profil, état, validation des mouvements, capacités.
import { randomBytes } from 'node:crypto';
import { CHARACTERS, SPEED_BUFF } from '../client/js/abilities.js';
import { Loadout, PRIMARY_IDS, PISTOL_IDS } from '../client/js/weapons.js';
import { raycastBoxes } from '../client/js/maps.js';

const MAX_SPEED = 14;  // m/s toléré (sprint + marge de latence)
const MAX_VSPEED = 25; // m/s vertical toléré
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function sanitizeProfile(pr, weaponSet = 'all') {
  pr = pr && typeof pr === 'object' ? pr : {};
  const name = String(pr.name ?? '').replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16) || 'Joueur';
  const char = CHARACTERS[pr.char] ? pr.char : 'phantom';
  let primary = PRIMARY_IDS.includes(pr.primary) ? pr.primary : 'vandal';
  const secondary = PISTOL_IDS.includes(pr.secondary) ? pr.secondary : 'p01';
  if (weaponSet === 'pistols') primary = secondary;
  else if (weaponSet === 'rifles' && !['vandal', 'phantom', 'spectre'].includes(primary)) primary = 'vandal';
  else if (weaponSet === 'snipers' && !['sentinel', 'falcon'].includes(primary)) primary = 'falcon';
  return { name, char, primary, secondary };
}

export function createPlayer(socketId, profile, maxHp = 100) {
  return {
    pid: randomBytes(4).toString('hex'),
    token: randomBytes(12).toString('hex'), // secret : sert uniquement à se reconnecter
    socketId, connected: true,
    ...profile,
    loadout: new Loadout(profile.primary, profile.secondary),
    pos: [0, 0, 0], yaw: 0, pitch: 0, crouch: false,
    hp: maxHp, maxHp, alive: true, epoch: 0, history: [], lastUpdate: Date.now(),
    score: 0, kills: 0, deaths: 0, shots: 0, hits: 0, headshots: 0,
    abilityReadyAt: 0, abilityUses: 0, respawnAt: 0, wantsRematch: false,
    credits: 0, shield: 0, shieldMax: 0, lossStreak: 0, roundGain: 0, bought: {}, ready: false, // boutique
    debug: {}, // rempli uniquement si le serveur est lancé avec ALLOW_DEBUG=1
  };
}

export const publicInfo = (p) => ({ pid: p.pid, name: p.name, char: p.char, primary: p.primary, secondary: p.secondary, maxHp: p.maxHp });

export function resetPlayer(p, maxHp, spawn) {
  p.maxHp = maxHp; p.hp = maxHp; p.alive = true;
  p.pos = [spawn[0], spawn[1], spawn[2]]; p.yaw = spawn[3]; p.pitch = 0; p.crouch = false;
  p.loadout.reset();
  p.abilityReadyAt = 0; p.abilityUses = 0; p.respawnAt = 0;
  p.epoch++; // invalide les mises à jour de position "en vol" envoyées avant la téléportation
  p.lastUpdate = Date.now();
  p.history = [{ t: p.lastUpdate, p: [...p.pos], yaw: p.yaw, crouch: false }];
}

// Le client calcule son déplacement ; le serveur vérifie qu'il est plausible (anti-téléportation).
export function applyUpdate(room, p, d) {
  if (!p.alive || room.status !== 'live' || room.paused) return;
  if (!d || typeof d !== 'object' || !Array.isArray(d.p) || d.p.length !== 3 || !d.p.every(Number.isFinite)) return;
  if (d.e !== p.epoch) return;
  const yaw = Number(d.yaw), pitch = Number(d.pitch);
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) return;
  const now = Date.now();
  const dt = clamp((now - p.lastUpdate) / 1000, 0.02, 0.5);
  const h = room.map.half + 1;
  const np = [clamp(d.p[0], -h, h), clamp(d.p[1], -1, 12), clamp(d.p[2], -h, h)];
  const horiz = Math.hypot(np[0] - p.pos[0], np[2] - p.pos[2]);
  const maxSpeed = p.debug.speed ? MAX_SPEED * 3 : MAX_SPEED;
  if (horiz > maxSpeed * dt + 0.8 || Math.abs(np[1] - p.pos[1]) > MAX_VSPEED * dt + 1) {
    p.epoch++;
    room.emitTo(p, 'correct', { p: [...p.pos], epoch: p.epoch });
    return;
  }
  p.pos = np; p.yaw = yaw; p.pitch = clamp(pitch, -1.6, 1.6); p.crouch = !!d.c; p.lastUpdate = now;
  p.history.push({ t: now, p: [...np], yaw, crouch: p.crouch });
  if (p.history.length > 40) p.history.shift();
}

export function useAbility(room, p) {
  if (!p.alive || room.status !== 'live' || room.paused) return;
  const ch = CHARACTERS[p.char];
  if (room.t < p.abilityReadyAt) return;
  if (ch.perRound && p.abilityUses >= ch.perRound) return;
  const other = [...room.players.values()].find((x) => x !== p);
  const ev = { pid: p.pid, type: ch.id, pos: [...p.pos], dur: ch.duration };

  switch (ch.id) {
    case 'phantom':
      room.emitTo(p, 'speedbuff', { dur: ch.duration, mult: SPEED_BUFF });
      break;
    case 'volt':
      ev.r = ch.radius;
      if (other && other.alive && Math.hypot(other.pos[0] - p.pos[0], other.pos[1] - p.pos[1], other.pos[2] - p.pos[2]) <= ch.radius) {
        room.emitTo(other, 'slow', { dur: ch.duration, mult: ch.slowMult });
        ev.hit = true;
      }
      break;
    case 'shade': {
      const f = [-Math.sin(p.yaw), 0, -Math.cos(p.yaw)];
      const eye = [p.pos[0], p.pos[1] + 1.2, p.pos[2]];
      const t = Math.max(1, Math.min(ch.throwDist, raycastBoxes(room.map.boxes, eye, f, ch.throwDist) - 0.6));
      ev.pos = [eye[0] + f[0] * t, eye[1], eye[2] + f[2] * t];
      ev.r = ch.smokeRadius;
      break;
    }
    case 'medic': {
      if (p.hp >= p.maxHp) return; // pas de gaspillage
      const before = p.hp;
      p.hp = Math.min(p.maxHp, p.hp + ch.heal);
      ev.heal = p.hp - before;
      room.emit('hp', { pid: p.pid, hp: p.hp });
      break;
    }
  }
  p.abilityUses++;
  const used = ch.perRound && p.abilityUses >= ch.perRound;
  p.abilityReadyAt = used ? Infinity : room.t + ch.cooldown * 1000;
  room.emit('ability', ev);
  room.emitTo(p, 'abilityCd', { ready: used ? -1 : ch.cooldown * 1000 });
}
