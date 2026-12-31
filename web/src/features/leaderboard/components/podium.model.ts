import { useDeferredValue, useEffect, useLayoutEffect, useMemo } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { versioned } from "@shared/utils/assetVersion";
import {
	ATLAS_FRAGMENT,
	CUTOUT_FRAGMENT,
	PICK,
	PLAIN_VERTEX,
	PlainTextureLoader,
	TINTED_FRAGMENT,
	TINTED_VERTEX,
	christmasLights,
	grassMesh,
	leavesMesh,
	lightDevice,
	meshesOf,
	momentsAt,
	plainPositions,
	shaded,
	type BakedUniforms,
	type Meshes,
	type Moment,
} from "@shared/utils/bakedScene";
import type { LeaderboardTheme } from "@features/leaderboard/utils/leaderboardTheme";
import { PLACES, STAGE, STEP_SPOTS, isNarrow, type PodiumPlace } from "@features/leaderboard/components/podium.plan";

/// La remise des prix dessinée dans Blender, comme l'école de l'accueil (voir
/// @shared/utils/bakedScene) : ses fichiers, et les matières qui l'affichent.
///   classement_<saison>.glb     les formes, le feuillage et l'herbe
///   decor_                      l'estrade et tout ce qui est posé dessus, en une image
///   sol_, sol_etroit_           la pelouse, peinte vue de la caméra ; sur un écran en
///                               hauteur la caméra est plus loin, et le décor un peu
///                               différent (voir isNarrow)
///   fond_                       la lisière de la forêt
///   ombres_                     l'ombre des marches sur l'estrade, et celle d'un Milo
///                               sur sa marche
///   <…>_<saison>_<jour|nuit>    chaque image existe pour les deux moments

const IMAGES = ["decor", "fond", "ombres"] as const;
type ImageName = (typeof IMAGES)[number];
type ImageSet = Record<ImageName, THREE.Texture>;
type Lawn = Partial<Record<Moment, THREE.Texture>>;

const FOLDER = "/classement";
const modelPath = (season: LeaderboardTheme) => versioned(`${FOLDER}/classement_${season}.glb`);
const imagePaths = (season: LeaderboardTheme, moment: Moment) =>
	IMAGES.map((name) => versioned(`${FOLDER}/${name}_${season}_${moment}.webp`));
const lawnPath = (season: LeaderboardTheme, moment: Moment, narrow: boolean) =>
	versioned(`${FOLDER}/${narrow ? "sol_etroit" : "sol"}_${season}_${moment}.webp`);
const allImages = (season: LeaderboardTheme, moments: Moment[]) => moments.flatMap((moment) => imagePaths(season, moment));
const allLawns = (season: LeaderboardTheme, moments: Moment[], narrow: boolean) =>
	moments.map((moment) => lawnPath(season, moment, narrow));

/** La forme qu'aura la scène, avant que la page ne soit en place : de quoi
 *  télécharger d'avance la bonne pelouse (mesures du menu : SideBar.css) */
function likelyNarrow() {
	const { innerWidth: width, innerHeight: height } = window;
	const phone = width <= 768;
	const menu = phone ? 0 : width <= 1024 ? 264 : 304;
	return isNarrow((width - menu) / Math.max(height - (phone ? 64 : 0), 1));
}

/** Télécharge d'avance le décor du moment : pendant que les joueurs arrivent
 *  du serveur, il est déjà en route */
export function preloadPodium(season: LeaderboardTheme, night: number) {
	useGLTF.preload(modelPath(season));
	const moments = momentsAt(night);
	useLoader.preload(PlainTextureLoader, allImages(season, moments));
	useLoader.preload(PlainTextureLoader, allLawns(season, moments, likelyNarrow()));
}

/** Oublie un décor qui n'a pas pu se télécharger (réseau coupé…) : la prochaine
 *  visite de la page le redemandera */
export function forgetPodium(season: LeaderboardTheme, night: number) {
	const moments = momentsAt(night);
	useGLTF.clear(modelPath(season));
	useLoader.clear(PlainTextureLoader, allImages(season, moments));
	for (const narrow of [false, true]) useLoader.clear(PlainTextureLoader, allLawns(season, moments, narrow));
}

/* ============================================================== MATIÈRES */

