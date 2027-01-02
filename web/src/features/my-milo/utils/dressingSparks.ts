import * as THREE from "three";

/// Les particules de l'habillage (étoiles, éclats, anneaux, rayons, confettis,
/// fumée) : des petits plans toujours face à la caméra, tous dessinés d'un seul
/// coup, sans aucune image à charger. On les redonne une à une à chaque image,
/// entre begin() et end().

export const SPARK = { star: 0, glow: 1, ring: 2, confetti: 3, puff: 4, rays: 5, dot: 6 } as const;
type SparkShape = (typeof SPARK)[keyof typeof SPARK];

const CAPACITY = 320;
type Rgb = readonly [number, number, number];

/// Couleur telle qu'à l'écran (le shader l'écrit sans la convertir)
export const rgb = (hex: string): Rgb => {
	const n = Number.parseInt(hex.slice(1), 16);
	return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const vertexShader = /* glsl */ `
attribute vec4 aPlace; // position, rotation
attribute vec4 aForm;  // largeur, hauteur, forme, éclat
attribute vec4 aTint;
uniform float uUnit;
varying vec2 vAt;
varying vec2 vForm;
varying vec4 vTint;
void main() {
	vAt = position.xy * 2.0;
	vForm = aForm.zw;
	vTint = aTint;
	vec4 mv = modelViewMatrix * vec4(aPlace.xyz, 1.0);
	vec2 p = position.xy * aForm.xy * uUnit;
	float c = cos(aPlace.w), s = sin(aPlace.w);
	mv.xy += vec2(c * p.x - s * p.y, s * p.x + c * p.y);
	gl_Position = projectionMatrix * mv;
}`;

const fragmentShader = /* glsl */ `
varying vec2 vAt;
varying vec2 vForm;
varying vec4 vTint;
void main() {
	float r = length(vAt);
	vec3 tint = vTint.rgb;
	float a = 0.0;
	if (vForm.x < 0.5) {
		// étoile à quatre branches : bord coloré, cœur blanc
		float d = pow(abs(vAt.x) + 1e-4, 0.6) + pow(abs(vAt.y) + 1e-4, 0.6);
		float soft = fwidth(d) * 1.2;
		a = 1.0 - smoothstep(1.0 - soft, 1.0, d);
		tint = mix(tint * vec3(1.0, 0.93, 0.86), tint, smoothstep(-0.7, 0.5, vAt.y));
		tint = mix(tint, vec3(1.0), 0.92 * (1.0 - smoothstep(0.34, 0.8, d)));
	} else if (vForm.x < 1.5) {
		a = pow(max(0.0, 1.0 - r), 2.2);
	} else if (vForm.x < 2.5) {
		a = smoothstep(0.60, 0.86, r) * (1.0 - smoothstep(0.88, 0.98, r));
	} else if (vForm.x < 3.5) {
		// confetti
		a = 1.0;
		tint *= 0.9 + 0.1 * vAt.y;
	} else if (vForm.x < 4.5) {
		// bouffée de fumée : quelques ronds fondus ensemble
		float d = length(vAt - vec2(0.0, -0.10)) / 0.66;
		d = min(d, length(vAt - vec2(-0.38, 0.0)) / 0.5);
		d = min(d, length(vAt - vec2(0.40, 0.05)) / 0.48);
		d = min(d, length(vAt - vec2(-0.06, 0.34)) / 0.5);
		a = 1.0 - smoothstep(0.62, 1.0, d);
		tint = mix(tint * 0.93, vec3(1.0), smoothstep(-0.7, 0.7, vAt.y));
	} else if (vForm.x < 5.5) {
		// rayons de lumière
		float k = 0.5 + 0.5 * cos(atan(vAt.y, vAt.x) * 11.0);
		a = smoothstep(0.35, 0.95, k) * pow(max(0.0, 1.0 - r), 1.25);
	} else {
		a = 1.0 - smoothstep(0.55, 1.0, r);
		tint = mix(tint, vec3(1.0), 0.5 * (1.0 - smoothstep(0.0, 0.6, r)));
	}
	a *= vTint.a;
	if (a < 0.004) discard;
	// (éclat 1 : la couleur s'ajoute à ce qui est derrière, comme une lumière)
	gl_FragColor = vec4(tint * a, a * (1.0 - vForm.y));
}`;

export class Sparks {
	readonly mesh: THREE.Mesh;
	private readonly geometry = new THREE.InstancedBufferGeometry();
	private readonly material: THREE.ShaderMaterial;
	private readonly place = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
	private readonly form = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
	private readonly tint = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
	private count = 0;

	constructor() {
		const quad = new THREE.PlaneGeometry(1, 1);
		this.geometry.index = quad.index;
		this.geometry.setAttribute("position", quad.attributes.position);
		for (const [name, attribute] of [
			["aPlace", this.place],
			["aForm", this.form],
			["aTint", this.tint],
		] as const) {
			attribute.setUsage(THREE.DynamicDrawUsage);
			this.geometry.setAttribute(name, attribute);
		}
		this.geometry.instanceCount = 0;
		this.material = new THREE.ShaderMaterial({
			vertexShader,
			fragmentShader,
			uniforms: { uUnit: { value: 1 } },
			transparent: true,
			premultipliedAlpha: true,
			depthWrite: false,
			toneMapped: false,
		});
		this.mesh = new THREE.Mesh(this.geometry, this.material);
		this.mesh.name = "fx_habillage";
		this.mesh.frustumCulled = false;
		this.mesh.renderOrder = 20;
		this.mesh.visible = false;
	}

	/// `unit` : taille à l'écran d'une unité du modèle (Milo peut être agrandi)
	begin(unit: number) {
		this.count = 0;
		this.material.uniforms.uUnit.value = unit;
	}

	add(
		shape: SparkShape,
		at: THREE.Vector3,
		width: number,
		height: number,
		color: Rgb,
		alpha: number,
		rotation = 0,
		/// 0 : peint par-dessus ; 1 : lumière qui s'ajoute
		glow = 0,
	) {
		if (this.count >= CAPACITY || alpha <= 0.004 || width <= 0.001 || height <= 0.001) return;
		const i = this.count;
		this.place.setXYZW(i, at.x, at.y, at.z, rotation);
		this.form.setXYZW(i, width, height, shape, glow);
		this.tint.setXYZW(i, color[0], color[1], color[2], alpha);
		this.count += 1;
	}

	end() {
		this.geometry.instanceCount = this.count;
		this.mesh.visible = this.count > 0;
		if (!this.count) return;
		for (const attribute of [this.place, this.form, this.tint]) {
			attribute.clearUpdateRanges();
			attribute.addUpdateRange(0, this.count * 4);
			attribute.needsUpdate = true;
		}
	}

	dispose() {
		this.geometry.dispose();
		this.material.dispose();
	}
}
