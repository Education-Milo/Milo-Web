import React, { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Sky } from "@features/home/components/miloSchool/miloSchool.decor";
import { Snowfall, type SnowArea } from "@features/home/components/miloSchool/miloSchool.seasons";
import { glowTexture, useOwnedTextures } from "@features/home/components/miloSchool/miloSchool.textures";
import type { PodiumModel } from "@features/leaderboard/components/podium.model";
import { LANTERNS, floorAt } from "@features/leaderboard/components/podium.plan";
import { LEADERBOARD_CHRISTMAS } from "@features/leaderboard/utils/leaderboardTheme";

/// Décor de la remise des prix, devant la forêt de Milo. Tout ce qui ne bouge
/// pas est dessiné et éclairé dans Blender (voir podium.model) ; ici, ce qui
/// l'habille : le ciel, les lueurs de la nuit, la neige, le nom du classement
/// à la craie, les confettis.

/// Couleurs de la charte (brand.css)
export const PALETTE = {
	orange: "#FF541D",
	pompon: "#FCB218",
	creme: "#FFF4E5",
	vert: "#3A5A2C",
	ciel: "#5BC0F8",
} as const;
const FESTIVE = [PALETTE.orange, PALETTE.pompon, PALETTE.creme, PALETTE.vert, PALETTE.ciel];

/* ============================================================== DÉCOR */

/// Soleil et lune, au-dessus des arbres, là où aucune carte de la page ne les cache
const SKY_DISC = { wide: [3.3, 5.8], narrow: [3.2, 6.6] } as const;
/// Noël : la neige tombe sur toute la scène, jusqu'à la caméra
const SNOW_AREA: SnowArea = { x0: -8, x1: 8, y0: 0, y1: 7.5, z0: -4, z1: 7 };
/// (caméra bien plus loin que dans la cour de l'accueil : flocons plus gros)
const SNOWFLAKE_SIZE = 0.2;
/// Le bonhomme de neige, sur un écran en hauteur : devant l'estrade, à gauche de l'allée
const SNOWMAN_IN_FRONT = [1.5, 0, 2.24] as const;

/** Halos des deux lanternes du portique, allumées la nuit */
const LanternGlows: React.FC<{ night: number }> = ({ night }) => {
	const t = useOwnedTextures(() => ({ glow: glowTexture() }));
	return (
		night > 0.01 &&
		LANTERNS.map(([x, y, z]) => (
			<sprite key={x} position={[x, y, z]} scale={[2.2, 2.2, 1]}>
				<spriteMaterial
					map={t.glow}
					color="#FFB95C"
					transparent
					opacity={night * 0.5}
					depthWrite={false}
					blending={THREE.AdditiveBlending}
					toneMapped={false}
				/>
			</sprite>
		))
	);
};

/// Le plan de l'ardoise, relevé dans Blender : un peu penché, tourné vers le podium
const SLATE = new THREE.Matrix4().set(
	0.898, -0.0435, 0.2744, -3.3744,
	0, 0.9284, 0.147, 1.6138,
	-0.2778, -0.1405, 0.887, 0.138,
	0, 0, 0, 1,
);
const CHALK = '78px "Luckiest Guy", "Fredoka", sans-serif';

/** Le nom du classement affiché, à la craie sous le titre de l'ardoise */
const SlateSubtitle: React.FC<{ text: string; night: number }> = ({ text, night }) => {
	const texture = useMemo(() => {
		const canvas = document.createElement("canvas");
		canvas.width = 512;
		canvas.height = 128;
		const drawn = new THREE.CanvasTexture(canvas);
		drawn.colorSpace = THREE.SRGBColorSpace;
		drawn.anisotropy = 4;
		return drawn;
	}, []);
	useEffect(() => () => texture.dispose(), [texture]);
	useEffect(() => {
		let cancelled = false;
		const draw = () => {
			const ctx = (texture.image as HTMLCanvasElement).getContext("2d");
			if (cancelled || !ctx) return;
			ctx.clearRect(0, 0, 512, 128);
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.font = CHALK;
			ctx.fillStyle = "#FFCB4D";
			ctx.fillText(text, 256, 70);
			texture.needsUpdate = true;
		};
		draw();
		document.fonts?.load(CHALK).then(draw, () => undefined);
		return () => {
			cancelled = true;
		};
	}, [texture, text]);
	/// La nuit, éclairée comme l'ardoise par la lampe du portique
	const light = useMemo(() => new THREE.Color("#FFFFFF").lerp(new THREE.Color("#C9A27C"), night), [night]);
	return (
		<group matrixAutoUpdate={false} matrix={SLATE}>
			<mesh position={[0, -0.045, 0.024]}>
				<planeGeometry args={[1.12, 0.28]} />
				<meshBasicMaterial map={texture} color={light} transparent depthWrite={false} toneMapped={false} />
			</mesh>
		</group>
	);
};

interface PodiumDecorProps {
	model: PodiumModel;
	/** 0 : plein jour, 1 : pleine nuit */
	night: number;
	animate: boolean;
	/** Décoré pour Noël */
	snowy: boolean;
	/** Écran en hauteur (voir isNarrow) */
	narrow: boolean;
	/** Écrit sur l'ardoise, sous « Classement » */
	subtitle: string;
}

