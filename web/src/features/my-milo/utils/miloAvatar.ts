import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import {
	MILO_MODEL_PATH,
	applyAngelCircleGlow,
	applyEquippedAccessories,
	applyMetalReflections,
	isBodyPart,
	openedMilo,
	type OpenedMilo,
} from "@features/my-milo/utils/miloModel";
import { quietMoment } from "@shared/utils/quietMoment";
import { compileObjects, drawablesIn, inSlices, nextFrame, warmUp } from "@shared/utils/sceneWarmup";
import { isWebGLAvailable } from "@shared/utils/webgl";

/// Portrait de Milo rendu en image, pour servir de photo de profil.
///
/// Un <Canvas> react-three-fiber par avatar serait ingérable : chaque canvas
/// ouvre un contexte WebGL et les navigateurs en limitent le nombre à une
/// poignée (~8 à 16). Une liste d'amis en dépasse vite le compte. On utilise
/// donc UN seul rendu hors écran, partagé, dont le résultat est mis en cache
/// par combinaison d'accessoires : quelques images pour toute l'application.
///
/// Il se prépare pendant que la page vit (Milo qui salue à l'accueil). Fait d'un
/// bloc, il figeait l'écran : il avance par petits morceaux, un par image.

/// Taille de rendu : l'avatar est affiché bien plus petit, on garde de la marge
/// pour les écrans à forte densité
const RENDER_SIZE = 256;
/// Images du modèle plus grandes que ça (la fourrure : 2048) : réduites, le
/// portrait n'en montre pas davantage
const MAP_SIZE = 512;
/// Cadrage portrait : tête entière et haut du buste. Le corps tient entre
/// -1.05 et +1.05, le menton est vers 0 et les oreilles vers 1.05.
const FIT_HEIGHT = 2.1;
const FRAME_TOP = 1.3;
const FRAME_HEIGHT = 1.85;
const CAMERA_FOV = 20;

/// Une image par combinaison d'accessoires
const cache = new Map<string, string>();

/// Clé stable, indépendante de l'ordre d'équipement
export const avatarKey = (meshNames: string[]) =>
	[...new Set(meshNames)].sort().join("|") || "nu";

/// Le Milo d'une scène déjà ouverte, sinon le même fichier que partout ailleurs
/// (déjà en cache, pas de second téléchargement). Il est compressé (meshopt, cf.
/// tools/optimize-milo-glb) : useGLTF branche le décodeur tout seul, GLTFLoader non.
const openMilo = async (): Promise<OpenedMilo> =>
	openedMilo() ?? new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(MILO_MODEL_PATH);

/// Boîte englobante du corps seul : le portrait garde le même cadrage quels
/// que soient les accessoires portés
async function measureBody(model: THREE.Object3D, pause: () => Promise<void>) {
	const box = new THREE.Box3();
	const parts: THREE.Object3D[] = [];
	model.updateMatrixWorld(true);
	model.traverse((child) => {
		if ((child as THREE.Mesh).isMesh && isBodyPart(child)) parts.push(child);
	});
	for (const part of parts) {
		await pause();
		box.expandByObject(part);
	}
	return box;
}

interface Rig {
	renderer: THREE.WebGLRenderer;
	scene: THREE.Scene;
	camera: THREE.PerspectiveCamera;
	model: THREE.Object3D;
}

let rigPromise: Promise<Rig> | null = null;

/// En développement : un rechargement à chaud libère le rendu hors écran
/// (sinon chaque rechargement laissait un contexte WebGL ouvert de plus)
if (import.meta.hot) {
	import.meta.hot.dispose(() => {
		void rigPromise?.then((rig) => {
			rig.renderer.dispose();
			rig.renderer.forceContextLoss();
		});
		rigPromise = null;
	});
}

async function buildRig(): Promise<Rig> {
	const { scene: opened, animations } = await openMilo();
	const pause = inSlices();
	const model = cloneSkinned(opened);

	/// La pose de bind est une T-pose : on applique la première frame de
	/// l'animation d'attente pour obtenir un portrait naturel
	const idle = animations.find((clip) => clip.name.toLowerCase() === "idle") ?? animations[0];
	if (idle) {
		const mixer = new THREE.AnimationMixer(model);
		mixer.clipAction(idle).play();
		mixer.update(0);
	}

	/// Three met en cache la sphère englobante de chaque mesh : les petits
	/// meshes du visage se font sinon éliminer par le frustum culling et
	/// Milo perd ses yeux et sa truffe
	model.traverse((child) => {
		(child as THREE.Mesh).frustumCulled = false;
	});

	applyAngelCircleGlow(model);
	/// Couronne et autres métaux : sans reflets, ils sortent presque noirs
	applyMetalReflections(model);

	const scene = new THREE.Scene();
	const holder = new THREE.Group();
	holder.add(model);
	scene.add(holder);

	const box = await measureBody(model, pause);
	if (!box.isEmpty()) {
		const size = box.getSize(new THREE.Vector3());
		const center = box.getCenter(new THREE.Vector3());
		if (size.y > 0) {
			const scale = FIT_HEIGHT / size.y;
			model.scale.setScalar(scale);
			model.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
		}
	}
	/// Amène la tête au centre du cadre
	holder.position.y = -(FRAME_TOP - FRAME_HEIGHT / 2);

	scene.add(new THREE.AmbientLight(new THREE.Color("#fff1e2"), 1.6));
	scene.add(new THREE.HemisphereLight(new THREE.Color("#ffffff"), new THREE.Color("#c4693a"), 0.7));
	const keyLight = new THREE.DirectionalLight(new THREE.Color("#fffaf3"), 2.2);
	keyLight.position.set(3, 5, 4);
	scene.add(keyLight);
	const fillLight = new THREE.DirectionalLight(new THREE.Color("#ffd9b8"), 0.7);
	fillLight.position.set(-4, 2, 2);
	scene.add(fillLight);

	const distance = FRAME_HEIGHT / (2 * Math.tan((CAMERA_FOV * Math.PI) / 360));
	const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 100);
	camera.position.set(0, 0, distance);
	camera.lookAt(0, 0, 0);

	/// Ouvrir un rendu prend presque toute une image : il a la sienne
	await nextFrame();
	/// (taille donnée d'avance : la changer ensuite réserve deux fois l'image)
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = RENDER_SIZE;
	const renderer = new THREE.WebGLRenderer({
		canvas,
		alpha: true,
		antialias: true,
		/// Nécessaire pour relire le canvas une fois dessiné
		preserveDrawingBuffer: true,
	});
	/// (three.js relit sinon le journal de chaque shader, ce qui bloque la page)
	renderer.debug.checkShaderErrors = false;
	renderer.setClearAlpha(0);
	await nextFrame();

	return { renderer, scene, camera, model };
}

