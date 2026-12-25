import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, PerformanceMonitor, RoundedBox, Sparkles } from "@react-three/drei";
import * as THREE from "three";
import Canvas from "@shared/components/SafeCanvas.component";
import { MiloModel, type DuelDance } from "@features/duels/components/DuelMilo3D.component";
import { nightMixAt } from "@features/milo-scene/hooks/useDayNight";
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
import { LEADERBOARD_CHRISTMAS, resolveLeaderboardTheme } from "@features/leaderboard/utils/leaderboardTheme";
import { Snowfall, Snowman, type SnowArea, type SnowmanSpot } from "@features/home/components/miloSchool/miloSchool.seasons";
import { ChristmasTree, LightString } from "@features/leaderboard/components/podiumChristmas";
import {
	Backdrop,
	Balloons,
	Bunting,
	Bushes,
	Confetti,
	Easel,
	Forest,
	PALETTE,
	Pole,
	STAGE,
	Stage,
	StageSpots,
	type SpotSpec,
} from "@features/leaderboard/components/podiumDecor";

/// Remise des prix dans la cour de l'école : les trois premiers sur le
/// podium, au milieu de l'estrade décorée. Une seule scène (un seul contexte
/// WebGL pour les trois Milo et tout le décor).

interface Step {
	place: 1 | 2 | 3;
	x: number;
	height: number;
	color: string;
	edge: string;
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
	{ place: 1, x: 0, height: 1.3, color: "#FCB218", edge: "#C98A00", delay: 0.75, facing: "front", clip: FIRST_PLACE_CLIP, idle: "Idle", phase: 0 },
	{ place: 2, x: -1.75, height: 0.88, color: "#C9D3E2", edge: "#6E7F98", delay: 0.5, facing: "right", clip: "Hello", idle: "Idle2", phase: 0.35 },
	{ place: 3, x: 1.75, height: 0.58, color: "#E08A4C", edge: "#9A5221", delay: 0.3, facing: "left", clip: "Hello", idle: "Idle3", phase: 0.7 },
];
/// Le 1er reçoit son trophée, puis le garde fièrement (boucle de fin du clip)
const FIRST_PLACE_HOLD = {
	clip: FIRST_PLACE_CLIP,
	loopStart: FIRST_PLACE_LOOP.start,
	loopEnd: FIRST_PLACE_LOOP.end,
	mesh: TROPHY_MESH_NAME,
};
const STEP_WIDTH = 1.6;
const STEP_DEPTH = 1.35;
const STAGE_TOP = STAGE.height;
const MILO_SCALE = 0.74;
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

/// Hauteur du sol sous un point : pour que les confettis se posent au bon endroit
function floorAt(x: number, z: number) {
	for (const step of STEPS) {
		if (Math.abs(x - step.x) < STEP_WIDTH / 2 && Math.abs(z) < STEP_DEPTH / 2) return STAGE_TOP + step.height;
	}
	if (Math.abs(x) < STAGE.width / 2 && Math.abs(z) < STAGE.depth / 2) return STAGE_TOP;
	return 0;
}

/// Chiffre peint sur la face avant d'une marche (police de titre de la charte)
function useNumberTexture(place: number, edge: string) {
	const texture = useMemo(() => {
		const canvas = document.createElement("canvas");
		canvas.width = 256;
		canvas.height = 256;
		const tex = new THREE.CanvasTexture(canvas);
		tex.colorSpace = THREE.SRGBColorSpace;
		tex.anisotropy = 4;
		return tex;
	}, []);

	useEffect(() => {
		let cancelled = false;
		const draw = () => {
			if (cancelled) return;
			const ctx = (texture.image as HTMLCanvasElement).getContext("2d");
			if (!ctx) return;
			ctx.clearRect(0, 0, 256, 256);
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.font = '200px "Luckiest Guy", "Fredoka", sans-serif';
			ctx.fillStyle = edge;
			ctx.fillText(String(place), 128, 150);
			ctx.fillStyle = "#FFFFFF";
			ctx.fillText(String(place), 128, 140);
			texture.needsUpdate = true;
		};
		draw();
		document.fonts?.load('200px "Luckiest Guy"').then(draw, () => undefined);
		return () => {
			cancelled = true;
		};
	}, [texture, place, edge]);

	useEffect(() => () => texture.dispose(), [texture]);
	return texture;
}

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

