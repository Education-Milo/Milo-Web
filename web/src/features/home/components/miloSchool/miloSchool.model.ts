import { useDeferredValue, useEffect, useLayoutEffect, useMemo } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { versioned } from "@shared/utils/assetVersion";
import type { HomeSeason } from "@features/home/utils/homeTheme";
import { frameStep } from "@features/home/components/miloSchool/miloSchool.bridge";
import { likelyNarrow } from "@features/home/components/miloSchool/miloSchool.plan";

/// L'école dessinée dans Blender : ses fichiers, et les matières qui l'affichent.
///
/// Toute la lumière (soleil, ombres, lampes, reflets du ciel) est calculée une
/// fois pour toutes dans Blender, de jour et de nuit : le site n'a plus qu'à
/// montrer le résultat. Aucune lumière ni ombre n'est calculée ici, à part
/// celles de Milo.
///   ecole_<saison>.glb           les formes, le feuillage et l'herbe
///   maison_, objets_             images de la maison, et des objets qu'on approche
///   sol_, fond_                  la pelouse et la lisière, peintes vues de la caméra
///   sol_etroit_                  la même pelouse dans une fenêtre étroite, où le
///                                panneau est ailleurs (voir boardNarrow, miloSchool.plan)
///   <…>_<saison>_<jour|nuit>     chaque image existe pour les deux moments

type Moment = "jour" | "nuit";
const IMAGES = ["maison", "objets", "fond"] as const;
type ImageName = (typeof IMAGES)[number];
type ImageSet = Record<ImageName, THREE.Texture>;
type Lawn = Partial<Record<Moment, THREE.Texture>>;

const FOLDER = "/ecole";
const modelPath = (season: HomeSeason) => versioned(`${FOLDER}/ecole_${season}.glb`);
const imagePaths = (season: HomeSeason, moment: Moment) =>
	IMAGES.map((name) => versioned(`${FOLDER}/${name}_${season}_${moment}.webp`));
const lawnPath = (season: HomeSeason, moment: Moment, narrow: boolean) =>
	versioned(`${FOLDER}/${narrow ? "sol_etroit" : "sol"}_${season}_${moment}.webp`);
const waterPath = (season: HomeSeason) => versioned(`${FOLDER}/eau_${season}.webp`);

