import "@shared/styles/IrisTransition.css";

/// Rideau en cercle des dessins animés, d'une page à l'autre : un cercle noir
/// se referme sur ce qu'on regarde (il marque un temps en l'encadrant, puis se
/// ferme tout à fait), l'écran reste noir pendant le changement de page, et le
/// cercle se rouvre sur la page suivante : à l'inverse, sur ce qui y apparaît
/// (il s'ouvre en l'encadrant, marque un temps, puis s'agrandit), ou depuis le
/// centre de l'écran.
///
/// Le rideau vit hors de React, posé sur <body> : il survit au changement de
/// page (la page qui le ferme disparaît, celle qui le rouvre arrive ensuite).
///
///   await closeIris(() => ({ x, y, r }));  // puis on change de page
///   openIris(() => ({ x, y, r }));          // depuis la page d'arrivée
///
/// `{ fast: true }` : la même chose, plus vite (sortie de classe : on ne fait
/// pas attendre l'élève qui s'en va).

/** Ce que le cercle encadre : centre et rayon, en px dans la fenêtre */
export interface IrisTarget {
	x: number;
	y: number;
	r: number;
}
type TargetFn = () => IrisTarget | null;
export interface IrisOptions {
	/** Plus vite (durées × FAST) */
	fast?: boolean;
}

/// Fermeture : le cercle rétrécit jusqu'à encadrer la cible…
const SHRINK_MS = 700;
/// … marque un temps…
const HOLD_MS = 260;
/// … puis se ferme d'un coup
const SNAP_MS = 280;
/** Durée de la fermeture, du plein écran au noir */
export const IRIS_CLOSE_MS = SHRINK_MS + HOLD_MS + SNAP_MS;
/// Ouverture sur une cible : l'inverse, le cercle s'ouvre d'un coup sur elle…
const POP_MS = 320;
/// … la laisse apparaître…
const REVEAL_HOLD_MS = 480;
/// … puis s'agrandit jusqu'à dégager l'écran
const GROW_MS = 800;
/// Ouverture simple, depuis le centre de l'écran
const OPEN_MS = 650;
/// La page d'arrivée a le temps de dessiner sa première image avant l'ouverture
const OPEN_DELAY_MS = 120;
/// Si personne ne rouvre le rideau (page d'arrivée en erreur…), il se rouvre seul
const SAFETY_MS = 8000;
/// Rayon « fermé » : un peu négatif, pour que le bord fondu disparaisse aussi
const CLOSED_R = -2;
/// Version rapide : toutes les durées raccourcies d'autant
const FAST = 0.6;
/// À l'ouverture, la cible peut manquer aux premières images (la scène n'a pas
/// encore dessiné) : on l'attend un peu, puis on s'ouvre depuis le centre
const TARGET_WAIT_MS = 500;

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeInCubic = (t: number) => t * t * t;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

type State = "closing" | "closed" | "opening";

let curtain: HTMLDivElement | null = null;
let state: State | null = null;
let frame = 0;
let safety = 0;
/// Ouverture demandée pendant la fermeture : elle suit dès que l'écran est noir
let pendingOpen: { target?: TargetFn; options: IrisOptions } | null = null;

/** Rayon qui couvre toute la fenêtre depuis (x, y) */
const coverRadius = (x: number, y: number) =>
	Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) + 4;

const centerOfScreen = (): IrisTarget => ({ x: window.innerWidth / 2, y: window.innerHeight / 2, r: 0 });

const draw = (x: number, y: number, r: number) => {
	if (!curtain) return;
	curtain.style.setProperty("--iris-x", `${x.toFixed(1)}px`);
	curtain.style.setProperty("--iris-y", `${y.toFixed(1)}px`);
	curtain.style.setProperty("--iris-r", `${r.toFixed(1)}px`);
};

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

const remove = () => {
	window.cancelAnimationFrame(frame);
	window.clearTimeout(safety);
	curtain?.remove();
	curtain = null;
	state = null;
	pendingOpen = null;
};

/** Le rideau est en train de se fermer, ou fermé : la page d'arrivée doit le rouvrir */
export const irisClosed = () => state === "closing" || state === "closed";

/**
 * Referme le rideau sur `target` (relue à chaque image : le cercle suit ce
 * qu'il encadre ; `null` garde la dernière position connue, et le centre de
 * l'écran au départ). La promesse est tenue quand l'écran est noir.
 * Mouvements réduits : rien ne se ferme, la promesse est tenue aussitôt.
 */
