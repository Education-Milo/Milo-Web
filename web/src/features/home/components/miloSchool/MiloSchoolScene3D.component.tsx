import React, { Suspense, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { advance, useFrame, useThree, type RootState } from "@react-three/fiber";
import { useAnimations, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { useEquippedMeshNames } from "@features/cosmetics/hooks/useEquippedMeshNames";
import { useMiloInstance } from "@features/my-milo/hooks/useMiloInstance";
import {
	MILO_MODEL_PATH,
	alternateIdlesOnLoop,
	applyEquippedAccessories,
	findAction,
	fitMiloToHeight,
	isIdleAction,
	prepareMiloScene,
	updateAngelCircleGlow,
} from "@features/my-milo/utils/miloModel";
import { useMiloGaze } from "@features/landing/hooks/useMiloGaze";
import { drawablesIn, warmUp } from "@shared/utils/sceneWarmup";
import { useHoverOutline } from "@features/home/components/miloSchool/miloSchool.outline";
import MiloSchoolYard from "@features/home/components/miloSchool/MiloSchoolYard.component";
import { preloadSchool } from "@features/home/components/miloSchool/miloSchool.model";
import { SUN_DIRECTION } from "@shared/utils/bakedScene";
import {
	NARROW_ASPECT,
	SCHOOL,
	boardSpot,
	groundHeight,
	groundUnder,
	standingPlace,
	type BoardSpot,
} from "@features/home/components/miloSchool/miloSchool.plan";
import { homeSeasonLook, resolveHomeNight, resolveHomeSeason, type HomeSeasonLook } from "@features/home/utils/homeTheme";
import MiloSchoolCanvas from "@features/home/components/miloSchool/MiloSchoolCanvas.component";
import { ARRIVAL, ArrivalClock, Arrive } from "@features/home/components/miloSchool/miloSchool.arrival";
import { MiloFootsteps } from "@features/home/components/miloSchool/miloSchool.footsteps";
import {
	frameStep,
	miloOnGround,
	parkArrivals,
	partHandlers,
	schoolScene,
	type MiloSchoolBridge,
	type MiloSchoolFocus,
	type MiloSchoolPhase,
	type MissionsSummary,
} from "@features/home/components/miloSchool/miloSchool.bridge";

/// Scène 3D de la carte « Discute avec Milo » : Milo attend devant la porte
/// de sa salle de classe. Au survol de la porte (ou du bouton), elle s'ouvre
/// et Milo la montre du doigt ; au clic, il rentre en classe en marchant.

/// Le modèle de Milo est téléchargé dès le chargement de l'appli (souvent déjà
/// en cache) : l'accueil s'affiche directement, sans écran d'attente
useGLTF.preload(MILO_MODEL_PATH);
/// L'école aussi : celle de la saison, avec sa lumière du moment
preloadSchool(resolveHomeSeason(), resolveHomeNight());

const FIT_HEIGHT = 1.85;
/// Milo se tient sur la pelouse, à gauche de la porte, aussi près de nous que la
/// page le permet : ses pieds restent dans le cadre. `MILO_TOES` : de combien
/// ils dépassent devant lui
const MILO_TOES = 0.27;
/// Cadrage (unités monde, mesurées dans le plan de la façade z = 0) : du bas du
/// toit aux pieds de Milo (plus près de la caméra, ils tombent sous le sol de la façade)
const FRAME_BOTTOM = -0.94;
/// Écran large : au plus près, de la bulle de Milo (à gauche) à la boîte aux
/// lettres (à droite), toujours dans le cadre
const WIDE_FRAME = { left: -3.35, right: 5.15 };
/// Écran très large : on n'élargit pas au-delà, la pelouse s'arrête là
const MAX_FRAME_WIDTH = 13;
/// Écran étroit : Milo, la porte et la pancarte, qui s'en est rapprochée (voir
/// boardNarrow) ; la boîte aux lettres passe en bouton dans l'interface
const NARROW_CENTER_X = 0.45;
const MIN_FRAME_WIDTH_NARROW = 4.7;
/// Écran presque carré (tablette) : un peu plus large, la pancarte à sa place
const SQUARE_CENTER_X = 1.05;
const MIN_FRAME_WIDTH_SQUARE = 6.3;
const CAMERA_DISTANCE = 8.5;
/// La caméra est un peu plus haute que le centre du cadre : on voit le toit
const CAMERA_LIFT = 0.55;
/// Parallaxe : la caméra se décale un peu vers le curseur en visant toujours le
/// même point. Le premier plan glisse plus que le fond, la maison prend du
/// volume (diorama). Décalage maximal (unités monde) et vitesse d'amortissement.
/// Le plan visé (Milo, la pancarte) ne bouge presque pas : les bulles posées
/// par-dessus restent en place.
const PARALLAX = { x: 0.32, y: 0.16, speed: 2.2 };
/// Le surplus de hauteur va surtout au ciel ; sur écran large, moins de ciel
/// et un peu plus de pelouse : la maison est plus grande et la vue plus basse
const SPARE_ABOVE_NARROW = SCHOOL.frame.spareAboveNarrow;
const SPARE_ABOVE_WIDE = SCHOOL.frame.spareAboveWide;
const CROSSFADE = 0.3;
const POINT_FADE = 0.45;
/// Bulle : à gauche de la tête s'il y a la place, sinon au-dessus. `BUBBLE_ROOM` :
/// ce qu'il lui faut à gauche de Milo, en pixels (sa largeur et sa marge, à
/// quelques pixels près, cf. .ecl-bubble)
const BUBBLE_ROOM = 248;
const BUBBLE_SIDE_OFFSET = new THREE.Vector3(-0.32, 0.38, 0);
const BUBBLE_ABOVE_OFFSET = new THREE.Vector3(0, 0.82, 0);
/// Entrée en classe : le rideau en cercle se referme sur la tête de Milo (son
/// centre, un peu au-dessus de l'os de la tête), assez grand pour l'encadrer
/// avec ses oreilles (rayon : un peu plus que du centre au sommet du crâne)
const IRIS_CENTER_OFFSET = new THREE.Vector3(0, 0.3, 0);
const IRIS_TOP_OFFSET = new THREE.Vector3(0, 0.85, 0);
const IRIS_MARGIN = 1.15;
/// Quand il invite l'élève à entrer, Milo se tourne un peu vers la porte :
/// assez pour que son doigt (clip « Point ») la montre, la tête vers l'élève
const INVITE_YAW = 0.45;
/// Les semelles juste posées sur l'herbe
const GROUND_CLEARANCE = 0.012;

/* ============================================================== CAMÉRA */

/// Gros plan sur la pancarte ou la boîte aux lettres : durée du trajet (s)
const FOCUS_SECONDS = 0.9;
const FOCUS_FOV = 30;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const MAIL_DIR = new THREE.Vector3();

/// Entrée en classe : la caméra s'approche peu à peu de la porte, derrière
/// Milo, jusqu'à s'y engouffrer quand le rideau en cercle se ferme (même
/// durée que la marche, plus un instant : la page change à ce moment-là)
const DOOR_EXTRA_MS = 200;
const DOOR_FOV = 26;
/// Face à la porte, assez près pour que l'embrasure remplisse presque l'écran
const DOOR_TARGET = new THREE.Vector3(SCHOOL.door.x, SCHOOL.door.height * 0.5, 0);
const DOOR_CAMERA = new THREE.Vector3(SCHOOL.door.x, SCHOOL.door.height * 0.6, 3.4);
/// Démarrage tout en douceur, puis la caméra prend de la vitesse
const doorEase = (x: number) => x * x * (2.2 - 1.2 * x);

/**
 * Pose de la caméra devant ce qu'on regarde de près : face à la pancarte
 * (assez près pour la lire), ou un peu devant la boîte aux lettres.
 */
function focusPose(
	focus: MiloSchoolFocus,
	board: BoardSpot,
	aspect: number,
	basePos: THREE.Vector3,
	pos: THREE.Vector3,
	target: THREE.Vector3,
) {
	const halfTan = Math.tan(THREE.MathUtils.degToRad(FOCUS_FOV / 2));
	if (focus === "missions") {
		const { x, z, yaw, scale } = board;
		target.set(x, 1.08 * scale, z);
		/// La pancarte occupe une bonne part de la largeur, sans déborder en hauteur
		const fill = aspect < 1 ? 0.9 : 0.6;
		const distance = scale * Math.max(1.1 / fill / 2 / (halfTan * aspect), 1.0 / 0.82 / 2 / halfTan);
		pos.set(x + Math.sin(yaw) * distance, 1.18 * scale, z + Math.cos(yaw) * distance);
		return;
	}
	const { x, y, z, yaw } = SCHOOL.mailbox;
	/// La boîte aux lettres un peu à droite : l'enveloppe s'envole vers le centre.
	/// On la regarde à mi-chemin entre la vue d'ensemble et sa face avant, la
	/// pancarte et le lampadaire restent ainsi hors du cadre
	target.set(x - 0.45, y, z);
	MAIL_DIR.set(basePos.x - x, 0, basePos.z - z).normalize();
	MAIL_DIR.x += Math.sin(yaw);
	MAIL_DIR.z += Math.cos(yaw);
	MAIL_DIR.normalize();
	pos.copy(target).addScaledVector(MAIL_DIR, 2.9);
	pos.y = y + 0.4;
}

/**
 * Projection de la caméra. D'ordinaire, le cadrage occupe toute la toile. À
 * l'entrée en classe, la toile vient de s'élargir (à gauche : le menu ; en
 * haut sur mobile : la barre) : le centre de l'image reste d'abord celui de
 * l'ancien cadre, à la même échelle, et revient au centre de la toile à mesure
 * que la caméra s'approche de la porte (`settle` de 0 à 1).
 */
function applyProjection(
	cam: THREE.PerspectiveCamera,
	fov: number,
	size: { width: number; height: number },
	frameWidth: number,
	frameHeight: number,
	settle: number,
) {
	const keep = 1 - settle;
	const dx = ((size.width - frameWidth) / 2) * keep;
	const dy = ((size.height - frameHeight) / 2) * keep;
	if (dx < 0.5 && dy < 0.5) {
		const aspect = size.width / Math.max(size.height, 1);
		if (cam.view?.enabled) cam.clearViewOffset();
		else if (Math.abs(cam.fov - fov) < 0.01 && Math.abs(cam.aspect - aspect) < 1e-4) return;
		cam.fov = fov;
		cam.aspect = aspect;
		cam.updateProjectionMatrix();
		return;
	}
	/// Image virtuelle plus grande, centrée sur l'ancien cadre ; la toile en
	/// montre la partie gauche (et haute). `fov` vaut pour la hauteur du cadre
	/// d'avant, puis pour celle de la toile une fois recentré.
	const fullWidth = size.width + 2 * dx;
	const fullHeight = size.height + 2 * dy;
	const reference = THREE.MathUtils.lerp(frameHeight, size.height, settle);
	const halfTan = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * (fullHeight / reference);
	cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfTan));
	cam.aspect = fullWidth / fullHeight;
	/// (met aussi à jour la matrice de projection)
	cam.setViewOffset(fullWidth, fullHeight, 0, 0, size.width, size.height);
}