/// Les « prises de vue » de la pelouse dans Blender (à ne changer qu'avec leurs
/// images) : l'œil, de combien il penche vers le sol, et son ouverture
const VIEW = {
	wide: { eye: [0, 3.57, 13], tilt: 17.1, open: [0.53, 0.1477] },
	narrow: { eye: [0, 6.09, 23.1], tilt: 17.25, open: [0.16, 0.1272] },
} as const;
/// L'image des ombres : l'estrade vue de dessus à gauche, le dessus d'une marche à droite
const SHADOWS = {
	stage: { x: 4, z: 1.7, y: STAGE.height + 0.02, u0: 0, u1: 512 / 768, shown: 1 },
	/// (le bord de la marche est rond : l'ombre s'arrête avant)
	milo: { x: 0.82, z: 0.7, y: 0.007, u0: 512 / 768, u1: 1, shown: 0.93 },
};

/** Valeurs communes aux matières : l'heure, le vent, et l'arrivée du podium */
export interface PodiumUniforms extends BakedUniforms {
	/** Hauteur de chaque marche (0 : sous l'estrade, 1 : en place) */
	risen: { value: THREE.Vector3 };
	/** Présence de chaque Milo (0 à 1) : son ombre grandit avec lui */
	present: { value: THREE.Vector3 };
}

/// La pelouse : chaque point du sol retrouve sa place dans l'image prise depuis
/// l'œil de Blender
const LAWN_VERTEX = /* glsl */ `
	uniform vec3 eye;
	varying vec3 vFromEye;
	void main() {
		vec4 world = modelMatrix * vec4(position, 1.0);
		vFromEye = world.xyz - eye;
		gl_Position = projectionMatrix * viewMatrix * world;
	}
`;
const LAWN_FRAGMENT = /* glsl */ `
	${PICK}
	uniform vec2 tilt;
	uniform vec2 open;
	varying vec3 vFromEye;
	void main() {
		vec3 p = vFromEye;
		float depth = -p.y * tilt.x - p.z * tilt.y;
		vec2 at = vec2(p.x, p.y * tilt.y - p.z * tilt.x) / (depth * open);
		gl_FragColor = vec4(lit(vec2(0.5 + 0.5 * at.x, 0.5 - 0.5 * at.y)).rgb, 1.0);
	}
`;

/// Les ballons se balancent au bout de leur ficelle, chacun à son rythme
const BALLOON_VERTEX = /* glsl */ `
	uniform float time;
	attribute vec4 sway;
	varying vec2 vUv;
	void main() {
		vUv = uv;
		float t = time * 0.9 + sway.y * 40.0;
		vec4 world = modelMatrix * vec4(position, 1.0);
		world.xyz += vec3(sin(t), 0.35 * sin(t * 1.7), 0.6 * cos(t * 0.8)) * 0.07 * sway.x;
		gl_Position = projectionMatrix * viewMatrix * world;
	}
`;

/// Les fanions battent au vent : la pointe bouge, la corde reste en place
const BUNTING_VERTEX = /* glsl */ `
	uniform float night;
	uniform float time;
	attribute vec4 color;
	attribute vec4 color_1;
	attribute vec4 sway;
	varying vec3 vTint;
	void main() {
		vTint = mix(color.rgb, color_1.rgb, night);
		vec4 world = modelMatrix * vec4(position, 1.0);
		float gust = sin(time * 2.1 + world.x * 2.4) + 0.4 * sin(time * 4.7 + world.x * 6.0);
		world.xyz += vec3(0.25, 0.0, 1.0) * gust * 0.045 * sway.x;
		gl_Position = projectionMatrix * viewMatrix * world;
	}
`;

/// Ombres portées sur l'estrade et sur les marches : elles assombrissent ce
/// qu'elles couvrent, et grandissent avec ce qui les projette
const SHADOW_VERTEX = /* glsl */ `
	uniform vec3 risen;
	uniform vec3 present;
	uniform vec3 heights;
	attribute float owner;
	varying vec2 vUv;
	varying vec4 vStrength;
	varying float vX;
	void main() {
		vUv = uv;
		vec3 p = position;
		int place = int(owner + 0.5) - 1;
		/// (sur l'estrade : l'ombre de l'ardoise, toujours là, puis celle de chaque marche)
		vStrength = place < 0 ? vec4(clamp(risen, 0.0, 1.0), 0.0) : vec4(0.0, 0.0, 0.0, clamp(present[place], 0.0, 1.0));
		if (place >= 0) p.y += heights[place] * risen[place];
		vX = position.x;
		gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
	}
`;
const SHADOW_FRAGMENT = /* glsl */ `
	${PICK}
	varying vec2 vUv;
	varying vec4 vStrength;
	varying float vX;
	void main() {
		float middle = smoothstep(-1.0, -0.8, vX) - smoothstep(0.8, 1.0, vX);
		float side = vX < 0.0 ? vStrength.y : vStrength.z;
		float strength = max(vStrength.w, mix(side, vStrength.x, middle));
		gl_FragColor = vec4(mix(vec3(1.0), lit(vUv).rgb, strength), 1.0);
	}
`;

