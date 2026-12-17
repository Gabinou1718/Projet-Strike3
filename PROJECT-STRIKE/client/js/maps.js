// Cartes et utilitaires de collision.
// Fichier "pur" (aucune dépendance navigateur) : partagé entre le client et le serveur.

const HALF = 30; // demi-taille de l'arène (60 x 60 m)

const box = (x, z, w, d, h = 3, o = {}) => ({ x, z, w, d, h, y: 0, kind: 'wall', ...o });
const crate = (x, z, w = 2, d = 2, h = 1.3) => box(x, z, w, d, h, { kind: 'crate' });

// Escalier : n marches de 0,35 m suivies d'une plateforme. dir = '+x' | '-x' | '+z' | '-z'
function stairs(x, z, n, dir, width = 3, platform = 4, step = 0.35, run = 0.9) {
  const sx = dir === '+x' ? 1 : dir === '-x' ? -1 : 0;
  const sz = dir === '+z' ? 1 : dir === '-z' ? -1 : 0;
  const mk = (off, len, h) => {
    const horiz = sx !== 0;
    return box(x + sx * off, z + sz * off, horiz ? len : width, horiz ? width : len, h, { kind: 'stair' });
  };
  const out = [];
  for (let i = 0; i < n; i++) out.push(mk(i * run + run / 2, run, step * (i + 1)));
  out.push(mk(n * run + platform / 2, platform, step * n));
  return out;
}

// Yaw : 0 = regarde vers -Z. Avant = (-sin yaw, -cos yaw).
const SPAWNS = [
  [0, 0, -25, Math.PI],
  [0, 0, 25, 0],
  [-25, 0, 0, -Math.PI / 2],
  [25, 0, 0, Math.PI / 2],
];

// "half" est dupliqué par symétrie centrale (rotation 180°) => carte parfaitement équilibrée.
const MAPS = {
  neon: {
    name: 'NEON CITY',
    desc: 'Ville futuriste : bâtiments, rues étroites, caisses et néons.',
    wallH: 12,
    theme: {
      sky: 0x05060f, fog: 0x05060f, fogNear: 35, fogFar: 110,
      floor: 0x12142a, line: 0x2a2f6a, wall: 0x1b1f3d, crate: 0x2c3270,
      accent: [0x00f0ff, 0xff2bd6], hemiSky: 0x6670ff, hemiGround: 0x101020, hemi: 0.75,
      sun: 0.35, sunColor: 0x9aa8ff, trim: true, skyline: true,
      lights: [
        { x: -11, y: 5, z: -4, c: 0xff2bd6, i: 30, d: 28 },
        { x: 11, y: 5, z: 4, c: 0x00f0ff, i: 30, d: 28 },
        { x: 0, y: 6, z: -14, c: 0x00f0ff, i: 22, d: 26 },
        { x: 0, y: 6, z: 14, c: 0xff2bd6, i: 22, d: 26 },
      ],
    },
    half: [
      box(-11, -11, 8, 7, 9, { kind: 'building' }),
      box(12, -12, 7, 6, 9, { kind: 'building' }),
      box(15, -2, 4, 9, 9, { kind: 'building' }),
      crate(-3, -4), crate(4, -7), crate(-6, -17),
      ...stairs(-4, -13, 4, '+x', 3),
    ],
    center: [crate(0, 0, 6, 2, 1.3)],
  },
  desert: {
    name: 'DESERT BASE',
    desc: 'Base militaire désertique : hangars, conteneurs et zones ouvertes.',
    wallH: 7,
    theme: {
      sky: 0xd9b98a, fog: 0xd9b98a, fogNear: 50, fogFar: 160,
      floor: 0xc7a269, line: 0xb48f58, wall: 0x8f8266, crate: 0x58663f,
      accent: [0xffaa00], hemiSky: 0xfff1d0, hemiGround: 0x8a6a3a, hemi: 0.95,
      sun: 1.1, sunColor: 0xfff0cc, trim: false, skyline: false, lights: [],
    },
    half: [
      box(-11, -16, 10, 1, 5, { kind: 'hangar' }),
      box(-16, -12.5, 1, 8, 5, { kind: 'hangar' }),
      box(-6, -12.5, 1, 8, 5, { kind: 'hangar' }),
      crate(-12, -13),
      box(7, -13, 7, 2.4, 2.6, { kind: 'container' }),
      box(13, -8, 2.4, 7, 2.6, { kind: 'container' }),
      box(1, -8, 2.4, 6, 2.6, { kind: 'container' }),
      crate(-4, -4), crate(8, -2),
      ...stairs(-5, -2, 3, '-x', 3),
    ],
    center: [box(0, 0, 4, 4, 1.3, { kind: 'crate' })],
  },
  underground: {
    name: 'UNDERGROUND',
    desc: 'Complexe souterrain : couloirs, salles, passages techniques, zones sombres.',
    wallH: 4,
    theme: {
      sky: 0x050506, fog: 0x050506, fogNear: 4, fogFar: 42,
      floor: 0x25262b, line: 0x35363d, wall: 0x3a3d46, crate: 0x4a5036,
      accent: [0xff5a1f, 0x22ffaa], hemiSky: 0x556070, hemiGround: 0x101010, hemi: 0.4,
      sun: 0, sunColor: 0xffffff, trim: true, skyline: false, ceiling: true,
      lights: [
        { x: -12, y: 3.4, z: -12, c: 0xff5a1f, i: 18, d: 20 },
        { x: 12, y: 3.4, z: 12, c: 0xff5a1f, i: 18, d: 20 },
        { x: 0, y: 3.4, z: -20, c: 0x22ffaa, i: 14, d: 22 },
        { x: 0, y: 3.4, z: 20, c: 0x22ffaa, i: 14, d: 22 },
      ],
    },
    half: [
      box(-8, -12, 1, 8, 4), box(-8, -3, 1, 4, 4),
      box(4, -13, 1, 10, 4), box(10, -7, 8, 1, 4), box(-14, -6, 6, 1, 4),
      crate(-3, -14, 2, 2, 1.5), crate(14, -14, 3, 3), crate(0, -6),
      ...stairs(12, -16, 3, '-x', 3, 3),
    ],
    center: [box(0, 0, 8, 1, 4)],
  },
  // Carte réservée au mode Entraînement (non proposée en ligne)
  training: {
    name: 'POLYGONE',
    desc: "Zone d'entraînement.",
    hidden: true,
    wallH: 10,
    theme: {
      sky: 0x0a0c18, fog: 0x0a0c18, fogNear: 60, fogFar: 140,
      floor: 0x161a30, line: 0x2f3a78, wall: 0x1d2244, crate: 0x2c3270,
      accent: [0x00f0ff], hemiSky: 0x8890ff, hemiGround: 0x151525, hemi: 0.9,
      sun: 0.5, sunColor: 0xb0b8ff, trim: true, skyline: false,
      lights: [],
    },
    half: [crate(-9, -19), crate(9, -19)],
    center: [],
  },
};

