import React, { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { heroState } from "@features/landing/lib/heroState";

/// Fusée du hero : elle pousse sous le socle de Milo et l'emporte pendant la
/// sortie du hero (heroState.launch, piloté par la timeline GSAP). Tout est
/// calculé d'après `launch` : remonter la page rejoue le décollage à l'envers.
/// 0 → 0.16 : le corps sort de sous le socle et soulève Milo, les ailerons
/// s'ouvrent. 0.16 → 0.3 : le moteur tousse, puis s'allume. 0.3 → 1 : envol
/// (le DOM emporte toute la toile, la 3D n'a qu'à rester dans son cadre).

const COLORS = {
	milo: "#FF541D",
	braise: "#C73A0C",
	creme: "#F6EBDF",
	sable: "#F1D2B2",
	pompon: "#FCB218",
	foret: "#2B4520",
	nozzle: "#4A3428",
	light: "#FF8A3A",
};

/// Bas du socle (cf. Pedestal dans HeroToys : y = -1.18, hauteur 0.2)
const BASE_Y = -1.28;
const BODY_HEIGHT = 0.62;
const NOZZLE_HEIGHT = 0.16;
const FLAME_LENGTH = 0.92;
/// Fusée sortie, Milo est plus haut et vu d'un peu plus loin : tout, du
/// pompon de sa toque au bout de la flamme, tient dans la toile
const FLIGHT = { scale: 0.73, y: 0.5 };
/// Deux ailerons sur les côtés, un derrière : aucun de face, vu par la tranche
const FINS = [-0.32, Math.PI + 0.32, Math.PI / 2];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (t: number) => t * t * (3 - 2 * t);
const step = (v: number, from: number, to: number) => clamp01((v - from) / (to - from));
/// Dépassement à la sortie (back.out), plus marqué pour un effet « ressort »
const backOut = (t: number) => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);

const Varnish: React.FC<{ color: string } & Partial<THREE.MeshPhysicalMaterialParameters>> = ({ color, ...rest }) => (
	<meshPhysicalMaterial color={color} roughness={0.38} clearcoat={0.8} clearcoatRoughness={0.25} {...rest} />
);

/// Profil du corps, du socle (y = 0) à la tuyère : [rayon, y]
const BODY_PROFILE: [number, number][] = [
	[0.46, -BODY_HEIGHT],
	[0.6, -0.52],
	[0.72, -0.38],
	[0.79, -0.2],
	[0.8, -0.08],
	[0.77, 0.02],
];

function useRocketGeometries() {
	const geometries = useMemo(() => {
		const profile = new THREE.SplineCurve(BODY_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)));
		const body = new THREE.LatheGeometry(profile.getPoints(20), 56);

		const shape = new THREE.Shape();
		shape.moveTo(0, 0.2);
		shape.quadraticCurveTo(0.34, 0.12, 0.42, -0.42);
		shape.quadraticCurveTo(0.26, -0.24, 0, -0.24);
		const fin = new THREE.ExtrudeGeometry(shape, {
			depth: 0.05,
			bevelEnabled: true,
			bevelThickness: 0.025,
			bevelSize: 0.025,
			bevelSegments: 3,
			curveSegments: 10,
		});
		fin.translate(0, 0, -0.025);

		/// Flamme : tube ouvert, la forme se dessine dans le shader
		const flame = new THREE.CylinderGeometry(1, 1, 1, 36, 20, true);
		flame.translate(0, -0.5, 0);
		return { body, fin, flame };
	}, []);
	useEffect(() => () => Object.values(geometries).forEach((g) => g.dispose()), [geometries]);
	return geometries;
}

