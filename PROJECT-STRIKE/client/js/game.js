// Cœur du jeu : scène 3D, boucle principale, tirs, effets, HUD, synchronisation réseau, entraînement.
import * as THREE from 'three';
import { buildMap, raycastBoxes } from './maps.js';
import { WEAPONS, Loadout, hitTestPlayer } from './weapons.js';
import { CHARACTERS, SPEED_BUFF } from './abilities.js';
import { LocalPlayer, RemotePlayer, buildViewModel, addGhosts } from './player.js';
import { GRAPHICS } from '../config/settings.js';
import { Debug, SPEED_MULT } from './debug.js';
import { ShopUI } from './shopui.js';
import { SHOP_BY_ID, slotOf } from './shop.js';

const BASE_FOV = 75;
const AIMBOT_FOV = 0.6;    // rad : cône de détection autour du viseur (~35°)
const AIMBOT_SNAP = 0.05;  // rad : en dessous, verrouillage instantané
const AIMBOT_SPEED = 22;   // vitesse de rotation du lissage
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const CAT_SOUND = { pistol: 'shot_pistol', rifle: 'shot_rifle', sniper: 'shot_sniper', melee: 'knife' };

function gridTexture(base, line) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = hex(base); g.fillRect(0, 0, 128, 128);
  g.strokeStyle = hex(line); g.lineWidth = 3; g.strokeRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(31, 31);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Game {
  constructor(o) {
    this.r = o.renderer; this.settings = o.settings; this.audio = o.audio; this.ui = o.ui;
    this.net = o.net; this.controls = o.controls; this.mode = o.mode; this.mapId = o.mapId;
    this.options = o.options || {}; this.you = o.you; this.infos = o.players || []; this.onExit = o.onExit;
    this.online = this.mode !== 'training';
    const s = this.settings;
    this.me = this.online
      ? this.infos.find((p) => p.pid === this.you)
      : { pid: 'me', name: s.name, char: s.character, primary: s.primary, secondary: s.secondary, maxHp: 100 };
    this.maxHp = this.me.maxHp || 100; this.hp = this.maxHp;
    this.dm = this.mode === 'dm';
    this.state = this.online ? 'waiting' : 'live';   // waiting | prepare | live | roundEnd | ended
    this.paused = false; this.running = false;
    this.scores = {}; this.snap = null; this.round = 0; this.epoch = 0;
    this.abilityReadyAt = 0; this.abilityTotal = 1;
    this.ads = false; this.vmKick = 0; this.vmSwitch = 0; this.flashT = 0; this.dryT = 0;
    this.lastSend = 0; this.lastHud = 0; this.tracerIdx = 0; this.sparkIdx = 0;
    this.stats = { shots: 0, hits: 0, heads: 0, kills: 0 }; // entraînement
    this.offs = []; this.smokes = []; this.fx = []; this.targets = []; this.trainIdx = 0;
    this.startedAt = performance.now();
    this.debug = null;
    this.shop = null; this.kit = null; this.credits = 0; this.shield = 0; this.shopPhase = false;
  }

  // ------------------------------------------------------------------ démarrage / arrêt
  start() {
    this.gfx = GRAPHICS[this.settings.graphics] || GRAPHICS.medium;
    this.map = buildMap(this.mode === 'training' ? 'training' : this.mapId);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, innerWidth / innerHeight, 0.05, 250);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.applyResolution();
    this.buildWorld();
    this.initEffects();

    this.player = new LocalPlayer();
    this.loadout = new Loadout(this.me.primary, this.me.secondary);
    this.remotes = new Map();
    for (const info of this.infos) {
      if (info.pid === this.you) continue;
      const rp = new RemotePlayer(CHARACTERS[info.char]?.color ?? 0xff3355, info.char);
      this.scene.add(rp.group);
      this.remotes.set(info.pid, rp);
    }
    this.player.spawn(this.map.spawns[0]);
    this.setViewModel();
    if (!this.online) this.buildTraining();
    this.debug = new Debug(this); // touche H
    this.shop = new ShopUI(this);   // touche B
    if (!this.online) this.syncTrainingKit();

    this.controls.el = this.r.domElement;
    this.controls.active = true;
    this.controls.onLock = (l) => this.onLock(l);
    this.resizeFn = () => this.applyResolution();
    addEventListener('resize', this.resizeFn);
    this.clickFn = () => { if (!this.controls.locked && this.running && this.state !== 'ended') this.controls.lock(); };
    this.r.domElement.addEventListener('click', this.clickFn);
    if (this.online) this.bindNet();

    this.running = true;
    this.last = performance.now();
    this.ui.hud(true);
    this.ui.setAbilityName(CHARACTERS[this.me.char].ability);
    this.ui.showPause(true, this.online ? 'PRÊT ?' : 'ENTRAÎNEMENT');
    this.controls.lock();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  stop() {
    this.running = false;
    this.debug?.destroy(); this.debug = null;
    this.shop?.destroy(); this.shop = null;
    for (const off of this.offs) off();
    this.offs = [];
    removeEventListener('resize', this.resizeFn);
    this.r.domElement.removeEventListener('click', this.clickFn);
    this.controls.onLock = null; this.controls.active = false; this.controls.unlock();
    this.ui.hud(false); this.ui.showPause(false); this.ui.scope(false); this.ui.smoke(false); this.ui.clearMsg();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map?.dispose(); m.dispose(); });
    });
    this.r.shadowMap.enabled = false;
  }

  applyResolution() {
    const res = this.settings.resolution;
    const [w, h] = res === 'fullscreen' ? [innerWidth, innerHeight] : res.split('x').map(Number);
    this.r.setPixelRatio(1);
    this.r.setSize(w, h, false);
    const cv = this.r.domElement;
    cv.style.width = '100vw'; cv.style.height = '100vh';
    if (this.camera) { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); }
  }

  onLock(locked) {
    if (locked && this.shop?.open) { this.controls.unlock(); return; } // boutique ouverte : le curseur doit rester libre
    if (locked) this.ui.showPause(false);
    else if (this.running && this.state !== 'ended' && !this.debug?.open && !this.shop?.open) this.ui.showPause(true, 'PAUSE'); // panneau debug / boutique ouverts : pas de pause
  }

  // ------------------------------------------------------------------ monde 3D
  buildWorld() {
    const th = this.map.theme, gfx = this.gfx, scene = this.scene;
    scene.background = new THREE.Color(th.sky);
    scene.fog = new THREE.Fog(th.fog, th.fogNear, th.fogFar);
    scene.add(new THREE.HemisphereLight(th.hemiSky, th.hemiGround, th.hemi));
    if (th.sun > 0) {
      const sun = new THREE.DirectionalLight(th.sunColor, th.sun);
      sun.position.set(20, 40, 10);
      if (gfx.shadows) {
        this.r.shadowMap.enabled = true;
        this.r.shadowMap.type = THREE.PCFShadowMap;
        sun.castShadow = true;
        sun.shadow.mapSize.set(gfx.shadowSize, gfx.shadowSize);
        const c = sun.shadow.camera;
        c.left = -36; c.right = 36; c.top = 36; c.bottom = -36; c.near = 1; c.far = 100;
      }
      scene.add(sun);
    }
    for (const l of th.lights.slice(0, gfx.lights)) {
      const pl = new THREE.PointLight(l.c, l.i, l.d);
      pl.position.set(l.x, l.y, l.z);
      scene.add(pl);
    }

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(62, 62), new THREE.MeshStandardMaterial({ map: gridTexture(th.floor, th.line), roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    if (th.ceiling) {
      const ceil = new THREE.Mesh(new THREE.PlaneGeometry(62, 62), new THREE.MeshStandardMaterial({ color: 0x15161a, side: THREE.DoubleSide }));
      ceil.rotation.x = Math.PI / 2; ceil.position.y = this.map.wallH;
      scene.add(ceil);
    }

    const mats = {
      wall: new THREE.MeshStandardMaterial({ color: th.wall, roughness: 0.9, metalness: 0.05 }),
      crate: new THREE.MeshStandardMaterial({ color: th.crate, roughness: 0.8, metalness: 0.1 }),
    };
    const trims = th.accent.map((c) => new THREE.MeshBasicMaterial({ color: c }));
    let ti = 0;
    for (const b of this.map.boxes) {
      const small = b.h < 2 || b.kind === 'stair';
      const m = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), small ? mats.crate : mats.wall);
      m.position.set(b.x, b.y + b.h / 2, b.z);
      m.castShadow = b.kind !== 'outer'; m.receiveShadow = true;
      scene.add(m);
      if (th.trim && b.kind !== 'outer' && b.h >= 3) { // bandeau lumineux (néon)
        const t = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.1, 0.12, b.d + 0.1), trims[ti++ % trims.length]);
        t.position.set(b.x, b.y + b.h - 0.2, b.z);
        scene.add(t);
      }
    }
    if (th.skyline) { // immeubles lointains décoratifs (pas de collision)
      let s = 7;
      const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
      const far = new THREE.MeshStandardMaterial({ color: 0x0c0e1f });
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2, d = 42 + rnd() * 16, h = 14 + rnd() * 30;
        const m = new THREE.Mesh(new THREE.BoxGeometry(6 + rnd() * 6, h, 6 + rnd() * 6), far);
        m.position.set(Math.cos(a) * d, h / 2, Math.sin(a) * d);
        scene.add(m);
        const t = new THREE.Mesh(new THREE.BoxGeometry(m.geometry.parameters.width + 0.2, 0.4, m.geometry.parameters.depth + 0.2), trims[i % trims.length]);
        t.position.set(m.position.x, h - 0.5, m.position.z);
        scene.add(t);
      }
    }
  }

  initEffects() {
    this.sphereGeo = new THREE.SphereGeometry(1, 12, 10);
    this.tracers = [];
    for (let i = 0; i < 14; i++) {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0 }));
      l.frustumCulled = false; l.userData.life = 0;
      this.scene.add(l); this.tracers.push(l);
    }
    this.sparks = [];
    for (let i = 0; i < 30; i++) {
      const m = new THREE.Mesh(this.sphereGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true }));
      m.visible = false; m.userData = { life: 0, vel: new THREE.Vector3() };
      this.scene.add(m); this.sparks.push(m);
    }
  }

  tracer(a, b) {
    const t = this.tracers[this.tracerIdx++ % this.tracers.length];
    const pos = t.geometry.attributes.position;
    pos.setXYZ(0, a.x, a.y, a.z); pos.setXYZ(1, b.x, b.y, b.z); pos.needsUpdate = true;
    t.material.opacity = 0.9; t.userData.life = 0.07;
  }

  spark(p, color = 0xffd27a) {
    for (let i = 0; i < 4; i++) {
      const s = this.sparks[this.sparkIdx++ % this.sparks.length];
      s.position.copy(p); s.visible = true; s.scale.setScalar(0.05);
      s.material.color.setHex(color); s.material.opacity = 1;
      s.userData.life = 0.25;
      s.userData.vel.set((Math.random() - 0.5) * 3, Math.random() * 2.5, (Math.random() - 0.5) * 3);
    }
  }

  addRing(pos, radius, color) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(pos.x, pos.y + 0.1, pos.z);
    this.scene.add(m);
    this.fx.push({
      t: 0,
      update: (dt, f) => { f.t += dt; const k = f.t / 0.6; m.scale.setScalar(Math.max(0.01, k * radius)); m.material.opacity = 0.9 * (1 - k); return k < 1; },
      dispose: () => { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); },
    });
  }

  addSmoke(pos, r, dur) {
    const grp = new THREE.Group();
    grp.position.copy(pos);
    const mat = new THREE.MeshBasicMaterial({ color: 0xb8bcc8, transparent: true, opacity: 0, depthWrite: false });
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(this.sphereGeo, mat);
      m.scale.setScalar(r * (0.55 + Math.random() * 0.35));
      m.position.set((Math.random() - 0.5) * r * 0.9, (Math.random() - 0.5) * r * 0.5, (Math.random() - 0.5) * r * 0.9);
      grp.add(m);
    }
    this.scene.add(grp);
    const born = performance.now();
    const s = { pos: pos.clone(), r: r * 0.95, until: born + dur * 1000 };
    this.smokes.push(s);
    this.fx.push({
      update: () => {
        const now = performance.now();
        mat.opacity = 0.92 * Math.min(1, (now - born) / 400, Math.max(0, (s.until - now) / 800));
        return now < s.until;
      },
      dispose: () => { this.scene.remove(grp); mat.dispose(); this.smokes = this.smokes.filter((x) => x !== s); },
    });
  }

  clearEffects() {
    for (const f of this.fx) f.dispose();
    this.fx = []; this.smokes = [];
  }

  smokeBlocks(a, b) { // le segment œil → adversaire traverse-t-il un nuage de fumée ?
    const d = b.clone().sub(a);
    const A = d.dot(d);
    for (const s of this.smokes) {
      const f = a.clone().sub(s.pos);
      const B = 2 * f.dot(d), C = f.dot(f) - s.r * s.r;
      let disc = B * B - 4 * A * C;
      if (disc < 0) continue;
      disc = Math.sqrt(disc);
      const t1 = (-B - disc) / (2 * A), t2 = (-B + disc) / (2 * A);
      if ((t1 >= 0 && t1 <= 1) || (t2 >= 0 && t2 <= 1) || (t1 < 0 && t2 > 1)) return true;
    }
    return false;
  }

  setViewModel() {
    if (this.vm) { this.camera.remove(this.vm); this.vm.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); }
    this.vm = buildViewModel(this.loadout.weapon);
    this.vmBase = new THREE.Vector3(0.2, -0.19, -0.42);
    this.vm.position.copy(this.vmBase);
    this.camera.add(this.vm);
  }

  // ------------------------------------------------------------------ entraînement
  buildTraining() {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xff5a3a, emissive: 0x551000 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xffd23d, emissive: 0x553d00 });
    const mk = (x, z, moving) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, 0.2), bodyMat);
      body.position.y = 1.0; body.userData.zone = 'body';
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 12), headMat);
      head.position.y = 1.65; head.userData.zone = 'head';
      const legs = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.6, 0.15), bodyMat);
      legs.position.y = 0.3; legs.userData.zone = 'body';
      g.add(body, head, legs);
      g.position.set(x, 0, z);
      this.scene.add(g);
      const t = { g, parts: [body, head, legs], ox: x, z, moving, phase: Math.random() * 6, down: 0 };
      for (const p of t.parts) p.userData.target = t;
      t.ghosts = addGhosts(g, t.parts);
      this.targets.push(t);
    };
    [-6, -3, 0, 3, 6].forEach((x) => mk(x, -10, false));
    [-8, 0, 8].forEach((x) => mk(x, 0, true));
    [-4, 4].forEach((x) => mk(x, 14, true));
    this.raycaster = new THREE.Raycaster();
  }

  trainingShot(o, d, w) {
    this.raycaster.set(o, d);
    this.raycaster.far = w.melee ? w.range : w.range * 2;
    const hits = this.raycaster.intersectObjects(this.targets.flatMap((t) => t.parts), false).filter((h) => h.object.userData.target.down <= 0);
    if (!hits.length) return null;
    const h = hits[0];
    const t = h.object.userData.target, head = h.object.userData.zone === 'head';
    t.down = 1.2;
    this.stats.hits++; if (head) this.stats.heads++; this.stats.kills++;
    this.ui.hitmarker(head);
    this.audio.play(head ? 'headshot' : 'hit');
    return h.point;
  }

  updateTargets(dt, now) {
    for (const t of this.targets) {
      if (t.moving) t.g.position.x = t.ox + Math.sin(now * 0.0009 + t.phase) * (t.z > 5 ? 6 : 8);
      if (t.down > 0) { t.down -= dt; t.g.rotation.x = -Math.min(1, (1.2 - t.down) * 6) * Math.PI / 2; }
      else t.g.rotation.x = 0;
    }
  }

  cycleTrainingWeapon(now) {
    const ids = Object.keys(WEAPONS).filter((k) => !WEAPONS[k].melee);
    this.trainIdx = (this.trainIdx + 1) % ids.length;
    this.loadout.ids[1] = ids[this.trainIdx];
    this.loadout.reset(); this.loadout.slot = 1;
    this.setViewModel();
    const w = this.loadout.weapon;
    this.ui.msg(`${w.name} — ${w.damage} dégâts · ${w.note}`, 1800);
  }

  // ------------------------------------------------------------------ réseau
  bindNet() {
    const on = (ev, fn) => this.offs.push(this.net.on(ev, fn.bind(this)));
    on('round:prepare', this.onPrepare); on('round:live', this.onLive); on('round:end', this.onRoundEnd);
    on('match:end', this.onMatchEnd); on('state', (d) => { this.snap = d; });
    on('hit', this.onHit); on('shot', this.onShot); on('killfeed', this.onKillfeed); on('death', this.onDeath);
    on('respawn', this.onRespawn); on('ammo', this.onAmmo); on('correct', this.onCorrect); on('hp', this.onHp);
    on('ability', this.onAbility); on('abilityCd', this.onAbilityCd); on('slow', this.onSlow); on('speedbuff', this.onSpeedbuff);
    on('shop:state', this.onShopState); on('shop:end', this.onShopEnd); on('credits', this.onCredits);
    on('pause', this.onPause); on('resume', this.onResume); on('reload', this.onRemoteReload);
  }

  nameOf(pid) { return this.infos.find((p) => p.pid === pid)?.name ?? '?'; }

  onPrepare(d) {
    this.round = d.round; this.maxHp = d.maxHp; this.dm = d.dm; this.scores = d.scores;
    this.state = 'prepare'; this.prepareEnd = performance.now() + d.prepare; this.lastCount = null;
    this.hp = this.maxHp; this.epoch = d.epochs[this.you];
    this.player.spawn(d.spawns[this.you]);
    this.loadout.reset(); this.setViewModel();
    this.abilityReadyAt = 0;
    for (const [pid, r] of this.remotes) {
      r.setAlive(true); r.group.visible = true;
      const s = d.spawns[pid];
      r.group.position.set(s[0], s[1], s[2]); r.group.rotation.y = s[3];
    }
    this.snap = null; this.net.snaps = [];
    this.clearEffects();
    this.ui.setRoundLabel(this.dm ? 'DEATHMATCH' : `MANCHE ${d.round}`);
    this.shopPhase = !!d.shop;
    if (!d.shop) this.shield = 0;
    else this.shop.openPhase(); // phase d'achat : la boutique s'ouvre
  }

  onShopState(d) { this.applyKit(d); }
  onShopEnd(d) { this.prepareEnd = performance.now() + d.ms; this.lastCount = null; }
  onCredits(d) {
    this.credits = d.credits;
    if (this.kit) this.kit.credits = d.credits;
    if (d.delta > 0) this.ui.toast(`+${d.delta} crédits`, 2500);
  }

  // ------------------------------------------------------------------ boutique
  // Applique l'équipement décidé par le serveur (armes, bouclier, crédits)
  applyKit(st) {
    if (!st) return;
    this.kit = st; this.credits = st.credits; this.shield = st.shield;
    const l = this.loadout;
    l.ids[1] = st.ids[1]; l.ids[2] = st.ids[2];
    l.reset();
    if (st.slot && l.ids[st.slot]) l.slot = st.slot;
    this.setViewModel();
    this.shop?.render();
  }

  shopBuy(id) {
    const it = SHOP_BY_ID[id];
    if (!it) return;
    this.audio.play('click');
    if (!this.online) return this.localBuy(it);
    this.net.emit('shop:buy', { id }, (r) => {
      if (r?.ok) this.applyKit(r.state);
      else this.ui.toast(r?.error || 'Achat impossible.', 1800);
    });
  }

  shopReady() {
    if (this.online) this.net.emit('shop:ready');
  }

  // Entraînement : achats gratuits et illimités (aucun serveur)
  syncTrainingKit() {
    const l = this.loadout, old = this.kit;
    this.kit = { credits: 9999, shield: old?.shield || 0, ids: { 1: l.ids[1], 2: l.ids[2] }, slot: l.slot, bought: {} };
  }

  localBuy(it) {
    const l = this.loadout, k = this.kit, key = slotOf(it);
    if (key === 'shield') k.shield = k.shield === it.value ? 0 : it.value;
    else if (l.ids[key] !== it.id) l.equip(key, it.id);
    else l.equip(key, key === 2 ? 'p01' : null); // « vendre » : retour à l'équipement de base
    this.shield = k.shield;
    this.syncTrainingKit();
    this.setViewModel();
    this.shop.render();
  }

  onLive() {
    this.state = 'live';
    this.shopPhase = false; this.shop?.endPhase();
    this.ui.msg('GO !', 900);
    this.audio.play('go');
  }

  onRoundEnd(d) {
    this.state = 'roundEnd'; this.scores = d.scores;
    const txt = !d.winner ? 'ÉGALITÉ' : d.winner === this.you ? 'MANCHE REMPORTÉE' : 'MANCHE PERDUE';
    this.ui.msg(txt, 3000);
  }

  onMatchEnd(d) {
    this.state = 'ended';
    this.controls.unlock();
    this.onExit({ type: 'end', data: d, you: this.you, infos: this.infos });
  }

  onHit(d) {
    if (d.a === this.you) {
      this.ui.hitmarker(d.zone === 'head');
      this.audio.play(d.zone === 'head' ? 'headshot' : 'hit');
    }
    if (d.v === this.you) {
      this.hp = d.hp;
      if (d.sh !== undefined) this.shield = d.sh;
      if (d.dmg + (d.abs || 0) > 0) { this.ui.damageFlash(); this.audio.play('hurt'); }
    } else this.remotes.get(d.v)?.flash();
  }

  onShot(d) {
    const w = WEAPONS[d.w];
    const o = new THREE.Vector3(d.o[0], d.o[1] - 0.25, d.o[2]);
    this.audio.play(CAT_SOUND[w.cat], o);
    if (!w.melee) {
      const e = new THREE.Vector3(...d.end);
      this.tracer(o, e);
      this.spark(e, 0xffd27a);
    }
  }

  onKillfeed(d) {
    const w = WEAPONS[d.w];
    this.ui.killfeed(esc(this.nameOf(d.k)), esc(this.nameOf(d.v)), w?.name ?? '', d.h, d.k === this.you, d.v === this.you);
    if (d.k === this.you) this.audio.play('kill');
  }

  onDeath(d) {
    if (d.pid === this.you) { this.player.alive = false; this.hp = 0; this.ui.msg('ÉLIMINÉ', this.dm ? 2800 : 2200); }
    else this.remotes.get(d.pid)?.setAlive(false);
  }

  onRespawn(d) {
    if (d.pid === this.you) {
      this.player.spawn(d.spawn); this.epoch = d.epoch; this.hp = this.maxHp;
      this.loadout.reset(); this.setViewModel(); this.abilityReadyAt = 0; this.ui.clearMsg();
    } else {
      const r = this.remotes.get(d.pid);
      if (r) { r.setAlive(true); r.group.position.set(d.spawn[0], d.spawn[1], d.spawn[2]); }
    }
  }

  onAmmo(d) {
    const l = this.loadout, a = l.ammo[d.slot];
    if (!a) return;
    if (d.slot === l.slot && l.reloadEnd && d.mag > a.mag) l.reloadEnd = 0; // le serveur a terminé le rechargement
    a.mag = d.mag; a.reserve = d.reserve;
  }

  onCorrect(d) { this.player.pos.set(...d.p); this.player.vel.set(0, 0, 0); this.epoch = d.epoch; }
  onHp(d) { if (d.pid === this.you) { this.hp = d.hp; this.ui.healFlash(); } }

  onAbility(d) {
    const pos = new THREE.Vector3(...d.pos);
    const mine = d.pid === this.you;
    this.audio.play('ability_' + d.type, mine ? undefined : pos);
    if (d.type === 'volt') this.addRing(pos, d.r, 0x33ccff);
    if (d.type === 'shade') this.addSmoke(pos, d.r, d.dur);
    if (d.type === 'medic' && mine) this.ui.healFlash();
  }

  onAbilityCd(d) {
    const now = performance.now();
    this.abilityReadyAt = d.ready < 0 ? Infinity : now + d.ready;
    this.abilityTotal = Math.max(1, d.ready);
  }

  onSlow(d) { this.player.slowUntil = performance.now() + d.dur * 1000; this.player.slowMult = d.mult; this.audio.play('ability_volt'); }
  onSpeedbuff(d) { this.player.buffUntil = performance.now() + d.dur * 1000; this.player.buffMult = d.mult; }
  onPause(d) { this.paused = true; this.ui.msg(`ADVERSAIRE DÉCONNECTÉ — attente ${d.seconds} s…`, 0); }
  onResume() { this.paused = false; this.ui.clearMsg(); }
  onRemoteReload(d) { if (d.pid !== this.you) this.audio.play('reload', this.remotes.get(d.pid)?.group.position); }

  // ------------------------------------------------------------------ debug (aimbot / wallhack / triggerbot)
  applyXray() {
    const on = !!this.debug?.on.wall && this.debug.enabled !== false;
    for (const r of this.remotes || []) r[1].setXray(on);
    for (const t of this.targets) for (const gh of t.ghosts || []) gh.visible = on && t.down <= 0;
  }

  // Cibles potentielles : { head: Vector3, body: Vector3 }
  debugTargets() {
    const out = [];
    if (this.online) {
      for (const [, r] of this.remotes) {
        if (!r.alive || !r.lastPos) continue;
        const p = r.group.position, k = r.group.scale.y;
        out.push({ head: new THREE.Vector3(p.x, p.y + 1.6 * k, p.z) });
      }
    } else {
      for (const t of this.targets) if (t.down <= 0) out.push({ head: new THREE.Vector3(t.g.position.x, 1.65, t.g.position.z) });
    }
    return out;
  }

  // Aimbot : oriente doucement la vue vers la tête de l'ennemi le plus proche du viseur (avec ligne de vue).
  aimbot(dt, wantAim) {
    if (!wantAim) return;
    const p = this.player, eye = new THREE.Vector3(p.pos.x, p.pos.y + p.eye, p.pos.z);
    const look = new THREE.Vector3(-Math.sin(p.yaw) * Math.cos(p.pitch + p.recoil), Math.sin(p.pitch + p.recoil), -Math.cos(p.yaw) * Math.cos(p.pitch + p.recoil));
    let best = null, bestAng = AIMBOT_FOV;
    for (const t of this.debugTargets()) {
      const to = t.head.clone().sub(eye), dist = to.length();
      if (dist < 0.5) continue;
      to.divideScalar(dist);
      const ang = Math.acos(clamp(look.dot(to), -1, 1));
      if (ang >= bestAng) continue;
      if (raycastBoxes(this.map.boxes, [eye.x, eye.y, eye.z], [to.x, to.y, to.z], dist) < dist - 0.4) continue; // mur entre nous
      best = { to, ang }; bestAng = ang;
    }
    if (!best) return;
    const wantYaw = Math.atan2(-best.to.x, -best.to.z);
    const wantPitch = Math.asin(clamp(best.to.y, -1, 1)) - p.recoil;
    let dy = wantYaw - p.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const dp = wantPitch - p.pitch;
    const k = best.ang < AIMBOT_SNAP ? 1 : 1 - Math.exp(-AIMBOT_SPEED * dt); // tout près : verrouillage net, sinon lissé (moins visible)
    p.yaw += dy * k;
    p.pitch = clamp(p.pitch + dp * k, -1.5, 1.5);
  }

  // Triggerbot : le viseur est-il sur un ennemi (sans mur devant) ?
  crosshairOnEnemy() {
    const o = this.camera.position, d = new THREE.Vector3(); this.camera.getWorldDirection(d);
    const O = [o.x, o.y, o.z], D = [d.x, d.y, d.z];
    const wall = raycastBoxes(this.map.boxes, O, D, 300);
    if (this.online) {
      for (const [, r] of this.remotes) {
        if (!r.alive || !r.lastPos) continue;
        const p = r.group.position;
        const h = hitTestPlayer({ p: [p.x, p.y, p.z], yaw: r.group.rotation.y, crouch: r.group.scale.y < 0.9 }, O, D);
        if (h && h.t < wall) return true;
      }
      return false;
    }
    this.raycaster.set(o, d); this.raycaster.far = Math.min(wall, 300);
    return this.raycaster.intersectObjects(this.targets.flatMap((t) => t.parts), false).some((h) => h.object.userData.target.down <= 0);
  }

  // ------------------------------------------------------------------ actions du joueur
  aimDir(w) {
    const p = this.player;
    let spread = w.spread * (this.ads ? 0.4 : 1) * (p.speed > 1.5 ? 1.8 : 1) * (p.onGround ? 1 : 3) * (p.crouch ? 0.7 : 1);
    if (w.scope && !this.ads) spread = 0.04; // sniper sans lunette : très imprécis
    if (this.debug?.on.nospread) spread = 0;
    const dir = new THREE.Vector3(); this.camera.getWorldDirection(dir);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
    return dir.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
  }

  shoot(now) {
    const l = this.loadout, w = l.weapon, p = this.player;
    if (!l.canShoot(now)) {
      if (!w.melee && l.mag === 0 && !l.reloadEnd && now > this.dryT) { this.dryT = now + 400; this.audio.play('empty'); this.reload(now); }
      return;
    }
    const ck = this.debug?.on || {};
    l.fire(now, ck.rapid ? 0.12 : 1);
    if (ck.ammo && !w.melee) l.ammo[l.slot].mag++; // munitions infinies
    const o = this.camera.position.clone();
    const d = this.aimDir(w);
    const training = !this.online;

    if (w.melee) {
      this.vmKick = 1.4; this.audio.play('knife');
      if (training) this.trainingShot(o, d, w);
    } else {
      if (!ck.nospread) p.recoil += w.recoil * (this.ads ? 0.6 : 1);
      this.vmKick = 1; this.flashT = 0.05;
      this.audio.play(CAT_SOUND[w.cat]);
      const reach = w.range * 2;
      const wt = raycastBoxes(this.map.boxes, [o.x, o.y, o.z], [d.x, d.y, d.z], reach);
      let end = o.clone().addScaledVector(d, Math.min(wt, reach));
      if (training) {
        this.stats.shots++;
        const hp = this.trainingShot(o, d, w);
        if (hp && hp.distanceTo(o) < Math.min(wt, reach)) end = hp;
      }
      this.vm.updateWorldMatrix(true, true);
      const mz = new THREE.Vector3(); this.vm.userData.muzzle.getWorldPosition(mz);
      this.tracer(mz, end);
      if (wt < reach) this.spark(end, this.map.theme.accent[0]);
    }
    if (this.online) this.net.emit('p:shoot', { o: [o.x, o.y, o.z], d: [d.x, d.y, d.z], rt: this.net.renderTime });
  }

  reload(now) {
    const l = this.loadout;
    if (!l.startReload(now)) return;
    if (!this.online) l.ammo[l.slot].reserve = 999;
    this.audio.play('reload');
    if (this.online) this.net.emit('p:reload');
  }

  switchSlot(n, now) {
    if (!this.loadout.switch(n, now)) return;
    this.setViewModel(); this.vmSwitch = 1;
    this.audio.play('click');
    if (this.online) this.net.emit('p:weapon', { slot: n });
  }

  useAbility(now) {
    if (this.online) { this.net.emit('p:ability'); return; }
    if (now < this.abilityReadyAt) return; // entraînement : effets locaux uniquement
    const ch = CHARACTERS[this.me.char], p = this.player;
    this.audio.play('ability_' + ch.id);
    if (ch.id === 'phantom') { p.buffUntil = now + ch.duration * 1000; p.buffMult = SPEED_BUFF; }
    if (ch.id === 'volt') this.addRing(p.pos, ch.radius, ch.color);
    if (ch.id === 'shade') {
      const f = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
      const eye = p.pos.clone().add(new THREE.Vector3(0, 1.2, 0));
      const t = Math.max(1, Math.min(ch.throwDist, raycastBoxes(this.map.boxes, [eye.x, eye.y, eye.z], [f.x, 0, f.z], ch.throwDist) - 0.6));
      this.addSmoke(eye.addScaledVector(f, t), ch.smokeRadius, ch.duration);
    }
    if (ch.id === 'medic') this.ui.msg('Soin (simulation — pas de PV en entraînement)', 1500);
    this.abilityTotal = Math.max(1, (ch.cooldown || 5) * 1000);
    this.abilityReadyAt = now + this.abilityTotal;
  }

  // ------------------------------------------------------------------ boucle principale
  loop(t) {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    try { this.update(dt, now); } catch (e) { console.error(e); }
    this.r.render(this.scene, this.camera);
  }

  update(dt, now) {
    const c = this.controls, p = this.player, l = this.loadout, w = l.weapon;
    const live = this.state === 'live' && !this.paused;
    const canAct = c.locked && p.alive && live;

    // regard
    const m = c.consumeMouse();
    if (c.locked && p.alive && !this.paused) {
      const fk = this.camera.fov / BASE_FOV;
      p.yaw -= m.dx * 0.0022 * this.settings.sensX * fk;
      p.pitch = clamp(p.pitch - m.dy * 0.0022 * this.settings.sensY * fk, -1.5, 1.5);
    }

    const ck = this.debug?.on || {};
    if (ck.aimbot && this.debug.enabled !== false && c.locked && p.alive && live) this.aimbot(dt, c.mouse.left || c.clicked || c.mouse.right);

    // déplacement
    const inp = { fx: 0, fz: 0, run: false, crouch: false, jump: false };
    if (canAct) {
      inp.fz = (c.down('forward') ? 1 : 0) - (c.down('back') ? 1 : 0);
      inp.fx = (c.down('right') ? 1 : 0) - (c.down('left') ? 1 : 0);
      inp.run = c.down('run'); inp.crouch = c.down('crouch'); inp.jump = c.down('jump');
    }
    this.ads = canAct && c.mouse.right && !w.melee && !l.reloadEnd;
    const scale = w.speed * (this.ads ? 0.75 : 1) * (l.reloadEnd ? 0.92 : 1) * (this.debug?.on.speed ? SPEED_MULT : 1);
    const ev = p.update(dt, inp, this.map.boxes, this.map.half, scale, now);
    if (ev.jump) this.audio.play('jump');
    if (ev.land) this.audio.play('land');
    if (ev.step) this.audio.play('step');
    if (l.reloadEnd && now >= l.reloadEnd) l.finishReload();

    // caméra
    p.recoil *= Math.exp(-7 * dt);
    this.camera.position.set(p.pos.x, p.pos.y + p.eye, p.pos.z);
    this.deadK = (this.deadK || 0) + ((p.alive ? 0 : 1) - (this.deadK || 0)) * Math.min(1, 4 * dt);
    this.camera.rotation.set(clamp(p.pitch + p.recoil, -1.55, 1.55), p.yaw, this.deadK * 0.6);
    const buff = now < p.buffUntil;
    const fovT = this.ads ? (w.scope ? BASE_FOV / w.zoom : 60) : BASE_FOV + (buff ? 8 : 0);
    const fov = this.camera.fov + (fovT - this.camera.fov) * Math.min(1, 12 * dt);
    if (Math.abs(fov - this.camera.fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.camera.updateMatrixWorld(true);

    // actions
    if (canAct) {
      if (c.pressed('slot1')) this.switchSlot(1, now);
      if (c.pressed('slot2')) this.switchSlot(2, now);
      if (c.pressed('slot3')) this.switchSlot(3, now);
      if (c.pressed('reload')) this.reload(now);
      if (c.pressed('ability')) this.useAbility(now);
      if (!this.online) {
        if (c.pressedCode('KeyT')) this.cycleTrainingWeapon(now);
        if (c.pressed('interact')) { this.stats = { shots: 0, hits: 0, heads: 0, kills: 0 }; this.ui.msg('Statistiques remises à zéro', 1200); }
      }
      const cur = this.loadout.weapon;
      const click = c.takeClick();
      const trig = ck.trigger && this.debug.enabled !== false && !cur.melee && this.crosshairOnEnemy();
      if (((cur.auto || ck.rapid) && c.mouse.left) || click || trig) this.shoot(now);
    }
    c.endFrame();

    // compte à rebours
    if (this.state === 'prepare') {
      const sec = Math.max(0, Math.ceil((this.prepareEnd - now) / 1000));
      if (this.shopPhase) { // phase d'achat : la boutique affiche son propre minuteur
        if (sec !== this.lastCount) {
          this.lastCount = sec;
          if (this.shop.open) this.ui.clearMsg();
          else if (sec > 0) this.ui.msg(`PHASE D'ACHAT<br><span class="big">${sec}</span><span class="hint">B : ouvrir la boutique</span>`, 0, true);
          if (sec > 0 && sec <= 3) this.audio.play('beep');
        }
      } else if (sec !== this.lastCount) {
        this.lastCount = sec;
        this.ui.msg(`${this.dm ? 'DEATHMATCH' : 'MANCHE ' + this.round}<br><span class="big">${sec}</span>`, 0, true);
        if (sec > 0) this.audio.play('beep');
      }
    }

    // adversaires
    if (this.online) {
      for (const [pid, r] of this.remotes) {
        const s = this.net.sample(pid);
        if (!s) continue;
        r.setState(s, dt);
        if (r.stepped) this.audio.play('step', r.group.position);
        const target = new THREE.Vector3(s.p[0], s.p[1] + 1.2, s.p[2]);
        r.group.visible = ck.wall || !(r.alive && this.smokeBlocks(this.camera.position, target));
        r.setXray(ck.wall && this.debug.enabled !== false);
        r.update(dt);
      }
      if (live && p.alive && now - this.lastSend >= 50) {
        this.lastSend = now;
        this.net.volatile('p:update', { p: [p.pos.x, p.pos.y, p.pos.z], yaw: p.yaw, pitch: p.pitch, c: p.crouch ? 1 : 0, e: this.epoch });
      }
    } else { this.updateTargets(dt, now); this.applyXray(); }

    this.shop?.update(now);
    this.updateEffects(dt, now);
    this.updateViewModel(dt, now);
    this.updateHud(now);

    const fwd = new THREE.Vector3(); this.camera.getWorldDirection(fwd);
    this.audio.setListener(this.camera.position, fwd, new THREE.Vector3(0, 1, 0));
  }

  updateEffects(dt, now) {
    for (const t of this.tracers) if (t.userData.life > 0) { t.userData.life -= dt; t.material.opacity = Math.max(0, t.userData.life / 0.07) * 0.9; }
    for (const s of this.sparks) {
      if (!s.visible) continue;
      s.userData.life -= dt;
      if (s.userData.life <= 0) { s.visible = false; continue; }
      s.position.addScaledVector(s.userData.vel, dt); s.userData.vel.y -= 9 * dt;
      s.material.opacity = s.userData.life / 0.25;
    }
    this.fx = this.fx.filter((f) => { const alive = f.update(dt, f); if (!alive) f.dispose(); return alive; });
  }

  updateViewModel(dt, now) {
    const vm = this.vm, l = this.loadout, w = l.weapon, p = this.player;
    const scoped = this.ads && w.scope && p.alive;
    vm.visible = p.alive && !scoped;
    this.ui.scope(scoped);
    const tx = this.ads ? 0 : 0.2, ty = this.ads ? -0.13 : -0.19;
    this.vmBase.x += (tx - this.vmBase.x) * Math.min(1, 16 * dt);
    this.vmBase.y += (ty - this.vmBase.y) * Math.min(1, 16 * dt);
    this.vmKick *= Math.exp(-14 * dt);
    this.vmSwitch = Math.max(0, this.vmSwitch - dt * 3.5);
    const bob = p.onGround ? Math.sin(now * 0.012) * Math.min(1, p.speed / 6) * 0.006 : 0;
    let rx = 0, dy = 0;
    if (l.reloadEnd) {
      const prog = clamp(1 - (l.reloadEnd - now) / (w.reload * 1000), 0, 1);
      const s = Math.sin(prog * Math.PI);
      rx = -0.8 * s; dy = -0.12 * s;
    }
    vm_set: {
      vm.position.set(this.vmBase.x, this.vmBase.y + bob + dy - this.vmSwitch * 0.25, this.vmBase.z + this.vmKick * 0.05);
      vm.rotation.set(rx + this.vmKick * 0.12 + this.vmSwitch * 0.6, 0, 0);
    }
    this.flashT = Math.max(0, this.flashT - dt);
    vm.userData.flash.visible = this.flashT > 0;
  }

  updateHud(now) {
    const ui = this.ui, l = this.loadout, w = l.weapon, p = this.player;
    ui.setHp(this.hp, this.maxHp);
    ui.setAmmo(w.name, l.mag, l.reserve, !!l.reloadEnd, !!w.melee, !this.online);
    const ch = CHARACTERS[this.me.char];
    let ratio = 1, st = 'ready';
    if (this.abilityReadyAt === Infinity) { ratio = 0; st = 'used'; }
    else if (now < this.abilityReadyAt) { ratio = 1 - (this.abilityReadyAt - now) / this.abilityTotal; st = 'cd'; }
    ui.setAbility(ratio, st, this.controls.s.keys.ability);

    ui.setEco(this.online && !!this.options.shop, this.credits, this.shield);
    ui.smoke(this.smokes.some((s) => this.camera.position.distanceTo(s.pos) < s.r));
    ui.slowFx(now < p.slowUntil);
    ui.setCrosshair(this.ads ? 0 : 4 + p.speed * 1.3 + (p.onGround ? 0 : 8) + Math.min(10, p.recoil * 300));

    if (now - this.lastHud < 120) return;
    this.lastHud = now;
    if (this.online) {
      const other = this.infos.find((i) => i.pid !== this.you);
      ui.setScores(this.scores[this.you] ?? 0, this.scores[other?.pid] ?? 0);
      if (this.snap) {
        const left = this.snap.tl - (now - this.snap.recv);
        ui.setTimer(this.state === 'live' ? fmtTime(left) : '--:--');
        const me = this.snap.p[this.you];
        if (me && this.state === 'live') { this.hp = me.hp; if (me.sh !== undefined) this.shield = me.sh; }
      }
    } else {
      const acc = this.stats.shots ? Math.round((this.stats.hits / this.stats.shots) * 100) : 0;
      ui.setScores(this.stats.hits, this.stats.heads);
      ui.setTimer(`${acc}%`);
      ui.setRoundLabel('ENTRAÎNEMENT — T : changer d\'arme · E : reset stats');
    }
    ui.scoreboard(this.controls.down('scores'), () => this.scoreboardHtml());
  }

  scoreboardHtml() {
    if (!this.online) {
      const s = this.stats, acc = s.shots ? Math.round((s.hits / s.shots) * 100) : 0;
      return `<h3>STATISTIQUES DE TIR</h3><table><tr><th>Tirs</th><th>Touches</th><th>Têtes</th><th>Précision</th></tr><tr class="me"><td>${s.shots}</td><td>${s.hits}</td><td>${s.heads}</td><td>${acc}%</td></tr></table>`;
    }
    const rows = this.infos.map((i) => {
      const st = this.snap?.p[i.pid] || { k: 0, d: 0 };
      return `<tr class="${i.pid === this.you ? 'me' : ''}"><td>${esc(i.name)}</td><td>${CHARACTERS[i.char].name}</td><td>${st.k}</td><td>${st.d}</td><td>${this.scores[i.pid] ?? 0}</td></tr>`;
    }).join('');
    return `<h3>TABLEAU DES SCORES</h3><table><tr><th>Joueur</th><th>Personnage</th><th>Éliminations</th><th>Morts</th><th>${this.dm ? 'Points' : 'Manches'}</th></tr>${rows}</table>`;
  }
}
