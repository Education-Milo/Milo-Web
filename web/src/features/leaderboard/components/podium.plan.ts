/// Mesures de la remise des prix, partagées avec le modèle Blender : à ne
/// changer qu'avec lui (et ses images). Unités de la scène, x vers la droite,
/// y vers le haut, z vers la caméra.

export type PodiumPlace = 1 | 2 | 3;

/** L'estrade, et la petite marche devant elle */
export const STAGE = { width: 8, depth: 3.4, height: 0.42 } as const;
const DOORSTEP = { halfWidth: 1.05, z: 2.24, height: 0.23 } as const;

/** Les marches du podium, posées sur l'estrade */
export const STEP_SIZE = { width: 1.6, depth: 1.35 } as const;
export const STEP_SPOTS: Record<PodiumPlace, { x: number; height: number }> = {
	1: { x: 0, height: 1.1 },
	2: { x: -1.75, height: 0.8 },
	3: { x: 1.75, height: 0.56 },
};
export const PLACES: readonly PodiumPlace[] = [1, 2, 3];

/** Les flammes des deux lanternes du portique */
export const LANTERNS = [
	[-3.55, 2.72, -1.12],
	[3.55, 2.72, -1.12],
] as const;

/** Fenêtre en hauteur (téléphone, tablette debout) : l'ardoise sortirait de
 *  l'image, elle est rangée, et le bonhomme de neige vient devant l'estrade */
export const isNarrow = (aspect: number) => aspect < 0.9;

/** Hauteur du sol sous un point : pour que les confettis se posent au bon
 *  endroit (`lawn` : sur la pelouse, au-dessus de l'herbe ou de la neige) */
export function floorAt(x: number, z: number, lawn: number) {
	for (const place of PLACES) {
		const { x: at, height } = STEP_SPOTS[place];
		if (Math.abs(x - at) < STEP_SIZE.width / 2 && Math.abs(z) < STEP_SIZE.depth / 2) return STAGE.height + height;
	}
	if (Math.abs(x) < STAGE.width / 2 && Math.abs(z) < STAGE.depth / 2) return STAGE.height + 0.01;
	if (Math.abs(x) < DOORSTEP.halfWidth && z > 0 && z < DOORSTEP.z) return DOORSTEP.height;
	return lawn;
}
