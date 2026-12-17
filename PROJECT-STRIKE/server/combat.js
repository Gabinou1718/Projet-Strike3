// Combat : le serveur est la source de vérité pour les tirs, les dégâts et les éliminations.
import { damageFor, hitTestPlayer } from '../client/js/weapons.js';
import { raycastBoxes } from '../client/js/maps.js';
import { onKill } from './rounds.js';
import { ECON } from '../client/js/shop.js';

const isVec = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

// Pose d'un joueur à l'instant `rt` (compensation de latence : on "rejoue" ce que le tireur voyait)
function poseAt(v, rt) {
  const h = v.history;
  if (!h.length) return { p: v.pos, yaw: v.yaw, crouch: v.crouch };
  let best = h[h.length - 1], bd = Math.abs(best.t - rt);
  for (const e of h) {
    const dd = Math.abs(e.t - rt);
    if (dd < bd) { bd = dd; best = e; }
  }
  return best;
}

export function handleShoot(room, p, d) {
  if (room.status !== 'live' || room.paused || !p.alive) return;
  if (!d || !isVec(d.o) || !isVec(d.d)) return;
  const len = Math.hypot(d.d[0], d.d[1], d.d[2]);
  if (len < 0.5 || len > 1.5) return;
  const dir = d.d.map((v) => v / len);

  // l'origine du tir doit être proche de la position connue du joueur
  const eyeY = p.pos[1] + (p.crouch ? 1.1 : 1.6);
  if (Math.hypot(d.o[0] - p.pos[0], d.o[1] - eyeY, d.o[2] - p.pos[2]) > 3) return;

  const l = p.loadout, w = l.weapon, now = Date.now();
  if (l.reloadEnd && now >= l.reloadEnd) {
    l.finishReload();
    room.emitTo(p, 'ammo', { slot: l.slot, mag: l.mag, reserve: l.reserve });
  }
  if (!l.canShoot(now)) { // cadence, munitions ou rechargement : on resynchronise le client
    room.emitTo(p, 'ammo', { slot: l.slot, mag: l.mag, reserve: l.reserve });
    return;
  }
  l.fire(now, p.debug.rapid ? 0.1 : 0.8); // 20 % de tolérance sur la cadence (gigue réseau)
  if (p.debug.ammo && !w.melee) l.ammo[l.slot].mag++; // debug : munitions infinies
  p.shots++;

  const maxT = w.melee ? w.range : w.range * 2;
  const rt = Math.min(now, Math.max(now - 400, Number(d.rt) || now));
  let best = null;
  for (const v of room.players.values()) {
    if (v === p || !v.alive) continue;
    const hit = hitTestPlayer(poseAt(v, rt), d.o, dir);
    if (hit && (!best || hit.t < best.t)) best = { ...hit, v };
  }
  const wallT = raycastBoxes(room.map.boxes, d.o, dir, maxT);
  let end = Math.min(wallT, maxT);

  let victim = null;
  if (best && best.t <= maxT && best.t < wallT) {
    end = best.t;
    victim = best;
  }

  const endPt = [d.o[0] + dir[0] * end, d.o[1] + dir[1] * end, d.o[2] + dir[2] * end];
  for (const v of room.players.values()) {
    if (v !== p) room.emitTo(v, 'shot', { pid: p.pid, w: w.id, o: d.o, end: endPt });
  }
  room.emitTo(p, 'ammo', { slot: l.slot, mag: l.mag, reserve: l.reserve });

  if (victim) {
    const v = victim.v;
    let dmg = damageFor(w, victim.zone, victim.t);
    if (p.debug.one) dmg = 9999;   // debug (inactifs sans ALLOW_DEBUG=1)
    if (v.debug.god) dmg = 0;
    let absorbed = 0; // le bouclier absorbe une part des dégâts
    if (v.shield > 0 && dmg > 0) {
      absorbed = Math.min(v.shield, Math.round(dmg * ECON.shieldAbsorb));
      v.shield -= absorbed; dmg -= absorbed;
    }
    v.hp = Math.max(0, v.hp - dmg);
    p.hits++;
    if (victim.zone === 'head') p.headshots++;
    room.emit('hit', { a: p.pid, v: v.pid, dmg, abs: absorbed, sh: Math.ceil(v.shield), zone: victim.zone, hp: v.hp });
    if (v.hp <= 0) onKill(room, p, v, w.id, victim.zone === 'head');
  }
}
