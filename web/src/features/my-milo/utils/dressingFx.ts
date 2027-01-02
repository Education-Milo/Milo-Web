import * as THREE from "three";
import { OVER_TOP_MORPH, applyEquippedAccessories, forEachAccessoryRoot, updateTorsoVisibility } from "@features/my-milo/utils/miloModel";
import {
	DRESSING_STYLES,
	GLASSES_HELD,
	GLASSES_PINCH,
	PANTS_PULLED,
	SHOES_LANDING,
	SHOES_TAPS,
	dressingGesture,
	dressingPace,
	readTrack,
	tieSway,
	type DressingGesture,
	type DressingRequest,
	type DressingStyle,
} from "@features/my-milo/utils/dressing";
import { SPARK, Sparks, rgb } from "@features/my-milo/utils/dressingSparks";

/// Milo s'habille : l'objet arrive dans ses mains, tombe sur sa tête, remonte
/// le long de ses jambes… pendant le geste qui va avec, dans une gerbe aux
/// couleurs de sa rareté. Retiré, il rapetisse dans une petite bouffée de fumée.
///
/// Équipé coup sur coup, il ne lâche rien : chaque objet attend que ses mains
/// soient libres, et l'effet du précédent finit pendant que le suivant arrive.
///
/// Tout se calcule à partir du temps du clip : rien ne se dérègle si l'écran
/// ralentit. Positions dans le repère de Milo (unités du .glb, Y en haut, il
/// regarde +Z). Au repos, rien n'est dessiné ni calculé.

const TAU = Math.PI * 2;
const GOLD = rgb("#FFC83D");
const WHITE = rgb("#FFFFFF");
const SMOKE = rgb("#FFF1E2");
const ORANGE = rgb("#F4631E");

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
const smooth = (x: number) => {
	const t = clamp01(x);
	return t * t * (3 - 2 * t);
};
/// 0 → 1 entre a et b, tenu jusqu'à c, 1 → 0 entre c et d
const window01 = (t: number, a: number, b: number, c: number, d: number) => smooth((t - a) / (b - a)) * (1 - smooth((t - c) / (d - c)));
/// Part de `from`, arrive à 1 en rebondissant un peu
const settle = (x: number, from: number, rate: number, wave: number) => 1 + (from - 1) * Math.exp(-rate * x) * Math.cos(wave * x);
/// Pseudo-hasard reproductible
const hash = (i: number, k: number) => {
	const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
	return x - Math.floor(x);
};

/* ==========================================================================
   L'objet
   ========================================================================== */

/// Ses maillages (sans ceux que d'autres effets y ont accrochés)
function meshesOf(root: THREE.Object3D) {
	const meshes: THREE.Mesh[] = [];
	root.traverse((child) => {
		if ((child as THREE.Mesh).isMesh && !child.name.startsWith("__")) meshes.push(child as THREE.Mesh);
	});
	return meshes;
}

const SAMPLES = 24;
const tmpM = new THREE.Matrix4();
const tmpBone = new THREE.Matrix4();
const tmpV = new THREE.Vector3();
const tmpC = new THREE.Color();

/// Un objet porté, qu'on déplace et qu'on déforme le temps d'un effet sans
/// toucher au squelette ni aux autres Milo de la page
class WornObject {
	/// Sa boîte dans son propre repère, au repos
	readonly box = new THREE.Box3();
	readonly center = new THREE.Vector3();
	low = 0;
	high = 0;
	radius = 1;
	readonly meshes: THREE.Mesh[];
	private readonly skinned: boolean;
	private readonly base = new THREE.Matrix4();
	private readonly binds: THREE.Matrix4[];
	private readonly own: THREE.Mesh["material"][];
	private lit: { material: THREE.MeshStandardMaterial; emissive: THREE.Color }[] = [];
	private readonly after = new THREE.Matrix4();
	private moved = false;
	private readonly samples: { mesh: THREE.Mesh; index: number }[] = [];
	private readonly toMilo = new THREE.Matrix4();
	readonly root: THREE.Object3D;
	private readonly scene: THREE.Object3D;

	constructor(root: THREE.Object3D, scene: THREE.Object3D) {
		this.root = root;
		this.scene = scene;
		this.meshes = meshesOf(root);
		this.skinned = this.meshes.some((mesh) => (mesh as THREE.SkinnedMesh).isSkinnedMesh);
		this.binds = this.meshes.map((mesh) => ((mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh).bindMatrix.clone() : new THREE.Matrix4()));
		this.own = this.meshes.map((mesh) => mesh.material);
		const total = this.meshes.reduce((sum, mesh) => sum + mesh.geometry.attributes.position.count, 0);
		for (const mesh of this.meshes) {
			if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
			if (mesh.geometry.boundingBox) this.box.union(mesh.geometry.boundingBox);
			const count = mesh.geometry.attributes.position.count;
			const n = Math.max(1, Math.round((SAMPLES * count) / total));
			for (let i = 0; i < n; i += 1) this.samples.push({ mesh, index: Math.floor(((i * 0.618034 + 0.31) % 1) * count) });
		}
		if (this.skinned) {
			for (const mesh of this.meshes as THREE.SkinnedMesh[]) {
				/// (appelé juste avant de dessiner : `after` déplace le vêtement une fois la pose appliquée)
				mesh.onBeforeRender = () => {
					if (!this.moved) return;
					tmpM.copy(this.scene.matrixWorld).invert();
					mesh.bindMatrixInverse.copy(mesh.matrixWorld).invert().multiply(this.scene.matrixWorld).multiply(this.after).multiply(tmpM);
				};
			}
		} else {
			root.updateMatrix();
			this.base.copy(root.matrix);
			root.matrixAutoUpdate = false;
		}
	}

	get sampleCount() {
		return this.samples.length;
	}

	/// `before` : dans le repère de l'objet, avant la pose ; `inBone` : dans
	/// celui de l'os qui le porte ; `after` : dans celui de Milo, une fois posé
	place(before: THREE.Matrix4 | null, after: THREE.Matrix4 | null, inBone: THREE.Matrix4 | null = null) {
		this.moved = after !== null;
		if (after) this.after.copy(after);
		if (this.skinned) {
			this.meshes.forEach((mesh, i) => {
				const { bindMatrix } = mesh as THREE.SkinnedMesh;
				bindMatrix.copy(this.binds[i]);
				if (before) bindMatrix.multiply(before);
			});
			return;
		}
		const { root, scene } = this;
		root.matrix.copy(this.base);
		if (before) root.matrix.multiply(before);
		if (inBone) root.matrix.premultiply(inBone);
		if (after && root.parent) {
			tmpBone.copy(scene.matrixWorld).invert().multiply(root.parent.matrixWorld);
			tmpM.copy(tmpBone).invert().multiply(after).multiply(tmpBone);
			root.matrix.premultiply(tmpM);
		}
		root.matrixWorldNeedsUpdate = true;
		root.updateMatrixWorld(true);
	}

