import { useEffect, useState } from "react";
import * as THREE from "three";

/// Textures dessinées une fois dans des canvas, sans rien à télécharger : le ciel,
/// les lueurs, les papillons, le compteur des missions, le courrier… L'école
/// elle-même vient de Blender (voir miloSchool.model). L'herbe et la neige servent
/// au classement et à l'entrée en classe.

function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext("2d");
	if (ctx) draw(ctx);
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.anisotropy = 4;
	return texture;
}

/// Pseudo-hasard reproductible : la cour est la même à chaque visite
function seeded(seed: number) {
	let s = seed;
	return () => {
		s = (s * 16807) % 2147483647;
		return (s - 1) / 2147483646;
	};
}

const repeat = (texture: THREE.Texture, x: number, y: number) => {
	texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
	texture.repeat.set(x, y);
	return texture;
};

/** Pelouse : un vert franc, mille brins plus clairs ou plus sombres */
export function grassTexture() {
	const texture = canvasTexture(256, 256, (ctx) => {
		ctx.fillStyle = "#8DBB52";
		ctx.fillRect(0, 0, 256, 256);
		const rand = seeded(23);
		for (let i = 0; i < 2600; i++) {
			const x = rand() * 256;
			const y = rand() * 256;
			const light = rand();
			ctx.strokeStyle =
				light > 0.6 ? "rgba(190, 230, 120, 0.55)" : light > 0.3 ? "rgba(96, 150, 50, 0.5)" : "rgba(120, 175, 70, 0.6)";
			ctx.lineWidth = 1.2;
			ctx.beginPath();
			ctx.moveTo(x, y);
			ctx.lineTo(x + (rand() - 0.5) * 3, y - 3 - rand() * 4);
			ctx.stroke();
		}
	});
	return repeat(texture, 14, 7);
}

/** Pelouse sous la neige (thème de Noël) : neige légèrement bleutée, ombres
 *  douces et quelques touffes d'herbe qui dépassent. Même taille et même
 *  répétition que l'herbe : rien de plus à dessiner. */
export function snowTexture() {
	const texture = canvasTexture(256, 256, (ctx) => {
		ctx.fillStyle = "#F4F7FB";
		ctx.fillRect(0, 0, 256, 256);
		const rand = seeded(41);
		/// Creux et bosses : de larges taches bleutées très pâles
		for (let i = 0; i < 70; i++) {
			const x = rand() * 256;
			const y = rand() * 256;
			const r = 10 + rand() * 26;
			const g = ctx.createRadialGradient(x, y, 0, x, y, r);
			g.addColorStop(0, rand() > 0.5 ? "rgba(196, 212, 235, 0.35)" : "rgba(255, 255, 255, 0.7)");
			g.addColorStop(1, "rgba(255, 255, 255, 0)");
			ctx.fillStyle = g;
			ctx.fillRect(x - r, y - r, r * 2, r * 2);
		}
		/// Quelques brins d'herbe qui percent la neige, en petites touffes
		for (let i = 0; i < 46; i++) {
			const cx = rand() * 256;
			const cy = rand() * 256;
			for (let j = 0; j < 5; j++) {
				const x = cx + (rand() - 0.5) * 6;
				const y = cy + (rand() - 0.5) * 3;
				ctx.strokeStyle = rand() > 0.5 ? "rgba(96, 150, 60, 0.75)" : "rgba(130, 180, 80, 0.7)";
				ctx.lineWidth = 1.2;
				ctx.beginPath();
				ctx.moveTo(x, y);
				ctx.lineTo(x + (rand() - 0.5) * 3, y - 2 - rand() * 4);
				ctx.stroke();
			}
		}
		/// Scintillement : de minuscules points blancs
		for (let i = 0; i < 260; i++) {
			ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
			ctx.fillRect(rand() * 256, rand() * 256, 1, 1);
		}
	});
	return repeat(texture, 14, 7);
}

export type SkyKind = "day" | "dusk" | "night";

