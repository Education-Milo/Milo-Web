import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { heroBounds, heroState } from "@features/landing/lib/heroState";
import HeroContactShadow from "@features/landing/components/Hero/HeroContactShadow.component";

/// Jouets 3D procéduraux qui flottent autour de Milo (palette de la charte).
/// Ils suivent la souris, tournent plus vite au survol, et se rangent quand on
/// quitte le hero (heroState.progress). Ils tiennent toujours dans la place
/// libre autour de Milo (heroBounds), quelle que soit la taille de l'écran.

const C = {
	creme: "#F6EBDF",
	sable: "#F1D2B2",
	mandarine: "#F4922A",
	orange: "#F36B16",
	milo: "#FF541D",
	vermillon: "#ED3C1D",
	ink: "#2A1A10",
	gold: "#F7A928",
	goldLight: "#FFC24A",
};

/// Matériau "jouet" : plastique verni
type ToyProps = { color: string; attach?: string } & Partial<THREE.MeshPhysicalMaterialParameters>;

const Toy: React.FC<ToyProps> = ({ color, ...rest }) => (
	<meshPhysicalMaterial color={color} roughness={0.38} clearcoat={0.8} clearcoatRoughness={0.25} {...rest} />
);

function useStarGeometry(outer = 0.2, inner = 0.09, depth = 0.08) {
	return useMemo(() => {
		const shape = new THREE.Shape();
		for (let i = 0; i < 10; i++) {
			const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
			const radius = i % 2 ? inner : outer;
			const x = Math.cos(angle) * radius;
			const y = Math.sin(angle) * radius;
			if (i) shape.lineTo(x, y);
			else shape.moveTo(x, y);
		}
		const geometry = new THREE.ExtrudeGeometry(shape, {
			depth,
			bevelEnabled: true,
			bevelThickness: 0.03,
			bevelSize: 0.025,
			bevelSegments: 4,
		});
		geometry.center();
		return geometry;
	}, [outer, inner, depth]);
}

const Star: React.FC = () => {
	const geometry = useStarGeometry();
	return (
		<mesh geometry={geometry}>
			<Toy color={C.mandarine} />
		</mesh>
	);
};

const Coin: React.FC = () => {
	const star = useStarGeometry(0.08, 0.035, 0.02);
	return (
		<group rotation={[Math.PI / 2, 0, 0]}>
			<mesh>
				<cylinderGeometry args={[0.2, 0.2, 0.06, 48]} />
				<Toy color={C.gold} metalness={0.55} roughness={0.3} />
			</mesh>
			<mesh>
				<cylinderGeometry args={[0.15, 0.15, 0.07, 48]} />
				<Toy color={C.goldLight} metalness={0.5} roughness={0.28} />
			</mesh>
			<mesh geometry={star} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.045, 0]}>
				<Toy color={C.milo} />
			</mesh>
		</group>
	);
};

const Pencil: React.FC = () => (
	<group>
		<mesh>
			<cylinderGeometry args={[0.07, 0.07, 0.62, 6]} />
			<Toy color={C.orange} />
		</mesh>
		<mesh position={[0, -0.39, 0]} rotation={[Math.PI, 0, 0]}>
			<coneGeometry args={[0.07, 0.16, 6]} />
			<Toy color={C.sable} clearcoat={0.2} />
		</mesh>
		<mesh position={[0, -0.46, 0]} rotation={[Math.PI, 0, 0]}>
			<coneGeometry args={[0.026, 0.06, 12]} />
			<Toy color={C.ink} />
		</mesh>
		<mesh position={[0, 0.345, 0]}>
			<cylinderGeometry args={[0.072, 0.072, 0.07, 24]} />
			<Toy color="#C9C2B8" metalness={0.8} roughness={0.25} />
		</mesh>
		<mesh position={[0, 0.42, 0]}>
			<cylinderGeometry args={[0.068, 0.068, 0.08, 24]} />
			<Toy color="#F7A6A0" />
		</mesh>
	</group>
);

/// Couverture : bloc arrondi. La tranche des pages (côté +x) en sort très
/// légèrement. Pages et couverture ne doivent jamais partager un plan : deux
/// faces confondues se disputent chaque pixel (z-fighting) et la tranche
/// se couvre de rayures dès que le livre tourne.
const BOOK = { width: 0.62, height: 0.1, depth: 0.44, radius: 0.03 };
/// Saillie de la tranche hors de la couverture
const PAGES_PROUD = 0.004;
/// Les pages restent dans la partie plate de la tranche (hors arrondis), sinon
/// leurs coins percent la couverture
const PAGES = {
	width: 0.56,
	height: BOOK.height - 2 * BOOK.radius + 0.024,
	depth: BOOK.depth - 2 * BOOK.radius - 0.004,
};
const PAGES_X = BOOK.width / 2 + PAGES_PROUD - PAGES.width / 2;

