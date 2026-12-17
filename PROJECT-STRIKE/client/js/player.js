// Joueur local (physique, collisions), modèle 3D de l'adversaire, arme en vue subjective.
import * as THREE from 'three';

export const R = 0.35;          // rayon de collision
export const H_STAND = 1.8, H_CROUCH = 1.2;
export const EYE_STAND = 1.6, EYE_CROUCH = 1.1;
const STEP = 0.45;              // hauteur max franchie automatiquement (escaliers)
const EPS = 1e-3, GRAV = 20, JUMP = 6.4;
const SPEED = { walk: 4.8, run: 7.0, crouch: 2.5 };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const overlap = (b, x, y, z, h) =>
  x + R > b.min[0] + EPS && x - R < b.max[0] - EPS &&
  z + R > b.min[2] + EPS && z - R < b.max[2] - EPS &&
  y + h > b.min[1] + EPS && y < b.max[1] - EPS;
const hit = (boxes, x, y, z, h) => { for (const b of boxes) if (overlap(b, x, y, z, h)) return b; return null; };

export class LocalPlayer {
  constructor() {
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.recoil = 0;
    this.crouch = false; this.onGround = true; this.eye = EYE_STAND; this.alive = true;
    this.stepDist = 0; this.speed = 0;
    this.slowUntil = 0; this.slowMult = 1; this.buffUntil = 0; this.buffMult = 1;
    this.jumpMult = 1; // modifié par les debug
  }

  spawn(s) {
    this.pos.set(s[0], s[1], s[2]); this.vel.set(0, 0, 0);
    this.yaw = s[3] || 0; this.pitch = 0; this.recoil = 0;
    this.crouch = false; this.eye = EYE_STAND; this.alive = true; this.onGround = true;
    this.slowUntil = 0; this.buffUntil = 0;
  }

  // inp = { fx, fz, run, crouch, jump } · scale = multiplicateur de vitesse (arme, visée…) · now = ms
  update(dt, inp, boxes, half, scale, now) {
    const ev = { jump: false, land: false, step: false };
    if (inp.crouch) this.crouch = true;
    else if (this.crouch && !hit(boxes, this.pos.x, this.pos.y, this.pos.z, H_STAND)) this.crouch = false;
    const h = this.crouch ? H_CROUCH : H_STAND;

    // direction souhaitée (avant = (-sin, -cos), droite = (cos, -sin))
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = inp.fx * cos - inp.fz * sin, wz = -inp.fx * sin - inp.fz * cos;
    const len = Math.hypot(wx, wz);
    if (len > 0) { wx /= len; wz /= len; }
    let sp = this.crouch ? SPEED.crouch : inp.run ? SPEED.run : SPEED.walk;
    sp *= scale;
    if (now < this.slowUntil) sp *= this.slowMult;
    if (now < this.buffUntil) sp *= this.buffMult;
    const k = Math.min(1, (this.onGround ? 14 : 3.5) * dt);
    this.vel.x += (wx * sp - this.vel.x) * k;
    this.vel.z += (wz * sp - this.vel.z) * k;

    if (inp.jump && this.onGround && !this.crouch) { this.vel.y = JUMP * this.jumpMult; this.onGround = false; ev.jump = true; }
    const vyBefore = this.vel.y;
    this.vel.y -= GRAV * dt;

    this.moveAxis(0, this.vel.x * dt, boxes, h);
    this.moveAxis(2, this.vel.z * dt, boxes, h);

    // axe vertical : sol, dessus des boîtes, plafonds
    const prevY = this.pos.y;
    this.pos.y += this.vel.y * dt;
    let grounded = false;
    if (this.pos.y <= 0) { this.pos.y = 0; this.vel.y = 0; grounded = true; }
    for (const b of boxes) {
      if (!overlap(b, this.pos.x, this.pos.y, this.pos.z, h)) continue;
      if (this.vel.y <= 0 && prevY >= b.max[1] - EPS - 0.02) { this.pos.y = b.max[1]; this.vel.y = 0; grounded = true; }
      else if (this.vel.y > 0 && prevY + h <= b.min[1] + EPS + 0.02) { this.pos.y = b.min[1] - h; this.vel.y = 0; }
    }
    if (grounded && !this.onGround && vyBefore < -4) ev.land = true;
    this.onGround = grounded;

    const lim = half - R; // limites de la carte
    this.pos.x = clamp(this.pos.x, -lim, lim);
    this.pos.z = clamp(this.pos.z, -lim, lim);

    this.speed = Math.hypot(this.vel.x, this.vel.z);
    if (grounded && this.speed > 2.8 && !this.crouch) {
      this.stepDist += this.speed * dt;
      if (this.stepDist > 2.3) { this.stepDist = 0; ev.step = true; }
    }
    const target = !this.alive ? 0.35 : this.crouch ? EYE_CROUCH : EYE_STAND;
    this.eye += (target - this.eye) * Math.min(1, 14 * dt);
    return ev;
  }

