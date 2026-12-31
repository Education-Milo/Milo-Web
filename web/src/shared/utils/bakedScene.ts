import * as THREE from "three";

/// Décors dessinés dans Blender : l'école de l'accueil, la remise des prix du
/// classement.
///
/// Toute leur lumière (soleil, ombres, lampes, reflets du ciel) est calculée une
/// fois pour toutes dans Blender, de jour et de nuit ; le site n'a plus qu'à
/// montrer le résultat. Ici, ce que ces décors ont en commun : le chargement de
/// leurs images, les matières qui les affichent telles quelles, le feuillage et
/// l'herbe (une même touffe posée des centaines de fois).

/** Vers le soleil (la lumière des décors est calculée avec lui) */
export const SUN_DIRECTION: Readonly<THREE.Vector3> = new THREE.Vector3(-0.686, 0.53, 0.498);

/* ============================================================== IMAGES */

export type Moment = "jour" | "nuit";

/** Moments à charger : un seul en plein jour ou en pleine nuit, les deux entre chien et loup */
export const momentsAt = (night: number): Moment[] => (night <= 0 ? ["jour"] : night >= 1 ? ["nuit"] : ["jour", "nuit"]);

/** Images dont la couleur s'affiche telle quelle, décodées sans figer la page */
export class PlainTextureLoader extends THREE.Loader<THREE.Texture> {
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

/* ============================================================== MATIÈRES */

/** Valeurs communes à toutes les matières : l'heure, le vent, l'ombre de Milo */
export interface BakedUniforms {
	night: { value: number };
	time: { value: number };
	/** Milo au sol (x, z), et la force de son ombre sur l'herbe */
	milo: { value: THREE.Vector3 };
}

/// La couleur calculée dans Blender : jour, nuit, ou un mélange des deux
export const PICK = /* glsl */ `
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

export const PLAIN_VERTEX = /* glsl */ `
	varying vec2 vUv;
	void main() {
		vUv = uv;
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
	}
`;

export const ATLAS_FRAGMENT = /* glsl */ `
	${PICK}
	varying vec2 vUv;
	void main() {
		gl_FragColor = vec4(lit(vUv).rgb, 1.0);
	}
`;
export const CUTOUT_FRAGMENT = /* glsl */ `
	${PICK}
	varying vec2 vUv;
	void main() {
		gl_FragColor = lit(vUv);
	}
`;

/** Matière qui montre des images de Blender (`null` : l'image viendra plus tard) */
export function shaded(
	images: Partial<Record<Moment, THREE.Texture | null>>,
	uniforms: BakedUniforms,
	parameters: THREE.ShaderMaterialParameters,
) {
	const { jour, nuit } = images;
	return new THREE.ShaderMaterial({
		...parameters,
		defines: jour === undefined ? { NIGHT_ONLY: "" } : nuit === undefined ? { DAY_ONLY: "" } : {},
		uniforms: { night: uniforms.night, dayMap: { value: jour ?? null }, nightMap: { value: nuit ?? null }, ...parameters.uniforms },
	});
}

/// Verdures, fleurs, neige : la couleur est portée par les sommets
export const TINTED_VERTEX = /* glsl */ `
	uniform float night;
	attribute vec4 color;
	attribute vec4 color_1;
	varying vec3 vTint;
	void main() {
		vTint = mix(color.rgb, color_1.rgb, night);
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
	}
`;
export const TINTED_FRAGMENT = /* glsl */ `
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

export type Meshes = Record<string, THREE.Mesh>;

/** Les formes d'un fichier, par leur nom dans Blender */
export function meshesOf(scene: THREE.Object3D) {
	const meshes: Meshes = {};
	scene.traverse((object) => {
		if ("geometry" in object) meshes[object.name] = object as THREE.Mesh;
	});
	return meshes;
}

/** Sommets en unités de la scène (les fichiers les rangent compressés, dans un repère à eux) */
export function plainPositions(source: THREE.Object3D & { geometry: THREE.BufferGeometry }, into?: THREE.Object3D) {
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

/** Note ce qui sera à libérer, et le rend tel quel */
export type Keep = <T extends { dispose: () => void }>(thing: T) => T;

/** Feuillage : `template` posée partout où `poses` le dit, chaque feuille à sa couleur */
export function leavesMesh(
	template: THREE.Mesh | undefined,
	poses: THREE.Mesh | undefined,
	uniforms: BakedUniforms,
	keep: Keep,
) {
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
			side: THREE.DoubleSide,
		}),
	);
	return new THREE.Mesh(geometry, material);
}

/** Herbe en relief ; `share` : la part des touffes à dessiner (voir lightDevice) */
export function grassMesh(
	template: THREE.Mesh | undefined,
	poses: THREE.Mesh | undefined,
	uniforms: BakedUniforms,
	share: number,
	keep: Keep,
) {
	if (!template || !poses) return null;
	const geometry = keep(clumps(template, poses, share));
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
				shade: { value: new THREE.Vector2(-SUN_DIRECTION.x, -SUN_DIRECTION.z).multiplyScalar(1.55 / SUN_DIRECTION.y) },
			},
			side: THREE.DoubleSide,
		}),
	);
	return new THREE.Mesh(geometry, material);
}