	/// Porté avec un haut, il s'affine pour passer dessous (cf. OVER_TOP_MORPH) :
	/// 0 tant qu'il passe par-dessus, 1 une fois dessous
	tuck(amount: number) {
		for (const mesh of this.meshes) {
			const index = mesh.morphTargetDictionary?.[OVER_TOP_MORPH];
			if (index !== undefined && mesh.morphTargetInfluences?.[index]) mesh.morphTargetInfluences[index] = Math.max(0.001, amount);
		}
	}

	/// Un point de sa surface, là où elle est maintenant
	point(i: number, out: THREE.Vector3) {
		const { mesh, index } = this.samples[i % this.samples.length];
		mesh.getVertexPosition(index, out).applyMatrix4(mesh.matrixWorld).applyMatrix4(this.toMilo);
		if (this.skinned && this.moved) out.applyMatrix4(this.after);
		return out;
	}

	/// Où il est, et sa taille, dans la pose en cours
	measure() {
		this.toMilo.copy(this.scene.matrixWorld).invert();
		const min = tmpMin.set(Infinity, Infinity, Infinity);
		const max = tmpMax.set(-Infinity, -Infinity, -Infinity);
		for (let i = 0; i < this.samples.length; i += 1) {
			this.point(i, tmpV);
			min.min(tmpV);
			max.max(tmpV);
		}
		this.center.addVectors(min, max).multiplyScalar(0.5);
		this.low = min.y;
		this.high = max.y;
		this.radius = Math.min(2.2, Math.max(0.5, max.distanceTo(min) / 2));
	}

	/// Il s'illumine : copie de ses matières, pour que les autres Milo gardent les leurs
	light(amount: number, color: THREE.Color) {
		if (amount <= 0.004) {
			if (this.lit.length) this.meshes.forEach((mesh, i) => (mesh.material = this.own[i]));
			for (const { material } of this.lit) this.spent.push(material);
			this.lit = [];
			return;
		}
		if (!this.lit.length) {
			const copy = (source: THREE.Material) => {
				const standard = source as THREE.MeshStandardMaterial;
				if (!standard.isMeshStandardMaterial) return source;
				const material = standard.clone();
				const emissive = standard.emissive.clone().multiplyScalar(standard.emissiveIntensity);
				material.emissiveIntensity = 1;
				this.lit.push({ material, emissive });
				return material;
			};
			this.meshes.forEach((mesh, i) => {
				const own = this.own[i];
				mesh.material = Array.isArray(own) ? own.map(copy) : copy(own);
			});
		}
		for (const { material, emissive } of this.lit) material.emissive.copy(emissive).add(tmpC.copy(color).multiplyScalar(amount));
	}
	/// Copies qui ne servent plus : libérées plus tard, une fois les matières
	/// d'origine redessinées (sinon leurs shaders seraient recompilés)
	readonly spent: THREE.Material[] = [];

	/// Tout redevient comme avant
	release() {
		this.light(0, tmpC);
		this.place(null, null);
		if (this.skinned) for (const mesh of this.meshes) mesh.onBeforeRender = THREE.Object3D.prototype.onBeforeRender;
		else this.root.matrixAutoUpdate = true;
	}
}
const tmpMin = new THREE.Vector3();
const tmpMax = new THREE.Vector3();

/// Déplacement, rotation (de face, puis vers l'avant) et taille autour d'un point
function around(pivot: THREE.Vector3, move: THREE.Vector3, roll: number, scale: THREE.Vector3, out: THREE.Matrix4) {
	out.makeTranslation(pivot.x + move.x, pivot.y + move.y, pivot.z + move.z);
	if (roll) out.multiply(tmpM.makeRotationZ(roll));
	out.multiply(tmpM.makeScale(scale.x, scale.y, scale.z));
	return out.multiply(tmpM.makeTranslation(-pivot.x, -pivot.y, -pivot.z));
}

/* ==========================================================================
   L'effet
   ========================================================================== */

/// Hauts évasés, qui descendent jusqu'aux cuisses : un pantalon se remonte dessous
const LONG_TOPS = new Set(["santa_coat"]);

/// Ce que la page prête à Milo pour qu'il enchaîne ses gestes
export interface DressingStage {
	/// Joue ce geste, plus ou moins vite (null : plus rien à enfiler, il attend)
	perform: (clip: string | null, pace: number) => void;
	/// Il a fini de s'habiller : voici ce qu'il porte
	onDressed?: (worn: readonly string[]) => void;
}

interface Act {
	request: DressingRequest;
	gesture: DressingGesture;
	style: DressingStyle;
	accent: ReturnType<typeof rgb>;
	light: ReturnType<typeof rgb>;
	lit: THREE.Color;
	object: WornObject;
	old: WornObject | null;
	t: number;
	/// Attente avant le geste ; `begun` : il l'a commencé
	delay: number;
	begun: boolean;
	waited: number;
	followed: boolean;
	/// Sans geste (clip absent ou coupé) : l'objet apparaît simplement
	loose: boolean;
	oldGone: boolean;
	/// L'objet est apparu (ou, pour un retrait, il est parti)
	shown: boolean;
	/// Ses mains sont libres
	done: boolean;
	/// Un autre geste a pris la suite à cet instant du sien
	cutAt: number;
	/// L'objet ne lui appartient plus : seul l'effet finit
	free: boolean;
	/// Points d'où partent les gerbes, pris quand elles partent
	origins: Map<string, THREE.Vector3>;
	glints: number[];
}

/// Les couleurs d'un effet
function paint({ rarity }: DressingRequest) {
	const style = DRESSING_STYLES[rarity] ?? DRESSING_STYLES.commun;
	return { style, accent: rgb(style.accent), light: rgb(style.light), lit: new THREE.Color(style.light).lerp(tmpC.set("#ffffff"), 0.4) };
}

/// Durée de l'effet après la mise en place, et celle d'un retrait
const AFTER = 2.2;
const OFF_TIME = 0.3;
const OFF_END = 0.95;
/// Le geste n'a toujours pas commencé : l'objet apparaît sans l'attendre
const MAX_WAIT = 0.9;
/// Étoiles et confettis jaillissent de derrière lui (profondeur) : son visage et
/// l'objet restent bien visibles
const BEHIND = -1.35;
/// De quelle hauteur tombe un chapeau (moins s'il sortait de l'image)
const HAT_DROP = 1.35;
const HAT_FALL = 7 / 24;

