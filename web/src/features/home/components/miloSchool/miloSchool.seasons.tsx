import React, { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SNOW_GLOW, SNOW_WHITE } from "@features/home/components/miloSchool/miloSchool.snow";

/// Déco de Noël construite en code : la neige qui tombe (accueil et classement)
/// et le bonhomme de neige du classement. Celle de l'école (toit enneigé,
/// bonhomme de neige…) est dessinée avec elle dans Blender ; sa guirlande est
/// dans MiloSchoolYard. Pour choisir la saison : home/utils/homeTheme.ts.
///
/// Pensée pour les petits ordinateurs : maillages fusionnés, flocons en points,
/// et rien ne bouge avec « réduire les animations ».

/* ================================================================ NEIGE QUI TOMBE */

/// Volume où tombent les flocons : devant l'école, jusqu'à la caméra
export interface SnowArea {
	x0: number;
	x1: number;
	y0: number;
	y1: number;
	z0: number;
	z1: number;
}
const SNOW_AREA: SnowArea = { x0: -7, x1: 8.5, y0: 0, y1: 6.8, z0: -1.5, z1: 6.5 };

/** Flocon : un rond flou blanc */
function flakeTexture() {
	const size = 32;
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = size;
	const ctx = canvas.getContext("2d");
	if (ctx) {
		const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
		g.addColorStop(0, "rgba(255,255,255,1)");
		g.addColorStop(0.45, "rgba(255,255,255,0.85)");
		g.addColorStop(1, "rgba(255,255,255,0)");
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, size, size);
	}
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	return texture;
}

/** `area` : volume où tombent les flocons (par défaut, la cour de l'accueil) ;
 *  `size` : taille d'un flocon (plus gros pour une caméra plus lointaine) */
export const Snowfall: React.FC<{ count: number; night: number; animate: boolean; area?: SnowArea; size?: number }> = ({
	count,
	night,
	animate,
	area = SNOW_AREA,
	size = 0.085,
}) => {
	const points = useRef<THREE.Points>(null);
	const texture = useMemo(flakeTexture, []);
	const flakes = useMemo(() => {
		const positions = new Float32Array(count * 3);
		const speed = new Float32Array(count);
		const phase = new Float32Array(count);
		const { x0, x1, y0, y1, z0, z1 } = area;
		for (let i = 0; i < count; i++) {
			positions[i * 3] = x0 + Math.random() * (x1 - x0);
			positions[i * 3 + 1] = y0 + Math.random() * (y1 - y0);
			positions[i * 3 + 2] = z0 + Math.random() * (z1 - z0);
			speed[i] = 0.35 + Math.random() * 0.45;
			phase[i] = Math.random() * Math.PI * 2;
		}
		return { positions, speed, phase };
	}, [count, area]);
	useEffect(() => () => texture.dispose(), [texture]);
	/// La nuit, des flocons bleutés et un peu moins blancs
	const color = useMemo(() => new THREE.Color("#FFFFFF").lerp(new THREE.Color("#C9D4FF"), night), [night]);

	useFrame(({ clock }, delta) => {
		const p = points.current;
		if (!p || !animate) return;
		const dt = Math.min(delta, 0.1);
		const t = clock.elapsedTime;
		const { positions, speed, phase } = flakes;
		const { x0, x1, y0, y1 } = area;
		for (let i = 0; i < count; i++) {
			const k = i * 3;
			/// Il tombe en se balançant un peu ; arrivé au sol, il repart d'en haut
			positions[k + 1] -= speed[i] * dt;
			positions[k] += Math.sin(t * 0.7 + phase[i]) * 0.18 * dt;
			if (positions[k + 1] < y0) {
				positions[k + 1] = y1;
				positions[k] = x0 + Math.random() * (x1 - x0);
			}
		}
		(p.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
	});

	return (
		<points ref={points} frustumCulled={false}>
			<bufferGeometry>
				<bufferAttribute attach="attributes-position" args={[flakes.positions, 3]} />
			</bufferGeometry>
			<pointsMaterial
				map={texture}
				color={color}
				size={size}
				sizeAttenuation
				transparent
				opacity={0.92}
				depthWrite={false}
				toneMapped={false}
			/>
		</points>
	);
};

/* ================================================================ BONHOMME DE NEIGE */

/** Où il se tient, vers où il regarde, et sa taille */
export interface SnowmanSpot {
	x: number;
	z: number;
	yaw: number;
	scale: number;
}

/** Géométrie posée (déplacée, tournée, mise à l'échelle) avant fusion */
function placed(geometry: THREE.BufferGeometry, position: [number, number, number], rotation: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]) {
	const matrix = new THREE.Matrix4().compose(
		new THREE.Vector3(...position),
		new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
		new THREE.Vector3(...scale),
	);
	return geometry.applyMatrix4(matrix);
}