export const MAP_IDS = Object.keys(MAPS).filter((k) => !MAPS[k].hidden);
export const mapInfo = (id) => ({ id, name: MAPS[id].name, desc: MAPS[id].desc });

const cache = {};
export function buildMap(id = 'neon') {
  if (cache[id]) return cache[id];
  const def = MAPS[id] || MAPS.neon;
  const raw = [];
  for (const b of def.half) raw.push(b, { ...b, x: -b.x, z: -b.z });
  raw.push(...def.center);
  const T = 1, H = def.wallH;
  raw.push(
    box(0, -HALF - T / 2, 2 * HALF + 2 * T, T, H, { kind: 'outer' }),
    box(0, HALF + T / 2, 2 * HALF + 2 * T, T, H, { kind: 'outer' }),
    box(-HALF - T / 2, 0, T, 2 * HALF, H, { kind: 'outer' }),
    box(HALF + T / 2, 0, T, 2 * HALF, H, { kind: 'outer' }),
  );
  const boxes = raw.map((b) => ({
    ...b,
    min: [b.x - b.w / 2, b.y, b.z - b.d / 2],
    max: [b.x + b.w / 2, b.y + b.h, b.z + b.d / 2],
  }));
  return (cache[id] = { id, name: def.name, desc: def.desc, theme: def.theme, boxes, spawns: SPAWNS, half: HALF, wallH: H });
}

// ---- Lancer de rayon contre des boîtes alignées sur les axes (méthode des "slabs") ----
export function rayAABB(o, d, mn, mx) {
  let t0 = 0, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < mn[i] || o[i] > mx[i]) return Infinity;
    } else {
      let a = (mn[i] - o[i]) / d[i], b = (mx[i] - o[i]) / d[i];
      if (a > b) { const s = a; a = b; b = s; }
      if (a > t0) t0 = a;
      if (b < t1) t1 = b;
      if (t0 > t1) return Infinity;
    }
  }
  return t0;
}

export function raycastBoxes(boxes, o, d, maxT = Infinity) {
  let best = maxT;
  for (const b of boxes) {
    const t = rayAABB(o, d, b.min, b.max);
    if (t < best) best = t;
  }
  return best;
}
