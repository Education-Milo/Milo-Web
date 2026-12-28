import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import * as THREE from "three";
import {
	frameStep,
	miloOnGround,
	partHandlers,
	type MiloSchoolBridge,
	type MissionsSummary,
} from "@features/home/components/miloSchool/miloSchool.bridge";
import { useHoverOutline } from "@features/home/components/miloSchool/miloSchool.outline";
import { ARRIVAL, Arrive } from "@features/home/components/miloSchool/miloSchool.arrival";
import { Snowfall } from "@features/home/components/miloSchool/miloSchool.seasons";
import { Critters, FloatingBadge, Sky } from "@features/home/components/miloSchool/miloSchool.decor";
import {
	PILL_FACE,
	classroomFloorTexture,
	glowTexture,
	letterTexture,
	missionsPillTexture,
	useOwnedTextures,
} from "@features/home/components/miloSchool/miloSchool.textures";
import { SCHOOL, boardSpot, type BoardSpot } from "@features/home/components/miloSchool/miloSchool.plan";
import { useSchoolModel, type SchoolModel } from "@features/home/components/miloSchool/miloSchool.model";
import type { HomeSeason, HomeSeasonLook } from "@features/home/utils/homeTheme";

/// Devant la salle de classe : l'école de Milo, dessinée dans Blender (formes,
/// feuillage et lumière, voir miloSchool.model). Ici, ce qui bouge et ce qui se
/// touche : la porte, la pancarte, la boîte aux lettres, les lampes, la neige.

const INSIDE = {
	day: "/classroom/exterieur/interieur_jour.webp",
	night: "/classroom/exterieur/interieur_nuit.webp",
} as const;
useLoader.preload(THREE.TextureLoader, Object.values(INSIDE));

/// Repères relevés dans Blender (coordonnées du monde)
const DOOR_HINGE = [1.3, 0, -0.085] as const;
const DOOR_OPEN_ANGLE = 1.6;
const LANTERNS = [
	[-0.33, 1.67, 0.86],
	[1.83, 1.67, 0.86],
] as const;
const PORTHOLE = [0.75, 1.84, 0.12] as const;
const WINDOWS = [
	[-1.65, 1.55, 0.25],
	[3.1, 1.55, 0.25],
] as const;
const GARDEN_LAMP = [4.7, 1.74, 1.02] as const;
const SNOWMAN = [1.3, 2.62] as const;
/// Lune et soleil : entre le pignon et le clocheton
const SKY_DISC = [3.38, 7.42] as const;
/// Boîte aux lettres, dans son repère : charnière de la porte (en bas), pied du drapeau
const MAILBOX_HINGE = [0, 1.06, 0.3] as const;
const FLAG_PIVOT = [-0.225, 1.25, 0.055] as const;

type Point = readonly [number, number, number];

/** Rapproche une valeur de sa cible, indépendamment du nombre d'images par seconde */
const approach = (value: number, target: number, speed: number, dt: number) =>
	value + (target - value) * (1 - Math.exp(-speed * dt));

/** Pose une forme (rangée en coordonnées du monde) dans un groupe placé en
 *  `at`, tourné de `yaw`, qui pivote autour de `pivot` */
const Placed: React.FC<{ object: THREE.Object3D | null; at?: Point; yaw?: number; pivot?: Point }> = ({
	object,
	at = [0, 0, 0],
	yaw = 0,
	pivot = [0, 0, 0],
}) =>
	object && (
		<group position={[-pivot[0], -pivot[1], -pivot[2]]}>
			<group rotation-y={-yaw}>
				<group position={[-at[0], -at[1], -at[2]]}>
					<primitive object={object} />
				</group>
			</group>
		</group>
	);

const Objects: React.FC<{ list: (THREE.Object3D | null)[] }> = ({ list }) =>
	list.map((object) => object && <primitive key={object.uuid} object={object} />);

/* ============================================================== LUEURS */

