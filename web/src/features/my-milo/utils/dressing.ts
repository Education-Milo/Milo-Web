import type { CosmeticRarity, CosmeticType } from "@features/cosmetics/store/cosmetics.model";

/// L'habillage de Milo : quel geste il fait pour chaque sorte d'objet, et à
/// quel moment de ce geste l'objet arrive. Les effets (dressingFx) lisent le
/// temps du clip lui-même : l'objet apparaît quand ses mains l'amènent, même si
/// l'ordinateur ralentit. Partagé par « Mon Milo » et la cabine de la boutique.

/// Une demande d'habillage : mettre (`on`) ou retirer (`off`) un objet
export interface DressingRequest {
	/// Demande passée par une propriété de la scène : change à chaque fois, pour
	/// que remettre le même objet rejoue l'effet
	nonce?: number;
	kind: "on" | "off";
	type: CosmeticType;
	rarity: CosmeticRarity;
	/// Maillage de l'objet (`mesh_name` du catalogue)
	mesh: string | null;
	/// Maillage qu'il remplace, au même emplacement
	replaces?: string | null;
	/// Maillages d'autres emplacements qui partent quand il arrive (un costume
	/// retire ce qui ne va pas avec lui)
	frees?: readonly string[];
	/// Attente avant de commencer, en secondes (le casier finit de se fermer)
	wait?: number;
}

/// Images des clips → secondes
const at = (frame: number) => frame / 24;

export interface DressingGesture {
	/// Clip joué par Milo (MiloV22.glb)
	clip: string;
	/// L'objet remplacé s'en va
	leaveAt: number;
	/// Les étoiles se rassemblent là où l'objet va apparaître
	gather: readonly [number, number];
	/// L'objet apparaît…
	showAt: number;
	/// … et il est en place : c'est là que l'effet éclate
	setAt: number;
	/// Ses mains sont libres (et ses pieds au sol) : si un autre objet attend, il
	/// enchaîne sans finir de s'admirer
	freeAt: number;
}

const GLASSES: DressingGesture = { clip: "EquipGlasses", leaveAt: at(5), gather: [at(3), at(13)], showAt: at(13), setAt: at(37), freeAt: at(43) };
const TOP: DressingGesture = { clip: "EquipTop", leaveAt: at(45), gather: [at(17), at(44)], showAt: at(45), setAt: at(45), freeAt: at(52) };

const GESTURES: Partial<Record<CosmeticType, DressingGesture>> = {
	/// Il lève les yeux : le chapeau apparaît au-dessus de lui et lui tombe sur la tête
	cosmetic_hat: { clip: "HatLook", leaveAt: at(7), gather: [at(10), at(28)], showAt: at(28), setAt: at(41), freeAt: at(47) },
	/// Il tient les lunettes devant lui, les lève et les pose sur son nez
	cosmetic_glasses: GLASSES,
	cosmetic_mustache: { ...GLASSES, gather: [at(16), at(35)], showAt: at(36), setAt: at(36) },
	/// La cravate apparaît entre ses doigts ; il l'ajuste, puis la lâche, fier
	cosmetic_tie: { clip: "EquipTie", leaveAt: at(5), gather: [at(3), at(13)], showAt: at(13), setAt: at(40), freeAt: at(45) },
	cosmetic_shirt: TOP,
	cosmetic_gloves: TOP,
	/// Il attrape le pantalon à ses pieds et le remonte en trois coups
	cosmetic_pant: { clip: "EquipPants", leaveAt: at(4), gather: [at(2), at(9)], showAt: at(9), setAt: at(36), freeAt: at(44) },
	/// Les chaussures arrivent pendant qu'il est en l'air
	cosmetic_shoes: { clip: "EquipShoes", leaveAt: at(5), gather: [at(16), at(35)], showAt: at(36), setAt: at(36), freeAt: at(49) },
};

/// Vitesse du geste selon le nombre d'objets qui attendent : pressé, Milo se
/// dépêche ; le dernier, il prend son temps pour l'admirer
const PACES = [1, 1.5, 1.8, 2] as const;
export const dressingPace = (waiting: number) => PACES[Math.min(waiting, PACES.length - 1)];

/// Le geste d'une sorte d'objet, ou null (danses et stickers ne se portent pas)
export const dressingGesture = (type: CosmeticType): DressingGesture | null => GESTURES[type] ?? null;

/* ---------- Ce que les mains font de l'objet, mesuré dans les clips ---------- */

