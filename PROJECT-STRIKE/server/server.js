// PROJECT STRIKE — serveur Node.js + Socket.IO (local ou hébergé en ligne)
import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { rooms, quickPlay, createPrivate, joinByCode, rejoin, leaveRoom, onDisconnect, requestRematch, tickAll, getCtx } from './rooms.js';
import { handleShoot } from './combat.js';
import { applyUpdate, useAbility } from './players.js';
import { handleDebug, DEBUG_ALLOWED } from './debug.js';
import { handleBuy, handleReady } from './shop.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_CONNECTIONS = Number(process.env.MAX_CONNECTIONS) || 200;
const MAX_PER_IP = Number(process.env.MAX_PER_IP) || 8;
const TRUST_PROXY = process.env.TRUST_PROXY === '1';   // à activer derrière un hébergeur / reverse proxy
const FORCE_HTTPS = process.env.FORCE_HTTPS === '1';   // redirige http -> https (hébergeur avec TLS)
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);

const app = express();
app.disable('x-powered-by');
if (TRUST_PROXY) app.set('trust proxy', 1);

app.get('/healthz', (req, res) => {
  let players = 0;
  for (const r of rooms.values()) players += r.players.size;
  res.json({ ok: true, rooms: rooms.size, players });
});

app.use((req, res, next) => {
  if (FORCE_HTTPS && req.headers['x-forwarded-proto'] === 'http') return res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  });
  next();
});

app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules', 'three', 'build'), { maxAge: '7d' })); // Three.js servi par le jeu (pas de CDN)
app.use(express.static(path.join(ROOT, 'client'), { maxAge: '5m' }));

const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 1e5, pingInterval: 5000, pingTimeout: 10000,
  // Empêche un site tiers d'ouvrir une connexion WebSocket vers votre serveur
  allowRequest: (req, cb) => {
    const origin = req.headers.origin;
    if (!origin) return cb(null, true);
    try {
      const ok = ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS.includes(origin) : new URL(origin).host === req.headers.host;
      cb(null, ok);
    } catch { cb(null, false); }
  },
});

// Anti-spam : nombre maximal de messages par seconde et par connexion
const limiter = (max = 120) => {
  let n = 0, t = Date.now();
  return () => { const now = Date.now(); if (now - t > 1000) { t = now; n = 0; } return ++n <= max; };
};

const perIp = new Map();
const ipOf = (s) => (TRUST_PROXY ? String(s.handshake.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || s.handshake.address;

io.on('connection', (socket) => {
  const ip = ipOf(socket);
  const count = (perIp.get(ip) || 0) + 1;
  if (io.engine.clientsCount > MAX_CONNECTIONS || count > MAX_PER_IP) {
    socket.emit('room:closed', { reason: 'Serveur plein ou trop de connexions depuis votre adresse.' });
    socket.disconnect(true);
    return;
  }
  perIp.set(ip, count);

  const allow = limiter();
  const ack = (cb, payload) => typeof cb === 'function' && cb(payload);
  const on = (ev, fn) => socket.on(ev, (...a) => {
    if (!allow()) return;
    try { fn(...a); } catch (e) { console.error(`[erreur ${ev}]`, e); }
  });

  on('room:quick', (d, cb) => ack(cb, quickPlay(io, socket, d?.mode, d?.profile)));
  on('room:create', (d, cb) => ack(cb, createPrivate(io, socket, d)));
  on('room:join', (d, cb) => ack(cb, joinByCode(io, socket, d)));
  on('room:rejoin', (d, cb) => ack(cb, rejoin(io, socket, d)));
  on('room:leave', () => leaveRoom(socket));
  on('room:rematch', () => { const { room, p } = getCtx(socket); if (room && p) requestRematch(room, p); });

  on('p:update', (d) => { const { room, p } = getCtx(socket); if (room && p) applyUpdate(room, p, d); });
  on('p:shoot', (d) => { const { room, p } = getCtx(socket); if (room && p) handleShoot(room, p, d); });
  on('p:weapon', (d) => {
    const { room, p } = getCtx(socket);
    const slot = Number(d?.slot);
    if (room && p && p.alive && [1, 2, 3].includes(slot)) p.loadout.switch(slot, Date.now());
  });
  on('p:reload', () => {
    const { room, p } = getCtx(socket);
    if (room && p && p.alive && room.status === 'live' && p.loadout.startReload(Date.now())) room.emit('reload', { pid: p.pid });
  });
  on('p:debug', (d, cb) => { const { room, p } = getCtx(socket); ack(cb, room && p ? handleDebug(room, p, d) : { ok: false, enabled: false }); });
  on('shop:buy', (d, cb) => { const { room, p } = getCtx(socket); ack(cb, room && p ? handleBuy(room, p, d) : { ok: false, error: 'Aucune partie en cours.' }); });
  on('shop:ready', () => { const { room, p } = getCtx(socket); if (room && p) handleReady(room, p); });
  on('p:ability', () => { const { room, p } = getCtx(socket); if (room && p) useAbility(room, p); });

  socket.on('disconnect', () => {
    const n = (perIp.get(ip) || 1) - 1;
    n <= 0 ? perIp.delete(ip) : perIp.set(ip, n);
    try { onDisconnect(socket); } catch (e) { console.error(e); }
  });
});

setInterval(tickAll, 50); // 20 mises à jour par seconde

server.listen(PORT, HOST, () => {
  console.log('\n  PROJECT STRIKE — serveur démarré\n');
  console.log(`  Local      : http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) console.log(`  Réseau (LAN): http://${i.address}:${PORT}`);
  if (DEBUG_ALLOWED) console.log('\n  /!\\ DEBUG ACTIVÉS (ALLOW_DEBUG=1) — touche H en jeu. Ne pas utiliser sur un serveur public.');
  console.log('\n  Ctrl+C pour arrêter.\n');
});

const shutdown = () => { io.close(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
