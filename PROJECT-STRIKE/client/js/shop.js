// Boutique et économie (données partagées client / serveur). Valeurs modifiables ici pour l'équilibrage.
export const ECON = {
  start: 800,      // crédits au début de la partie
  win: 3000,       // manche gagnée
  loss: 1900,      // manche perdue (ou égalité)
  lossStep: 500,   // bonus par défaite consécutive supplémentaire
  lossMax: 2900,   // plafond du gain après défaites
  kill: 200,       // par élimination
  cap: 9000,       // maximum de crédits
  shieldAbsorb: 0.66, // part des dégâts absorbée par le bouclier
};
export const BUY_MS = 20000;        // durée de la phase d'achat
export const BUY_READY_MS = 3000;   // compte à rebours restant quand tous les joueurs sont prêts
export const DEFAULT_SIDEARM = 'p01';

// group : sidearm = emplacement 2 · primary = emplacement 1 · type shield = protection
export const SHOP_ITEMS = [
  { id: 'p01',      type: 'weapon', group: 'sidearm', cost: 0 },
  { id: 'shadow',   type: 'weapon', group: 'sidearm', cost: 500 },
  { id: 'rapid',    type: 'weapon', group: 'sidearm', cost: 400 },
  { id: 'spectre',  type: 'weapon', group: 'primary', cost: 1600 },
  { id: 'phantom',  type: 'weapon', group: 'primary', cost: 2400 },
  { id: 'vandal',   type: 'weapon', group: 'primary', cost: 2900 },
  { id: 'falcon',   type: 'weapon', group: 'primary', cost: 1100 },
  { id: 'sentinel', type: 'weapon', group: 'primary', cost: 4500 },
  { id: 'shield_light', type: 'shield', name: 'Bouclier léger', value: 25, cost: 400 },
  { id: 'shield_heavy', type: 'shield', name: 'Bouclier lourd', value: 50, cost: 1000 },
];
export const SHOP_BY_ID = Object.fromEntries(SHOP_ITEMS.map((i) => [i.id, i]));
export const slotOf = (it) => (it.type === 'shield' ? 'shield' : it.group === 'sidearm' ? 2 : 1);
export const lossBonus = (streak) => Math.min(ECON.lossMax, ECON.loss + Math.max(0, streak - 1) * ECON.lossStep);
