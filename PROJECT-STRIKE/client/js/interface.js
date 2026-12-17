// Interface : menus, écrans et HUD (DOM).
import { CHARACTERS } from './abilities.js';
import { WEAPONS, PRIMARY_IDS, PISTOL_IDS } from './weapons.js';
import { MAP_IDS, mapInfo } from './maps.js';
import { ACTION_LABELS, DEFAULTS, DEFAULT_KEYS, GRAPHICS, RESOLUTIONS, RESOLUTION_LABELS, saveSettings } from '../config/settings.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class UI {
  constructor(app) {
    this.app = app; this.s = app.settings; this.root = $('#ui'); this.cache = {};
    this.layout = null; this.msgTimer = null; this.sbTime = 0;
    navigator.keyboard?.getLayoutMap?.().then((m) => { this.layout = m; }).catch(() => {});
    this.build();
  }

  keyName(code) {
    const lay = this.layout?.get(code);
    if (lay) return lay.toUpperCase();
    const map = { Space: 'Espace', ShiftLeft: 'Maj', ShiftRight: 'Maj', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', Tab: 'Tab', AltLeft: 'Alt' };
    return map[code] || code.replace('Key', '').replace('Digit', '');
  }

  // ------------------------------------------------------------ écrans
  build() {
    const S = (id, html, cls = '') => `<section id="scr-${id}" class="screen hidden ${cls}">${html}</section>`;
    const back = (to = 'menu') => `<button class="btn ghost" data-act="go:${to}">Retour</button>`;
    this.root.innerHTML = [
      S('splash', `<div class="logo xl">PROJECT <span>STRIKE</span></div><div class="tag">FPS tactique 1v1</div><div class="blink">Cliquez pour commencer</div>`),
      S('menu', `
        <div class="logo">PROJECT <span>STRIKE</span></div>
        <nav class="menu-list">
          <button class="btn big" data-act="go:play">Jouer</button>
          <button class="btn big" data-act="go:friend">Jouer avec un ami</button>
          <button class="btn big" data-act="training">Entraînement</button>
          <button class="btn big" data-act="go:characters">Personnages</button>
          <button class="btn big" data-act="go:arsenal">Arsenal</button>
          <button class="btn big" data-act="go:settings">Paramètres</button>
          <button class="btn big ghost" data-act="quit">Quitter</button>
        </nav>
        <aside class="panel side"><label>Pseudo<input id="inp-name" maxlength="16" autocomplete="off"></label><div id="loadout-sum"></div></aside>`),
      S('play', `<h2>Jouer</h2><p class="muted">Un adversaire est trouvé automatiquement, sur une carte tirée au hasard.</p>
        <div class="row"><button class="btn big" data-act="quick:duel">Duel classique<small>1 contre 1 · 13 manches · boutique & économie</small></button>
        <button class="btn big" data-act="quick:dm">Deathmatch<small>5 minutes · réapparition automatique</small></button></div>${back()}`),
      S('friend', `<h2>Jouer avec un ami</h2>
        <div class="row top">
          <div class="panel"><h3>Créer une partie</h3>
            <label>Mode<select id="f-mode"><option value="duel">Duel classique</option><option value="dm">Deathmatch</option><option value="custom">Duel personnalisé</option></select></label>
            <label>Carte<select id="f-map">${MAP_IDS.map((id) => `<option value="${id}">${mapInfo(id).name}</option>`).join('')}</select></label>
            <div id="f-custom" class="hidden">
              <label>Manches à gagner<input id="f-rounds" type="number" min="1" max="25" value="13"></label>
              <label>Points de vie<input id="f-hp" type="number" min="50" max="200" step="10" value="100"></label>
              <label>Durée d'une manche (s)<input id="f-time" type="number" min="30" max="300" step="10" value="120"></label>
              <label>Armes<select id="f-weapons"><option value="all">Toutes</option><option value="pistols">Pistolets seulement</option><option value="rifles">Fusils d'assaut</option><option value="snipers">Fusils de précision</option></select></label>
            </div>
            <button class="btn primary" data-act="create">Créer une partie</button></div>
          <div class="panel"><h3>Rejoindre une partie</h3>
            <label>Code<input id="f-code" maxlength="11" placeholder="STRIKE-4821" autocomplete="off"></label>
            <button class="btn primary" data-act="join">Rejoindre</button></div>
        </div>${back()}`),
      S('lobby', `<h2 id="lobby-title">En attente d'un adversaire…</h2><div id="lobby-code" class="code"></div><p class="muted" id="lobby-info">Transmettez ce code à votre adversaire.</p><button class="btn" data-act="cancel-lobby">Annuler</button>`),
      S('characters', `<h2>Personnages</h2><div id="char-grid" class="grid"></div>${back()}`),
      S('arsenal', `<h2>Arsenal</h2><div class="row top"><div class="panel"><h3>Arme principale</h3><div id="ars-prim" class="list"></div></div><div class="panel"><h3>Arme secondaire</h3><div id="ars-sec" class="list"></div></div></div>${back()}`),
      S('settings', `<h2>Paramètres</h2><div id="set-body" class="panel set"></div>${back()}`),
      S('pause', `<div class="panel center"><h2 id="pause-title">PAUSE</h2><p class="muted" id="pause-sub">Cliquez pour reprendre la partie.</p><button class="btn primary" data-act="resume">Reprendre</button><button class="btn ghost" data-act="quit-game">Quitter la partie</button></div>`, 'overlay'),
      S('end', `<div class="panel center"><h1 id="end-title"></h1><div id="end-stats"></div><div class="row"><button class="btn primary" id="end-replay" data-act="rematch">Rejouer</button><button class="btn ghost" data-act="to-menu">Retour au menu</button></div></div>`, 'overlay'),
    ].join('');

    this.root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b) { this.app.audio.play('click'); this.act(b.dataset.act); }
    });
    this.root.addEventListener('input', (e) => {
      if (e.target.id === 'inp-name') { this.s.name = e.target.value.slice(0, 16) || 'Joueur'; saveSettings(this.s); }
      if (e.target.dataset.set) this.setValue(e.target);
    });
    this.root.addEventListener('change', (e) => {
      if (e.target.id === 'f-mode') $('#f-custom').classList.toggle('hidden', e.target.value !== 'custom');
      if (e.target.dataset.set) this.setValue(e.target);
    });
    this.show('splash');
  }

  show(id) {
    for (const el of this.root.querySelectorAll('.screen')) el.classList.add('hidden');
    if (!id) return;
    this.render(id);
    $('#scr-' + id).classList.remove('hidden');
  }

  render(id) {
    const s = this.s;
    if (id === 'menu') {
      $('#inp-name').value = s.name;
      $('#loadout-sum').innerHTML = `<div>${CHARACTERS[s.character].name}</div><div>${WEAPONS[s.primary].name} · ${WEAPONS[s.secondary].name}</div>`;
    }
    if (id === 'characters') {
      $('#char-grid').innerHTML = Object.values(CHARACTERS).map((c) => `
        <button class="card ${c.id === s.character ? 'sel' : ''}" style="--c:${'#' + c.color.toString(16).padStart(6, '0')}" data-act="char:${c.id}">
          <b>${c.name}</b><span class="muted">${c.role}</span><em>${c.ability}</em><p>${c.desc}</p>
          <small>${c.cooldown ? `Durée ${c.duration} s · Recharge ${c.cooldown} s` : 'Une fois par manche'}</small></button>`).join('');
    }
    if (id === 'arsenal') {
      const row = (ids, slot) => ids.map((w) => { const x = WEAPONS[w]; return `<button class="item ${s[slot] === w ? 'sel' : ''}" data-act="${slot}:${w}"><b>${x.name}</b><span>${x.note}</span>
        <small>Dégâts ${x.damage} · Chargeur ${x.mag} · ${x.rpm} cps/min · Portée ${x.range} m · Recharge ${x.reload} s · Mobilité ${Math.round(x.speed * 100)}%</small></button>`; }).join('');
      $('#ars-prim').innerHTML = row(PRIMARY_IDS, 'primary');
      $('#ars-sec').innerHTML = row(PISTOL_IDS, 'secondary');
    }
    if (id === 'settings') this.renderSettings();
  }

  renderSettings() {
    const s = this.s;
    const opt = (obj, cur) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${v}</option>`).join('');
    const range = (k, label, min, max, step) => `<label>${label}<input type="range" data-set="${k}" min="${min}" max="${max}" step="${step}" value="${s[k]}"><output>${Number(s[k]).toFixed(2)}</output></label>`;
    $('#set-body').innerHTML = `
      <h3>Graphismes</h3>
      <label>Qualité<select data-set="graphics">${opt(Object.fromEntries(Object.entries(GRAPHICS).map(([k, v]) => [k, v.label])), s.graphics)}</select></label>
      <label>Résolution<select data-set="resolution">${opt(RESOLUTION_LABELS, s.resolution)}</select></label>
      <p class="muted">L'anticrénelage ne change qu'après rechargement de la page (F5).</p>
      <h3>Sensibilité</h3>${range('sensX', 'Horizontale', 0.2, 3, 0.05)}${range('sensY', 'Verticale', 0.2, 3, 0.05)}
      <h3>Audio</h3>${range('volMaster', 'Volume général', 0, 1, 0.05)}${range('volSfx', 'Volume des effets', 0, 1, 0.05)}${range('volMusic', 'Volume de la musique', 0, 1, 0.05)}${range('volVoice', 'Volume des voix', 0, 1, 0.05)}
      <label class="check"><input type="checkbox" data-set="music" ${s.music ? 'checked' : ''}> Musique d'ambiance</label>
      <h3>Commandes</h3><p class="muted">Cliquez sur une commande puis appuyez sur la nouvelle touche.</p>
      <div class="keys">${Object.keys(ACTION_LABELS).map((a) => `<button class="key" data-act="bind:${a}"><span>${ACTION_LABELS[a]}</span><b>${this.keyName(s.keys[a])}</b></button>`).join('')}</div>
      <button class="btn ghost" data-act="reset-settings">Restaurer les paramètres par défaut</button>`;
  }

  setValue(el) {
    const k = el.dataset.set;
    this.s[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
    if (el.nextElementSibling?.tagName === 'OUTPUT') el.nextElementSibling.textContent = Number(el.value).toFixed(2);
    saveSettings(this.s);
    this.app.audio.setVolumes(this.s);
    if (k === 'music') this.s.music ? this.app.audio.startMusic() : this.app.audio.stopMusic();
  }

  act(a) {
    const [k, v] = a.split(':');
    const s = this.s, app = this.app;
    switch (k) {
      case 'go': this.show(v); break;
      case 'quick': app.quick(v); break;
      case 'create':
        app.create({ mode: $('#f-mode').value, map: $('#f-map').value, options: { rounds: +$('#f-rounds').value, hp: +$('#f-hp').value, time: +$('#f-time').value, weaponSet: $('#f-weapons').value } });
        break;
      case 'join': app.join($('#f-code').value); break;
      case 'cancel-lobby': app.cancelLobby(); break;
      case 'training': app.training(); break;
      case 'quit': app.quit(); break;
      case 'resume': app.resume(); break;
      case 'quit-game': app.quitGame(); break;
      case 'rematch': app.rematch(); break;
      case 'to-menu': app.toMenu(); break;
      case 'char': s.character = v; saveSettings(s); this.render('characters'); break;
      case 'primary': case 'secondary': s[k] = v; saveSettings(s); this.render('arsenal'); break;
      case 'bind': {
        const btn = this.root.querySelector(`[data-act="bind:${v}"] b`);
        btn.textContent = 'Appuyez sur une touche…';
        app.controls.capture = (code) => { if (code !== 'Escape') { s.keys[v] = code; saveSettings(s); } this.renderSettings(); };
        break;
      }
      case 'reset-settings': Object.assign(s, structuredClone(DEFAULTS), { keys: { ...DEFAULT_KEYS } }); saveSettings(s); app.audio.setVolumes(s); this.renderSettings(); break;
    }
  }

  showLobby(code, text) {
    $('#lobby-code').textContent = code || '';
    $('#lobby-title').textContent = text;
    $('#lobby-info').style.display = code ? '' : 'none';
    this.show('lobby');
  }

  showPause(on, title = 'PAUSE') {
    const el = $('#scr-pause');
    if (on) {
      $('#pause-title').textContent = title;
      $('#pause-sub').textContent = title === 'PAUSE' ? 'Cliquez sur Reprendre pour continuer.' : 'Cliquez pour entrer en jeu.';
    }
    el.classList.toggle('hidden', !on);
  }

  showEnd(info) {
    const { data, you, infos } = info;
    const me = data.stats[you], other = Object.keys(data.stats).find((p) => p !== you);
    const draw = !data.winner, win = data.winner === you;
    const acc = me.shots ? Math.round((me.hits / me.shots) * 100) : 0;
    const t = $('#end-title');
    t.textContent = draw ? 'ÉGALITÉ' : win ? 'VICTOIRE' : 'DÉFAITE';
    t.className = draw ? 'draw' : win ? 'win' : 'lose';
    const sec = Math.round(data.duration / 1000);
    $('#end-stats').innerHTML = `<div class="final">${data.scores[you]} — ${data.scores[other] ?? 0}</div>
      <table><tr><th>Éliminations</th><th>Morts</th><th>Précision</th><th>Têtes</th><th>Temps de jeu</th></tr>
      <tr><td>${me.kills}</td><td>${me.deaths}</td><td>${acc}%</td><td>${me.headshots}</td><td>${Math.floor(sec / 60)} min ${String(sec % 60).padStart(2, '0')} s</td></tr></table>`;
    const b = $('#end-replay'); b.disabled = false; b.textContent = 'Rejouer';
    this.app.audio.play(win ? 'victory' : 'defeat');
    this.show('end');
    $('#scr-end').classList.remove('hidden');
  }

  toast(msg, ms = 3500) {
    const el = $('#toast');
    el.textContent = msg; el.classList.add('on');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => el.classList.remove('on'), ms);
  }

  // ------------------------------------------------------------ HUD
  hud(on) { $('#hud').classList.toggle('hidden', !on); }
  set(id, v) { if (this.cache[id] !== v) { this.cache[id] = v; $('#' + id).textContent = v; } }
  setHp(hp, max) {
    this.set('hp-val', Math.max(0, Math.ceil(hp)));
    const w = Math.max(0, Math.min(100, (hp / max) * 100));
    if (this.cache.hpw !== w) { this.cache.hpw = w; const b = $('#hp-bar'); b.style.width = w + '%'; b.classList.toggle('low', w < 30); }
  }
  setAmmo(name, mag, res, reloading, melee, training) {
    this.set('wpn-name', name);
    this.set('ammo-mag', melee ? '—' : reloading ? '…' : mag);
    this.set('ammo-res', melee ? '' : training ? '/ ∞' : `/ ${res}`);
  }
  setEco(show, credits, shield) {
    const el = $('#hud-eco');
    if (this.cache.eco !== show) { this.cache.eco = show; el.classList.toggle('hidden', !show); }
    if (!show) return;
    this.set('eco-cr', Number(credits).toLocaleString('fr-FR'));
    this.set('eco-sh', shield > 0 ? `BOUCLIER ${Math.ceil(shield)}` : '');
  }
  setScores(a, b) { this.set('score-a', a); this.set('score-b', b); }
  setTimer(t) { this.set('timer', t); }
  setRoundLabel(t) { this.set('round-label', t); }
  setAbilityName(n) { this.set('abil-name', n); }
  setAbility(ratio, state, code) {
    this.set('abil-key', this.keyName(code));
    const box = $('#abil-box');
    $('#abil-fill').style.height = Math.round((1 - Math.max(0, Math.min(1, ratio))) * 100) + '%';
    box.dataset.state = state;
  }
  setCrosshair(gap) { const g = Math.round(gap); if (this.cache.gap !== g) { this.cache.gap = g; $('#crosshair').style.setProperty('--gap', g + 'px'); } }
  msg(html, ms = 2000, raw = false) {
    const el = $('#center-msg');
    el[raw || html.includes('<') ? 'innerHTML' : 'textContent'] = html;
    el.classList.add('on');
    clearTimeout(this.msgTimer);
    if (ms) this.msgTimer = setTimeout(() => el.classList.remove('on'), ms);
  }
  clearMsg() { clearTimeout(this.msgTimer); $('#center-msg').classList.remove('on'); }
  hitmarker(head) {
    const h = $('#hitmarker');
    h.className = ''; void h.offsetWidth; h.className = head ? 'on head' : 'on';
  }
  damageFlash() { const f = $('#damage-flash'); f.className = ''; void f.offsetWidth; f.className = 'on'; }
  healFlash() { const f = $('#heal-flash'); f.className = ''; void f.offsetWidth; f.className = 'on'; }
  scope(on) { if (this.cache.scope !== on) { this.cache.scope = on; $('#scope').classList.toggle('hidden', !on); } }
  smoke(on) { if (this.cache.smk !== on) { this.cache.smk = on; $('#smoke-overlay').classList.toggle('hidden', !on); } }
  slowFx(on) { if (this.cache.slow !== on) { this.cache.slow = on; $('#slow-overlay').classList.toggle('hidden', !on); } }
  killfeed(killer, victim, weapon, head, byMe, meDead) {
    const el = document.createElement('div');
    el.className = 'kf' + (byMe ? ' mine' : '') + (meDead ? ' dead' : '');
    el.innerHTML = `<b>${killer}</b> <i>${weapon}${head ? ' ◉' : ''}</i> <b>${victim}</b>`;
    const box = $('#killfeed');
    box.prepend(el);
    while (box.children.length > 5) box.lastChild.remove();
    setTimeout(() => el.remove(), 5000);
  }
  scoreboard(show, htmlFn) {
    const el = $('#scoreboard');
    el.classList.toggle('hidden', !show);
    if (show) { const now = performance.now(); if (now - this.sbTime > 250) { this.sbTime = now; el.innerHTML = htmlFn(); } }
  }
}
