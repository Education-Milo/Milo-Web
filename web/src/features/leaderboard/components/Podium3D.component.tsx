import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, PerformanceMonitor, Sparkles } from "@react-three/drei";
import * as THREE from "three";
import Canvas from "@shared/components/SafeCanvas.component";
import { MiloModel, type DuelDance } from "@features/duels/components/DuelMilo3D.component";
import { DUEL_MILO_FIT_HEIGHT } from "@features/duels/utils/duelMiloFrame";
import { FIRST_PLACE_CLIP, FIRST_PLACE_LOOP, TROPHY_MESH_NAME } from "@features/my-milo/utils/miloModel";
import { PoofSmoke } from "@features/my-milo/components/MiloPoof.component";
import { POOF_TIMING } from "@features/my-milo/utils/miloPoof";
import { useHoverOutline } from "@features/home/components/miloSchool/miloSchool.outline";
import { holdBackgroundWork } from "@shared/utils/quietMoment";
import { drawablesIn, warmUp } from "@shared/utils/sceneWarmup";
import { createTurnQueue, type TurnQueue } from "@shared/utils/turnQueue";
import { rankById, rankImage } from "@features/duels/components/lobby/duelRanks";
import { displayName, type RankingEntry, type RankingScope } from "@features/leaderboard/store/leaderboard.model";
import { nightNow } from "@features/leaderboard/utils/leaderboardNight";
import { resolveLeaderboardTheme, type LeaderboardTheme } from "@features/leaderboard/utils/leaderboardTheme";
import { Confetti, PALETTE, PodiumDecor } from "@features/leaderboard/components/podiumDecor";
import { forgetPodium, preloadPodium, usePodiumModel, type PodiumUniforms } from "@features/leaderboard/components/podium.model";
import { STAGE, STEP_SPOTS, isNarrow, type PodiumPlace } from "@features/leaderboard/components/podium.plan";
import { SUN_DIRECTION, lightDevice } from "@shared/utils/bakedScene";

/// Remise des prix dans la cour de l'école : les trois premiers sur le
/// podium, au milieu de l'estrade décorée. Une seule scène (un seul contexte
/// WebGL pour les trois Milo et tout le décor). Le décor est dessiné et éclairé
/// dans Blender (voir podium.model) : seuls les Milo reçoivent une lumière ici.

export type { PodiumPlace };

interface Step {
	place: PodiumPlace;
	/// Délai d'arrivée de la marche (s) : la 3e monte d'abord, la 1re en dernier
	delay: number;
	facing: "left" | "right" | "front";
	/// Animation jouée quand le Milo apparaît, puis à chaque clic
	clip: string;
	/// Attente de ce Milo et point de départ dans sa boucle : les trois ne
	/// bougent pas en même temps
	idle: string;
	phase: number;
}

const STEPS: Step[] = [
	{ place: 1, delay: 0.75, facing: "front", clip: FIRST_PLACE_CLIP, idle: "Idle", phase: 0 },
	{ place: 2, delay: 0.5, facing: "right", clip: "Hello", idle: "Idle2", phase: 0.35 },
	{ place: 3, delay: 0.3, facing: "left", clip: "Hello", idle: "Idle3", phase: 0.7 },
];
/// Le 1er reçoit son trophée, puis le garde fièrement (boucle de fin du clip)
const FIRST_PLACE_HOLD = {
	clip: FIRST_PLACE_CLIP,
	loopStart: FIRST_PLACE_LOOP.start,
	loopEnd: FIRST_PLACE_LOOP.end,
	mesh: TROPHY_MESH_NAME,
};
const STAGE_TOP = STAGE.height;
const MILO_SCALE = 0.8;
const MILO_HEIGHT = DUEL_MILO_FIT_HEIGHT * MILO_SCALE;
/// Milo habillé (chapeau, oreilles) : il dépasse un peu sa taille « nue »
const MILO_BOX = MILO_HEIGHT * 1.15;
/// Zone de clic d'un Milo : un simple cylindre invisible. Viser le modèle
/// lui-même obligeait à tester des dizaines de maillages animés (accessoires
/// cachés compris) à chaque mouvement de souris, de quoi faire sauter des images.
const HIT_RADIUS = 0.42;
/// La pluie de confettis part quand la 1re marche est en place
const CONFETTI_AT = 1.5;

