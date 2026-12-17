// Paramètres du jeu (sauvegardés localement dans le navigateur — aucune donnée personnelle envoyée).
const KEY = 'project-strike-settings-v1';

// Touches par défaut : codes PHYSIQUES (KeyW = la touche "Z" d'un clavier AZERTY, KeyA = "Q", etc.)
export const DEFAULT_KEYS = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD',
  jump: 'Space', run: 'ShiftLeft', crouch: 'ControlLeft', reload: 'KeyR', interact: 'KeyE',
  slot1: 'Digit1', slot2: 'Digit2', slot3: 'Digit3', ability: 'Digit4', scores: 'Tab',
};

export const ACTION_LABELS = {
  forward: 'Avancer', back: 'Reculer', left: 'Aller à gauche', right: 'Aller à droite',
  jump: 'Sauter', run: 'Courir', crouch: "S'accroupir", reload: 'Recharger', interact: 'Interagir',
  slot1: 'Arme principale', slot2: 'Arme secondaire', slot3: 'Couteau', ability: 'Capacité spéciale',
  scores: 'Tableau des scores',
};

export const RESOLUTIONS = ['1280x720', '1600x900', '1920x1080', 'fullscreen'];
export const RESOLUTION_LABELS = { '1280x720': '1280 × 720', '1600x900': '1600 × 900', '1920x1080': '1920 × 1080', fullscreen: 'Plein écran' };

export const GRAPHICS = {
  low:    { label: 'Faible', shadows: false, antialias: false, shadowSize: 0, lights: 0 },
  medium: { label: 'Moyen',  shadows: true,  antialias: false, shadowSize: 1024, lights: 2 },
  high:   { label: 'Élevé',  shadows: true,  antialias: true,  shadowSize: 2048, lights: 4 },
};

export const DEFAULTS = {
  name: 'Joueur', character: 'phantom', primary: 'vandal', secondary: 'p01',
  graphics: 'medium', resolution: '1280x720',
  sensX: 1, sensY: 1,
  volMaster: 0.8, volSfx: 1, volMusic: 0.5, volVoice: 1, music: true,
};

export function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...DEFAULTS, ...raw, keys: { ...DEFAULT_KEYS, ...(raw.keys || {}) } };
  } catch {
    return { ...DEFAULTS, keys: { ...DEFAULT_KEYS } };
  }
}

export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* stockage indisponible */ }
}