/** Ciel en dégradé (le soleil et la lune sont des objets à part) */
export function skyTexture(kind: SkyKind) {
	return canvasTexture(16, 256, (ctx) => {
		const gradient = ctx.createLinearGradient(0, 0, 0, 256);
		if (kind === "day") {
			gradient.addColorStop(0, "#5FB4F0");
			gradient.addColorStop(0.75, "#BFE4FA");
			gradient.addColorStop(1, "#E4F4FF");
		} else if (kind === "dusk") {
			gradient.addColorStop(0, "#5B4A9E");
			gradient.addColorStop(0.6, "#FF8A5B");
			gradient.addColorStop(1, "#FFD08A");
		} else {
			gradient.addColorStop(0, "#0B1238");
			gradient.addColorStop(1, "#2B3577");
		}
		ctx.fillStyle = gradient;
		ctx.fillRect(0, 0, 16, 256);
	});
}

/** Étoiles sur fond transparent, par-dessus le ciel de nuit */
export function starsTexture() {
	return canvasTexture(512, 256, (ctx) => {
		const rand = seeded(42);
		for (let i = 0; i < 140; i++) {
			const x = rand() * 512;
			const y = rand() * 200;
			const r = 0.6 + rand() * 1.4;
			ctx.fillStyle = `rgba(255, 255, 235, ${0.4 + rand() * 0.6})`;
			ctx.beginPath();
			ctx.arc(x, y, r, 0, Math.PI * 2);
			ctx.fill();
		}
	});
}

/** Nuages blancs sur fond transparent, à faire défiler (texture répétée en X) */
export function cloudsTexture() {
	const texture = canvasTexture(1024, 256, (ctx) => {
		const rand = seeded(5);
		const puff = (x: number, y: number, r: number) => {
			const gradient = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
			gradient.addColorStop(0, "rgba(255, 255, 255, 0.95)");
			gradient.addColorStop(0.7, "rgba(255, 255, 255, 0.85)");
			gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
			ctx.fillStyle = gradient;
			ctx.beginPath();
			ctx.arc(x, y, r, 0, Math.PI * 2);
			ctx.fill();
		};
		for (const [cx, cy, size] of [
			[110, 120, 1],
			[420, 70, 0.75],
			[700, 140, 0.9],
			[930, 85, 0.7],
		] as const) {
			for (let i = 0; i < 7; i++) {
				puff(cx + (rand() - 0.5) * 120 * size, cy + (rand() - 0.5) * 26 * size, (24 + rand() * 22) * size);
			}
		}
	});
	texture.wrapS = THREE.RepeatWrapping;
	return texture;
}

/** Halo lumineux (soleil, lune, lanterne, fenêtres, lucioles) */
export function glowTexture() {
	return canvasTexture(64, 64, (ctx) => {
		const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
		gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
		gradient.addColorStop(0.25, "rgba(255, 255, 255, 0.55)");
		gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
		ctx.fillStyle = gradient;
		ctx.fillRect(0, 0, 64, 64);
	});
}

/** Lune en croissant, sur fond transparent */
export function moonTexture() {
	return canvasTexture(128, 128, (ctx) => {
		ctx.fillStyle = "#FFF3C4";
		ctx.beginPath();
		ctx.arc(64, 64, 40, 0, Math.PI * 2);
		ctx.fill();
		ctx.globalCompositeOperation = "destination-out";
		ctx.beginPath();
		ctx.arc(84, 50, 36, 0, Math.PI * 2);
		ctx.fill();
	});
}

/** Flaque de lumière qui sort de la porte ouverte et s'étale sur l'herbe */
export function lightSpillTexture() {
	return canvasTexture(128, 256, (ctx) => {
		const gradient = ctx.createLinearGradient(0, 0, 0, 256);
		gradient.addColorStop(0, "rgba(255, 220, 150, 1)");
		gradient.addColorStop(1, "rgba(255, 220, 150, 0)");
		ctx.fillStyle = gradient;
		/// Trapèze : étroit côté porte, large côté pelouse
		ctx.beginPath();
		ctx.moveTo(34, 0);
		ctx.lineTo(94, 0);
		ctx.lineTo(128, 256);
		ctx.lineTo(0, 256);
		ctx.closePath();
		ctx.fill();
	});
}

