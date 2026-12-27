import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { compileObjects } from "@shared/utils/sceneWarmup";
import { frameStep } from "@features/home/components/miloSchool/miloSchool.bridge";

/// Contour blanc très fin autour des objets cliquables, au survol.
/// Technique de la « coque inversée » : chaque maillage reçoit un double qui
/// ne dessine que ses faces arrière, gonflé de quelques pixels à l'écran ; il
/// ne dépasse de l'objet qu'au bord de sa silhouette. Ça marche aussi pour
/// Milo animé (le double partage son squelette), sans passe de post-traitement.

/// Épaisseur du trait, en pixels CSS
const OUTLINE_CSS_PX = 1.6;
/// Formes plates : pas d'épaisseur, pas de contour (le volume voisin en a un)
const FLAT_GEOMETRIES = new Set(["PlaneGeometry", "ShapeGeometry", "CircleGeometry"]);

interface OutlineUniforms {
	outlinePx: { value: number };
	outlineResolution: { value: THREE.Vector2 };
}

function createOutlineMaterial() {
	const uniforms: OutlineUniforms = {
		outlinePx: { value: OUTLINE_CSS_PX },
		outlineResolution: { value: new THREE.Vector2(1, 1) },
	};
	const material = new THREE.MeshBasicMaterial({
		color: "#FFFFFF",
		side: THREE.BackSide,
		transparent: true,
		opacity: 0,
		depthWrite: false,
		toneMapped: false,
		fog: false,
	});
	material.visible = false;
	material.onBeforeCompile = (shader) => {
		Object.assign(shader.uniforms, uniforms);
		shader.vertexShader = shader.vertexShader
			.replace("#include <common>", "#include <common>\nuniform float outlinePx;\nuniform vec2 outlineResolution;")
			.replace(
				"#include <project_vertex>",
				`#include <project_vertex>
#ifdef USE_SKINNING
	vec3 outlineNormal = objectNormal;
#else
	vec3 outlineNormal = normal;
#endif
	vec3 outlineView = normalize( normalMatrix * outlineNormal );
	vec2 outlineDir = ( projectionMatrix * vec4( outlineView, 0.0 ) ).xy;
	outlineDir /= max( length( outlineDir ), 1e-4 );
	gl_Position.xy += outlineDir * outlinePx * 2.0 / outlineResolution * gl_Position.w;`,
			);
	};
	material.customProgramCacheKey = () => "milo-school-outline";
	return { material, uniforms };
}

/// Formes fusionnées, gardées avec leur forme d'origine : plusieurs Milo portent
/// les mêmes accessoires, une seule fusion suffit
const smoothGeometries = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** Décor et accessoires rigides : sommets fusionnés et normales moyennées,
 *  sinon le contour se déchire aux arêtes vives (boîtes) */
function smoothGeometry(source: THREE.BufferGeometry) {
	const known = smoothGeometries.get(source);
	if (known) return known;
	const base = new THREE.BufferGeometry();
	base.setAttribute("position", source.getAttribute("position"));
	if (source.index) base.setIndex(source.index);
	const merged = mergeVertices(base, 1e-4);
	merged.computeVertexNormals();
	base.dispose();
	smoothGeometries.set(source, merged);
	return merged;
}

/// Os du bord et de l'intérieur de la bouche de Milo
const MOUTH_BONES = /^DEF-(levre|coin|dents|langue|machoire)/;
/// Corps de Milo sans sa bouche, gardé avec sa forme d'origine
const mouthlessGeometries = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** Milo sans les triangles de sa bouche : l'intérieur du museau est tourné vers
 *  lui-même, la coque (faces arrière) le remplirait de blanc. Les sommets
 *  restent ceux du maillage, seule la liste des triangles est refaite. */
function withoutMouth({ geometry, skeleton }: THREE.SkinnedMesh) {
	const known = mouthlessGeometries.get(geometry);
	if (known) return known;
	const { index } = geometry;
	const joints = geometry.getAttribute("skinIndex");
	const weights = geometry.getAttribute("skinWeight");
	const isMouthBone = skeleton.bones.map((bone) => MOUTH_BONES.test(bone.name));
	const kept: number[] = [];
	if (index && isMouthBone.includes(true)) {
		/// Sommets tenus surtout par les os de la bouche
		const inMouth = new Uint8Array(joints.count);
		for (let vertex = 0; vertex < joints.count; vertex++) {
			let weight = 0;
			for (let i = 0; i < joints.itemSize; i++) {
				if (isMouthBone[joints.getComponent(vertex, i)]) weight += weights.getComponent(vertex, i);
			}
			inMouth[vertex] = weight > 0.5 ? 1 : 0;
		}
		for (let i = 0; i < index.count; i += 3) {
			const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
			if (!inMouth[a] || !inMouth[b] || !inMouth[c]) kept.push(a, b, c);
		}
	}
	/// (un vêtement n'a pas de bouche : il garde sa forme)
	let mouthless = geometry;
	if (index && kept.length > 0 && kept.length < index.count) {
		mouthless = new THREE.BufferGeometry();
		for (const [name, attribute] of Object.entries(geometry.attributes)) mouthless.setAttribute(name, attribute);
		mouthless.setIndex(kept);
	}
	mouthlessGeometries.set(geometry, mouthless);
	return mouthless;
}

