/// Plan de l'école : où sont la porte, la pancarte, la boîte aux lettres et les
/// marches, pour la caméra, les clics et les pas de Milo. Ces mesures sont
/// celles de la scène Blender (voir miloSchool.model) : elles vont avec elle.
/// Unités monde : Milo mesure 1,7 ; le sol est à y = 0, la façade à z = 0.
export const SCHOOL = {
	door: { x: 0.75, width: 1.1, height: 2.3 },
	board: { x: 2.44, z: 2.15, yaw: -0.16, scale: 1 },
	/** Le même panneau dans une fenêtre étroite : tout contre la porte, un peu plus
	 *  petit, pour rester dans le cadre (le bonhomme de neige lui laisse la place).
	 *  La pelouse a une image pour chacune de ces deux places */
	boardNarrow: { x: 1.82, z: 1.3, yaw: -0.22, scale: 0.8 },
	/** Milo, à gauche de la porte (le point entre ses pieds). Plus la page est haute,
	 *  plus il s'avance vers nous, de `back` à `front` : ses traces de pas dans la
	 *  neige suivent ce chemin (voir standingPlace) */
	milo: { back: { x: -0.52, z: 2.05 }, front: { x: -0.12, z: 4 } },
	/** `y` : hauteur visée par le gros plan */
	mailbox: { x: 3.93, z: 1.5, yaw: 0.297, y: 1.15 },
	/** Marches jusqu'à la porte, de la première à la dernière (la classe est de
	 *  plain-pied avec elle). `halfWidth` : de part et d'autre du milieu de la
	 *  porte ; `front` : bord avant (z) ; `rise` : hauteur gagnée en montant dessus */
	steps: [
		{ halfWidth: 0.86, front: 1.09, rise: 0.06 },
		{ halfWidth: 1.32, front: 0.8, rise: 0.055 },
	],
	/** Haut du cadre (à z = 0) : sur écran large, la boule du pignon touche le haut
	 *  de la page ; et part de la hauteur en trop donnée au ciel */
	frame: { topWide: 4.8, topNarrow: 5, spareAboveWide: 0.45, spareAboveNarrow: 0.54 },
} as const;

/** Où est planté le panneau des missions, et sa taille */
export type BoardSpot = typeof SCHOOL.board | typeof SCHOOL.boardNarrow;
export const boardSpot = (narrow: boolean): BoardSpot => (narrow ? SCHOOL.boardNarrow : SCHOOL.board);

/** Place de Milo la plus proche de nous qui ne dépasse pas `z` */
export function standingPlace(z: number): [x: number, z: number] {
	const { back, front } = SCHOOL.milo;
	const t = Math.min(Math.max((z - back.z) / (front.z - back.z), 0), 1);
	return [back.x + (front.x - back.x) * t, back.z + (front.z - back.z) * t];
}

/// Forme de la scène (largeur / hauteur) : au-dessus de WIDE_ASPECT, toute la cour
/// tient dans le cadre ; sous NARROW_ASPECT, Milo, la porte et le panneau seulement
export const WIDE_ASPECT = 1.2;
export const NARROW_ASPECT = 1;

/** La forme qu'aura la scène, avant que la page ne soit en place : de quoi
 *  télécharger d'avance la bonne pelouse. Le menu prend la gauche de l'écran ;
 *  sur téléphone, une barre prend le haut (mesures de SideBar.css) */
export function likelyNarrow() {
	const { innerWidth: width, innerHeight: height } = window;
	const phone = width <= 768;
	const menu = phone ? 0 : width <= 1024 ? 264 : 304;
	return (width - menu) / Math.max(height - (phone ? 64 : 0), 1) < NARROW_ASPECT;
}

const STEP_EDGE = 0.16;
const smooth01 = (t: number) => {
	const x = Math.min(Math.max(t, 0), 1);
	return x * x * (3 - 2 * x);
};

/** Hauteur du sol sous Milo (les marches de la porte) */
export function groundHeight(x: number, z: number) {
	let y = 0;
	for (const step of SCHOOL.steps) {
		if (Math.abs(x - SCHOOL.door.x) <= step.halfWidth) y += step.rise * smooth01((step.front - z) / STEP_EDGE);
	}
	return y;
}

/** Sol sous un pied : herbe, pierre des marches, ou rien (dans la classe) */
export function groundUnder(x: number, z: number): "grass" | "stone" | null {
	if (z < -0.06) return null;
	const onStep = SCHOOL.steps.some(
		(step) => Math.abs(x - SCHOOL.door.x) < step.halfWidth && z < step.front - STEP_EDGE / 2,
	);
	return onStep ? "stone" : "grass";
}