/// Une matière libérée ne l'est qu'après ce délai (cf. WornObject.spent)
const SPENT_AFTER = 0.5;

export class Dressing {
	readonly group = new THREE.Group();
	/// Prépare ce qui va s'afficher, pour que son arrivée ne fige pas l'écran
	prepare: ((objects: THREE.Object3D[]) => void) | null = null;
	/// Absent (cabine de la boutique) : l'écran joue les gestes lui-même, et un
	/// nouvel objet remplace aussitôt le précédent
	stage: DressingStage | null = null;

	private readonly sparks = new Sparks();
	private readonly roots = new Map<string, THREE.Object3D>();
	/// La tenue à porter, et ce qu'on voit sur lui (cf. outfit)
	private target: string[] = [];
	private worn: string[] = [];
	private dressed = "\n";
	/// Ce qui s'affiche : l'objet qu'il enfile, et les effets qui finissent
	private acts: Act[] = [];
	/// Le dernier objet qu'il a pris en main : c'est son geste qui joue
	private lead: Act | null = null;
	/// Ceux qui attendent leur tour (`ready` : heure à partir de laquelle ils peuvent commencer)
	private queue: { request: DressingRequest; ready: number }[] = [];
	private busy = false;
	private clock = 0;
	private garbage: { material: THREE.Material; at: number }[] = [];

	private readonly eye = new THREE.Vector3();
	private readonly toCamera = new THREE.Vector3(0, 0, 1);
	private readonly p = new THREE.Vector3();
	private readonly q = new THREE.Vector3();
	private readonly pivot = new THREE.Vector3();
	private readonly move = new THREE.Vector3();
	private readonly scale = new THREE.Vector3(1, 1, 1);
	private readonly m = new THREE.Matrix4();
	private readonly track: number[] = [];
	private hatDrop = HAT_DROP;
	private readonly scene: THREE.Object3D;

	constructor(scene: THREE.Object3D) {
		this.scene = scene;
		this.group.name = "fx_habillage";
		this.group.add(this.sparks.mesh);
		forEachAccessoryRoot(scene, (root) => void this.roots.set(root.name, root));
	}

	/* ---------- Ce qu'on lui demande ---------- */

	/// La tenue à porter. Ce qu'il n'a pas encore enfilé attend son tour.
	setOutfit(names: readonly string[]) {
		this.target = [...names];
		/// Ce qui n'en fait plus partie n'est plus à mettre : le serveur a refusé, ou
		/// on a changé d'avis (sauf ce que l'objet suivant va remplacer)
		this.queue = this.queue.filter(({ request }) => this.target.includes(request.mesh ?? ""));
		const wanted = (act: Act) => {
			const mesh = act.object.root.name;
			return this.target.includes(mesh) || this.queue.some(({ request }) => request.replaces === mesh || request.frees?.includes(mesh));
		};
		for (const act of [...this.acts]) {
			if (act.request.kind === "off" || act.free || wanted(act)) continue;
			if (act !== this.lead || act.done) this.letGo(act);
			else if (!this.stage) return this.stop();
			else {
				this.drop(act);
				this.next();
			}
		}
		this.refresh();
		this.tell();
	}

	/// La tenue, tout de suite et sans effet
	wear(names: readonly string[]) {
		this.target = [...names];
		this.stop();
	}

	/// « Tout enlever » : rien de plus n'arrive, il garde ce qu'on voit sur lui
	halt() {
		const leaving = this.acts.filter((act) => act.request.kind === "off").map((act) => act.object.root.name);
		this.target = this.worn.filter((name) => !leaving.includes(name));
		this.queue = [];
		if (this.lead && !this.lead.shown) {
			this.drop(this.lead);
			this.stage?.perform(null, 1);
		}
		this.refresh();
		this.tell([]);
	}

	/// Milo met ou retire un objet. Vrai s'il est alors en train de s'habiller
	play(request: DressingRequest) {
		if (!this.stage) this.stop();
		if (request.kind === "on") this.putOn(request);
		else this.takeOff(request);
		this.tell();
		return this.busy;
	}

	/// Fin immédiate : chaque objet est à sa place, plus aucun effet
	stop() {
		this.queue = [];
		for (const act of [...this.acts]) this.drop(act);
		this.refresh();
		updateTorsoVisibility(this.scene);
		this.tell();
	}

	dispose() {
		this.stop();
		this.sweep(Infinity);
		this.sparks.dispose();
	}

	/* ---------- L'un après l'autre ---------- */

	private putOn(asked: DressingRequest) {
		const root = asked.mesh ? this.roots.get(asked.mesh) : undefined;
		/// (absent du modèle : il n'y a rien à montrer)
		if (!root || !dressingGesture(asked.type)) return;
		/// Un objet du même emplacement attendait : il ne sera pas mis
		const skipped = this.queue.find(({ request }) => request.type === asked.type)?.request;
		this.queue = this.queue.filter(({ request }) => request !== skipped);
		const request: DressingRequest = {
			...asked,
			replaces: skipped ? skipped.replaces : asked.replaces,
			frees: [...(asked.frees ?? []), ...(skipped?.frees ?? [])].filter((name) => this.worn.includes(name)),
		};
		const gone = [asked.mesh, asked.replaces, skipped?.mesh];
		this.target = [...this.target.filter((name) => !gone.includes(name)), root.name];

		const { lead } = this;
		const delay = this.stage ? (request.wait ?? 0) : 0;
		if (skipped && request.mesh === request.replaces) {
			/// (celui qu'il porte encore : il n'a rien à faire)
		} else if (lead && !lead.done && !lead.shown && !lead.loose && lead.request.type === request.type) this.swap(lead, request, root);
		else if (lead && !lead.done) this.queue.push({ request, ready: this.clock + delay });
		else this.begin(request, delay);
		this.refresh();
		this.prepare?.(meshesOf(root));
	}

	/// Il prend l'objet en main
	private begin(request: DressingRequest, delay: number) {
		const root = this.roots.get(request.mesh ?? "");
		const gesture = dressingGesture(request.type);
		if (!root || !gesture) return;
		const before = request.replaces && request.replaces !== request.mesh ? this.roots.get(request.replaces) : undefined;
		for (const act of this.acts) {
			act.cutAt = Math.min(act.cutAt, act.t);
			/// (l'effet précédent finit sans l'objet, qui repasse dans ses mains)
			if (act.object.root === root || act.object.root === before) this.letGo(act);
		}
		this.lead = this.act(request, gesture, root, before?.visible ? before : undefined);
		this.lead.delay = delay;
		this.lead.begun = !this.stage;
		this.refresh();
	}