  moveAxis(ax, d, boxes, h) {
    if (d === 0) return;
    const p = this.pos;
    p.setComponent(ax, p.getComponent(ax) + d);
    for (const b of boxes) {
      if (!overlap(b, p.x, p.y, p.z, h)) continue;
      const rise = b.max[1] - p.y;
      if (this.onGround && rise > 0 && rise <= STEP && !hit(boxes, p.x, b.max[1], p.z, h)) { p.y = b.max[1]; continue; } // marche d'escalier
      if (d > 0) p.setComponent(ax, b.min[ax] - R - 2 * EPS);
      else p.setComponent(ax, b.max[ax] + R + 2 * EPS);
      this.vel.setComponent(ax, 0);
    }
  }
}

// ---------- Wallhack : silhouette translucide dessinée par-dessus tout (ignore la profondeur) ----------
const GHOST_MAT = new THREE.MeshBasicMaterial({ color: 0x39ff88, transparent: true, opacity: 0.42, depthTest: false, depthWrite: false });
// Ajoute une copie "fantôme" de chaque mesh, attachée au même parent (elle suit donc les animations).
export function addGhosts(group, meshes) {
  const ghosts = [];
  for (const m of meshes) {
    const gh = new THREE.Mesh(m.geometry, GHOST_MAT);
    gh.position.copy(m.position); gh.rotation.copy(m.rotation); gh.scale.copy(m.scale);
    gh.renderOrder = 999; gh.visible = false; gh.castShadow = false; gh.frustumCulled = false;
    (m.parent || group).add(gh); ghosts.push(gh);
  }
  return ghosts;
}

// ---------- Modèle 3D de l'adversaire (mêmes proportions que les boîtes de touche du serveur) ----------
const STYLE = { // suit = combinaison, armor = armure
  phantom: { suit: 0x23262f, armor: 0x4a1d28 },
  volt:    { suit: 0x1d2630, armor: 0x24465c },
  shade:   { suit: 0x1a1724, armor: 0x2c2144 },
  medic:   { suit: 0x2a312f, armor: 0xdfe9e5 },
};

export class RemotePlayer {
  constructor(color, charId = 'phantom') {
    const st = STYLE[charId] || STYLE.phantom;
    const g = (this.group = new THREE.Group());
    g.rotation.order = 'YXZ';
    const std = (c, r = 0.8, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    const suit = std(st.suit), armor = std(st.armor, 0.55, 0.25), skin = std(0x3a3f4e, 0.7), dark = std(0x101218, 0.4, 0.6);
    const accent = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8 });
    this.flashMats = [suit, armor, skin];
    const box = (parent, w, h, d, mat, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
    };
    const pivot = (parent, x, y, z) => { const p = new THREE.Group(); p.position.set(x, y, z); parent.add(p); return p; };

