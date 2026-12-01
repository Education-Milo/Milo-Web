import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import * as THREE from "three";
import {
	cloudsTexture,
	glowTexture,
	grassTexture,
	skyTexture,
} from "@features/home/components/miloSchool/miloSchool.textures";

/// Décor de la remise des prix, dans la cour de l'école de Milo : mêmes
/// textures dessinées que l'accueil (ciel, nuages, pelouse), plus l'estrade,
/// l'ardoise, les fanions, les ballons et les confettis.

export const STAGE = { width: 9.6, depth: 3.6, height: 0.32 } as const;

/// Couleurs de la charte (brand.css)
export const PALETTE = {
	orange: "#FF541D",
	pompon: "#FCB218",
	creme: "#FFF4E5",
	vert: "#3A5A2C",
	braise: "#C73A0C",
	wood: "#B9733F",
	woodDark: "#7A4523",
	ciel: "#5BC0F8",
} as const;
const FESTIVE = [PALETTE.orange, PALETTE.pompon, PALETTE.creme, PALETTE.vert, PALETTE.ciel];

function seeded(seed: number) {
	let s = seed;
	return () => {
		s = (s * 16807) % 2147483647;
		return (s - 1) / 2147483646;
	};
}

function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext("2d");
	if (ctx) draw(ctx);
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.anisotropy = 4;
	return texture;
}

/** Textures créées une fois par scène, libérées au démontage */
function useOwnedTextures<T extends Record<string, THREE.Texture>>(create: () => T): T {
	const [textures] = useState(create);
	useEffect(() => () => Object.values(textures).forEach((texture) => texture.dispose()), [textures]);
	return textures;
}

/** Planches de l'estrade */
function planksTexture() {
	const texture = canvasTexture(256, 256, (ctx) => {
		const rand = seeded(9);
		for (let row = 0; row < 8; row++) {
			const shade = 178 + Math.round(rand() * 22);
			ctx.fillStyle = `rgb(${shade + 22}, ${shade - 50}, ${shade - 110})`;
			ctx.fillRect(0, row * 32, 256, 32);
			ctx.fillStyle = "rgba(90, 45, 15, 0.35)";
			ctx.fillRect(0, row * 32, 256, 2);
			const cut = rand() * 256;
			ctx.fillRect(cut, row * 32, 2, 32);
			for (let i = 0; i < 6; i++) {
				ctx.strokeStyle = "rgba(120, 60, 20, 0.12)";
				ctx.beginPath();
				const y = row * 32 + 6 + rand() * 20;
				ctx.moveTo(0, y);
				ctx.bezierCurveTo(80, y + 3, 170, y - 3, 256, y + 1);
				ctx.stroke();
			}
		}
	});
	texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
	texture.repeat.set(3, 1.2);
	return texture;
}

/** Jupe de l'estrade : bandes orange et crème */
function skirtTexture() {
	const texture = canvasTexture(128, 32, (ctx) => {
		ctx.fillStyle = PALETTE.orange;
		ctx.fillRect(0, 0, 128, 32);
		ctx.fillStyle = PALETTE.creme;
		ctx.fillRect(64, 0, 64, 32);
		ctx.fillStyle = "rgba(0, 0, 0, 0.12)";
		ctx.fillRect(0, 28, 128, 4);
	});
	texture.wrapS = THREE.RepeatWrapping;
	texture.repeat.set(12, 1);
	return texture;
}

const CHALK_FONT = "'Luckiest Guy', 'Fredoka', system-ui, sans-serif";