/** Halo doux autour d'une lampe allumée (la lumière sur les murs, elle, vient de Blender) */
const Glow: React.FC<{
	texture: THREE.Texture;
	at: Point;
	size: readonly [number, number];
	strength: number;
	color?: string;
}> = ({ texture, at, size, strength, color = "#FFB95C" }) =>
	strength > 0.01 && (
		<sprite position={[at[0], at[1], at[2]]} scale={[size[0], size[1], 1]}>
			<spriteMaterial
				map={texture}
				color={color}
				transparent
				opacity={strength}
				depthWrite={false}
				blending={THREE.AdditiveBlending}
				toneMapped={false}
			/>
		</sprite>
	);

const HouseGlows: React.FC<{ night: number }> = ({ night }) => {
	const t = useOwnedTextures(() => ({ glow: glowTexture() }));
	return (
		<group>
			{LANTERNS.map((at) => (
				<Glow key={at[0]} texture={t.glow} at={at} size={[1.5, 1.5]} strength={night * 0.5} />
			))}
			{WINDOWS.map((at) => (
				<Glow key={at[0]} texture={t.glow} at={at} size={[3, 2.5]} strength={night * 0.22} color="#FFC46A" />
			))}
			<Glow texture={t.glow} at={PORTHOLE} size={[1.1, 1.1]} strength={night * 0.32} />
		</group>
	);
};

const GardenLamp: React.FC<{ school: SchoolModel; night: number }> = ({ school, night }) => {
	const t = useOwnedTextures(() => ({ glow: glowTexture() }));
	return (
		<group>
			<Objects list={[school.solid("lampe")]} />
			<Glow texture={t.glow} at={GARDEN_LAMP} size={[1.5, 1.5]} strength={night * 0.5} />
		</group>
	);
};

/* ============================================================== GUIRLANDE */

const BULB_COLORS = ["#FF4D4D", "#FFC93D", "#3ECF6E", "#4DA6FF"];
/// Accroches de la guirlande : sous la gouttière, puis le long du pignon
const GARLAND: Point[] = [
	[-3.3, 2.99, 0.7],
	[-2.68, 2.99, 0.7],
	[-2.05, 2.99, 0.7],
	[-1.42, 2.99, 0.7],
	[-0.79, 2.97, 0.8],
	[-0.3, 3.36, 0.86],
	[0.22, 3.86, 0.86],
	[0.75, 4.34, 0.86],
	[1.28, 3.86, 0.86],
	[1.8, 3.36, 0.86],
	[2.29, 2.97, 0.8],
	[2.92, 2.99, 0.7],
	[3.55, 2.99, 0.7],
	[4.18, 2.99, 0.7],
	[4.81, 2.99, 0.7],
];
const BULBS_PER_SPAN = 4;
const SAG = 0.13;

const BULB_VERTEX = /* glsl */ `
	uniform float time;
	attribute vec3 tint;
	attribute float phase;
	varying vec3 vTint;
	varying vec3 vNormal;
	varying float vPulse;
	void main() {
		vTint = tint;
		vPulse = 0.5 + 0.5 * sin(time * 2.2 + phase);
		vNormal = normalize(normalMatrix * mat3(instanceMatrix) * normal);
		gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
	}
`;
const BULB_FRAGMENT = /* glsl */ `
	uniform float night;
	varying vec3 vTint;
	varying vec3 vNormal;
	varying float vPulse;
	void main() {
		float facing = max(vNormal.z, 0.0);
		vec3 off = vTint * (0.45 + 0.45 * facing + 0.18 * vNormal.y);
		vec3 on = mix(vTint, vec3(1.0), 0.55 * facing * facing);
		vec3 color = mix(off, on, mix(0.25, 0.55, night) + mix(0.3, 0.45, night) * vPulse);
		gl_FragColor = vec4(color + 0.5 * pow(facing, 24.0), 1.0);
	}
`;
const HALO_VERTEX = /* glsl */ `
	uniform float time;
	uniform float pixels;
	attribute vec3 tint;
	attribute float phase;
	varying vec3 vTint;
	void main() {
		vTint = tint * (0.35 + 0.65 * (0.5 + 0.5 * sin(time * 2.2 + phase)));
		vec4 view = modelViewMatrix * vec4(position, 1.0);
		gl_Position = projectionMatrix * view;
		gl_PointSize = 0.62 * pixels * projectionMatrix[1][1] / -view.z;
	}
`;
const HALO_FRAGMENT = /* glsl */ `
	uniform float night;
	varying vec3 vTint;
	void main() {
		float d = length(gl_PointCoord - 0.5) * 2.0;
		float glow = pow(max(0.0, 1.0 - d), 2.4);
		gl_FragColor = vec4(vTint * glow * night * 0.75, 1.0);
	}
`;