/** Caméra : cadrage selon la taille de l'écran, et gros plans à la demande */
const CameraRig: React.FC<{ bridge: MiloSchoolBridge; reducedMotion: boolean }> = ({ bridge, reducedMotion }) => {
	const camera = useThree((state) => state.camera);
	const pose = useMemo(
		() => ({
			basePos: new THREE.Vector3(),
			baseTarget: new THREE.Vector3(),
			focusPos: new THREE.Vector3(),
			focusTarget: new THREE.Vector3(),
			target: new THREE.Vector3(),
			anchor: new THREE.Vector3(),
			t: 0,
			/// Secondes depuis le clic sur la porte (0 : on n'entre pas)
			enter: 0,
			last: null as MiloSchoolFocus | null,
			mailKey: "",
			mailRoot: null as HTMLElement | null,
			zoomed: false,
			bubbleAbove: false,
		}),
		[],
	);
	/// Caméra fantôme placée sur la pose de gros plan : sert à savoir où sera
	/// la boîte aux lettres à l'écran une fois la caméra arrivée
	const probe = useMemo(() => new THREE.PerspectiveCamera(FOCUS_FOV, 1, 0.1, 80), []);
	/// Curseur dans la fenêtre (-1…1), et décalage actuel de la caméra
	const parallax = useMemo(() => ({ pointer: new THREE.Vector2(), offset: new THREE.Vector2() }), []);
	useEffect(() => {
		if (reducedMotion) return;
		const onMove = (event: PointerEvent) => {
			if (event.pointerType === "touch") return;
			parallax.pointer.set((event.clientX / window.innerWidth) * 2 - 1, (event.clientY / window.innerHeight) * 2 - 1);
		};
		const onLeave = () => parallax.pointer.set(0, 0);
		window.addEventListener("pointermove", onMove, { passive: true });
		document.documentElement.addEventListener("mouseleave", onLeave);
		window.addEventListener("blur", onLeave);
		return () => {
			window.removeEventListener("pointermove", onMove);
			document.documentElement.removeEventListener("mouseleave", onLeave);
			window.removeEventListener("blur", onLeave);
			parallax.pointer.set(0, 0);
		};
	}, [parallax, reducedMotion]);

	useFrame((frame, delta) => {
		const cam = camera as THREE.PerspectiveCamera;
		/// Taille lue dans l'état de l'image, pas dans le rendu React : juste après
		/// un redimensionnement, la toile est redessinée aussitôt, avant que React
		/// ne rende à nouveau ce composant (sinon une image déformée s'affiche)
		const size = frame.size;
		/// Entrée en classe : la toile s'élargit sous le menu qui s'efface, mais
		/// le cadrage reste celui d'avant (la scène occupe la même place à l'écran)
		const cover = bridge.phase === "entering" ? bridge.cover : null;
		const frameWidth = Math.max(cover ? Math.min(cover.width, size.width) : size.width, 1);
		const height = Math.max(cover ? Math.min(cover.height, size.height) : size.height, 1);
		const reserved = THREE.MathUtils.clamp(bridge.bottomPx, 0, height * 0.4);
		const visibleShare = (height - reserved) / height;
		const aspect = frameWidth / height;
		const narrow = aspect < NARROW_ASPECT;
		const centerX = bridge.wide
			? (WIDE_FRAME.left + WIDE_FRAME.right) / 2
			: narrow
				? NARROW_CENTER_X
				: SQUARE_CENTER_X;
		const minWidth = bridge.wide
			? WIDE_FRAME.right - WIDE_FRAME.left
			: narrow
				? MIN_FRAME_WIDTH_NARROW
				: MIN_FRAME_WIDTH_SQUARE;
		const frameTop = bridge.wide ? SCHOOL.frame.topWide : SCHOOL.frame.topNarrow;
		const content = frameTop - FRAME_BOTTOM;
		/// Hauteur totale du cadre (à z = 0) pour que le contenu tienne au-dessus
		/// de la marge du bas, et assez large pour ce qui doit rester visible
		const tall = content / visibleShare;
		const frameH = Math.max(bridge.wide ? Math.min(tall, MAX_FRAME_WIDTH / aspect) : tall, minWidth / aspect);
		/// (les éléments qui arrivent par la droite partent juste hors de ce cadre)
		bridge.span = frameH * aspect;
		const spare = frameH * visibleShare - content;
		const spareAbove = bridge.wide ? SPARE_ABOVE_WIDE : SPARE_ABOVE_NARROW;
		/// (s'il manque de la hauteur, on la prend en haut : Milo garde ses pieds)
		const centerY = frameTop + (spare < 0 ? spare : spare * spareAbove) - frameH / 2;
		const baseFov = THREE.MathUtils.radToDeg(2 * Math.atan(frameH / 2 / CAMERA_DISTANCE));
		pose.basePos.set(centerX, centerY + CAMERA_LIFT, CAMERA_DISTANCE);
		pose.baseTarget.set(centerX, centerY, 0);

		/// Où le sol passe sous la marge du bas : Milo s'avance jusque-là (sa place
		/// ne change pas pendant qu'il marche)
		if (!bridge.entryMs || (bridge.phase !== "entering" && bridge.phase !== "exiting")) {
			const halfHeight = frameH / 2 / CAMERA_DISTANCE;
			const down = Math.atan(CAMERA_LIFT / CAMERA_DISTANCE) + Math.atan(halfHeight * (2 * visibleShare - 1));
			placeMilo(bridge, CAMERA_DISTANCE - pose.basePos.y / Math.tan(down) - MILO_TOES);
		}

		/// Gros plan : la caméra glisse vers la pancarte ou la boîte aux lettres
		if (bridge.focus) pose.last = bridge.focus;
		const step = reducedMotion ? 1 : frameStep(delta) / FOCUS_SECONDS;
		pose.t = THREE.MathUtils.clamp(pose.t + (bridge.focus ? step : -step), 0, 1);
		bridge.zoom = pose.t;
		let fov = baseFov;
		const board = boardSpot(narrow);
		if (pose.last) focusPose(pose.last, board, aspect, pose.basePos, pose.focusPos, pose.focusTarget);
		if (pose.t > 0 && pose.last) {
			const e = easeInOut(pose.t);
			cam.position.lerpVectors(pose.basePos, pose.focusPos, e);
			pose.target.lerpVectors(pose.baseTarget, pose.focusTarget, e);
			fov = THREE.MathUtils.lerp(baseFov, FOCUS_FOV, e);
		} else {
			cam.position.copy(pose.basePos);
			pose.target.copy(pose.baseTarget);
		}

		/// Entrée en classe : de la vue d'ensemble jusque dans l'embrasure
		const doorSeconds = (bridge.entryMs + DOOR_EXTRA_MS) / 1000;
		pose.enter = bridge.phase === "entering" ? pose.enter + (reducedMotion ? doorSeconds : frameStep(delta)) : 0;
		const doorE = pose.enter > 0 ? doorEase(Math.min(pose.enter / doorSeconds, 1)) : 0;
		if (doorE > 0) {
			cam.position.lerp(DOOR_CAMERA, doorE);
			pose.target.lerp(DOOR_TARGET, doorE);
			fov = THREE.MathUtils.lerp(fov, DOOR_FOV, doorE);
		}
		/// Parallaxe, effacée pendant les gros plans et l'entrée en classe
		const calm = (1 - pose.t) * (1 - doorE);
		const k = 1 - Math.exp(-PARALLAX.speed * Math.min(delta, 0.1));
		parallax.offset.x += (parallax.pointer.x * PARALLAX.x * calm - parallax.offset.x) * k;
		parallax.offset.y += (-parallax.pointer.y * PARALLAX.y * calm - parallax.offset.y) * k;
		cam.position.x += parallax.offset.x;
		cam.position.y += parallax.offset.y;
		applyProjection(cam, fov, size, frameWidth, height, doorE);
		cam.lookAt(pose.target);

		/// Où sera la boîte aux lettres à l'écran, une fois en gros plan
		const root = bridge.root;
		if (root) {
			/// Milo, à sa place, dans le plan de la façade : de quoi savoir si la bulle
			/// tient à sa gauche sans lui cacher le visage (elle change de côté avec la
			/// fenêtre, pas quand il bouge la tête)
			const [miloX, miloZ] = bridge.spot;
			const nearer = CAMERA_DISTANCE / (CAMERA_DISTANCE - miloZ);
			const bubbleEnd = (miloX + BUBBLE_SIDE_OFFSET.x - centerX) * nearer + bridge.span / 2;
			const bubbleAbove = (bubbleEnd / bridge.span) * frameWidth < BUBBLE_ROOM;
			focusPose("mail", board, aspect, pose.basePos, probe.position, pose.anchor);
			probe.aspect = aspect;
			probe.updateProjectionMatrix();
			probe.lookAt(pose.anchor);
			probe.updateMatrixWorld();
			pose.anchor.set(SCHOOL.mailbox.x, SCHOOL.mailbox.y + 0.08, SCHOOL.mailbox.z).project(probe);
			const mx = Math.round(((pose.anchor.x + 1) / 2) * size.width);
			const my = Math.round(((1 - pose.anchor.y) / 2) * size.height);
			const key = `${mx},${my}`;
			/// Tant que la caméra n'est pas revenue, le titre et la bulle restent
			/// cachés (data-zoomed, lu par la feuille de style)
			const zoomed = pose.t > 0.02;
			if (
				key !== pose.mailKey ||
				root !== pose.mailRoot ||
				zoomed !== pose.zoomed ||
				bubbleAbove !== pose.bubbleAbove
			) {
				pose.mailKey = key;
				pose.mailRoot = root;
				pose.zoomed = zoomed;
				pose.bubbleAbove = bubbleAbove;
				root.dataset.bubble = bubbleAbove ? "above" : "side";
				root.style.setProperty("--mail-x", `${mx}px`);
				root.style.setProperty("--mail-y", `${my}px`);
				if (zoomed) root.dataset.zoomed = "";
				else delete root.dataset.zoomed;
			}
		}
	});
	return null;
};

