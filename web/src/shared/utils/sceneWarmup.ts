import type * as THREE from "three";

/// Préparer une scène 3D sans figer l'écran.
///
/// La première fois qu'un objet est dessiné, three.js compile ses shaders et
/// envoie ses textures à la carte graphique. Fait d'un bloc, au moment de
/// l'afficher, l'écran se fige. Ici ce travail est fait avant : les shaders se
/// compilent en parallèle (quand le navigateur le permet), puis le reste est
/// réparti, un petit morceau par image.

/// Travail par image (ms) : au-delà, la suite attend l'image suivante
const SLICE_MS = 5;
/// Attente maximale des shaders : passé ce délai, on affiche quand même
const MAX_COMPILE_MS = 4000;

type WarmProgram = THREE.WebGLProgram & {
	/// (absent des types de three.js) vrai une fois la compilation finie, sans bloquer
	isReady?: () => boolean;
};

export const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/// Pour découper un long travail : `await pause()` entre deux morceaux rend la
/// main à l'écran quand la part de cette image est prise, sinon continue
export function inSlices() {
	let sliceStart = performance.now();
	return async () => {
		if (performance.now() - sliceStart <= SLICE_MS) return;
		await nextFrame();
		sliceStart = performance.now();
	};
}

/// Ce qui se dessine sous `root`. Les parties masquées sont ignorées (les
/// accessoires que Milo ne porte pas), sauf avec `hidden`. `root` lui-même peut
/// être masqué : c'est le cas de Milo, le temps de sa préparation.
export function drawablesIn(root: THREE.Object3D, { hidden = false } = {}) {
	const found: THREE.Object3D[] = [];
	const visit = (object: THREE.Object3D) => {
		if ("material" in object) found.push(object);
		for (const child of object.children) if (hidden || child.visible) visit(child);
	};
	visit(root);
	return found;
}

/// Lance la compilation des shaders de ces objets-là seulement : donner un
/// Milo entier à `compile()` lui ferait aussi préparer ses accessoires masqués
export function compileObjects(
	gl: THREE.WebGLRenderer,
	objects: THREE.Object3D[],
	camera: THREE.Camera,
	/// Scène entière : ses lumières décident des shaders à compiler
	scene: THREE.Scene,
) {
	const batch = {
		traverse: (visit: (object: THREE.Object3D) => void) => objects.forEach(visit),
		traverseVisible: () => undefined,
	};
	gl.compile(batch as unknown as THREE.Object3D, camera, scene);
}

function texturesOf(objects: THREE.Object3D[]) {
	const textures = new Set<THREE.Texture>();
	const add = (value: unknown) => {
		if ((value as THREE.Texture | null)?.isTexture && (value as THREE.Texture).image) textures.add(value as THREE.Texture);
	};
	for (const object of objects) {
		const { material } = object as THREE.Mesh;
		for (const one of Array.isArray(material) ? material : [material]) {
			for (const value of Object.values(one)) {
				/// (les reflets, `envMap`, sont préparés avec les shaders)
				if (value !== (one as THREE.MeshStandardMaterial).envMap) add(value);
			}
			/// Matières au shader fait main : leurs images sont dans leurs réglages
			for (const uniform of Object.values((one as THREE.ShaderMaterial).uniforms ?? {})) add(uniform.value);
		}
	}
	return [...textures];
}

/// Prépare ces objets, puis rend la main : ils peuvent alors être affichés sans
/// à-coup. `cancelled` : l'écran a été quitté, inutile de continuer.
export async function warmUp({
	gl,
	objects,
	camera,
	scene,
	cancelled,
}: {
	gl: THREE.WebGLRenderer;
	objects: THREE.Object3D[];
	camera: THREE.Camera;
	scene: THREE.Scene;
	cancelled: () => boolean;
}) {
	compileObjects(gl, objects, camera, scene);
	const programs = () => (gl.info.programs ?? []) as WarmProgram[];
	const deadline = performance.now() + MAX_COMPILE_MS;
	do {
		await nextFrame();
		if (cancelled()) return;
	} while (programs().some((program) => program.isReady?.() === false) && performance.now() < deadline);

	const jobs = [
		/// (`program.program` : absent si son matériau a été libéré entre-temps)
		...programs().map((program) => () => void (program.program && program.getUniforms())),
		...texturesOf(objects).map((texture) => () => gl.initTexture(texture)),
	];
	const pause = inSlices();
	for (const job of jobs) {
		await pause();
		if (cancelled()) return;
		job();
	}
	await nextFrame();
}
