import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import {
	grassTexture,
	lightSpillTexture,
	skyTexture,
} from "@features/home/components/miloSchool/miloSchool.textures";
import { CLASSROOM_MODEL } from "@features/milo-scene/utils/classroomAssets";
import {
	BRAKE_AT,
	DASH_AT,
	ENTRANCE_END,
	FLOOR_Y,
	LAND_AT,
	TADA_AT,
	TAKEOFF_AT,
	ease,
	sampleEntrance,
	skipEntrance,
	type Entrance,
} from "@features/milo-scene/utils/classroomEntrance";
import { classroomIris } from "@features/milo-scene/utils/classroomIris";
import { openIris } from "@shared/utils/irisTransition";

/// Mise en scène de l'entrée en classe (voir utils/classroomEntrance) : la
/// caméra qui suit Milo, et la porte du fond qui s'ouvre sur le jardin.

/* ============================================================== CAMÉRA */

/// Positions de la caméra au fil de l'entrée, sur un écran large et sur un
/// écran étroit (elle s'éloigne davantage : Milo doit tenir en largeur). Elle
/// attend face à la porte, va à la rencontre de Milo par l'allée entre les deux
/// rangs, puis recule devant lui jusqu'au bureau de l'élève : ce dernier point
/// est calculé selon l'écran (cf. `framing`).
type Point = readonly [number, number, number];
const CAMERA_KEYS: { t: number; wide: Point; tall: Point }[] = [
	{ t: 0, wide: [3.3, 1, 8.5], tall: [2.6, 1.1, 8.6] },
	{ t: DASH_AT, wide: [3.4, 0.8, 7.75], tall: [2.8, 0.9, 7.9] },
	{ t: DASH_AT + 0.5, wide: [3.5, 0.5, 6.45], tall: [2.9, 0.6, 6.7] },
	{ t: DASH_AT + 0.95, wide: [2.9, 0.5, 5.85], tall: [2.2, 0.6, 6] },
	{ t: DASH_AT + 1.4, wide: [2.02, 0.55, 5.95], tall: [1.2, 0.65, 5.95] },
	{ t: TAKEOFF_AT - 0.1, wide: [1, 0.6, 5.6], tall: [0.2, 0.7, 5.95] },
	{ t: TAKEOFF_AT + 0.45, wide: [0.1, 0.35, 5.6], tall: [-0.5, 0.5, 7.2] },
	{ t: TADA_AT, wide: [0.35, 0.1, 5.2], tall: [-0.2, 0.2, 8.4] },
];
/// Ce qu'elle regarde : la porte, puis Milo (un peu devant lui), puis le tableau
const DOOR_TARGET = new THREE.Vector3(7, -0.5, 10.75);
const LOOK = {
	/// À mi-corps, et un peu en avant de lui
	height: 1.55,
	lead: 0.35,
	/// Elle monte un peu moins que lui pendant le saut : on voit sa hauteur
	rise: 0.85,
	/// De la porte à Milo
	toMilo: [DASH_AT, DASH_AT + 0.5],
	/// Puis vers le tableau, en deux fois : il atterrit et prend la pose encore
	/// bien dans l'image (part du chemin vers le cadrage final), et la caméra
	/// finit d'aller au bureau pendant qu'il baisse les bras
	landing: { from: TAKEOFF_AT + 0.45, to: LAND_AT + 0.35, share: { wide: 0.5, tall: 0.12 } },
	settle: { from: TADA_AT + 0.2, to: ENTRANCE_END },
} as const;
/// Intro passée : la caméra file au bureau (vitesse d'amortissement, 1/s)
const SKIP_DAMPING = 14;
/// Secousse quand Milo atterrit
const SHAKE = { amplitude: 0.07, duration: 0.45 };
/// Arrivée par la porte de l'accueil : le rideau en cercle se rouvre sur la tête
/// de Milo qui passe la porte, et le suit le temps de s'agrandir
const IRIS_FOLLOW_FOR = 2.2;