	private act(request: DressingRequest, gesture: DressingGesture, root: THREE.Object3D, before?: THREE.Object3D) {
		const act: Act = {
			request,
			gesture,
			...paint(request),
			object: new WornObject(root, this.scene),
			old: before ? new WornObject(before, this.scene) : null,
			t: 0,
			delay: 0,
			begun: true,
			waited: 0,
			followed: false,
			loose: false,
			oldGone: false,
			shown: false,
			done: false,
			cutAt: Infinity,
			free: false,
			origins: new Map(),
			glints: [],
		};
		this.acts.push(act);
		return act;
	}

	/// Un autre objet du même emplacement, avant que le premier n'apparaisse : le
	/// geste continue avec lui
	private swap(lead: Act, request: DressingRequest, root: THREE.Object3D) {
		const { replaces, frees = [] } = lead.request;
		if (root === lead.object.root) return;
		if (request.mesh === replaces && !lead.oldGone) {
			/// (finalement, il garde celui qu'il porte)
			this.drop(lead);
			this.next();
			return;
		}
		this.release(lead.object);
		for (const act of this.acts) if (act !== lead && act.object.root === root) this.letGo(act);
		Object.assign(lead, paint(request), {
			request: { ...request, replaces, frees: [...frees, ...(request.frees ?? [])] },
			object: new WornObject(root, this.scene),
		});
	}

	private takeOff(request: DressingRequest) {
		const waiting = this.queue.find((one) => one.request.type === request.type)?.request;
		this.queue = this.queue.filter((one) => one.request !== waiting);
		const lead = this.lead && !this.lead.done && this.lead.request.type === request.type ? this.lead : null;
		/// Ce qu'on voit à cet emplacement : il n'a peut-être pas encore mis ce
		/// qu'on lui retire
		let seen = waiting ? waiting.replaces : request.mesh;
		if (lead) seen = lead.shown ? lead.request.mesh : lead.oldGone ? null : lead.request.replaces;
		const gone = [request.mesh, request.replaces, waiting?.mesh, seen];
		this.target = this.target.filter((name) => !gone.includes(name));
		if (lead) this.drop(lead);
		if (seen) this.vanish(seen, request);
		if (lead) this.next();
		this.refresh();
	}

	/// L'objet s'en va dans une bouffée de fumée
	private vanish(mesh: string, request: DressingRequest) {
		const root = this.roots.get(mesh);
		const gesture = dressingGesture(request.type);
		if (!root?.visible || !gesture) return;
		for (const act of this.acts) if (act.object.root === root) this.letGo(act);
		this.act({ ...request, mesh }, gesture, root).t = -(request.wait ?? 0);
	}

	/// Au suivant ; sinon, il retourne à l'attente
	private next() {
		const one = this.queue.shift();
		if (one) this.begin(one.request, Math.max(0, one.ready - this.clock));
		else this.stage?.perform(null, 1);
	}

	/// L'objet reprend sa place normale ; son effet peut finir sans lui
	private letGo(act: Act) {
		if (act.free) return;
		act.free = true;
		act.shown = true;
		this.release(act.object);
		this.leave(act);
		/// (un pantalon qu'il remontait repasse sous son haut)
		updateTorsoVisibility(this.scene);
	}

	/// L'objet qu'il remplace n'est plus là
	private leave(act: Act) {
		act.oldGone = true;
		if (act.old) this.release(act.old);
		act.old = null;
	}

	private drop(act: Act) {
		const { shown } = act;
		this.letGo(act);
		act.shown = shown;
		this.acts = this.acts.filter((other) => other !== act);
		if (this.lead === act) this.lead = null;
		if (this.acts.length) return;
		/// (plus d'effet : aucune particule ne reste à l'image)
		this.sparks.begin(1);
		this.sparks.end();
	}

	private release(object: WornObject) {
		object.release();
		for (const material of object.spent) this.garbage.push({ material, at: this.clock });
		object.spent.length = 0;
	}

	private sweep(now: number) {
		this.garbage = this.garbage.filter(({ material, at }) => {
			if (now - at < SPENT_AFTER) return true;
			material.dispose();
			return false;
		});
	}

	/// Prévient la page quand il a fini de s'habiller
	private tell(worn = this.target) {
		const { lead, queue } = this;
		const busy = queue.length > 0 || (lead !== null && lead.t < lead.gesture.setAt);
		const over = this.busy && !busy;
		this.busy = busy;
		if (over) this.stage?.onDressed?.(worn);
	}

	/* ---------- Ce qu'on voit sur lui ---------- */

	/// Sa tenue, sans ce qu'il n'a pas encore enfilé, et avec ce qui attend d'être remplacé
	private outfit() {
		const names = new Set(this.target);
		const hold = ({ mesh, replaces, frees = [] }: DressingRequest, gone = false) => {
			names.delete(mesh ?? "");
			if (replaces && !gone) names.add(replaces);
			for (const name of frees) names.add(name);
		};
		for (const { request } of [...this.queue].reverse()) hold(request);
		for (const act of this.acts) {
			if (act.shown) continue;
			if (act.request.kind === "on") hold(act.request, act.oldGone);
			else {
				/// (retrait refusé : l'objet rendu attend que celui-ci soit parti)
				names.delete(act.request.replaces ?? "");
				names.add(act.object.root.name);
			}
		}
		return [...names].sort();
	}

	private refresh() {
		const names = this.outfit();
		const key = names.join("\n");
		if (key === this.dressed) return;
		this.dressed = key;
		this.worn = names;
		applyEquippedAccessories(this.scene, names);
	}

	/* ---------- À chaque image ---------- */