/** Aile de papillon (une seule, symétrisée par la géométrie) */
export function wingTexture(color: string) {
	return canvasTexture(64, 64, (ctx) => {
		ctx.fillStyle = color;
		ctx.beginPath();
		ctx.ellipse(28, 24, 26, 20, -0.5, 0, Math.PI * 2);
		ctx.fill();
		ctx.beginPath();
		ctx.ellipse(22, 46, 16, 14, 0.4, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "rgba(42, 24, 16, 0.85)";
		ctx.beginPath();
		ctx.arc(34, 20, 5, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
		ctx.beginPath();
		ctx.arc(16, 18, 3, 0, Math.PI * 2);
		ctx.fill();
	});
}

const SIGN_FONT = "'Luckiest Guy', 'Fredoka', system-ui, sans-serif";

/** Redessine une texture dès que la police d'affichage est chargée */
function redrawWhenFontReady(texture: THREE.CanvasTexture, draw: (ctx: CanvasRenderingContext2D) => void) {
	if (typeof document === "undefined" || !document.fonts) return;
	void document.fonts.load(`40px ${SIGN_FONT}`).then(() => {
		const ctx = (texture.image as HTMLCanvasElement).getContext("2d");
		if (!ctx) return;
		draw(ctx);
		texture.needsUpdate = true;
	});
}

export interface MissionsBoardState {
	done: number;
	total: number;
}

/// Marge autour de la pastille : la place de son ombre
const PILL = { width: 640, height: 288, x: 28, y: 22, right: 28, bottom: 38 };
/** Part de l'image occupée par la pastille elle-même (largeur, hauteur) */
export const PILL_FACE = {
	x: (PILL.width - PILL.x - PILL.right) / PILL.width,
	y: (PILL.height - PILL.y - PILL.bottom) / PILL.height,
};

/**
 * Compteur « fait / total » de la pancarte dessinée dans Blender : une pastille
 * bombée et son ombre sur la planche, seule partie du panneau que le site écrit.
 */
export function missionsPillTexture(initial: MissionsBoardState) {
	let state = initial;
	const w = PILL.width - PILL.x - PILL.right;
	const h = PILL.height - PILL.y - PILL.bottom;
	const draw = (ctx: CanvasRenderingContext2D) => {
		const allDone = state.total > 0 && state.done >= state.total;
		const pill = (dy: number) => {
			ctx.beginPath();
			ctx.roundRect(PILL.x, PILL.y + dy, w, h, h / 2);
			ctx.fill();
		};
		ctx.clearRect(0, 0, PILL.width, PILL.height);
		/// Ombre sur la planche, tranche, puis face bombée
		ctx.save();
		ctx.shadowColor = "rgba(60, 20, 5, 0.6)";
		ctx.shadowBlur = 16;
		ctx.shadowOffsetX = 6;
		ctx.shadowOffsetY = 14;
		pill(0);
		ctx.restore();
		ctx.fillStyle = allDone ? "#2F7A3A" : "#B4311C";
		pill(8);
		const face = ctx.createLinearGradient(0, PILL.y, 0, PILL.y + h);
		const [light, main, low] = allDone ? ["#7CCB6B", "#55AE50", "#479A45"] : ["#F5745A", "#EC5138", "#DC432C"];
		face.addColorStop(0, light);
		face.addColorStop(0.2, main);
		face.addColorStop(1, low);
		ctx.fillStyle = face;
		pill(0);

		const label = allDone ? "Bravo !" : `${state.done} / ${state.total}`;
		ctx.font = `${allDone ? 118 : 160}px ${SIGN_FONT}`;
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		const [x, y] = [PILL.width / 2, PILL.y + h / 2 + 12];
		ctx.fillStyle = "rgba(90, 20, 5, 0.45)";
		ctx.fillText(label, x + 4, y + 9);
		ctx.fillStyle = "#FFFDF6";
		ctx.fillText(label, x, y);
	};
	const texture = canvasTexture(PILL.width, PILL.height, draw);
	redrawWhenFontReady(texture, draw);
	return {
		texture,
		update(next: MissionsBoardState) {
			if (next.done === state.done && next.total === state.total) return;
			state = next;
			const ctx = (texture.image as HTMLCanvasElement).getContext("2d");
			if (!ctx) return;
			draw(ctx);
			texture.needsUpdate = true;
		},
	};
}

/** Pastille ronde avec un chiffre (missions restantes) */
export function countBadgeTexture() {
	let value = "";
	const draw = (ctx: CanvasRenderingContext2D) => {
		ctx.clearRect(0, 0, 128, 128);
		ctx.fillStyle = "#D9400F";
		ctx.beginPath();
		ctx.arc(64, 68, 54, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "#FF541D";
		ctx.beginPath();
		ctx.arc(64, 62, 54, 0, Math.PI * 2);
		ctx.fill();
		ctx.strokeStyle = "#FFFFFF";
		ctx.lineWidth = 7;
		ctx.stroke();
		ctx.fillStyle = "#FFFFFF";
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.font = `64px ${SIGN_FONT}`;
		ctx.fillText(value, 64, 68);
	};
	const texture = canvasTexture(128, 128, draw);
	redrawWhenFontReady(texture, draw);
	return {
		texture,
		update(next: string) {
			if (next === value) return;
			value = next;
			const ctx = (texture.image as HTMLCanvasElement).getContext("2d");
			if (!ctx) return;
			draw(ctx);
			texture.needsUpdate = true;
		},
	};
}

/** Enveloppe (face avant) : papier crème, rabat, timbre orange */
export function letterTexture() {
	return canvasTexture(256, 160, (ctx) => {
		ctx.fillStyle = "#FFFDF6";
		ctx.fillRect(0, 0, 256, 160);
		ctx.strokeStyle = "rgba(200, 160, 120, 0.7)";
		ctx.lineWidth = 4;
		ctx.beginPath();
		ctx.moveTo(4, 6);
		ctx.lineTo(128, 92);
		ctx.lineTo(252, 6);
		ctx.stroke();
		ctx.fillStyle = "#FF541D";
		ctx.fillRect(196, 18, 42, 48);
		ctx.strokeStyle = "#FFFFFF";
		ctx.setLineDash([4, 4]);
		ctx.lineWidth = 3;
		ctx.strokeRect(199, 21, 36, 42);
	});
}

/** Plancher de la classe vu par la porte : des lattes, claires au seuil, et de la
 *  couleur de l'image de la salle au fond, où elles la rejoignent (en haut) */
export function classroomFloorTexture() {
	return canvasTexture(256, 256, (ctx) => {
		const depth = ctx.createLinearGradient(0, 0, 0, 256);
		depth.addColorStop(0, "#5E2F08");
		depth.addColorStop(0.45, "#7A4316");
		depth.addColorStop(1, "#A5692F");
		ctx.fillStyle = depth;
		ctx.fillRect(0, 0, 256, 256);
		const rand = seeded(17);
		for (let x = 0; x < 256; x += 32) {
			ctx.fillStyle = rand() > 0.5 ? "rgba(255, 190, 110, 0.10)" : "rgba(40, 14, 0, 0.12)";
			ctx.fillRect(x, 0, 32, 256);
			ctx.fillStyle = "rgba(45, 16, 0, 0.55)";
			ctx.fillRect(x, 0, 2, 256);
			ctx.fillRect(x, 40 + rand() * 170, 32, 2);
		}
	});
}

/** Textures créées une fois par instance de la scène, libérées au démontage */
export function useOwnedTextures<T extends Record<string, THREE.Texture>>(create: () => T): T {
	const [textures] = useState(create);
	useEffect(() => () => Object.values(textures).forEach((texture) => texture.dispose()), [textures]);
	return textures;
}