/** Valeur à l'instant `t` d'une suite de points clés, sans à-coup (cubique) */
function glide(t: number, times: number[], points: THREE.Vector3[], out: THREE.Vector3) {
	const last = times.length - 1;
	if (t <= times[0]) return out.copy(points[0]);
	if (t >= times[last]) return out.copy(points[last]);
	let i = 0;
	while (t >= times[i + 1]) i++;
	const span = times[i + 1] - times[i];
	const x = (t - times[i]) / span;
	/// Vitesse en un point clé : celle qui mène du précédent au suivant (nulle aux deux bouts)
	const slope = (k: number, axis: "x" | "y" | "z") =>
		k === 0 || k === last ? 0 : (points[k + 1][axis] - points[k - 1][axis]) / (times[k + 1] - times[k - 1]);
	for (const axis of ["x", "y", "z"] as const) {
		const a = points[i][axis];
		const b = points[i + 1][axis];
		const ma = slope(i, axis) * span;
		const mb = slope(i + 1, axis) * span;
		out[axis] =
			a + ma * x + (3 * (b - a) - 2 * ma - mb) * x * x + (2 * (a - b) + ma + mb) * x * x * x;
	}
	return out;
}

export interface EntranceDirectorProps {
	entrance: Entrance;
	/** L'entrée démarre quand l'écran de chargement s'efface */
	running: boolean;
	/** Change quand l'élève passe l'intro */
	skipSignal: number;
	/** Cadrage final, face au tableau (le même que la caméra de la classe) */
	framing: (width: number, height: number, position: THREE.Vector3, look: THREE.Vector3) => void;
	/** Milo est à sa place : le tableau et l'interface apparaissent */
	onLanded: () => void;
	/** La caméra est au bureau : la caméra de la classe prend le relais */
	onDone: () => void;
}

/** Fait avancer l'entrée et place la caméra */
export const EntranceDirector: React.FC<EntranceDirectorProps> = ({
	entrance,
	running,
	skipSignal,
	framing,
	onLanded,
	onDone,
}) => {
	const { camera, size } = useThree();
	const state = useMemo(
		() => ({
			times: [...CAMERA_KEYS.map((key) => key.t), 0],
			points: [...CAMERA_KEYS.map(() => new THREE.Vector3()), new THREE.Vector3()],
			tall: new THREE.Vector3(),
			endLook: new THREE.Vector3(),
			goal: new THREE.Vector3(),
			goalLook: new THREE.Vector3(),
			miloLook: new THREE.Vector3(),
			position: new THREE.Vector3(),
			skipSeen: skipSignal,
			landed: false,
			done: false,
			irisAsked: false,
		}),
		// eslint-disable-next-line react-hooks/exhaustive-deps -- état créé une fois
		[],
	);

	useFrame((_, delta) => {
		const s = state;
		const e = entrance;
		if (skipSignal !== s.skipSeen) {
			s.skipSeen = skipSignal;
			skipEntrance(e);
		}
		const dt = Math.min(Math.max(delta, 0), 0.1);
		if (running && e.t < ENTRANCE_END) e.t = Math.min(e.t + dt, ENTRANCE_END);
		sampleEntrance(e);
		const t = e.instant ? Infinity : e.t;

		/// Cadrage final, et part d'écran étroit : 0 sur un écran large (caméra au
		/// bureau), 1 quand il faut la reculer au fond de la classe
		const end = s.points[s.points.length - 1];
		framing(size.width, size.height, end, s.endLook);
		const narrow = THREE.MathUtils.smoothstep(end.z, 5.5, 9.5);
		CAMERA_KEYS.forEach((key, i) => s.points[i].set(...key.wide).lerp(s.tall.set(...key.tall), narrow));
		s.times[s.times.length - 1] = ENTRANCE_END;
		glide(t, s.times, s.points, s.goal);

		/// La porte, puis Milo, puis le tableau
		s.miloLook.set(Math.sin(e.yaw), 0, Math.cos(e.yaw)).multiplyScalar(LOOK.lead * (1 - ease(t, BRAKE_AT, TAKEOFF_AT)));
		s.miloLook.add(e.position);
		s.miloLook.y = FLOOR_Y + LOOK.height + (e.position.y - FLOOR_Y) * LOOK.rise;
		s.goalLook.lerpVectors(DOOR_TARGET, s.miloLook, ease(t, LOOK.toMilo[0], LOOK.toMilo[1]));
		const share = THREE.MathUtils.lerp(LOOK.landing.share.wide, LOOK.landing.share.tall, narrow);
		s.goalLook.lerp(
			s.endLook,
			share * ease(t, LOOK.landing.from, LOOK.landing.to) + (1 - share) * ease(t, LOOK.settle.from, LOOK.settle.to),
		);

		/// Intro passée : elle file au bureau. Sinon elle est là où le minutage la veut.
		const blend = e.skipped ? 1 - Math.exp(-SKIP_DAMPING * dt) : 1;
		s.position.lerp(s.goal, blend);
		e.look.lerp(s.goalLook, blend);

		camera.position.copy(s.position);
		/// Milo atterrit : la classe tremble un instant
		const since = e.t - LAND_AT;
		if (!e.instant && !e.skipped && since > 0 && since < SHAKE.duration) {
			const fade = (1 - since / SHAKE.duration) ** 2;
			camera.position.x += Math.sin(since * 47) * SHAKE.amplitude * fade;
			camera.position.y += Math.sin(since * 61 + 1) * SHAKE.amplitude * 0.7 * fade;
		}
		camera.lookAt(e.look);

		/// Le rideau en cercle (s'il est fermé) se rouvre sur Milo
		if (running && !s.irisAsked) {
			s.irisAsked = true;
			openIris(() => (e.t < IRIS_FOLLOW_FOR ? (classroomIris.locate?.() ?? null) : null));
		}

		if (!s.landed && e.t >= LAND_AT) {
			s.landed = true;
			onLanded();
		}
		if (!s.done && e.t >= ENTRANCE_END) {
			s.done = true;
			onDone();
		}
	});
	return null;
};