	update(delta: number, action: THREE.AnimationAction | null, camera: THREE.Camera) {
		const dt = Math.min(delta, 0.1);
		this.clock += dt;
		if (this.garbage.length) this.sweep(this.clock);
		if (!this.acts.length) return;

		/// Le groupe se cale sur Milo : on y travaille dans son repère
		const { scene, group } = this;
		group.position.copy(scene.position);
		group.quaternion.copy(scene.quaternion);
		group.scale.copy(scene.scale);
		scene.updateMatrixWorld();
		group.updateMatrixWorld();
		tmpM.copy(scene.matrixWorld).invert();
		const eye = camera.getWorldPosition(this.eye).applyMatrix4(tmpM);

		/// L'heure de chacun, puis ce qui apparaît ou s'en va…
		for (const act of this.acts) {
			if (act === this.lead) this.follow(act, dt, action);
			else act.t += dt;
			this.advance(act);
		}
		if (this.lead && !this.lead.done && this.lead.t >= this.lead.gesture.freeAt) {
			this.lead.done = true;
			if (this.queue.length) this.next();
		}
		for (const act of [...this.acts]) if (act.t >= this.endOf(act)) this.drop(act);
		this.refresh();

		/// … puis la place des objets, et les particules
		this.sparks.begin(group.matrixWorld.getMaxScaleOnAxis());
		for (const act of this.acts) {
			if (act.request.kind === "on") {
				if (!act.free) this.carry(act, camera);
				this.toCamera.subVectors(eye, act.object.center).normalize();
				this.draw(act, act.t);
			} else {
				if (!act.shown) this.shrink(act.object, act.t / OFF_TIME);
				this.toCamera.subVectors(eye, act.object.center).normalize();
				this.drawOff(act, act.t);
			}
		}
		this.sparks.end();
		this.tell();
	}

	private endOf({ request, gesture, loose, cutAt }: Act) {
		if (request.kind === "off") return OFF_END;
		const end = gesture.setAt + AFTER;
		if (request.type !== "cosmetic_shoes" || loose || cutAt < Infinity) return end;
		return Math.max(end, SHOES_TAPS[SHOES_TAPS.length - 1].at + 0.6);
	}

	/// L'objet remplacé s'en va, le nouveau apparaît ; ou l'objet retiré disparaît
	private advance(act: Act) {
		const { gesture, t } = act;
		if (act.free) return;
		if (act.request.kind === "off") {
			if (t >= OFF_TIME) this.letGo(act);
			return;
		}
		if (!act.oldGone && t >= gesture.leaveAt) this.leave(act);
		if (t >= gesture.showAt) act.shown = true;
	}

	/// L'objet qu'il enfile, et celui qu'il remplace, à leur place du moment
	private carry(act: Act, camera: THREE.Camera) {
		const { gesture, object, old, t } = act;
		if (old && gesture.leaveAt < gesture.showAt) this.shrink(old, 1 - (gesture.leaveAt - t) / 0.16);
		if (act.request.type === "cosmetic_hat" && !act.shown) this.hatDrop = this.roomAbove(object, camera);
		if (t > gesture.gather[0] - 0.05) this.pose(act, Math.max(t, gesture.showAt));
	}

	/// D'où le chapeau peut tomber sans dépasser du haut de l'image
	private roomAbove(object: WornObject, camera: THREE.Camera) {
		object.place(null, null);
		object.measure();
		const height = (y: number) => this.p.set(object.center.x, y, object.center.z).applyMatrix4(this.scene.matrixWorld).project(camera).y;
		const top = height(object.high);
		const room = (0.95 - top) / (height(object.high + 1) - top) - 0.24;
		return Math.min(HAT_DROP, Math.max(0.3, room));
	}

	/// Le temps de l'effet est celui du geste
	private follow(act: Act, dt: number, action: THREE.AnimationAction | null) {
		if (!act.begun) {
			act.delay -= dt;
			if (act.delay > 0) return;
			act.begun = true;
			this.stage?.perform(act.gesture.clip, dressingPace(this.queue.length));
			return;
		}
		const playing = action?.getClip().name === act.gesture.clip;
		if (playing && action && !act.loose) {
			act.followed = true;
			act.t = Math.max(act.t, action.time);
			/// D'autres attendent : il se dépêche
			if (this.stage) action.timeScale = THREE.MathUtils.damp(action.timeScale, dressingPace(this.queue.length), 9, dt);
			return;
		}
		act.waited += dt;
		act.t += act.followed || act.loose ? dt : 0;
		/// Geste coupé avant que l'objet soit en place, ou qui ne vient pas
		if (!act.loose && (act.followed ? act.t < act.gesture.setAt : act.waited > MAX_WAIT)) {
			act.loose = true;
			const now = act.t;
			act.gesture = { ...act.gesture, leaveAt: now, gather: [now, now], showAt: now, setAt: now, freeAt: now };
		}
	}

	/* ---------- La place de l'objet ---------- */

	/// Il rapetisse jusqu'à disparaître (u : 0 → 1)
	private shrink(object: WornObject, u: number) {
		if (u <= 0) return;
		object.place(null, null);
		object.measure();
		const s = u < 0.3 ? 1 + 0.1 * Math.sin((Math.PI * u) / 0.3) : Math.max(0.001, 1 - ((u - 0.3) / 0.7) ** 2);
		object.place(null, around(object.center, this.move.set(0, 0.25 * u * u, 0), 0, this.scale.setScalar(s), this.m));
	}

