// Client Socket.IO : connexion, événements, tampon de snapshots (interpolation de l'adversaire).
const lerp = (a, b, k) => a + (b - a) * k;
const lerpAngle = (a, b, k) => { let d = ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; return a + d * k; };

const EVENTS = ['match:start', 'round:prepare', 'round:live', 'round:end', 'match:end', 'state', 'hit', 'shot', 'killfeed',
  'ammo', 'death', 'respawn', 'ability', 'abilityCd', 'slow', 'speedbuff', 'pause', 'resume', 'room:closed', 'correct',
  'reload', 'hp', 'rematch:request', 'shop:state', 'shop:end', 'credits'];

export class Net {
  constructor() {
    this.socket = null; this.handlers = new Map();
    this.pid = null; this.token = null; this.code = null;
    this.snaps = []; this.renderTime = 0; this.connected = false;
  }

  connect() {
    if (this.socket) return true;
    if (!window.io) return false; // /socket.io/socket.io.js non chargé : serveur absent
    const s = (this.socket = window.io({ reconnectionDelay: 500, reconnectionDelayMax: 3000 }));
    s.on('connect', () => {
      this.connected = true;
      this.dispatch('net:connect');
      if (this.code && this.token) { // reconnexion automatique à la partie en cours
        s.emit('room:rejoin', { code: this.code, pid: this.pid, token: this.token }, (r) => {
          if (!r || !r.ok) { this.reset(); this.dispatch('room:closed', { reason: 'Connexion perdue : la partie a été fermée.' }); }
        });
      }
    });
    s.on('disconnect', () => { this.connected = false; this.dispatch('net:disconnect'); });
    s.on('connect_error', () => this.dispatch('net:error'));
    for (const ev of EVENTS) {
      s.on(ev, (d) => { if (ev === 'state') this.pushSnap(d); this.dispatch(ev, d); });
    }
    return true;
  }

  on(ev, fn) {
    if (!this.handlers.has(ev)) this.handlers.set(ev, new Set());
    this.handlers.get(ev).add(fn);
    return () => this.handlers.get(ev).delete(fn);
  }
  dispatch(ev, d) { const h = this.handlers.get(ev); if (h) for (const fn of [...h]) fn(d); }
  emit(ev, d, cb) { if (this.socket) this.socket.emit(ev, d, cb); }
  volatile(ev, d) { if (this.socket) this.socket.volatile.emit(ev, d); }
  setSession(r) { this.pid = r.pid; this.token = r.token; this.code = r.code; }
  reset() { this.pid = this.token = this.code = null; this.snaps = []; }
  leave() { this.emit('room:leave'); this.reset(); }

  pushSnap(s) {
    s.recv = performance.now();
    this.snaps.push(s);
    if (this.snaps.length > 30) this.snaps.shift();
  }

  // Position interpolée d'un joueur, 100 ms "dans le passé" pour un rendu fluide
  sample(pid, delay = 100) {
    const n = this.snaps.length;
    if (!n) return null;
    const last = this.snaps[n - 1];
    const rt = last.t + (performance.now() - last.recv) - delay;
    this.renderTime = rt;
    let a = null, b = null;
    for (let i = n - 1; i >= 0; i--) {
      if (this.snaps[i].t <= rt) { a = this.snaps[i]; b = this.snaps[i + 1] || null; break; }
    }
    if (!a) a = this.snaps[0];
    const sa = a.p[pid];
    if (!sa) return null;
    const sb = b && b.p[pid];
    if (!sb) return { ...sa };
    const k = Math.min(1, Math.max(0, (rt - a.t) / (b.t - a.t || 1)));
    return {
      p: [lerp(sa.p[0], sb.p[0], k), lerp(sa.p[1], sb.p[1], k), lerp(sa.p[2], sb.p[2], k)],
      yaw: lerpAngle(sa.yaw, sb.yaw, k), pitch: lerp(sa.pitch, sb.pitch, k),
      c: sa.c, s: sa.s, hp: sb.hp, al: sb.al, k: sb.k, d: sb.d,
    };
  }
}
