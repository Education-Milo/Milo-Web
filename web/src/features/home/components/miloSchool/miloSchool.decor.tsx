import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Sparkles } from "@react-three/drei";
import * as THREE from "three";
import { frameStep } from "@features/home/components/miloSchool/miloSchool.bridge";
import {
	cloudsTexture,
	countBadgeTexture,
	glowTexture,
	moonTexture,
	skyTexture,
	starsTexture,
	useOwnedTextures,
	wingTexture,
} from "@features/home/components/miloSchool/miloSchool.textures";

/// Autour de l'école, ce que le site dessine lui-même : le ciel, les papillons et
/// les lucioles, la pastille du courrier.

/* ============================================================== CIEL */

function skyWeights(night: number) {
	const day = THREE.MathUtils.clamp(1 - night * 2, 0, 1);
	const deep = THREE.MathUtils.clamp(night * 2 - 1, 0, 1);
	return { day, dusk: 1 - day - deep, night: deep };
}

/** Le ciel : dégradé du jour, du soir ou de la nuit, étoiles, nuages, soleil ou
 *  lune (`disc` : sa place, x et y, loin derrière l'école) */
export const Sky: React.FC<{ night: number; animate: boolean; disc: readonly [number, number] }> = ({ night, animate, disc }) => {
	const t = useOwnedTextures(() => ({
		day: skyTexture("day"),
		dusk: skyTexture("dusk"),
		night: skyTexture("night"),
		stars: starsTexture(),
		clouds: cloudsTexture(),
		glow: glowTexture(),
		moon: moonTexture(),
	}));
	const starsMat = useRef<THREE.MeshBasicMaterial>(null);
	const weights = skyWeights(night);
	/// Une couche transparente, ou cachée par celle du dessus, n'est pas dessinée ;
	/// le bleu du jour est peint en dernier, là où rien ne le cache
	const dark = weights.night > 0;
	const shown = { day: weights.day > 0, dusk: weights.day < 1 && weights.night < 1, night: dark };

	useFrame(({ clock }, delta) => {
		if (!animate) return;
		t.clouds.offset.x = (t.clouds.offset.x + frameStep(delta) * 0.0035) % 1;
		if (starsMat.current) {
			starsMat.current.opacity = weights.night * (0.8 + 0.2 * Math.sin(clock.elapsedTime * 1.7));
		}
	});

	return (
		<group>
			{(["day", "dusk", "night"] as const).map((kind, i) => (
				<mesh key={kind} visible={shown[kind]} position={[0.75, 8, -12 + i * 0.01]} renderOrder={i === 0 ? 2 : i - 10}>
					<planeGeometry args={[64, 32]} />
					<meshBasicMaterial
						map={t[kind]}
						transparent={i > 0}
						opacity={i === 0 ? 1 : weights[kind] + (kind === "night" ? 0 : weights.night)}
						depthWrite={false}
						toneMapped={false}
						fog={false}
					/>
				</mesh>
			))}
			<mesh visible={dark} position={[0.75, 9, -11.9]} renderOrder={-6}>
				<planeGeometry args={[64, 16]} />
				<meshBasicMaterial
					ref={starsMat}
					map={t.stars}
					transparent
					opacity={weights.night}
					depthWrite={false}
					toneMapped={false}
				/>
			</mesh>
			{/* Soleil le jour, croissant de lune la nuit, au-dessus du toit */}
			<sprite position={[disc[0], disc[1], -11.5]} scale={[2.8, 2.8, 1]} renderOrder={-5}>
				<spriteMaterial
					map={t.glow}
					color={night > 0.5 ? "#C9D4FF" : "#FFF0B0"}
					transparent
					opacity={0.85 - Math.abs(night - 0.5) * 0.4}
					depthWrite={false}
					toneMapped={false}
				/>
			</sprite>
			<mesh visible={weights.night < 1} position={[disc[0], disc[1], -11.4]} renderOrder={-4}>
				<circleGeometry args={[0.48, 32]} />
				<meshBasicMaterial color="#FFE27A" transparent opacity={1 - weights.night} depthWrite={false} toneMapped={false} />
			</mesh>
			<sprite visible={dark} position={[disc[0], disc[1], -11.35]} scale={[1.31, 1.31, 1]} renderOrder={-3}>
				<spriteMaterial map={t.moon} transparent opacity={weights.night} depthWrite={false} toneMapped={false} />
			</sprite>
			<mesh position={[0.75, 7.6, -11.2]} renderOrder={-2}>
				<planeGeometry args={[64, 10]} />
				<meshBasicMaterial
					map={t.clouds}
					transparent
					opacity={0.95 - weights.night * 0.75}
					color={night > 0.5 ? "#8E96C8" : "#FFFFFF"}
					depthWrite={false}
					toneMapped={false}
				/>
			</mesh>
		</group>
	);
};

/* ============================================================== PETITES BÊTES */