/** Guirlande lumineuse de Noël, sous la gouttière et le long du pignon ; elle scintille */
const Garland: React.FC<{ school: SchoolModel }> = ({ school }) => {
	const { wire, wireMaterial, bulbs, halos } = useMemo(() => {
		const hung: THREE.Vector3[] = [];
		const lights: THREE.Vector3[] = [];
		const at = (a: Point, b: Point, u: number) =>
			new THREE.Vector3(
				THREE.MathUtils.lerp(a[0], b[0], u),
				THREE.MathUtils.lerp(a[1], b[1], u) - Math.sin(u * Math.PI) * SAG,
				THREE.MathUtils.lerp(a[2], b[2], u),
			);
		GARLAND.slice(1).forEach((hook, i) => {
			for (let k = 0; k < 6; k++) hung.push(at(GARLAND[i], hook, k / 6));
			for (let k = 0; k < BULBS_PER_SPAN; k++) lights.push(at(GARLAND[i], hook, (k + 0.5) / BULBS_PER_SPAN));
		});
		hung.push(new THREE.Vector3(...GARLAND[GARLAND.length - 1]));
		const { night, time } = school.uniforms;
		const tint = new Float32Array(lights.length * 3);
		const phase = new Float32Array(lights.length);
		const color = new THREE.Color();
		lights.forEach((_, i) => {
			/// (couleurs affichées telles quelles, comme le reste de l'école)
			color.set(BULB_COLORS[i % BULB_COLORS.length]).convertLinearToSRGB().toArray(tint, i * 3);
			phase[i] = i * 1.7;
		});

		const bulb = new THREE.SphereGeometry(0.04, 10, 8);
		bulb.setAttribute("tint", new THREE.InstancedBufferAttribute(tint, 3));
		bulb.setAttribute("phase", new THREE.InstancedBufferAttribute(phase, 1));
		const instances = new THREE.InstancedMesh(
			bulb,
			new THREE.ShaderMaterial({ vertexShader: BULB_VERTEX, fragmentShader: BULB_FRAGMENT, uniforms: { night, time } }),
			lights.length,
		);
		const matrix = new THREE.Matrix4();
		lights.forEach((p, i) => instances.setMatrixAt(i, matrix.makeScale(1, 1.35, 1).setPosition(p.x, p.y - 0.05, p.z)));
		instances.computeBoundingSphere();

		const cloud = new THREE.BufferGeometry().setFromPoints(lights);
		cloud.setAttribute("tint", new THREE.BufferAttribute(tint, 3));
		cloud.setAttribute("phase", new THREE.BufferAttribute(phase, 1));
		const glow = new THREE.Points(
			cloud,
			new THREE.ShaderMaterial({
				vertexShader: HALO_VERTEX,
				fragmentShader: HALO_FRAGMENT,
				uniforms: { night, time, pixels: { value: 1 } },
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending,
			}),
		);
		return {
			wire: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hung), hung.length * 2, 0.009, 5, false),
			wireMaterial: new THREE.ShaderMaterial({
				vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
				fragmentShader:
					"uniform float night; void main() { gl_FragColor = vec4(mix(vec3(0.12, 0.26, 0.15), vec3(0.04, 0.09, 0.08), night), 1.0); }",
				uniforms: { night },
			}),
			bulbs: instances,
			halos: glow,
		};
	}, [school.uniforms]);
	useEffect(
		() => () => {
			wire.dispose();
			wireMaterial.dispose();
			bulbs.geometry.dispose();
			(bulbs.material as THREE.Material).dispose();
			bulbs.dispose();
			halos.geometry.dispose();
			(halos.material as THREE.Material).dispose();
		},
		[wire, wireMaterial, bulbs, halos],
	);
	/// Taille des halos en pixels de la toile (demi-hauteur)
	useFrame(({ gl }) => {
		(halos.material as THREE.ShaderMaterial).uniforms.pixels.value = gl.domElement.height / 2;
	});
	return (
		<group>
			<mesh geometry={wire} material={wireMaterial} />
			<primitive object={bulbs} />
			<primitive object={halos} />
		</group>
	);
};