    // jambes (pivot à la hanche)
    const leg = (x) => {
      const p = pivot(g, x, 0.85, 0);
      box(p, 0.2, 0.5, 0.24, suit, 0, -0.25, 0);
      box(p, 0.22, 0.12, 0.27, armor, 0, -0.5, -0.01);   // genouillère
      box(p, 0.19, 0.3, 0.23, suit, 0, -0.68, 0);
      box(p, 0.22, 0.1, 0.32, dark, 0, -0.8, -0.04);     // botte
      return p;
    };
    this.legL = leg(-0.13); this.legR = leg(0.13);

    // haut du corps (oscille à la marche)
    const top = (this.top = pivot(g, 0, 0, 0));
    box(top, 0.46, 0.1, 0.28, dark, 0, 0.9, 0);          // ceinture
    box(top, 0.5, 0.5, 0.3, suit, 0, 1.15, 0);           // torse
    box(top, 0.44, 0.3, 0.06, armor, 0, 1.2, -0.17);     // plastron
    box(top, 0.5, 0.05, 0.31, accent, 0, 1.36, 0);       // bande lumineuse
    for (const sx of [-1, 1]) box(top, 0.2, 0.1, 0.24, armor, sx * 0.33, 1.4, 0); // épaulières

    // buste orientable (bras + arme suivent le regard)
    const upper = (this.upper = pivot(top, 0, 1.3, 0));
    const arm = (sx) => {
      const p = pivot(upper, sx * 0.31, 0.06, 0);
      box(p, 0.14, 0.28, 0.16, suit, 0, -0.14, 0);
      box(p, 0.13, 0.28, 0.15, suit, 0, -0.4, 0);
      box(p, 0.14, 0.08, 0.16, armor, 0, -0.27, 0);      // coudière
      box(p, 0.12, 0.12, 0.12, dark, 0, -0.58, 0);       // gant
      return p;
    };
    this.armL = arm(-1); this.armR = arm(1);
    this.armL.rotation.order = 'YXZ'; this.armL.rotation.y = -0.45; // la main gauche rejoint l'arme
    const gun = pivot(upper, 0.2, -0.12, -0.05);
    box(gun, 0.07, 0.1, 0.5, dark, 0, 0, -0.3);
    box(gun, 0.035, 0.035, 0.3, dark, 0, 0.01, -0.7);
    box(gun, 0.074, 0.012, 0.3, accent, 0, 0.056, -0.3);
    box(gun, 0.05, 0.16, 0.07, dark, 0, -0.12, -0.25);
    box(gun, 0.06, 0.09, 0.2, dark, 0, -0.01, 0.05);

    // tête
    const head = (this.head = pivot(top, 0, 1.45, 0));
    box(head, 0.14, 0.1, 0.14, dark, 0, 0.02, 0);        // cou
    box(head, 0.3, 0.3, 0.3, skin, 0, 0.14, 0);
    box(head, 0.28, 0.07, 0.05, accent, 0, 0.17, -0.16); // visière lumineuse
    box(head, 0.26, 0.08, 0.28, dark, 0, 0.03, -0.01);   // mentonnière