/* ============================================================== LUMIÈRES */

const lerpColor = (day: string, night: string, t: number) => new THREE.Color(day).lerp(new THREE.Color(night), t);

/// Le carré où l'ombre est calculée suit Milo et ne contient que lui (demi-côté) :
/// quatre fois moins de points que pour toute la pelouse, à finesse égale
const SHADOW_REACH = 1.7;
/// Hauteur du milieu de Milo, et recul du soleil
const SHADOW_HEIGHT = 0.9;
const SUN_DISTANCE = 9;
/// Lumière d'appoint, à droite le jour ; la nuit, c'est la lueur chaude braquée
/// sur Milo dans Blender (« lueur_milo »), devant lui et un peu à gauche
const FILL_DAY = new THREE.Vector3(6, 3, 6);
const FILL_NIGHT = new THREE.Vector3(-2.2, 6.6, 6.8);

/**
 * Lumières de Milo : le décor porte déjà la sienne, calculée dans Blender.
 * Même soleil que lui, et les lampes de la façade la nuit. Seule l'ombre de
 * Milo est calculée ici (un seul objet à dessiner, au lieu de tout le décor).
 */
const Lights: React.FC<{ night: number; snowy: boolean }> = ({ night, snowy }) => {
	const hemiSky = useMemo(() => lerpColor("#DCEBFF", "#5F70C8", night), [night]);
	/// Ce que le sol renvoie sous son menton : le blanc de la neige, ou le vert de l'herbe
	const hemiGround = useMemo(
		() => lerpColor(snowy ? "#C9D6EA" : "#7E9A4A", snowy ? "#33407A" : "#24304F", night),
		[night, snowy],
	);
	const sunColor = useMemo(() => lerpColor("#FFF1D6", "#A8BEFF", night), [night]);
	const fillColor = useMemo(() => lerpColor("#FFD7B5", "#FFD9AC", night), [night]);
	const fillFrom = useMemo(() => FILL_DAY.clone().lerp(FILL_NIGHT, night), [night]);
	const target = useMemo(() => new THREE.Object3D(), []);
	const sun = useRef<THREE.DirectionalLight>(null);
	useFrame(() => {
		target.position.set(miloOnGround.x, miloOnGround.y + SHADOW_HEIGHT, miloOnGround.z);
		sun.current?.position.copy(target.position).addScaledVector(SUN_DIRECTION, SUN_DISTANCE);
	});
	return (
		<>
			<ambientLight intensity={0.55 - night * 0.15} color="#FFF4E6" />
			<hemisphereLight args={[hemiSky, hemiGround, 1.1 - night * 0.25]} />
			<primitive object={target} />
			<directionalLight
				ref={sun}
				target={target}
				intensity={2.6 - night * 1.8}
				color={sunColor}
				castShadow
				shadow-mapSize={[512, 512]}
				shadow-bias={-0.0005}
				shadow-normalBias={0.02}
				shadow-radius={3}
				shadow-camera-left={-SHADOW_REACH}
				shadow-camera-right={SHADOW_REACH}
				shadow-camera-top={SHADOW_REACH}
				shadow-camera-bottom={-SHADOW_REACH}
				shadow-camera-near={2}
				shadow-camera-far={16}
			/>
			<directionalLight position={fillFrom} intensity={0.45 + night * 1.35} color={fillColor} />
			{/* La nuit : la lanterne de la porte, derrière lui (assez haute pour ne pas brûler
			    ses oreilles quand il passe dessous) */}
			<pointLight position={[-0.2, 2.45, 0.45]} color="#FFB866" intensity={night * 10} distance={5} decay={2} />
		</>
	);
};