/// Cadrage : tout le décor si l'écran est assez large, sinon au moins le podium
const CAMERA_FOV = 30;
const LOOK_AT_Y = 1.75;
const HALF_HEIGHT = 2.6;
const HALF_WIDTH_SCENE = 5.4;
const HALF_WIDTH_PODIUM = 3.1;
const INTRO_SECONDS = 2;
/// Travelling d'arrivée : parti d'un peu plus loin, et de plus haut
const INTRO = { further: 0.32, higher: 1.6 };

const easeOutBack = (t: number) => {
	const c1 = 1.4;
	const c3 = c1 + 1;
	return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

interface PodiumStepProps {
	step: Step;
	/// Absent : la place est libre (moins de trois joueurs)
	entry?: RankingEntry;
	scope: RankingScope;
	/// La marche elle-même, et de quoi faire grandir son ombre avec elle
	block: THREE.Object3D | null;
	uniforms: PodiumUniforms;
	reduceMotion: boolean;
	/// Tour de chargement des Milo ; absent tant que le décor n'est pas affiché
	turns: TurnQueue | null;
	/// Un Milo est mis en avant (zoom) : les étiquettes s'effacent
	focusActive: boolean;
	/// C'est celui-ci
	focused: boolean;
	/// Clic sur ce Milo : la caméra le met en avant
	onSelect: () => void;
}

/// Apparition d'un Milo : un pouf de fumée éclate sur sa marche, et Milo en
/// jaillit en grandissant avec un rebond et un petit saut (au lieu d'être
/// affiché d'un coup)
const APPEAR = { delay: 0.1, duration: 0.55, hop: 0.14, smokeFor: 1.4 };

const PodiumStep: React.FC<PodiumStepProps> = ({
	step,
	entry,
	scope,
	block,
	uniforms,
	reduceMotion,
	turns,
	focusActive,
	focused,
	onSelect,
}) => {
	const { x, height } = STEP_SPOTS[step.place];
	const riser = useRef<THREE.Group>(null);
	const top = useRef<THREE.Group>(null);
	const pop = useRef<THREE.Group>(null);
	/// Milo est chargé (shaders prêts) : il peut apparaître
	const modelReady = useRef(false);
	/// Instant (horloge du canvas) où il apparaît, et départ du nuage
	const appearAt = useRef<number | null>(null);
	const poofStart = useRef<number | null>(null);
	/// Survol : contour blanc (sauf s'il est déjà mis en avant)
	const hovered = useRef(false);
	useHoverOutline(pop, () => hovered.current && !focused);
	/// Les Milo se chargent l'un après l'autre : trois d'un coup figeaient l'écran
	const [canLoad, setCanLoad] = useState(false);
	const endTurn = useRef<(() => void) | null>(null);
	const hasPlayer = entry !== undefined;
	useEffect(() => {
		if (!turns || !hasPlayer) return;
		const end = turns.request(step.delay, () => setCanLoad(true));
		endTurn.current = end;
		return end;
	}, [turns, hasPlayer, step.delay]);
	const elapsed = useRef(reduceMotion ? 10 : 0);
	/// La marche est en place : l'étiquette du joueur peut s'afficher au-dessus
	const [risen, setRisen] = useState(false);
	const [dance, setDance] = useState<DuelDance | null>(null);
	const seq = useRef(0);
	const league = entry ? rankById(entry.league_id) : null;

	const play = useCallback(() => {
		seq.current += 1;
		setDance({ clip: step.clip, seq: seq.current });
	}, [step.clip]);

	/// Une fois Milo affiché (shaders prêts), il salue / danse
	const handleReady = useCallback(() => {
		modelReady.current = true;
		endTurn.current?.();
		window.setTimeout(play, reduceMotion ? 0 : 600 + step.delay * 1000);
	}, [play, step.delay, reduceMotion]);

	useFrame((state, delta) => {
		elapsed.current += Math.min(delta, 0.1);
		const t = THREE.MathUtils.clamp((elapsed.current - step.delay) / 0.9, 0, 1);
		const grow = t === 0 ? 0 : easeOutBack(t);
		if (riser.current) {
			/// Elle sort de l'estrade (qui la cache), dépasse un peu sa hauteur, et y revient
			const stretch = Math.max(grow, 1);
			riser.current.visible = grow > 0;
			riser.current.scale.y = stretch;
			riser.current.position.y = STAGE_TOP * (1 - stretch) - height * (1 - Math.min(grow, 1));
		}
		uniforms.risen.value.setComponent(step.place - 1, grow);
		if (top.current) {
			top.current.position.y = STAGE_TOP + height * grow;
			top.current.visible = t > 0.55;
		}
		if (!risen && t > 0.55) setRisen(true);
		/// Marche en place et Milo prêt : pouf, puis Milo jaillit du nuage
		const now = state.clock.elapsedTime;
		if (appearAt.current === null && entry && modelReady.current && t > 0.55) {
			appearAt.current = now;
			if (!reduceMotion) poofStart.current = now - POOF_TIMING.smokeStart;
		}
		if (poofStart.current !== null && now - poofStart.current > APPEAR.smokeFor + POOF_TIMING.smokeStart) {
			poofStart.current = null;
		}
		const g = pop.current;
		const shade = (amount: number) => uniforms.present.value.setComponent(step.place - 1, amount);
		if (!g) {
			shade(0);
			return;
		}
		if (reduceMotion) {
			g.scale.setScalar(1);
			g.position.y = 0;
			shade(modelReady.current ? 1 : 0);
			return;
		}
		const p = appearAt.current === null ? 0 : (now - appearAt.current - APPEAR.delay) / APPEAR.duration;
		const k = THREE.MathUtils.clamp(p, 0, 1);
		g.scale.setScalar(p <= 0 ? 0.001 : Math.max(0.001, easeOutBack(k)));
		g.position.y = MILO_HEIGHT * APPEAR.hop * Math.sin(Math.PI * k);
		shade(k);
	});

	return (
		<>
			{/* (rangée à sa place dans le fichier : elle ne fait que monter) */}
			<group ref={riser} visible={false}>
				{block && <primitive object={block} />}
			</group>

			<group ref={top} position={[x, 0, 0]} visible={reduceMotion}>
				{entry && !reduceMotion && <PoofSmoke start={poofStart} height={MILO_HEIGHT} />}
				{entry && (
					<group ref={pop}>
						<mesh
							visible={false}
							position={[0, MILO_BOX / 2, 0]}
							onClick={(e) => {
								e.stopPropagation();
								if (!focused) play();
								onSelect();
							}}
							onPointerOver={(e) => {
								e.stopPropagation();
								hovered.current = true;
								document.body.style.cursor = "pointer";
							}}
							onPointerOut={() => {
								hovered.current = false;
								document.body.style.cursor = "";
							}}
						>
							<cylinderGeometry args={[HIT_RADIUS, HIT_RADIUS, MILO_BOX, 12]} />
						</mesh>
						<group scale={MILO_SCALE}>
							{canLoad && (
								<Suspense fallback={null}>
									<MiloModel
										equippedMeshNames={entry.equipped_meshes}
										state="waiting"
										dance={dance}
										facing={step.facing}
										focusY={-DUEL_MILO_FIT_HEIGHT / 2}
										onReady={handleReady}
										gaze={false}
										idleClip={step.idle}
										idlePhase={step.phase}
										hold={step.place === 1 ? FIRST_PLACE_HOLD : undefined}
										fixedOutfit
									/>
								</Suspense>
							)}
						</group>
					</group>
				)}
				{entry && step.place === 1 && (
					<Sparkles count={30} scale={[2, 2.4, 1.4]} position={[0, 1.1, 0]} size={5} speed={0.35} color={PALETTE.pompon} />
				)}
				<Html
					position={[0, entry ? MILO_HEIGHT + 0.22 : 0.4, 0]}
					center
					zIndexRange={[20, 0]}
					style={{ pointerEvents: "none", opacity: focusActive || !risen ? 0 : 1, transition: "opacity 0.3s ease" }}
				>
					{entry && league ? (
						<div className={`lb-plate lb-plate--${step.place}${entry.is_me ? " is-me" : ""}`}>
							{step.place === 1 && (
								<span className="lb-plate__crown" aria-hidden="true">
									👑
								</span>
							)}
							<b className="lb-plate__name">{displayName(entry, scope)}</b>
							<span className="lb-plate__elo">
								<img src={rankImage(league)} alt="" draggable={false} />
								{entry.elo.toLocaleString("fr-FR")} Elo
							</span>
						</div>
					) : (
						<div className="lb-plate lb-plate--free">Place libre</div>
					)}
				</Html>
			</group>
		</>
	);
};

/// Mise en avant d'un Milo (clic) : la caméra le cadre en grand, à gauche de
/// l'écran (la fiche du joueur s'affiche à droite) ; en haut sur un écran
/// étroit (la fiche est alors en bas). Hauteur cadrée, en tailles de Milo.
const FOCUS_FRAME = 1.4;

function focusPose(place: PodiumPlace, aspect: number, pos: THREE.Vector3, look: THREE.Vector3) {
	const { x, height } = STEP_SPOTS[place];
	const tan = Math.tan((CAMERA_FOV * Math.PI) / 360);
	const box = MILO_BOX;
	const center = new THREE.Vector3(x, STAGE_TOP + height + box * 0.5, 0);
	if (!isNarrow(aspect)) {
		const distance = (box * FOCUS_FRAME) / 2 / tan;
		/// Milo vers le premier quart de la largeur
		look.copy(center).add(new THREE.Vector3(2 * distance * tan * aspect * 0.23, 0, 0));
		pos.copy(look).add(new THREE.Vector3(0, 0.45, distance));
	} else {
		/// Écran en hauteur : la fiche prend le bas (52 % au plus) ; Milo tient
		/// dans la bande du haut, centré vers 23 % de la hauteur
		const view = Math.max(box / 0.42, (box * 0.75) / aspect);
		const distance = view / 2 / tan;
		look.copy(center).add(new THREE.Vector3(0, -view * 0.27, 0));
		pos.copy(look).add(new THREE.Vector3(0, 0.3, distance));
	}
}

/// Caméra : arrivée en travelling, puis fixe ; glisse vers un Milo mis en avant
const CameraRig: React.FC<{ reduceMotion: boolean; focus: PodiumPlace | null }> = ({ reduceMotion, focus }) => {
	const { camera, size } = useThree();
	const elapsed = useRef(reduceMotion ? INTRO_SECONDS : 0);
	const goal = useMemo(() => {
		const tan = Math.tan((CAMERA_FOV * Math.PI) / 360);
		const aspect = size.width / Math.max(size.height, 1);
		const fitScene = HALF_WIDTH_SCENE / (tan * aspect);
		const fitPodium = HALF_WIDTH_PODIUM / (tan * aspect);
		/// Écran étroit : on sacrifie les bords du décor plutôt que la taille des Milo
		const distance = Math.max(HALF_HEIGHT / tan, Math.min(fitScene, Math.max(fitPodium, 13)));
		/// Écran en hauteur : on vise plus haut pour que le podium passe sous les cartes du titre
		const lookY = LOOK_AT_Y + (isNarrow(aspect) ? 1.1 : 0);
		return { distance, lookY, y: lookY + distance * 0.14 };
	}, [size]);
	const rig = useMemo(
		() => ({
			amount: 0,
			started: false,
			pos: new THREE.Vector3(),
			look: new THREE.Vector3(),
			goalPos: new THREE.Vector3(),
			goalLook: new THREE.Vector3(),
			basePos: new THREE.Vector3(),
			baseLook: new THREE.Vector3(),
			outPos: new THREE.Vector3(),
			outLook: new THREE.Vector3(),
		}),
		[],
	);

	useFrame((_, delta) => {
		const dt = Math.min(delta, 0.1);
		elapsed.current = Math.min(elapsed.current + dt, INTRO_SECONDS);
		const k = 1 - Math.pow(1 - elapsed.current / INTRO_SECONDS, 3);
		const distance = goal.distance * (1 + INTRO.further * (1 - k));
		rig.basePos.set(0, goal.y + (1 - k) * INTRO.higher, distance);
		rig.baseLook.set(0, goal.lookY, 0);

		/// Pose visée, amortie : passer d'un Milo à l'autre glisse au lieu de sauter
		if (focus) {
			focusPose(focus, size.width / Math.max(size.height, 1), rig.goalPos, rig.goalLook);
			if (!rig.started || reduceMotion) {
				rig.pos.copy(rig.goalPos);
				rig.look.copy(rig.goalLook);
				rig.started = true;
			} else {
				const f = 1 - Math.exp(-5 * dt);
				rig.pos.lerp(rig.goalPos, f);
				rig.look.lerp(rig.goalLook, f);
			}
		}
		const target = focus ? 1 : 0;
		rig.amount = reduceMotion ? target : rig.amount + (target - rig.amount) * (1 - Math.exp(-4 * dt));
		if (!focus && rig.amount < 0.001) {
			rig.amount = 0;
			rig.started = false;
		}
		const e = rig.amount * rig.amount * (3 - 2 * rig.amount);
		rig.outPos.lerpVectors(rig.basePos, rig.pos, e);
		rig.outLook.lerpVectors(rig.baseLook, rig.look, e);
		camera.position.copy(rig.outPos);
		camera.lookAt(rig.outLook);
	});
	return null;
};

/// Prépare le décor avant de l'afficher : jusque-là, le ciel de la page reste
/// visible, et l'écran ne se fige pas
const DecorWarmup: React.FC<{ onReady: () => void }> = ({ onReady }) => {
	const { gl, camera, scene } = useThree();
	useEffect(() => {
		/// (three.js relit sinon le journal de chaque shader, ce qui bloque la page)
		gl.debug.checkShaderErrors = false;
		let cancelled = false;
		const done = () => {
			if (!cancelled) onReady();
		};
		/// (parties masquées comprises : la fumée et les confettis arrivent juste après)
		warmUp({ gl, objects: drawablesIn(scene, { hidden: true }), camera, scene, cancelled: () => cancelled }).then(done, done);
		return () => {
			cancelled = true;
		};
	}, [gl, camera, scene, onReady]);
	return null;
};

/// Les trois premiers ont droit à leur pluie de confettis à l'arrivée
const ConfettiDirector: React.FC<{ burst: number; snowy: boolean; reduceMotion: boolean; onStart: () => void }> = ({
	burst,
	snowy,
	reduceMotion,
	onStart,
}) => {
	const elapsed = useRef(0);
	const started = useRef(false);
	useFrame((_, delta) => {
		if (started.current || reduceMotion) return;
		elapsed.current += Math.min(delta, 0.1);
		if (elapsed.current >= CONFETTI_AT) {
			started.current = true;
			onStart();
		}
	});
	return reduceMotion ? null : <Confetti burst={burst} snowy={snowy} />;
};

/// Dès que la page demande cette scène : le décor du moment part en même temps
/// que les noms des joueurs, il n'y a plus à l'attendre ensuite
preloadPodium(resolveLeaderboardTheme(), nightNow());

/// Lumière d'appoint : à droite le jour ; la nuit, c'est le projecteur de la
/// fête, côté public, un peu à gauche (le même que dans Blender)
const FILL_DAY = new THREE.Vector3(6, 3, 6);
const FILL_NIGHT = new THREE.Vector3(-1.2, 6.2, 8.5);

/// Lumières des Milo : le décor porte déjà la sienne, calculée dans Blender.
/// Le même soleil que lui, chaud le jour, clair de lune bleuté la nuit.
const MiloLights: React.FC<{ night: number; snowy: boolean }> = ({ night, snowy }) => {
	const tint = (day: string, dark: string) => new THREE.Color(day).lerp(new THREE.Color(dark), night);
	const fill = FILL_DAY.clone().lerp(FILL_NIGHT, night);
	return (
		<>
			<ambientLight intensity={0.55 - night * 0.15} color="#FFF4E6" />
			{/* Ce que le sol renvoie sous leur menton : le blanc de la neige, ou le bois de l'estrade */}
			<hemisphereLight
				args={[tint("#DCEBFF", "#5F70C8"), tint(snowy ? "#C9D6EA" : "#B08A5E", snowy ? "#33407A" : "#3A2F3F"), 1.1 - night * 0.25]}
			/>
			<directionalLight position={SUN_DIRECTION} intensity={2.6 - night * 1.8} color={tint("#FFF1D6", "#A8BEFF")} />
			<directionalLight position={fill} intensity={0.45 + night * 1.35} color={tint("#FFD7B5", "#FFD9AC")} />
		</>
	);
};

/// La scène ne tourne que lorsqu'elle est à l'écran (rien à calculer pendant
/// qu'on lit la suite du classement)
function useOnScreen(target: React.RefObject<HTMLElement | null>) {
	const [onScreen, setOnScreen] = useState(true);
	useEffect(() => {
		const el = target.current;
		if (!el) return;
		const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting));
		observer.observe(el);
		return () => observer.disconnect();
	}, [target]);
	return onScreen;
}