    // détails propres à chaque personnage
    this.cape = null;
    if (charId === 'phantom') {
      box(head, 0.34, 0.2, 0.34, armor, 0, 0.26, 0.01);          // casque
      box(head, 0.06, 0.07, 0.38, accent, 0, 0.38, 0);           // crête
      box(top, 0.4, 0.1, 0.34, accent, 0, 1.42, 0);              // écharpe
      box(top, 0.34, 0.38, 0.16, armor, 0, 1.15, 0.23);          // sac
      box(top, 0.1, 0.1, 0.03, accent, 0, 1.2, -0.21);           // insigne
    } else if (charId === 'volt') {
      box(head, 0.34, 0.16, 0.34, armor, 0, 0.27, 0.01);
      box(head, 0.03, 0.3, 0.03, dark, 0.1, 0.5, 0.08);          // antenne
      box(head, 0.07, 0.07, 0.07, accent, 0.1, 0.67, 0.08);
      box(top, 0.14, 0.14, 0.04, accent, 0, 1.2, -0.21);         // noyau d'énergie
      box(top, 0.36, 0.42, 0.18, armor, 0, 1.15, 0.24);          // réservoir
      for (const sx of [-1, 1]) box(top, 0.02, 0.4, 0.02, accent, sx * 0.1, 1.15, 0.34);
      for (const a of [this.armL, this.armR]) box(a, 0.16, 0.06, 0.18, accent, 0, -0.45, 0); // bobines
    } else if (charId === 'shade') {
      box(head, 0.38, 0.36, 0.38, armor, 0, 0.18, 0.04);         // capuche
      box(head, 0.2, 0.04, 0.03, accent, 0, 0.17, -0.19);        // yeux
      box(head, 0.3, 0.06, 0.1, armor, 0, 0.34, -0.14);          // visière de capuche
      const cape = (this.cape = pivot(top, 0, 1.4, 0.17));
      box(cape, 0.46, 0.9, 0.04, armor, 0, -0.45, 0.03);
      box(cape, 0.46, 0.05, 0.05, accent, 0, -0.88, 0.03);
    } else if (charId === 'medic') {
      box(head, 0.34, 0.2, 0.34, armor, 0, 0.26, 0.01);
      box(head, 0.05, 0.12, 0.02, accent, 0, 0.27, -0.18);       // croix sur le casque
      box(head, 0.12, 0.04, 0.02, accent, 0, 0.27, -0.18);
      box(top, 0.06, 0.2, 0.02, accent, 0, 1.2, -0.21);          // croix sur le torse
      box(top, 0.2, 0.06, 0.02, accent, 0, 1.2, -0.21);
      box(top, 0.38, 0.32, 0.2, armor, 0, 1.15, 0.25);           // sac médical
      box(top, 0.06, 0.2, 0.02, accent, 0, 1.15, 0.36);
      box(top, 0.2, 0.06, 0.02, accent, 0, 1.15, 0.36);
    }

    this.alive = true; this.flashT = 0; this.fall = 0; this.stepDist = 0; this.lastPos = null; this.stepped = false;
    this.moveSpeed = 0; this.targetSpeed = 0; this.phase = 0; this.t = 0; this.pitch = 0;
    const meshes = []; g.traverse((o) => { if (o.isMesh) meshes.push(o); });
    this.ghosts = addGhosts(g, meshes);
  }

  setXray(on) { for (const gh of this.ghosts) gh.visible = !!on && this.alive; }

  setState(s, dt) {
    const p = this.group.position;
    this.stepped = false;
    let sp = 0;
    if (this.lastPos && s.al) {
      sp = Math.hypot(s.p[0] - this.lastPos[0], s.p[2] - this.lastPos[2]) / Math.max(dt, 1e-3);
      if (sp > 3 && !s.c && s.p[1] < 0.05) { this.stepDist += sp * dt; if (this.stepDist > 2.4) { this.stepDist = 0; this.stepped = true; } }
    }
    this.targetSpeed = Math.min(sp, 9);
    this.pitch = Number.isFinite(s.pitch) ? s.pitch : 0;
    this.lastPos = s.p;
    p.set(s.p[0], s.p[1], s.p[2]);
    this.group.rotation.y = s.yaw;
    this.group.scale.y = s.c ? 1.2 / 1.8 : 1;
  }

  setAlive(a) {
    this.alive = a;
    if (!a) for (const gh of this.ghosts) gh.visible = false;
    if (a) { this.fall = 0; this.group.rotation.x = 0; this.lastPos = null; this.moveSpeed = this.targetSpeed = 0; }
  }
  flash() { this.flashT = 0.12; }

  update(dt) {
    this.flashT = Math.max(0, this.flashT - dt);
    for (const m of this.flashMats) m.emissive.setHex(this.flashT > 0 ? 0xff2020 : 0x000000);
    if (!this.alive) { this.fall = Math.min(1, this.fall + dt * 2.5); this.group.rotation.x = -this.fall * Math.PI / 2; return; }

    // animation : marche, balancement des bras, respiration, visée
    this.t += dt;
    this.moveSpeed += (this.targetSpeed - this.moveSpeed) * Math.min(1, 10 * dt);
    this.phase += this.moveSpeed * dt * 1.5;
    const k = Math.min(1, this.moveSpeed / 5), sw = Math.sin(this.phase) * 0.75 * k;
    this.legL.rotation.x = sw; this.legR.rotation.x = -sw;
    this.top.position.y = Math.abs(Math.cos(this.phase)) * 0.025 * k + Math.sin(this.t * 2) * 0.004;
    this.upper.rotation.x = this.pitch * 0.9;
    this.armR.rotation.x = 1.35 + Math.sin(this.phase) * 0.05 * k;
    this.armL.rotation.x = 1.2 - Math.sin(this.phase) * 0.05 * k;
    this.head.rotation.x = this.pitch * 0.5;
    if (this.cape) this.cape.rotation.x = -0.08 - k * 0.4 + Math.sin(this.phase * 0.7) * 0.06 * k;
  }
}

