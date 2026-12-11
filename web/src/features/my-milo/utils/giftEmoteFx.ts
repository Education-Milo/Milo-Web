import * as THREE from "three";
import { GIFT_EMOTE } from "@features/my-milo/utils/emotes";

/// Effets de l'émote « OpenGift », calés sur le temps du clip (secondes) :
///  - le cadeau apparaît : quelques étincelles autour de lui ;
///  - POP (le couvercle saute) : éclair, onde lumineuse, gerbe d'étincelles et
///    pluie de confettis rouges, verts, dorés et blancs ;
///  - le sapin brille : halo et rayons qui tournent autour de son étoile,
///    étoiles qui scintillent autour de lui, poussière dorée qui en tombe ;
///  - le cadeau disparaît : petit « pouf » d'étincelles.
/// Tout se calcule à partir du temps : rejoué, bouclé ou repris en cours de
/// route, l'effet est toujours le même. Positions dans le repère du modèle
/// (unités du .glb, Y en haut) : le groupe se cale sur le Milo qu'il décore.

/// Repères de l'émote, dans le repère du modèle
export interface GiftAnchors {
	/// centre du haut de la boîte (d'où jaillit le sapin)
	boxTop: THREE.Vector3;
	boxCenter: THREE.Vector3;
	/// étoile au sommet du sapin
	star: THREE.Vector3;
	/// pied du sapin (au ras de la boîte)
	treeBase: THREE.Vector3;
	/// direction de la caméra (unitaire) : les halos s'avancent vers elle
	toCamera: THREE.Vector3;
}

const sec = (frame: number) => frame / GIFT_EMOTE.fps;
const T_APPEAR = sec(GIFT_EMOTE.appear);
const T_POP = sec(GIFT_EMOTE.pop);
const T_LIT = sec(GIFT_EMOTE.treeLit);
const T_VANISH = sec(GIFT_EMOTE.vanish);

const GOLD = "#FFD24D";
const WHITE = "#FFF7E0";
const RED = "#FF4D57";
const GREEN = "#5CD67A";
const CONFETTI_COLORS = ["#E8323A", "#2FA34E", "#F4B632", "#FFFFFF", "#E8323A", "#F4B632"];

/// Pseudo-hasard reproductible : l'effet est le même à chaque fois
const hash = (i: number, k: number) => {
	const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
	return x - Math.floor(x);
};
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - clamp01(x)) ** 3;
/// 0 → 1 → 0 entre a et d (montée a-b, descente c-d)
const window01 = (t: number, a: number, b: number, c: number, d: number) =>
	t <= a || t >= d ? 0 : t < b ? (t - a) / (b - a) : t <= c ? 1 : 1 - (t - c) / (d - c);

/* ---------- Textures dessinées une fois ---------- */

let textures: Record<"glow" | "spark" | "rays" | "ring", THREE.Texture> | null = null;

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void) {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = size;
	const ctx = canvas.getContext("2d");
	if (ctx) draw(ctx, size);
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	return texture;
}

function getTextures() {
	if (textures) return textures;
	textures = {
		/// halo doux
		glow: canvasTexture(128, (ctx, s) => {
			const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
			g.addColorStop(0, "rgba(255,255,255,1)");
			g.addColorStop(0.25, "rgba(255,255,255,0.55)");
			g.addColorStop(1, "rgba(255,255,255,0)");
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, s, s);
		}),
		/// étincelle : une croix fine à quatre branches sur un petit halo
		spark: canvasTexture(128, (ctx, s) => {
			const c = s / 2;
			const g = ctx.createRadialGradient(c, c, 0, c, c, c * 0.5);
			g.addColorStop(0, "rgba(255,255,255,0.9)");
			g.addColorStop(1, "rgba(255,255,255,0)");
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, s, s);
			ctx.fillStyle = "#ffffff";
			for (const [w, l] of [
				[0.09, 0.5],
				[0.05, 0.3],
			]) {
				const rot = l === 0.5 ? 0 : Math.PI / 4;
				ctx.save();
				ctx.translate(c, c);
				ctx.rotate(rot);
				for (let k = 0; k < 4; k += 1) {
					ctx.rotate(Math.PI / 2);
					ctx.beginPath();
					ctx.moveTo(0, -s * w);
					ctx.quadraticCurveTo(s * w * 0.15, 0, s * l, 0);
					ctx.quadraticCurveTo(s * w * 0.15, 0, 0, s * w);
					ctx.closePath();
					ctx.fill();
				}
				ctx.restore();
			}
		}),
		/// rayons de lumière (ils tournent derrière l'étoile)
		rays: canvasTexture(256, (ctx, s) => {
			const c = s / 2;
			const n = 12;
			for (let k = 0; k < n; k += 1) {
				const a = (k / n) * Math.PI * 2;
				const spread = k % 2 === 0 ? 0.11 : 0.06;
				const g = ctx.createRadialGradient(c, c, 0, c, c, c);
				g.addColorStop(0, "rgba(255,255,255,0.85)");
				g.addColorStop(1, "rgba(255,255,255,0)");
				ctx.fillStyle = g;
				ctx.beginPath();
				ctx.moveTo(c, c);
				ctx.arc(c, c, c, a - spread, a + spread);
				ctx.closePath();
				ctx.fill();
			}
		}),
		/// onde : un anneau lumineux
		ring: canvasTexture(128, (ctx, s) => {
			const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
			g.addColorStop(0, "rgba(255,255,255,0)");
			g.addColorStop(0.62, "rgba(255,255,255,0)");
			g.addColorStop(0.82, "rgba(255,255,255,1)");
			g.addColorStop(1, "rgba(255,255,255,0)");
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, s, s);
		}),
	};
	return textures;
}