/** Deux papillons le jour, des lucioles la nuit */
export const Critters: React.FC<{ night: number; animate: boolean }> = ({ night, animate }) => {
	const t = useOwnedTextures(() => ({ orange: wingTexture("#FF8A4C"), yellow: wingTexture("#FFD34D") }));
	const flies = useRef<THREE.Group[]>([]);
	const wings = useRef<THREE.Group[]>([]);
	const paths = useMemo(
		() => [
			{ c: new THREE.Vector3(-2.4, 0.9, 1.1), rx: 0.9, rz: 0.5, speed: 0.6, phase: 0 },
			{ c: new THREE.Vector3(2.4, 1.0, 1.3), rx: 1.1, rz: 0.6, speed: 0.5, phase: 2 },
		],
		[],
	);
	const prev = useMemo(() => paths.map(() => new THREE.Vector3()), [paths]);

	useFrame(({ clock }) => {
		const time = clock.elapsedTime;
		paths.forEach((p, i) => {
			const fly = flies.current[i];
			if (!fly) return;
			const a = animate ? time * p.speed + p.phase : p.phase;
			fly.position.set(
				p.c.x + Math.sin(a) * p.rx,
				p.c.y + Math.sin(a * 2.3) * 0.18,
				p.c.z + Math.cos(a * 0.8) * p.rz,
			);
			const dx = fly.position.x - prev[i].x;
			const dz = fly.position.z - prev[i].z;
			if (Math.abs(dx) + Math.abs(dz) > 1e-4) fly.rotation.y = Math.atan2(dx, dz);
			prev[i].copy(fly.position);
			const flap = animate ? Math.sin(time * 22 + i) * 0.9 : 0.4;
			const left = wings.current[i * 2];
			const right = wings.current[i * 2 + 1];
			if (left) left.rotation.z = 0.25 + flap;
			if (right) right.rotation.z = -0.25 - flap;
		});
	});

	const dayOpacity = THREE.MathUtils.clamp(1 - night * 1.6, 0, 1);
	return (
		<group>
			{dayOpacity > 0.05 &&
				paths.map((_, i) => (
					<group
						key={i}
						ref={(group) => {
							if (group) flies.current[i] = group;
						}}
						scale={0.85}
					>
						<mesh rotation-x={Math.PI / 2}>
							<capsuleGeometry args={[0.012, 0.09, 4, 6]} />
							<meshBasicMaterial color="#2A1810" />
						</mesh>
						{/* Deux ailes à plat, articulées sur le corps (axe avant-arrière) */}
						{[1, -1].map((side, k) => (
							<group
								key={side}
								ref={(group) => {
									if (group) wings.current[i * 2 + k] = group;
								}}
							>
								<mesh position={[side * 0.08, 0, 0]} rotation-x={-Math.PI / 2} scale={[side, 1, 1]}>
									<planeGeometry args={[0.16, 0.16]} />
									<meshBasicMaterial
										map={i ? t.yellow : t.orange}
										side={THREE.DoubleSide}
										transparent
										alphaTest={0.4}
										opacity={dayOpacity}
									/>
								</mesh>
							</group>
						))}
					</group>
				))}
			{animate && night > 0.25 && (
				<Sparkles
					count={26}
					scale={[9, 1.4, 3]}
					position={[0.75, 0.75, 1.3]}
					size={3.2}
					speed={0.35}
					opacity={Math.min(1, (night - 0.25) * 1.6)}
					color="#FFE58A"
				/>
			)}
		</group>
	);
};

/* ============================================================== PASTILLE */

/** Pastille ronde qui flotte au-dessus d'un objet (missions restantes, courrier) */
export const FloatingBadge: React.FC<{
	value: string;
	position: [number, number, number];
	animate: boolean;
	phase?: number;
	/** Masquée pendant le gros plan (elle passerait devant tout) */
	hidden?: () => boolean;
}> = ({ value, position, animate, phase = 0, hidden }) => {
	const [badge] = useState(() => countBadgeTexture());
	useEffect(() => () => badge.texture.dispose(), [badge]);
	useEffect(() => badge.update(value), [badge, value]);
	const sprite = useRef<THREE.Sprite>(null);
	useFrame(({ clock }) => {
		if (!sprite.current) return;
		sprite.current.visible = !hidden?.();
		const time = clock.elapsedTime + phase;
		sprite.current.position.y = position[1] + (animate ? Math.sin(time * 2.4) * 0.05 : 0);
		const pulse = animate ? 1 + Math.max(0, Math.sin(time * 2.4)) * 0.06 : 1;
		sprite.current.scale.set(0.34 * pulse, 0.34 * pulse, 1);
	});
	if (!value) return null;
	return (
		<sprite ref={sprite} position={position} scale={[0.34, 0.34, 1]} renderOrder={5}>
			<spriteMaterial map={badge.texture} transparent depthTest={false} toneMapped={false} />
		</sprite>
	);
};
