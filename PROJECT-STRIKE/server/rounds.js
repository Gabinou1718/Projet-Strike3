// Manches, scores, réapparitions, fin de partie.
import { resetPlayer, publicInfo } from './players.js';
import { initEconomy, shopState, prepareKit, awardKill, awardRound } from './shop.js';
import { BUY_MS } from '../client/js/shop.js';

const PREPARE_MS = 3000;   // compte à rebours avant chaque manche
const ROUND_END_MS = 3500; // pause entre deux manches
const RESPAWN_MS = 3000;   // deathmatch

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const playersOf = (room) => [...room.players.values()];

export const scoreMap = (room) => Object.fromEntries(playersOf(room).map((p) => [p.pid, p.score]));

export function snapshot(room) {
  const p = {};
  for (const pl of room.players.values()) {
    p[pl.pid] = {
      p: pl.pos.map((v) => Math.round(v * 100) / 100), yaw: +pl.yaw.toFixed(3), pitch: +pl.pitch.toFixed(3),
      c: pl.crouch ? 1 : 0, s: pl.loadout.slot, hp: pl.hp, sh: Math.ceil(pl.shield), al: pl.alive ? 1 : 0, k: pl.kills, d: pl.deaths,
    };
  }
  return { t: Date.now(), tl: room.status === 'live' ? Math.max(0, room.liveEnd - room.t) : 0, st: room.status, p, sc: scoreMap(room) };
}

export function startMatch(room) {
  room.t = 0; room.round = 0; room.matchStart = Date.now();
  for (const p of room.players.values()) Object.assign(p, { score: 0, kills: 0, deaths: 0, shots: 0, hits: 0, headshots: 0, wantsRematch: false });
  const list = playersOf(room);
  if (room.shop) for (const p of list) initEconomy(p);
  for (const p of list) {
    room.emitTo(p, 'match:start', {
      code: room.code, mode: room.mode, custom: room.custom, map: room.mapId, options: room.options,
      you: p.pid, players: list.map(publicInfo),
    });
  }
  startRound(room);
}

export function startRound(room) {
  room.round++;
  room.status = 'prepare';
  const prep = room.shop ? BUY_MS : PREPARE_MS;
  room.prepareEnd = room.t + prep;
  room.finalPending = false;
  const list = playersOf(room);
  const idx = room.mode === 'dm' ? shuffle([0, 1, 2, 3]) : [room.round % 2, (room.round + 1) % 2]; // les camps alternent
  const spawns = {}, epochs = {};
  list.forEach((p, i) => {
    const s = room.map.spawns[idx[i]];
    if (room.shop) prepareKit(p);
    resetPlayer(p, room.options.hp, s);
    spawns[p.pid] = s; epochs[p.pid] = p.epoch;
  });
  room.emit('round:prepare', { round: room.round, spawns, epochs, prepare: prep, scores: scoreMap(room), maxHp: room.options.hp, dm: room.mode === 'dm', shop: !!room.shop });
  if (room.shop) for (const p of list) room.emitTo(p, 'shop:state', shopState(p));
}

export function onKill(room, killer, victim, weaponId, headshot) {
  victim.alive = false; victim.hp = 0; victim.deaths++; killer.kills++;
  room.emit('killfeed', { k: killer.pid, v: victim.pid, w: weaponId, h: headshot });
  room.emit('death', { pid: victim.pid });
  awardKill(room, killer);
  if (room.mode === 'duel') endRound(room, killer, 'kill');
  else { killer.score++; victim.respawnAt = room.t + RESPAWN_MS; }
}

function endRound(room, winner, reason) {
  if (room.status !== 'live') return;
  room.status = 'roundEnd';
  room.nextAt = room.t + ROUND_END_MS;
  if (winner) {
    winner.score++;
    if (winner.score >= room.options.rounds) room.finalPending = true;
  }
  awardRound(room, winner);
  room.emit('round:end', { winner: winner ? winner.pid : null, reason, scores: scoreMap(room) });
}

export function endMatch(room) {
  room.status = 'ended';
  room.endedAt = Date.now();
  const list = playersOf(room).sort((a, b) => b.score - a.score || b.kills - a.kills);
  const winner = list.length > 1 && list[0].score === list[1].score ? null : list[0]?.pid ?? null;
  const stats = {};
  for (const p of list) stats[p.pid] = { name: p.name, score: p.score, kills: p.kills, deaths: p.deaths, shots: p.shots, hits: p.hits, headshots: p.headshots };
  room.emit('match:end', { winner, scores: scoreMap(room), stats, duration: Date.now() - room.matchStart, mode: room.mode });
}

function respawnDm(room, p) {
  const others = playersOf(room).filter((x) => x !== p && x.alive);
  let best = room.map.spawns[0], bd = -1;
  for (const s of room.map.spawns) { // point de réapparition le plus éloigné de l'adversaire
    const d = others.length ? Math.min(...others.map((o) => Math.hypot(o.pos[0] - s[0], o.pos[2] - s[2]))) : Math.random();
    if (d > bd) { bd = d; best = s; }
  }
  resetPlayer(p, room.options.hp, best);
  room.emit('respawn', { pid: p.pid, spawn: best, epoch: p.epoch });
}

export function tickRoom(room, dtMs) {
  if (room.status === 'lobby' || room.status === 'ended' || room.paused) return;
  room.t += dtMs;
  const now = Date.now();

  for (const p of room.players.values()) { // fin des rechargements
    const l = p.loadout;
    if (l.reloadEnd && now >= l.reloadEnd) {
      l.finishReload();
      room.emitTo(p, 'ammo', { slot: l.slot, mag: l.mag, reserve: l.reserve });
    }
  }

  if (room.status === 'prepare' && room.t >= room.prepareEnd) {
    room.status = 'live';
    if (room.mode === 'duel' || room.round === 1) room.liveEnd = room.t + room.options.time * 1000;
    room.emit('round:live', { duration: room.options.time * 1000 });
  } else if (room.status === 'live') {
    if (room.mode === 'duel') {
      if (room.t >= room.liveEnd) { // temps écoulé : le plus de PV gagne la manche
        const [a, b] = playersOf(room);
        endRound(room, a.hp === b.hp ? null : a.hp > b.hp ? a : b, 'time');
      }
    } else {
      for (const p of room.players.values()) if (!p.alive && p.respawnAt && room.t >= p.respawnAt) respawnDm(room, p);
      if (room.t >= room.liveEnd) endMatch(room);
    }
  } else if (room.status === 'roundEnd' && room.t >= room.nextAt) {
    if (room.finalPending) endMatch(room);
    else startRound(room);
  }

  if (room.status !== 'ended') room.emit('state', snapshot(room));
}