/* ---------- Particules ---------- */

type Anchor = "boxTop" | "boxCenter" | "star" | "treeBase";

interface Burst {
	kind: "burst";
	t0: number;
	life: number;
	anchor: Anchor;
	dir: THREE.Vector3;
	speed: number;
	drag: number;
	gravity: number;
	size: number;
}
interface Twinkle {
	kind: "twinkle";
	period: number;
	phase: number;
	size: number;
	seed: number;
}
interface Dust {
	kind: "dust";
	period: number;
	phase: number;
	size: number;
	seed: number;
}
type Particle = (Burst | Twinkle | Dust) & {
	sprite: THREE.Sprite;
	material: THREE.SpriteMaterial;
	spin: number;
};

interface Confetto {
	dir: THREE.Vector3;
	speed: number;
	axis: THREE.Vector3;
	spin: number;
	phase: number;
	life: number;
	size: number;
}

const randomDir = (i: number, k: number, up: number) => {
	/// direction au hasard, d'autant plus vers le haut que `up` est grand
	const a = hash(i, k) * Math.PI * 2;
	const y = up + (1 - up) * (hash(i, k + 1) * 2 - 1);
	const r = Math.sqrt(Math.max(0, 1 - y * y));
	return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize();
};

const makeSprite = (map: THREE.Texture, color: string) => {
	const material = new THREE.SpriteMaterial({
		map,
		color,
		transparent: true,
		opacity: 0,
		depthWrite: false,
		blending: THREE.AdditiveBlending,
	});
	const sprite = new THREE.Sprite(material);
	sprite.visible = false;
	return { sprite, material };
};

export class GiftEmoteFx {
	readonly group = new THREE.Group();
	private readonly particles: Particle[] = [];
	/// Point de départ de chaque gerbe, pris quand elle part (elle ne suit
	/// pas le cadeau ensuite)
	private readonly origins = new Map<number, THREE.Vector3>();
	private readonly flash: ReturnType<typeof makeSprite>;
	private readonly wave: ReturnType<typeof makeSprite>;
	private readonly halo: ReturnType<typeof makeSprite>;
	private readonly rays: ReturnType<typeof makeSprite>;
	private readonly poof: ReturnType<typeof makeSprite>;
	private readonly confetti: THREE.InstancedMesh | null = null;
	private readonly confettiDefs: Confetto[] = [];
	private confettiOrigin: THREE.Vector3 | null = null;
	private lastT = -1;
	private readonly tmp = new THREE.Vector3();
	private readonly tmpQ = new THREE.Quaternion();
	private readonly tmpM = new THREE.Matrix4();
	private readonly tmpS = new THREE.Vector3();