const Book: React.FC<{ cover: string; y: number; rotation: number }> = ({ cover, y, rotation }) => (
	<group position={[0, y, 0]} rotation={[0, rotation, 0]}>
		<RoundedBox args={[BOOK.width, BOOK.height, BOOK.depth]} radius={BOOK.radius} smoothness={3}>
			<Toy color={cover} />
		</RoundedBox>
		<mesh position={[PAGES_X, 0, 0]}>
			<boxGeometry args={[PAGES.width, PAGES.height, PAGES.depth]} />
			<Toy color={C.creme} clearcoat={0} roughness={0.8} />
		</mesh>
	</group>
);

const Books: React.FC = () => (
	<group>
		<Book cover={C.vermillon} y={0} rotation={0.1} />
		<Book cover={C.mandarine} y={0.11} rotation={-0.25} />
		<Book cover={C.sable} y={0.22} rotation={0.2} />
	</group>
);

/// Texture d'une lettre en Luckiest Guy (dessinée une fois la police chargée)
function useLetterTexture(letter: string, background: string, color: string) {
	const [texture, setTexture] = useState<THREE.CanvasTexture | null>(null);
	useEffect(() => {
		let disposed = false;
		let created: THREE.CanvasTexture | null = null;
		document.fonts
			.load('80px "Luckiest Guy"')
			.catch(() => undefined)
			.then(() => {
				if (disposed) return;
				const canvas = document.createElement("canvas");
				canvas.width = canvas.height = 256;
				const ctx = canvas.getContext("2d");
				if (!ctx) return;
				ctx.fillStyle = background;
				ctx.fillRect(0, 0, 256, 256);
				ctx.fillStyle = color;
				ctx.font = '170px "Luckiest Guy", sans-serif';
				ctx.textAlign = "center";
				ctx.textBaseline = "middle";
				ctx.fillText(letter, 128, 146);
				created = new THREE.CanvasTexture(canvas);
				created.colorSpace = THREE.SRGBColorSpace;
				setTexture(created);
			});
		return () => {
			disposed = true;
			created?.dispose();
		};
	}, [letter, background, color]);
	return texture;
}

const LetterBlock: React.FC<{ letter: string; background: string; color: string }> = ({ letter, background, color }) => {
	const map = useLetterTexture(letter, background, color);
	// RoundedBoxGeometry de Three : UV par face (celles du RoundedBox de Drei ne couvrent pas la texture)
	const geometry = useMemo(() => new RoundedBoxGeometry(0.32, 0.32, 0.32, 4, 0.05), []);
	useEffect(() => () => geometry.dispose(), [geometry]);
	return (
		<mesh geometry={geometry}>
			{/* Nouveau matériau quand la texture arrive : un shader compilé sans map l'ignorerait */}
			<Toy key={map ? "textured" : "plain"} color={map ? "#ffffff" : background} map={map ?? undefined} />
		</mesh>
	);
};

const Planet: React.FC = () => (
	<group>
		<mesh>
			<sphereGeometry args={[0.17, 48, 32]} />
			<Toy color={C.sable} />
		</mesh>
		<mesh rotation={[Math.PI / 2.4, 0, 0]}>
			<torusGeometry args={[0.27, 0.025, 16, 64]} />
			<Toy color={C.milo} />
		</mesh>
	</group>
);

/// Socle sur lequel Milo se tient
export const Pedestal: React.FC = () => (
	<group position={[0, -1.18, 0]}>
		<mesh>
			<cylinderGeometry args={[0.82, 0.88, 0.2, 64]} />
			<Toy attach="material-0" color={C.milo} />
			<Toy attach="material-1" color={C.creme} clearcoat={0.3} />
			<Toy attach="material-2" color={C.milo} />
		</mesh>
		<mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.1, 0]}>
			<torusGeometry args={[0.82, 0.022, 12, 96]} />
			<Toy color={C.sable} />
		</mesh>
		{/* Ombre douce sous les pieds de Milo, 1,5 mm au-dessus du plateau. Seul
		    ce qui frôle le socle (`far`) la projette : les pieds et le bas des
		    jambes. Elle s'arrête avant le liseré, qui ne s'y imprime pas. */}
		<HeroContactShadow
			position={[0, 0.1015, 0]}
			size={1.6}
			far={0.5}
			blur={2.5}
			opacity={0.6}
			color={C.ink}
		/>
	</group>
);

interface FloatingToyProps {
	position: [number, number, number];
	spin: [number, number, number];
	rotation?: [number, number, number];
	/// Balancement autour de z, au lieu d'un tour complet (rad)
	sway?: number;
	scale?: number;
	/// Place prise autour de son centre quand il tourne, à l'échelle 1 : [x, y]
	reach: [number, number];
	phase: number;
	reducedMotion: boolean;
	children: React.ReactNode;
}

