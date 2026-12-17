// Point d'entrée : relie interface, audio, réseau et jeu.
import * as THREE from 'three';
import { loadSettings, GRAPHICS } from '../config/settings.js';
import { AudioEngine } from './audio.js';
import { Controls } from './controls.js';
import { Net } from './multiplayer.js';
import { UI } from './interface.js';
import { Game } from './game.js';

const settings = loadSettings();
const audio = new AudioEngine();
const controls = new Controls(settings);
const net = new Net();
audio.setVolumes(settings);

let renderer = null, game = null, ui = null, matchSource = null;

function getRenderer() {
  if (renderer) return renderer;
  const gfx = GRAPHICS[settings.graphics] || GRAPHICS.medium;
  renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('gl'), antialias: gfx.antialias, powerPreference: 'high-performance' });
  return renderer;
}

const profile = () => ({ name: settings.name, char: settings.character, primary: settings.primary, secondary: settings.secondary });

function stopGame() { if (game) { game.stop(); game = null; } }

function toMenu(msg) {
  stopGame();
  ui.show('menu');
  if (settings.music) audio.startMusic();
  if (msg) ui.toast(msg);
}

function startGame(opts) {
  stopGame();
  audio.stopMusic();
  let r;
  try { r = getRenderer(); } catch (e) { ui.toast("WebGL n'est pas disponible sur ce navigateur / cet ordinateur."); ui.show('menu'); return; }
  ui.show(null);
  game = new Game({ renderer: r, settings, audio, ui, net, controls, onExit: (info) => {
    if (info.type === 'end') { stopGame(); ui.showEnd(info); }
  }, ...opts });
  game.start();
}

function needNet() {
  if (!net.connect()) { ui.toast("Serveur introuvable : lancez le jeu avec « npm start » et ouvrez l'adresse affichée."); return false; }
  return true;
}

function handleAck(r, label) {
  if (!r) return ui.toast('Pas de réponse du serveur.');
  if (!r.ok) return ui.show(matchSource || 'menu'), ui.toast(r.error || 'Action impossible.');
  net.setSession(r);
  if (r.waiting) ui.showLobby(label === 'quick' ? '' : r.code, label === 'quick' ? 'Recherche d\'un adversaire…' : 'En attente d\'un adversaire…');
}

const app = {
  settings, controls, audio,
  quick(mode) { if (!needNet()) return; matchSource = 'play'; net.emit('room:quick', { mode, profile: profile() }, (r) => handleAck(r, 'quick')); },
  create(d) { if (!needNet()) return; matchSource = 'friend'; net.emit('room:create', { ...d, profile: profile() }, (r) => handleAck(r, 'create')); },
  join(code) { if (!needNet()) return; matchSource = 'friend'; net.emit('room:join', { code, profile: profile() }, (r) => handleAck(r, 'join')); },
  cancelLobby() { net.leave(); ui.show(matchSource || 'menu'); },
  training() { startGame({ mode: 'training', mapId: 'training' }); },
  resume() { controls.lock(); },
  quitGame() { if (game?.online) net.leave(); toMenu(); },
  rematch() {
    net.emit('room:rematch');
    const b = document.getElementById('end-replay'); b.disabled = true; b.textContent = 'En attente de l\'adversaire…';
  },
  toMenu() { if (net.code) net.leave(); toMenu(); },
  quit() { window.close(); ui.toast('Vous pouvez fermer cet onglet pour quitter le jeu.'); },
};

ui = new UI(app);

// Événements réseau globaux
net.on('match:start', (d) => startGame({ mode: d.mode, mapId: d.map, options: d.options, you: d.you, players: d.players }));
net.on('room:closed', (d) => { net.reset(); toMenu(d.reason); });
net.on('net:error', () => { if (!net.connected && !game) ui.toast('Connexion au serveur impossible.'); });
net.on('net:disconnect', () => { if (game) ui.msg('Connexion perdue… reconnexion en cours', 0); });
net.on('net:connect', () => { if (game) ui.clearMsg(); });

// Écran d'accueil : premier clic = autorisation audio
document.getElementById('scr-splash').addEventListener('click', () => {
  audio.init(); audio.setVolumes(settings); audio.resume();
  if (settings.music) audio.startMusic();
  ui.show('menu');
});