/** Tout le décor, sauf les marches du podium (elles montent à l'arrivée) */
export const PodiumDecor: React.FC<PodiumDecorProps> = ({ model, night, animate, snowy, narrow, subtitle }) => (
	<>
		<Sky night={night} animate={animate} disc={narrow ? SKY_DISC.narrow : SKY_DISC.wide} />
		{model.scenery.map((object) => (
			<primitive key={object.uuid} object={object} />
		))}
		{model.slate && (
			<group visible={!narrow}>
				<primitive object={model.slate} />
				<SlateSubtitle text={subtitle} night={night} />
			</group>
		)}
		{model.snowman && (
			<group position={narrow ? SNOWMAN_IN_FRONT : [0, 0, 0]}>
				<primitive object={model.snowman} />
			</group>
		)}
		<LanternGlows night={night} />
		{snowy && animate && (
			<Snowfall count={LEADERBOARD_CHRISTMAS.snowflakes} night={night} animate={animate} area={SNOW_AREA} size={SNOWFLAKE_SIZE} />
		)}
	</>
);

/* ============================================================== CONFETTIS */

const CONFETTI_COUNT = 160;

/// Pluie de confettis qui retombent sur l'estrade et la pelouse, puis y
/// restent posés. `burst` : chaque nouvelle valeur relance une pluie.
export const Confetti: React.FC<{ burst: number; snowy: boolean }> = ({ burst, snowy }) => {
	const mesh = useRef<THREE.InstancedMesh>(null);
	/// Sur la pelouse, ils se posent en haut des brins d'herbe, ou sur la neige
	const lawn = snowy ? 0.05 : 0.13;
	const parts = useMemo(
		() =>
			Array.from({ length: CONFETTI_COUNT }, () => ({
				pos: new THREE.Vector3(),
				vel: 0,
				spin: new THREE.Vector3(),
				rot: new THREE.Euler(),
				sway: 0,
				phase: 0,
				landed: true,
			})),
		[],
	);
	const geometry = useMemo(() => new THREE.PlaneGeometry(0.07, 0.11), []);
	useEffect(() => () => geometry.dispose(), [geometry]);
	/// Une pluie est en cours ; une fois tout posé, plus rien à recalculer
	const falling = useRef(false);
	const tmp = useMemo(() => ({ matrix: new THREE.Matrix4(), quat: new THREE.Quaternion(), scale: new THREE.Vector3(1, 1, 1) }), []);

	useEffect(() => {
		const m = mesh.current;
		if (!m) return;
		const color = new THREE.Color();
		for (let i = 0; i < CONFETTI_COUNT; i++) m.setColorAt(i, color.set(FESTIVE[i % FESTIVE.length]));
		if (m.instanceColor) m.instanceColor.needsUpdate = true;
		(m.material as THREE.Material).needsUpdate = true;
	}, []);

	useEffect(() => {
		if (burst === 0) return;
		const r = Math.random;
		parts.forEach((p) => {
			p.pos.set((r() - 0.5) * 8.5, 5 + r() * 3.5, (r() - 0.5) * 3.4 + 0.3);
			p.vel = 0.9 + r() * 0.8;
			p.spin.set((r() - 0.5) * 8, (r() - 0.5) * 6, (r() - 0.5) * 8);
			p.rot.set(r() * 6, r() * 6, r() * 6);
			p.sway = 0.2 + r() * 0.4;
			p.phase = r() * 6;
			p.landed = false;
		});
		falling.current = true;
		if (mesh.current) mesh.current.visible = true;
	}, [burst, parts]);

	useFrame(({ clock }, delta) => {
		const m = mesh.current;
		if (!m || !falling.current) return;
		const dt = Math.min(delta, 0.05);
		const { matrix, quat, scale } = tmp;
		const t = clock.elapsedTime;
		let moving = false;
		parts.forEach((p, i) => {
			if (!p.landed) {
				moving = true;
				p.pos.y -= p.vel * dt;
				p.pos.x += Math.sin(t * 2 + p.phase) * p.sway * dt;
				p.rot.x += p.spin.x * dt;
				p.rot.y += p.spin.y * dt;
				p.rot.z += p.spin.z * dt;
				const floor = floorAt(p.pos.x, p.pos.z, lawn) + 0.012;
				if (p.pos.y <= floor) {
					p.pos.y = floor;
					p.rot.set(-Math.PI / 2, 0, p.rot.z);
					p.landed = true;
				}
			}
			quat.setFromEuler(p.rot);
			matrix.compose(p.pos, quat, scale);
			m.setMatrixAt(i, matrix);
		});
		m.instanceMatrix.needsUpdate = true;
		if (!moving) falling.current = false;
	});

	return (
		<instancedMesh ref={mesh} args={[geometry, undefined, CONFETTI_COUNT]} visible={false} frustumCulled={false}>
			<meshStandardMaterial side={THREE.DoubleSide} roughness={0.6} />
		</instancedMesh>
	);
};