/** Images dont la couleur s'affiche telle quelle, décodées sans figer la page */
class PlainTextureLoader extends THREE.Loader<THREE.Texture> {
	load(url: string, onLoad: (texture: THREE.Texture) => void, _onProgress?: unknown, onError?: (error: unknown) => void) {
		const done = (image: ImageBitmap | HTMLImageElement) => {
			const texture = new THREE.Texture(image);
			texture.flipY = false;
			texture.anisotropy = 4;
			texture.needsUpdate = true;
			onLoad(texture);
		};
		/// Navigateur qui ne sait pas (ou mal) décoder à part : chargement ordinaire
		const plainly = () => new THREE.ImageLoader(this.manager).load(url, done, undefined, onError);
		if (typeof createImageBitmap !== "function") {
			plainly();
			return;
		}
		fetch(url)
			.then((response) => {
				if (!response.ok) throw new Error(`${url} : ${response.status}`);
				return response.blob();
			})
			.then((blob) => createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" }))
			.then(done, plainly);
	}
}

/** Moments à charger : un seul en plein jour ou en pleine nuit, les deux entre chien et loup */
const momentsAt = (night: number): Moment[] => (night <= 0 ? ["jour"] : night >= 1 ? ["nuit"] : ["jour", "nuit"]);

/** Télécharge d'avance l'école du moment : l'accueil s'affiche sans attente */
export function preloadSchool(season: HomeSeason, night: number) {
	useGLTF.preload(modelPath(season));
	const moments = momentsAt(night);
	useLoader.preload(PlainTextureLoader, [...moments.flatMap((moment) => imagePaths(season, moment)), waterPath(season)]);
	useLoader.preload(PlainTextureLoader, moments.map((moment) => lawnPath(season, moment, likelyNarrow())));
}

/* ============================================================== MATIÈRES */

/// Mesures de la « prise de vue » de la pelouse et de la lisière dans Blender
/// (à ne changer qu'avec leurs images) : l'œil, et le rectangle photographié (dans le plan de
/// la façade pour la pelouse, 7,5 derrière elle pour la lisière)
const EYE = { x: 0.7, y: 2.35, z: 8.5 };
const LAWN_FRAME = { x0: -6.1, x1: 7.5, y0: -3.3, y1: 1.45 };
const BACKDROP = { x0: -12.6, x1: 14, y0: -0.1, y1: 8.7, z: -7.5 };

/** Valeurs communes à toutes les matières : l'heure, le vent, l'ombre de Milo */
export interface SchoolUniforms {
	night: { value: number };
	time: { value: number };
	/** Milo au sol (x, z), et la force de son ombre sur l'herbe */
	milo: { value: THREE.Vector3 };
}

/// La couleur calculée dans Blender : jour, nuit, ou un mélange des deux
const PICK = /* glsl */ `
	uniform float night;
	uniform sampler2D dayMap;
	uniform sampler2D nightMap;
	vec4 lit(vec2 at) {
		#if defined(DAY_ONLY)
			return texture2D(dayMap, at);
		#elif defined(NIGHT_ONLY)
			return texture2D(nightMap, at);
		#else
			return mix(texture2D(dayMap, at), texture2D(nightMap, at), night);
		#endif
	}
`;

const PLAIN_VERTEX = /* glsl */ `
	varying vec2 vUv;
	void main() {
		vUv = uv;
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
	}
`;

/// La pelouse : chaque point du sol retrouve sa place dans l'image prise depuis
/// l'œil de Blender. Sur l'eau, l'image ondule et de petits éclats filent.
const LAWN_VERTEX = /* glsl */ `
	varying vec3 vWorld;
	void main() {
		vec4 world = modelMatrix * vec4(position, 1.0);
		vWorld = world.xyz;
		gl_Position = projectionMatrix * viewMatrix * world;
	}
`;
const LAWN_FRAGMENT = /* glsl */ `
	${PICK}
	uniform sampler2D waterMap;
	uniform float time;
	uniform vec3 eye;
	uniform vec4 frame;
	varying vec3 vWorld;
	void main() {
		float s = eye.z / (eye.z - vWorld.z);
		vec2 at = (eye.xy + (vWorld.xy - eye.xy) * s - frame.xy) * frame.zw;
		at.y = 1.0 - at.y;
		float water = texture2D(waterMap, at).r;
		vec2 wave = vec2(
			sin(vWorld.z * 7.0 + time * 1.7) + sin(vWorld.x * 9.0 - time * 1.1),
			sin(vWorld.x * 8.0 + vWorld.z * 4.0 + time * 1.4)
		);
		vec3 color = lit(at + wave * water * vec2(0.0011, 0.0016)).rgb;
		float glint = sin(vWorld.x * 13.0 + time * 0.9) * sin(vWorld.z * 6.0 - time * 1.9 + sin(vWorld.x * 4.0));
		color += water * smoothstep(0.82, 1.0, glint) * mix(0.30, 0.14, night);
		gl_FragColor = vec4(color, 1.0);
	}
`;

/// Verdures, fleurs, neige : la couleur est portée par les sommets
const TINTED_VERTEX = /* glsl */ `
	uniform float night;
	attribute vec4 color;
	attribute vec4 color_1;
	varying vec3 vTint;
	void main() {
		vTint = mix(color.rgb, color_1.rgb, night);
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
	}
`;
const TINTED_FRAGMENT = /* glsl */ `
	varying vec3 vTint;
	void main() {
		gl_FragColor = vec4(vTint, 1.0);
	}
`;

const POSE = /* glsl */ `
	attribute vec3 spot;
	attribute vec4 turn;
	attribute vec2 size;
	vec3 turned(vec4 q, vec3 v) {
		return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
	}
	vec3 posed(vec3 p) {
		return turned(turn, p * size.xyx) + spot;
	}
`;

/// Feuillage : une même touffe posée des centaines de fois. Chaque feuille a sa
/// couleur (une petite image : une colonne par feuille, une ligne par touffe).
const LEAVES_VERTEX = /* glsl */ `
	uniform float night;
	uniform float time;
	uniform sampler2D dayLeaves;
	uniform sampler2D nightLeaves;
	attribute vec4 color;
	attribute vec4 color_1;
	attribute float leaf;
	varying vec3 vTint;
	${POSE}
	void main() {
		vec3 p = posed(position);
		float gust = sin(time * 1.1 + spot.x * 0.9 + spot.z * 0.7) * 0.6 + sin(time * 2.3 + spot.x * 3.1 + spot.y * 2.3);
		p += vec3(gust, gust * 0.45, 0.0) * 0.011 * (0.35 + length(position) * 4.0);
		ivec2 at = ivec2(int(leaf + 0.5), gl_InstanceID);
		vec3 day = texelFetch(dayLeaves, at, 0).rgb * color.rgb;
		vec3 dark = texelFetch(nightLeaves, at, 0).rgb * color_1.rgb;
		vTint = mix(day, dark, night) * 2.0;
		gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
	}
`;

/// L'herbe en relief : des touffes prises dans la pelouse de Blender, penchées
/// par le vent, couchées sous les pieds de Milo, et dans son ombre quand il passe
const GRASS_VERTEX = /* glsl */ `
	uniform float night;
	uniform float time;
	uniform vec3 milo;
	uniform vec2 shade;
	attribute vec4 color;
	attribute vec4 color_1;
	attribute vec4 dayRoot;
	attribute vec4 dayTip;
	attribute vec4 nightRoot;
	attribute vec4 nightTip;
	attribute float rise;
	varying vec3 vTint;
	${POSE}
	void main() {
		vec3 p = posed(position);
		float gust = sin(time * 1.5 + spot.x * 1.3 + spot.z * 0.8) + 0.5 * sin(time * 3.4 + spot.x * 4.0);
		p.xz += vec2(gust, gust * 0.35) * 0.012 * rise * rise * size.y;
		p = mix(spot, p, smoothstep(0.2, 0.42, distance(spot.xz, milo.xy)));
		vec3 day = mix(dayRoot.rgb, dayTip.rgb, rise) * color.rgb;
		vec3 dark = mix(nightRoot.rgb, nightTip.rgb, rise) * color_1.rgb;
		vTint = mix(day, dark, night) * 2.0;
		vec2 away = spot.xz - milo.xy;
		float along = clamp(dot(away, shade) / dot(shade, shade), 0.0, 1.0);
		vTint *= 1.0 - milo.z * (1.0 - smoothstep(0.22, 0.46, distance(away, shade * along)));
		gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
	}
`;

/* ============================================================== FORMES */

type Meshes = Record<string, THREE.Mesh>;

/** Sommets en unités de la scène (les fichiers les rangent compressés, dans un repère à eux) */
function plainPositions(source: THREE.Object3D & { geometry: THREE.BufferGeometry }, into?: THREE.Object3D) {
	source.updateMatrixWorld(true);
	const matrix = source.matrixWorld.clone();
	if (into) {
		into.updateMatrixWorld(true);
		matrix.premultiply(into.matrixWorld.clone().invert());
	}
	const from = source.geometry.getAttribute("position");
	const out = new Float32Array(from.count * 3);
	const v = new THREE.Vector3();
	for (let i = 0; i < from.count; i++) {
		v.fromBufferAttribute(from, i).applyMatrix4(matrix).toArray(out, i * 3);
	}
	return new THREE.BufferAttribute(out, 3);
}

const instanced = (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, count: number) => {
	const { itemSize, normalized } = attribute;
	const source = attribute.array;
	/// (les attributs entrelacés sont recopiés à plat)
	const Values = source.constructor as new (length: number) => typeof source;
	const flat = new Values(count * itemSize);
	const stride = (attribute as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute
		? (attribute as THREE.InterleavedBufferAttribute).data.stride
		: itemSize;
	const offset = (attribute as THREE.InterleavedBufferAttribute).offset ?? 0;
	for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) flat[i * itemSize + k] = source[i * stride + offset + k];
	return new THREE.InstancedBufferAttribute(flat, itemSize, normalized);
};

/** Une touffe, posée autant de fois que le fichier le dit */
function clumps(template: THREE.Mesh, poses: THREE.Object3D & { geometry: THREE.BufferGeometry }, share = 1) {
	const geometry = new THREE.InstancedBufferGeometry();
	const shape = template.geometry;
	geometry.setIndex(shape.index);
	geometry.setAttribute("position", plainPositions(template));
	for (const name of ["color", "color_1"]) geometry.setAttribute(name, shape.getAttribute(name));
	const count = Math.round(poses.geometry.getAttribute("position").count * share);
	const spots = plainPositions(poses);
	geometry.setAttribute("spot", new THREE.InstancedBufferAttribute(spots.array.slice(0, count * 3), 3));
	geometry.setAttribute("turn", instanced(poses.geometry.getAttribute("_rot"), count));
	geometry.setAttribute("size", instanced(poses.geometry.getAttribute("_ech"), count));
	geometry.instanceCount = count;
	geometry.boundingSphere = new THREE.Sphere().setFromPoints(
		Array.from({ length: count }, (_, i) => new THREE.Vector3().fromBufferAttribute(spots, i)),
	);
	geometry.boundingSphere.radius += 0.5;
	return geometry;
}

/** Couleur de chaque feuille de chaque touffe, rangée dans une petite image */
function leafColors(poses: THREE.BufferGeometry, prefix: string, leaves: number) {
	const count = poses.getAttribute("position").count;
	const pixels = new Uint8Array(leaves * count * 4);
	for (let leaf = 0; leaf < leaves; leaf++) {
		const colors = poses.getAttribute(`${prefix}${leaf}`);
		for (let i = 0; i < count; i++) {
			const at = (i * leaves + leaf) * 4;
			pixels[at] = colors.getX(i) * 255;
			pixels[at + 1] = colors.getY(i) * 255;
			pixels[at + 2] = colors.getZ(i) * 255;
			pixels[at + 3] = 255;
		}
	}
	const texture = new THREE.DataTexture(pixels, leaves, count);
	texture.needsUpdate = true;
	return texture;
}

/// Feuillage et herbe : partie du décor à laquelle chacun appartient
const FOLIAGE = ["arbre_g", "arbre_d", "jardin", "maison"] as const;
export type SchoolPart = (typeof FOLIAGE)[number];

/** Tout ce que l'école affiche, prêt à poser dans la scène */
export interface SchoolModel {
	uniforms: SchoolUniforms;
	/** Maison, porte, pancarte, réverbère, boîte aux lettres, bonhomme de neige */
	solid: (name: string) => THREE.Mesh | null;
	/** Forme entière d'un élément (dos compris), pour son contour au survol */
	outlineOf: (name: string) => THREE.BufferGeometry | null;
	/** Verdures, fleurs et feuillage d'une partie du décor */
	greenery: (part: SchoolPart) => THREE.Object3D[];
	/** Pelouse, herbe, roseaux… : le sol de la scène */
	ground: THREE.Object3D[];
	/** Dessus du sol et des marches, là où Milo peut marcher */
	shadowCatcher: THREE.BufferGeometry;
	backdrop: THREE.Mesh;
	/** Étale l'image de la pelouse : elle change avec la place du panneau */
	paintLawn: (lawn: Lawn) => void;
}

const SUN = new THREE.Vector3(-0.686, 0.53, 0.498);
/** Vers le soleil (la lumière du décor est calculée avec lui) */
export const SUN_DIRECTION: Readonly<THREE.Vector3> = SUN;

/** Matière qui montre des images de Blender (`null` : l'image viendra plus tard) */
function shaded(
	images: Partial<Record<Moment, THREE.Texture | null>>,
	uniforms: SchoolUniforms,
	parameters: THREE.ShaderMaterialParameters,
) {
	const { jour, nuit } = images;
	return new THREE.ShaderMaterial({
		...parameters,
		defines: jour === undefined ? { NIGHT_ONLY: "" } : nuit === undefined ? { DAY_ONLY: "" } : {},
		uniforms: { night: uniforms.night, dayMap: { value: jour ?? null }, nightMap: { value: nuit ?? null }, ...parameters.uniforms },
	});
}

const ATLAS_FRAGMENT = /* glsl */ `
	${PICK}
	varying vec2 vUv;
	void main() {
		gl_FragColor = vec4(lit(vUv).rgb, 1.0);
	}
`;
const CUTOUT_FRAGMENT = /* glsl */ `
	${PICK}
	varying vec2 vUv;
	void main() {
		gl_FragColor = lit(vUv);
	}
`;

function buildSchool(
	meshes: Meshes,
	sets: Partial<Record<Moment, ImageSet>>,
	water: THREE.Texture,
	uniforms: SchoolUniforms,
	grassShare: number,
): SchoolModel & { dispose: () => void } {
	const trash: { dispose: () => void }[] = [];
	const keep = <T extends { dispose: () => void }>(thing: T) => (trash.push(thing), thing);
	const images = (name: ImageName) => ({ jour: sets.jour?.[name], nuit: sets.nuit?.[name] });
	const both = { side: THREE.DoubleSide };

	const fromAtlas = (name: "maison" | "objets") =>
		keep(shaded(images(name), uniforms, { vertexShader: PLAIN_VERTEX, fragmentShader: ATLAS_FRAGMENT }));
	const house = fromAtlas("maison");
	const objects = fromAtlas("objets");
	const tinted = keep(
		new THREE.ShaderMaterial({ vertexShader: TINTED_VERTEX, fragmentShader: TINTED_FRAGMENT, uniforms: { night: uniforms.night }, ...both }),
	);

	/// Le contour du survol a besoin de la forme entière : le reste du fichier ne
	/// garde que les faces visibles
	const outlineOf = (name: string, into?: THREE.Object3D) => {
		const outline = meshes[`contour_${name}`];
		if (!outline) return null;
		const whole = keep(new THREE.BufferGeometry());
		whole.setAttribute("position", plainPositions(outline, into));
		whole.setIndex(outline.geometry.index);
		return whole;
	};
	const solids = new Map<string, THREE.Mesh>();
	const solid = (name: string) => {
		const known = solids.get(name);
		if (known) return known;
		const source = meshes[name];
		if (!source) return null;
		const mesh = new THREE.Mesh(source.geometry, name === "maison" ? house : objects);
		source.updateMatrixWorld(true);
		mesh.applyMatrix4(source.matrixWorld);
		const whole = outlineOf(name, mesh);
		if (whole) mesh.userData.outlineGeometry = whole;
		solids.set(name, mesh);
		return mesh;
	};

	const leaves = (kind: "touffe" | "lierre", part: SchoolPart) => {
		const poses = meshes[`poses_${part}_${kind}`];
		const template = meshes[kind];
		if (!poses || !template) return null;
		const geometry = keep(clumps(template, poses));
		const numbers = template.geometry.getAttribute("_feuille");
		const leaf = new Float32Array(numbers.count);
		let last = 0;
		for (let i = 0; i < numbers.count; i++) last = Math.max(last, (leaf[i] = Math.round(numbers.getX(i))));
		geometry.setAttribute("leaf", new THREE.BufferAttribute(leaf, 1));
		const material = keep(
			new THREE.ShaderMaterial({
				vertexShader: LEAVES_VERTEX,
				fragmentShader: TINTED_FRAGMENT,
				uniforms: {
					night: uniforms.night,
					time: uniforms.time,
					dayLeaves: { value: keep(leafColors(poses.geometry, "_j", last + 1)) },
					nightLeaves: { value: keep(leafColors(poses.geometry, "_n", last + 1)) },
				},
				...both,
			}),
		);
		return new THREE.Mesh(geometry, material);
	};
	const still = (name: string) => {
		const source = meshes[name];
		if (!source) return null;
		const mesh = new THREE.Mesh(source.geometry, tinted);
		source.updateMatrixWorld(true);
		mesh.applyMatrix4(source.matrixWorld);
		return mesh;
	};
	const present = (list: (THREE.Mesh | null)[]) => list.filter((mesh): mesh is THREE.Mesh => mesh !== null);
	const parts = Object.fromEntries(
		FOLIAGE.map((part) => [part, present([still(`v_${part}`), leaves("touffe", part), leaves("lierre", part)])]),
	) as Record<SchoolPart, THREE.Mesh[]>;

	const lawnMaterial = keep(
		shaded({ jour: sets.jour && null, nuit: sets.nuit && null }, uniforms, {
			vertexShader: LAWN_VERTEX,
			fragmentShader: LAWN_FRAGMENT,
			uniforms: {
				time: uniforms.time,
				waterMap: { value: water },
				eye: { value: new THREE.Vector3(EYE.x, EYE.y, EYE.z) },
				frame: {
					value: new THREE.Vector4(
						LAWN_FRAME.x0,
						LAWN_FRAME.y0,
						1 / (LAWN_FRAME.x1 - LAWN_FRAME.x0),
						1 / (LAWN_FRAME.y1 - LAWN_FRAME.y0),
					),
				},
			},
		}),
	);
	const lawn = still("sol");
	if (lawn) {
		lawn.material = lawnMaterial;
		/// Peinte après tout ce qui la cache (herbe, maison, Milo) : autant de points en moins
		lawn.renderOrder = 1;
	}

	const grass = (() => {
		const { herbe, poses_herbe: poses } = meshes;
		if (!herbe || !poses) return null;
		const geometry = keep(clumps(herbe, poses, grassShare));
		const positions = geometry.getAttribute("position");
		let top = 1e-3;
		for (let i = 0; i < positions.count; i++) top = Math.max(top, positions.getY(i));
		const rise = new Float32Array(positions.count).map((_, i) => THREE.MathUtils.clamp(positions.getY(i) / top, 0, 1));
		geometry.setAttribute("rise", new THREE.BufferAttribute(rise, 1));
		const { instanceCount } = geometry;
		geometry.setAttribute("dayRoot", instanced(poses.geometry.getAttribute("_j0"), instanceCount));
		geometry.setAttribute("dayTip", instanced(poses.geometry.getAttribute("_j1"), instanceCount));
		geometry.setAttribute("nightRoot", instanced(poses.geometry.getAttribute("_n0"), instanceCount));
		geometry.setAttribute("nightTip", instanced(poses.geometry.getAttribute("_n1"), instanceCount));
		const material = keep(
			new THREE.ShaderMaterial({
				vertexShader: GRASS_VERTEX,
				fragmentShader: TINTED_FRAGMENT,
				uniforms: {
					night: uniforms.night,
					time: uniforms.time,
					milo: uniforms.milo,
					/// L'ombre part de ses pieds, à l'opposé du soleil (Milo mesure 1,7)
					shade: { value: new THREE.Vector2(-SUN.x, -SUN.z).multiplyScalar(1.55 / SUN.y) },
				},
				...both,
			}),
		);
		return new THREE.Mesh(geometry, material);
	})();

	const backdrop = new THREE.Mesh(
		keep(new THREE.PlaneGeometry(BACKDROP.x1 - BACKDROP.x0, BACKDROP.y1 - BACKDROP.y0)),
		keep(
			shaded(images("fond"), uniforms, {
				/// (image rangée de haut en bas)
				vertexShader: PLAIN_VERTEX.replace("vUv = uv;", "vUv = vec2(uv.x, 1.0 - uv.y);"),
				fragmentShader: CUTOUT_FRAGMENT,
				transparent: true,
				depthWrite: false,
			}),
		),
	);
	backdrop.position.set((BACKDROP.x0 + BACKDROP.x1) / 2, (BACKDROP.y0 + BACKDROP.y1) / 2, BACKDROP.z);
	backdrop.renderOrder = -1;

	const shadowCatcher = keep(new THREE.BufferGeometry());
	if (meshes.ombre) {
		shadowCatcher.setAttribute("position", plainPositions(meshes.ombre));
		shadowCatcher.setIndex(meshes.ombre.geometry.index);
		shadowCatcher.computeVertexNormals();
	}

	return {
		uniforms,
		solid,
		outlineOf: (name) => outlineOf(name),
		greenery: (part) => parts[part],
		ground: present([lawn, still("v_sol"), still("v_fleurettes"), grass]),
		shadowCatcher,
		backdrop,
		paintLawn: ({ jour = null, nuit = null }) => {
			lawnMaterial.uniforms.dayMap.value = jour;
			lawnMaterial.uniforms.nightMap.value = nuit;
		},
		dispose: () => trash.forEach((thing) => thing.dispose()),
	};
}

/// Écran tactile ou petit : deux fois moins d'herbe en relief (l'image de la
/// pelouse en dessous reste la même)
const lightDevice = () =>
	window.matchMedia("(pointer: coarse)").matches || Math.min(window.innerWidth, window.innerHeight) < 600;

const asSet = (textures: THREE.Texture[]) =>
	Object.fromEntries(IMAGES.map((name, i) => [name, textures[i]])) as ImageSet;

/** Charge l'école de la saison (suspend le rendu), et la tient à l'heure.
 *  `narrow` : fenêtre étroite, le panneau et la pelouse ne sont pas les mêmes */
export function useSchoolModel(season: HomeSeason, night: number, narrow: boolean, animate: boolean): SchoolModel {
	const { scene } = useGLTF(modelPath(season));
	/// Au crépuscule, les images de la nuit arrivent pendant que la scène
	/// continue de s'afficher avec celles du jour (valeur différée)
	const moments = useDeferredValue(momentsAt(night).join());
	const paths = moments.split(",").flatMap((moment) => imagePaths(season, moment as Moment));
	const textures = useLoader(PlainTextureLoader, [...paths, waterPath(season)]);
	/// De même quand la fenêtre change de forme : l'autre pelouse remplace la
	/// première une fois téléchargée, sans rebâtir l'école
	const lawnNarrow = useDeferredValue(narrow);
	const lawns = useLoader(
		PlainTextureLoader,
		moments.split(",").map((moment) => lawnPath(season, moment as Moment, lawnNarrow)),
	);

	const uniforms = useMemo<SchoolUniforms>(
		() => ({ night: { value: 0 }, time: { value: 0 }, milo: { value: new THREE.Vector3(0, 0, 0) } }),
		[],
	);
	const school = useMemo(() => {
		const meshes: Meshes = {};
		scene.traverse((object) => {
			if ("geometry" in object) meshes[object.name] = object as THREE.Mesh;
		});
		const sets: Partial<Record<Moment, ImageSet>> = {};
		moments.split(",").forEach((moment, i) => {
			sets[moment as Moment] = asSet(textures.slice(i * IMAGES.length, (i + 1) * IMAGES.length));
		});
		return buildSchool(meshes, sets, textures[textures.length - 1], uniforms, lightDevice() ? 0.5 : 1);
	}, [scene, moments, textures, uniforms]);
	useEffect(() => () => school.dispose(), [school]);

	const invalidate = useThree((state) => state.invalidate);
	useLayoutEffect(() => {
		school.paintLawn(Object.fromEntries(moments.split(",").map((moment, i) => [moment, lawns[i]])));
		invalidate();
	}, [school, moments, lawns, invalidate]);
	useEffect(() => {
		uniforms.night.value = night;
		invalidate();
	}, [uniforms, night, invalidate]);
	useFrame((_, delta) => {
		if (animate) uniforms.time.value += frameStep(delta);
	});
	return school;
}
