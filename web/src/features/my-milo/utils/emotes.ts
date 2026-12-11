import * as THREE from "three";

/// Émotes jouées avec des objets : Milo les tient le temps du clip.

/// « OpenGift » : un petit cadeau apparaît dans ses mains, le couvercle saute
/// et un petit sapin de Noël en jaillit. Images du clip (24 i/s), cf.
/// tools/milo-blender/open_gift.py : les effets du site (giftEmoteFx) s'y calent.
export const GIFT_EMOTE = {
	clip: "OpenGift",
	fps: 24,
	/// le cadeau apparaît dans ses mains
	appear: 3,
	/// le couvercle saute, le sapin jaillit
	pop: 34,
	/// le sapin a fini de rebondir : il brille
	treeLit: 40,
	/// cadeau et sapin rapetissent…
	vanish: 86,
	/// … et ont disparu
	gone: 91,
} as const;

/// Maillages du cadeau (repères des effets)
export const GIFT_MESH = "cadeau_emote";
export const TREE_MESH = "sapin_emote";

/// Objets tenus pendant une émote. Ce sont des accessoires du .glb, masqués
/// partout (prepareMiloScene) : ils ne s'affichent que pendant leur clip.
export const EMOTE_PROPS: Readonly<Record<string, readonly string[]>> = {
	[GIFT_EMOTE.clip]: [GIFT_MESH, "cadeau_emote_couvercle", TREE_MESH],
};

/// Les objets d'émote d'une scène, trouvés une fois ; `show(clip)` affiche
/// ceux du clip en cours et masque les autres (à appeler à chaque image).
export function collectEmoteProps(scene: THREE.Object3D) {
	const byClip = Object.entries(EMOTE_PROPS).map(
		([clip, names]) =>
			[clip, names.map((name) => scene.getObjectByName(name)).filter((o): o is THREE.Object3D => Boolean(o))] as const,
	);
	return {
		show(clip: string | null) {
			for (const [emote, objects] of byClip) {
				const visible = emote === clip;
				for (const object of objects) object.visible = visible;
			}
		},
	};
}
