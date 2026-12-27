/// Plan de l'école : où sont la porte, la pancarte, la boîte aux lettres et les
/// marches, pour la caméra, les clics et les pas de Milo. Ces mesures sont
/// celles de la scène Blender (voir miloSchool.model) : elles vont avec elle.
/// Unités monde : Milo mesure 1,7 ; le sol est à y = 0, la façade à z = 0.
export const SCHOOL = {
	door: { x: 0.75, width: 1.1, height: 2.3 },
	board: { x: 2.44, z: 2.15, yaw: -0.16 },
	/** `y` : hauteur visée par le gros plan */
	mailbox: { x: 3.93, z: 1.5, yaw: 0.297, y: 1.15 },
	/** Marches jusqu'à la porte, de la première à la dernière (la classe est de
	 *  plain-pied avec elle). `halfWidth` : de part et d'autre du milieu de la
	 *  porte ; `front` : bord avant (z) ; `rise` : hauteur gagnée en montant dessus */
	steps: [
		{ halfWidth: 0.86, front: 1.09, rise: 0.06 },
		{ halfWidth: 1.32, front: 0.8, rise: 0.055 },
	],
	/** Haut du cadre (à z = 0 ; la boule du pignon y reste, même sur un écran très
	 *  large), et part de la hauteur en trop donnée au ciel */
	frame: { top: 5, spareAboveWide: 0.2, spareAboveNarrow: 0.54 },
} as const;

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
