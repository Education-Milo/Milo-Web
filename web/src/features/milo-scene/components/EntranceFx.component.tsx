import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { glowTexture } from "@features/home/components/miloSchool/miloSchool.textures";
import {
	BODY_CENTER,
	BRAKE_AT,
	DASH_AT,
	FLOOR_Y,
	FOOTFALLS,
	LAND_AT,
	MILO_SPOT,
	STOP_AT,
	TADA_AT,
	TAKEOFF_AT,
	TAKEOFF_POINT,
	ease,
	leapPosition,
	runHeading,
	runPosition,
	type Entrance,
} from "@features/milo-scene/utils/classroomEntrance";

/// Effets de l'entrée en classe (voir utils/classroomEntrance), dans l'esprit
/// du tableau noir :
///  - la porte s'ouvre en grand : un coup de vent fait entrer la neige (ou les
///    feuilles du jardin) ;
///  - il court et freine : un peu de poussière sous ses pas ;
///  - il saute : un trait de craie suit son salto, et des feuilles s'envolent de
///    la table qu'il survole ;
///  - il atterrit : nuage de craie, et la poussière du haut du tableau retombe ;
///  - ta-da : des dessins à la craie jaillissent autour de lui.
///
/// Chaque grain suit une trajectoire calculée à partir du temps écoulé : rien à
/// simuler, rien à mémoriser, un seul appel de dessin pour tous. Les nombres
/// sont tirés une fois pour toutes : la même entrée à chaque visite.

/** Haut du tableau (monde) : d'où tombe la poussière */
export interface DustLine {
	left: number;
	right: number;
	y: number;
	z: number;
}

/* ============================================================== DESSINS */

/// Une planche de petits dessins blancs (4 × 4), teintés grain par grain
const ATLAS_GRID = 4;
const SPRITES = [
	"puff", "grain", "flake", "leaf",
	"star", "plus", "times", "divide",
	"pi", "heart", "root", "question",
	"two", "a", "paper", "veil",
] as const;
type Sprite = (typeof SPRITES)[number];
/// Les dessins à la craie du « ta-da » : [dessin, où il s'arrête par rapport aux
/// pieds de Milo (x, y)]. En arc autour de lui, surtout du côté du tableau ;
/// aucun ne chevauche l'autre, ni ses oreilles.
const DOODLES: readonly (readonly [Sprite, number, number])[] = [
	["star", -2.55, 1.75],
	["times", -1.72, 2.12],
	["heart", -2.62, 2.62],
	["pi", -1.75, 2.95],
	["star", -2.3, 3.5],
	["two", -1.28, 3.44],
	["root", -0.52, 4.0],
	["a", 0.36, 3.78],
	["divide", 1.12, 3.98],
	["plus", 1.62, 3.3],
	["question", 1.98, 2.62],
];
const CHALK_COLORS = ["#FFFFFF", "#FFE27A", "#FFB39A", "#A9DBFF", "#BFF0B4", "#FFFFFF"];

/** Pseudo-hasard reproductible, entre 0 et 1 */
function makeRandom(seed: number) {
	let state = seed;
	return () => {
		state = (state * 16807) % 2147483647;
		return (state - 1) / 2147483646;
	};
}