/// Écran tactile ou petit : deux fois moins d'herbe en relief (l'image de la
/// pelouse en dessous reste la même)
export const lightDevice = () =>
	window.matchMedia("(pointer: coarse)").matches || Math.min(window.innerWidth, window.innerHeight) < 600;

/* ============================================================== AMPOULES DE NOËL */

const BULB_COLORS = ["#FF4D4D", "#FFC93D", "#3ECF6E", "#4DA6FF"];
const BULB_VERTEX = /* glsl */ `
	uniform float time;
	attribute vec3 tint;
	attribute float phase;
	varying vec3 vTint;
	varying vec3 vNormal;
	varying float vPulse;
	void main() {
		vTint = tint;
		vPulse = 0.5 + 0.5 * sin(time * 2.2 + phase);
		vNormal = normalize(normalMatrix * mat3(instanceMatrix) * normal);
		gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
	}
`;
const BULB_FRAGMENT = /* glsl */ `
	uniform float night;
	varying vec3 vTint;
	varying vec3 vNormal;
	varying float vPulse;
	void main() {
		float facing = max(vNormal.z, 0.0);
		vec3 off = vTint * (0.45 + 0.45 * facing + 0.18 * vNormal.y);
		vec3 on = mix(vTint, vec3(1.0), 0.55 * facing * facing);
		vec3 color = mix(off, on, mix(0.25, 0.55, night) + mix(0.3, 0.45, night) * vPulse);
		gl_FragColor = vec4(color + 0.5 * pow(facing, 24.0), 1.0);
	}
`;
const HALO_VERTEX = /* glsl */ `
	uniform float night;
	uniform float time;
	uniform float pixels;
	attribute vec3 tint;
	attribute float phase;
	attribute float swell;
	varying vec3 vTint;
	void main() {
		vTint = tint * (0.35 + 0.65 * (0.5 + 0.5 * sin(time * 2.2 + phase)));
		vec4 view = modelViewMatrix * vec4(position, 1.0);
		/// (éteints le jour : mis hors de l'image, ils ne coûtent rien)
		gl_Position = night > 0.0 ? projectionMatrix * view : vec4(0.0, 0.0, 2.0, 1.0);
		gl_PointSize = 0.62 * swell * pixels * projectionMatrix[1][1] / -view.z;
	}
`;
const HALO_FRAGMENT = /* glsl */ `
	uniform float night;
	varying vec3 vTint;
	void main() {
		float d = length(gl_PointCoord - 0.5) * 2.0;
		float glow = pow(max(0.0, 1.0 - d), 2.4);
		gl_FragColor = vec4(vTint * glow * night * 0.75, 1.0);
	}
`;

/** Ampoules de couleur qui scintillent, pendues aux points donnés, et leurs
 *  halos la nuit. `sizes` : la grosseur de chacune (1 par défaut) */
export function christmasLights(
	spots: THREE.Vector3[],
	{ night, time }: Pick<BakedUniforms, "night" | "time">,
	sizes?: ArrayLike<number>,
) {
	const tint = new Float32Array(spots.length * 3);
	const phase = new Float32Array(spots.length);
	const swell = new Float32Array(spots.length);
	const color = new THREE.Color();
	spots.forEach((_, i) => {
		/// (couleurs affichées telles quelles, comme le reste du décor)
		color.set(BULB_COLORS[i % BULB_COLORS.length]).convertLinearToSRGB().toArray(tint, i * 3);
		phase[i] = i * 1.7;
		swell[i] = sizes?.[i] ?? 1;
	});

	const bulb = new THREE.SphereGeometry(0.04, 10, 8);
	bulb.setAttribute("tint", new THREE.InstancedBufferAttribute(tint, 3));
	bulb.setAttribute("phase", new THREE.InstancedBufferAttribute(phase, 1));
	const glass = new THREE.ShaderMaterial({ vertexShader: BULB_VERTEX, fragmentShader: BULB_FRAGMENT, uniforms: { night, time } });
	const bulbs = new THREE.InstancedMesh(bulb, glass, spots.length);
	const matrix = new THREE.Matrix4();
	spots.forEach((p, i) => {
		const k = swell[i];
		bulbs.setMatrixAt(i, matrix.makeScale(k, 1.35 * k, k).setPosition(p.x, p.y - 0.05 * k, p.z));
	});
	bulbs.computeBoundingSphere();

	const cloud = new THREE.BufferGeometry().setFromPoints(spots);
	cloud.setAttribute("tint", new THREE.BufferAttribute(tint, 3));
	cloud.setAttribute("phase", new THREE.BufferAttribute(phase, 1));
	cloud.setAttribute("swell", new THREE.BufferAttribute(swell, 1));
	const pixels = { value: 1 };
	const glow = new THREE.ShaderMaterial({
		vertexShader: HALO_VERTEX,
		fragmentShader: HALO_FRAGMENT,
		uniforms: { night, time, pixels },
		transparent: true,
		depthWrite: false,
		blending: THREE.AdditiveBlending,
	});
	const halos = new THREE.Points(cloud, glow);
	/// Taille des halos en pixels de la toile (demi-hauteur)
	halos.onBeforeRender = (renderer) => {
		pixels.value = renderer.domElement.height / 2;
	};
	return {
		bulbs,
		halos,
		dispose: () => {
			for (const thing of [bulb, glass, bulbs, cloud, glow]) thing.dispose();
		},
	};
}