const PodiumStep: React.FC<PodiumStepProps> = ({ step, entry, scope, reduceMotion, turns, focusActive, focused, onSelect }) => {
	const block = useRef<THREE.Group>(null);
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
	const numberTexture = useNumberTexture(step.place, step.edge);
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
		const grow = t === 0 ? 0.001 : Math.max(0.001, easeOutBack(t));
		if (block.current) block.current.scale.y = grow;
		if (top.current) {
			top.current.position.y = STAGE_TOP + step.height * grow;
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
		if (!g) return;
		if (reduceMotion) {
			g.scale.setScalar(1);
			g.position.y = 0;
			return;
		}
		const p = appearAt.current === null ? 0 : (now - appearAt.current - APPEAR.delay) / APPEAR.duration;
		const k = THREE.MathUtils.clamp(p, 0, 1);
		g.scale.setScalar(p <= 0 ? 0.001 : Math.max(0.001, easeOutBack(k)));
		g.position.y = MILO_HEIGHT * APPEAR.hop * Math.sin(Math.PI * k);
	});

	return (
		<group position={[step.x, 0, 0]}>
			<group ref={block} position={[0, STAGE_TOP, 0]}>
				<RoundedBox args={[STEP_WIDTH, step.height, STEP_DEPTH]} radius={0.08} smoothness={4} position={[0, step.height / 2, 0]}>
					<meshStandardMaterial color={step.color} roughness={0.45} metalness={step.place === 1 ? 0.25 : 0.1} />
				</RoundedBox>
				<RoundedBox args={[STEP_WIDTH + 0.06, 0.09, STEP_DEPTH + 0.06]} radius={0.04} smoothness={3} position={[0, step.height - 0.02, 0]}>
					<meshStandardMaterial color={PALETTE.creme} roughness={0.6} />
				</RoundedBox>
				<mesh position={[0, Math.min(step.height * 0.47, 0.55), STEP_DEPTH / 2 + 0.006]}>
					<planeGeometry args={[0.85, 0.85]} />
					<meshBasicMaterial map={numberTexture} transparent toneMapped={false} />
				</mesh>
			</group>

			<group ref={top} visible={reduceMotion}>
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
		</group>
	);
};

export type PodiumPlace = 1 | 2 | 3;

/// Mise en avant d'un Milo (clic) : la caméra le cadre en grand, à gauche de
/// l'écran (la fiche du joueur s'affiche à droite) ; en haut sur un écran
/// étroit (la fiche est alors en bas). Hauteur cadrée, en tailles de Milo.
const FOCUS_FRAME = 1.4;

