// Personnages et capacités spéciales (cahier des charges §6) — données partagées client/serveur.
// duration / cooldown en secondes. Les valeurs sont modifiables ici pour l'équilibrage.
export const SPEED_BUFF = 1.45;

export const CHARACTERS = {
  phantom: { id: 'phantom', name: 'PHANTOM', role: 'Assaut', ability: 'Sprint tactique', desc: 'Augmente temporairement votre vitesse de déplacement.', duration: 4, cooldown: 25, color: 0xff3355 },
  volt:    { id: 'volt', name: 'VOLT', role: 'Contrôle', ability: 'Impulsion électrique', desc: "Décharge autour de vous : ralentit l'adversaire s'il est à portée.", duration: 2, cooldown: 30, radius: 9, slowMult: 0.5, color: 0x33ccff },
  shade:   { id: 'shade', name: 'SHADE', role: 'Discrétion', ability: 'Fumigène', desc: 'Lance un nuage de fumée qui réduit la visibilité.', duration: 5, cooldown: 35, smokeRadius: 3.4, throwDist: 8, color: 0xaa66ff },
  medic:   { id: 'medic', name: 'MEDIC', role: 'Soutien', ability: 'Soin personnel', desc: 'Restaure 30 PV, sans dépasser le maximum. Une fois par manche.', duration: 0, cooldown: 0, heal: 30, perRound: 1, color: 0x33ff99 },
};