/* ============================================================== FORMES */

/** Tout ce que la remise des prix affiche, prêt à poser dans la scène */
export interface PodiumModel {
	uniforms: PodiumUniforms;
	/** Estrade, portique, arbres, herbe… : ce qui est là d'un bout à l'autre */
	scenery: THREE.Object3D[];
	/** L'ardoise sur son chevalet (absente d'un écran en hauteur) */
	slate: THREE.Object3D | null;
	/** Le bonhomme de neige (à Noël) */
	snowman: THREE.Object3D | null;
	/** Une marche du podium, dans les coordonnées de la scène */
	step: (place: PodiumPlace) => THREE.Object3D | null;
	/** Étale l'image de la pelouse : elle change avec la forme de l'écran */
	paintLawn: (lawn: Lawn, narrow: boolean) => void;
}

interface ShadowSpot {
	x: number;
	z: number;
	u0: number;
	u1: number;
	/** Part du rectangle à montrer, depuis son milieu */
	shown: number;
}

/** Un rectangle posé à plat, dans une part de l'image des ombres */
function shadowPatch(at: { x: number; y: number; owner: number }, { x, z, u0, u1, shown }: ShadowSpot) {
	const patch = new THREE.PlaneGeometry(x * 2 * shown, z * 2 * shown).rotateX(-Math.PI / 2).translate(at.x, at.y, 0);
	const uv = patch.getAttribute("uv");
	const inside = (t: number) => 0.5 + (t - 0.5) * shown;
	/// (image rangée de haut en bas)
	for (let i = 0; i < uv.count; i++) uv.setXY(i, THREE.MathUtils.lerp(u0, u1, inside(uv.getX(i))), 1 - inside(uv.getY(i)));
	return { patch, owner: at.owner };
}

function buildShadows() {
	const patches = [
		shadowPatch({ x: 0, y: SHADOWS.stage.y, owner: 0 }, SHADOWS.stage),
		...PLACES.map((place) =>
			shadowPatch({ x: STEP_SPOTS[place].x, y: STAGE.height + SHADOWS.milo.y, owner: place }, SHADOWS.milo),
		),
	];
	const merge = (name: string) => patches.flatMap(({ patch }) => Array.from(patch.getAttribute(name).array));
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute("position", new THREE.Float32BufferAttribute(merge("position"), 3));
	geometry.setAttribute("uv", new THREE.Float32BufferAttribute(merge("uv"), 2));
	geometry.setAttribute("owner", new THREE.Float32BufferAttribute(patches.flatMap(({ owner }) => [owner, owner, owner, owner]), 1));
	geometry.setIndex(patches.flatMap(({ patch }, i) => Array.from(patch.index?.array ?? [], (vertex) => vertex + i * 4)));
	for (const { patch } of patches) patch.dispose();
	return geometry;
}