function focusPose(place: PodiumPlace, aspect: number, pos: THREE.Vector3, look: THREE.Vector3) {
	const step = STEPS.find((s) => s.place === place) ?? STEPS[0];
	const tan = Math.tan((CAMERA_FOV * Math.PI) / 360);
	const box = MILO_BOX;
	const center = new THREE.Vector3(step.x, STAGE_TOP + step.height + box * 0.5, 0);
	if (aspect >= 0.9) {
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
		const lookY = LOOK_AT_Y + (aspect < 0.9 ? 1.1 : 0);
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
		const distance = goal.distance * (1.45 - 0.45 * k);
		rig.basePos.set(0, goal.y + (1 - k) * 2.2, distance);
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

/// Ajoute ses enfants l'un après l'autre, un par image : construit d'un bloc,
/// le décor figeait l'écran
const PieceByPiece: React.FC<{ children: React.ReactNode; onDone: () => void }> = ({ children, onDone }) => {
	const pieces = React.Children.toArray(children);
	const [count, setCount] = useState(1);
	const done = count >= pieces.length;
	useEffect(() => {
		if (done) {
			onDone();
			return;
		}
		const id = requestAnimationFrame(() => setCount((shown) => shown + 1));
		return () => cancelAnimationFrame(id);
	}, [count, done, onDone]);
	return <>{pieces.slice(0, count)}</>;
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
const ConfettiDirector: React.FC<{ burst: number; reduceMotion: boolean; onStart: () => void }> = ({
	burst,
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
	return reduceMotion ? null : <Confetti burst={burst} floorAt={floorAt} />;
};

type Vec3 = [number, number, number];
/// Noël (cf. leaderboardTheme) : la neige tombe sur toute la scène, jusqu'à la caméra
const SNOW_AREA: SnowArea = { x0: -8, x1: 8, y0: 0, y1: 7.5, z0: -4, z1: 7 };
/// (caméra bien plus loin que dans la cour de l'accueil : flocons plus gros)
const SNOWFLAKE_SIZE = 0.2;
const XMAS = LEADERBOARD_CHRISTMAS.colors;
/// Bonhomme de neige sur la pelouse, à l'arrière à gauche (à côté du mât)
const SNOWMAN_SPOT: SnowmanSpot = { x: -5.7, z: -2.4, yaw: 0.5, scale: 1 };
/// Sapin décoré sur l'estrade, à droite (à la place des ballons de droite)
const TREE_SPOT: [number, number, number] = [3.62, STAGE.height, -0.3];
const LEFT_BALLOONS = [
	{ offset: [0, 2.15, 0] as Vec3, color: PALETTE.orange, phase: 0 },
	{ offset: [-0.42, 1.95, 0.1] as Vec3, color: PALETTE.pompon, phase: 1.3 },
	{ offset: [0.36, 1.85, -0.1] as Vec3, color: PALETTE.creme, phase: 2.4 },
];
const RIGHT_BALLOONS = [
	{ offset: [0, 2.2, 0] as Vec3, color: PALETTE.pompon, phase: 0.6 },
	{ offset: [0.44, 1.98, 0.05] as Vec3, color: PALETTE.orange, phase: 1.9 },
	{ offset: [-0.38, 1.88, -0.08] as Vec3, color: PALETTE.ciel, phase: 3.1 },
	{ offset: [0.1, 1.7, 0.25] as Vec3, color: PALETTE.creme, phase: 4.2 },
];
const BUSHES: Vec3[] = [
	[-5.4, 1.4, 0.62],
	[5.5, 1.2, 0.7],
	[-6.6, -0.6, 0.8],
	[6.8, -0.4, 0.75],
];
const POLE_HEIGHT = 3.9;
const POLE_X = 4.6;
const POLE_Z = -1.5;
/// Lisière de la forêt, derrière l'estrade
const FOREST_BUSHES: Vec3[] = [
	[-9.6, -3.9, 0.85],
	[-7.4, -3.4, 0.7],
	[-5.6, -3.7, 0.6],
	[-2.6, -3.5, 0.55],
	[0.2, -3.8, 0.6],
	[2.9, -3.4, 0.55],
	[5.7, -3.6, 0.65],
	[7.8, -3.3, 0.75],
	[9.9, -3.9, 0.85],
];
/// Projecteurs : en haut des mâts et au sol devant l'estrade, sur les Milo
const SPOTS: SpotSpec[] = [
	/// (en hauteur, derrière les Milo : lumière de contour, douce)
	{ position: [-POLE_X + 0.05, STAGE_TOP + POLE_HEIGHT - 0.6, POLE_Z + 0.3], target: [0.4, STAGE_TOP + 1.3, 0.3], intensity: 20, beam: true },
	{ position: [POLE_X - 0.05, STAGE_TOP + POLE_HEIGHT - 0.6, POLE_Z + 0.3], target: [-0.4, STAGE_TOP + 1.3, 0.3], intensity: 20, beam: true },
	/// (au sol : visent haut et éclairent peu, sinon l'éclairage par en dessous durcit les visages)
	{ position: [-3.0, STAGE_TOP + 0.1, 1.55], target: [-0.6, STAGE_TOP + 2.4, -0.2], intensity: 8, beam: false, size: 0.55 },
	{ position: [3.0, STAGE_TOP + 0.1, 1.55], target: [0.6, STAGE_TOP + 2.4, -0.2], intensity: 8, beam: false, size: 0.55 },
];

/// Jour ou nuit selon l'heure de l'appareil, comme l'accueil (0 jour, 1 nuit).
/// ?ciel=nuit ou ?ciel=jour dans l'adresse pour le forcer (tests).
function nightNow() {
	const forced = new URLSearchParams(window.location.search).get("ciel");
	if (forced === "nuit") return 1;
	if (forced === "jour") return 0;
	return nightMixAt(new Date());
}

const FrontWash: React.FC<{ on: number }> = ({ on }) => {
	const light = useRef<THREE.SpotLight>(null);
	useEffect(() => {
		if (!light.current) return;
		light.current.target.position.set(0, STAGE_TOP + 1.9, 0);
		light.current.target.updateMatrixWorld();
	}, []);
	return (
		<spotLight
			ref={light}
			position={[0.4, 6.5, 10]}
			intensity={60 * on}
			angle={0.27}
			penumbra={0.8}
			distance={22}
			decay={1.4}
			color="#FFE1BA"
		/>
	);
};

/// Lumières de la scène : soleil chaud le jour, clair de lune bleuté la nuit
/// (les projecteurs prennent alors le relais sur le podium)
const PodiumLights: React.FC<{ night: number }> = ({ night }) => {
	const k = THREE.MathUtils.clamp(night, 0, 1);
	const mix = (a: number, b: number) => a + (b - a) * k;
	const tint = (day: string, nightColor: string) => new THREE.Color(day).lerp(new THREE.Color(nightColor), k);
	const wash = THREE.MathUtils.smoothstep(k, 0.3, 0.8);
	return (
		<>
			<ambientLight intensity={mix(1.5, 0.55)} color={tint("#fff1e2", "#8796D8")} />
			<hemisphereLight args={[tint("#ffffff", "#6C7DC4"), tint("#c4693a", "#2A2F55"), mix(0.7, 0.35)]} />
			<directionalLight position={[3, 5, 4]} intensity={mix(2.2, 0.35)} color={tint("#fffaf3", "#B8C6FF")} />
			<directionalLight position={[-4, 2, 2]} intensity={mix(0.7, 0.12)} color={tint("#ffd9b8", "#9AA8E8")} />
			<directionalLight position={[-5, 8, 6]} intensity={mix(0.9, 0.15)} color={tint("#FFF3D6", "#AEBBFF")} />
			{/* La nuit : projecteur de face, hors champ (« côté public »), au faisceau
			    serré sur le podium seulement : les visages des Milo sont éclairés,
			    la forêt et le décor restent dans la nuit. Absent le jour, comme
			    les projecteurs (voir StageSpots) */}
			{wash > 0 && <FrontWash on={wash} />}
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

/// Résolution : 1,5× au mieux ; ramenée à 1× si l'appareil n'arrive plus à
/// suivre (mesuré une fois l'arrivée des Milo passée, qui charge forcément)
const MAX_DPR = 1.5;
const PERF_WATCH_AFTER_MS = 6000;
/// Pendant l'arrivée du podium, les portraits de la page attendent (au plus ce délai)
const ARRIVAL_MS = 4000;

interface Podium3DProps {
	/// Les trois premiers du classement (1 à 3 entrées), dans l'ordre
	top: RankingEntry[];
	scope: RankingScope;
	reduceMotion: boolean;
	/// Affiché si WebGL est indisponible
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
	const animate = !reduceMotion;
	const ropeTop = STAGE_TOP + POLE_HEIGHT - 0.05;
	/// Décorée pour Noël (du 1er décembre au 6 janvier, cf. leaderboardTheme) :
	/// fixé pour la visite
	const christmas = useMemo(() => resolveLeaderboardTheme() === "noel", []);
	const leftBalloons = useMemo(
		() => (christmas ? LEFT_BALLOONS.map((b, i) => ({ ...b, color: [XMAS[0], XMAS[3], XMAS[2]][i % 3] })) : LEFT_BALLOONS),
		[christmas],
	);
	const [night, setNight] = useState(nightNow);
	useEffect(() => {
		const id = window.setInterval(() => setNight(nightNow()), 5 * 60_000);
		return () => window.clearInterval(id);
	}, []);
	const wrapper = useRef<HTMLDivElement>(null);
	const onScreen = useOnScreen(wrapper);
	/// Arrivée par étapes : le décor, puis les Milo un par un
	const [turnQueue] = useState(createTurnQueue);
	const [decorBuilt, setDecorBuilt] = useState(false);
	const [decorReady, setDecorReady] = useState(false);
	const warmDecor = useCallback(() => setDecorBuilt(true), []);
	const showDecor = useCallback(() => setDecorReady(true), []);
	useEffect(() => {
		const release = holdBackgroundWork(ARRIVAL_MS);
		turnQueue.onceDone(release);
		return release;
	}, [turnQueue]);
	const [maxDpr, setMaxDpr] = useState(MAX_DPR);
	const [watchPerf, setWatchPerf] = useState(false);
	useEffect(() => {
		const id = window.setTimeout(() => setWatchPerf(true), PERF_WATCH_AFTER_MS);
		return () => window.clearTimeout(id);
	}, []);

	return (
		<div ref={wrapper} className="lb-scene3d" aria-hidden="true">
			<Canvas
				fallback={fallback}
				frameloop={onScreen && decorReady ? "always" : "never"}
				/* (la scène occupe tout l'écran : résolution plafonnée pour rester fluide) */
				dpr={[1, maxDpr]}
				camera={{ position: [0, 4, 16], fov: CAMERA_FOV }}
				gl={{ antialias: true, powerPreference: "high-performance" }}
				/* (clic dans le vide : on quitte la mise en avant) */
				onPointerMissed={() => onFocus(null)}
			>
				{watchPerf && (
					<PerformanceMonitor
						flipflops={3}
						onDecline={() => setMaxDpr(1)}
						onIncline={() => setMaxDpr(MAX_DPR)}
						onFallback={() => setMaxDpr(1)}
					/>
				)}
				<PodiumLights night={night} />
				<CameraRig reduceMotion={reduceMotion} focus={focus} />
				<Suspense fallback={null}>
					<Backdrop animate={animate} night={night} snowy={christmas} />
					{decorBuilt && <DecorWarmup onReady={showDecor} />}
				</Suspense>
				<PieceByPiece onDone={warmDecor}>
					<>
						<Forest snowy={christmas} />
						<Bushes spots={FOREST_BUSHES} snowy={christmas} />
						<Bushes spots={BUSHES} snowy={christmas} />
					</>
					<>
						<Stage />
						<StageSpots spots={SPOTS} night={night} />
						<Pole position={[-POLE_X, STAGE_TOP, POLE_Z]} height={POLE_HEIGHT} />
						<Pole position={[POLE_X, STAGE_TOP, POLE_Z]} height={POLE_HEIGHT} />
						{/* Noël : guirlande lumineuse en haut, fanions rouge, vert, crème et or en bas */}
						{christmas ? (
							<LightString from={[-POLE_X, ropeTop, POLE_Z]} to={[POLE_X, ropeTop, POLE_Z]} sag={0.75} night={night} animate={animate} />
						) : (
							<Bunting from={[-POLE_X, ropeTop, POLE_Z]} to={[POLE_X, ropeTop, POLE_Z]} sag={0.75} seed={3} animate={animate} />
						)}
						<Bunting
							from={[-POLE_X, ropeTop - 0.35, POLE_Z]}
							to={[POLE_X, ropeTop - 0.35, POLE_Z]}
							sag={1.25}
							seed={8}
							animate={animate}
							colors={christmas ? XMAS : undefined}
						/>
					</>
					<>
						{/* (remontée au changement de vue : la texture est dessinée une fois ; assez
						    près du podium pour rester entier quand la scène est en plein écran) */}
						<Easel key={scope} position={[-3.72, STAGE_TOP, -0.4]} rotationY={0.42} subtitle={scope === "global" ? "de Milo" : "des amis"} />
						<Balloons anchor={[-3.05, STAGE_TOP, -1.25]} balloons={leftBalloons} animate={animate} />
						{christmas ? (
							<ChristmasTree position={TREE_SPOT} night={night} animate={animate} />
						) : (
							<Balloons anchor={[3.75, STAGE_TOP, 0.6]} balloons={RIGHT_BALLOONS} animate={animate} />
						)}
						{christmas && <Snowman spot={SNOWMAN_SPOT} />}
						{christmas && animate && <Snowfall count={LEADERBOARD_CHRISTMAS.snowflakes} night={night} animate={animate} area={SNOW_AREA} size={SNOWFLAKE_SIZE} />}
					</>
					{STEPS.map((step) => (
						<PodiumStep
							key={top[step.place - 1]?.user_id ?? `libre-${step.place}`}
							step={step}
							entry={top[step.place - 1]}
							scope={scope}
							reduceMotion={reduceMotion}
							turns={decorReady ? turnQueue : null}
							focusActive={focus !== null}
							focused={focus === step.place}
							onSelect={() => onFocus(step.place)}
						/>
					))}
					<ConfettiDirector burst={burst} reduceMotion={reduceMotion} onStart={cheer} />
				</PieceByPiece>
			</Canvas>
		</div>
	);
};

export default Podium3D;