/* ============================================================== MILO */

/// Trajets lissés en courbe. À l'entrée : en diagonale sur la pelouse, tout
/// droit sur la marche et par la porte, un pas dans la classe (la lumière de
/// la classe recouvre alors l'écran). Au retour de l'élève, il sort de
/// derrière le mur de gauche, traverse la classe et revient à sa place.
const DOOR_X = SCHOOL.door.x;
/// Allure de marche (unités par seconde) : plus la place de Milo est loin de la
/// porte, plus il marche longtemps, sans presser le pas
const WALK_SPEED = 1.8;
/// Temps (s) qu'il marche encore après le bout du trajet d'entrée
const ENTRY_OVERRUN = 0.6;
/// Milo démarre et s'arrête en douceur (secondes)
const WALK_START = 0.3;
const WALK_STOP = 0.5;

const curve = (points: THREE.Vector3[]) => new THREE.CatmullRomCurve3(points, false, "centripetal");
function routesFrom([x, z]: readonly [number, number]) {
	const outside = [
		new THREE.Vector3(x, 0, z),
		new THREE.Vector3(0.3, 0, 1.12),
		new THREE.Vector3(DOOR_X, 0, 0.72),
		new THREE.Vector3(DOOR_X, 0, 0.1),
		new THREE.Vector3(DOOR_X, 0, -0.3),
	];
	const entry = curve([...outside, new THREE.Vector3(DOOR_X - 0.1, 0, -0.62)]);
	const exit = curve(
		[...outside, new THREE.Vector3(DOOR_X - 0.45, 0, -0.95), new THREE.Vector3(DOOR_X - 1.4, 0, -1.25)].reverse(),
	);
	const entryLength = entry.getLength();
	const exitLength = exit.getLength();
	/// En sortant, la porte se referme une fois Milo descendu de la marche
	const point = new THREE.Vector3();
	let doorClosesAt = 0;
	while (doorClosesAt < 1 && exit.getPointAt(doorClosesAt, point).z < 0.6) doorClosesAt += 0.01;
	return {
		entry,
		exit,
		entryLength,
		exitLength,
		doorClosesAt,
		entrySeconds: entryLength / WALK_SPEED + WALK_START / 2,
		exitSeconds: exitLength / WALK_SPEED + (WALK_START + WALK_STOP) / 2,
	};
}
/// Ceux de sa place actuelle
let routes = routesFrom(standingPlace(0));

