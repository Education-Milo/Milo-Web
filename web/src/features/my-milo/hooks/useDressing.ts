import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type * as THREE from "three";
import { Dressing } from "@features/my-milo/utils/dressingFx";
import type { DressingRequest } from "@features/my-milo/utils/dressing";
import { compileObjects, drawablesIn, warmUp } from "@shared/utils/sceneWarmup";

type GetAction = () => THREE.AnimationAction | null;

/// L'habillage d'un Milo (cf. dressingFx) : la tenue qu'il porte (`setOutfit`),
/// et l'effet quand un objet arrive ou s'en va. À appeler après useAnimations et
/// useMiloGaze ; rendre `dressing.group` à côté du modèle, dans le même groupe.
/// On lui demande un objet par `request`, ou directement par `dressing.play`.
/// `request` absent (undefined) : ce Milo ne change jamais de tenue sous nos
/// yeux, rien n'est créé (null est renvoyé).
export function useDressing(scene: THREE.Object3D, request: DressingRequest | null, getAction: GetAction): Dressing;
export function useDressing(scene: THREE.Object3D, request: DressingRequest | null | undefined, getAction: GetAction): Dressing | null;
export function useDressing(
	scene: THREE.Object3D,
	request: DressingRequest | null | undefined,
	/// Animation en cours (lue à chaque image)
	getAction: GetAction,
) {
	const { gl, camera, scene: root } = useThree();
	const wanted = request !== undefined;
	const dressing = useMemo(() => (wanted ? new Dressing(scene) : null), [scene, wanted]);
	useEffect(() => () => dressing?.dispose(), [dressing]);

	useEffect(() => {
		if (!dressing) return;
		/// Le shader des particules est prêt avant le premier effet
		compileObjects(gl, drawablesIn(dressing.group, { hidden: true }), camera, root);
		/// Chaque objet est préparé pendant que Milo commence son geste
		let gone = false;
		dressing.prepare = (objects) => void warmUp({ gl, objects, camera, scene: root, cancelled: () => gone });
		return () => {
			gone = true;
			dressing.prepare = null;
		};
	}, [dressing, gl, camera, root]);

	/// Une demande faite avant que cette scène existe (recréée après une panne de
	/// la carte graphique…) n'est pas rejouée : l'objet est simplement porté
	const played = useRef(request?.nonce);
	useEffect(() => {
		if (!dressing || !request || request.nonce === played.current) return;
		played.current = request.nonce;
		dressing.play(request);
		// eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par demande
	}, [dressing, request?.nonce]);

	useFrame((state, delta) => dressing?.update(delta, getAction(), state.camera));
	return dressing;
}