function drawSprites() {
	const cell = 128;
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = cell * ATLAS_GRID;
	const ctx = canvas.getContext("2d");
	const rand = makeRandom(41);
	if (ctx) {
		const blob = (x: number, y: number, r: number, alpha: number) => {
			const g = ctx.createRadialGradient(x, y, 0, x, y, r);
			/// (une courbe en cloche : un simple dégradé laissait voir le bord du disque)
			for (let k = 0; k <= 8; k++) {
				const bell = (Math.exp(-3.2 * (k / 8) ** 2) - Math.exp(-3.2)) / (1 - Math.exp(-3.2));
				g.addColorStop(k / 8, `rgba(255,255,255,${(alpha * bell).toFixed(3)})`);
			}
			ctx.fillStyle = g;
			ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
		};
		/// Trait de craie : le dessin, puis des grains retirés au hasard
		const chalk = (draw: () => void) => {
			ctx.strokeStyle = ctx.fillStyle = "#FFFFFF";
			ctx.lineWidth = 12;
			ctx.lineCap = ctx.lineJoin = "round";
			ctx.beginPath();
			draw();
			ctx.stroke();
			ctx.globalCompositeOperation = "destination-out";
			for (let i = 0; i < 340; i++) {
				ctx.globalAlpha = 0.25 + rand() * 0.6;
				ctx.beginPath();
				ctx.arc((rand() - 0.5) * 110, (rand() - 0.5) * 110, 0.6 + rand() * 1.5, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.globalAlpha = 1;
			ctx.globalCompositeOperation = "source-over";
		};
		const line = (...points: [number, number][]) =>
			points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
		const dot = (x: number, y: number) => {
			ctx.moveTo(x + 1, y);
			ctx.arc(x, y, 1, 0, Math.PI * 2);
		};
		const draws: Record<Sprite, () => void> = {
			puff: () => {
				blob(0, 2, 58, 0.55);
				for (let i = 0; i < 11; i++) {
					const a = (i / 11) * Math.PI * 2 + rand() * 0.5;
					const out = 14 + rand() * 20;
					blob(Math.cos(a) * out, Math.sin(a) * out * 0.8, 16 + rand() * 14, 0.4);
				}
			},
			grain: () => blob(0, 0, 50, 1),
			flake: () => {
				ctx.strokeStyle = "#FFFFFF";
				ctx.lineWidth = 9;
				ctx.lineCap = "round";
				for (let i = 0; i < 6; i++) {
					ctx.save();
					ctx.rotate((i / 6) * Math.PI * 2);
					ctx.beginPath();
					line([0, 0], [0, -46]);
					line([-13, -40], [0, -26], [13, -40]);
					ctx.stroke();
					ctx.restore();
				}
			},
			leaf: () => {
				ctx.fillStyle = "#FFFFFF";
				ctx.beginPath();
				ctx.moveTo(0, -50);
				ctx.quadraticCurveTo(40, -8, 0, 44);
				ctx.quadraticCurveTo(-40, -8, 0, -50);
				ctx.fill();
				ctx.strokeStyle = "rgba(120,120,120,0.55)";
				ctx.lineWidth = 5;
				ctx.beginPath();
				line([0, -34], [0, 54]);
				ctx.stroke();
			},
			star: () =>
				chalk(() => {
					for (let i = 0; i <= 10; i++) {
						const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
						const r = i % 2 ? 19 : 46;
						if (i) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
						else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
					}
				}),
			plus: () => chalk(() => (line([0, -36], [0, 36]), line([-36, 0], [36, 0]))),
			times: () => chalk(() => (line([-28, -28], [28, 28]), line([28, -28], [-28, 28]))),
			divide: () => chalk(() => (line([-36, 0], [36, 0]), dot(0, -26), dot(0, 26))),
			pi: () => chalk(() => (line([-38, -24], [38, -26]), line([-16, -24], [-20, 36]), line([16, -24], [16, 24], [24, 36]))),
			heart: () =>
				chalk(() => {
					ctx.moveTo(0, 40);
					ctx.bezierCurveTo(-62, -2, -38, -50, 0, -18);
					ctx.bezierCurveTo(38, -50, 62, -2, 0, 40);
				}),
			root: () => chalk(() => line([-44, 4], [-30, -2], [-16, 36], [6, -36], [44, -36])),
			question: () =>
				chalk(() => {
					ctx.moveTo(-22, -22);
					ctx.bezierCurveTo(-20, -56, 28, -50, 22, -18);
					ctx.bezierCurveTo(18, -2, 0, -2, 0, 16);
					dot(0, 40);
				}),
			two: () =>
				chalk(() => {
					ctx.moveTo(-24, -20);
					ctx.bezierCurveTo(-18, -54, 30, -46, 20, -12);
					ctx.lineTo(-26, 38);
					ctx.lineTo(28, 38);
				}),
			a: () => chalk(() => (line([-30, 40], [0, -42], [30, 40]), line([-19, 12], [19, 12]))),
			paper: () => {
				ctx.fillStyle = "#FFFFFF";
				ctx.fillRect(-38, -50, 76, 100);
				ctx.fillStyle = "rgba(120,140,175,0.5)";
				for (let y = -34; y < 40; y += 14) ctx.fillRect(-28, y, y > 24 ? 34 : 56, 4);
			},
			/// Poudre qui coule : des filets verticaux, très doux
			veil: () => {
				ctx.scale(0.2, 1);
				for (let i = 0; i < 16; i++) blob((rand() - 0.5) * 500, (rand() - 0.5) * 44, 24 + rand() * 18, 0.16 + rand() * 0.3);
			},
		};
		SPRITES.forEach((name, i) => {
			ctx.save();
			ctx.translate(((i % ATLAS_GRID) + 0.5) * cell, (Math.floor(i / ATLAS_GRID) + 0.5) * cell);
			draws[name]();
			ctx.restore();
		});
	}
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	/// (la première case de la planche est en haut à gauche, comme dans le canvas)
	texture.flipY = false;
	return texture;
}

/* ============================================================== GRAINS */

interface Grain {
	/** Apparition et durée (secondes, temps de l'entrée) */
	at: number;
	life: number;
	from: THREE.Vector3;
	speed: THREE.Vector3;
	/** L'air le freine (1/s) ; il retombe (unités / s²) */
	drag?: number;
	gravity?: number;
	/** Il flotte de côté : amplitude (unités) */
	sway?: number;
	/** Taille à l'apparition et à la fin (unités), et vitesse à laquelle il y vient */
	size: [number, number];
	grow?: number;
	sprite: Sprite;
	/** Inclinaison (au hasard par défaut) et rotation (radians, radians / s) ;
	 *  `flutter` : il se retourne comme une feuille */
	tilt?: number;
	spin?: number;
	flutter?: number;
	color: string;
	alpha: number;
	/** Part de sa vie où il commence à s'effacer */
	fade?: number;
	/** 1 : il s'assombrit la nuit, 0 : blanc craie, il reste clair */
	shade?: number;
}

const DUST = "#F6E8D2";
const CHALK_DUST = "#FFFDF2";
const SNOW = "#FFFFFF";
const LEAF_COLORS = ["#F28C38", "#FCB218", "#8DBB4A", "#E8663C", "#6FA544"];

function makeGrains(board: DustLine, snowy: boolean): Grain[] {
	const rand = makeRandom(7);
	const between = (a: number, b: number) => a + rand() * (b - a);
	const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
	const grains: Grain[] = [];
	const forward = new THREE.Vector3();

	/// Le coup de vent, quand la porte s'ouvre en grand
	for (let i = 0; i < (snowy ? 64 : 40); i++) {
		grains.push({
			at: DASH_AT - 0.06 + rand() * 0.45,
			life: between(1.3, 2.3),
			from: v(between(7, 7.6), between(-2.2, 1.3), between(9.75, 11.4)),
			speed: v(-between(4, 11), between(-0.2, 2.2), between(-6, 2.5)),
			drag: 2.3,
			gravity: snowy ? 0.45 : 0.8,
			sway: between(0.08, 0.3),
			size: snowy ? [between(0.07, 0.19), 0.12] : [between(0.13, 0.22), 0.16],
			sprite: snowy ? (i % 3 ? "grain" : "flake") : "leaf",
			spin: between(-3, 3),
			flutter: snowy ? 0 : between(3, 7),
			color: snowy ? SNOW : LEAF_COLORS[i % LEAF_COLORS.length],
			alpha: 0.95,
			fade: 0.6,
			shade: snowy ? 0.35 : 0.8,
		});
	}

	/// Sous ses pas (dans le jardin enneigé, c'est de la neige)
	const puff = (at: number, from: THREE.Vector3, speed: THREE.Vector3, more: Partial<Grain> = {}): Grain => ({
		at,
		life: between(0.4, 0.62),
		from,
		speed,
		drag: 4,
		gravity: -0.3,
		size: [0.12, between(0.34, 0.5)],
		sprite: "puff",
		spin: between(-1, 1),
		color: DUST,
		alpha: 0.5,
		fade: 0.15,
		shade: 0.8,
		...more,
	});
	for (const [at, side] of FOOTFALLS) {
		const heading = runHeading(at);
		forward.set(Math.sin(heading), 0, Math.cos(heading));
		const foot = runPosition(at, v(0, 0, 0)).addScaledVector(forward, 0.3);
		foot.x += Math.cos(heading) * 0.17 * side;
		foot.z -= Math.sin(heading) * 0.17 * side;
		const outside = foot.x > 7;
		if (outside && !snowy) continue;
		for (let i = 0; i < 5; i++) {
			const speed = forward.clone().multiplyScalar(-between(0.3, 1.5));
			speed.add(v(between(-0.7, 0.7), between(0.5, 1.4), between(-0.7, 0.7)));
			grains.push(puff(at + 0.02, foot.clone().setY(FLOOR_Y + 0.08), speed, outside ? { color: SNOW, alpha: 0.9 } : {}));
		}
	}
	/// Il freine : la poussière file devant lui
	for (let i = 0; i < 16; i++) {
		const at = BRAKE_AT + 0.05 + (i / 16) * (STOP_AT - BRAKE_AT);
		const heading = runHeading(at);
		forward.set(Math.sin(heading), 0, Math.cos(heading));
		const from = runPosition(at, v(0, 0, 0)).addScaledVector(forward, 0.35);
		from.add(v(between(-0.3, 0.3), 0.08, between(-0.1, 0.1)));
		grains.push(puff(at, from, forward.clone().multiplyScalar(between(1, 2.6)).add(v(between(-0.8, 0.8), between(0.5, 1.5), 0))));
	}
	/// Il décolle : une couronne de poussière
	for (let i = 0; i < 14; i++) {
		const a = (i / 14) * Math.PI * 2;
		const out = v(Math.cos(a), 0, Math.sin(a));
		grains.push(
			puff(TAKEOFF_AT, TAKEOFF_POINT.clone().addScaledVector(out, 0.2).add(v(0, 0.08, 0)), out.multiplyScalar(between(2, 3.6)).add(v(0, between(0.3, 1.2), 0)), {
				size: [0.16, between(0.45, 0.7)],
				life: between(0.5, 0.75),
				alpha: 0.55,
			}),
		);
	}

	/// Pendant le salto : une traînée de craie
	const leapFor = LAND_AT - TAKEOFF_AT;
	for (let i = 0; i < 54; i++) {
		const s = 0.05 + (i / 54) * 0.86;
		const from = leapPosition(s, v(0, 0, 0)).add(v(between(-0.5, 0.5), BODY_CENTER + between(-0.6, 0.6), between(-0.5, 0.5)));
		grains.push({
			at: TAKEOFF_AT + s * leapFor + 0.05,
			life: between(0.6, 1.15),
			from,
			speed: v(between(-0.3, 0.3), between(-0.1, 0.5), between(-0.3, 0.3)),
			drag: 1.5,
			gravity: 0.7,
			size: [between(0.05, 0.12), 0.03],
			sprite: "grain",
			color: CHALK_COLORS[i % CHALK_COLORS.length],
			alpha: 0.95,
			fade: 0.3,
			shade: 0.15,
		});
	}
	/// Des feuilles s'envolent de la table qu'il survole
	for (let i = 0; i < 4; i++) {
		grains.push({
			at: TAKEOFF_AT + 0.24 + i * 0.03,
			life: between(1.5, 2),
			from: v(3.3 + i * 0.32, -0.6, 3.75 + (i % 2) * 0.55),
			speed: v(between(-0.5, 0.9), between(2.6, 3.8), between(-1.6, 0.4)),
			drag: 1.3,
			gravity: 2.6,
			sway: 0.22,
			size: [0.42, 0.42],
			sprite: "paper",
			spin: between(-1.3, 1.3),
			flutter: between(4, 7),
			color: "#FFFDF4",
			alpha: 1,
			fade: 0.72,
			shade: 0.8,
		});
	}

	/// Il atterrit : un nuage de craie monte derrière le bureau de l'élève…
	for (let i = 0; i < 40; i++) {
		const a = between(0, Math.PI * 2);
		/// (peu vers le tableau, juste derrière lui : il couperait net les nuages)
		const out = v(Math.cos(a), 0, Math.max(Math.sin(a), Math.sin(a) * 0.35));
		grains.push(
			puff(LAND_AT + rand() * 0.05, MILO_SPOT.clone().addScaledVector(out, between(0.2, 0.6)).add(v(0, between(0.1, 0.9), 0)), out.multiplyScalar(between(1.4, 5)).add(v(0, between(0.6, 4), 0)), {
				life: between(0.7, 1.25),
				drag: 3.6,
				gravity: 0.1,
				size: [0.3, between(0.9, 1.5)],
				color: CHALK_DUST,
				alpha: 0.55,
				fade: 0.1,
				shade: 0.55,
			}),
		);
	}
	/// … et la poussière accrochée en haut du tableau s'en détache : elle coule
	/// en voile le long de l'ardoise
	const along = (share: number) => board.left + share * (board.right - board.left);
	for (let i = 0; i < 150; i++) {
		grains.push({
			at: LAND_AT + 0.03 + rand() * 0.4,
			life: between(0.9, 1.7),
			from: v(along(rand()), board.y - rand() * 0.1, board.z + rand() * 0.12),
			speed: v(between(-0.25, 0.25), between(-0.4, 0.25), between(0, 0.3)),
			drag: 0.5,
			gravity: 2.1,
			sway: 0.05,
			size: [between(0.05, 0.13), 0.04],
			sprite: "grain",
			color: CHALK_DUST,
			alpha: 0.9,
			fade: 0.35,
			shade: 0.25,
		});
	}
	for (let i = 0; i < 34; i++) {
		const size = between(0.7, 1.3);
		grains.push({
			at: LAND_AT + 0.02 + rand() * 0.22,
			life: between(0.7, 1.3),
			from: v(along((i + rand()) / 34), board.y - size * 0.3, board.z + 0.05),
			speed: v(0, between(-1.5, -0.6), 0.1),
			drag: 1.2,
			gravity: 0.5,
			size: [size * 0.7, size],
			sprite: "veil",
			tilt: 0,
			color: CHALK_DUST,
			alpha: between(0.35, 0.6),
			fade: 0.15,
			shade: 0.4,
		});
	}

	/// Ta-da : les dessins à la craie jaillissent de derrière lui, chacun vers sa place
	const burst = TADA_AT - 0.14;
	const doodleDrag = 3.6;
	DOODLES.forEach(([sprite, x, y], i) => {
		const from = v(x * 0.2, 2 + (y - 2) * 0.2, -0.35);
		grains.push({
			at: burst + rand() * 0.05,
			life: between(1.2, 1.6),
			from: from.clone().add(MILO_SPOT),
			/// (freiné par l'air, il s'arrête à vitesse / frein)
			speed: v(x, y, i % 2 ? -0.15 : -0.45).sub(from).multiplyScalar(doodleDrag),
			drag: doodleDrag,
			gravity: 0.3,
			sway: 0.06,
			size: [0.1, between(0.46, 0.58)],
			grow: 11,
			sprite,
			tilt: between(-0.2, 0.2),
			spin: between(-0.2, 0.2),
			color: CHALK_COLORS[i % CHALK_COLORS.length],
			alpha: 1,
			fade: 0.6,
			shade: 0,
		});
	});
	for (let i = 0; i < 36; i++) {
		const a = between(-1.5, 1.5);
		const speed = between(3, 8.5);
		grains.push({
			at: burst + rand() * 0.06,
			life: between(0.7, 1.3),
			from: MILO_SPOT.clone().add(v(Math.sin(a) * 0.5, 2 + Math.cos(a) * 0.4, -0.3)),
			speed: v(Math.sin(a) * speed, Math.cos(a) * speed * 0.72, between(-0.5, 0.8)),
			drag: 3.2,
			gravity: 1.5,
			size: [between(0.05, 0.11), 0.03],
			sprite: "grain",
			color: CHALK_COLORS[i % CHALK_COLORS.length],
			alpha: 1,
			fade: 0.4,
			shade: 0,
		});
	}
	return grains;
}

const grainVertex = /* glsl */ `
uniform float uTime;
uniform float uScale;
uniform float uNight;
attribute vec3 aSpeed;
/// apparition, durée, part de la vie où il commence à s'effacer
attribute vec3 aLife;
/// frein de l'air, chute, balancement, assombri la nuit
attribute vec4 aMotion;
/// taille de départ, de fin, vitesse de croissance
attribute vec3 aSize;
/// dessin, rotation de départ, rotation / s, battement / s
attribute vec4 aLook;
attribute vec4 aTint;
varying vec4 vTint;
varying vec2 vCell;
varying float vAngle;
varying float vWidth;

void main() {
	float age = uTime - aLife.x;
	float k = age / aLife.y;
	if (k < 0.0 || k > 1.0) {
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		gl_PointSize = 0.0;
		return;
	}
	vec3 p = position + aSpeed * (1.0 - exp(-aMotion.x * age)) / aMotion.x;
	p.y -= 0.5 * aMotion.y * age * age;
	p.x += aMotion.z * (sin(age * 4.0 + aLook.y * 3.0) - sin(aLook.y * 3.0));
	p.z += aMotion.z * 0.6 * (sin(age * 3.1 + aLook.y * 5.0) - sin(aLook.y * 5.0));
	/// (il se pose sur le parquet, sans le traverser)
	p.y = max(p.y, ${(FLOOR_Y + 0.04).toFixed(2)});
	vec4 seen = viewMatrix * vec4(p, 1.0);
	gl_Position = projectionMatrix * seen;
	gl_PointSize = uScale * mix(aSize.x, aSize.y, 1.0 - exp(-aSize.z * k)) / -seen.z;

	float flip = aLook.w > 0.0 ? cos(age * aLook.w + aLook.y) : 1.0;
	vWidth = max(abs(flip), 0.14);
	vAngle = aLook.y + aLook.z * age;
	vCell = vec2(mod(aLook.x, ${ATLAS_GRID}.0), floor(aLook.x / ${ATLAS_GRID}.0));
	vTint = aTint;
	vTint.rgb *= (flip < 0.0 ? 0.82 : 1.0) * mix(1.0, 0.42, uNight * aMotion.w);
	/// (il s'efface aussi tout contre la caméra)
	vTint.a *= smoothstep(0.0, 0.05, k) * (1.0 - smoothstep(aLife.z, 1.0, k)) * smoothstep(0.3, 1.0, -seen.z);
}
`;

const grainFragment = /* glsl */ `
uniform sampler2D uAtlas;
varying vec4 vTint;
varying vec2 vCell;
varying float vAngle;
varying float vWidth;

void main() {
	vec2 p = gl_PointCoord - 0.5;
	float c = cos(vAngle);
	float s = sin(vAngle);
	p = mat2(c, -s, s, c) * p;
	p.x /= vWidth;
	if (abs(p.x) > 0.49 || abs(p.y) > 0.49) discard;
	gl_FragColor = vTint * texture2D(uAtlas, (vCell + p + 0.5) / ${ATLAS_GRID}.0);
	#include <colorspace_fragment>
}
`;

function buildGrains(grains: Grain[], atlas: THREE.Texture) {
	const n = grains.length;
	const position = new Float32Array(n * 3);
	const speed = new Float32Array(n * 3);
	const life = new Float32Array(n * 3);
	const motion = new Float32Array(n * 4);
	const size = new Float32Array(n * 3);
	const look = new Float32Array(n * 4);
	const tint = new Float32Array(n * 4);
	const rand = makeRandom(97);
	const color = new THREE.Color();
	grains.forEach((g, i) => {
		g.from.toArray(position, i * 3);
		g.speed.toArray(speed, i * 3);
		life.set([g.at, g.life, g.fade ?? 0.45], i * 3);
		motion.set([g.drag ?? 1, g.gravity ?? 0, g.sway ?? 0, g.shade ?? 0], i * 4);
		size.set([...g.size, g.grow ?? 3], i * 3);
		look.set([SPRITES.indexOf(g.sprite), g.tilt ?? rand() * Math.PI * 2, g.spin ?? 0, g.flutter ?? 0], i * 4);
		color.set(g.color);
		tint.set([color.r, color.g, color.b, g.alpha], i * 4);
	});
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
	geometry.setAttribute("aSpeed", new THREE.BufferAttribute(speed, 3));
	geometry.setAttribute("aLife", new THREE.BufferAttribute(life, 3));
	geometry.setAttribute("aMotion", new THREE.BufferAttribute(motion, 4));
	geometry.setAttribute("aSize", new THREE.BufferAttribute(size, 3));
	geometry.setAttribute("aLook", new THREE.BufferAttribute(look, 4));
	geometry.setAttribute("aTint", new THREE.BufferAttribute(tint, 4));
	const material = new THREE.ShaderMaterial({
		vertexShader: grainVertex,
		fragmentShader: grainFragment,
		uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uNight: { value: 0 }, uAtlas: { value: atlas } },
		transparent: true,
		depthWrite: false,
	});
	const points = new THREE.Points(geometry, material);
	points.frustumCulled = false;
	points.renderOrder = 3;
	return points;
}

/* ============================================================== TRAIT DE CRAIE */

/// Le trait suit un point de son corps pendant le saut : comme il tourne sur
/// lui-même, la craie dessine une boucle dans la classe
const TRAIL = { samples: 90, width: 0.065, life: 0.55, from: TAKEOFF_AT + 0.05, to: LAND_AT - 0.06 };

const trailVertex = /* glsl */ `
uniform float uTime;
uniform vec2 uSize;
attribute vec3 aNext;
/// moment où Milo passe là, côté du trait (-1 / 1), longueur parcourue
attribute vec3 aTrail;
varying float vAge;
varying vec2 vPlace;

void main() {
	vAge = (uTime - aTrail.x) / ${TRAIL.life.toFixed(2)};
	vPlace = vec2(aTrail.z, aTrail.y);
	vec4 here = projectionMatrix * viewMatrix * vec4(position, 1.0);
	vec4 next = projectionMatrix * viewMatrix * vec4(aNext, 1.0);
	vec2 way = (next.xy / next.w - here.xy / here.w) * uSize;
	vec2 normal = normalize(vec2(-way.y, way.x) + 1e-6);
	/// Plus fin en s'effaçant, et à la naissance du trait
	float width = ${TRAIL.width.toFixed(3)} * (1.0 - 0.7 * clamp(vAge, 0.0, 1.0)) * smoothstep(0.0, 0.12, vAge);
	here.xy += normal * aTrail.y * width * projectionMatrix[1][1] * vec2(uSize.y / uSize.x, 1.0);
	gl_Position = here;
}
`;

const trailFragment = /* glsl */ `
uniform vec3 uColor;
varying float vAge;
varying vec2 vPlace;

float grain(vec2 p) {
	return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
	if (vAge < 0.0 || vAge > 1.0) discard;
	/// Craie : bord irrégulier et trous dans le trait
	float rough = grain(vec2(vPlace.x * 60.0, vPlace.y * 3.0));
	float edge = smoothstep(1.0, 0.45, abs(vPlace.y) + rough * 0.45);
	float alpha = edge * (0.55 + 0.45 * step(0.28, rough)) * (1.0 - vAge) * (1.0 - vAge * 0.4);
	gl_FragColor = vec4(uColor, alpha);
	#include <colorspace_fragment>
}
`;

function buildTrail(flipAt: (t: number) => { flip: number; yaw: number }, offset: THREE.Vector3, color: string) {
	const { samples, from, to } = TRAIL;
	const points: THREE.Vector3[] = [];
	const times: number[] = [];
	const turn = new THREE.Quaternion();
	const euler = new THREE.Euler(0, 0, 0, "YXZ");
	for (let i = 0; i <= samples; i++) {
		const t = from + ((to - from) * i) / samples;
		const { flip, yaw } = flipAt(t);
		const center = leapPosition((t - TAKEOFF_AT) / (LAND_AT - TAKEOFF_AT), new THREE.Vector3());
		center.y += BODY_CENTER;
		points.push(offset.clone().applyQuaternion(turn.setFromEuler(euler.set(flip, yaw, 0))).add(center));
		times.push(t);
	}
	const n = points.length;
	const position = new Float32Array(n * 6);
	const next = new Float32Array(n * 6);
	const trail = new Float32Array(n * 6);
	const index: number[] = [];
	let length = 0;
	points.forEach((p, i) => {
		if (i) length += p.distanceTo(points[i - 1]);
		const after = points[i + 1] ?? p.clone().multiplyScalar(2).sub(points[i - 1]);
		[-1, 1].forEach((side, k) => {
			p.toArray(position, (i * 2 + k) * 3);
			after.toArray(next, (i * 2 + k) * 3);
			trail.set([times[i], side, length], (i * 2 + k) * 3);
		});
		if (i < n - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
	});
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
	geometry.setAttribute("aNext", new THREE.BufferAttribute(next, 3));
	geometry.setAttribute("aTrail", new THREE.BufferAttribute(trail, 3));
	geometry.setIndex(index);
	const material = new THREE.ShaderMaterial({
		vertexShader: trailVertex,
		fragmentShader: trailFragment,
		uniforms: { uTime: { value: 0 }, uSize: { value: new THREE.Vector2(1, 1) }, uColor: { value: new THREE.Color(color) } },
		transparent: true,
		depthWrite: false,
		side: THREE.DoubleSide,
	});
	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 2;
	return mesh;
}

/* ============================================================== COMPOSANT */

/// Ombre ronde sous ses pieds : la salle est peinte d'avance, il n'en projette
/// pas. Elle s'étale et s'efface quand il saute.
const SHADOW = { width: 2, opacity: 0.68, fadesAt: 2.1 };
/// Tout est retombé
const FX_END = TADA_AT + 1.9;

interface EntranceFxProps {
	entrance: Entrance;
	board: DustLine;
	/** Jardin enneigé (salle de Noël) : la neige entre, sinon des feuilles */
	snowy: boolean;
	/** Ambiance : 0 = jour, 1 = nuit */
	mix: { value: number };
	/** Rotation de Milo pendant le saut, pour le trait de craie */
	flipAt: (t: number) => { flip: number; yaw: number };
}

const EntranceFx: React.FC<EntranceFxProps> = ({ entrance, board, snowy, mix, flipAt }) => {
	const [over, setOver] = useState(false);
	const fx = useMemo(() => {
		const atlas = drawSprites();
		const grains = buildGrains(makeGrains(board, snowy), atlas);
		const trails = [
			buildTrail(flipAt, new THREE.Vector3(0.12, -0.95, 0.1), "#FFFFFF"),
			buildTrail(flipAt, new THREE.Vector3(-0.2, -0.62, -0.1), "#FFE27A"),
		];
		return { atlas, grains, trails };
	}, [board, snowy, flipAt]);
	const [shade] = useState(() => glowTexture());
	useEffect(
		() => () => {
			fx.atlas.dispose();
			for (const object of [fx.grains, ...fx.trails]) {
				object.geometry.dispose();
				(object.material as THREE.Material).dispose();
			}
		},
		[fx],
	);
	useEffect(() => () => shade.dispose(), [shade]);

	const shadow = useRef<THREE.Mesh>(null);
	/// Sa propre horloge : l'entrée s'arrête avant que tout ne soit retombé
	const clock = useRef(0);
	useFrame((state, delta) => {
		if (over) return;
		clock.current = Math.max(entrance.t, clock.current + (entrance.phase === "done" ? Math.min(delta, 0.1) : 0));
		const t = clock.current;
		if (entrance.instant || entrance.skipped || t > FX_END) {
			setOver(true);
			return;
		}
		const camera = state.camera as THREE.PerspectiveCamera;
		const uniforms = (fx.grains.material as THREE.ShaderMaterial).uniforms;
		uniforms.uTime.value = t;
		uniforms.uNight.value = mix.value;
		/// Pixels à l'écran pour une unité 3D à une unité de distance
		uniforms.uScale.value =
			(state.size.height * state.gl.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
		for (const trail of fx.trails) {
			const trailUniforms = (trail.material as THREE.ShaderMaterial).uniforms;
			trailUniforms.uTime.value = t;
			trailUniforms.uSize.value.set(state.size.width, state.size.height);
			/// (dessiné dès le début, sans épaisseur : il est prêt au moment du saut)
			trail.visible = t < TRAIL.to + TRAIL.life;
		}

		const mesh = shadow.current;
		if (mesh) {
			/// (à sa place, ses pieds sont un peu au-dessus du parquet : l'ombre y monte
			/// pendant le saut. Sur téléphone, on les voit sous le bureau.)
			const ground = THREE.MathUtils.lerp(FLOOR_Y, MILO_SPOT.y, ease(t, TAKEOFF_AT, LAND_AT));
			const height = Math.max(0, entrance.position.y - ground) / SHADOW.fadesAt;
			mesh.position.set(entrance.position.x, ground + 0.016, entrance.position.z);
			mesh.scale.setScalar(SHADOW.width * (1 + height * 0.5));
			(mesh.material as THREE.MeshBasicMaterial).opacity = SHADOW.opacity * Math.max(0, 1 - height);
		}
	});

	if (over) return null;
	return (
		<>
			<primitive object={fx.grains} />
			{fx.trails.map((trail, i) => (
				<primitive key={i} object={trail} />
			))}
			<mesh ref={shadow} rotation-x={-Math.PI / 2} renderOrder={1}>
				<planeGeometry args={[1, 1]} />
				<meshBasicMaterial map={shade} color="#2A1406" transparent opacity={0} depthWrite={false} toneMapped={false} />
			</mesh>
		</>
	);
};

export default EntranceFx;
