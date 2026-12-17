// Salons : création, codes privés, parties rapides, déconnexions.
import { randomInt } from 'node:crypto';
import { buildMap, MAP_IDS } from '../client/js/maps.js';
import { createPlayer, sanitizeProfile } from './players.js';
import { startMatch, tickRoom } from './rounds.js';
import { shopState } from './shop.js';
import { DEFAULT_SIDEARM } from '../client/js/shop.js';

export const rooms = new Map();
const queues = { duel: null, dm: null }; // salon public en attente, par mode
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 40;
const RECONNECT_MS = 30000;

const num = (v, min, max, def) => { v = Number(v); return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def; };

export function sanitizeOptions(mode, o) {
  o = o && typeof o === 'object' ? o : {};
  const opt = { rounds: 13, hp: 100, time: mode === 'dm' ? 300 : 120, weaponSet: 'all' };
  if (mode === 'custom') { // Duel personnalisé
    opt.rounds = num(o.rounds, 1, 25, 13);
    opt.hp = num(o.hp, 50, 200, 100);
    opt.time = num(o.time, 30, 300, 120);
    opt.weaponSet = ['all', 'pistols', 'rifles', 'snipers'].includes(o.weaponSet) ? o.weaponSet : 'all';
  }
  return opt;
}

function newRoom(io, mode, mapId, options, pub) {
  if (rooms.size >= MAX_ROOMS) return null;
  let code;
  do { code = 'STRIKE-' + randomInt(1000, 10000); } while (rooms.has(code));
  const room = {
    code, io, pub,
    mode: mode === 'dm' ? 'dm' : 'duel', custom: mode === 'custom',
    mapId: MAP_IDS.includes(mapId) ? mapId : MAP_IDS[0],
    options: sanitizeOptions(mode, options),
    players: new Map(), status: 'lobby', t: 0, paused: false, round: 0, createdAt: Date.now(),
  };
  room.shop = room.mode === 'duel' && room.options.weaponSet === 'all'; // boutique + économie (duels classiques et personnalisés « toutes armes »)
  room.options.shop = room.shop;
  room.map = buildMap(room.mapId);
  room.emit = (ev, d) => io.to(code).emit(ev, d);
  room.emitTo = (p, ev, d) => { if (p.connected) io.to(p.socketId).emit(ev, d); };
  rooms.set(code, room);
  return room;
}

function addPlayer(room, socket, profile) {
  let prof = sanitizeProfile(profile, room.options.weaponSet);
  if (room.shop) prof = { ...prof, primary: null, secondary: DEFAULT_SIDEARM }; // tout le monde commence avec le P-01 : le reste s'achète
  const p = createPlayer(socket.id, prof, room.options.hp);
  room.players.set(p.pid, p);
  socket.join(room.code);
  socket.data.pid = p.pid;
  socket.data.code = room.code;
  return p;
}

const session = (room, p, waiting) => ({ ok: true, code: room.code, pid: p.pid, token: p.token, waiting, mode: room.mode, map: room.mapId });
const FULL = { ok: false, error: 'Le serveur est plein, réessayez dans un instant.' };

export const getCtx = (socket) => {
  const room = rooms.get(socket.data.code);
  const p = room?.players.get(socket.data.pid);
  return { room, p: p && p.socketId === socket.id ? p : null };
};

export function closeRoom(room, reason) {
  if (!rooms.delete(room.code)) return;
  clearTimeout(room.pauseTimer);
  if (queues[room.mode] === room.code) queues[room.mode] = null;
  if (reason) room.emit('room:closed', { reason });
  for (const p of room.players.values()) {
    const s = room.io.sockets.sockets.get(p.socketId);
    if (s) { s.leave(room.code); s.data.pid = null; s.data.code = null; }
  }
}

export function leaveRoom(socket) {
  const { room } = getCtx(socket);
  if (!room) return;
  closeRoom(room, room.players.size > 1 && room.status !== 'lobby' ? "L'adversaire a quitté la partie." : null);
}