/** Donne à Milo la place la plus proche de nous qui ne dépasse pas `z` */
function placeMilo(bridge: MiloSchoolBridge, z: number) {
	const [x, near] = standingPlace(z);
	const spot = bridge.spot;
	if (Math.abs(spot[0] - x) < 1e-3 && Math.abs(spot[1] - near) < 1e-3) return;
	spot[0] = x;
	spot[1] = near;
	routes = routesFrom(spot);
	bridge.entryMs = routes.entrySeconds * 1000;
}

/// Clip « Walk » joué à vitesse normale : un cycle de deux pas (0,67 s)
/// avance de 2,4 unités du modèle. La cadence des pas suit la vitesse de
/// marche, pour que les pieds restent posés au sol sans glisser.
const WALK_CLIP_UNITS_PER_SECOND = 3.6;

/// Distance parcourue (et vitesse) au bout de `t` secondes d'un trajet de
/// `length` en `duration` secondes : accélération, allure constante, puis
/// arrêt en douceur si `stops`. Sinon (en entrant), il continue sur sa
/// lancée au-delà du bout du trajet, le temps que l'écran s'illumine.
const walkState = { distance: 0, speed: 0 };
function walkProfile(t: number, duration: number, length: number, stops: boolean) {
	const a = WALK_START;
	const d = stops ? WALK_STOP : 0;
	const cruise = length / (duration - a / 2 - d / 2);
	if (t >= duration) {
		walkState.distance = stops ? length : length + cruise * (t - duration);
		walkState.speed = stops ? 0 : cruise;
	} else if (t < a) {
		walkState.distance = (cruise * t * t) / (2 * a);
		walkState.speed = (cruise * t) / a;
	} else if (t < duration - d) {
		walkState.distance = (cruise * a) / 2 + cruise * (t - a);
		walkState.speed = cruise;
	} else {
		const left = duration - t;
		walkState.distance = length - (cruise * left * left) / (2 * d);
		walkState.speed = (cruise * left) / d;
	}
	return walkState;
}

interface SchoolMiloProps {
	bridge: MiloSchoolBridge;
	gaze: boolean;
	reducedMotion: boolean;
	/** 0 = jour, 1 = nuit (les brins d'herbe et la poussière s'assombrissent) */
	night: number;
	/** Saison de l'accueil : bonnet de Noël, neige sous les pas… */
	look: HomeSeasonLook;
}