function buildPodium(
	meshes: Meshes,
	sets: Partial<Record<Moment, ImageSet>>,
	uniforms: PodiumUniforms,
	grassShare: number,
): PodiumModel & { dispose: () => void } {
	const trash: { dispose: () => void }[] = [];
	const keep = <T extends { dispose: () => void }>(thing: T) => (trash.push(thing), thing);
	const images = (name: ImageName) => ({ jour: sets.jour?.[name], nuit: sets.nuit?.[name] });
	const { night, time } = uniforms;

	const painted = keep(shaded(images("decor"), uniforms, { vertexShader: PLAIN_VERTEX, fragmentShader: ATLAS_FRAGMENT }));
	const swaying = keep(
		shaded(images("decor"), uniforms, { vertexShader: BALLOON_VERTEX, fragmentShader: ATLAS_FRAGMENT, uniforms: { time } }),
	);
	const tinted = keep(
		new THREE.ShaderMaterial({
			vertexShader: TINTED_VERTEX,
			fragmentShader: TINTED_FRAGMENT,
			uniforms: { night },
			side: THREE.DoubleSide,
		}),
	);
	const flapping = keep(
		new THREE.ShaderMaterial({
			vertexShader: BUNTING_VERTEX,
			fragmentShader: TINTED_FRAGMENT,
			uniforms: { night, time },
			side: THREE.DoubleSide,
		}),
	);

	/// Peint après les Milo, qui en cachent une partie : autant de points en moins
	const behind = <T extends THREE.Object3D | null>(object: T, order = 0.5) => {
		if (object) object.renderOrder = order;
		return object;
	};
	/// Une forme du fichier, à sa place, sous la matière voulue
	const placed = (name: string, material: THREE.Material) => {
		const source = meshes[name];
		if (!source) return null;
		const { geometry } = source;
		const sway = geometry.getAttribute("_sway");
		if (sway) geometry.setAttribute("sway", sway);
		const mesh = new THREE.Mesh(geometry, material);
		source.updateMatrixWorld(true);
		mesh.applyMatrix4(source.matrixWorld);
		return behind(mesh);
	};

	const lawnMaterial = keep(
		shaded({ jour: sets.jour && null, nuit: sets.nuit && null }, uniforms, {
			vertexShader: LAWN_VERTEX,
			fragmentShader: LAWN_FRAGMENT,
			uniforms: {
				eye: { value: new THREE.Vector3() },
				tilt: { value: new THREE.Vector2() },
				open: { value: new THREE.Vector2() },
			},
		}),
	);
	/// (la pelouse : après tout ce qui la cache, herbe, estrade et Milo)
	const lawn = behind(placed("sol", lawnMaterial), 1);

	/// La lisière est peinte sur un plan, loin derrière l'estrade. Le cœur des
	/// arbres cache le ciel ; seul le bord de leur feuillage se mélange à lui
	const forest = behind(
		placed("lisiere_1", keep(shaded(images("fond"), uniforms, { vertexShader: PLAIN_VERTEX, fragmentShader: ATLAS_FRAGMENT }))),
		1,
	);
	const treetops = placed(
		"lisiere_2",
		keep(
			shaded(images("fond"), uniforms, {
				vertexShader: PLAIN_VERTEX,
				fragmentShader: CUTOUT_FRAGMENT,
				transparent: true,
				depthWrite: false,
			}),
		),
	);
	if (treetops) treetops.renderOrder = -1;

	const shadows = new THREE.Mesh(
		keep(buildShadows()),
		keep(
			shaded(images("ombres"), uniforms, {
				vertexShader: SHADOW_VERTEX,
				fragmentShader: SHADOW_FRAGMENT,
				uniforms: {
					risen: uniforms.risen,
					present: uniforms.present,
					heights: { value: new THREE.Vector3(...PLACES.map((place) => STEP_SPOTS[place].height)) },
				},
				transparent: true,
				depthWrite: false,
				/// La couleur du dessous, multipliée par l'ombre
				blending: THREE.CustomBlending,
				blendSrc: THREE.DstColorFactor,
				blendDst: THREE.ZeroFactor,
			}),
		),
	);
	shadows.frustumCulled = false;

	const lights = (() => {
		const { ampoules } = meshes;
		if (!ampoules) return [];
		const sizes = ampoules.geometry.getAttribute("_taille");
		const spots = plainPositions(ampoules);
		const size = Float32Array.from({ length: spots.count }, (_, i) => sizes.getX(i));
		/// (le fichier donne le milieu de chaque ampoule ; elle pend à son fil)
		const hung = Array.from({ length: spots.count }, (_, i) =>
			new THREE.Vector3().fromBufferAttribute(spots, i).add(new THREE.Vector3(0, 0.05 * size[i], 0)),
		);
		const { bulbs, halos, dispose } = christmasLights(hung, uniforms, size);
		keep({ dispose });
		return [bulbs, halos];
	})();

	const present = (list: (THREE.Object3D | null)[]) => list.filter((object): object is THREE.Object3D => object !== null);
	const steps = PLACES.map((place) => placed(`marche_${place}`, painted));
	return {
		uniforms,
		scenery: present([
			placed("decor", painted),
			placed("cadeaux", painted),
			placed("ballons_g", swaying),
			placed("ballons_d", swaying),
			placed("fanions", flapping),
			placed("v_decor", tinted),
			behind(leavesMesh(meshes.touffe, meshes.poses_touffe, uniforms, keep)),
			behind(leavesMesh(meshes.aiguille, meshes.poses_aiguille, uniforms, keep)),
			behind(grassMesh(meshes.herbe, meshes.poses_herbe, uniforms, grassShare, keep)),
			lawn,
			forest,
			treetops,
			shadows,
			...lights,
		]),
		slate: placed("ardoise", painted),
		snowman: placed("bonhomme", painted),
		step: (place) => steps[place - 1],
		paintLawn: ({ jour = null, nuit = null }, narrow) => {
			const { eye, tilt, open } = VIEW[narrow ? "narrow" : "wide"];
			const { uniforms: values } = lawnMaterial;
			values.dayMap.value = jour;
			values.nightMap.value = nuit;
			values.eye.value.set(...eye);
			values.tilt.value.set(Math.sin(THREE.MathUtils.degToRad(tilt)), Math.cos(THREE.MathUtils.degToRad(tilt)));
			values.open.value.set(...open);
		},
		dispose: () => trash.forEach((thing) => thing.dispose()),
	};
}