	private pose(act: Act, t: number) {
		const { object, gesture } = act;
		const { scale, move, pivot, m } = this;
		const since = t - gesture.showAt;
		const type = act.loose ? null : act.request.type;
		object.place(null, null);
		object.measure();
		pivot.copy(object.center);
		move.set(0, 0, 0);
		let roll = 0;

		switch (type) {
			case "cosmetic_hat": {
				pivot.y = object.low;
				if (t < gesture.setAt) {
					/// il apparaît au-dessus de lui, hésite, et tombe
					const fall = clamp01((t - gesture.setAt + HAT_FALL) / HAT_FALL);
					move.y = this.hatDrop * (1 - fall * fall) + 0.12 * Math.sin(Math.PI * clamp01(since / (gesture.setAt - HAT_FALL - gesture.showAt)));
					roll = 0.2 * Math.sin(since * 9) * (1 - fall);
					scale.setScalar(Math.max(0.001, settle(since, 0, 15, 15)));
				} else {
					const x = t - gesture.setAt;
					const squash = Math.exp(-7.5 * x) * Math.cos(21 * x);
					scale.set(1 + 0.13 * squash, 1 - 0.24 * squash, 1 + 0.13 * squash);
				}
				break;
			}
			case "cosmetic_glasses": {
				if (t < gesture.setAt) {
					/// entre ses mains, jusqu'à son nez
					const [up, forward, tilt, size] = readTrack(GLASSES_HELD, t, this.track);
					const grow = Math.max(0.001, size * settle(since, 0, 14, 19));
					const [x, y, z] = GLASSES_PINCH;
					m.makeTranslation(x, y + up, z + forward).multiply(tmpM.makeRotationX(tilt)).multiply(tmpM.makeScale(grow, grow, grow)).multiply(tmpM.makeTranslation(-x, -y, -z));
					object.place(null, null, m);
					object.measure();
					this.shine(act, t);
					return;
				}
				const x = t - gesture.setAt;
				scale.setScalar(1 + 0.12 * Math.exp(-8 * x) * Math.sin(20 * x));
				break;
			}
			case "cosmetic_tie":
				pivot.y = object.high - Math.min(0.35, (object.high - object.low) / 2);
				roll = tieSway(t);
				move.x = -0.23 * roll;
				/// (il serre le nœud juste avant de le lâcher)
				scale.setScalar(Math.max(0.001, settle(since, 0, 10, 15)) * (1 - 0.09 * window01(t, 33 / 24, 36 / 24, 38 / 24, 41 / 24)));
				break;
			case "cosmetic_shirt":
				/// (plus grand que lui, puis à sa taille : rien ne dépasse)
				scale.setScalar(settle(since, 1.17, 8, 15));
				break;
			case "cosmetic_pant": {
				const [pulled] = readTrack(PANTS_PULLED, t, this.track);
				/// Ample tant qu'il le remonte : il passe par-dessus le haut au lieu de
				/// le traverser. En place, il s'ajuste et le haut retombe dessus.
				/// (sous un manteau long, il reste dessous)
				const under = this.worn.some((name) => LONG_TOPS.has(name));
				const loose = under ? 0 : 1 - smooth((t - gesture.setAt + 0.02) / 0.1);
				const wide = 1 + 0.13 * loose + 0.16 * Math.exp(-9 * since);
				object.tuck(1 - loose);
				const { min, max } = object.box;
				object.place(around(pivot.set((min.x + max.x) / 2, min.y, (min.z + max.z) / 2), move, 0, scale.set(wide, pulled, wide), m), null);
				object.measure();
				this.shine(act, t);
				return;
			}
			case "cosmetic_shoes": {
				/// (en hauteur et en profondeur seulement : chaque chaussure reste à son pied)
				const { min, max } = object.box;
				const land = Math.max(0, t - SHOES_LANDING);
				const squash = land > 0 ? Math.exp(-9 * land) * Math.cos(24 * land) : 0;
				const size = Math.max(0.001, settle(since, 0.45, 10, 17));
				object.place(around(pivot.set(0, min.y + (max.y - min.y) * 0.25, (min.z + max.z) / 2), move, 0, scale.set(1, size * (1 - 0.16 * squash), size * (1 + 0.05 * squash)), m), null);
				object.measure();
				this.shine(act, t);
				return;
			}
			default:
				scale.setScalar(Math.max(0.001, settle(since, act.request.type === "cosmetic_shirt" || act.request.type === "cosmetic_pant" ? 1.17 : 0, 9, 15)));
				roll = 0.22 * Math.exp(-5 * since) * Math.sin(17 * since);
		}
		object.place(null, around(pivot, move, roll, scale, m));
		object.measure();
		this.shine(act, t);
	}

	/// L'objet s'illumine quand il apparaît, et quand il est en place
	private shine(act: Act, t: number) {
		const flash = (when: number, amount: number, life: number) => (t < when || t > when + life ? 0 : amount * (1 - (t - when) / life) ** 2);
		const { showAt, setAt } = act.gesture;
		act.object.light(act.shown ? Math.max(flash(showAt, 1.1, 0.45), flash(setAt, 0.75, 0.6)) : 0, act.lit);
	}

	/* ---------- Les particules ---------- */

	/// Le point d'où part une gerbe : pris une fois, quand elle part
	private origin(act: Act, key: string, make: (out: THREE.Vector3) => THREE.Vector3) {
		let point = act.origins.get(key);
		if (!point) {
			point = make(new THREE.Vector3());
			act.origins.set(key, point);
		}
		return point;
	}

	private draw(act: Act, t: number) {
		const { gesture, object, style } = act;
		const { showAt, setAt } = gesture;
		const late = setAt - showAt > 0.2;
		const big = Math.max(1.1, object.radius);

		if (!act.loose) this.drawFloor(act, t);
		if (style.rays && t > setAt) {
			const x = t - setAt;
			const alpha = style.rays * window01(x, -0.01, 0.16, 0.7, 1.5);
			this.p.copy(object.center).addScaledVector(this.toCamera, -2.2);
			this.sparks.add(SPARK.rays, this.p, big * 5, big * 5, act.light, alpha, t * 0.5, 0.35);
			this.sparks.add(SPARK.rays, this.p, big * 3.6, big * 3.6, GOLD, alpha * 0.8, -t * 0.7, 0.35);
		}
		if (!act.loose) this.drawGather(act, t);
		if (late && !act.loose) this.drawFlash(act, t, showAt, big * 0.75, 0.7);
		this.drawFlash(act, t, setAt, big, 1);
		if (act.request.type === "cosmetic_pant" && !act.loose) this.drawPull(act, t);
		if (act.request.type === "cosmetic_shoes" && !act.loose) this.drawSteps(act, t);
		this.drawConfetti(act, t);
		this.drawBurst(act, t);
		this.drawGlints(act, t);
	}

	/// Une lueur ronde au sol, sous ses pieds
	private drawFloor(act: Act, t: number) {
		const { gather, setAt } = act.gesture;
		const alpha = window01(t, gather[0], gather[0] + 0.35, setAt + 0.25, setAt + 0.95);
		if (alpha <= 0) return;
		const pulse = 1 + 0.04 * Math.sin(t * 9);
		this.p.set(0, 0, 0.1);
		this.sparks.add(SPARK.glow, this.p, 6.4 * pulse, 1.9 * pulse, act.accent, 0.5 * alpha, 0, 0.25);
		this.sparks.add(SPARK.ring, this.p, 4.6 * pulse, 1.25 * pulse, act.light, 0.55 * alpha, 0, 0.5);
	}

