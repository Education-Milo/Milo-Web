import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import Canvas from "@shared/components/SafeCanvas.component";
import { useAnimations, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { useMiloInstance } from "@features/my-milo/hooks/useMiloInstance";
import {
	MILO_MODEL_PATH,
	alternateIdlesOnLoop,
	applyEquippedAccessories,
	findAction,
	findFirstAction,
	fitMiloToHeight,
	prepareMiloScene,
	shareBodyBounds,
	twinAction,
	warnClipFallbackOnce,
} from "@features/my-milo/utils/miloModel";
import { useDressing } from "@features/my-milo/hooks/useDressing";
import type { DressingRequest } from "@features/my-milo/utils/dressing";
import {
	DUEL_MILO_CAMERA_DISTANCE,
	DUEL_MILO_FIT_HEIGHT,
	DUEL_MILO_FOCUS_Y,
	DUEL_MILO_FOV,
} from "@features/duels/utils/duelMiloFrame";
import {
	MILO_QCM_CLIPS,
	MILO_QCM_CROSSFADE,
	type MiloQcmState,
} from "@features/exercices/data/miloQcm.animations";
import { useMiloGaze } from "@features/landing/hooks/useMiloGaze";
import { EmoteFx } from "@features/my-milo/components/EmoteFx.component";
import { drawablesIn, warmUp } from "@shared/utils/sceneWarmup";

/// Avance (s) avec laquelle la boucle d'un clip `hold` est relancée
const HOLD_WRAP_MARGIN = 0.25;

/// Même cadrage que le Milo du QCM : haut du corps, focale longue
const FIT_HEIGHT = DUEL_MILO_FIT_HEIGHT;
const CAMERA_FOV = DUEL_MILO_FOV;
const FOCUS_Y = DUEL_MILO_FOCUS_Y;
const CAMERA_DISTANCE = DUEL_MILO_CAMERA_DISTANCE;

export interface DuelDance {
	/// Nom du clip d'animation (champ `mesh_name` d'un cosmétique de type "dance")
	clip: string;
	/// Change à chaque émote reçue, pour rejouer deux fois la même danse
	seq: number;
	/// Jouée tout de suite, même si une autre est en cours (cabine d'essayage)
	now?: boolean;
}

interface DuelMilo3DProps {
	/// `mesh_name` des skins équipés par CE joueur (message `start` du duel)
	equippedMeshNames: string[];
	/// Attente (boucle), bonne ou mauvaise réponse (jouée une fois)
	state: MiloQcmState;
	/// Danse à jouer une fois ; ignorée si Milo est déjà en pleine réaction
	dance?: DuelDance | null;
	/// Vrai tant qu'une réaction ou une danse est en cours : bloque les émotes
	onBusyChange?: (busy: boolean) => void;
	/// Orientation : Milo tourné vers la carte de question
	facing?: "right" | "left" | "front";
	className?: string;
	/// Milo est chargé et cadré : ses animations peuvent être jouées
	onReady?: () => void;
	/// Attente (ms) avant de lancer la 3D : le démarrage (contexte WebGL, copie
	/// du modèle, shaders) fige l'écran un instant, mieux vaut qu'il tombe une
	/// fois l'animation d'arrivée terminée
	mountDelayMs?: number;
	/// Résolution maximale du rendu (×2 par défaut)
	maxDpr?: number;
}

export function MiloModel({
	equippedMeshNames,
	state,
	dance,
	onBusyChange,
	facing,
	onReady,
	focusY = FOCUS_Y,
	spinRef,
	gaze = true,
	idleClip,
	idlePhase = 0,
	hold,
	fixedOutfit = false,
	dressing: dressingRequest,
}: Omit<DuelMilo3DProps, "className" | "onReady" | "mountDelayMs" | "maxDpr"> & {
	onReady: () => void;
	/// Hauteur visée par la caméra (par défaut : le haut du corps ; plus bas
	/// pour voir Milo en entier, comme dans la cabine d'essayage)
	focusY?: number;
	/// Rotation ajoutée (radians), lue à chaque image : on fait tourner Milo
	/// à la souris sans rendre la scène à nouveau
	spinRef?: { current: number };
	/// Il suit le curseur des yeux (false : il garde le regard de ses animations)
	gaze?: boolean;
	/// Attente jouée d'abord (Idle, Idle2, Idle3) et point de départ dans sa
	/// boucle (0-1) : plusieurs Milo côte à côte ne bougent plus en même temps
	idleClip?: string;
	idlePhase?: number;
	/// Clip qui ne se termine pas : une fois joué (comme danse), Milo reste dans
	/// sa boucle finale au lieu de revenir à l'attente, et `mesh` (l'objet qu'il
	/// tient dans ce clip) n'est affiché que pendant ce clip
	hold?: { clip: string; loopStart: number; loopEnd: number; mesh?: string };
	/// Sa tenue ne changera pas : seul ce qu'il porte est préparé, petit à petit
	/// (plusieurs Milo dans une même scène), au lieu de tous les accessoires
	fixedOutfit?: boolean;
	/// Il s'habille sous nos yeux (cabine d'essayage) : le dernier objet mis ou
	/// retiré, null au départ. Absent : sa tenue change d'un coup, sans effet.
	dressing?: DressingRequest | null;
}) {
	const group = useRef<THREE.Group>(null);
	const baseRotationY = facing === "left" ? -0.35 : facing === "front" ? 0 : 0.35;
	/// Deux Milo sont à l'écran : chacun travaille sur sa propre copie, sinon
	/// les deux modèles partageraient os et visibilité des accessoires.
	const { scene, animations } = useMiloInstance();
	const { actions, mixer } = useAnimations(animations, scene);
	/// Il suit le curseur des yeux (carte d'ami, bulle, cabine d'essayage, duel)
	useMiloGaze(scene, gaze);
	const { invalidate, gl, camera, scene: root } = useThree();

	const currentRef = useRef<THREE.AnimationAction | null>(null);
	const getCurrentAction = useCallback(() => currentRef.current, []);
	/// Action "one-shot" en cours (réaction ou danse)
	const oneShotRef = useRef<THREE.AnimationAction | null>(null);
	const lastDanceSeqRef = useRef<number>(0);
	/// Clip `hold` en cours : il boucle sur sa fin et ne se termine jamais
	const holdRef = useRef<THREE.AnimationAction | null>(null);
	const holdMesh = useMemo(() => (hold?.mesh && scene ? (scene.getObjectByName(hold.mesh) ?? null) : null), [hold?.mesh, scene]);

	useMemo(() => {
		if (scene) prepareMiloScene(scene);
	}, [scene]);

	/// Ses vêtements : ils attendent le bon moment de son geste (cf. dressingFx)
	const dressing = useDressing(scene, dressingRequest, getCurrentAction);

	useEffect(() => {
		if (!scene) return;
		if (dressing) dressing.setOutfit(equippedMeshNames);
		else applyEquippedAccessories(scene, equippedMeshNames);
	}, [scene, dressing, equippedMeshNames]);

	const setBusy = useCallback(
		(busy: boolean) => {
			onBusyChange?.(busy);
		},
		[onBusyChange],
	);

	/// Clip nommé, ou null s'il n'existe pas dans le modèle
	const resolveAction = useCallback(
		(clipName: string) => {
			const action = findAction(actions, clipName);
			if (action) return action;
			if (import.meta.env.DEV) {
				console.warn(
					`[DuelMilo3D] Animation "${clipName}" introuvable. Clips disponibles : ${Object.keys(actions).join(", ")}`,
				);
			}
			return null;
		},
		[actions],
	);

	const idleAction = useCallback(
		() =>
			(idleClip ? findAction(actions, idleClip) : null) ??
			findFirstAction(actions, MILO_QCM_CLIPS.waiting) ??
			findAction(actions, Object.keys(actions)[0] ?? ""),
		[actions, idleClip],
	);

	/// Réaction à une réponse, ou null si aucun clip candidat n'existe. Pas de
	/// repli sur l'attente : une réaction est jouée une fois puis clampée sur sa
	/// dernière frame, et y envoyer l'attente la figeait définitivement.
	const resolveReaction = useCallback(
		(state: MiloQcmState) => {
			const candidates = MILO_QCM_CLIPS[state];
			const action = findFirstAction(actions, candidates);
			const played = action?.getClip().name ?? "";
			if (action && played.toLowerCase() !== candidates[0].toLowerCase()) {
				warnClipFallbackOnce("DuelMilo3D", candidates[0], played);
			}
			if (!action && import.meta.env.DEV) {
				console.warn(
					`[DuelMilo3D] Aucun clip pour l'état "${state}" (essayés : ${MILO_QCM_CLIPS[state].join(", ")}).`,
				);
			}
			return action;
		},
		[actions],
	);

	const fadeTo = useCallback(
		(next: THREE.AnimationAction | null, once: boolean) => {
			if (!next) return;
			const prev = currentRef.current;
			/// Déjà en boucle sur cette animation : la relancer la ferait sauter à
			/// sa première frame. Si elle est à l'arrêt (clampée par un LoopOnce),
			/// il faut au contraire la remettre en boucle.
			const alreadyLooping =
				prev === next && next.isRunning() && next.loop === THREE.LoopRepeat;
			if (!once && alreadyLooping) return;

			next.reset();
			next.enabled = true;
			next.setEffectiveTimeScale(1);
			next.setEffectiveWeight(1);
			if (once) {
				next.setLoop(THREE.LoopOnce, 1);
				next.clampWhenFinished = true;
			} else {
				next.setLoop(THREE.LoopRepeat, Infinity);
				next.clampWhenFinished = false;
			}
			next.play();
			/// Première attente : chaque Milo part d'un point différent de sa boucle
			if (!prev && !once && idlePhase) next.time = (next.getClip().duration * idlePhase) % next.getClip().duration;

			if (prev && prev !== next) {
				next.crossFadeFrom(prev, MILO_QCM_CROSSFADE, false);
			} else if (!prev) {
				next.fadeIn(MILO_QCM_CROSSFADE);
			}
			currentRef.current = next;
			invalidate();
		},
		[invalidate, idlePhase],
	);

	/// Réaction à la réponse : prioritaire sur une danse en cours
	useEffect(() => {
		if (!actions || Object.keys(actions).length === 0) return;
		if (state === "waiting") {
			// Nouvelle question : retour à l'attente seulement si rien ne joue
			if (!oneShotRef.current) fadeTo(idleAction(), false);
			return;
		}
		const idle = idleAction();
		const action = resolveReaction(state);
		/// Rien à jouer pour cet état : on reste en attente et Milo reste
		/// disponible pour les émotes
		if (!action || action === idle) {
			oneShotRef.current = null;
			setBusy(false);
			fadeTo(idle, false);
			return;
		}
		oneShotRef.current = action;
		setBusy(true);
		fadeTo(action, true);
	}, [state, actions, resolveReaction, idleAction, fadeTo, setBusy]);

	/// Danse reçue : jouée une fois si Milo est libre
	useEffect(() => {
		if (!dance || dance.seq === lastDanceSeqRef.current) return;
		lastDanceSeqRef.current = dance.seq;
		if (!actions || Object.keys(actions).length === 0) return;
		if (oneShotRef.current && !dance.now) return; // réaction en cours : on ignore
		let action = resolveAction(dance.clip);
		if (!action) return; // clip absent du modèle : pas de saut d'animation
		if (action === currentRef.current && action.isRunning()) action = twinAction(mixer, action);
		holdRef.current = hold && dance.clip === hold.clip ? action : null;
		oneShotRef.current = action;
		setBusy(true);
		fadeTo(action, true);
	}, [dance, actions, mixer, resolveAction, fadeTo, setBusy, hold]);

	/// Fin d'un one-shot : retour à l'attente, Milo redevient disponible
	useEffect(() => {
		const onFinished = (event: { action: THREE.AnimationAction }) => {
			if (event.action !== oneShotRef.current) return;
			oneShotRef.current = null;
			setBusy(false);
			fadeTo(idleAction(), false);
		};
		mixer.addEventListener("finished", onFinished);
		return () => {
			mixer.removeEventListener("finished", onFinished);
		};
	}, [mixer, fadeTo, idleAction, setBusy]);

	/// À chaque fin de boucle d'attente, Milo passe à une autre (Idle, Idle2…)
	useEffect(
		() => alternateIdlesOnLoop(mixer, actions, () => currentRef.current, (next) => fadeTo(next, false)),
		[mixer, actions, fadeTo],
	);

	/// Milo n'apparaît qu'une fois ses shaders compilés : en parallèle quand le
	/// navigateur le permet, au lieu de figer l'écran à la première image
	useEffect(() => {
		if (!scene) return;
		if (fixedOutfit) shareBodyBounds(scene);
		fitMiloToHeight(scene, FIT_HEIGHT);
		let cancelled = false;
		const show = () => {
			if (cancelled) return;
			scene.visible = true;
			invalidate();
			onReady();
		};
		if (fixedOutfit) {
			const objects = [...drawablesIn(scene), ...(holdMesh ? drawablesIn(holdMesh, { hidden: true }) : [])];
			warmUp({ gl, objects, camera, scene: root, cancelled: () => cancelled }).then(show, show);
			return () => {
				cancelled = true;
			};
		}
		/// (compile() ne parcourt que les objets visibles : Milo l'est le temps de l'appel)
		scene.visible = true;
		const compiling = gl.compileAsync(root, camera);
		scene.visible = false;
		compiling.then(show, show);
		return () => {
			cancelled = true;
		};
	}, [scene, invalidate, onReady, gl, camera, root, fixedOutfit, holdMesh]);

	useFrame((_, delta) => {
		/// Rotation à la souris, amortie
		const g = group.current;
		if (g && spinRef) {
			const goal = baseRotationY + spinRef.current;
			g.rotation.y = THREE.MathUtils.damp(g.rotation.y, goal, 10, Math.min(delta, 0.1));
		}
		/// Garde-fou : plus aucune animation active veut dire Milo figé sur sa
		/// dernière frame — et, s'il restait une réaction en cours, plus aucune
		/// émote acceptée. On repart de l'attente.
		const current = currentRef.current;
		/// Clip `hold` : sa boucle finale est rejouée sans fin, l'objet tenu
		/// n'est visible que pendant lui (accessoire masqué partout ailleurs)
		const holding = Boolean(hold && current && current === holdRef.current);
		/// (relancée un peu avant sa fin : la boucle peut finir avec le clip, qui
		/// serait alors « terminé » avant d'avoir été relancé ; la boucle étant
		/// périodique, la pose est la même)
		if (holding && hold && current && current.time >= hold.loopEnd - HOLD_WRAP_MARGIN) {
			current.time -= hold.loopEnd - hold.loopStart;
		}
		if (holdMesh) holdMesh.visible = holding;
		if (current && !current.isRunning()) {
			if (oneShotRef.current) {
				oneShotRef.current = null;
				setBusy(false);
			}
			fadeTo(idleAction(), false);
		}
		invalidate();
	});

	return (
		<group ref={group} position={[0, -focusY, 0]} rotation={[0, baseRotationY, 0]}>
			<primitive object={scene} />
			{/* Objets et effets des émotes (le cadeau d'OpenGift…) */}
			<EmoteFx scene={scene} getAction={getCurrentAction} />
			{/* L'objet qu'il enfile */}
			{dressing && <primitive object={dressing.group} />}
		</group>
	);
}

/** Éclairage du Milo des duels (partagé avec la carte des amis) */
export const DuelMiloLights: React.FC = () => (
	<>
		<ambientLight intensity={1.5} color="#fff1e2" />
		<hemisphereLight args={["#ffffff", "#c4693a", 0.7]} />
		<directionalLight position={[3, 5, 4]} intensity={2.2} color="#fffaf3" />
		<directionalLight position={[-4, 2, 2]} intensity={0.7} color="#ffd9b8" />
	</>
);

const DuelMilo3D: React.FC<DuelMilo3DProps> = ({ className = "", onReady, mountDelayMs = 0, maxDpr = 2, ...modelProps }) => {
	const [canMount, setCanMount] = useState(false);
	const [isReady, setIsReady] = useState(false);
	const onReadyRef = useRef(onReady);
	useEffect(() => {
		onReadyRef.current = onReady;
	});
	const handleReady = useCallback(() => {
		setIsReady(true);
		onReadyRef.current?.();
	}, []);

	/// Comme pour le QCM : on monte le canvas après le premier affichage
	useEffect(() => {
		let idleId = 0;
		let rafId = 0;
		const start = () => setCanMount(true);
		const schedule = () => {
			if (typeof requestIdleCallback === "function") {
				idleId = requestIdleCallback(start, { timeout: 600 });
			} else {
				rafId = requestAnimationFrame(() => {
					rafId = requestAnimationFrame(start);
				});
			}
		};
		/// (démonté avant la fin de l'attente : la 3D n'est jamais lancée)
		const delayId = mountDelayMs > 0 ? window.setTimeout(schedule, mountDelayMs) : 0;
		if (!delayId) schedule();
		return () => {
			window.clearTimeout(delayId);
			if (idleId && typeof cancelIdleCallback === "function") cancelIdleCallback(idleId);
			if (rafId) cancelAnimationFrame(rafId);
		};
	}, [mountDelayMs]);

	return (
		<div className={`duel-milo-3d ${isReady ? "is-ready" : ""} ${className}`} aria-hidden="true">
			{canMount && (
				<Canvas aria-hidden="true"
					dpr={[1, maxDpr]}
					camera={{ position: [0, 0, CAMERA_DISTANCE], fov: CAMERA_FOV }}
					gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}
					style={{ background: "transparent" }}
				>
					<DuelMiloLights />
					<Suspense fallback={null}>
						<MiloModel {...modelProps} onReady={handleReady} />
					</Suspense>
				</Canvas>
			)}
		</div>
	);
};

/// (dès le chargement de ce fichier : preloadMilo() compte dessus)
useGLTF.preload(MILO_MODEL_PATH);

export default DuelMilo3D;
