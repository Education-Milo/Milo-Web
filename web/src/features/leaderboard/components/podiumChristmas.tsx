import React, { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/// Déco de Noël de la remise des prix (cf. leaderboard/utils/leaderboardTheme.ts) :
/// un sapin décoré avec ses cadeaux, et une guirlande lumineuse tendue entre
/// les mâts. La neige, le bonhomme de neige et la pelouse enneigée viennent de
/// l'accueil (home/components/miloSchool/miloSchool.seasons.tsx).
///
/// Comme pour l'accueil : chaque matière est UN appel de dessin (géométries
/// fusionnées ou instanciées), et rien ne bouge avec « réduire les animations ».

/// Couleurs des ampoules (les mêmes que la guirlande de l'accueil)
const BULB_COLORS = ["#FF4D4D", "#FFD34D", "#4DD97A", "#4DA6FF"].map((c) => new THREE.Color(c));

/** Géométrie posée (déplacée, tournée, mise à l'échelle) avant fusion */
function placed(geometry: THREE.BufferGeometry, position: [number, number, number], rotation: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]) {
	const matrix = new THREE.Matrix4().compose(
		new THREE.Vector3(...position),
		new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
		new THREE.Vector3(...scale),
	);
	return geometry.applyMatrix4(matrix);
}

/** Scintillement : chaque ampoule pulse à son rythme (plus vif la nuit) */
function useTwinkle(mesh: React.RefObject<THREE.InstancedMesh | null>, count: number, night: number, animate: boolean, speed = 2.2) {
	const color = useMemo(() => new THREE.Color(), []);
	useEffect(() => {
		const m = mesh.current;
		if (!m) return;
		for (let i = 0; i < count; i++) m.setColorAt(i, color.copy(BULB_COLORS[i % BULB_COLORS.length]).multiplyScalar(0.85 + night * 0.3));
		if (m.instanceColor) m.instanceColor.needsUpdate = true;
		(m.material as THREE.Material).needsUpdate = true;
	}, [mesh, count, night, color]);
	useFrame(({ clock }) => {
		const m = mesh.current;
		if (!m || !animate) return;
		const t = clock.elapsedTime;
		for (let i = 0; i < count; i++) {
			const pulse = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * speed + i * 1.7));
			color.copy(BULB_COLORS[i % BULB_COLORS.length]).multiplyScalar(pulse * (0.85 + night * 0.3));
			m.setColorAt(i, color);
		}
		if (m.instanceColor) m.instanceColor.needsUpdate = true;
	});
}

/* ================================================================ GUIRLANDE ENTRE LES MÂTS */

/** Guirlande lumineuse tendue entre deux mâts (même courbe que les fanions) :
 *  le fil et ses ampoules, qui scintillent l'une après l'autre */