	/// Les étoiles arrivent en spirale et se rassemblent sur l'objet
	private drawGather(act: Act, t: number) {
		const [from, to] = act.gesture.gather;
		if (t <= from || t >= to + 0.02) return;
		const { object } = act;
		const span = to - from;
		const count = Math.round(act.style.stars * 0.7);
		for (let i = 0; i < count; i += 1) {
			const start = from + hash(i, 1) * 0.35 * span;
			const end = to - hash(i, 2) * 0.12 * span;
			object.point(i * 5 + 1, this.q);
			for (let ghost = 3; ghost >= 0; ghost -= 1) {
				const u = (t - ghost * 0.032 - start) / (end - start);
				if (u <= 0 || u >= 1) continue;
				const near = smooth(u) ** 1.4;
				const angle = hash(i, 3) * TAU + 4.2 * smooth(u);
				const reach = object.radius * 0.6 + 1.5 + hash(i, 4);
				this.p
					.set(Math.cos(angle) * reach, (hash(i, 5) - 0.5) * 2.6, Math.sin(angle) * reach)
					.add(object.center)
					.lerp(this.q, near);
				if (ghost) this.sparks.add(SPARK.dot, this.p, 0.17 - ghost * 0.035, 0.17 - ghost * 0.035, act.light, 0.75 - ghost * 0.18, 0, 0.3);
				else {
					const size = (0.5 + 0.25 * hash(i, 6)) * Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.8)) ** 0.7;
					this.sparks.add(SPARK.star, this.p, size, size, this.hue(act, i), 1, t * 3 + i);
				}
			}
		}
	}

	private hue(act: Act, i: number) {
		const k = i % 4;
		return k === 0 ? act.accent : k === 2 ? act.light : GOLD;
	}

	/// Éclat et onde
	private drawFlash(act: Act, t: number, when: number, size: number, strength: number) {
		const x = t - when;
		if (x < 0 || x > 0.65) return;
		this.p.copy(act.object.center).addScaledVector(this.toCamera, 1.5);
		const f = x / 0.4;
		if (f < 1) {
			const s = size * (1 + 2.1 * easeOut(f));
			this.sparks.add(SPARK.glow, this.p, s * 1.5, s * 1.5, act.accent, 0.55 * strength * (1 - f) ** 1.5, 0, 0.45);
			this.sparks.add(SPARK.glow, this.p, s, s, WHITE, strength * (1 - f) ** 1.7, 0, 0.6);
		}
		const w = x / 0.6;
		if (w < 1) {
			const s = size * (0.7 + 2.9 * easeOut(w));
			this.sparks.add(SPARK.ring, this.p, s, s, act.light, 0.9 * strength * (1 - w) ** 1.6, 0, 0.35);
		}
	}

	/// La gerbe d'étoiles quand l'objet est en place
	private drawBurst(act: Act, t: number) {
		const x0 = t - act.gesture.setAt;
		if (x0 < 0 || x0 > 1.4) return;
		const from = this.origin(act, "gerbe", (out) => out.copy(act.object.center));
		const radius = Math.min(1.5, act.object.radius);
		for (let i = 0; i < act.style.stars; i += 1) {
			const x = x0 - hash(i, 10) * 0.07;
			const life = 0.75 + 0.5 * hash(i, 11);
			if (x <= 0 || x >= life) continue;
			const u = x / life;
			const angle = ((i + hash(i, 12) * 0.8) / act.style.stars) * TAU;
			const speed = 4.6 + 4.2 * hash(i, 13);
			/// (une sur cinq passe devant, en partant du bord de l'objet)
			const front = i % 5 === 2;
			const travel = radius * (front ? 1.15 : 0.8) + (speed * (1 - Math.exp(-3 * x))) / 3;
			this.p.set(
				from.x + Math.cos(angle) * travel,
				from.y + Math.sin(angle) * travel * 0.9 + 0.5 * x - 1.5 * x * x,
				front ? from.z + 1.2 : BEHIND,
			);
			const size = (0.5 + 0.5 * hash(i, 15)) * (u < 0.14 ? u / 0.14 : 1 - ((u - 0.14) / 0.86) ** 1.6);
			this.sparks.add(SPARK.star, this.p, size, size, this.hue(act, i), 1, (hash(i, 16) - 0.5) * 7 * x + hash(i, 17));
		}
	}

	/// Confettis aux couleurs de la rareté
	private drawConfetti(act: Act, t: number) {
		const x0 = t - act.gesture.setAt;
		if (x0 < 0 || x0 > AFTER || !act.style.confetti) return;
		const from = this.origin(act, "gerbe", (out) => out.copy(act.object.center));
		const colors = [act.accent, GOLD, act.light, ORANGE, WHITE];
		for (let i = 0; i < act.style.confetti; i += 1) {
			const life = 1.5 + 0.6 * hash(i, 21);
			if (x0 >= life) continue;
			const angle = hash(i, 22) * TAU;
			const rise = 0.35 + 0.65 * hash(i, 23);
			const speed = 5 + 5 * hash(i, 24);
			const travel = (speed * (1 - Math.exp(-1.9 * x0))) / 1.9;
			const side = Math.sqrt(1 - rise * rise * 0.8);
			this.p.set(
				from.x + Math.cos(angle) * side * travel + 0.16 * Math.sin(5 * x0 + i),
				from.y + rise * travel - 1.25 * x0 * x0,
				BEHIND + Math.sin(angle) * side * travel * 0.25,
			);
			const fade = clamp01((life - x0) / 0.35);
			const size = (0.17 + 0.1 * hash(i, 25)) * fade;
			/// (il tournoie : sa largeur apparente change)
			const flip = Math.abs(Math.cos((6 + 6 * hash(i, 26)) * x0 + i));
			this.sparks.add(SPARK.confetti, this.p, size * 1.5, size * (0.18 + 0.82 * flip), colors[i % colors.length], 1, hash(i, 27) * TAU + 3 * x0 * (hash(i, 28) - 0.5));
		}
	}

	/// Des reflets qui s'allument sur l'objet, un grand d'abord
	private drawGlints(act: Act, t: number) {
		const x0 = t - act.gesture.setAt - 0.16;
		if (x0 < 0 || act.free) return;
		const { object } = act;
		if (!act.glints.length) {
			/// les points qui font face à la caméra, le plus haut à droite en premier
			const facing = Array.from({ length: object.sampleCount }, (_, i) => {
				object.point(i, this.p).sub(object.center);
				return { i, front: this.p.dot(this.toCamera), corner: this.p.x * 0.7 + this.p.y };
			})
				.sort((a, b) => b.front - a.front)
				.slice(0, Math.ceil(object.sampleCount / 2));
			facing.sort((a, b) => b.corner - a.corner);
			const first = facing.shift();
			act.glints = [first, ...facing.sort((a, b) => hash(a.i, 31) - hash(b.i, 31))].filter((f) => f !== undefined).map((f) => f.i);
		}
		const n = Math.min(act.style.glints, act.glints.length);
		for (let k = 0; k < n; k += 1) {
			const x = (x0 - k * 0.17 - (k ? 0.12 : 0)) / (k ? 0.42 : 0.6);
			if (x <= 0 || x >= 1) continue;
			object.point(act.glints[k], this.p).addScaledVector(this.toCamera, 0.35);
			const size = (k ? 0.7 + 0.35 * hash(k, 32) : 1.3) * Math.sin(Math.PI * x) ** 0.8;
			this.sparks.add(SPARK.glow, this.p, size * 0.9, size * 0.9, act.light, 0.5 * Math.sin(Math.PI * x), 0, 0.6);
			this.sparks.add(SPARK.star, this.p, size, size, k % 2 ? act.light : GOLD, 1, 0.35 * x - 0.1);
		}
	}

	/// Le pantalon remonte : des étincelles s'échappent de la ceinture
	private drawPull(act: Act, t: number) {
		const first = act.gesture.showAt + 0.06;
		const step = 0.05;
		const last = Math.min(Math.floor((t - first) / step), Math.floor((act.gesture.setAt - first) / step));
		const { object } = act;
		for (let j = Math.max(0, Math.floor((t - 0.5 - first) / step)); j <= last; j += 1) {
			const x = t - first - j * step;
			if (x < 0 || x >= 0.5) continue;
			const side = j % 2 ? 1 : -1;
			const from = this.origin(act, `ceinture${j}`, (out) =>
				out.set(object.center.x + side * (0.85 + 0.35 * hash(j, 41)), object.high - 0.2 - 0.3 * hash(j, 42), object.center.z + 0.5 + 0.6 * hash(j, 43)),
			);
			const u = x / 0.5;
			this.p.set(from.x + side * (0.2 + 0.9 * hash(j, 44)) * easeOut(u), from.y + 0.35 * u - 0.9 * u * u, from.z + 0.3 * u);
			const size = (0.34 + 0.24 * hash(j, 45)) * Math.sin(Math.PI * Math.min(1, 0.15 + 0.85 * u));
			this.sparks.add(SPARK.star, this.p, size, size, this.hue(act, j), 1, j + 4 * x);
		}
	}

	/// Les chaussures : poussière à la réception, puis « tac tac » des talons
	private drawSteps(act: Act, t: number) {
		const x = t - SHOES_LANDING;
		if (x > 0 && x < 0.7) {
			this.drawDust(x, 1);
			const w = easeOut(x / 0.5);
			this.p.set(0, 0.02, 0.5);
			this.sparks.add(SPARK.ring, this.p, 2.4 + 3.6 * w, 0.62 + 0.95 * w, act.light, 0.9 * (1 - clamp01(x / 0.5)) ** 1.4, 0, 0.3);
		}
		SHOES_TAPS.forEach((tap, k) => {
			const y = t - tap.at;
			/// (il ne tape plus du pied s'il est passé à l'objet suivant)
			if (y <= 0 || y >= 0.45 || tap.at > act.cutAt) return;
			const u = y / 0.45;
			this.q.set(tap.side * 1.12, 0.04, 0.55);
			this.sparks.add(SPARK.ring, this.q, 0.5 + 1.5 * easeOut(u), 0.15 + 0.42 * easeOut(u), act.light, 0.85 * (1 - u) ** 1.3, 0, 0.3);
			for (let i = 0; i < 5; i += 1) {
				const angle = Math.PI * (0.12 + 0.19 * i) + 0.1 * hash(i + k * 7, 51);
				const travel = (0.35 + 0.85 * easeOut(u)) * (0.8 + 0.4 * hash(i + k * 7, 52));
				this.p.set(this.q.x + Math.cos(angle) * travel, this.q.y + Math.sin(angle) * travel * 0.85, this.q.z + 0.5);
				const size = (0.3 + 0.2 * hash(i + k * 7, 53)) * (1 - u ** 1.8);
				this.sparks.add(SPARK.star, this.p, size, size, this.hue(act, i + k), 1, angle + 2 * u);
			}
		});
	}

	private drawDust(x: number, strength: number) {
		const u = x / 0.7;
		for (let i = 0; i < 12; i += 1) {
			const angle = ((i + hash(i, 61) * 0.6) / 12) * TAU;
			const out = 0.9 + (1.1 + 0.7 * hash(i, 62)) * easeOut(u);
			this.p.set(Math.cos(angle) * out * 1.25, 0.16 + 0.35 * u * hash(i, 63), 0.45 + Math.sin(angle) * out * 0.7);
			const size = strength * (0.55 + 0.35 * hash(i, 64)) * (0.55 + 0.9 * easeOut(u));
			this.sparks.add(SPARK.puff, this.p, size, size, SMOKE, 0.85 * Math.min(1, u / 0.08) * (1 - smooth((u - 0.25) / 0.75)), (hash(i, 65) - 0.5) * 2 * u);
		}
	}

	/// Retiré : une bouffée de fumée et quelques étoiles
	private drawOff(act: Act, t: number) {
		if (t < 0.1) return;
		const { center, radius } = act.object;
		const from = this.origin(act, "fumee", (out) => out.copy(center));
		const reach = Math.min(1.5, radius);
		for (let i = 0; i < 11; i += 1) {
			const u = (t - 0.14 - 0.07 * hash(i, 71)) / 0.75;
			if (u <= 0 || u >= 1) continue;
			const angle = ((i + hash(i, 72) * 0.7) / 11) * TAU;
			const out = reach * (0.25 + 0.75 * easeOut(u));
			this.p.set(from.x + Math.cos(angle) * out, from.y + Math.sin(angle) * out * 0.7 + 0.5 * u, from.z + 0.9 + 0.4 * hash(i, 73));
			const size = (0.75 + 0.45 * hash(i, 74)) * Math.max(0.75, reach * 0.9) * (0.45 + 0.75 * easeOut(u));
			this.sparks.add(SPARK.puff, this.p, size, size, SMOKE, 0.88 * Math.min(1, u / 0.12) * (1 - smooth((u - 0.25) / 0.75)), (hash(i, 75) - 0.5) * 2.4 * u);
		}
		for (let i = 0; i < 6; i += 1) {
			const u = (t - 0.18 - 0.05 * hash(i, 76)) / 0.6;
			if (u <= 0 || u >= 1) continue;
			const angle = ((i + 0.5 * hash(i, 77)) / 6) * TAU;
			const out = reach * (0.5 + 0.9 * easeOut(u));
			this.p.set(from.x + Math.cos(angle) * out, from.y + Math.sin(angle) * out * 0.8 - 0.7 * u * u, from.z + 1.4);
			const size = (0.3 + 0.2 * hash(i, 78)) * (1 - u ** 1.6);
			this.sparks.add(SPARK.star, this.p, size, size, this.hue(act, i), 1, angle + 3 * u);
		}
	}
}
