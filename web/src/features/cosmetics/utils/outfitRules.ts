import type { CosmeticType } from "@features/cosmetics/store/cosmetics.model";

/**
 * Objets qui prennent la place d'autres : tant que Milo en porte un, certains
 * emplacements restent vides. Le costume cadeau n'a pas de col où nouer une
 * cravate ou un nœud papillon (ni où poser l'écharpe, rangée au même
 * emplacement), et un pantalon dépasserait des côtés de la boîte ; sous le
 * casque VR, des lunettes dépasseraient de la visière.
 *
 * Clé : le `mesh_name` de l'objet dans le catalogue (cf. gift_box.py dans
 * tools/milo-blender).
 */
export const COSTUME_BLOCKED_SLOTS: Readonly<Record<string, readonly CosmeticType[]>> = {
	gift_box: ["cosmetic_tie", "cosmetic_pant"],
	vrhead: ["cosmetic_glasses"],
};

/** Ce qu'il faut savoir d'un objet porté : un Cosmetic, ou un objet de duel. */
interface WornItem {
	type: string;
	mesh_name: string | null;
}

/**
 * Emplacements qu'un objet ferme aux autres. Jamais le sien : le casque VR,
 * rangé avec les lunettes, se bloquait lui-même (ni affiché, ni retirable).
 */
const blockedBy = (item: WornItem): readonly string[] =>
	((item.mesh_name && COSTUME_BLOCKED_SLOTS[item.mesh_name]) || []).filter((type) => type !== item.type);

/** Emplacements fermés par la tenue, avec le costume qui ferme chacun. */
export const blockedSlots = <T extends WornItem>(worn: Iterable<T | null | undefined>) => {
	const blocked = new Map<string, T>();
	for (const item of worn) {
		if (!item) continue;
		for (const type of blockedBy(item)) blocked.set(type, item);
	}
	return blocked;
};

/** Emplacements qu'un costume vide en arrivant, s'ils sont occupés. */
export const slotsFreedBy = <K extends string>(item: WornItem, occupied: Iterable<K>): K[] => {
	const blocked = blockedBy(item);
	return [...occupied].filter((type) => blocked.includes(type));
};

/**
 * Tenue réellement portée : sans ce qu'un costume de la même tenue empêche.
 * Le site ne laisse pas équiper les deux, mais le serveur n'en sait rien
 * (tenue mise sur un autre appareil, ou avant l'arrivée du costume).
 */
export const wearableOutfit = <T extends WornItem>(worn: Iterable<T | null | undefined>): T[] => {
	const items = [...worn].filter((item): item is T => Boolean(item));
	const blocked = blockedSlots(items);
	return items.filter((item) => !blocked.has(item.type));
};

/**
 * Tenue avec un objet essayé : il prend la place de celui de son
 * emplacement, et l'emporte sur ce qui ne va pas avec lui (le costume qui
 * le bloque, ou ce que lui-même bloque).
 */
export const outfitWith = <T extends WornItem>(worn: Iterable<T | null | undefined>, tried: T): T[] => {
	const blockedByTried = blockedBy(tried);
	const others = [...worn].filter((item): item is T => {
		if (!item || item.type === tried.type) return false;
		return !blockedByTried.includes(item.type) && !blockedBy(item).includes(tried.type);
	});
	return [...wearableOutfit(others), tried];
};