/* ============================================================== PORTE */

/** La classe derrière la porte (image de la vraie salle), au niveau de la dernière marche */
const Classroom: React.FC<{ night: number }> = ({ night }) => {
	const [day, dark] = useLoader(THREE.TextureLoader, [INSIDE.day, INSIDE.night]);
	useMemo(() => {
		for (const texture of [day, dark]) texture.colorSpace = THREE.SRGBColorSpace;
	}, [day, dark]);
	const t = useOwnedTextures(() => ({ floor: classroomFloorTexture() }));
	const depth = 2.1;
	const lit = useMemo(() => new THREE.Color("#FFFFFF").multiplyScalar(0.92 + night * 0.08), [night]);
	return (
		<group position={[SCHOOL.door.x, 0.11, -0.2]}>
			<mesh position={[0, 1.35, -depth]}>
				<planeGeometry args={[2.5, 3.1]} />
				<meshBasicMaterial map={night > 0.5 ? dark : day} color={lit} toneMapped={false} />
			</mesh>
			{[-1, 1].map((side) => (
				<mesh key={side} position={[side * 0.8, 1.3, -depth / 2]} rotation-y={-side * (Math.PI / 2)}>
					<planeGeometry args={[depth, 2.6]} />
					<meshBasicMaterial color="#C9A983" toneMapped={false} />
				</mesh>
			))}
			<mesh position={[0, 0.002, -depth / 2]} rotation-x={-Math.PI / 2}>
				<planeGeometry args={[1.6, depth]} />
				<meshBasicMaterial map={t.floor} color={lit} toneMapped={false} />
			</mesh>
			<mesh position={[0, 2.6, -depth / 2]} rotation-x={Math.PI / 2}>
				<planeGeometry args={[1.6, depth]} />
				<meshBasicMaterial color="#E8D8C0" toneMapped={false} />
			</mesh>
		</group>
	);
};