	/// `calm` (mouvements réduits) : ni confettis ni scintillements, juste la lumière
	constructor(calm = false) {
		this.group.name = "fx_cadeau";
		this.group.visible = false;
		const tex = getTextures();

		this.halo = makeSprite(tex.glow, GOLD);
		this.rays = makeSprite(tex.rays, "#FFE7A0");
		this.flash = makeSprite(tex.glow, WHITE);
		this.wave = makeSprite(tex.ring, GOLD);
		this.poof = makeSprite(tex.glow, WHITE);
		for (const s of [this.rays, this.halo, this.flash, this.wave, this.poof]) this.group.add(s.sprite);

		let id = 0;
		const add = (p: Burst | Twinkle | Dust, color: string, spin: number) => {
			const { sprite, material } = makeSprite(tex.spark, color);
			this.group.add(sprite);
			this.particles.push({ ...p, sprite, material, spin });
			id += 1;
		};
		const burst = (count: number, t0: number, anchor: Anchor, up: number, speed: [number, number], life: [number, number], size: [number, number], gravity: number, colors: string[]) => {
			for (let i = 0; i < count; i += 1) {
				const k = id * 7;
				add(
					{
						kind: "burst",
						t0: t0 + hash(id, 3) * 0.06,
						life: life[0] + (life[1] - life[0]) * hash(id, 4),
						anchor,
						dir: randomDir(id, k, up),
						speed: speed[0] + (speed[1] - speed[0]) * hash(id, 5),
						drag: 2.4,
						gravity,
						size: size[0] + (size[1] - size[0]) * hash(id, 6),
					},
					colors[i % colors.length],
					(hash(id, 8) - 0.5) * 6,
				);
			}
		};
		// le cadeau apparaît
		burst(calm ? 0 : 10, T_APPEAR, "boxCenter", 0, [1.4, 2.4], [0.45, 0.6], [0.28, 0.4], 0, [GOLD, WHITE]);
		// POP : gerbe vers le haut
		burst(calm ? 6 : 26, T_POP, "boxTop", 0.45, [3.5, 6.5], [0.75, 1.15], [0.32, 0.55], -3.2, [GOLD, WHITE, GOLD, GREEN, RED]);
		// il disparaît : pouf
		burst(calm ? 0 : 16, T_VANISH + 0.08, "boxCenter", 0.1, [1.6, 3], [0.45, 0.6], [0.3, 0.42], 0, [WHITE, GOLD]);
		if (!calm) {
			for (let i = 0; i < 14; i += 1) {
				add({ kind: "twinkle", period: 0.9 + hash(i, 11) * 0.7, phase: hash(i, 12), size: 0.22 + hash(i, 13) * 0.16, seed: i }, i % 3 === 0 ? WHITE : GOLD, 0);
			}
			for (let i = 0; i < 16; i += 1) {
				add({ kind: "dust", period: 1.3 + hash(i, 21) * 0.5, phase: hash(i, 22), size: 0.12 + hash(i, 23) * 0.08, seed: i }, i % 2 ? GOLD : WHITE, 0);
			}
			// confettis : petits rectangles colorés qui tournoient en retombant
			const count = 56;
			const geometry = new THREE.PlaneGeometry(1, 0.55);
			const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
			this.confetti = new THREE.InstancedMesh(geometry, material, count);
			this.confetti.frustumCulled = false;
			const color = new THREE.Color();
			for (let i = 0; i < count; i += 1) {
				this.confettiDefs.push({
					dir: randomDir(i + 200, 31, 0.55),
					speed: 5 + hash(i, 32) * 4,
					axis: randomDir(i + 400, 33, 0),
					spin: 7 + hash(i, 34) * 9,
					phase: hash(i, 35) * Math.PI * 2,
					life: 1.9 + hash(i, 36) * 0.7,
					size: 0.12 + hash(i, 37) * 0.06,
				});
				this.confetti.setColorAt(i, color.set(CONFETTI_COLORS[i % CONFETTI_COLORS.length]));
				this.confetti.setMatrixAt(i, this.tmpM.makeScale(0, 0, 0));
			}
			this.group.add(this.confetti);
		}
	}

	hide() {
		this.group.visible = false;
		this.lastT = -1;
	}

