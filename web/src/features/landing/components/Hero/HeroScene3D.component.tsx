import React, { Suspense, useEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import Canvas from "@shared/components/SafeCanvas.component";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { cameraDistanceFor } from "@features/my-milo/utils/miloModel";
import HeroMilo from "@features/landing/components/Hero/HeroMilo.component";
import HeroToys, { Pedestal } from "@features/landing/components/Hero/HeroToys.component";
import LaunchRig from "@features/landing/components/Hero/HeroRocket.component";
import { heroBounds, heroState } from "@features/landing/lib/heroState";

/// Focale et cadrage : la toile déborde du cadre (136 % × 120 %), on cadre
/// donc plus large pour que Milo garde sa taille et que les jouets respirent.
const CAMERA_FOV = 24;
const FRAME_HEIGHT = 3.3;
const CAMERA_DISTANCE = cameraDistanceFor(FRAME_HEIGHT, CAMERA_FOV);

/// Reflets doux sur les jouets vernis, sans charger de fichier HDR
const StudioEnvironment: React.FC = () => {
	const { gl, scene } = useThree();
	useEffect(() => {
		const pmrem = new THREE.PMREMGenerator(gl);
		const room = new RoomEnvironment();
		const target = pmrem.fromScene(room, 0.04);
		scene.environment = target.texture;
		scene.environmentIntensity = 0.55;
		return () => {
			scene.environment = null;
			target.dispose();
			room.dispose();
			pmrem.dispose();
		};
	}, [gl, scene]);
	return null;
};

/// Légère inclinaison de toute la scène selon la souris
const SceneRoot: React.FC<{ children: React.ReactNode }> = ({ children }) => {
	const ref = useRef<THREE.Group>(null);
	useFrame(() => {
		if (!ref.current) return;
		ref.current.rotation.x += (heroState.pointerY * 0.08 - ref.current.rotation.x) * 0.05;
	});
	return <group ref={ref}>{children}</group>;
};

/// Marge entre les jouets et le bord de l'écran ou le texte (px)
const EDGE_MARGIN = 10;

/// Position dans la section, sans les transforms de GSAP (elles faussent
/// getBoundingClientRect pendant le décollage)
function offsetLeftIn(element: HTMLElement, section: HTMLElement) {
	let left = 0;
	for (let el: HTMLElement | null = element; el && el !== section; el = el.offsetParent as HTMLElement | null) {
		left += el.offsetLeft;
	}
	return left;
}

/// Mesure la place libre autour de Milo, à chaque changement de taille
const FreeSpace: React.FC<{ wrapper: React.RefObject<HTMLDivElement | null> }> = ({ wrapper }) => {
	const size = useThree((state) => state.size);
	useEffect(() => {
		const canvas = wrapper.current;
		const section = canvas?.closest<HTMLElement>(".lp-hero");
		if (!canvas || !section || !canvas.offsetWidth) return;
		const width = canvas.offsetWidth;
		const start = offsetLeftIn(canvas, section);
		let min = EDGE_MARGIN;
		// Côte à côte avec le texte : les jouets restent de leur côté
		const copy = section.querySelector<HTMLElement>(".lp-hero__copy");
		if (copy) {
			const copyEnd = offsetLeftIn(copy, section) + copy.offsetWidth;
			if (copyEnd < start + width / 2) min = copyEnd + EDGE_MARGIN;
		}
		const toCanvas = (x: number) => ((x - start) / width) * 2 - 1;
		heroBounds.left = Math.max(-1, toCanvas(min));
		heroBounds.right = Math.min(1, toCanvas(section.offsetWidth - EDGE_MARGIN));
	}, [size, wrapper]);
	return null;
};

interface HeroScene3DProps {
	reducedMotion: boolean;
	onReady: () => void;
}

const HeroScene3D: React.FC<HeroScene3DProps> = ({ reducedMotion, onReady }) => {
	const wrapper = useRef<HTMLDivElement>(null);
	const [visible, setVisible] = useState(true);

	// La scène ne tourne que lorsqu'elle est à l'écran
	useEffect(() => {
		const el = wrapper.current;
		if (!el) return;
		// Une entrée sans rectangle (nœud déplacé dans le pin-spacer de GSAP au
		// montage) n'est pas « hors écran » : la croire figerait la scène.
		const observer = new IntersectionObserver(([entry]) =>
			setVisible(entry.isIntersecting || entry.boundingClientRect.width === 0),
		);
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	return (
		<div ref={wrapper} className="lp-hero__canvas" aria-hidden="true">
			<Canvas aria-hidden="true"
				frameloop={visible ? "always" : "never"}
				dpr={[1, 1.75]}
				// Pas de nouvelle mesure à chaque scroll : la mesure inclut les
				// transforms GSAP (Milo grossit au scroll) et redimensionnait la toile
				// WebGL à chaque frame. Le ResizeObserver suffit (vraie taille du cadre).
				resize={{ scroll: false }}
				camera={{ position: [0, 0, CAMERA_DISTANCE], fov: CAMERA_FOV }}
				gl={{ alpha: true, antialias: true }}
				onPointerMissed={() => (document.body.style.cursor = "")}
			>
				<StudioEnvironment />
				<FreeSpace wrapper={wrapper} />
				<ambientLight intensity={1.3} color="#fff1e2" />
				<hemisphereLight args={["#ffffff", "#c4693a", 0.6]} />
				<directionalLight position={[3, 5, 4]} intensity={2.2} color="#fffaf3" />
				<directionalLight position={[-4, 2, 2]} intensity={0.7} color="#ffd9b8" />
				<SceneRoot>
					{/* Milo et son socle décollent ensemble : le socle devient une fusée */}
					<LaunchRig reducedMotion={reducedMotion}>
						<Suspense fallback={null}>
							<HeroMilo reducedMotion={reducedMotion} onReady={onReady} />
						</Suspense>
						<Pedestal />
					</LaunchRig>
					<HeroToys reducedMotion={reducedMotion} />
				</SceneRoot>
			</Canvas>
		</div>
	);
};

export default HeroScene3D;
