// Mode "debug" de développement : touche H pour ouvrir / fermer le panneau.
// - Entraînement : tout fonctionne en local, sans serveur.
// - En ligne : le serveur doit être lancé avec ALLOW_DEBUG=1 (voir LANCER-LE-JEU-DEBUG.bat),
//   sinon il refuse les debug (le serveur reste la source de vérité).

export const DEBUG_LIST = [
  { id: 'god',      label: 'Invincible',               desc: 'Aucun dégât subi' },
  { id: 'ammo',     label: 'Munitions infinies',       desc: 'Plus jamais de rechargement' },
  { id: 'rapid',    label: 'Tir ultra-rapide',         desc: 'Cadence maximale, même au pistolet' },
  { id: 'one',      label: 'One-shot',                 desc: 'Chaque tir touché élimine' },
  { id: 'nospread', label: 'Précision parfaite',       desc: 'Zéro dispersion, zéro recul' },
  { id: 'speed',    label: 'Super vitesse ×2',         desc: 'Déplacement deux fois plus rapide' },
  { id: 'jump',     label: 'Super saut',               desc: 'Saut beaucoup plus haut' },
  { id: 'aimbot',   label: 'Aimbot',                   desc: 'Maintiens tir ou visée : la vue se cale sur la tête' },
  { id: 'wall',     label: 'Wallhack',                 desc: 'Voir l\'ennemi à travers les murs et la fumée' },
  { id: 'trigger',  label: 'Triggerbot',               desc: 'Tire tout seul dès que le viseur est sur l\'ennemi' },
];

// Discrétion : le badge « DEBUG » à l'écran est masqué par défaut (mettre true pour le réafficher).
export const SHOW_BADGE = false;

export const DEBUG_KEY = 'KeyH';
export const SPEED_MULT = 2;
export const JUMP_MULT = 1.8;

const WEAPON_ORDER = ['p01', 'shadow', 'rapid', 'vandal', 'phantom', 'spectre', 'sentinel', 'falcon'];

export class Debug {
  constructor(game) {
    this.g = game;
    this.on = Object.fromEntries(DEBUG_LIST.map((c) => [c.id, false]));
    this.open = false;
    this.enabled = game.online ? null : true; // null = pas encore su si le serveur l'autorise
    this.wIdx = 0;
    this.build();
    this.keyFn = (e) => this.onKey(e);
    document.addEventListener('keydown', this.keyFn);
  }

  // ------------------------------------------------------------ interface
  build() {
    const el = (this.panel = document.createElement('div'));
    el.id = 'debug-panel';
    el.className = 'hidden';
    el.innerHTML = `
      <div class="ch-head"><b>MODE DEBUG</b><span class="ch-key">H</span></div>
      <div class="ch-note" id="ch-note"></div>
      <div class="ch-list">${DEBUG_LIST.map((c) => `
        <button class="ch-row" data-debug="${c.id}" aria-pressed="false">
          <span class="ch-sw"></span><span class="ch-txt"><b>${c.label}</b><small>${c.desc}</small></span>
        </button>`).join('')}
      </div>
      <div class="ch-actions">
        <button data-act="heal">Soin complet</button>
        <button data-act="refill">Munitions</button>
        <button data-act="weapon">Arme suivante</button>
      </div>
      <div class="ch-foot">H ou Échap : fermer</div>`;
    document.body.appendChild(el);
    this.note = el.querySelector('#ch-note');

    el.addEventListener('click', (e) => {
      const row = e.target.closest('[data-debug]');
      if (row) return this.toggleDebug(row.dataset.debug);
      const act = e.target.closest('[data-act]');
      if (act) this.action(act.dataset.act);
    });

    const badge = (this.badge = document.createElement('div'));
    badge.id = 'debug-badge';
    badge.className = 'hidden';
    badge.textContent = 'DEBUG';
    document.body.appendChild(badge);
    this.render();
  }

  render() {
    const usable = this.enabled !== false;
    this.panel.classList.toggle('locked', !usable);
    this.panel.querySelectorAll('[data-debug]').forEach((b) => {
      const v = !!this.on[b.dataset.debug];
      b.setAttribute('aria-pressed', v);
      b.classList.toggle('on', v);
      b.disabled = !usable;
    });
    this.panel.querySelectorAll('[data-act]').forEach((b) => { b.disabled = !usable; });
    this.note.textContent = this.enabled === null ? 'Vérification du serveur…'
      : this.enabled === false ? 'Mode debug désactivé sur ce serveur (lancez-le avec ALLOW_DEBUG=1).'
      : this.g.online ? 'Serveur : mode debug autorisé.' : 'Entraînement : mode debug local.';
    this.badge.classList.toggle('hidden', !SHOW_BADGE || !Object.values(this.on).some(Boolean));
  }

  // ------------------------------------------------------------ ouverture / fermeture
  onKey(e) {
    const g = this.g;
    if (!g.running || g.state === 'ended' || g.controls.capture) return;
    if (e.code === DEBUG_KEY && !e.repeat) { e.preventDefault(); this.toggle(); }
    else if (e.code === 'Escape' && this.open) this.close(false);
  }

  toggle() { this.open ? this.close(true) : this.show(); }

  show() {
    this.open = true;
    this.panel.classList.remove('hidden');
    this.g.ui.showPause(false);
    this.g.controls.unlock();   // le curseur redevient utilisable pour cliquer dans le panneau
    if (this.g.online && this.enabled === null) this.probe();
    this.render();
  }

  close(relock) {
    this.open = false;
    this.panel.classList.add('hidden');
    if (relock) this.g.controls.lock();
    else this.g.ui.showPause(true, 'PAUSE');
  }

  // ------------------------------------------------------------ debug
  probe() {
    this.g.net.emit('p:debug', { probe: true, flags: this.on }, (r) => { this.enabled = !!r?.enabled; this.render(); });
  }

  toggleDebug(id) {
    if (this.enabled === false || !(id in this.on)) return;
    this.on[id] = !this.on[id];
    this.g.player.jumpMult = this.on.jump ? JUMP_MULT : 1;
    this.g.applyXray();
    this.sync();
    this.render();
    this.g.audio.play('click');
  }

  sync() {
    if (!this.g.online) return;
    this.g.net.emit('p:debug', { flags: this.on }, (r) => {
      if (r && r.enabled !== false) return;
      this.enabled = false; // le serveur refuse : on coupe tout côté client aussi
      for (const k of Object.keys(this.on)) this.on[k] = false;
      this.g.player.jumpMult = 1;
      this.g.applyXray();
      this.g.ui.toast('Mode debug refusé par le serveur.');
      this.render();
    });
  }

  action(name) {
    const g = this.g, l = g.loadout;
    if (this.enabled === false) return;
    if (name === 'heal') {
      g.hp = g.maxHp; g.ui.healFlash();
    } else if (name === 'refill') {
      l.refill();
    } else if (name === 'weapon') {
      this.wIdx = (this.wIdx + 1) % WEAPON_ORDER.length;
      const id = WEAPON_ORDER[this.wIdx];
      l.give(id);
      g.setViewModel();
      g.ui.msg(`${l.weapon.name} — ${l.weapon.damage} dégâts`, 1400);
      if (g.online) g.net.emit('p:debug', { action: 'weapon', id }, () => {});
      return;
    } else return;
    g.audio.play('click');
    if (g.online) g.net.emit('p:debug', { action: name }, () => {});
  }

  destroy() {
    document.removeEventListener('keydown', this.keyFn);
    this.panel.remove();
    this.badge.remove();
  }
}