/// Bonhomme de neige : trois boules, une carotte, des yeux et des boutons de
/// charbon, une écharpe rouge, un chapeau et deux bras en branches. Les pièces
/// d'une même matière sont fusionnées : cinq appels de dessin en tout.
export const Snowman: React.FC<{ spot: SnowmanSpot }> = ({ spot }) => {
	const parts = useMemo(() => {
		const sphere = (r: number, w = 20, h = 14) => new THREE.SphereGeometry(r, w, h);
		const snow = mergeGeometries([
			placed(sphere(0.36), [0, 0.31, 0], [0, 0, 0], [1, 0.92, 1]),
			placed(sphere(0.26), [0, 0.78, 0]),
			placed(sphere(0.19), [0, 1.14, 0]),
		]);
		const coal = mergeGeometries([
			/// yeux
			placed(sphere(0.024, 8, 6), [-0.065, 1.2, 0.165]),
			placed(sphere(0.024, 8, 6), [0.065, 1.2, 0.165]),
			/// boutons
			placed(sphere(0.028, 8, 6), [0, 0.86, 0.245]),
			placed(sphere(0.028, 8, 6), [0, 0.75, 0.258]),
			placed(sphere(0.028, 8, 6), [0, 0.64, 0.24]),
			/// chapeau : bord et haut
			placed(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 20), [0, 1.3, 0], [-0.12, 0, 0.06]),
			placed(new THREE.CylinderGeometry(0.13, 0.135, 0.22, 20), [0, 1.42, -0.015], [-0.12, 0, 0.06]),
		]);
		const carrot = placed(new THREE.ConeGeometry(0.035, 0.2, 10), [0, 1.13, 0.28], [Math.PI / 2, 0, 0]);
		const scarf = mergeGeometries([
			placed(new THREE.TorusGeometry(0.19, 0.045, 8, 20), [0, 0.96, 0], [Math.PI / 2 - 0.08, 0, 0]),
			placed(new THREE.BoxGeometry(0.07, 0.24, 0.035), [0.1, 0.84, 0.2], [0.15, 0, 0.2]),
		]);
		const wood = mergeGeometries([
			placed(new THREE.CylinderGeometry(0.014, 0.02, 0.5, 6), [-0.42, 0.9, 0], [0, 0, 1.0]),
			placed(new THREE.CylinderGeometry(0.01, 0.014, 0.14, 6), [-0.55, 1.04, 0], [0, 0, 0.2]),
			placed(new THREE.CylinderGeometry(0.014, 0.02, 0.5, 6), [0.42, 0.92, 0], [0, 0, -1.15]),
			placed(new THREE.CylinderGeometry(0.01, 0.014, 0.14, 6), [0.56, 1.06, 0], [0, 0, -0.35]),
		]);
		return { snow, coal, carrot, scarf, wood };
	}, []);
	useEffect(() => () => Object.values(parts).forEach((g) => g.dispose()), [parts]);
	return (
		<group position={[spot.x, 0, spot.z]} rotation-y={spot.yaw} scale={spot.scale}>
			<mesh geometry={parts.snow} castShadow receiveShadow>
				<meshStandardMaterial color={SNOW_WHITE} roughness={0.95} {...SNOW_GLOW} />
			</mesh>
			<mesh geometry={parts.coal}>
				<meshStandardMaterial color="#2A1810" roughness={0.7} />
			</mesh>
			<mesh geometry={parts.carrot}>
				<meshStandardMaterial color="#F07A1E" roughness={0.6} />
			</mesh>
			<mesh geometry={parts.scarf}>
				<meshStandardMaterial color="#D9342B" roughness={0.85} />
			</mesh>
			<mesh geometry={parts.wood}>
				<meshStandardMaterial color="#6B3E1F" roughness={0.9} />
			</mesh>
		</group>
	);
};