const asSet = (textures: THREE.Texture[]) =>
	Object.fromEntries(IMAGES.map((name, i) => [name, textures[i]])) as ImageSet;

/** Charge le décor de la saison (suspend le rendu), et le tient à l'heure.
 *  `narrow` : écran en hauteur, la pelouse n'est pas la même */
export function usePodiumModel(season: LeaderboardTheme, night: number, narrow: boolean, animate: boolean): PodiumModel {
	const { scene } = useGLTF(modelPath(season));
	/// Au crépuscule, les images de la nuit arrivent pendant que la scène
	/// continue de s'afficher avec celles du jour (valeur différée)
	const shown = useDeferredValue(momentsAt(night).join());
	const moments = useMemo(() => shown.split(",") as Moment[], [shown]);
	const textures = useLoader(PlainTextureLoader, allImages(season, moments));
	/// De même quand la fenêtre change de forme : l'autre pelouse remplace la
	/// première une fois téléchargée, sans rebâtir le décor
	const lawnNarrow = useDeferredValue(narrow);
	const lawns = useLoader(PlainTextureLoader, allLawns(season, moments, lawnNarrow));

	const uniforms = useMemo<PodiumUniforms>(
		() => ({
			night: { value: night },
			time: { value: 0 },
			milo: { value: new THREE.Vector3() },
			risen: { value: new THREE.Vector3() },
			present: { value: new THREE.Vector3() },
		}),
		// eslint-disable-next-line react-hooks/exhaustive-deps -- (l'heure de départ ; la suite est tenue à jour plus bas)
		[],
	);
	const model = useMemo(() => {
		const sets: Partial<Record<Moment, ImageSet>> = {};
		moments.forEach((moment, i) => {
			sets[moment] = asSet(textures.slice(i * IMAGES.length, (i + 1) * IMAGES.length));
		});
		return buildPodium(meshesOf(scene), sets, uniforms, lightDevice() ? 0.5 : 1);
	}, [scene, moments, textures, uniforms]);
	useEffect(() => () => model.dispose(), [model]);

	const invalidate = useThree((state) => state.invalidate);
	useLayoutEffect(() => {
		/// (l'arrivée regarde plus loin que l'image : la pelouse s'y prolonge en miroir)
		for (const lawn of lawns) lawn.wrapS = lawn.wrapT = THREE.MirroredRepeatWrapping;
		model.paintLawn(Object.fromEntries(moments.map((moment, i) => [moment, lawns[i]])), lawnNarrow);
		invalidate();
	}, [model, moments, lawns, lawnNarrow, invalidate]);
	/// La carte graphique oublie le décor quand on quitte la page (les fichiers,
	/// eux, restent en mémoire : le retour est immédiat)
	useEffect(
		() => () => {
			for (const texture of [...textures, ...lawns]) texture.dispose();
		},
		[textures, lawns],
	);
	useEffect(() => {
		uniforms.night.value = night;
		invalidate();
	}, [uniforms, night, invalidate]);
	useFrame((_, delta) => {
		if (animate) uniforms.time.value += Math.min(delta, 0.1);
	});
	return model;
}
