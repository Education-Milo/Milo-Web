import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import Canvas from "@shared/components/SafeCanvas.component";
import { useEquippedMeshNames } from "@features/cosmetics/hooks/useEquippedMeshNames";
import { useMiloInstance } from "@features/my-milo/hooks/useMiloInstance";
import {
	applyEquippedAccessories,
	cameraDistanceFor,
	findAction,
	fitMiloToHeight,
	getBodyBox,
	prepareMiloScene,
} from "@features/my-milo/utils/miloModel";

/// Milo dans l'en-tête d'une page (Cours, Documents), dans la tenue de l'élève.
/// Peu après son arrivée, un objet apparaît entre ses pattes et il s'en sert
/// sans fin (cf. MiloHeroAct). À placer dans MiloHeroArt.

/// --- Cadrage --------------------------------------------------------------
/// Le même que le Milo de la page Profil (MiloWelcome3D) et des cartes d'amis :
/// la tête et le haut du corps (l'objet se tient à hauteur de poitrine), une
/// focale longue, la caméra à hauteur de Milo, tourné de trois quarts vers le
/// texte. Seule différence : un peu de marge en haut pour un chapeau.
/// Hauteur du corps entier une fois mis à l'échelle (entre -1.05 et +1.05)
const FIT_HEIGHT = 2.1;
/// Bas du cadre du profil (FRAME_TOP 1.375 - FRAME_HEIGHT 1.85) ; le reste
/// sort par le bas de la carte
const FRAME_BOTTOM = 1.375 - 1.85;
/// Haut du cadre : celui du profil, plus la place d'un haut-de-forme ou d'une
/// couronne (la toile est agrandie d'autant : Milo garde la taille du profil,
/// cf. .mh-milo)
const FRAME_TOP = 1.55;
const CAMERA_FOV = 14;
const FOCUS_Y = (FRAME_TOP + FRAME_BOTTOM) / 2;
const CAMERA_DISTANCE = cameraDistanceFor(FRAME_TOP - FRAME_BOTTOM, CAMERA_FOV);
/// Trois quarts, tourné vers le texte de l'en-tête (comme sur le profil)
const YAW = -0.25;

/// --- Animations -----------------------------------------------------------
const IDLE_CLIP = "Idle";
const CROSSFADE = 0.35;
/// L'arrivée de l'objet finit dans la pose où la boucle commence : un fondu
/// très court suffit
const LOOP_CROSSFADE = 0.1;
/// L'objet apparaît peu après l'arrivée de Milo (s)
const FIRST_ACT_DELAY = 0.8;
/// Au retour d'un onglet en arrière-plan, pas de bond dans l'animation
const MAX_DELTA = 0.1;

export interface MiloHeroAct {
	/// Clip joué une fois : l'objet apparaît entre ses pattes…
	intro: string;
	/// … puis clip en boucle, qui commence exactement là où `intro` s'arrête
	loop: string;
	/// Maillage de l'objet : masqué partout ailleurs, il n'est affiché que
	/// pendant ces deux clips
	prop: string;
	/// Instant (s) de `intro` où l'objet s'affiche. Son échelle est nulle au
	/// début du clip : pendant le fondu depuis l'attente, three la mélange avec
	/// celle du repos (1) et le ferait surgir en grand.
	propIn: number;
}

export interface MiloHeroDance {
	clip: string;
	/// Change à chaque clic, pour rejouer deux fois la même danse
	seq: number;
}

interface MiloHero3DProps {
	act: MiloHeroAct;
	/// Danse à jouer une fois ; ignorée s'il danse déjà
	dance?: MiloHeroDance | null;
}