function createHull(mesh: THREE.Mesh, material: THREE.Material) {
	let hull: THREE.Mesh;
	if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
		/// Milo : mêmes sommets (normales déjà lisses), même squelette
		const source = mesh as THREE.SkinnedMesh;
		const skinned = new THREE.SkinnedMesh(withoutMouth(source), material);
		skinned.bindMode = source.bindMode;
		skinned.bind(source.skeleton, source.bindMatrix);
		/// (déjà mesurée pour le maillage : la recalculer parcourt tous ses sommets)
		skinned.boundingSphere = source.boundingSphere;
		hull = skinned;
	} else {
		/// (l'école de Blender ne garde que ses faces visibles : elle fournit à
		/// part la forme entière, dos compris, dont la coque a besoin)
		const whole = mesh.userData.outlineGeometry as THREE.BufferGeometry | undefined;
		hull = new THREE.Mesh(smoothGeometry(whole ?? mesh.geometry), material);
	}
	hull.frustumCulled = mesh.frustumCulled;
	hull.userData.outlineHull = true;
	hull.castShadow = false;
	hull.receiveShadow = false;
	hull.renderOrder = mesh.renderOrder;
	/// Jamais visé par les clics
	hull.raycast = () => {};
	mesh.add(hull);
	return hull;
}

/** Coques de contour des maillages en volume AFFICHÉS sous `root` : les
 *  accessoires que Milo ne porte pas (une quarantaine) n'en ont pas besoin, et
 *  les préparer figeait l'écran */
function createOutline(root: THREE.Object3D, material: THREE.Material) {
	const hulls = new Map<THREE.Mesh, THREE.Mesh>();
	let shown = false;
	return {
		/** Ajoute les coques qui manquent, et les renvoie */
		sync() {
			const added: THREE.Mesh[] = [];
			const visit = (object: THREE.Object3D) => {
				for (const child of object.children) {
					if (!child.visible || child.userData.outlineHull) continue;
					visit(child);
					const mesh = child as THREE.Mesh;
					/// (les formes plates et les zones de clic invisibles n'ont pas de contour)
					if (!mesh.isMesh || hulls.has(mesh) || FLAT_GEOMETRIES.has(mesh.geometry.type)) continue;
					if ((mesh as THREE.InstancedMesh).isInstancedMesh) continue;
					const hull = createHull(mesh, material);
					hull.visible = shown;
					hulls.set(mesh, hull);
					added.push(hull);
				}
			};
			visit(root);
			return added;
		},
		get isEmpty() {
			return hulls.size === 0;
		},
		show(visible: boolean) {
			if (visible === shown) return;
			shown = visible;
			for (const hull of hulls.values()) hull.visible = visible;
		},
		dispose() {
			for (const hull of hulls.values()) {
				hull.removeFromParent();
				/// (libère la carte graphique ; la forme fusionnée resservira)
				if (!(hull as THREE.SkinnedMesh).isSkinnedMesh) hull.geometry.dispose();
			}
			hulls.clear();
		},
	};
}

/**
 * Contour blanc qui apparaît en fondu quand `isActive()` est vrai. Il se prépare
 * tout seul, shaders compris, dès que l'objet est affiché.
 * `deps` : à changer quand le contenu de `root` change (autre modèle…).
 */
export function useHoverOutline(
	root: RefObject<THREE.Object3D | null>,
	isActive: () => boolean,
	deps: readonly unknown[] = [],
) {
	const { material, uniforms } = useMemo(createOutlineMaterial, []);
	const outline = useRef<ReturnType<typeof createOutline> | null>(null);
	const amount = useRef(0);
	const size = useMemo(() => new THREE.Vector2(), []);

	useLayoutEffect(() => {
		const object = root.current;
		if (!object) return;
		const created = createOutline(object, material);
		outline.current = created;
		amount.current = 0;
		return () => {
			outline.current = null;
			created.dispose();
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- `deps` décrit le contenu de `root`
	}, [material, root, ...deps]);

	useLayoutEffect(() => () => material.dispose(), [material]);

	useFrame(({ gl, camera, scene }, delta) => {
		const current = outline.current;
		if (!current) return;
		const target = isActive() ? 1 : 0;
		amount.current += (target - amount.current) * (1 - Math.exp(-14 * frameStep(delta)));
		if (target === 0 && amount.current < 0.01) amount.current = 0;

		/// Préparé dès que l'objet est affiché, puis complété pendant que le trait
		/// apparaît (Milo a pu changer de tenue, une lettre sortir de la boîte)
		if (current.isEmpty || (target === 1 && amount.current < 0.95)) {
			const added = current.sync();
			if (added.length) compileObjects(gl, added, camera, scene);
		}
		current.show(amount.current > 0);

		material.opacity = amount.current * 0.95;
		material.visible = amount.current > 0;
		if (!material.visible) return;
		gl.getDrawingBufferSize(size);
		uniforms.outlineResolution.value.copy(size);
		uniforms.outlinePx.value = OUTLINE_CSS_PX * gl.getPixelRatio();
	});
}