/** Ardoise du chevalet : « Classement » écrit à la craie */
function boardTexture(subtitle: string) {
	const draw = (ctx: CanvasRenderingContext2D) => {
		const { width, height } = ctx.canvas;
		ctx.fillStyle = "#2B4520";
		ctx.fillRect(0, 0, width, height);
		const rand = seeded(31);
		for (let i = 0; i < 12; i++) {
			ctx.strokeStyle = `rgba(255, 255, 255, ${0.03 + rand() * 0.04})`;
			ctx.lineWidth = 12 + rand() * 18;
			ctx.beginPath();
			const y = rand() * height;
			ctx.moveTo(rand() * 40, y);
			ctx.quadraticCurveTo(width / 2, y + (rand() - 0.5) * 40, width - rand() * 40, y + (rand() - 0.5) * 30);
			ctx.stroke();
		}
		ctx.fillStyle = "#FFFDF2";
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.shadowColor = "rgba(255, 255, 255, 0.35)";
		ctx.shadowBlur = 6;
		ctx.font = `76px ${CHALK_FONT}`;
		ctx.fillText("Classement", width / 2, height * 0.36);
		ctx.font = `44px ${CHALK_FONT}`;
		ctx.fillStyle = "#FCB218";
		ctx.fillText(subtitle, width / 2, height * 0.6);
		ctx.shadowBlur = 0;
		ctx.strokeStyle = "#FF8A4C";
		ctx.lineWidth = 6;
		ctx.lineCap = "round";
		ctx.beginPath();
		ctx.moveTo(width * 0.24, height * 0.76);
		ctx.quadraticCurveTo(width * 0.5, height * 0.82, width * 0.76, height * 0.76);
		ctx.stroke();
		/// Petites étoiles à la craie
		const star = (cx: number, cy: number, r: number) => {
			ctx.strokeStyle = "rgba(255, 253, 242, 0.85)";
			ctx.lineWidth = 4;
			ctx.beginPath();
			for (let i = 0; i < 5; i++) {
				const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
				ctx[i ? "lineTo" : "moveTo"](cx + Math.cos(a) * r, cy + Math.sin(a) * r);
			}
			ctx.closePath();
			ctx.stroke();
		};
		star(width * 0.1, height * 0.16, 18);
		star(width * 0.9, height * 0.84, 14);
	};
	const texture = canvasTexture(512, 384, draw);
	void document.fonts?.load(`76px ${CHALK_FONT}`).then(() => {
		const ctx = (texture.image as HTMLCanvasElement).getContext("2d");
		if (!ctx) return;
		draw(ctx);
		texture.needsUpdate = true;
	});
	return texture;
}

/* ============================================================== CIEL, ARBRES, PELOUSE */

export const Backdrop: React.FC<{ animate: boolean }> = ({ animate }) => {
	const t = useOwnedTextures(() => ({
		sky: skyTexture("day"),
		clouds: cloudsTexture(),
		glow: glowTexture(),
		grass: grassTexture(),
	}));
	const trees = useLoader(THREE.TextureLoader, "/classroom/exterieur/arbres.webp");
	useMemo(() => {
		trees.colorSpace = THREE.SRGBColorSpace;
		trees.wrapS = THREE.RepeatWrapping;
		trees.repeat.x = 1.4;
	}, [trees]);

	useFrame((_, delta) => {
		if (animate) t.clouds.offset.x = (t.clouds.offset.x + Math.min(delta, 0.1) * 0.004) % 1;
	});

	return (
		<group>
			<mesh position={[0, 9, -16]} renderOrder={-10}>
				<planeGeometry args={[90, 34]} />
				<meshBasicMaterial map={t.sky} depthWrite={false} toneMapped={false} />
			</mesh>
			<sprite position={[-6.5, 8.2, -15.5]} scale={[4.2, 4.2, 1]} renderOrder={-9}>
				<spriteMaterial map={t.glow} color="#FFF0B0" transparent opacity={0.85} depthWrite={false} toneMapped={false} />
			</sprite>
			<mesh position={[-6.5, 8.2, -15.4]} renderOrder={-8}>
				<circleGeometry args={[0.75, 32]} />
				<meshBasicMaterial color="#FFE27A" depthWrite={false} toneMapped={false} />
			</mesh>
			<mesh position={[0, 7.4, -15.2]} renderOrder={-7}>
				<planeGeometry args={[90, 12]} />
				<meshBasicMaterial map={t.clouds} transparent opacity={0.95} depthWrite={false} toneMapped={false} />
			</mesh>
			<mesh position={[0, 2.1, -11]} renderOrder={-6}>
				<planeGeometry args={[60, 6.4]} />
				<meshBasicMaterial map={trees} transparent depthWrite={false} toneMapped={false} />
			</mesh>
			<mesh rotation-x={-Math.PI / 2} position={[0, 0, -2]}>
				<planeGeometry args={[80, 30]} />
				<meshStandardMaterial map={t.grass} roughness={1} />
			</mesh>
		</group>
	);
};