const SchoolMilo: React.FC<SchoolMiloProps> = ({ bridge, gaze, reducedMotion, night, look }) => {
	const root = useRef<THREE.Group>(null);
	const body = useRef<THREE.Group>(null);
	const { scene, animations } = useMiloInstance(MILO_MODEL_PATH);
	const { actions, mixer } = useAnimations(animations, body);
	const { equippedMeshNames } = useEquippedMeshNames();
	const { camera, invalidate, get } = useThree();
	/// Taille d'une unité du modèle dans la scène (mesurée une fois Milo cadré)
	const modelUnit = useRef(FIT_HEIGHT / 7.8);

	useMemo(() => prepareMiloScene(scene), [scene]);
	useLayoutEffect(() => {
		fitMiloToHeight(scene, FIT_HEIGHT);
		modelUnit.current = scene.scale.x * (scene.getObjectByName("rig")?.scale.x ?? 1);
		scene.traverse((child) => {
			if ((child as THREE.Mesh).isMesh) child.castShadow = true;
		});
	}, [scene]);
	useLayoutEffect(() => {
		applyEquippedAccessories(scene, equippedMeshNames);
	}, [scene, equippedMeshNames]);
	useMiloGaze(scene, gaze);
	/// Contour blanc au survol (Milo est cliquable)
	useHoverOutline(body, () => bridge.hovered === "milo" && state.current.phase === "idle", [scene]);

	/// Herbe et poussière sous ses pas
	const footsteps = useMemo(() => new MiloFootsteps({ snowy: look.snowyLawn }), [look.snowyLawn]);
	useEffect(() => () => footsteps.dispose(), [footsteps]);
	const feet = useMemo(() => {
		/// (le chargeur retire les points des noms : « DEF-foot.L » devient « DEF-footL »)
		const bone = (name: string) => scene.getObjectByName(name) ?? scene.getObjectByName(name.replace(".", "")) ?? null;
		return {
			heelL: bone("DEF-foot.L"),
			heelR: bone("DEF-foot.R"),
			toeL: bone("DEF-toe.L"),
			toeR: bone("DEF-toe.R"),
		};
	}, [scene]);

	const state = useRef({
		current: null as THREE.AnimationAction | null,
		reaction: null as THREE.AnimationAction | null,
		walk: null as THREE.AnimationAction | null,
		phase: "idle" as MiloSchoolPhase,
		yaw: 0,
		walkTime: 0,
		/// Avancement du cycle de marche à l'image précédente (-1 : pas encore)
		stepPhase: -1,
	});

	const idleAction = useCallback(() => findAction(actions, "Idle"), [actions]);

	const playLoop = useCallback((action: THREE.AnimationAction | null, fade = CROSSFADE) => {
		if (!action) return;
		const s = state.current;
		const prev = s.current;
		if (prev === action && action.isRunning() && action.loop === THREE.LoopRepeat) return;
		action.reset();
		action.enabled = true;
		action.setEffectiveTimeScale(1);
		action.setEffectiveWeight(1);
		action.setLoop(THREE.LoopRepeat, Infinity);
		action.clampWhenFinished = false;
		action.play();
		if (prev && prev !== action) action.crossFadeFrom(prev, fade, false);
		s.current = action;
	}, []);

	const playOnce = useCallback((action: THREE.AnimationAction, timeScale = 1) => {
		const s = state.current;
		const prev = s.current;
		action.reset();
		action.enabled = true;
		action.setEffectiveTimeScale(timeScale);
		action.setEffectiveWeight(1);
		action.setLoop(THREE.LoopOnce, 1);
		action.clampWhenFinished = true;
		action.play();
		if (prev && prev !== action) action.crossFadeFrom(prev, CROSSFADE, false);
		s.current = action;
		s.reaction = action;
	}, []);

	const restLoop = useCallback(() => {
		const current = state.current.current;
		return current && isIdleAction(current) ? current : idleAction();
	}, [idleAction]);

	/// L'attente ; il saluera une fois arrivé à sa place (voir `land`)
	useLayoutEffect(() => {
		if (!actions || Object.keys(actions).length === 0) return;
		const s = state.current;
		playLoop(idleAction());
		mixer.update(0);
		/// Pieds sur l'herbe : le cadrage du modèle centre sa boîte englobante,
		/// pas ses semelles. On mesure le point le plus bas de la pose de départ
		/// et on remonte le corps d'autant.
		/// De même, sa queue décale son milieu : on le centre sur ses pieds, pour
		/// qu'il tourne sur place et passe au milieu de la porte.
		if (root.current && body.current) {
			body.current.position.set(0, 0, 0);
			const lowest = lowestPoint(scene, root.current);
			if (Number.isFinite(lowest)) {
				const stance = new THREE.Vector3();
				const bones = Object.values(feet).filter((bone) => bone !== null);
				for (const bone of bones) stance.add(root.current.worldToLocal(bone.getWorldPosition(new THREE.Vector3())));
				stance.divideScalar(Math.max(bones.length, 1));
				body.current.position.set(-stance.x, GROUND_CLEARANCE - FIT_HEIGHT / 2 - lowest, -stance.z);
			}
		}
		scene.visible = true;
		invalidate();

		const onFinished = (event: { action: THREE.AnimationAction }) => {
			if (event.action !== s.reaction) return;
			s.reaction = null;
			if (s.phase === "idle") playLoop(restLoop());
		};
		mixer.addEventListener("finished", onFinished);
		return () => {
			mixer.removeEventListener("finished", onFinished);
			mixer.stopAllAction();
			s.current = null;
			s.reaction = null;
			s.walk = null;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- lancé une fois par instance de Milo
	}, [actions, mixer, scene]);

	/// Les attentes s'enchaînent (Idle, Idle2, Idle3) tant que rien d'autre ne joue
	useEffect(
		() =>
			alternateIdlesOnLoop(mixer, actions, () => state.current.current, (next) => {
				const s = state.current;
				if (s.reaction || s.phase !== "idle") return;
				playLoop(next);
			}),
		[mixer, actions, playLoop],
	);

	const head = useMemo(() => scene.getObjectByName("DEF-head") ?? null, [scene]);
	const anchor = useMemo(
		() => ({
			head: new THREE.Vector3(),
			ground: new THREE.Vector3(),
			v: new THREE.Vector3(),
			key: "",
			element: null as HTMLElement | null,
		}),
		[],
	);
	const tmp = useMemo(
		() => ({
			a: new THREE.Vector3(),
			b: new THREE.Vector3(),
			heel: new THREE.Vector3(),
			toe: new THREE.Vector3(),
			viewport: new THREE.Vector2(),
		}),
		[],
	);

	/// (taille actuelle de la toile : voir CameraRig)
	const project = (offset: THREE.Vector3) => {
		const { size } = get();
		anchor.v.copy(anchor.head).add(offset).project(camera);
		return [Math.round(((anchor.v.x + 1) / 2) * size.width), Math.round(((1 - anchor.v.y) / 2) * size.height)];
	};

	/** Un pas : le talon `heel` se pose, la pointe `toe` de l'autre pied pousse */
	const footfall = (heel: THREE.Object3D | null, toe: THREE.Object3D | null) => {
		const group = root.current;
		if (!heel || !toe || !group) return;
		heel.getWorldPosition(tmp.heel);
		toe.getWorldPosition(tmp.toe);
		const ground = groundUnder(tmp.heel.x, tmp.heel.z);
		if (!ground) return;
		tmp.heel.y = groundHeight(tmp.heel.x, tmp.heel.z);
		tmp.toe.y = groundHeight(tmp.toe.x, tmp.toe.z);
		const yaw = state.current.yaw;
		footsteps.step(tmp.heel, tmp.toe, -Math.sin(yaw), -Math.cos(yaw), ground);
	};

	const lastBridge = useRef(bridge);
	useFrame((frame, delta) => {
		const s = state.current;
		const group = root.current;
		if (!group) return;

		/// Retour sur l'accueil : la scène a survécu, mais la page est neuve.
		/// Milo reprend sa place devant la porte, comme au premier jour.
		if (lastBridge.current !== bridge) {
			lastBridge.current = bridge;
			/// Repart de « idle » : si la page demande une sortie de classe, elle démarre ci-dessous
			s.phase = "idle";
			s.reaction = null;
			s.yaw = 0;
			group.visible = true;
			footsteps.clear();
			playLoop(restLoop());
		}

		/// Changement de phase demandé par l'interface
		if (bridge.phase !== s.phase) {
			const previous = s.phase;
			s.phase = bridge.phase;
			if (s.phase === "inviting") {
				/// Il montre la porte du doigt, tant qu'on la survole (le bras se
				/// lève pendant le fondu, un peu plus long que d'habitude)
				const point = findAction(actions, "Point");
				if (point && !reducedMotion) {
					s.reaction = null;
					playLoop(point, POINT_FADE);
				}
			} else if (s.phase === "entering" || s.phase === "exiting") {
				s.walkTime = 0;
				s.stepPhase = -1;
				s.reaction = null;
				s.walk = reducedMotion ? null : findAction(actions, "Walk");
				playLoop(s.walk);
				/// Il sort de derrière le mur de la classe, déjà tourné dans le sens de la marche
				if (s.phase === "exiting") {
					routes.exit.getTangentAt(0, tmp.b);
					s.yaw = Math.atan2(tmp.b.x, tmp.b.z);
				}
			} else if (previous === "inviting" && !s.reaction) {
				playLoop(restLoop());
			}
		}

		const walking = s.phase === "entering" || s.phase === "exiting";
		/// Réaction ponctuelle (clic sur Milo…)
		if (bridge.reactions.length && !walking) {
			const action = findAction(actions, bridge.reactions.shift() ?? "");
			if (action) playOnce(action);
		}
		/// Garde-fou : plus rien ne joue, Milo serait figé
		if (!s.reaction && !walking && s.current && !s.current.isRunning()) playLoop(restLoop());

		const dt = frameStep(delta);
		if (walking) {
			/// Il marche le long du trajet, tourné dans le sens de la marche
			const exiting = s.phase === "exiting";
			const path = exiting ? routes.exit : routes.entry;
			const length = exiting ? routes.exitLength : routes.entryLength;
			const duration = exiting ? routes.exitSeconds : routes.entrySeconds;
			s.walkTime = reducedMotion ? duration : s.walkTime + dt;
			const { distance, speed } = walkProfile(s.walkTime, duration, length, exiting);
			const u = THREE.MathUtils.clamp(distance / length, 0, 1);
			path.getPointAt(u, tmp.a);
			path.getTangentAt(u, tmp.b);
			/// Au-delà du bout du trajet, il continue tout droit
			if (distance > length) tmp.a.addScaledVector(tmp.b, distance - length);
			group.position.set(tmp.a.x, groundHeight(tmp.a.x, tmp.a.z) + FIT_HEIGHT / 2, tmp.a.z);
			s.yaw = dampAngle(s.yaw, Math.atan2(tmp.b.x, tmp.b.z), 9, dt);

			const walk = s.walk;
			if (walk) {
				/// La cadence des pas suit la vitesse : les pieds ne glissent pas
				walk.setEffectiveTimeScale(Math.max(speed / (WALK_CLIP_UNITS_PER_SECOND * modelUnit.current), 0.2));
				/// Un pied se pose à chaque demi-cycle : le gauche au début, le droit au milieu
				const phase = (walk.time / walk.getClip().duration) % 1;
				const last = s.stepPhase;
				s.stepPhase = phase;
				if (last >= 0 && group.visible && speed > 0.2 && walk.getEffectiveWeight() > 0.5) {
					if (phase < last) footfall(feet.heelL, feet.toeR);
					else if (last < 0.5 && phase >= 0.5) footfall(feet.heelR, feet.toeL);
				}
			}

			if (exiting) {
				group.visible = true;
				if (u >= routes.doorClosesAt) bridge.doorOpen = false;
				/// Arrivé à sa place : il se retourne vers l'élève et le salue
				if (s.walkTime >= duration) {
					s.phase = "idle";
					bridge.phase = "idle";
					bridge.doorOpen = false;
					bridge.reactions.push("Hello");
					bridge.onExitDone?.();
				}
			} else {
				/// L'écran est tout illuminé : on change de page. Si ça tarde, il
				/// disparaît plutôt que de traverser le fond de la classe.
				group.visible = s.walkTime < duration + ENTRY_OVERRUN;
			}
		} else {
			group.visible = true;
			group.position.set(bridge.spot[0], FIT_HEIGHT / 2, bridge.spot[1]);
			const target = s.phase === "inviting" ? INVITE_YAW : 0;
			s.yaw = reducedMotion ? target : dampAngle(s.yaw, target, 6, dt);
		}
		group.rotation.y = s.yaw;

		frame.gl.getDrawingBufferSize(tmp.viewport);
		footsteps.update(dt, tmp.viewport.y / 2, 1 - night * 0.55);
		updateAngelCircleGlow(scene, frame.clock.elapsedTime);

		/// Bulle accrochée à la tête : position écran, écrite sans passer par React
		const bubble = bridge.bubble;
		if (bubble && head) {
			head.getWorldPosition(anchor.head);
			const [ax, ay] = project(BUBBLE_SIDE_OFFSET);
			const [hx, hy] = project(BUBBLE_ABOVE_OFFSET);
			const key = `${ax},${ay},${hx},${hy}`;
			if (key !== anchor.key || bubble !== anchor.element) {
				anchor.key = key;
				anchor.element = bubble;
				bubble.style.setProperty("--ax", `${ax}px`);
				bubble.style.setProperty("--ay", `${ay}px`);
				bubble.style.setProperty("--hx", `${hx}px`);
				bubble.style.setProperty("--hy", `${hy}px`);
			}
		}

		group.getWorldPosition(anchor.ground);
		miloOnGround.x = anchor.ground.x;
		miloOnGround.y = anchor.ground.y - FIT_HEIGHT / 2;
		miloOnGround.z = anchor.ground.z;

		/// Entrée en classe, ou retour : le rideau en cercle suit la tête de Milo
		/// (px dans la fenêtre : la toile n'est pas forcément collée au coin de l'écran)
		if ((bridge.phase === "entering" || bridge.phase === "exiting") && head) {
			head.getWorldPosition(anchor.head);
			const { size } = get();
			const [cx, cy] = project(IRIS_CENTER_OFFSET);
			const [tx, ty] = project(IRIS_TOP_OFFSET);
			const iris = bridge.iris ?? (bridge.iris = { x: 0, y: 0, r: 0 });
			iris.x = size.left + cx;
			iris.y = size.top + cy;
			iris.r = Math.hypot(tx - cx, ty - cy) * IRIS_MARGIN;
		}
	});

	/// Il arrive par la droite après l'école, se balance en freinant et salue.
	/// S'il ressort de la classe, il est encore dedans : il arrive avec elle.
	const returning = useMemo(() => bridge.phase === "exiting", [bridge]);
	const land = useCallback(() => {
		if (!returning && !reducedMotion) bridge.reactions.push("Hello");
	}, [bridge, returning, reducedMotion]);

	return (
		<>
			<Arrive
				bridge={bridge}
				timing={returning ? ARRIVAL.house : ARRIVAL.milo}
				sway={returning ? undefined : bridge.spot}
				onLand={land}
			>
				<group ref={root}>
					<group ref={body}>
						<primitive object={scene} />
					</group>
					{/* Zone de clic : une capsule invisible autour de Milo, au lieu de
					    tester les ~50 000 triangles animés du modèle */}
					<mesh visible={false} {...partHandlers(bridge, "milo")}>
						<capsuleGeometry args={[0.48, 0.8, 6, 12]} />
					</mesh>
				</group>
			</Arrive>
			{/* Herbe et poussière sous ses pas (coordonnées du monde) */}
			<primitive object={footsteps.points} />
		</>
	);
};

/** Point le plus bas (y) des maillages animés visibles, dans le repère de `frame` */
function lowestPoint(object: THREE.Object3D, frame: THREE.Object3D) {
	frame.updateMatrixWorld(true);
	const toFrame = frame.matrixWorld.clone().invert();
	const vertex = new THREE.Vector3();
	let lowest = Infinity;
	object.traverse((child) => {
		const mesh = child as THREE.SkinnedMesh;
		if (!mesh.isSkinnedMesh || !mesh.visible) return;
		const toLocal = toFrame.clone().multiply(mesh.matrixWorld);
		const count = mesh.geometry.attributes.position.count;
		for (let i = 0; i < count; i++) {
			mesh.getVertexPosition(i, vertex).applyMatrix4(toLocal);
			if (vertex.y < lowest) lowest = vertex.y;
		}
	});
	return lowest;
}

/** Amortit un angle vers sa cible par le plus court chemin */
function dampAngle(current: number, target: number, speed: number, dt: number) {
	const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
	return current + diff * (1 - Math.exp(-speed * dt));
}

/* ============================================================== EN COULISSE */

/// La tenue de Milo vient du serveur : on l'attend un peu, pour la préparer avec lui
const OUTFIT_WAIT_MS = 700;

/** Une image que personne ne voit (l'affiche d'attente est par-dessus), avec tout
 *  ce que la scène contient, même hors du cadre : les formes partent d'avance à
 *  la carte graphique */
function drawUnseen(state: RootState) {
	const culled: THREE.Object3D[] = [];
	state.scene.traverse((object) => {
		if (!object.frustumCulled) return;
		object.frustumCulled = false;
		culled.push(object);
	});
	advance(state.clock.elapsedTime, false, state);
	for (const object of culled) object.frustumCulled = true;
}

/**
 * Première visite : la scène se prépare avant d'être montrée (shaders, images,
 * formes, voir sceneWarmup). Fait au moment de l'afficher, tout cela figeait
 * l'écran pendant que l'école arrivait. La scène ne se dessine pas avant.
 */
const Backstage: React.FC<{ onReady: () => void }> = ({ onReady }) => {
	const get = useThree((state) => state.get);
	const { isReady: outfitKnown } = useEquippedMeshNames();
	const [waited, setWaited] = useState(false);
	useEffect(() => {
		const id = window.setTimeout(() => setWaited(true), OUTFIT_WAIT_MS);
		return () => window.clearTimeout(id);
	}, []);

	/// (la page a pu changer pendant la préparation : on prévient celle qui est là)
	const latest = useRef(onReady);
	useEffect(() => {
		latest.current = onReady;
		if (schoolScene.ready) onReady();
	}, [onReady]);

	const go = outfitKnown || waited;
	useEffect(() => {
		if (!go || schoolScene.ready) return;
		let cancelled = false;
		const { gl, camera, scene } = get();
		const done = () => {
			if (cancelled) return;
			drawUnseen(get());
			latest.current();
		};
		/// Ce qui est caché compris (la classe derrière la porte…), sauf les
		/// vêtements que Milo ne porte pas
		const yard = scene.getObjectByName(YARD);
		const objects = new Set([...drawablesIn(scene), ...(yard ? drawablesIn(yard, { hidden: true }) : [])]);
		warmUp({ gl, objects: [...objects], camera, scene, cancelled: () => cancelled }).then(done, done);
		return () => {
			cancelled = true;
		};
	}, [go, get]);
	return null;
};

/* ============================================================== CANVAS */

/// Nom du décor dans la scène (voir Backstage)
const YARD = "cour";

export interface MiloSchoolScene3DProps {
	bridge: MiloSchoolBridge;
	/** Carte visible à l'écran : la scène ne tourne que dans ce cas */
	active: boolean;
	reducedMotion: boolean;
	/** Milo suit le curseur des yeux (désactivé pendant l'entrée en classe) */
	gaze: boolean;
	/** 0 = jour, 1 = nuit */
	night: number;
	/** Fenêtre étroite : la pancarte se rapproche de la porte */
	narrow: boolean;
	missions: MissionsSummary;
	unreadNews: number;
	onReady?: () => void;
	/** La scène n'a pas pu se charger : l'accueil doit s'en passer */
	onFailed?: () => void;
}

/// Réglages du moteur, lus à sa création (objets constants : la scène survit
/// aux visites, voir MiloSchoolCanvas)
const ENGINE = {
	shadows: true,
	/// Toute la page : on plafonne la densité de pixels pour rester fluide
	dpr: [1, 1.5] as [number, number],
	camera: { position: [NARROW_CENTER_X, 2.4, CAMERA_DISTANCE] as [number, number, number], fov: 30, near: 0.1, far: 80 },
	/// (toile opaque : le navigateur n'a pas à la mélanger à la page)
	gl: { antialias: true, alpha: false, powerPreference: "high-performance" as const },
};
const onEngineCreated = ({ gl }: { gl: THREE.WebGLRenderer }) => {
	gl.setClearColor("#BFE4FA");
	/// (three.js relit sinon le journal de chaque shader, ce qui bloque la page)
	gl.debug.checkShaderErrors = false;
};

const MiloSchoolScene3D: React.FC<MiloSchoolScene3DProps> = ({
	bridge,
	active,
	reducedMotion,
	gaze,
	night,
	narrow,
	missions,
	unreadNews,
	onReady,
	onFailed,
}) => {
	/// Rien ne se dessine tant que la scène n'est pas prête (elle l'est déjà quand on revient)
	const [prepared, setPrepared] = useState(() => schoolScene.ready);
	const handleReady = useCallback(() => {
		schoolScene.ready = true;
		setPrepared(true);
		onReady?.();
	}, [onReady]);
	const handleFailed = useCallback(() => {
		schoolScene.failed = true;
		onFailed?.();
	}, [onFailed]);
	/// Saison de l'accueil (neige, guirlande, bonhomme de neige… cf. homeTheme.ts),
	/// lue une fois : elle ne change pas pendant la visite
	const look = useMemo(() => homeSeasonLook(), []);
	const season = useMemo(() => resolveHomeSeason(), []);
	return (
		<MiloSchoolCanvas
			frameloop={!prepared ? "never" : reducedMotion ? "demand" : active ? "always" : "never"}
			onDetach={reducedMotion ? undefined : parkArrivals}
			onFailed={handleFailed}
			config={ENGINE}
			onCreated={onEngineCreated}
		>
			<CameraRig bridge={bridge} reducedMotion={reducedMotion} />
			<Lights night={night} snowy={look.snowyLawn} />
			{/* Un seul Suspense : l'école et Milo apparaissent ensemble, et
			    l'horloge de leur arrivée par la droite démarre avec eux */}
			<Suspense fallback={null}>
				<ArrivalClock bridge={bridge} reducedMotion={reducedMotion} />
				<group name={YARD}>
					<MiloSchoolYard
						bridge={bridge}
						night={night}
						animate={!reducedMotion}
						reducedMotion={reducedMotion}
						narrow={narrow}
						missions={missions}
						unreadNews={unreadNews}
						season={season}
						look={look}
					/>
				</group>
				<SchoolMilo
					look={look}
					bridge={bridge}
					gaze={gaze && !reducedMotion}
					reducedMotion={reducedMotion}
					night={night}
				/>
				<Backstage onReady={handleReady} />
			</Suspense>
		</MiloSchoolCanvas>
	);
};

/// La page se rend à nouveau à chaque lettre que Milo prononce : la scène n'a
/// pas à suivre. (Mouvements réduits : pas de lettre à lettre, et la scène ne se
/// redessine qu'à la demande, à chaque rendu de la page)
const sameScene = (before: MiloSchoolScene3DProps, after: MiloSchoolScene3DProps) =>
	!after.reducedMotion &&
	(Object.keys(after) as (keyof MiloSchoolScene3DProps)[]).every((name) => Object.is(before[name], after[name]));

export default memo(MiloSchoolScene3D, sameScene);
