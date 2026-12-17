// Interface de la boutique (touche B) : phase d'achat en début de manche, comme dans Valorant.
// En ligne : le serveur valide les achats. Entraînement : tout est gratuit.
import { WEAPONS } from './weapons.js';
import { SHOP_BY_ID, ECON, slotOf } from './shop.js';

export const SHOP_KEY = 'KeyB';
const GROUPS = [
  { t: 'Pistolets', ids: ['p01', 'shadow', 'rapid'] },
  { t: "Fusils d'assaut", ids: ['spectre', 'phantom', 'vandal'] },
  { t: 'Fusils de précision', ids: ['falcon', 'sentinel'] },
  { t: 'Protection', ids: ['shield_light', 'shield_heavy'] },
];
const fmt = (n) => Number(n).toLocaleString('fr-FR');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class ShopUI {
  constructor(game) {
    this.g = game;
    this.open = false; this.phase = false; this.readySent = false;
    this.build();
    this.keyFn = (e) => this.onKey(e);
    document.addEventListener('keydown', this.keyFn);
  }

  build() {
    const el = (this.el = document.createElement('div'));
    el.id = 'shop'; el.className = 'hidden';
    el.innerHTML = `
      <div class="shop-top">
        <div class="shop-title">BOUTIQUE<small id="shop-sub"></small></div>
        <div class="shop-stat"><span>CRÉDITS</span><b id="shop-cr">0</b></div>
        <div class="shop-stat" id="shop-tm-box"><span>DÉBUT DANS</span><b id="shop-tm">--</b></div>
        <div class="shop-btns">
          <button class="shop-ready" data-s="ready">PRÊT</button>
          <button data-s="close">FERMER <kbd>B</kbd></button>
        </div>
      </div>
      <div class="shop-load" id="shop-load"></div>
      <div class="shop-cols" id="shop-cols"></div>
      <div class="shop-foot">Cliquez sur un article acheté pendant cette phase pour le revendre · B ou Échap : fermer</div>`;
    document.body.appendChild(el);
    this.cr = el.querySelector('#shop-cr'); this.tm = el.querySelector('#shop-tm');
    this.sub = el.querySelector('#shop-sub'); this.load = el.querySelector('#shop-load');
    this.cols = el.querySelector('#shop-cols'); this.readyBtn = el.querySelector('[data-s="ready"]');
    this.tmBox = el.querySelector('#shop-tm-box');
    el.addEventListener('click', (e) => {
      const card = e.target.closest('[data-item]');
      if (card && !card.disabled) return this.g.shopBuy(card.dataset.item);
      const b = e.target.closest('[data-s]');
      if (!b) return;
      if (b.dataset.s === 'close') this.close(true);
      else if (b.dataset.s === 'ready' && !this.readySent) { this.readySent = true; this.g.shopReady(); this.render(); }
    });
  }

  // ------------------------------------------------------------ ouverture / fermeture
  onKey(e) {
    const g = this.g;
    if (!g.running || g.state === 'ended' || g.controls.capture || e.repeat) return;
    if (e.code === SHOP_KEY) {
      if (this.open) { e.preventDefault(); this.close(true); }
      else if (this.available()) { e.preventDefault(); this.show(); }
      else if (g.online && g.state === 'live' && g.options.shop) g.ui.toast("La boutique n'est ouverte qu'en début de manche.", 1800);
    } else if (e.code === 'Escape' && this.open) this.close(false);
  }

  available() { return !this.g.online || (this.phase && this.g.state === 'prepare'); }

  openPhase() { // début de manche : la boutique s'ouvre toute seule
    this.phase = true; this.readySent = false;
    this.show();
  }

  endPhase() { // fin de la phase d'achat (début de manche)
    this.phase = false;
    if (this.open) this.close(true);
  }

  show() {
    const g = this.g;
    this.open = true;
    if (!g.online) g.syncTrainingKit();
    this.el.classList.remove('hidden');
    g.ui.showPause(false); g.ui.clearMsg();
    g.controls.unlock();   // le curseur redevient utilisable pour cliquer
    this.render();
  }

  close(relock) {
    if (!this.open) return;
    this.open = false;
    this.el.classList.add('hidden');
    this.g.lastCount = null; // réaffiche le compte à rebours
    if (relock) this.g.controls.lock();
    else if (this.g.running && this.g.state !== 'ended') this.g.ui.showPause(true, 'PAUSE');
  }

  // ------------------------------------------------------------ affichage
  update(now) {
    if (!this.open) return;
    const g = this.g;
    if (this.phase) this.tm.textContent = Math.max(0, Math.ceil((g.prepareEnd - now) / 1000)) + ' s';
  }

  render() {
    if (!this.open) return;
    const g = this.g, k = g.kit;
    if (!k) return;
    const free = !g.online;
    this.cr.textContent = free ? '∞' : fmt(k.credits);
    this.sub.textContent = free ? 'Entraînement : achats gratuits' : g.options.shop ? `Manche ${g.round}` : '';
    this.tmBox.classList.toggle('hidden', !this.phase);
    this.readyBtn.classList.toggle('hidden', !this.phase);
    this.readyBtn.disabled = this.readySent;
    this.readyBtn.textContent = this.readySent ? 'EN ATTENTE…' : 'PRÊT';

    const nm = (id) => (id ? WEAPONS[id].name : '—');
    this.load.innerHTML = `
      <div><span>PRINCIPALE</span><b>${nm(k.ids[1])}</b></div>
      <div><span>SECONDAIRE</span><b>${nm(k.ids[2])}</b></div>
      <div><span>BOUCLIER</span><b>${k.shield ? '+' + k.shield : '—'}</b></div>`;

    this.cols.innerHTML = GROUPS.map((grp) => `
      <div class="shop-col"><h3>${grp.t}</h3>${grp.ids.map((id) => this.card(SHOP_BY_ID[id], k, free)).join('')}</div>`).join('');
  }

  card(it, k, free) {
    const key = slotOf(it);
    const cur = key === 'shield' ? k.shield : k.ids[key];
    const target = it.type === 'shield' ? it.value : it.id;
    const equipped = cur === target;
    const bought = k.bought && k.bought[key] !== undefined;
    const sellable = equipped && (free ? it.cost > 0 : bought);
    const poor = !equipped && !free && k.credits + (bought ? k.bought[key] : 0) < it.cost;
    const worse = !equipped && key === 'shield' && !bought && k.shield > it.value;
    const disabled = (equipped && !sellable) || poor || worse;
    let body, label;
    if (it.type === 'shield') {
      body = `<b>${esc(it.name)}</b><small>+${it.value} points de bouclier</small><small>Absorbe ${Math.round(ECON.shieldAbsorb * 100)} % des dégâts</small>`;
    } else {
      const w = WEAPONS[it.id];
      body = `<b>${esc(w.name)}</b><small>${esc(w.note)}</small><small>Dégâts ${w.damage} · ${w.mag} balles · ${w.rpm} cps/min</small>`;
    }
    label = sellable ? 'VENDRE' : equipped ? 'ÉQUIPÉ' : worse ? 'MEILLEUR ÉQUIPÉ' : poor ? 'CRÉDITS INSUFFISANTS' : 'ACHETER';
    const price = it.cost === 0 ? 'GRATUIT' : fmt(it.cost);
    return `<button class="shop-card${equipped ? ' eq' : ''}${poor || worse ? ' poor' : ''}${sellable ? ' sell' : ''}" data-item="${it.id}"${disabled ? ' disabled' : ''}>
      <span class="shop-price">${price}</span>${body}<em>${label}</em></button>`;
  }

  destroy() {
    document.removeEventListener('keydown', this.keyFn);
    this.el.remove();
  }
}
