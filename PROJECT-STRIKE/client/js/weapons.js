// Armes : statistiques (faciles à équilibrer ici) + logique de munitions + zones de touche.
// Fichier "pur" : utilisé par le client ET le serveur.
import { rayAABB } from './maps.js';

// Multiplicateurs de dégâts par zone (cahier des charges §4.2)
export const ZONES = { head: 2.5, torso: 1, arms: 0.8, legs: 0.7 };

// rpm = cadence (coups/minute) · spread = dispersion (rad) · recoil = recul (rad/tir)
// range = portée (m) au-delà de laquelle les dégâts baissent · speed = vitesse de déplacement associée
export const WEAPONS = {
  p01:      { id: 'p01', name: 'P-01', cat: 'pistol', note: 'Équilibré', damage: 25, mag: 12, reserve: 48, rpm: 360, auto: false, spread: 0.006, recoil: 0.014, range: 35, reload: 1.5, speed: 1.0 },
  shadow:   { id: 'shadow', name: 'Shadow', cat: 'pistol', note: 'Précis', damage: 35, mag: 8, reserve: 32, rpm: 240, auto: false, spread: 0.003, recoil: 0.022, range: 45, reload: 1.7, speed: 1.0 },
  rapid:    { id: 'rapid', name: 'Rapid', cat: 'pistol', note: 'Tir rapide', damage: 18, mag: 20, reserve: 80, rpm: 600, auto: true, spread: 0.012, recoil: 0.010, range: 30, reload: 1.6, speed: 1.0 },
  vandal:   { id: 'vandal', name: 'Vandal X', cat: 'rifle', note: 'Puissant', damage: 40, mag: 25, reserve: 75, rpm: 540, auto: true, spread: 0.009, recoil: 0.017, range: 60, reload: 2.4, speed: 0.92 },
  phantom:  { id: 'phantom', name: 'Phantom X', cat: 'rifle', note: 'Polyvalent', damage: 32, mag: 30, reserve: 90, rpm: 660, auto: true, spread: 0.008, recoil: 0.013, range: 55, reload: 2.2, speed: 0.95 },
  spectre:  { id: 'spectre', name: 'Spectre', cat: 'rifle', note: 'Tir rapide', damage: 22, mag: 30, reserve: 90, rpm: 780, auto: true, spread: 0.012, recoil: 0.009, range: 40, reload: 2.0, speed: 0.98 },
  sentinel: { id: 'sentinel', name: 'Sentinel', cat: 'sniper', note: 'Très puissant', damage: 90, mag: 5, reserve: 15, rpm: 42, auto: false, spread: 0.0012, recoil: 0.07, range: 120, reload: 3.2, speed: 0.84, scope: true, zoom: 4 },
  falcon:   { id: 'falcon', name: 'Falcon', cat: 'sniper', note: 'Précision rapide', damage: 65, mag: 8, reserve: 24, rpm: 85, auto: false, spread: 0.002, recoil: 0.04, range: 100, reload: 2.6, speed: 0.88, scope: true, zoom: 3 },
  knife:    { id: 'knife', name: 'Couteau', cat: 'melee', note: 'Corps à corps', damage: 50, mag: 0, reserve: 0, rpm: 100, auto: false, melee: true, range: 2.4, speed: 1.05, spread: 0, recoil: 0, reload: 0 },
};

export const PRIMARY_IDS = ['vandal', 'phantom', 'spectre', 'sentinel', 'falcon'];
export const PISTOL_IDS = ['p01', 'shadow', 'rapid'];

export function damageFor(w, zone, dist) {
  if (w.melee) return w.damage;
  let d = w.damage * (ZONES[zone] ?? 1);
  if (dist > w.range) d *= 0.6; // atténuation au-delà de la portée
  return Math.max(1, Math.round(d));
}

// Boîtes de touche d'un joueur, repère local (origine = pieds, avant = -Z)
export const HITBOXES = [
  { zone: 'head', min: [-0.17, 1.4, -0.17], max: [0.17, 1.8, 0.17] },
  { zone: 'torso', min: [-0.26, 0.85, -0.2], max: [0.26, 1.4, 0.2] },
  { zone: 'arms', min: [0.26, 0.8, -0.2], max: [0.44, 1.4, 0.2] },
  { zone: 'arms', min: [-0.44, 0.8, -0.2], max: [-0.26, 1.4, 0.2] },
  { zone: 'legs', min: [-0.27, 0, -0.2], max: [0.27, 0.85, 0.2] },
];

