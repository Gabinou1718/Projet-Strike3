// Boutique et économie côté serveur (le serveur est la source de vérité : crédits, achats, bouclier).
import { ECON, BUY_READY_MS, DEFAULT_SIDEARM, SHOP_BY_ID, slotOf, lossBonus } from '../client/js/shop.js';

const cap = (c) => Math.min(ECON.cap, c);
const playersOf = (room) => [...room.players.values()];

// Tenue de base : pas d'arme principale, P-01, pas de bouclier
export function resetKit(p) {
  p.loadout.equip(1, null);
  p.loadout.equip(2, DEFAULT_SIDEARM);
  p.shieldMax = 0; p.shield = 0;
}

export function initEconomy(p) {
  resetKit(p);
  Object.assign(p, { credits: ECON.start, lossStreak: 0, roundGain: 0, bought: {}, ready: false, alive: true });
}

export const shopState = (p) => ({
  credits: p.credits, shield: p.shieldMax,
  ids: { 1: p.loadout.ids[1], 2: p.loadout.ids[2] }, slot: p.loadout.slot,
  bought: Object.fromEntries(Object.entries(p.bought).map(([k, v]) => [k, v.cost])),
});

function setKey(p, key, v) {
  if (key === 'shield') { p.shieldMax = v || 0; p.shield = p.shieldMax; }
  else p.loadout.equip(key, v);
}

const fail = (error) => ({ ok: false, error });

export function handleBuy(room, p, d) {
  if (!room.shop || room.status !== 'prepare' || room.paused || !p.alive) return fail("La boutique n'est ouverte qu'en phase d'achat.");
  const it = SHOP_BY_ID[d?.id];
  if (!it) return fail('Article inconnu.');
  const key = slotOf(it);
  const cur = key === 'shield' ? p.shieldMax : p.loadout.ids[key];
  const target = it.type === 'shield' ? it.value : it.id;
  const entry = p.bought[key];

  if (cur === target) { // article déjà équipé : revente possible uniquement s'il a été acheté pendant cette phase
    if (!entry) return fail('Déjà équipé.');
    p.credits += entry.cost;
    setKey(p, key, entry.prev);
    delete p.bought[key];
    return { ok: true, state: shopState(p) };
  }
  if (key === 'shield' && !entry && p.shieldMax > it.value) return fail('Vous avez déjà une meilleure protection.');
  const refund = entry ? entry.cost : 0; // remplacer un achat de cette phase rembourse l'ancien
  if (p.credits + refund < it.cost) return fail('Crédits insuffisants.');
  const prev = entry ? entry.prev : cur;
  p.credits = p.credits + refund - it.cost;
  setKey(p, key, target);
  if (target === prev) delete p.bought[key]; // retour à l'équipement d'origine : plus rien à revendre
  else p.bought[key] = { cost: it.cost, prev };
  return { ok: true, state: shopState(p) };
}

// Tous les joueurs prêts : on raccourcit la phase d'achat.
export function handleReady(room, p) {
  if (!room.shop || room.status !== 'prepare') return;
  p.ready = true;
  if (playersOf(room).every((x) => x.ready) && room.prepareEnd - room.t > BUY_READY_MS) {
    room.prepareEnd = room.t + BUY_READY_MS;
    room.emit('shop:end', { ms: BUY_READY_MS });
  }
}

export function awardKill(room, killer) {
  if (!room.shop) return;
  killer.credits = cap(killer.credits + ECON.kill);
  killer.roundGain += ECON.kill;
}

export function awardRound(room, winner) {
  if (!room.shop) return;
  for (const p of playersOf(room)) {
    let gain;
    if (p === winner) { p.lossStreak = 0; gain = ECON.win; }
    else { p.lossStreak++; gain = lossBonus(p.lossStreak); }
    p.credits = cap(p.credits + gain);
    p.roundGain += gain;
    room.emitTo(p, 'credits', { credits: p.credits, delta: p.roundGain });
  }
}

// Début de manche : un joueur éliminé perd son équipement ; le bouclier est rechargé.
export function prepareKit(p) {
  if (!p.alive) resetKit(p);
  p.shield = p.shieldMax;
  p.bought = {}; p.ready = false; p.roundGain = 0;
}