/* ============================================================== ESTRADE */

export const Stage: React.FC = () => {
	const t = useOwnedTextures(() => ({ planks: planksTexture(), skirt: skirtTexture(), glow: glowTexture() }));
	return (
		<group>
			{/* Ombre douce sur l'herbe */}
			<mesh rotation-x={-Math.PI / 2} position={[0, 0.01, 0.1]}>
				<planeGeometry args={[STAGE.width + 2.4, STAGE.depth + 2]} />
				<meshBasicMaterial map={t.glow} color="#1E3A10" transparent opacity={0.45} depthWrite={false} />
			</mesh>
			<mesh position={[0, STAGE.height / 2, 0]}>
				<boxGeometry args={[STAGE.width, STAGE.height, STAGE.depth]} />
				<meshStandardMaterial color={PALETTE.woodDark} roughness={0.9} />
			</mesh>
			<mesh rotation-x={-Math.PI / 2} position={[0, STAGE.height + 0.002, 0]}>
				<planeGeometry args={[STAGE.width, STAGE.depth]} />
				<meshStandardMaterial map={t.planks} roughness={0.8} />
			</mesh>
			<mesh position={[0, STAGE.height / 2, STAGE.depth / 2 + 0.004]}>
				<planeGeometry args={[STAGE.width, STAGE.height]} />
				<meshStandardMaterial map={t.skirt} roughness={0.9} />
			</mesh>
			{/* Marches devant l'estrade */}
			{[0, 1].map((i) => (
				<mesh key={i} position={[0, (STAGE.height / 2) * (1 - i * 0.5) * 0.5 + 0.04 * (1 - i), STAGE.depth / 2 + 0.25 + i * 0.25]}>
					<boxGeometry args={[1.6, STAGE.height * (i ? 0.33 : 0.66), 0.5]} />
					<meshStandardMaterial color={i ? PALETTE.creme : "#E9D2B5"} roughness={0.85} />
				</mesh>
			))}
		</group>
	);
};

/* ============================================================== ARDOISE SUR CHEVALET */

export const Easel: React.FC<{ position: [number, number, number]; rotationY?: number; subtitle: string }> = ({
	position,
	rotationY = 0,
	subtitle,
}) => {
	const t = useOwnedTextures(() => ({ board: boardTexture(subtitle) }));
	return (
		<group position={position} rotation-y={rotationY}>
			{/* Pieds */}
			{[-0.62, 0.62].map((x) => (
				<mesh key={x} position={[x, 1.1, 0.08]} rotation-z={x > 0 ? -0.06 : 0.06}>
					<boxGeometry args={[0.09, 2.3, 0.09]} />
					<meshStandardMaterial color={PALETTE.woodDark} roughness={0.85} />
				</mesh>
			))}
			<mesh position={[0, 1.05, -0.45]} rotation-x={-0.35}>
				<boxGeometry args={[0.08, 2.2, 0.08]} />
				<meshStandardMaterial color={PALETTE.woodDark} roughness={0.85} />
			</mesh>
			{/* Cadre et ardoise */}
			<mesh position={[0, 1.55, 0.12]}>
				<boxGeometry args={[1.62, 1.26, 0.08]} />
				<meshStandardMaterial color={PALETTE.wood} roughness={0.8} />
			</mesh>
			<mesh position={[0, 1.55, 0.165]}>
				<planeGeometry args={[1.46, 1.1]} />
				<meshStandardMaterial map={t.board} roughness={0.95} />
			</mesh>
			{/* Rebord à craies */}
			<mesh position={[0, 0.9, 0.2]}>
				<boxGeometry args={[1.5, 0.05, 0.14]} />
				<meshStandardMaterial color={PALETTE.wood} roughness={0.8} />
			</mesh>
			<mesh position={[0.3, 0.94, 0.22]} rotation-z={Math.PI / 2}>
				<cylinderGeometry args={[0.02, 0.02, 0.16, 8]} />
				<meshStandardMaterial color="#FFFDF2" roughness={1} />
			</mesh>
		</group>
	);
};