/// Finesse de l'image (points par pixel, au plus) : un cran plus bas chaque fois
/// que la machine n'arrive pas à suivre, pour que la scène reste fluide partout
/// (mesuré une fois l'arrivée des Milo passée, qui charge forcément). Le dernier
/// cran est réservé aux ordinateurs : trop flou sur l'écran serré d'un téléphone
const SHARPNESS = [1.5, 1, 0.75];
const PERF_WATCH_AFTER_MS = 6000;
/// Pendant l'arrivée du podium, les portraits de la page attendent (au plus ce délai)
const ARRIVAL_MS = 4000;

interface CeremonyProps {
	top: RankingEntry[];
	scope: RankingScope;
	season: LeaderboardTheme;
	night: number;
	reduceMotion: boolean;
	burst: number;
	onCheer: () => void;
	/// Tour de chargement des Milo ; absent tant que le décor n'est pas affiché
	turns: TurnQueue | null;
	onReady: () => void;
	focus: PodiumPlace | null;
	onFocus: (place: PodiumPlace | null) => void;
}

/// Le décor et le podium ; rien ne s'affiche tant que leurs fichiers n'ont pas
/// fini d'arriver (le ciel de la page reste visible)
const Ceremony: React.FC<CeremonyProps> = ({
	top,
	scope,
	season,
	night,
	reduceMotion,
	burst,
	onCheer,
	turns,
	onReady,
	focus,
	onFocus,
}) => {
	const animate = !reduceMotion;
	const snowy = season === "noel";
	const narrow = useThree(({ size }) => isNarrow(size.width / Math.max(size.height, 1)));
	const model = usePodiumModel(season, night, narrow, animate);
	return (
		<>
			<PodiumDecor
				model={model}
				night={night}
				animate={animate}
				snowy={snowy}
				narrow={narrow}
				subtitle={scope === "global" ? "de Milo" : "des amis"}
			/>
			{STEPS.map((step) => (
				<PodiumStep
					key={top[step.place - 1]?.user_id ?? `libre-${step.place}`}
					step={step}
					entry={top[step.place - 1]}
					scope={scope}
					block={model.step(step.place)}
					uniforms={model.uniforms}
					reduceMotion={reduceMotion}
					turns={turns}
					focusActive={focus !== null}
					focused={focus === step.place}
					onSelect={() => onFocus(step.place)}
				/>
			))}
			<ConfettiDirector burst={burst} snowy={snowy} reduceMotion={reduceMotion} onStart={onCheer} />
			<DecorWarmup onReady={onReady} />
		</>
	);
};