/// Flamme de dessin animé : un cœur presque blanc, du jaune, puis de l'orange,
/// qui ondule et se défait vers le bas. Un seul maillage, sans éclairage.
const FLAME_VERTEX = /* glsl */ `
uniform float uTime;
varying float vDown;
varying float vFacing;
varying vec2 vSwirl;
void main() {
	float down = -position.y;
	vDown = down;
	float angle = atan(position.z, position.x);
	float belly = mix(0.3, 0.37, smoothstep(0.0, 0.22, down)) * pow(max(1.0 - down, 0.0), 0.62);
	float wave = sin(angle * 3.0 + uTime * 13.0 - down * 9.0) * 0.045 + sin(angle * 5.0 - uTime * 19.0 + down * 14.0) * 0.028;
	float radius = belly * (1.0 + wave * (0.4 + down * 3.5));
	vec3 p = vec3(cos(angle) * radius, position.y, sin(angle) * radius);
	p.x += sin(uTime * 9.0 + down * 6.0) * 0.045 * down * down;
	vec3 n = normalize(normalMatrix * vec3(cos(angle), 0.25, sin(angle)));
	vec4 view = modelViewMatrix * vec4(p, 1.0);
	vFacing = abs(dot(n, normalize(-view.xyz)));
	vSwirl = vec2(angle, down);
	gl_Position = projectionMatrix * view;
}`;
const FLAME_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uPower;
varying float vDown;
varying float vFacing;
varying vec2 vSwirl;
void main() {
	float lick = sin(vSwirl.x * 4.0 + uTime * 11.0 + vSwirl.y * 7.0) * 0.5 + sin(vSwirl.x * 7.0 - uTime * 17.0 + vSwirl.y * 12.0) * 0.5;
	float heat = vFacing * 1.15 - vDown * 0.95 + lick * 0.09 + 0.12;
	vec3 color = mix(vec3(0.93, 0.24, 0.07), vec3(1.0, 0.47, 0.11), smoothstep(0.02, 0.1, heat));
	color = mix(color, vec3(1.0, 0.76, 0.16), smoothstep(0.32, 0.4, heat));
	color = mix(color, vec3(1.0, 0.97, 0.84), smoothstep(0.66, 0.76, heat));
	float alpha = smoothstep(0.0, 0.16, vFacing) * (1.0 - smoothstep(0.55, 1.0, vDown + lick * 0.07));
	gl_FragColor = vec4(color, alpha * uPower);
}`;

interface LaunchRigProps {
	reducedMotion: boolean;
	children: React.ReactNode;
}

const LaunchRig: React.FC<LaunchRigProps> = ({ reducedMotion, children }) => {
	const rig = useRef<THREE.Group>(null);
	const booster = useRef<THREE.Group>(null);
	const body = useRef<THREE.Group>(null);
	const fins = useRef<(THREE.Group | null)[]>([]);
	const nozzle = useRef<THREE.Group>(null);
	const flame = useRef<THREE.Mesh>(null);
	const light = useRef<THREE.PointLight>(null);
	const geometries = useRocketGeometries();
	const uniforms = useMemo(() => ({ uTime: { value: 0 }, uPower: { value: 0 } }), []);

	/// La fusée est rangée jusqu'au décollage : ses matériaux sont compilés
	/// d'avance, sinon la page se figerait un instant à son apparition
	const { gl, camera, scene } = useThree();
	useEffect(() => {
		if (reducedMotion || !booster.current) return;
		gl.compile(booster.current, camera, scene);
	}, [gl, camera, scene, reducedMotion]);

	useFrame((state) => {
		const root = rig.current;
		if (!root || !booster.current || !body.current || !nozzle.current || !flame.current || !light.current) return;
		const launch = reducedMotion ? 0 : heroState.launch;

		// Au repos : rien à calculer, la fusée reste rangée
		if (launch <= 0.0001) {
			if (!booster.current.visible) return;
			root.position.set(0, 0, 0);
			root.rotation.z = 0;
			root.scale.setScalar(1);
			booster.current.visible = false;
			light.current.intensity = 0;
			return;
		}

		const t = state.clock.elapsedTime;
		const unfold = step(launch, 0, 0.13);
		const ignite = step(launch, 0.15, 0.3);
		const lift = step(launch, 0.3, 1);

		// Le corps sort de sous le socle, puis la tuyère et les ailerons
		booster.current.visible = true;
		const out = Math.max(0.001, backOut(unfold));
		body.current.scale.set(1, out, 1);
		nozzle.current.position.y = -BODY_HEIGHT * out;
		nozzle.current.scale.setScalar(Math.max(0.001, backOut(step(launch, 0.06, 0.15))));
		fins.current.forEach((fin, i) => fin?.scale.setScalar(Math.max(0.001, backOut(step(launch, 0.07 + i * 0.015, 0.17 + i * 0.015)))));

		// Le moteur tousse une fois, puis donne tout
		const cough = Math.sin(step(launch, 0.15, 0.19) * Math.PI) * 0.45;
		const power = Math.max(cough, smooth(step(launch, 0.21, 0.31)));
		const flicker = 1 + Math.sin(t * 43) * 0.05 + Math.sin(t * 71) * 0.04;
		flame.current.visible = power > 0.01;
		flame.current.position.y = -BODY_HEIGHT * out - NOZZLE_HEIGHT + 0.02;
		flame.current.scale.set(0.35 + power * 0.75, FLAME_LENGTH * power * flicker * (0.86 + lift * 0.14), 0.35 + power * 0.75);
		uniforms.uTime.value = t;
		uniforms.uPower.value = Math.min(1, power * 1.6);
		light.current.intensity = power * 6 * flicker;

		// Grondement : fort à l'allumage, plus léger une fois lancée
		const rumble = ignite * (1 - lift) * 0.02 + lift * 0.006;
		// Elle se tasse avant de partir, puis s'étire en filant
		const squash = Math.sin(step(launch, 0.24, 0.38) * Math.PI) * 0.06;
		const stretch = Math.sin(step(launch, 0.36, 0.85) * Math.PI) * 0.05;
		const rise = smooth(unfold);
		const scale = THREE.MathUtils.lerp(1, FLIGHT.scale, rise);
		root.position.set(Math.sin(t * 61) * rumble, rise * FLIGHT.y - squash * 0.9 + Math.sin(t * 53) * rumble * 0.4, 0);
		root.rotation.z = Math.sin(t * 47) * rumble * 1.3;
		root.scale.set(scale * (1 + squash * 0.6 - stretch * 0.4), scale * (1 - squash + stretch), scale * (1 + squash * 0.6 - stretch * 0.4));
	});

	return (
		<group ref={rig}>
			{children}

			<group ref={booster} position={[0, BASE_Y, 0]} visible={false}>
				<group ref={body}>
					<mesh geometry={geometries.body}>
						<Varnish color={COLORS.creme} />
					</mesh>
					<mesh position={[0, -0.03, 0]} rotation={[Math.PI / 2, 0, 0]}>
						<torusGeometry args={[0.795, 0.03, 12, 72]} />
						<Varnish color={COLORS.pompon} />
					</mesh>
					<mesh position={[0, -0.46, 0]} rotation={[Math.PI / 2, 0, 0]}>
						<torusGeometry args={[0.655, 0.045, 12, 72]} />
						<Varnish color={COLORS.milo} />
					</mesh>
					{/* Hublot, face à l'élève */}
					<group position={[0, -0.23, 0.775]} rotation={[0.22, 0, 0]}>
						<mesh>
							<torusGeometry args={[0.125, 0.032, 14, 40]} />
							<Varnish color={COLORS.milo} />
						</mesh>
						<mesh scale={[1, 1, 0.35]}>
							<sphereGeometry args={[0.12, 28, 18]} />
							<Varnish color={COLORS.foret} roughness={0.12} clearcoat={1} />
						</mesh>
					</group>
				</group>

				{FINS.map((angle, i) => (
					<group key={angle} rotation={[0, angle, 0]}>
						<group
							ref={(group) => {
								fins.current[i] = group;
							}}
							position={[0.68, -0.36, 0]}
						>
							<mesh geometry={geometries.fin}>
								<Varnish color={COLORS.milo} roughness={0.6} clearcoat={0.35} />
							</mesh>
						</group>
					</group>
				))}

				<group ref={nozzle} position={[0, -BODY_HEIGHT, 0]}>
					<mesh position={[0, -NOZZLE_HEIGHT / 2, 0]}>
						<cylinderGeometry args={[0.33, 0.42, NOZZLE_HEIGHT, 48]} />
						<Varnish color={COLORS.nozzle} metalness={0.6} roughness={0.35} clearcoat={0.5} />
					</mesh>
					<mesh position={[0, -NOZZLE_HEIGHT, 0]} rotation={[Math.PI / 2, 0, 0]}>
						<torusGeometry args={[0.42, 0.028, 12, 64]} />
						<Varnish color={COLORS.braise} />
					</mesh>
				</group>

				<mesh ref={flame} geometry={geometries.flame} renderOrder={-1}>
					<shaderMaterial
						uniforms={uniforms}
						vertexShader={FLAME_VERTEX}
						fragmentShader={FLAME_FRAGMENT}
						transparent
						depthWrite={false}
						toneMapped={false}
					/>
				</mesh>
			</group>
			<pointLight ref={light} position={[0, BASE_Y - 0.9, 0.7]} color={COLORS.light} intensity={0} distance={4} decay={1.5} />
		</group>
	);
};

export default LaunchRig;