// ---------- Arme en vue subjective ----------
// Chaque arme a son propre modèle (origine = poignée, canon vers -Z). Mains et manches du joueur inclus.
const ACCENT = { pistol: 0x00f0ff, rifle: 0xff3d6e, sniper: 0xffd23d, melee: 0xc9d1ff };

// Chaque constructeur reçoit add(w,h,d,matériau,x,y,z,[rx,ry,rz]) et les matériaux ;
// il retourne { tip: distance de la bouche, fore: z de la main gauche, foreY: hauteur de la main gauche }.
const GUNS = {
  p01(add, m) {
    add(0.045, 0.05, 0.2, m.metal, 0, 0.03, -0.1);              // culasse
    add(0.04, 0.04, 0.17, m.dark, 0, -0.005, -0.085);           // carcasse
    add(0.046, 0.11, 0.06, m.grip, 0, -0.08, 0.0, [-0.22, 0, 0]); // crosse
    add(0.012, 0.04, 0.05, m.dark, 0, -0.035, -0.1);            // pontet
    add(0.02, 0.02, 0.03, m.metal, 0, 0.03, -0.215);            // bouche
    add(0.047, 0.008, 0.14, m.accent, 0, 0.0555, -0.1);         // bande lumineuse
    add(0.01, 0.014, 0.012, m.accent, 0, 0.065, -0.19);         // guidon
    add(0.022, 0.012, 0.012, m.dark, 0, 0.062, -0.02);          // cran de mire
    return { tip: 0.23, fore: 0.01, foreY: -0.1, cup: true };
  },
  shadow(add, m) {
    add(0.04, 0.045, 0.25, m.dark, 0, 0.03, -0.12);
    add(0.038, 0.04, 0.2, m.metal, 0, -0.005, -0.1);
    add(0.044, 0.11, 0.06, m.grip, 0, -0.08, 0.0, [-0.22, 0, 0]);
    add(0.012, 0.04, 0.05, m.dark, 0, -0.035, -0.11);
    add(0.032, 0.032, 0.14, m.dark, 0, 0.03, -0.32);            // silencieux
    add(0.034, 0.006, 0.1, m.accent, 0, 0.049, -0.32);
    add(0.043, 0.006, 0.18, m.accent, 0, 0.0535, -0.12);
    add(0.01, 0.014, 0.012, m.accent, 0, 0.065, -0.23);
    return { tip: 0.4, fore: 0.01, foreY: -0.1, cup: true };
  },
  rapid(add, m) {
    add(0.05, 0.055, 0.19, m.dark, 0, 0.03, -0.095);
    add(0.045, 0.045, 0.16, m.metal, 0, -0.01, -0.08);
    add(0.046, 0.1, 0.06, m.grip, 0, -0.08, 0.0, [-0.22, 0, 0]);
    add(0.03, 0.17, 0.045, m.dark, 0, -0.15, -0.07, [0.08, 0, 0]); // chargeur long
    add(0.054, 0.035, 0.05, m.metal, 0, 0.03, -0.21);           // compensateur
    for (let i = 0; i < 3; i++) add(0.056, 0.006, 0.008, m.accent, 0, 0.03, -0.195 - i * 0.015);
    add(0.012, 0.04, 0.05, m.dark, 0, -0.035, -0.11);
    add(0.05, 0.008, 0.12, m.accent, 0, 0.0585, -0.09);
    return { tip: 0.24, fore: 0.01, foreY: -0.11, cup: true };
  },
  vandal(add, m) {
    add(0.06, 0.09, 0.32, m.dark, 0, 0, -0.16);                 // boîtier
    add(0.052, 0.03, 0.3, m.metal, 0, 0.06, -0.16);             // couvercle
    add(0.065, 0.07, 0.26, m.wood, 0, -0.005, -0.45);           // garde-main
    add(0.025, 0.025, 0.26, m.metal, 0, 0.05, -0.46);           // tube à gaz
    add(0.022, 0.022, 0.2, m.metal, 0, 0.01, -0.7);             // canon
    add(0.036, 0.036, 0.05, m.dark, 0, 0.01, -0.82);            // frein de bouche
    add(0.012, 0.035, 0.012, m.dark, 0, 0.055, -0.77);
    add(0.008, 0.01, 0.008, m.accent, 0, 0.076, -0.77);
    add(0.045, 0.14, 0.07, m.dark, 0, -0.12, -0.2, [0.28, 0, 0]);  // chargeur courbe
    add(0.045, 0.1, 0.07, m.dark, 0, -0.225, -0.255, [0.55, 0, 0]);
    add(0.04, 0.1, 0.05, m.grip, 0, -0.09, -0.02, [-0.3, 0, 0]);
    add(0.05, 0.08, 0.22, m.wood, 0, -0.01, 0.2);                // crosse
    add(0.064, 0.012, 0.14, m.accent, 0, -0.02, -0.16);
    return { tip: 0.85, fore: -0.47, foreY: -0.07 };
  },
  phantom(add, m) {
    add(0.055, 0.085, 0.34, m.dark, 0, 0, -0.17);
    add(0.03, 0.015, 0.34, m.metal, 0, 0.05, -0.17);            // rail
    add(0.04, 0.02, 0.07, m.dark, 0, 0.07, -0.15);              // viseur point rouge
    add(0.04, 0.045, 0.06, m.dark, 0, 0.1, -0.15);
    add(0.03, 0.03, 0.005, m.lens, 0, 0.1, -0.182);
    add(0.06, 0.065, 0.3, m.metal, 0, 0, -0.5);                 // garde-main
    add(0.062, 0.01, 0.2, m.accent, 0, 0, -0.5);
    add(0.02, 0.02, 0.1, m.metal, 0, 0.01, -0.7);
    add(0.04, 0.04, 0.2, m.dark, 0, 0.01, -0.8);                // silencieux
    add(0.042, 0.008, 0.12, m.accent, 0, 0.032, -0.8);
    add(0.04, 0.14, 0.07, m.dark, 0, -0.11, -0.2, [0.1, 0, 0]);
    add(0.04, 0.1, 0.05, m.grip, 0, -0.09, 0, [-0.3, 0, 0]);
    add(0.045, 0.07, 0.2, m.dark, 0, -0.015, 0.2);
    add(0.04, 0.03, 0.12, m.metal, 0, 0.03, 0.18);
    return { tip: 0.9, fore: -0.5, foreY: -0.07 };
  },
  spectre(add, m) {
    add(0.06, 0.09, 0.26, m.dark, 0, 0, -0.13);
    add(0.03, 0.012, 0.26, m.metal, 0, 0.051, -0.13);
    add(0.03, 0.03, 0.04, m.dark, 0, 0.075, -0.1);
    add(0.01, 0.01, 0.01, m.accent, 0, 0.084, -0.12);
    add(0.065, 0.075, 0.14, m.metal, 0, 0, -0.33);              // manchon ventilé
    add(0.067, 0.01, 0.1, m.accent, 0, 0.02, -0.33);
    add(0.02, 0.02, 0.1, m.metal, 0, 0.01, -0.46);
    add(0.04, 0.2, 0.06, m.dark, 0, -0.14, -0.17, [0.05, 0, 0]); // chargeur long
    add(0.035, 0.09, 0.035, m.grip, 0, -0.08, -0.34);           // poignée avant
    add(0.04, 0.09, 0.05, m.grip, 0, -0.09, -0.01, [-0.3, 0, 0]);
    for (const sx of [-1, 1]) add(0.015, 0.05, 0.18, m.metal, sx * 0.027, -0.005, 0.17); // crosse repliable
    add(0.07, 0.07, 0.02, m.grip, 0, -0.005, 0.27);
    return { tip: 0.52, fore: -0.34, foreY: -0.1 };
  },
  sentinel(add, m) {
    add(0.06, 0.08, 0.45, m.dark, 0, 0, -0.1);
    add(0.062, 0.01, 0.3, m.accent, 0, 0.0, -0.1);
    add(0.06, 0.1, 0.32, m.dark, 0, -0.02, 0.28);               // crosse lourde
    add(0.05, 0.03, 0.2, m.metal, 0, 0.05, 0.25);
    add(0.025, 0.025, 0.55, m.metal, 0, 0.015, -0.6);           // canon long
    add(0.045, 0.045, 0.08, m.dark, 0, 0.015, -0.93);           // frein de bouche
    add(0.05, 0.05, 0.34, m.dark, 0, 0.095, -0.1);              // lunette
    add(0.07, 0.07, 0.07, m.dark, 0, 0.095, -0.3);
    add(0.065, 0.065, 0.06, m.dark, 0, 0.095, 0.08);
    add(0.06, 0.06, 0.004, m.lens, 0, 0.095, -0.336);
    add(0.03, 0.04, 0.03, m.metal, 0, 0.06, -0.05);
    add(0.03, 0.04, 0.03, m.metal, 0, 0.06, -0.2);
    add(0.1, 0.015, 0.015, m.metal, 0.04, 0.02, 0.02);          // levier de culasse
    add(0.03, 0.03, 0.03, m.dark, 0.095, 0.02, 0.02);
    add(0.04, 0.06, 0.1, m.dark, 0, -0.07, -0.05);
    for (const sx of [-1, 1]) add(0.01, 0.01, 0.2, m.metal, sx * 0.03, -0.04, -0.55); // bipied replié
    add(0.04, 0.09, 0.05, m.grip, 0, -0.08, 0.0, [-0.3, 0, 0]);
    return { tip: 0.97, fore: -0.4, foreY: -0.06 };
  },
  falcon(add, m) {
    add(0.055, 0.08, 0.4, m.dark, 0, 0, -0.1);
    add(0.057, 0.01, 0.25, m.accent, 0, 0.0, -0.1);
    add(0.05, 0.09, 0.28, m.dark, 0, -0.02, 0.26);              // crosse à trou de pouce
    add(0.022, 0.022, 0.45, m.metal, 0, 0.015, -0.52);
    add(0.04, 0.04, 0.06, m.metal, 0, 0.015, -0.78);
    add(0.04, 0.04, 0.26, m.dark, 0, 0.09, -0.08);              // lunette
    add(0.055, 0.055, 0.05, m.dark, 0, 0.09, -0.22);
    add(0.05, 0.05, 0.04, m.dark, 0, 0.09, 0.06);
    add(0.035, 0.035, 0.004, m.lens, 0, 0.09, -0.247);
    add(0.025, 0.035, 0.025, m.metal, 0, 0.058, -0.04);
    add(0.025, 0.035, 0.025, m.metal, 0, 0.058, -0.15);
    add(0.04, 0.1, 0.07, m.dark, 0, -0.09, -0.08, [0.1, 0, 0]);
    add(0.04, 0.09, 0.05, m.grip, 0, -0.08, 0.0, [-0.3, 0, 0]);
    return { tip: 0.81, fore: -0.38, foreY: -0.06 };
  },
  knife(add, m) {
    add(0.012, 0.05, 0.26, m.steel, 0, 0.02, -0.2);             // lame
    add(0.012, 0.03, 0.06, m.steel, 0, 0.012, -0.36, [0, 0, 0]);
    add(0.014, 0.006, 0.3, m.accent, 0, -0.008, -0.2);          // tranchant lumineux
    add(0.016, 0.01, 0.26, m.dark, 0, 0.05, -0.2);
    add(0.032, 0.065, 0.016, m.dark, 0, 0.012, -0.065);         // garde
    add(0.03, 0.04, 0.12, m.grip, 0, 0, 0.0);                   // manche
    for (let i = 0; i < 3; i++) add(0.032, 0.042, 0.01, m.accent, 0, 0, -0.03 + i * 0.04);
    add(0.036, 0.046, 0.02, m.metal, 0, 0, 0.07);
    return { tip: 0.38, fore: null };
  },
};