/** Un fichier de la scène introuvable (réseau coupé…) ne doit pas emporter la
 *  page : le podium à plat prend sa place */
class PodiumBoundary extends React.Component<
	{ fallback: React.ReactNode; onFailed: () => void; children: React.ReactNode },
	{ failed: boolean }
> {
	state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	componentDidCatch(error: unknown) {
		console.warn("[classement] scène 3D indisponible", error);
		this.props.onFailed();
	}
	render() {
		return this.state.failed ? this.props.fallback : this.props.children;
	}
}

interface Podium3DProps {
	/// Les trois premiers du classement (1 à 3 entrées), dans l'ordre
	top: RankingEntry[];
	scope: RankingScope;
	reduceMotion: boolean;
	/// Affiché si WebGL est indisponible, ou si la scène ne peut pas se charger
	fallback: React.ReactNode;
	/// Milo mis en avant (clic), ou null
	focus: PodiumPlace | null;
	onFocus: (place: PodiumPlace | null) => void;
}

const Podium3D: React.FC<Podium3DProps> = ({ top, scope, reduceMotion, fallback, focus, onFocus }) => {
	const [burst, setBurst] = useState(0);
	const cheer = useCallback(() => setBurst((b) => b + 1), []);
	/// Nouveau podium (passage amis ↔ global) : nouvelle pluie de confettis
	const topKey = top.map((entry) => entry.user_id).join();
	const firstTop = useRef(topKey);
	useEffect(() => {
		if (topKey !== firstTop.current && !reduceMotion) cheer();
	}, [topKey, cheer, reduceMotion]);
	/// Décorée pour Noël (du 1er décembre au 6 janvier, cf. leaderboardTheme) :
	/// fixé pour la visite
	const [season] = useState(resolveLeaderboardTheme);
	const [night, setNight] = useState(nightNow);
	useEffect(() => {
		const id = window.setInterval(() => setNight(nightNow()), 5 * 60_000);
		return () => window.clearInterval(id);
	}, []);
	const wrapper = useRef<HTMLDivElement>(null);
	const onScreen = useOnScreen(wrapper);
	/// Arrivée par étapes : le décor, puis les Milo un par un
	const [turnQueue] = useState(createTurnQueue);
	const [decorReady, setDecorReady] = useState(false);
	const showDecor = useCallback(() => setDecorReady(true), []);
	const [failed, setFailed] = useState(false);
	const giveUp = useCallback(() => {
		setFailed(true);
		forgetPodium(season, night);
	}, [season, night]);
	useEffect(() => {
		const release = holdBackgroundWork(ARRIVAL_MS);
		turnQueue.onceDone(release);
		return release;
	}, [turnQueue]);
	const [relief, setRelief] = useState(0);
	const [lastRelief] = useState(() => (lightDevice() ? 1 : SHARPNESS.length - 1));
	const easeOff = useCallback(() => setRelief((step) => Math.min(step + 1, lastRelief)), [lastRelief]);
	const [watchPerf, setWatchPerf] = useState(false);
	useEffect(() => {
		const id = window.setTimeout(() => setWatchPerf(true), PERF_WATCH_AFTER_MS);
		return () => window.clearTimeout(id);
	}, []);

	return (
		<div ref={wrapper} className={`lb-scene3d${decorReady ? " is-ready" : ""}`} aria-hidden="true">
			<PodiumBoundary fallback={fallback} onFailed={giveUp}>
				<Canvas
					fallback={fallback}
					frameloop={onScreen && decorReady ? "always" : "never"}
					/* (la scène occupe tout l'écran : résolution plafonnée pour rester fluide) */
					dpr={[1, SHARPNESS[relief]]}
					camera={{ position: [0, 4, 16], fov: CAMERA_FOV }}
					/* (le ciel du décor remplit la toile : opaque, elle coûte moins cher à afficher) */
					gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
					/* (clic dans le vide : on quitte la mise en avant) */
					onPointerMissed={() => onFocus(null)}
				>
					{watchPerf && relief < lastRelief && <PerformanceMonitor onDecline={easeOff} />}
					<MiloLights night={night} snowy={season === "noel"} />
					<CameraRig reduceMotion={reduceMotion} focus={focus} />
					<Suspense fallback={null}>
						<Ceremony
							top={top}
							scope={scope}
							season={season}
							night={night}
							reduceMotion={reduceMotion}
							burst={burst}
							onCheer={cheer}
							turns={decorReady ? turnQueue : null}
							onReady={showDecor}
							focus={focus}
							onFocus={onFocus}
						/>
					</Suspense>
				</Canvas>
			</PodiumBoundary>
			{/* (connexion lente : le mot n'apparaît que si le décor se fait attendre) */}
			{!decorReady && !failed && <p className="lb-state lb-state--late">Milo installe le podium…</p>}
		</div>
	);
};

export default Podium3D;