	update(t: number, a: GiftAnchors) {
		this.group.visible = true;
		/// rejouée depuis le début (ou bouclée) : les gerbes repartent du cadeau
		if (t < this.lastT - 0.05) {
			this.origins.clear();
			this.confettiOrigin = null;
		}
		this.lastT = t;

		const lit = window01(t, T_LIT - 0.25, T_LIT + 0.2, T_VANISH - 0.1, T_VANISH + 0.25);
		const pulse = 0.82 + 0.18 * Math.sin(t * 7);
		const forward = (from: THREE.Vector3, d: number) => this.tmp.copy(from).addScaledVector(a.toCamera, d);

		// halo et rayons de l'étoile
		this.placeSprite(this.halo, forward(a.star, 0.25), 1.35 * pulse * (0.6 + 0.4 * lit), 0.9 * lit);
		this.placeSprite(this.rays, forward(a.star, 0.15), 2.1 * (0.85 + 0.15 * pulse), 0.45 * lit);
		this.rays.material.rotation = t * 0.6;
		// éclair et onde du pop
		const p = (t - T_POP) / 0.3;
		this.placeSprite(this.flash, forward(a.boxTop, 0.4), 0.6 + 3.2 * easeOut(p), p >= 0 && p < 1 ? 0.95 * (1 - p) ** 1.5 : 0);
		const w = (t - T_POP) / 0.6;
		this.placeSprite(this.wave, forward(a.boxTop, 0.3), 0.5 + 3.6 * easeOut(w), w >= 0 && w < 1 ? 0.85 * (1 - w) ** 2 : 0);
		// petit éclat quand il disparaît
		const v = (t - T_VANISH - 0.08) / 0.3;
		this.placeSprite(this.poof, forward(a.boxCenter, 0.4), 0.4 + 2 * easeOut(v), v >= 0 && v < 1 ? 0.8 * (1 - v) ** 1.5 : 0);

		const height = Math.max(0.01, a.star.distanceTo(a.treeBase));
		this.particles.forEach((particle, index) => {
			const { sprite, material } = particle;
			if (particle.kind === "burst") {
				const age = t - particle.t0;
				if (age < 0 || age > particle.life) {
					sprite.visible = false;
					if (age < 0) this.origins.delete(index);
					return;
				}
				let origin = this.origins.get(index);
				if (!origin) {
					origin = a[particle.anchor].clone();
					this.origins.set(index, origin);
				}
				const travel = (particle.speed * (1 - Math.exp(-particle.drag * age))) / particle.drag;
				sprite.position.copy(origin).addScaledVector(particle.dir, travel);
				sprite.position.y += 0.5 * particle.gravity * age * age;
				const u = age / particle.life;
				const s = particle.size * (u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85);
				sprite.scale.setScalar(Math.max(0.001, s));
				material.opacity = 1 - u * u;
				material.rotation = particle.spin * age;
				sprite.visible = true;
				return;
			}
			if (lit <= 0) {
				sprite.visible = false;
				return;
			}
			const cycle = (t - T_LIT) / particle.period + particle.phase;
			const k = Math.floor(cycle);
			const c = cycle - k;
			if (particle.kind === "twinkle") {
				/// une étoile s'allume quelque part autour du sapin, puis une autre
				const h = 0.08 + 0.9 * hash(particle.seed, k * 3 + 1);
				const ang = hash(particle.seed, k * 3 + 2) * Math.PI * 2;
				const r = (1 - h) * height * 0.42 + 0.18;
				sprite.position.set(Math.cos(ang) * r, h * height, Math.sin(ang) * r).add(a.treeBase);
				const glow = Math.sin(Math.PI * c) ** 2;
				sprite.scale.setScalar(particle.size * (0.4 + 0.6 * glow));
				material.opacity = glow * lit;
				material.rotation = c * 1.5;
			} else {
				/// poussière dorée qui tombe de l'étoile en tournoyant
				const ang = hash(particle.seed, k * 5 + 1) * Math.PI * 2 + c * 2.5;
				const r = 0.12 + c * (0.25 + 0.35 * hash(particle.seed, k * 5 + 2));
				sprite.position.set(Math.cos(ang) * r, -c * height * 0.95, Math.sin(ang) * r).add(a.star);
				sprite.scale.setScalar(particle.size);
				material.opacity = Math.sin(Math.PI * c) * lit;
			}
			sprite.visible = material.opacity > 0.01;
		});

		// confettis
		const confetti = this.confetti;
		if (confetti) {
			const age = t - T_POP;
			if (age < 0) this.confettiOrigin = null;
			else if (!this.confettiOrigin) this.confettiOrigin = a.boxTop.clone();
			const origin = this.confettiOrigin;
			this.confettiDefs.forEach((d, i) => {
				if (!origin || age > d.life) {
					confetti.setMatrixAt(i, this.tmpM.makeScale(0, 0, 0));
					return;
				}
				const drag = 1.6;
				const travel = (d.speed * (1 - Math.exp(-drag * age))) / drag;
				const pos = this.tmp.copy(origin).addScaledVector(d.dir, travel);
				/// ils retombent lentement en se balançant (comme du papier)
				pos.y += -2.2 * age * age * 0.5 * Math.min(1, age);
				pos.x += Math.sin(age * 5 + d.phase) * 0.12 * age;
				this.tmpQ.setFromAxisAngle(d.axis, d.phase + d.spin * age);
				const fade = clamp01((d.life - age) / 0.35);
				this.tmpS.setScalar(d.size * fade);
				confetti.setMatrixAt(i, this.tmpM.compose(pos, this.tmpQ, this.tmpS));
			});
			confetti.instanceMatrix.needsUpdate = true;
		}
	}

	private placeSprite({ sprite, material }: ReturnType<typeof makeSprite>, at: THREE.Vector3, size: number, opacity: number) {
		sprite.visible = opacity > 0.01;
		if (!sprite.visible) return;
		sprite.position.copy(at);
		sprite.scale.setScalar(size);
		material.opacity = opacity;
	}

	dispose() {
		this.group.removeFromParent();
		for (const p of this.particles) p.material.dispose();
		for (const s of [this.rays, this.halo, this.flash, this.wave, this.poof]) s.material.dispose();
		if (this.confetti) {
			this.confetti.geometry.dispose();
			(this.confetti.material as THREE.Material).dispose();
			this.confetti.dispose();
		}
	}
}
