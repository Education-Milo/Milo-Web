import React, { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useAnimations, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import {
	MILO_MODEL_PATH,
	alternateIdlesOnLoop,
	applyEquippedAccessories,
	findAction,
	fitMiloToHeight,
	prepareMiloScene,
} from "@features/my-milo/utils/miloModel";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { heroState } from "@features/landing/lib/heroState";
import { useMiloGaze } from "@features/landing/hooks/useMiloGaze";

/// Hauteur du corps de Milo en unités monde
export const MILO_FIT_HEIGHT = 2.1;
/// La toque de diplômé, comme sur le logo de la charte
const EQUIPPED = ["diplomhat"];
/// Teinte vert Forêt de la toque (accent de la charte)
const HAT_COLOR = "#2B4520"; // --milo-vert (shared/styles/brand.css)
const HAT_MATERIAL = "black.001";
/// Milo est tourné de trois quarts, vers le texte du hero
const BASE_ROTATION_Y = -0.3;
/// Animations jouées au clic sur Milo
const CLICK_CLIPS = ["Hello", "HatLook", "Explaining", "Thinking"];

/// Le décollage : deux moments du clip « Arrival », réglés sur heroState.launch
/// (et non joués), pour rester calés sur la fusée dans les deux sens. D'abord
/// il plie les genoux et cherche son équilibre, puis il lève les bras.
const LAUNCH_CLIP = "Arrival";
const BRACE = { from: 0.72, to: 1.45 };
const CHEER = { from: 0.3, to: 0.52 };
const ramp = (v: number, from: number, to: number) => THREE.MathUtils.smoothstep(v, from, to);

/// Zone de survol de Milo : l'enveloppe convexe de ce qui est affiché (corps,
/// toque) dans sa pose courante, exprimée dans le repère de `pivot`. Quelques
/// centaines de triangles fixes au lieu des ~50 000 triangles animés du modèle.
function buildHitboxGeometry(scene: THREE.Object3D, pivot: THREE.Object3D) {
	// Met à jour os et maillages : la pose vient d'être appliquée par le mixer
	pivot.updateMatrixWorld(true);
	const toPivot = new THREE.Matrix4().copy(pivot.matrixWorld).invert();
	const meshToPivot = new THREE.Matrix4();
	const vertex = new THREE.Vector3();
	const points: THREE.Vector3[] = [];
	scene.traverseVisible((child) => {
		const mesh = child as THREE.Mesh;
		if (!mesh.isMesh) return;
		meshToPivot.multiplyMatrices(toPivot, mesh.matrixWorld);
		const count = mesh.geometry.attributes.position.count;
		// Un sommet sur quatre suffit à l'enveloppe (~30 ms, une seule fois) ;
		// getVertexPosition applique les os pour un maillage animé
		for (let i = 0; i < count; i += 4) {
			points.push(mesh.getVertexPosition(i, vertex).clone().applyMatrix4(meshToPivot));
		}
	});
	return points.length >= 4 ? new ConvexGeometry(points) : null;
}

interface HeroMiloProps {
	reducedMotion: boolean;
	onReady: () => void;
}

const HeroMilo: React.FC<HeroMiloProps> = ({ reducedMotion, onReady }) => {
	const group = useRef<THREE.Group>(null);
	const pivot = useRef<THREE.Group>(null);
	const hitbox = useRef<THREE.Mesh>(null);
	const { scene: source, animations } = useGLTF(MILO_MODEL_PATH);

	/// Copie dédiée : la scène du .glb est mise en cache et partagée avec les
	/// autres écrans, on ne veut pas leur transmettre la toque ni sa teinte.
	const scene = useMemo(() => {
		const copy = cloneSkinned(source);
		prepareMiloScene(copy);
		copy.getObjectByName("diplomhat")?.traverse((child) => {
			const mesh = child as THREE.Mesh;
			const material = mesh.material as THREE.MeshStandardMaterial | undefined;
			if (mesh.isMesh && material?.name === HAT_MATERIAL) {
				mesh.material = material.clone();
				(mesh.material as THREE.MeshStandardMaterial).color.set(HAT_COLOR);
			}
		});
		return copy;
	}, [source]);

	const current = useRef<THREE.AnimationAction | null>(null);
	/// Avant useAnimations : le mixer applique cette pose dans la même image
	const ride = useRef<{ brace: THREE.AnimationAction; cheer: THREE.AnimationAction } | null>(null);
	const riding = useRef(false);
	useFrame(() => {
		if (!ride.current) return;
		const { launch } = heroState;
		const active = !reducedMotion && launch > 0.0001;
		if (!active && !riding.current) return;
		const { brace, cheer } = ride.current;
		if (!active) {
			brace.stop();
			cheer.stop();
			current.current?.setEffectiveWeight(1);
			riding.current = false;
			return;
		}
		if (!riding.current) {
			riding.current = true;
			for (const action of [brace, cheer]) {
				action.reset().play();
				action.paused = true;
			}
		}
		const weight = ramp(launch, 0, 0.07);
		const joy = ramp(launch, 0.34, 0.5);
		brace.time = THREE.MathUtils.lerp(BRACE.from, BRACE.to, THREE.MathUtils.clamp(launch / 0.36, 0, 1));
		cheer.time = THREE.MathUtils.lerp(CHEER.from, CHEER.to, THREE.MathUtils.clamp((launch - 0.34) / 0.6, 0, 1));
		brace.setEffectiveWeight(weight * (1 - joy));
		cheer.setEffectiveWeight(weight * joy);
		current.current?.setEffectiveWeight(1 - weight);
	});

	const { actions, mixer } = useAnimations(animations, group);
	// La tête et les yeux suivent le curseur. Appelé après useAnimations : le
	// regard s'ajoute à la pose que le mixer vient d'appliquer.
	useMiloGaze(scene, !reducedMotion);
	const drag = useRef<{ x: number; startX: number } | null>(null);
	const spin = useRef(0);

	useLayoutEffect(() => {
		fitMiloToHeight(scene, MILO_FIT_HEIGHT);
		applyEquippedAccessories(scene, EQUIPPED);
	}, [scene]);

	const playOnce = (name: string) => {
		const action = findAction(actions, name);
		if (!action) return;
		action.reset();
		action.setLoop(THREE.LoopOnce, 1);
		action.clampWhenFinished = true;
		action.play();
		if (current.current && current.current !== action) current.current.crossFadeTo(action, 0.35, false);
		current.current = action;
	};

	// À chaque fin de boucle d'attente, Milo passe à une autre (Idle, Idle2…)
	useEffect(
		() =>
			alternateIdlesOnLoop(mixer, actions, () => current.current, (next) => {
				next.reset().play();
				current.current?.crossFadeTo(next, 0.5, false);
				current.current = next;
			}),
		[mixer, actions],
	);

	// "Hello" à l'arrivée, puis "Idle" en boucle après chaque animation
	useEffect(() => {
		const idle = findAction(actions, "Idle");
		const onFinished = (event: { action: THREE.AnimationAction }) => {
			if (!idle || event.action === idle) return;
			idle.reset().play();
			event.action.crossFadeTo(idle, 0.5, false);
			current.current = idle;
		};
		mixer.addEventListener("finished", onFinished);

		if (!reducedMotion && findAction(actions, "Hello")) playOnce("Hello");
		else if (idle) {
			idle.play();
			current.current = idle;
		}
		// useAnimations fait avancer le mixer à chaque frame : on le fige si besoin
		mixer.timeScale = reducedMotion ? 0 : 1;
		mixer.update(0);
		scene.visible = true;

		// Deux lectures du même clip, mélangées par la fusée
		const launchClip = findAction(actions, LAUNCH_CLIP)?.getClip();
		if (launchClip && group.current) {
			ride.current = {
				brace: mixer.clipAction(launchClip.clone(), group.current),
				cheer: mixer.clipAction(launchClip.clone(), group.current),
			};
		}

		// Zone de survol calculée une fois, sur la première pose affichée
		const hull = pivot.current ? buildHitboxGeometry(scene, pivot.current) : null;
		if (hull && hitbox.current) hitbox.current.geometry = hull;
		onReady();

		return () => {
			mixer.removeEventListener("finished", onFinished);
			mixer.stopAllAction();
			ride.current = null;
			riding.current = false;
			hull?.dispose();
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- lancé une seule fois par scène
	}, [actions, mixer, scene]);

	// Glisser pour faire tourner Milo, cliquer pour une animation
	useEffect(() => {
		const onMove = (e: PointerEvent) => {
			if (!drag.current) return;
			spin.current += (e.clientX - drag.current.x) * 0.012;
			drag.current.x = e.clientX;
		};
		const onUp = (e: PointerEvent) => {
			if (!drag.current) return;
			if (Math.abs(e.clientX - drag.current.startX) < 4) {
				playOnce(CLICK_CLIPS[Math.floor(Math.random() * CLICK_CLIPS.length)]);
			}
			drag.current = null;
		};
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onUp);
		return () => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- playOnce lit les actions via la closure courante
	}, [actions]);

	useFrame(() => {
		if (!pivot.current) return;
		if (!drag.current) spin.current *= 0.94;
		const target = BASE_ROTATION_Y + heroState.pointerX * 0.6 + spin.current;
		pivot.current.rotation.y += (target - pivot.current.rotation.y) * 0.08;
	});

	return (
		// Pieds posés sur le plateau du socle (y = -1,08 dans LaunchRig), 2 mm
		// au-dessus : ils s'y enfonçaient, et l'ombre de contact naît des semelles
		<group ref={pivot} position={[0, -0.027, 0]}>
			{/* Aucun gestionnaire de souris sur Milo lui-même : React Three Fiber
			    testerait alors chaque mouvement de souris contre ses ~50 000
			    triangles animés (os recalculés sommet par sommet), soit plusieurs
			    dizaines de ms par mouvement et une page qui rame au survol. */}
			<group ref={group}>
				<primitive object={scene} />
			</group>
			{/* Zone de survol et de clic : enveloppe invisible de Milo (cf.
			    buildHitboxGeometry), qui tourne avec lui */}
			<mesh
				ref={hitbox}
				visible={false}
				onPointerDown={(e) => {
					e.stopPropagation();
					drag.current = { x: e.clientX, startX: e.clientX };
				}}
				onPointerOver={() => (document.body.style.cursor = "pointer")}
				onPointerOut={() => (document.body.style.cursor = "")}
			/>
		</group>
	);
};

useGLTF.preload(MILO_MODEL_PATH);

export default HeroMilo;