/* ============================================================== FANIONS */

/** Guirlande de fanions entre deux mâts, qui ondule au vent */
export const Bunting: React.FC<{ from: [number, number, number]; to: [number, number, number]; sag: number; seed: number; animate: boolean }> = ({
	from,
	to,
	sag,
	seed,
	animate,
}) => {
	const flagRefs = useRef<(THREE.Mesh | null)[]>([]);
	/// (clé en texte : les tableaux de coordonnées sont recréés à chaque rendu du parent)
	const key = `${from.join()}|${to.join()}|${sag}`;
	const { points, rope, triangle } = useMemo(() => {
		const a = new THREE.Vector3(...from);
		const b = new THREE.Vector3(...to);
		const mid = a.clone().lerp(b, 0.5);
		mid.y -= sag;
		const c = new THREE.QuadraticBezierCurve3(a, mid, b);
		const n = Math.max(6, Math.round(a.distanceTo(b) / 0.42));
		const shape = new THREE.Shape();
		shape.moveTo(-0.16, 0);
		shape.lineTo(0.16, 0);
		shape.lineTo(0, -0.34);
		shape.closePath();
		return {
			points: Array.from({ length: n }, (_, i) => c.getPoint((i + 0.5) / n)),
			rope: new THREE.TubeGeometry(c, 40, 0.012, 5),
			triangle: new THREE.ShapeGeometry(shape),
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [key]);
	useEffect(() => () => {
		rope.dispose();
		triangle.dispose();
	}, [rope, triangle]);

	const colors = useMemo(() => {
		const r = seeded(seed);
		return points.map((_, i) => FESTIVE[(i + Math.floor(r() * 2)) % FESTIVE.length]);
	}, [points, seed]);

	useFrame(({ clock }) => {
		if (!animate) return;
		const t = clock.elapsedTime;
		flagRefs.current.forEach((flag, i) => {
			if (!flag) return;
			flag.rotation.x = Math.sin(t * 2.2 + i * 0.8 + seed) * 0.28;
			flag.rotation.z = Math.sin(t * 1.3 + i) * 0.05;
		});
	});

	return (
		<group>
			<mesh geometry={rope}>
				<meshStandardMaterial color="#F3F1E4" roughness={0.9} />
			</mesh>
			{points.map((p, i) => (
				<mesh
					key={i}
					ref={(el) => {
						flagRefs.current[i] = el;
					}}
					geometry={triangle}
					position={p}
				>
					<meshStandardMaterial color={colors[i]} side={THREE.DoubleSide} roughness={0.7} />
				</mesh>
			))}
		</group>
	);
};

/** Mât de bois peint qui porte les fanions */
export const Pole: React.FC<{ position: [number, number, number]; height: number }> = ({ position, height }) => (
	<group position={position}>
		<mesh position={[0, height / 2, 0]}>
			<cylinderGeometry args={[0.05, 0.06, height, 10]} />
			<meshStandardMaterial color={PALETTE.creme} roughness={0.7} />
		</mesh>
		<mesh position={[0, height + 0.08, 0]}>
			<sphereGeometry args={[0.1, 14, 10]} />
			<meshStandardMaterial color={PALETTE.orange} roughness={0.5} />
		</mesh>
	</group>
);

/* ============================================================== BALLONS */

interface BalloonSpec {
	offset: [number, number, number];
	color: string;
	phase: number;
}

/** Grappe de ballons attachée à un point, qui flotte doucement */
export const Balloons: React.FC<{ anchor: [number, number, number]; balloons: BalloonSpec[]; animate: boolean }> = ({
	anchor,
	balloons,
	animate,
}) => {
	const groups = useRef<(THREE.Group | null)[]>([]);
	const strings = useMemo(
		() =>
			balloons.map((b) => {
				const curve = new THREE.CatmullRomCurve3([
					new THREE.Vector3(0, 0, 0),
					new THREE.Vector3(b.offset[0] * 0.4 + 0.05, b.offset[1] * 0.5, b.offset[2] * 0.4),
					new THREE.Vector3(b.offset[0], b.offset[1] - 0.36, b.offset[2]),
				]);
				return new THREE.TubeGeometry(curve, 16, 0.007, 4);
			}),
		[balloons],
	);
	useEffect(() => () => strings.forEach((g) => g.dispose()), [strings]);

	useFrame(({ clock }) => {
		if (!animate) return;
		const t = clock.elapsedTime;
		groups.current.forEach((g, i) => {
			if (!g) return;
			const b = balloons[i];
			g.position.y = b.offset[1] + Math.sin(t * 1.4 + b.phase) * 0.06;
			g.rotation.z = Math.sin(t * 0.9 + b.phase) * 0.08;
		});
	});

	return (
		<group position={anchor}>
			{strings.map((g, i) => (
				<mesh key={i} geometry={g}>
					<meshBasicMaterial color="#F3F1E4" />
				</mesh>
			))}
			{balloons.map((b, i) => (
				<group
					key={i}
					ref={(el) => {
						groups.current[i] = el;
					}}
					position={b.offset}
				>
					<mesh scale={[0.3, 0.37, 0.3]}>
						<sphereGeometry args={[1, 24, 18]} />
						<meshStandardMaterial color={b.color} roughness={0.25} metalness={0.05} />
					</mesh>
					{/* Reflet */}
					<mesh position={[-0.1, 0.12, 0.24]} scale={[0.05, 0.08, 0.02]}>
						<sphereGeometry args={[1, 10, 8]} />
						<meshBasicMaterial color="#FFFFFF" transparent opacity={0.7} />
					</mesh>
					<mesh position={[0, -0.39, 0]} rotation-x={Math.PI}>
						<coneGeometry args={[0.04, 0.06, 8]} />
						<meshStandardMaterial color={b.color} roughness={0.4} />
					</mesh>
				</group>
			))}
		</group>
	);
};

/* ============================================================== BUISSONS */

const LEAVES = ["#4E8F3A", "#5FA046", "#3F7A30", "#6DB24F"];
const FLOWERS = ["#FF5A5A", "#FFD34D", "#FF8FC2", "#FFFFFF", "#FF8A4C"];

/** Buissons fleuris en boules instanciées : un seul appel de dessin */
export const Bushes: React.FC<{ spots: [number, number, number][] }> = ({ spots }) => {
	const leavesRef = useRef<THREE.InstancedMesh>(null);
	const petalsRef = useRef<THREE.InstancedMesh>(null);
	const { leaves, petals } = useMemo(() => {
		const l: { p: THREE.Vector3; s: number; c: string }[] = [];
		const f: { p: THREE.Vector3; s: number; c: string }[] = [];
		spots.forEach(([cx, cz, size], k) => {
			const r = seeded(11 + k * 7);
			const n = 6;
			for (let i = 0; i < n; i++) {
				const a = (i / n) * Math.PI * 2 + r();
				const d = i === 0 ? 0 : size * (0.45 + r() * 0.35);
				const s = size * (i === 0 ? 0.62 : 0.4 + r() * 0.2);
				l.push({ p: new THREE.Vector3(cx + Math.cos(a) * d, s * 0.8, cz + Math.sin(a) * d * 0.6), s, c: LEAVES[Math.floor(r() * LEAVES.length)] });
			}
			for (let i = 0; i < 6; i++) {
				const a = r() * Math.PI * 2;
				const d = size * (0.2 + r() * 0.6);
				f.push({
					p: new THREE.Vector3(cx + Math.cos(a) * d, size * (0.6 + r() * 0.5), cz + Math.sin(a) * d * 0.5 + size * 0.35),
					s: 0.06 + r() * 0.03,
					c: FLOWERS[Math.floor(r() * FLOWERS.length)],
				});
			}
		});
		return { leaves: l, petals: f };
	}, [spots]);

	useEffect(() => {
		const matrix = new THREE.Matrix4();
		const color = new THREE.Color();
		([
			[leavesRef.current, leaves],
			[petalsRef.current, petals],
		] as const).forEach(([mesh, items]) => {
			if (!mesh) return;
			items.forEach((item, i) => {
				matrix.makeScale(item.s, item.s * 0.92, item.s);
				matrix.setPosition(item.p);
				mesh.setMatrixAt(i, matrix);
				mesh.setColorAt(i, color.set(item.c));
			});
			mesh.instanceMatrix.needsUpdate = true;
			if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
			(mesh.material as THREE.Material).needsUpdate = true;
			mesh.computeBoundingSphere();
		});
	}, [leaves, petals]);

	return (
		<group>
			<instancedMesh ref={leavesRef} args={[undefined, undefined, leaves.length]}>
				<icosahedronGeometry args={[1, 2]} />
				<meshStandardMaterial roughness={0.9} />
			</instancedMesh>
			<instancedMesh ref={petalsRef} args={[undefined, undefined, petals.length]}>
				<icosahedronGeometry args={[1, 1]} />
				<meshStandardMaterial roughness={0.6} />
			</instancedMesh>
		</group>
	);
};

/* ============================================================== CONFETTIS */

const CONFETTI_COUNT = 160;

/// Pluie de confettis qui retombent sur l'estrade et la pelouse, puis y
/// restent posés. `burst` : chaque nouvelle valeur relance une pluie.
export const Confetti: React.FC<{ burst: number; floorAt: (x: number, z: number) => number }> = ({ burst, floorAt }) => {
	const mesh = useRef<THREE.InstancedMesh>(null);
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
			p.pos.set((r() - 0.5) * 8.5, 5 + r() * 3.5, (r() - 0.5) * 3.4);
			p.vel = 0.9 + r() * 0.8;
			p.spin.set((r() - 0.5) * 8, (r() - 0.5) * 6, (r() - 0.5) * 8);
			p.rot.set(r() * 6, r() * 6, r() * 6);
			p.sway = 0.2 + r() * 0.4;
			p.phase = r() * 6;
			p.landed = false;
		});
		if (mesh.current) mesh.current.visible = true;
	}, [burst, parts]);

	useFrame(({ clock }, delta) => {
		const m = mesh.current;
		if (!m || !m.visible) return;
		const dt = Math.min(delta, 0.05);
		const matrix = new THREE.Matrix4();
		const quat = new THREE.Quaternion();
		const scale = new THREE.Vector3(1, 1, 1);
		const t = clock.elapsedTime;
		parts.forEach((p, i) => {
			if (!p.landed) {
				p.pos.y -= p.vel * dt;
				p.pos.x += Math.sin(t * 2 + p.phase) * p.sway * dt;
				p.rot.x += p.spin.x * dt;
				p.rot.y += p.spin.y * dt;
				p.rot.z += p.spin.z * dt;
				const floor = floorAt(p.pos.x, p.pos.z) + 0.006;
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
	});

	return (
		<instancedMesh ref={mesh} args={[geometry, undefined, CONFETTI_COUNT]} visible={false} frustumCulled={false}>
			<meshStandardMaterial side={THREE.DoubleSide} roughness={0.6} />
		</instancedMesh>
	);
};
