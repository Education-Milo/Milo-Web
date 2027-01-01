import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type * as THREE from "three";
import { Dressing } from "@features/my-milo/utils/dressingFx";
import type { DressingRequest } from "@features/my-milo/utils/dressing";
import { compileObjects, drawablesIn, warmUp } from "@shared/utils/sceneWarmup";

/// L'habillage d'un Milo (cf. dressingFx) : la tenue qu'il porte (`setOutfit`),
/// et l'effet quand un objet arrive ou s'en va. À appeler après useAnimations et
/// useMiloGaze ; rendre `dressing.group` à côté du modèle, dans le même groupe.
/// `request` absent (undefined) : ce Milo ne change jamais de tenue sous nos
/// yeux, rien n'est créé (null est renvoyé).
type GetAction = () => THREE.AnimationAction | null;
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

	/// Le shader des particules est prêt avant le premier effet
	useEffect(() => {
		if (dressing) compileObjects(gl, drawablesIn(dressing.group, { hidden: true }), camera, root);
	}, [dressing, gl, camera, root]);

	/// Une demande faite avant que cette scène existe (recréée après une panne de
	/// la carte graphique…) n'est pas rejouée : l'objet est simplement porté
	const played = useRef(request?.nonce);

	/// L'objet est préparé pendant que Milo commence son geste
	useEffect(() => {
		if (!dressing || !request || request.nonce === played.current) return;
		played.current = request.nonce;
		const objects = dressing.play(request);
		if (!objects.length) return;
		let cancelled = false;
		void warmUp({ gl, objects, camera, scene: root, cancelled: () => cancelled });
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par demande
	}, [dressing, request?.nonce]);

	useFrame((state, delta) => dressing?.update(delta, getAction(), state.camera));
	return dressing;
}