export function createPrivate(io, socket, d) {
  if (getCtx(socket).room) leaveRoom(socket);
  const room = newRoom(io, d?.mode, d?.map, d?.options, false);
  if (!room) return FULL;
  const p = addPlayer(room, socket, d?.profile);
  return session(room, p, true);
}

export function joinByCode(io, socket, d) {
  let code = String(d?.code ?? '').trim().toUpperCase().slice(0, 20);
  if (/^\d{4}$/.test(code)) code = 'STRIKE-' + code;
  const room = rooms.get(code);
  if (!room) return { ok: false, error: 'Code invalide : aucune partie trouvée.' };
  if (room.status !== 'lobby' || room.players.size >= 2) return { ok: false, error: 'Cette partie est déjà complète.' };
  if (getCtx(socket).room) leaveRoom(socket);
  const p = addPlayer(room, socket, d?.profile);
  queues[room.mode] === code && (queues[room.mode] = null);
  startMatch(room);
  return session(room, p, false);
}

export function quickPlay(io, socket, mode, profile) {
  mode = mode === 'dm' ? 'dm' : 'duel';
  if (getCtx(socket).room) leaveRoom(socket);
  const waiting = queues[mode] && rooms.get(queues[mode]);
  if (waiting && waiting.status === 'lobby' && waiting.players.size === 1) {
    const p = addPlayer(waiting, socket, profile);
    queues[mode] = null;
    startMatch(waiting);
    return session(waiting, p, false);
  }
  const room = newRoom(io, mode, MAP_IDS[randomInt(MAP_IDS.length)], {}, true);
  if (!room) return FULL;
  const p = addPlayer(room, socket, profile);
  queues[mode] = room.code;
  return session(room, p, true);
}

export function rejoin(io, socket, d) {
  const room = rooms.get(String(d?.code ?? ''));
  const p = room?.players.get(String(d?.pid ?? ''));
  if (!p || p.token !== d?.token) return { ok: false };
  p.socketId = socket.id; p.connected = true;
  socket.join(room.code);
  socket.data.pid = p.pid; socket.data.code = room.code;
  if ([...room.players.values()].every((x) => x.connected)) {
    room.paused = false;
    clearTimeout(room.pauseTimer);
    room.emit('resume', {});
  }
  if (room.shop && room.status === 'prepare') room.emitTo(p, 'shop:state', shopState(p));
  return { ok: true };
}

export function onDisconnect(socket) {
  const { room, p } = getCtx(socket);
  if (!room || !p) return;
  p.connected = false;
  if (room.status === 'lobby') return closeRoom(room, null);
  if (room.status === 'ended') return closeRoom(room, "L'adversaire a quitté la partie.");
  room.paused = true; // la partie est suspendue 30 s en attendant le retour du joueur
  room.emit('pause', { seconds: RECONNECT_MS / 1000, reason: 'Adversaire déconnecté' });
  clearTimeout(room.pauseTimer);
  room.pauseTimer = setTimeout(() => closeRoom(room, "L'adversaire ne s'est pas reconnecté."), RECONNECT_MS);
}

export function requestRematch(room, p) {
  if (room.status !== 'ended') return;
  p.wantsRematch = true;
  const all = [...room.players.values()];
  if (all.length === 2 && all.every((x) => x.wantsRematch && x.connected)) startMatch(room);
  else room.emit('rematch:request', { pid: p.pid });
}

let last = Date.now();
export function tickAll() {
  const now = Date.now();
  const dt = Math.min(200, now - last);
  last = now;
  for (const room of [...rooms.values()]) {
    tickRoom(room, dt);
    // nettoyage : salons oubliés (évite de saturer le serveur)
    if (room.status === 'lobby' && now - room.createdAt > 15 * 60 * 1000) closeRoom(room, "Salon fermé (aucun adversaire après 15 minutes).");
    else if (room.status === 'ended' && now - (room.endedAt || now) > 5 * 60 * 1000) closeRoom(room, 'Partie terminée.');
  }
}
