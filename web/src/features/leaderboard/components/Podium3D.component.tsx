import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, RoundedBox, Sparkles } from "@react-three/drei";
import * as THREE from "three";
import Canvas from "@shared/components/SafeCanvas.component";
import { DuelMiloLights, MiloModel, type DuelDance } from "@features/duels/components/DuelMilo3D.component";
import { DUEL_MILO_FIT_HEIGHT } from "@features/duels/utils/duelMiloFrame";
import { FIRST_PLACE_CLIP, FIRST_PLACE_LOOP, TROPHY_MESH_NAME } from "@features/my-milo/utils/miloModel";
import { PoofSmoke } from "@features/my-milo/components/MiloPoof.component";
import { POOF_TIMING } from "@features/my-milo/utils/miloPoof";
import { rankById, rankImage } from "@features/duels/components/lobby/duelRanks";
import { displayName, type RankingEntry, type RankingScope } from "@features/leaderboard/store/leaderboard.model";
import {
	Backdrop,
	Balloons,
	Bunting,
	Bushes,
	Confetti,
	Easel,
	PALETTE,
	Pole,
	STAGE,
	Stage,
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
	onCheer: () => void;
}

/// Apparition d'un Milo : un pouf de fumée éclate sur sa marche, et Milo en
/// jaillit en grandissant avec un rebond et un petit saut (au lieu d'être
/// affiché d'un coup)
const APPEAR = { delay: 0.1, duration: 0.55, hop: 0.14, smokeFor: 1.4 };

const PodiumStep: React.FC<PodiumStepProps> = ({ step, entry, scope, reduceMotion, onCheer }) => {
	const block = useRef<THREE.Group>(null);
	const top = useRef<THREE.Group>(null);
	const pop = useRef<THREE.Group>(null);
	/// Milo est chargé (shaders prêts) : il peut apparaître
	const modelReady = useRef(false);
	/// Instant (horloge du canvas) où il apparaît, et départ du nuage
	const appearAt = useRef<number | null>(null);
	const poofStart = useRef<number | null>(null);
	const elapsed = useRef(reduceMotion ? 10 : 0);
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
						<group
							scale={MILO_SCALE}
							onClick={(e) => {
								e.stopPropagation();
								play();
								onCheer();
							}}
							onPointerOver={() => {
								document.body.style.cursor = "pointer";
							}}
							onPointerOut={() => {
								document.body.style.cursor = "";
							}}
						>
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
								/>
							</Suspense>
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
					style={{ pointerEvents: "none" }}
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

/// Caméra : arrivée en travelling, puis fixe
const CameraRig: React.FC<{ reduceMotion: boolean }> = ({ reduceMotion }) => {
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

	useFrame((_, delta) => {
		elapsed.current = Math.min(elapsed.current + Math.min(delta, 0.1), INTRO_SECONDS);
		const k = 1 - Math.pow(1 - elapsed.current / INTRO_SECONDS, 3);
		const distance = goal.distance * (1.45 - 0.45 * k);
		const y = goal.y + (1 - k) * 2.2;
		camera.position.set(0, y, distance);
		camera.lookAt(0, goal.lookY, 0);
	});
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

interface Podium3DProps {
	/// Les trois premiers du classement (1 à 3 entrées), dans l'ordre
	top: RankingEntry[];
	scope: RankingScope;
	reduceMotion: boolean;
	/// Affiché si WebGL est indisponible
	fallback: React.ReactNode;
}

const Podium3D: React.FC<Podium3DProps> = ({ top, scope, reduceMotion, fallback }) => {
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

	return (
		<div className="lb-scene3d" aria-hidden="true">
			<Canvas
				fallback={fallback}
				/* (la scène occupe tout l'écran : résolution plafonnée pour rester fluide) */
				dpr={[1, 1.5]}
				camera={{ position: [0, 4, 16], fov: CAMERA_FOV }}
				gl={{ antialias: true, powerPreference: "high-performance" }}
			>
				<DuelMiloLights />
				<directionalLight position={[-5, 8, 6]} intensity={0.9} color="#FFF3D6" />
				<CameraRig reduceMotion={reduceMotion} />
				<Suspense fallback={null}>
					<Backdrop animate={animate} />
				</Suspense>
				<Stage />
				<Bushes spots={BUSHES} />
				{/* (remontée au changement de vue : la texture est dessinée une fois ; assez
				    près du podium pour rester entier quand la scène est en plein écran) */}
				<Easel key={scope} position={[-3.72, STAGE_TOP, -0.4]} rotationY={0.42} subtitle={scope === "global" ? "de Milo" : "des amis"} />
				<Balloons anchor={[-3.05, STAGE_TOP, -1.25]} balloons={LEFT_BALLOONS} animate={animate} />
				<Balloons anchor={[3.75, STAGE_TOP, 0.6]} balloons={RIGHT_BALLOONS} animate={animate} />
				<Pole position={[-POLE_X, STAGE_TOP, POLE_Z]} height={POLE_HEIGHT} />
				<Pole position={[POLE_X, STAGE_TOP, POLE_Z]} height={POLE_HEIGHT} />
				<Bunting from={[-POLE_X, ropeTop, POLE_Z]} to={[POLE_X, ropeTop, POLE_Z]} sag={0.75} seed={3} animate={animate} />
				<Bunting from={[-POLE_X, ropeTop - 0.35, POLE_Z]} to={[POLE_X, ropeTop - 0.35, POLE_Z]} sag={1.25} seed={8} animate={animate} />
				{STEPS.map((step) => (
					<PodiumStep
						key={top[step.place - 1]?.user_id ?? `libre-${step.place}`}
						step={step}
						entry={top[step.place - 1]}
						scope={scope}
						reduceMotion={reduceMotion}
						onCheer={cheer}
					/>
				))}
				<ConfettiDirector burst={burst} reduceMotion={reduceMotion} onStart={cheer} />
			</Canvas>
		</div>
	);
};

export default Podium3D;