function HeroMilo({ act, dance, onReady }: MiloHero3DProps & { onReady: () => void }) {
	const { scene, animations } = useMiloInstance();
	const { equippedMeshNames } = useEquippedMeshNames();

	/// Mixer géré ici (et non par useAnimations) pour borner le pas de temps
	const mixer = useMemo(() => new THREE.AnimationMixer(scene), [scene]);
	const actions = useMemo(() => {
		const map: Record<string, THREE.AnimationAction> = {};
		for (const clip of animations) map[clip.name] = mixer.clipAction(clip);
		return map;
	}, [animations, mixer]);
	const idle = findAction(actions, IDLE_CLIP);
	const intro = findAction(actions, act.intro);
	const loop = findAction(actions, act.loop);
	const prop = useMemo(() => scene.getObjectByName(act.prop) ?? null, [scene, act]);

	const currentRef = useRef<THREE.AnimationAction | null>(null);
	/// Temps restant (s) avant l'apparition de l'objet
	const countdown = useRef(FIRST_ACT_DELAY);
	const danceRef = useRef<THREE.AnimationAction | null>(null);

	/// Dès la phase de rendu : pas d'image en T-pose avec tous les accessoires
	useMemo(() => prepareMiloScene(scene), [scene]);

	useLayoutEffect(() => {
		fitMiloToHeight(scene, FIT_HEIGHT);
		/// Même correction que MiloStage3D : on finit le centrage horizontal
		scene.position.x -= getBodyBox(scene).getCenter(new THREE.Vector3()).x;
		scene.visible = true;
		onReady();
	}, [scene, onReady]);

	/// (avant la première image, comme la pose d'attente plus bas : dessiner la
	/// scène la première fois prend un moment, et Milo se verrait dans le fondu
	/// d'apparition sans sa tenue et bras écartés)
	useLayoutEffect(() => {
		applyEquippedAccessories(scene, equippedMeshNames);
	}, [scene, equippedMeshNames]);

	const fadeTo = useCallback((next: THREE.AnimationAction | null, once: boolean, fade = CROSSFADE) => {
		if (!next) return;
		const prev = currentRef.current;
		next.reset();
		next.enabled = true;
		next.setEffectiveTimeScale(1);
		next.setEffectiveWeight(1);
		next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
		next.clampWhenFinished = once;
		next.play();
		if (prev && prev !== next) next.crossFadeFrom(prev, fade, false);
		currentRef.current = next;
	}, []);

	/// Attente en boucle dès le chargement, prise dès maintenant (une fois Milo
	/// mis à l'échelle, sur sa pose de repos)
	useLayoutEffect(() => {
		fadeTo(idle, false);
		mixer.update(0);
		return () => {
			mixer.stopAllAction();
			currentRef.current = null;
		};
	}, [idle, mixer, fadeTo]);

	/// Clic : il danse une fois, puis reprend
	useEffect(() => {
		if (!dance || danceRef.current) return;
		const action = findAction(actions, dance.clip);
		if (!action) return;
		danceRef.current = action;
		fadeTo(action, true);
	}, [dance, actions, fadeTo]);

	useEffect(() => {
		const onFinished = ({ action }: { action: THREE.AnimationAction }) => {
			/// Objet en main : il s'en sert en boucle, pour toujours
			if (action === intro) fadeTo(loop, false, LOOP_CROSSFADE);
			else if (action === danceRef.current) {
				danceRef.current = null;
				countdown.current = FIRST_ACT_DELAY;
				fadeTo(idle, false);
			}
		};
		mixer.addEventListener("finished", onFinished);
		return () => mixer.removeEventListener("finished", onFinished);
	}, [mixer, idle, intro, loop, fadeTo]);

	useFrame((_, delta) => {
		/// Attente, puis apparition de l'objet
		if (intro && currentRef.current === idle) {
			countdown.current -= delta;
			if (countdown.current <= 0) fadeTo(intro, true);
		}
		mixer.update(Math.min(delta, MAX_DELTA));

		if (prop) {
			const current = currentRef.current;
			let shown = false;
			if (current && current === loop) shown = true;
			else if (intro && current === intro) {
				shown = intro.getEffectiveWeight() > 0.98 && intro.time > act.propIn;
			}
			prop.visible = shown;
		}
	});

	return (
		<group position={[0, -FOCUS_Y, 0]} rotation-y={YAW}>
			<primitive object={scene} />
		</group>
	);
}

const MiloHero3D: React.FC<MiloHero3DProps> = ({ act, dance }) => {
	const wrapper = useRef<HTMLDivElement>(null);
	const [ready, setReady] = useState(false);
	const [visible, setVisible] = useState(true);
	const handleReady = useCallback(() => setReady(true), []);

	/// Hors de l'écran (page défilée), la scène ne calcule plus rien
	useEffect(() => {
		const el = wrapper.current;
		if (!el) return;
		const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	return (
		<div ref={wrapper} className={`mh-scene${ready ? " is-ready" : ""}`}>
			<Canvas
				frameloop={visible ? "always" : "never"}
				dpr={[1, 2]}
				/// Taille de mise en page, sans les transformations : mesurée
				/// pendant l'apparition (.mh-scene à 96 %), la toile restait trop
				/// petite et Milo flottait au-dessus du bord de la carte
				resize={{ offsetSize: true }}
				camera={{ position: [0, 0, CAMERA_DISTANCE], fov: CAMERA_FOV }}
				gl={{ alpha: true, antialias: true }}
				style={{ background: "transparent" }}
			>
				{/* Exactement l'éclairage du Milo du profil (MiloWelcome3D) : même
				    couleur de pelage d'une page à l'autre */}
				<ambientLight intensity={2} color="#fff1e2" />
				<hemisphereLight args={["#ffffff", "#c4693a", 0.7]} />
				<directionalLight position={[3, 5, 4]} intensity={2.2} color="#fffaf3" />
				<directionalLight position={[-4, 2, 2]} intensity={0.7} color="#ffd9b8" />
				<Suspense fallback={null}>
					<HeroMilo act={act} dance={dance} onReady={handleReady} />
				</Suspense>
			</Canvas>
		</div>
	);
};

export default MiloHero3D;