/* ============================================================== PORTE ET JARDIN */

/// Nom du pivot ajouté à la salle (la scène du .glb est en cache : on le
/// retrouve d'une visite à l'autre)
const HINGE_NAME = "__entranceDoorHinge";
/// Battant et poignée de la porte dans classroom2.glb
const DOOR_LEAF = "Plane";
const DOOR_HANDLE = "Plane001";
/// Elle s'ouvre vers le jardin (vers l'extérieur : elle ne gêne pas Milo)
const DOOR_OPEN_ANGLE = 1.75;
/// Le jardin derrière la porte (monde) : herbe, ciel, lisière d'arbres. Il va
/// loin à droite de la porte : la caméra, de biais, y regarde pendant la course.
const DOOR_CENTER_Z = 10.6;
const GARDEN = { wallX: 7.08, farX: 17, centerZ: 17, width: 30, floorY: -2.5 };
const TREES_TEXTURE = "/classroom/exterieur/arbres.webp";
/// Part haute de l'image gardée (le bas est un fondu transparent)
const TREES_CROP = 0.7;

/** La porte du fond, qui s'ouvre sur le jardin ensoleillé (ou nocturne) */
export const ClassroomDoorway: React.FC<{ entrance: Entrance; mix: { value: number } }> = ({ entrance, mix }) => {
	const { scene } = useGLTF(CLASSROOM_MODEL);
	const treesImage = useLoader(THREE.TextureLoader, TREES_TEXTURE);
	const [textures] = useState(() => {
		const grass = grassTexture();
		grass.repeat.set(3, 5.6);
		return { grass, day: skyTexture("day"), night: skyTexture("night"), spill: lightSpillTexture() };
	});
	/// La lisière d'arbres de l'accueil, sans le fondu du bas de l'image (vu
	/// par la porte, le ciel transparaissait sous les arbres, à l'horizon). Une
	/// copie : la texture d'origine est partagée avec l'accueil.
	const trees = useMemo(() => {
		const texture = treesImage.clone();
		texture.colorSpace = THREE.SRGBColorSpace;
		texture.wrapS = THREE.RepeatWrapping;
		texture.repeat.set(1.6, TREES_CROP);
		texture.offset.set(0, 1 - TREES_CROP);
		texture.needsUpdate = true;
		return texture;
	}, [treesImage]);
	useEffect(
		() => () => {
			Object.values(textures).forEach((texture) => texture.dispose());
			trees.dispose();
		},
		[textures, trees],
	);

	const hinge = useRef<THREE.Object3D | null>(null);
	const nightSky = useRef<THREE.MeshBasicMaterial>(null);
	const grass = useRef<THREE.MeshBasicMaterial>(null);
	const treeLine = useRef<THREE.MeshBasicMaterial>(null);
	const spill = useRef<THREE.MeshBasicMaterial>(null);
	const light = useRef<THREE.PointLight>(null);
	const night = useMemo(() => ({ ground: new THREE.Color("#2E3A66"), white: new THREE.Color("#FFFFFF") }), []);

	/// Le battant et sa poignée pivotent autour de leurs gonds (côté tableau,
	/// à l'opposé de la poignée)
	useLayoutEffect(() => {
		let pivot = scene.getObjectByName(HINGE_NAME) ?? null;
		if (!pivot) {
			const leaf = scene.getObjectByName(DOOR_LEAF);
			const handle = scene.getObjectByName(DOOR_HANDLE);
			if (!leaf) return;
			scene.updateMatrixWorld(true);
			const box = new THREE.Box3().setFromObject(leaf);
			const center = box.getCenter(new THREE.Vector3());
			const handleZ = handle ? new THREE.Box3().setFromObject(handle).getCenter(new THREE.Vector3()).z : box.max.z;
			const hingePoint = new THREE.Vector3(center.x, box.min.y, handleZ > center.z ? box.min.z : box.max.z);
			pivot = new THREE.Group();
			pivot.name = HINGE_NAME;
			/// Sens d'ouverture vers le jardin (+x), selon le côté des gonds
			pivot.userData.openSign = hingePoint.z === box.min.z ? 1 : -1;
			pivot.position.copy(scene.worldToLocal(hingePoint));
			scene.add(pivot);
			scene.updateMatrixWorld(true);
			pivot.attach(leaf);
			if (handle) pivot.attach(handle);
		}
		hinge.current = pivot;
	}, [scene]);

	useFrame(() => {
		const open = THREE.MathUtils.clamp(entrance.door, -0.2, 1.2);
		if (hinge.current) hinge.current.rotation.y = DOOR_OPEN_ANGLE * open * (hinge.current.userData.openSign ?? 1);
		const n = mix.value;
		if (nightSky.current) nightSky.current.opacity = n;
		if (grass.current) grass.current.color.lerpColors(night.white, night.ground, n * 0.9);
		if (treeLine.current) treeLine.current.color.lerpColors(night.white, night.ground, n * 0.85);
		/// La lumière du jardin entre par la porte ouverte (pâle et bleutée la nuit)
		const visible = THREE.MathUtils.clamp(open, 0, 1);
		if (spill.current) spill.current.opacity = visible * THREE.MathUtils.lerp(0.55, 0.18, n);
		if (light.current) light.current.intensity = visible * THREE.MathUtils.lerp(9, 2.5, n);
	});

	const depth = GARDEN.farX - GARDEN.wallX;
	return (
		<group>
			{/* Le jardin : herbe, ciel (jour / nuit) et la lisière d'arbres de l'accueil */}
			<mesh rotation-x={-Math.PI / 2} position={[GARDEN.wallX + depth / 2, GARDEN.floorY - 0.01, GARDEN.centerZ]}>
				<planeGeometry args={[depth, GARDEN.width]} />
				<meshBasicMaterial ref={grass} map={textures.grass} toneMapped={false} />
			</mesh>
			<group position={[GARDEN.farX, 3, GARDEN.centerZ]} rotation-y={-Math.PI / 2}>
				<mesh>
					<planeGeometry args={[GARDEN.width, 14]} />
					<meshBasicMaterial map={textures.day} toneMapped={false} />
				</mesh>
				{/* Ciel de nuit, puis arbres, peints dans cet ordre par-dessus le ciel de
				    jour, sans écrire de profondeur : sinon le haut transparent de
				    l'image des arbres masquait le ciel de nuit */}
				<mesh position={[0, 0, 0.15]} renderOrder={1}>
					<planeGeometry args={[GARDEN.width, 14]} />
					<meshBasicMaterial
						ref={nightSky}
						map={textures.night}
						transparent
						opacity={0}
						depthWrite={false}
						toneMapped={false}
					/>
				</mesh>
				{/* (son pied posé sur l'herbe, à l'horizon) */}
				<mesh position={[0, GARDEN.floorY - 3 + (5 * TREES_CROP) / 2, 0.3]} renderOrder={2}>
					<planeGeometry args={[GARDEN.width, 5 * TREES_CROP]} />
					<meshBasicMaterial ref={treeLine} map={trees} transparent depthWrite={false} toneMapped={false} />
				</mesh>
			</group>
			{/* Flaque de lumière sur le parquet, devant la porte ouverte */}
			<group position={[GARDEN.wallX - 1.75, GARDEN.floorY + 0.012, DOOR_CENTER_Z]} rotation-y={-Math.PI / 2}>
				<mesh rotation-x={-Math.PI / 2}>
					<planeGeometry args={[3.2, 3.5]} />
					<meshBasicMaterial
						ref={spill}
						map={textures.spill}
						color="#FFF4DC"
						transparent
						opacity={0}
						depthWrite={false}
						blending={THREE.AdditiveBlending}
						toneMapped={false}
					/>
				</mesh>
			</group>
			{/* … et sur Milo, quand il passe la porte */}
			<pointLight
				ref={light}
				position={[GARDEN.wallX + 1, 2, DOOR_CENTER_Z + 0.6]}
				color="#FFE8C0"
				intensity={0}
				distance={7}
				decay={1.6}
			/>
		</group>
	);
};