// pose = { p:[x,y,z], yaw, crouch } · o = origine du tir · d = direction (unitaire)
// Retourne { t, zone } ou null
export function hitTestPlayer(pose, o, d) {
  const k = pose.crouch ? 1.8 / 1.2 : 1; // accroupi : on étire le repère pour réutiliser les mêmes boîtes
  const ox = o[0] - pose.p[0], oy = (o[1] - pose.p[1]) * k, oz = o[2] - pose.p[2];
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  const lo = [ox * c - oz * s, oy, ox * s + oz * c];
  const ld = [d[0] * c - d[2] * s, d[1] * k, d[0] * s + d[2] * c];
  let best = null;
  for (const hb of HITBOXES) {
    const t = rayAABB(lo, ld, hb.min, hb.max);
    if (t < Infinity && (!best || t < best.t)) best = { t, zone: hb.zone };
  }
  return best;
}

// Munitions / arme active / rechargement. `now` = horloge en ms fournie par l'appelant.
export class Loadout {
  constructor(primary, secondary) {
    this.ids = { 1: primary, 2: secondary, 3: 'knife' };
    this.reset();
  }
  reset() {
    this.ammo = {};
    for (const s of [1, 2]) {
      const w = WEAPONS[this.ids[s]];
      this.ammo[s] = w ? { mag: w.mag, reserve: w.reserve } : { mag: 0, reserve: 0 }; // emplacement vide (boutique)
    }
    this.ammo[3] = { mag: 0, reserve: 0 };
    this.slot = this.ids[1] ? 1 : 2;
    this.reloadEnd = 0;
    this.nextShot = 0;
  }
  get weapon() { return WEAPONS[this.ids[this.slot]]; }
  get mag() { return this.ammo[this.slot].mag; }
  get reserve() { return this.ammo[this.slot].reserve; }
  canShoot(now) {
    if (now < this.nextShot) return false;
    if (this.weapon.melee) return true;
    return !this.reloadEnd && this.ammo[this.slot].mag > 0;
  }
  fire(now, k = 1) {
    const w = this.weapon;
    this.nextShot = now + (60000 / w.rpm) * k;
    if (!w.melee) this.ammo[this.slot].mag--;
  }
  startReload(now) {
    const w = this.weapon, a = this.ammo[this.slot];
    if (w.melee || this.reloadEnd || a.mag >= w.mag || a.reserve <= 0) return false;
    this.reloadEnd = now + w.reload * 1000;
    return true;
  }
  finishReload() {
    const w = this.weapon, a = this.ammo[this.slot];
    const take = Math.min(w.mag - a.mag, a.reserve);
    a.mag += take;
    a.reserve -= take;
    this.reloadEnd = 0;
  }
  refill() { // debug : chargeurs et réserves pleins
    for (const s of [1, 2]) { const w = WEAPONS[this.ids[s]]; if (w) this.ammo[s] = { mag: w.mag, reserve: w.reserve }; }
    this.reloadEnd = 0;
  }
  equip(slot, id) { // boutique : met une arme (ou rien) dans l'emplacement 1 ou 2
    const w = id && Object.hasOwn(WEAPONS, id) && !WEAPONS[id].melee ? WEAPONS[id] : null;
    this.ids[slot] = w ? id : null;
    this.ammo[slot] = w ? { mag: w.mag, reserve: w.reserve } : { mag: 0, reserve: 0 };
    this.reloadEnd = 0;
    if (w) this.slot = slot;
    else if (this.slot === slot) this.slot = this.ids[1] ? 1 : 2;
  }
  give(id) { // debug : remplace l'arme principale et la sélectionne
    const w = Object.hasOwn(WEAPONS, id) ? WEAPONS[id] : null;
    if (!w || w.melee) return false;
    this.ids[1] = id;
    this.ammo[1] = { mag: w.mag, reserve: w.reserve };
    this.slot = 1; this.reloadEnd = 0;
    return true;
  }
  switch(slot, now = 0) {
    if (slot === this.slot || !this.ids[slot]) return false;
    this.slot = slot;
    this.reloadEnd = 0;
    this.nextShot = now + 250; // temps de sortie de l'arme
    return true;
  }
}