export function closeIris(target: TargetFn, options: IrisOptions = {}): Promise<void> {
	if (reducedMotion()) return Promise.resolve();
	remove();
	curtain = document.createElement("div");
	curtain.className = "iris-curtain";
	curtain.setAttribute("aria-hidden", "true");
	document.body.appendChild(curtain);
	state = "closing";

	let last = centerOfScreen();
	const start = performance.now();
	const k = options.fast ? FAST : 1;
	const SHRINK = SHRINK_MS * k;
	const HOLD = HOLD_MS * k;
	const SNAP = SNAP_MS * k;
	return new Promise((resolve) => {
		const tick = (now: number) => {
			if (state !== "closing") return resolve();
			last = target() ?? last;
			const elapsed = now - start;
			let r: number;
			if (elapsed < SHRINK) {
				const from = coverRadius(last.x, last.y);
				r = from + (last.r - from) * easeInOutCubic(elapsed / SHRINK);
			} else if (elapsed < SHRINK + HOLD) {
				r = last.r;
			} else {
				const t = Math.min((elapsed - SHRINK - HOLD) / SNAP, 1);
				r = last.r + (CLOSED_R - last.r) * easeInCubic(t);
				if (t >= 1) {
					draw(last.x, last.y, CLOSED_R);
					state = "closed";
					safety = window.setTimeout(() => openIris(), SAFETY_MS);
					const pending = pendingOpen;
					pendingOpen = null;
					if (pending) openIris(pending.target, pending.options);
					return resolve();
				}
			}
			draw(last.x, last.y, r);
			frame = window.requestAnimationFrame(tick);
		};
		frame = window.requestAnimationFrame(tick);
	});
}

/**
 * Rouvre le rideau, puis le retire. Avec `target` (relue à chaque image), à
 * l'inverse de la fermeture : le cercle s'ouvre en l'encadrant, marque un
 * temps, puis s'agrandit ; sans, il s'ouvre depuis le centre de l'écran. Sans
 * effet s'il n'y a pas de rideau ; pendant la fermeture, l'ouverture suit dès
 * que l'écran est noir.
 */
export function openIris(target?: TargetFn, options: IrisOptions = {}): void {
	if (!curtain || state === "opening") return;
	if (state === "closing") {
		pendingOpen = { target, options };
		return;
	}
	window.clearTimeout(safety);
	state = "opening";
	const k = options.fast ? FAST : 1;
	const requested = performance.now();
	/// Début de l'ouverture : dès que la cible est là (ou, sans cible, après
	/// le temps de dessiner la page d'arrivée)
	let begin: number | null = target ? null : requested + OPEN_DELAY_MS * k;
	let follow = target;
	let last = centerOfScreen();
	const tick = (now: number) => {
		if (state !== "opening") return;
		if (begin === null) {
			const seen = follow?.();
			if (seen) {
				last = seen;
				begin = now;
			} else if (now - requested > TARGET_WAIT_MS) {
				follow = undefined;
				begin = now;
			} else {
				frame = window.requestAnimationFrame(tick);
				return;
			}
		}
		const elapsed = Math.max(0, now - begin);
		let r: number;
		let done = false;
		if (follow) {
			last = follow() ?? last;
			const pop = POP_MS * k;
			const hold = REVEAL_HOLD_MS * k;
			if (elapsed < pop) {
				r = CLOSED_R + (last.r - CLOSED_R) * easeOutCubic(elapsed / pop);
			} else if (elapsed < pop + hold) {
				r = last.r;
			} else {
				const t = Math.min((elapsed - pop - hold) / (GROW_MS * k), 1);
				r = last.r + (coverRadius(last.x, last.y) - last.r) * easeInOutCubic(t);
				done = t >= 1;
			}
		} else {
			last = centerOfScreen();
			const t = Math.min(elapsed / (OPEN_MS * k), 1);
			r = CLOSED_R + (coverRadius(last.x, last.y) - CLOSED_R) * easeOutCubic(t);
			done = t >= 1;
		}
		if (done) return remove();
		draw(last.x, last.y, r);
		frame = window.requestAnimationFrame(tick);
	};
	frame = window.requestAnimationFrame(tick);
}

/**
 * Appelle `fn` après `ms` de temps « vivant » : compté image par image et
 * plafonné, si bien qu'un moment où la page se fige (une scène 3D qui se
 * construit) ne compte pas. Renvoie de quoi annuler.
 */
export function afterLiveTime(ms: number, fn: () => void): () => void {
	let waited = 0;
	let last = performance.now();
	let id = window.requestAnimationFrame(function tick(now) {
		waited += Math.min(now - last, 50);
		last = now;
		if (waited < ms) {
			id = window.requestAnimationFrame(tick);
			return;
		}
		fn();
	});
	return () => window.cancelAnimationFrame(id);
}