/// Suite de valeurs [image, …] lue avec douceur entre deux images
type Track = readonly (readonly number[])[];
export function readTrack(track: Track, seconds: number, out: number[]) {
	const frame = seconds * 24;
	let i = 0;
	while (i < track.length - 2 && track[i + 1][0] <= frame) i += 1;
	const a = track[i];
	const b = track[i + 1];
	const u = Math.min(1, Math.max(0, (frame - a[0]) / (b[0] - a[0])));
	for (let k = 1; k < a.length; k += 1) out[k - 1] = a[k] + (b[k] - a[k]) * u;
	return out;
}

/// EquipGlasses : où sont les lunettes qu'il tient, dans le repère de l'os de la
/// tête, par rapport à leur place sur son nez. [image, vers le haut, vers
/// l'avant, bascule (radians), taille] : l'écart entre ses deux mains.
export const GLASSES_HELD: Track = [
	[13, -1.331, 0.229, 0.086, 0.558],
	[16, -1.34, 0.252, 0.122, 0.566],
	[19, -1.324, 0.257, 0.137, 0.571],
	[20, -1.288, 0.272, 0.131, 0.581],
	[21, -1.211, 0.312, 0.121, 0.606],
	[22, -1.095, 0.36, 0.106, 0.647],
	[23, -0.944, 0.386, 0.087, 0.701],
	[24, -0.772, 0.378, 0.068, 0.759],
	[25, -0.6, 0.34, 0.051, 0.817],
	[26, -0.444, 0.283, 0.035, 0.869],
	[27, -0.315, 0.22, 0.023, 0.912],
	[28, -0.216, 0.16, 0.014, 0.945],
	[30, -0.117, 0.086, 0.003, 0.98],
	[33, -0.063, 0.036, 0, 0.993],
	[36, 0, 0, 0, 1],
];
/// Milieu de ses deux pinces (pouce et index) quand les lunettes sont posées,
/// dans le repère de l'os de la tête
export const GLASSES_PINCH = [0, 1.0807, 1.1111] as const;

/// EquipPants : hauteur de la ceinture, en part du pantalon, pour qu'elle reste
/// dans ses poings. Il le ramasse à ses pieds, puis le hisse en trois coups.
export const PANTS_PULLED: Track = [
	[9, 0.16],
	[13, 0.595],
	[15, 0.615],
	[18, 0.635],
	[19, 0.67],
	[20, 0.715],
	[22, 0.77],
	[23, 0.75],
	[25, 0.735],
	[26, 0.765],
	[28, 0.85],
	[29, 0.855],
	[31, 0.815],
	[32, 0.835],
	[33, 0.885],
	[34, 0.965],
	[36, 1.06],
	[38, 1.05],
	[40, 1.02],
	[43, 1],
];

/// EquipTie : il ajuste le nœud de trois petits coups (images 14 à 33), qui le
/// font pencher d'un côté puis de l'autre (radians)
export function tieSway(seconds: number) {
	const f = seconds * 24;
	if (f <= 14 || f >= 33) return 0;
	const amount = Math.min(1, (f - 14) / 2.2, (33 - f) / 3.3);
	return 0.086 * amount * Math.sin(((f - 14) / 9) * Math.PI * 2);
}

/// EquipShoes : ses pieds retombent, puis ses talons frappent le sol en rythme
export const SHOES_LANDING = at(43);
export const SHOES_TAPS: readonly { at: number; side: 1 | -1 }[] = [
	{ at: at(56.5), side: -1 },
	{ at: at(64.5), side: 1 },
	{ at: at(72.5), side: -1 },
	{ at: at(80.5), side: 1 },
	{ at: at(94), side: -1 },
];

/* ---------- Couleurs et richesse de l'effet, selon la rareté ---------- */

export interface DressingStyle {
	/// Couleur de la rareté, et sa version claire
	accent: string;
	light: string;
	stars: number;
	confetti: number;
	/// Rayons qui tournent derrière l'objet (0 : aucun)
	rays: number;
	glints: number;
}

/// (mêmes couleurs que les cartes de la boutique, cf. MiloShop.css)
export const DRESSING_STYLES: Record<CosmeticRarity, DressingStyle> = {
	commun: { accent: "#FFB347", light: "#FFE3B0", stars: 14, confetti: 0, rays: 0, glints: 3 },
	rare: { accent: "#3E92E6", light: "#BCD9F7", stars: 17, confetti: 14, rays: 0, glints: 4 },
	"tres rare": { accent: "#17A894", light: "#ADE5D8", stars: 20, confetti: 20, rays: 0.35, glints: 5 },
	epique: { accent: "#9A5CE8", light: "#D6BDF7", stars: 24, confetti: 28, rays: 0.6, glints: 6 },
	legendaire: { accent: "#F5A800", light: "#FFE38A", stars: 30, confetti: 42, rays: 0.85, glints: 8 },
};