/** La porte de la salle de classe : elle s'ouvre, et la lumière de la classe se répand dehors */
const Door: React.FC<{ school: SchoolModel; bridge: MiloSchoolBridge; night: number; reducedMotion: boolean }> = ({
	school,
	bridge,
	night,
	reducedMotion,
}) => {
	const hinge = useRef<THREE.Group>(null);
	const room = useRef<THREE.Group>(null);
	const spill = useRef<THREE.Mesh>(null);
	const inside = useRef<THREE.PointLight>(null);
	const spring = useRef({ value: 0, velocity: 0 });
	const outlined = useRef<THREE.Group>(null);
	useHoverOutline(outlined, () => bridge.hovered === "door" || bridge.phase === "inviting", [school]);

	const spillMaterial = useMemo(
		() =>
			new THREE.ShaderMaterial({
				vertexShader:
					"varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
				fragmentShader: /* glsl */ `
					uniform float open;
					varying vec3 vAt;
					void main() {
						float reach = clamp(vAt.z / 2.6, 0.0, 1.0);
						float edge = mix(0.5, 1.25, reach);
						float side = 1.0 - smoothstep(edge - 0.22, edge + 0.16, abs(vAt.x - ${SCHOOL.door.x.toFixed(2)}));
						gl_FragColor = vec4(vec3(1.0, 0.80, 0.50) * side * (1.0 - reach) * (1.0 - reach) * open, 1.0);
					}
				`,
				uniforms: { open: { value: 0 } },
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending,
				polygonOffset: true,
				polygonOffsetFactor: -2,
				polygonOffsetUnits: -2,
			}),
		[],
	);
	useEffect(() => () => spillMaterial.dispose(), [spillMaterial]);

	const lastBridge = useRef(bridge);
	useFrame((_, delta) => {
		const s = spring.current;
		const target = bridge.doorOpen ? 1 : 0;
		/// Retour sur l'accueil (nouvelle page, scène conservée) : porte remise en place
		if (lastBridge.current !== bridge) {
			lastBridge.current = bridge;
			s.value = target;
			s.velocity = 0;
		}
		if (reducedMotion) {
			s.value = target;
			s.velocity = 0;
		} else {
			/// Ressort un peu mou : la porte dépasse à peine et revient. Intégré
			/// par petits pas fixes : même mouvement à 30 ou à 144 images/s
			let remaining = frameStep(delta);
			while (remaining > 0) {
				const dt = Math.min(remaining, 1 / 120);
				s.velocity += ((target - s.value) * 70 - s.velocity * 11) * dt;
				s.value += s.velocity * dt;
				remaining -= dt;
			}
		}
		const open = THREE.MathUtils.clamp(s.value, 0, 1.08);
		const ajar = open > 0.002;
		if (hinge.current) hinge.current.rotation.y = -open * DOOR_OPEN_ANGLE;
		const amount = Math.min(open, 1);
		/// Porte fermée, rien de tout cela ne se voit : rien n'est dessiné
		if (room.current) room.current.visible = ajar;
		if (spill.current) spill.current.visible = ajar;
		spillMaterial.uniforms.open.value = amount * (0.16 + night * 0.5);
		if (inside.current) inside.current.intensity = amount * (2 + night * 5);
	});

	/// Encadrement de pierre : dessiné avec la maison, il ne sert ici qu'au contour du survol
	const frame = useMemo(() => {
		const whole = school.outlineOf("encadrement");
		if (!whole) return null;
		return new THREE.Mesh(whole, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
	}, [school]);
	useEffect(() => () => (frame?.material as THREE.Material | undefined)?.dispose(), [frame]);

	const { x, width: w, height: h } = SCHOOL.door;
	return (
		<group>
			<group ref={room}>
				<Classroom night={night} />
			</group>
			{/* Lampe de la classe : au plafond, au fond, pour ne pas brûler le visage de Milo quand il passe */}
			<pointLight ref={inside} position={[x + 0.35, 2.55, -1.5]} color="#FFD08A" intensity={0} distance={6} decay={2} />
			<group ref={outlined}>
				{/* Battant, articulé côté droit, qui s'ouvre vers l'intérieur */}
				<group ref={hinge} position={[DOOR_HINGE[0], DOOR_HINGE[1], DOOR_HINGE[2]]}>
					<Placed object={school.solid("porte")} pivot={DOOR_HINGE} />
				</group>
				{frame && <primitive object={frame} />}
			</group>
			{/* Marches et pelouse s'éclairent quand la porte s'ouvre */}
			<mesh ref={spill} geometry={school.shadowCatcher} material={spillMaterial} renderOrder={2} />
			{/* Zone de survol / clic : le passage de la porte */}
			<mesh position={[x, h / 2, 0.2]} visible={false} {...partHandlers(bridge, "door")}>
				<boxGeometry args={[w + 0.2, h + 0.1, 0.4]} />
			</mesh>
		</group>
	);
};

/* ============================================================== PANCARTE ET COURRIER */

/// Compteur « 0 / 3 » : taille et place de la pastille sur les planches
const PILL_SIZE = [0.6, 0.23] as const;
const PILL_AT = [0, 1.014, 0.118] as const;

/** Pancarte en bois des missions du jour ; au clic, la liste s'affiche */
const MissionsBoard: React.FC<{
	school: SchoolModel;
	bridge: MiloSchoolBridge;
	/** Où il est planté, et sa taille */
	spot: BoardSpot;
	missions: MissionsSummary;
	night: number;
	animate: boolean;
}> = ({ school, bridge, spot, missions, night, animate }) => {
	const [pill] = useState(() => missionsPillTexture({ done: missions.done, total: missions.total }));
	useEffect(() => () => pill.texture.dispose(), [pill]);
	useEffect(() => pill.update({ done: missions.done, total: missions.total }), [pill, missions.done, missions.total]);

	const sign = useRef<THREE.Group>(null);
	const count = useRef<THREE.MeshBasicMaterial>(null);
	const hover = useRef(0);
	const outlined = useRef<THREE.Group>(null);
	useHoverOutline(outlined, () => bridge.hovered === "missions", [school]);
	useFrame(({ clock }, delta) => {
		hover.current = approach(hover.current, bridge.hovered === "missions" ? 1 : 0, 10, frameStep(delta));
		const h = hover.current;
		if (sign.current) {
			/// Plantée dans l'herbe : elle bouge à peine au vent ; au survol, elle
			/// grandit un peu et frémit
			const time = clock.elapsedTime;
			sign.current.rotation.z = animate ? Math.sin(time * 1.3) * 0.004 + Math.sin(time * 9) * 0.012 * h : 0;
			sign.current.scale.setScalar(1 + 0.045 * h);
		}
		/// La pastille baisse un peu avec le jour, comme les planches autour d'elle
		if (count.current) count.current.color.setScalar(1 - night * (0.16 - 0.1 * h));
	});

	/// (la forme est rangée à sa place d'origine ; on la plante où il faut)
	const { x, z, yaw } = SCHOOL.board;
	return (
		<group ref={outlined} position={[spot.x, 0, spot.z]} rotation-y={spot.yaw} scale={spot.scale}>
			<group ref={sign}>
				<Placed object={school.solid("panneau")} at={[x, 0, z]} yaw={yaw} />
				<mesh position={[PILL_AT[0], PILL_AT[1], PILL_AT[2]]}>
					<planeGeometry args={[PILL_SIZE[0] / PILL_FACE.x, PILL_SIZE[1] / PILL_FACE.y]} />
					<meshBasicMaterial ref={count} map={pill.texture} transparent toneMapped={false} />
				</mesh>
			</group>
			<mesh position={[0, 0.98, 0.05]} visible={false} {...partHandlers(bridge, "missions")}>
				<boxGeometry args={[1.45, 1.95, 0.5]} />
			</mesh>
		</group>
	);
};

/** Boîte aux lettres : drapeau levé et pastille quand il y a des nouvelles */
const Mailbox: React.FC<{ school: SchoolModel; bridge: MiloSchoolBridge; unread: number; night: number; animate: boolean }> = ({
	school,
	bridge,
	unread,
	night,
	animate,
}) => {
	const t = useOwnedTextures(() => ({ letter: letterTexture() }));
	const door = useRef<THREE.Group>(null);
	const letter = useRef<THREE.Group>(null);
	const hollow = useRef<THREE.Mesh>(null);
	const flag = useRef<THREE.Group>(null);
	const body = useRef<THREE.Group>(null);
	const anim = useRef({ hover: 0, flag: unread > 0 ? 1 : 0 });
	const outlined = useRef<THREE.Group>(null);
	useHoverOutline(outlined, () => bridge.hovered === "mail", [school]);

	/// L'intérieur sombre, derrière la petite porte : un rectangle surmonté d'un demi-cercle
	const hollowShape = useMemo(() => {
		const shape = new THREE.Shape();
		shape.moveTo(-0.2, 0);
		shape.lineTo(0.2, 0);
		shape.lineTo(0.2, 0.21);
		shape.absarc(0, 0.21, 0.2, 0, Math.PI, false);
		shape.lineTo(-0.2, 0);
		return new THREE.ShapeGeometry(shape, 16);
	}, []);
	useEffect(() => () => hollowShape.dispose(), [hollowShape]);

	useFrame(({ clock }, delta) => {
		const dt = frameStep(delta);
		const a = anim.current;
		/// Porte ouverte et lettre qui pointe : au survol, et pendant le gros plan
		a.hover = approach(a.hover, bridge.hovered === "mail" || bridge.focus === "mail" ? 1 : 0, 9, dt);
		a.flag = approach(a.flag, unread > 0 ? 1 : 0, 6, dt);
		const ajar = a.hover > 0.01;
		if (door.current) door.current.rotation.x = ajar ? a.hover * 1.25 : 0;
		if (hollow.current) hollow.current.visible = ajar;
		if (letter.current) {
			letter.current.position.set(0, 1.17 + a.hover * 0.08, 0.2 + a.hover * 0.2);
			letter.current.rotation.x = -0.35 * a.hover;
			letter.current.visible = ajar;
		}
		/// Drapeau levé (du courrier) ou couché le long de la boîte (rien de neuf)
		if (flag.current) flag.current.rotation.x = (a.flag - 1) * (Math.PI / 2);
		/// Petit sautillement de la boîte quand une lettre attend
		if (body.current) {
			const time = clock.elapsedTime;
			body.current.rotation.z = animate && unread > 0 ? Math.max(0, Math.sin(time * 3)) ** 8 * 0.03 : 0;
		}
	});

	const { x, z, yaw } = SCHOOL.mailbox;
	const at = [x, 0, z] as const;
	const paper = useMemo(() => new THREE.Color("#FFFFFF").lerp(new THREE.Color("#9AA3D6"), night), [night]);
	return (
		<group ref={outlined} position={[x, 0, z]} rotation-y={yaw}>
			<group ref={body}>
				<Placed object={school.solid("bal_corps")} at={at} yaw={yaw} />
				<mesh ref={hollow} geometry={hollowShape} position={[0, 1.075, 0.292]} visible={false}>
					<meshBasicMaterial color="#3A120A" toneMapped={false} />
				</mesh>
				<group ref={letter} visible={false}>
					<mesh rotation-x={-0.6}>
						<planeGeometry args={[0.34, 0.22]} />
						<meshBasicMaterial map={t.letter} color={paper} side={THREE.DoubleSide} toneMapped={false} />
					</mesh>
				</group>
				{/* Porte, articulée en bas */}
				<group ref={door} position={[MAILBOX_HINGE[0], MAILBOX_HINGE[1], MAILBOX_HINGE[2]]}>
					<Placed object={school.solid("bal_porte")} at={at} yaw={yaw} pivot={MAILBOX_HINGE} />
				</group>
				{/* Drapeau jaune, sur le flanc */}
				<group ref={flag} position={[FLAG_PIVOT[0], FLAG_PIVOT[1], FLAG_PIVOT[2]]}>
					<Placed object={school.solid("bal_drapeau")} at={at} yaw={yaw} pivot={FLAG_PIVOT} />
				</group>
			</group>
			<FloatingBadge
				value={unread > 0 ? String(unread) : ""}
				position={[0.05, 1.86, 0.05]}
				animate={animate}
				phase={1.3}
				hidden={() => bridge.zoom > 0.02}
			/>
			<mesh position={[0, 0.85, 0]} visible={false} {...partHandlers(bridge, "mail")}>
				<boxGeometry args={[0.75, 1.75, 0.9]} />
			</mesh>
		</group>
	);
};

/* ============================================================== SOL */

/** La pelouse, l'herbe, et l'ombre de Milo dessus : la seule que le site calcule */
const Ground: React.FC<{ school: SchoolModel; night: number }> = ({ school, night }) => {
	const { milo } = school.uniforms;
	useFrame(() => {
		milo.value.set(miloOnGround.x, miloOnGround.z, miloOnGround.y < 0.02 ? 0.3 - night * 0.14 : 0);
	});
	return (
		<group>
			<Objects list={school.ground} />
			<mesh geometry={school.shadowCatcher} receiveShadow renderOrder={1}>
				<shadowMaterial
					transparent
					color="#0E1A3C"
					opacity={0.42 - night * 0.14}
					depthWrite={false}
					polygonOffset
					polygonOffsetFactor={-1}
					polygonOffsetUnits={-1}
				/>
			</mesh>
		</group>
	);
};

/* ============================================================== ASSEMBLAGE */

export interface MiloSchoolYardProps {
	bridge: MiloSchoolBridge;
	/** 0 = jour, 1 = nuit */
	night: number;
	animate: boolean;
	reducedMotion: boolean;
	/** Fenêtre étroite : la pancarte se rapproche de la porte, à la place du
	 *  bonhomme de neige (voir boardNarrow) */
	narrow: boolean;
	missions: MissionsSummary;
	/** Actualités pas encore lues */
	unreadNews: number;
	/** Saison de l'accueil (cf. homeTheme.ts) : elle choisit l'école à charger… */
	season: HomeSeason;
	/** … et ce que le site y ajoute : flocons, guirlande, papillons */
	look: HomeSeasonLook;
}

/// Plantés dans l'herbe : en arrivant, ils se balancent autour de leur pied
const MAILBOX_SWAY = [SCHOOL.mailbox.x, SCHOOL.mailbox.z] as const;
const LAMP_SWAY = [GARDEN_LAMP[0], 0.92] as const;

const MiloSchoolYard: React.FC<MiloSchoolYardProps> = ({
	bridge,
	night,
	animate,
	reducedMotion,
	narrow,
	missions,
	unreadNews,
	season,
	look,
}) => {
	const school = useSchoolModel(season, night, narrow, animate);
	const board = boardSpot(narrow);
	return (
		<group>
			{/* À chaque visite, tout entre par la droite (voir miloSchool.arrival) ;
			    seule la pelouse reste en place, c'est le sol de la scène */}
			<Arrive bridge={bridge} timing={ARRIVAL.sky}>
				<Sky night={night} animate={animate} disc={SKY_DISC} />
			</Arrive>
			<Arrive bridge={bridge} timing={ARRIVAL.treeLine}>
				<Objects list={[school.backdrop]} />
			</Arrive>
			<Ground school={school} night={night} />
			{/* La neige tombe sur place (elle n'arrive pas avec le reste) */}
			{look.snowflakes > 0 && animate && <Snowfall count={look.snowflakes} night={night} animate={animate} />}
			<Arrive bridge={bridge} timing={ARRIVAL.trees}>
				<Objects list={[...school.greenery("arbre_g"), ...school.greenery("arbre_d")]} />
			</Arrive>
			<Arrive bridge={bridge} timing={ARRIVAL.garden}>
				<Objects list={school.greenery("jardin")} />
			</Arrive>
			{look.snowman && !narrow && (
				<Arrive bridge={bridge} timing={ARRIVAL.garden} sway={SNOWMAN}>
					<Objects list={[school.solid("bonhomme")]} />
				</Arrive>
			)}
			<Arrive bridge={bridge} timing={ARRIVAL.house}>
				<Objects list={[school.solid("maison"), ...school.greenery("maison")]} />
				{look.lights && <Garland school={school} />}
				<HouseGlows night={night} />
				<Door school={school} bridge={bridge} night={night} reducedMotion={reducedMotion} />
			</Arrive>
			<Arrive bridge={bridge} timing={ARRIVAL.board} sway={[board.x, board.z]}>
				<MissionsBoard school={school} bridge={bridge} spot={board} missions={missions} night={night} animate={animate} />
			</Arrive>
			<Arrive bridge={bridge} timing={ARRIVAL.mailbox} sway={MAILBOX_SWAY}>
				<Mailbox school={school} bridge={bridge} unread={unreadNews} night={night} animate={animate} />
			</Arrive>
			<Arrive bridge={bridge} timing={ARRIVAL.lamp} sway={LAMP_SWAY}>
				<GardenLamp school={school} night={night} />
			</Arrive>
			{look.wildlife && (
				<Arrive bridge={bridge} timing={ARRIVAL.critters}>
					<Critters night={night} animate={animate} />
				</Arrive>
			)}
		</group>
	);
};

export default MiloSchoolYard;
