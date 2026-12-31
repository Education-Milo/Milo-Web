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

/* ============================================================== FORMES */

/// Feuillage et herbe : partie du décor à laquelle chacun appartient
const FOLIAGE = ["arbre_g", "arbre_d", "jardin", "maison"] as const;
export type SchoolPart = (typeof FOLIAGE)[number];

/** Tout ce que l'école affiche, prêt à poser dans la scène */
export interface SchoolModel {
	uniforms: BakedUniforms;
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

function buildSchool(
	meshes: Meshes,
	sets: Partial<Record<Moment, ImageSet>>,
	water: THREE.Texture,
	uniforms: BakedUniforms,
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

	const leaves = (kind: "touffe" | "lierre", part: SchoolPart) =>
		leavesMesh(meshes[kind], meshes[`poses_${part}_${kind}`], uniforms, keep);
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

	const grass = grassMesh(meshes.herbe, meshes.poses_herbe, uniforms, grassShare, keep);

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

	const uniforms = useMemo<BakedUniforms>(
		() => ({ night: { value: 0 }, time: { value: 0 }, milo: { value: new THREE.Vector3(0, 0, 0) } }),
		[],
	);
	const school = useMemo(() => {
		const sets: Partial<Record<Moment, ImageSet>> = {};
		moments.split(",").forEach((moment, i) => {
			sets[moment as Moment] = asSet(textures.slice(i * IMAGES.length, (i + 1) * IMAGES.length));
		});
		return buildSchool(meshesOf(scene), sets, textures[textures.length - 1], uniforms, lightDevice() ? 0.5 : 1);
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
