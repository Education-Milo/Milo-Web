import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import {
	MILO_MODEL_PATH,
	applyAngelCircleGlow,
	applyEquippedAccessories,
	applyMetalReflections,
	isBodyPart,
} from "@features/my-milo/utils/miloModel";
import { quietMoment } from "@shared/utils/quietMoment";
import { drawablesIn, warmUp } from "@shared/utils/sceneWarmup";
import { isWebGLAvailable } from "@shared/utils/webgl";

/// Portrait de Milo rendu en image, pour servir de photo de profil.
///
/// Un <Canvas> react-three-fiber par avatar serait ingérable : chaque canvas
/// ouvre un contexte WebGL et les navigateurs en limitent le nombre à une
/// poignée (~8 à 16). Une liste d'amis en dépasse vite le compte. On utilise
/// donc UN seul rendu hors écran, partagé, dont le résultat est mis en cache
/// par combinaison d'accessoires : quelques images pour toute l'application.

/// Le même fichier que partout ailleurs : déjà en cache, pas de second téléchargement
const MODEL_PATH = MILO_MODEL_PATH;
/// Taille de rendu : l'avatar est affiché bien plus petit, on garde de la marge
/// pour les écrans à forte densité
const RENDER_SIZE = 256;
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

/// Boîte englobante du corps seul : le portrait garde le même cadrage quels
/// que soient les accessoires portés
function measureBody(model: THREE.Object3D) {
	const box = new THREE.Box3();
	const meshBox = new THREE.Box3();
	model.updateMatrixWorld(true);
	model.traverse((child) => {
		const mesh = child as THREE.SkinnedMesh;
		if (!mesh.isMesh || !isBodyPart(child)) return;
		meshBox.setFromObject(mesh);
		if (!meshBox.isEmpty()) box.union(meshBox);
	});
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

function buildRig(): Promise<Rig> {
	return new Promise<Rig>((resolve, reject) => {
		/// Le .glb est compressé (meshopt, cf. tools/optimize-milo-glb) : useGLTF
		/// branche le décodeur tout seul, GLTFLoader non
		new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(
			MODEL_PATH,
			(gltf) => {
				const model = gltf.scene;

				/// La pose de bind est une T-pose : on applique la première frame de
				/// l'animation d'attente pour obtenir un portrait naturel
				const idle =
					gltf.animations.find((clip) => clip.name.toLowerCase() === "idle") ??
					gltf.animations[0];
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

				const box = measureBody(model);
				if (!box.isEmpty()) {
					const size = box.getSize(new THREE.Vector3());
					const center = box.getCenter(new THREE.Vector3());
					if (size.y > 0) {
						const scale = FIT_HEIGHT / size.y;
						model.scale.setScalar(scale);
						model.position.set(
							-center.x * scale,
							-center.y * scale,
							-center.z * scale,
						);
					}
				}
				/// Amène la tête au centre du cadre
				holder.position.y = -(FRAME_TOP - FRAME_HEIGHT / 2);

				scene.add(new THREE.AmbientLight(new THREE.Color("#fff1e2"), 1.6));
				scene.add(
					new THREE.HemisphereLight(
						new THREE.Color("#ffffff"),
						new THREE.Color("#c4693a"),
						0.7,
					),
				);
				const keyLight = new THREE.DirectionalLight(
					new THREE.Color("#fffaf3"),
					2.2,
				);
				keyLight.position.set(3, 5, 4);
				scene.add(keyLight);
				const fillLight = new THREE.DirectionalLight(
					new THREE.Color("#ffd9b8"),
					0.7,
				);
				fillLight.position.set(-4, 2, 2);
				scene.add(fillLight);

				const distance =
					FRAME_HEIGHT / (2 * Math.tan((CAMERA_FOV * Math.PI) / 360));
				const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 100);
				camera.position.set(0, 0, distance);
				camera.lookAt(0, 0, 0);

				const renderer = new THREE.WebGLRenderer({
					alpha: true,
					antialias: true,
					/// Nécessaire pour relire le canvas avec toDataURL
					preserveDrawingBuffer: true,
				});
				/// (three.js relit sinon le journal de chaque shader, ce qui bloque la page)
				renderer.debug.checkShaderErrors = false;
				renderer.setSize(RENDER_SIZE, RENDER_SIZE);
				renderer.setPixelRatio(1);
				renderer.setClearAlpha(0);

				resolve({ renderer, scene, camera, model });
			},
			undefined,
			reject,
		);
	});
}

/// Les portraits se font un par un : toute une liste d'un coup figeait l'écran
let queue: Promise<unknown> = Promise.resolve();

/// Rend — ou retourne depuis le cache — le portrait de Milo portant `meshNames`.
/// Renvoie une data-URL PNG, ou null si le modèle n'a pas pu être chargé
/// (l'appelant retombe alors sur les initiales).
export function renderMiloAvatar(meshNames: string[]): Promise<string | null> {
	// Sans WebGL, pas de portrait : les initiales restent affichées
	if (!isWebGLAvailable()) return Promise.resolve(null);
	const cached = cache.get(avatarKey(meshNames));
	if (cached) return Promise.resolve(cached);
	const portrait = queue.then(() => drawPortrait(meshNames));
	queue = portrait;
	return portrait;
}

async function drawPortrait(meshNames: string[]): Promise<string | null> {
	const key = avatarKey(meshNames);
	/// (la même tenue a pu être rendue pendant l'attente)
	const cached = cache.get(key);
	if (cached) return cached;

	try {
		await quietMoment();
		if (!rigPromise) rigPromise = buildRig();
		const rig = await rigPromise;

		/// Même règle que les scènes 3D : un haut porté masque le torse
		applyEquippedAccessories(rig.model, meshNames);
		await warmUp({
			gl: rig.renderer,
			objects: drawablesIn(rig.model),
			camera: rig.camera,
			scene: rig.scene,
			cancelled: () => false,
		});

		rig.renderer.render(rig.scene, rig.camera);
		const url = rig.renderer.domElement.toDataURL("image/png");
		cache.set(key, url);
		return url;
	} catch {
		return null;
	}
}