/// Amplitudes de la flottaison et de la parallaxe
const FLOAT = 0.07;
const parallaxX = (z: number) => 0.15 + z * 0.3;
const parallaxY = (z: number) => 0.1 + z * 0.2;
/// Largeur libre pour laquelle les jouets sont dessinés (unités monde)
const FULL_WIDTH = 3.4;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/// Mouvement commun : flottaison, parallaxe souris, puis chacun se range d'une
/// pirouette quand Milo décolle. La place libre (heroBounds) dépend de l'écran :
/// le jouet s'en rapproche, et rapetisse un peu sur un écran étroit, sans
/// jamais dépasser.
const FloatingToy: React.FC<FloatingToyProps> = ({
	position,
	spin,
	rotation,
	sway = 0,
	scale = 1,
	reach,
	phase,
	reducedMotion,
	children,
}) => {
	const ref = useRef<THREE.Group>(null);
	const boost = useRef(0);
	const intro = useRef(0);

	useFrame(({ camera, clock }, delta) => {
		const object = ref.current;
		if (!object) return;
		const dt = Math.min(delta, 0.05);
		const [x, y, z] = position;
		const p = heroState.progress;
		intro.current = Math.min(1, intro.current + dt * 0.9);
		const ease = 1 - Math.pow(1 - intro.current, 3);
		// Légère prise d'élan avant de disparaître
		const leave = clamp(1 + p * 0.9 - p * p * 1.9, 0, 1.12);
		const float = reducedMotion ? 0 : Math.sin(clock.elapsedTime * 1.1 + phase) * FLOAT;

		// Ce que la caméra voit à la profondeur du jouet
		const view = camera as THREE.PerspectiveCamera;
		const halfHeight = Math.tan(THREE.MathUtils.degToRad(view.fov / 2)) * (view.position.z - z);
		const halfWidth = halfHeight * view.aspect;
		const fit = clamp(((heroBounds.right - heroBounds.left) * halfWidth) / FULL_WIDTH, 0.7, 1);
		const size = scale * fit;

		const shiftX = parallaxX(z);
		const shiftY = parallaxY(z);
		const roomX = reach[0] * size + shiftX / 2;
		const roomY = reach[1] * size + shiftY / 2 + FLOAT;
		const restX = clamp(x, heroBounds.left * halfWidth + roomX, heroBounds.right * halfWidth - roomX);
		const restY = clamp(y, heroBounds.bottom * halfHeight + roomY, heroBounds.top * halfHeight - roomY);

		object.position.set(
			restX * ease + heroState.pointerX * shiftX,
			(restY + float) * ease - heroState.pointerY * shiftY,
			z,
		);
		const shown = size * ease * leave;
		object.visible = shown > 0.001;
		object.scale.setScalar(Math.max(shown, 0.001));

		boost.current *= 0.96;
		if (!reducedMotion) {
			const speed = 1 + boost.current * 6 + p * 14;
			object.rotation.x += spin[0] * dt * speed;
			object.rotation.y += spin[1] * dt * speed;
			if (sway) object.rotation.z = (rotation?.[2] ?? 0) + Math.sin(clock.elapsedTime * 0.7 + phase) * sway;
			else object.rotation.z += spin[2] * dt;
		}
	});

	return (
		<group ref={ref} rotation={rotation} onPointerOver={() => (boost.current = 1)}>
			{children}
		</group>
	);
};

const HeroToys: React.FC<{ reducedMotion: boolean }> = ({ reducedMotion }) => {
	const common = { reducedMotion };
	return (
		<>
			<FloatingToy {...common} phase={0} position={[-1.3, 0.62, 0.2]} spin={[0.4, 1.2, 0]} reach={[0.22, 0.22]}>
				<Coin />
			</FloatingToy>
			<FloatingToy {...common} phase={1.3} position={[-1.42, 0.12, 0.4]} spin={[0.2, -1.4, 0]} scale={0.75} reach={[0.25, 0.25]}>
				<Coin />
			</FloatingToy>
			<FloatingToy {...common} phase={2.6} position={[1.2, 1.0, -0.2]} spin={[0.3, 0.9, 0.2]} reach={[0.26, 0.26]}>
				<Star />
			</FloatingToy>
			<FloatingToy
				{...common}
				phase={3.9}
				position={[-1.35, -0.42, 0.2]}
				spin={[0, 0.6, 0]}
				rotation={[0, 0, -0.45]}
				sway={0.2}
				reach={[0.34, 0.5]}
			>
				<Pencil />
			</FloatingToy>
			<FloatingToy {...common} phase={5.2} position={[1.25, -0.92, 0.3]} spin={[0, 0.4, 0]} rotation={[0.3, 0.4, 0.05]} reach={[0.47, 0.36]}>
				<Books />
			</FloatingToy>
			<FloatingToy {...common} phase={6.5} position={[-1.2, -1.0, 0.45]} spin={[0.5, 0.7, 0.1]} reach={[0.27, 0.27]}>
				<LetterBlock letter="A" background={C.creme} color={C.milo} />
			</FloatingToy>
			<FloatingToy {...common} phase={7.8} position={[-0.88, -1.16, 0.7]} spin={[-0.4, 0.5, 0.2]} scale={0.75} reach={[0.27, 0.27]}>
				<LetterBlock letter="B" background={C.milo} color={C.creme} />
			</FloatingToy>
			<FloatingToy {...common} phase={9.1} position={[1.5, 0.25, -0.3]} spin={[0, 0.8, 0]} scale={0.85} reach={[0.3, 0.2]}>
				<Planet />
			</FloatingToy>
		</>
	);
};

export default HeroToys;