export function buildViewModel(w) {
  const g = new THREE.Group();
  const col = ACCENT[w.cat] || 0x00f0ff;
  const std = (c, r, mt) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: mt });
  const m = {
    dark: std(0x1b1d24, 0.45, 0.7), metal: std(0x434955, 0.3, 0.9), steel: std(0xc3c9d6, 0.2, 0.95),
    grip: std(0x121318, 0.95, 0.05), wood: std(0x3b2a1e, 0.8, 0.05),
    accent: new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9 }),
    lens: new THREE.MeshStandardMaterial({ color: 0x66aaff, emissive: 0x2255aa, emissiveIntensity: 0.7, roughness: 0.1, metalness: 0.4, transparent: true, opacity: 0.85 }),
    glove: std(0x23262f, 0.9, 0.05), sleeve: std(0x2a2f3b, 0.85, 0.05),
  };
  const add = (bw, bh, bd, mat, x, y, z, rot) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat);
    mesh.position.set(x, y, z);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    g.add(mesh); return mesh;
  };
  const info = (GUNS[w.id] || GUNS[w.melee ? 'knife' : w.cat === 'sniper' ? 'falcon' : w.cat === 'rifle' ? 'vandal' : 'p01'])(add, m);

  // main droite (sur la poignée) + avant-bras
  add(0.056, 0.075, 0.085, m.glove, 0, -0.065, 0.005);
  add(0.058, 0.02, 0.07, m.glove, 0, -0.025, 0.0);               // dessus des doigts
  add(0.072, 0.072, 0.34, m.sleeve, 0.012, -0.1, 0.22, [-0.14, 0.04, 0]);
  add(0.078, 0.078, 0.02, m.accent, 0.008, -0.09, 0.06, [-0.14, 0.04, 0]); // manchette lumineuse
  // main gauche (garde-main / dessous de la poignée)
  if (info.fore != null) {
    add(0.065, 0.055, 0.1, m.glove, -0.012, info.foreY, info.fore);
    add(0.065, 0.065, 0.4, m.sleeve, -0.065, info.foreY - 0.04, info.fore + 0.25, [-0.1, -0.22, 0]);
    add(0.07, 0.07, 0.02, m.accent, -0.045, info.foreY - 0.03, info.fore + 0.1, [-0.1, -0.22, 0]);
  }

  const tip = info.tip;
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.02, -tip);
  g.add(muzzle);
  // flash de bouche : noyau + deux plans en croix
  const flash = new THREE.Group();
  const fm = new THREE.MeshBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false });
  const big = w.cat === 'sniper' ? 1.5 : w.cat === 'rifle' ? 1.1 : 0.8;
  flash.add(new THREE.Mesh(new THREE.SphereGeometry(0.035 * big, 8, 8), fm));
  for (const r of [0, Math.PI / 2]) {
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.2 * big, 0.04 * big), fm);
    pl.rotation.z = r; pl.position.z = -0.03 * big; flash.add(pl);
  }
  flash.visible = false;
  muzzle.add(flash);
  g.userData = { muzzle, flash };
  return g;
}
