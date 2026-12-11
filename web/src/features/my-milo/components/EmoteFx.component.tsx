import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { useReducedMotion } from "framer-motion";
import * as THREE from "three";
import { GIFT_EMOTE, GIFT_MESH, TREE_MESH, collectEmoteProps } from "@features/my-milo/utils/emotes";
import { GiftEmoteFx, type GiftAnchors } from "@features/my-milo/utils/giftEmoteFx";

/// Ce qui accompagne les émotes jouées avec des objets : les objets tenus,
/// affichés le temps de leur clip, et les effets 3D calés sur ce clip (le
/// cadeau d'OpenGift). À placer à côté du Milo (même groupe parent) : le
/// groupe des effets se cale chaque image sur sa position et sa taille.

/// Repères du cadeau dans ses maillages (repère de la boîte : fond à 0,
/// Y en haut ; cf. open_gift_setup.py)
const BOX_TOP = new THREE.Vector3(0, 0.8, 0);
const BOX_CENTER = new THREE.Vector3(0, 0.4, 0);
const STAR = new THREE.Vector3(0, 1.39, 0);
const TREE_BASE = new THREE.Vector3(0, 0.55, 0);

export function EmoteFx({
	scene,
	getAction,
}: {
	scene: THREE.Object3D | null;
	/// Animation en cours (lue à chaque image)
	getAction: () => THREE.AnimationAction | null | undefined;
}) {
	const calm = useReducedMotion() ?? false;
	const fx = useMemo(() => new GiftEmoteFx(calm), [calm]);
	useEffect(() => () => fx.dispose(), [fx]);

	const props = useMemo(() => (scene ? collectEmoteProps(scene) : null), [scene]);
	const gift = useMemo(() => scene?.getObjectByName(GIFT_MESH) ?? null, [scene]);
	const tree = useMemo(() => scene?.getObjectByName(TREE_MESH) ?? null, [scene]);
	const anchors = useMemo<GiftAnchors>(
		() => ({
			boxTop: new THREE.Vector3(),
			boxCenter: new THREE.Vector3(),
			star: new THREE.Vector3(),
			treeBase: new THREE.Vector3(),
			toCamera: new THREE.Vector3(),
		}),
		[],
	);

	useFrame(({ camera }) => {
		if (!scene || !props) return;
		const action = getAction();
		const clip = action && action.enabled && action.getEffectiveWeight() > 0.05 ? action.getClip().name : null;
		props.show(clip);

		const group = fx.group;
		if (clip !== GIFT_EMOTE.clip || !action || !gift || !tree) {
			fx.hide();
			return;
		}
		/// Le groupe prend la place du modèle : on y travaille dans son repère
		group.position.copy(scene.position);
		group.quaternion.copy(scene.quaternion);
		group.scale.copy(scene.scale);
		group.updateMatrixWorld();
		gift.updateWorldMatrix(true, false);
		tree.updateWorldMatrix(true, false);
		const local = (object: THREE.Object3D, point: THREE.Vector3, out: THREE.Vector3) =>
			group.worldToLocal(object.localToWorld(out.copy(point)));
		local(gift, BOX_TOP, anchors.boxTop);
		local(gift, BOX_CENTER, anchors.boxCenter);
		local(tree, STAR, anchors.star);
		local(tree, TREE_BASE, anchors.treeBase);
		group.worldToLocal(camera.getWorldPosition(anchors.toCamera)).sub(anchors.star).normalize();
		fx.update(action.time, anchors);
	});

	return <primitive object={fx.group} />;
}