export const LightString: React.FC<{
	from: [number, number, number];
	to: [number, number, number];
	sag: number;
	night: number;
	animate: boolean;
	count?: number;
}> = ({ from, to, sag, night, animate, count = 26 }) => {
	const bulbs = useRef<THREE.InstancedMesh>(null);
	/// (clé en texte : les tableaux de coordonnées sont recréés à chaque rendu du parent)
	const key = `${from.join()}|${to.join()}|${sag}|${count}`;
	const { points, wire } = useMemo(() => {
		const a = new THREE.Vector3(...from);
		const b = new THREE.Vector3(...to);
		const mid = a.clone().lerp(b, 0.5);
		mid.y -= sag;
		const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
		return {
			points: Array.from({ length: count }, (_, i) => curve.getPoint((i + 0.5) / count)),
			wire: new THREE.TubeGeometry(curve, 48, 0.012, 5),
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [key]);
	useEffect(() => () => wire.dispose(), [wire]);

	useEffect(() => {
		const m = bulbs.current;
		if (!m) return;
		const matrix = new THREE.Matrix4();
		points.forEach((p, i) => {
			matrix.makeScale(1, 1.3, 1);
			matrix.setPosition(p.x, p.y - 0.07, p.z);
			m.setMatrixAt(i, matrix);
		});
		m.instanceMatrix.needsUpdate = true;
		m.computeBoundingSphere();
	}, [points]);
	useTwinkle(bulbs, count, night, animate);

	return (
		<group>
			<mesh geometry={wire}>
				<meshStandardMaterial color="#1F3A22" roughness={0.8} />
			</mesh>
			<instancedMesh key={count} ref={bulbs} args={[undefined, undefined, count]}>
				<sphereGeometry args={[0.055, 10, 8]} />
				<meshBasicMaterial toneMapped={false} />
			</instancedMesh>
		</group>
	);
};

/* ================================================================ SAPIN */

/// Étages du sapin, de bas en haut : (bas de l'étage, hauteur, rayon)
const TIERS: [number, number, number][] = [
	[0.26, 0.9, 0.86],
	[0.78, 0.78, 0.68],
	[1.24, 0.66, 0.52],
	[1.64, 0.56, 0.36],
];
const TREE_TOP = 2.2;
const BAUBLE_COLORS = ["#D9342B", "#FCB218", "#F3F1E4", "#4DA6FF"].map((c) => new THREE.Color(c));
const TREE_BULBS = 30;

/** Étoile à cinq branches, en volume */
function starGeometry(outer: number, inner: number, depth: number) {
	const shape = new THREE.Shape();
	for (let i = 0; i < 10; i++) {
		const a = Math.PI / 2 + (i * Math.PI) / 5;
		const r = i % 2 ? inner : outer;
		const x = Math.cos(a) * r;
		const y = Math.sin(a) * r;
		if (i) shape.lineTo(x, y);
		else shape.moveTo(x, y);
	}
	shape.closePath();
	const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
	g.translate(0, 0, -depth / 2);
	return g;
}

/** Point à la surface d'un étage, à `frac` de sa hauteur (0 en bas) et à l'angle `a` */
function onTier(tier: [number, number, number], frac: number, a: number, out = 0.02) {
	const [y0, h, r] = tier;
	const radius = r * (1 - frac) + out;
	return new THREE.Vector3(Math.cos(a) * radius, y0 + h * frac, Math.sin(a) * radius);
}

/// Cadeaux au pied du sapin : position (x, z), taille (l, h, p), rotation, couleur
const GIFTS: { at: [number, number]; size: [number, number, number]; yaw: number; color: string }[] = [
	{ at: [-0.72, 0.62], size: [0.42, 0.34, 0.42], yaw: 0.3, color: "#D9342B" },
	{ at: [-0.12, 0.88], size: [0.34, 0.26, 0.3], yaw: -0.2, color: "#2E7D4F" },
	{ at: [0.62, 0.6], size: [0.38, 0.42, 0.38], yaw: 0.55, color: "#FCB218" },
];

/** Sapin décoré : étages de feuillage, tronc, étoile, boules, guirlande qui
 *  scintille, et trois cadeaux au pied. Sept appels de dessin. */
export const ChristmasTree: React.FC<{ position: [number, number, number]; night: number; animate: boolean; scale?: number }> = ({
	position,
	night,
	animate,
	scale = 1,
}) => {
	const baubles = useRef<THREE.InstancedMesh>(null);
	const bulbs = useRef<THREE.InstancedMesh>(null);
	const boxes = useRef<THREE.InstancedMesh>(null);

	const parts = useMemo(() => {
		const foliage = mergeGeometries(
			TIERS.map(([y0, h, r]) => placed(new THREE.ConeGeometry(r, h, 18, 1), [0, y0 + h / 2, 0])),
		);
		const trunk = new THREE.CylinderGeometry(0.1, 0.13, 0.32, 10).translate(0, 0.16, 0);
		const star = starGeometry(0.2, 0.09, 0.06).translate(0, TREE_TOP + 0.1, 0);
		/// rubans : une croix sur chaque cadeau (dessus et côtés)
		const ribbons = mergeGeometries(
			GIFTS.flatMap(({ at, size: [l, h, p], yaw }) => {
				const rot: [number, number, number] = [0, yaw, 0];
				const pos: [number, number, number] = [at[0], h / 2, at[1]];
				return [
					placed(new THREE.BoxGeometry(l * 1.02, h * 1.02, p * 0.18), pos, rot),
					placed(new THREE.BoxGeometry(l * 0.18, h * 1.02, p * 1.02), pos, rot),
					/// nœud : deux petites boucles
					placed(new THREE.TorusGeometry(0.055, 0.02, 6, 12), [at[0] - 0.04 * Math.cos(yaw), h + 0.04, at[1] + 0.04 * Math.sin(yaw)], [0, yaw + 0.6, 0]),
					placed(new THREE.TorusGeometry(0.055, 0.02, 6, 12), [at[0] + 0.04 * Math.cos(yaw), h + 0.04, at[1] - 0.04 * Math.sin(yaw)], [0, yaw - 0.6, 0]),
				];
			}),
		);
		/// boules : réparties sur les étages, en quinconce
		const ballSpots: { p: THREE.Vector3; s: number }[] = [];
		TIERS.forEach((tier, k) => {
			const n = [7, 6, 5, 3][k];
			for (let i = 0; i < n; i++) {
				const a = (i / n) * Math.PI * 2 + k * 0.7;
				ballSpots.push({ p: onTier(tier, 0.12 + (i % 2) * 0.14, a, 0.03), s: 0.075 - k * 0.006 });
			}
		});
		/// guirlande : une spirale qui monte autour du sapin
		const bulbSpots: THREE.Vector3[] = [];
		for (let i = 0; i < TREE_BULBS; i++) {
			const u = i / (TREE_BULBS - 1);
			const y = 0.34 + u * (TREE_TOP - 0.6);
			const tier = TIERS.reduce((best, t) => (y >= t[0] ? t : best), TIERS[0]);
			const frac = Math.min(0.95, (y - tier[0]) / tier[1]);
			bulbSpots.push(onTier(tier, frac, u * Math.PI * 2 * 3.2 + 0.4, 0.04));
		}
		return { foliage, trunk, star, ribbons, ballSpots, bulbSpots };
	}, []);
	useEffect(() => () => [parts.foliage, parts.trunk, parts.star, parts.ribbons].forEach((g) => g.dispose()), [parts]);

	useEffect(() => {
		const matrix = new THREE.Matrix4();
		const q = new THREE.Quaternion();
		const b = baubles.current;
		if (b) {
			parts.ballSpots.forEach(({ p, s }, i) => {
				b.setMatrixAt(i, matrix.compose(p, q, new THREE.Vector3(s, s, s)));
				b.setColorAt(i, BAUBLE_COLORS[i % BAUBLE_COLORS.length]);
			});
			b.instanceMatrix.needsUpdate = true;
			if (b.instanceColor) b.instanceColor.needsUpdate = true;
			(b.material as THREE.Material).needsUpdate = true;
			b.computeBoundingSphere();
		}
		const l = bulbs.current;
		if (l) {
			parts.bulbSpots.forEach((p, i) => l.setMatrixAt(i, matrix.compose(p, q, new THREE.Vector3(1, 1, 1))));
			l.instanceMatrix.needsUpdate = true;
			l.computeBoundingSphere();
		}
		const g = boxes.current;
		if (g) {
			const c = new THREE.Color();
			GIFTS.forEach(({ at, size: [lx, h, p], yaw, color }, i) => {
				g.setMatrixAt(
					i,
					matrix.compose(new THREE.Vector3(at[0], h / 2, at[1]), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(lx, h, p)),
				);
				g.setColorAt(i, c.set(color));
			});
			g.instanceMatrix.needsUpdate = true;
			if (g.instanceColor) g.instanceColor.needsUpdate = true;
			(g.material as THREE.Material).needsUpdate = true;
			g.computeBoundingSphere();
		}
	}, [parts]);
	useTwinkle(bulbs, TREE_BULBS, night, animate, 1.8);

	/// L'étoile brille un peu le jour, beaucoup la nuit
	const glow = 0.35 + night * 1.4;
	return (
		<group position={position} scale={scale}>
			<mesh geometry={parts.trunk}>
				<meshStandardMaterial color="#6B3E1F" roughness={0.9} />
			</mesh>
			<mesh geometry={parts.foliage}>
				<meshStandardMaterial color="#2E7D4F" roughness={0.85} />
			</mesh>
			<mesh geometry={parts.star}>
				<meshStandardMaterial color="#FCB218" emissive="#FFC94A" emissiveIntensity={glow} roughness={0.35} metalness={0.3} />
			</mesh>
			<instancedMesh ref={baubles} args={[undefined, undefined, parts.ballSpots.length]}>
				<sphereGeometry args={[1, 14, 10]} />
				<meshStandardMaterial roughness={0.25} metalness={0.35} />
			</instancedMesh>
			<instancedMesh ref={bulbs} args={[undefined, undefined, TREE_BULBS]}>
				<sphereGeometry args={[0.032, 8, 6]} />
				<meshBasicMaterial toneMapped={false} />
			</instancedMesh>
			<instancedMesh ref={boxes} args={[undefined, undefined, GIFTS.length]}>
				<boxGeometry args={[1, 1, 1]} />
				<meshStandardMaterial roughness={0.6} />
			</instancedMesh>
			<mesh geometry={parts.ribbons}>
				<meshStandardMaterial color="#FFF4E5" roughness={0.5} />
			</mesh>
		</group>
	);
};