/// Matières à image réduite, par matière d'origine
const light = new WeakMap<THREE.Material, THREE.Material>();

/// Prépare un maillage avant son premier portrait
function lighten(object: THREE.Object3D) {
	const mesh = object as THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
	/// Three trie les maillages d'après leur centre. Celui du fichier suffit : le
	/// recalculer dans la pose parcourt tous ses sommets.
	if (mesh.isSkinnedMesh && !mesh.boundingSphere) {
		mesh.boundingSphere = mesh.geometry.boundingSphere?.clone() ?? new THREE.Sphere();
	}

	const { map, alphaTest } = mesh.material;
	/// (un logo découpé garde la sienne : la réduire abîmerait ses bords)
	if (!map?.image || alphaTest || Math.max(map.image.width, map.image.height) <= MAP_SIZE) return;
	let copy = light.get(mesh.material);
	if (!copy) {
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = MAP_SIZE;
		const context = canvas.getContext("2d");
		if (!context) return;
		context.imageSmoothingQuality = "medium";
		context.drawImage(map.image, 0, 0, MAP_SIZE, MAP_SIZE);
		const small = map.clone();
		small.source = new THREE.Source(canvas);
		small.needsUpdate = true;
		/// (une copie : la matière d'origine sert aussi aux scènes)
		copy = mesh.material.clone();
		(copy as THREE.MeshStandardMaterial).map = small;
		light.set(mesh.material, copy);
	}
	mesh.material = copy as THREE.MeshStandardMaterial;
}

/// Le dessin fini, en image : elle est encodée à côté de la page
const readImage = (canvas: HTMLCanvasElement) =>
	new Promise<string>((resolve, reject) => {
		canvas.toBlob((blob) => (blob ? resolve(URL.createObjectURL(blob)) : reject(new Error("Portrait illisible"))));
	});

/// Les portraits se font un par un : toute une liste d'un coup figeait l'écran
let queue: Promise<unknown> = Promise.resolve();

/// Rend — ou retourne depuis le cache — le portrait de Milo portant `meshNames`.
/// Renvoie l'adresse de l'image (PNG), ou null si le modèle n'a pas pu être
/// chargé (l'appelant retombe alors sur les initiales). `abandoned` : plus
/// personne ne l'attend (tenue changée, écran quitté), inutile de le dessiner.
export function renderMiloAvatar(meshNames: string[], abandoned: () => boolean): Promise<string | null> {
	// Sans WebGL, pas de portrait : les initiales restent affichées
	if (!isWebGLAvailable()) return Promise.resolve(null);
	const cached = cache.get(avatarKey(meshNames));
	if (cached) return Promise.resolve(cached);
	const portrait = queue.then(() => drawPortrait(meshNames, abandoned));
	queue = portrait;
	return portrait;
}

async function drawPortrait(meshNames: string[], abandoned: () => boolean): Promise<string | null> {
	const key = avatarKey(meshNames);
	/// (la même tenue a pu être rendue pendant l'attente)
	const cached = cache.get(key);
	if (cached) return cached;

	try {
		await quietMoment();
		if (abandoned()) return null;
		if (!rigPromise) rigPromise = buildRig();
		const { renderer, scene, camera, model } = await rigPromise;

		/// Même règle que les scènes 3D : un haut porté masque le torse
		applyEquippedAccessories(model, meshNames);
		const objects = drawablesIn(model);
		const pause = inSlices();
		for (const object of objects) {
			await pause();
			lighten(object);
			compileObjects(renderer, [object], camera, scene);
		}
		await warmUp({ gl: renderer, objects, camera, scene, cancelled: () => false });

		renderer.render(scene, camera);
		/// Relu une image plus tard : la carte graphique a fini, la page n'attend pas
		await nextFrame();
		const url = await readImage(renderer.domElement);
		cache.set(key, url);
		return url;
	} catch {
		return null;
	}
}
