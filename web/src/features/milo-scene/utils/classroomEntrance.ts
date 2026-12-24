import * as THREE from "three";

/// Entrée en classe : à chaque arrivée dans la salle, la porte du fond
/// s'entrouvre, Milo passe la tête et fait coucou ; il ouvre en grand, court
/// dans l'allée, freine, et saute en salto par-dessus la table du premier rang
/// jusqu'à sa place devant le tableau. La caméra, tournée vers la porte, recule
/// devant lui jusqu'au bureau de l'élève.
///
/// Ici : le trajet et le minutage, sans rendu. Le temps `t` avance dans la
/// scène 3D ; tout le reste (Milo, la porte, la caméra, les effets) se déduit
/// de lui, si bien que passer l'intro revient à avancer ce temps.

/** Milo à sa place devant le tableau (pose de la salle de classe) */
export const MILO_SPOT = new THREE.Vector3(2.2, -2.3, 1.4);
export const MILO_REST_YAW = -0.4;
export const MILO_SCALE = 0.45;
/// Le parquet. À sa place, Milo est un peu plus haut (ses pieds sont cachés
/// par le bureau de l'élève) : son saut l'y dépose.
export const FLOOR_Y = -2.5;

/// Ses gestes viennent d'un clip animé sur place, « ClassEntrance »
/// (tools/milo-blender/class_entrance.py) : le site le déplace. Images clés (24
/// par seconde) et vitesse de course sont celles du clip, sinon ses pieds
/// glisseraient : changer un nombre ici, c'est le changer là-bas.
export const ENTRANCE_CLIP = "ClassEntrance";
const at = (frame: number) => frame / 24;
/** Vitesse de course (unités / s) */
const RUN_SPEED = 5;
/** Il s'élance dans l'embrasure */
export const DASH_AT = at(32);
/// … il est lancé
const CRUISE_AT = at(37);
/** Il freine des deux pieds */
export const BRAKE_AT = at(70);
/** … et s'arrête, tout ramassé */
export const STOP_AT = at(77);
export const TAKEOFF_AT = at(80);
export const LAND_AT = at(101);
/** Ta-da ! */
export const TADA_AT = at(112);
/** La caméra est au bureau de l'élève : Milo finit sa pose, la leçon peut commencer */
export const ENTRANCE_END = at(130);
/// Intro passée : il est déjà à sa place, il finit juste son « ta-da »
const SKIP_TO = at(118);
/** Ses pieds touchent le sol pendant la course : [image, côté (1 : sa gauche)] */
export const FOOTFALLS: readonly (readonly [number, 1 | -1])[] = [
	[at(35), -1],
	[at(40), 1],
	[at(45), -1],
	[at(50), 1],
	[at(55), -1],
	[at(60), 1],
	[at(65), -1],
];

const clamp01 = (x: number) => THREE.MathUtils.clamp(x, 0, 1);
/** 0 avant `a`, 1 après `b`, en douceur entre les deux */
export const ease = (t: number, a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);
const easeOutBack = (x: number, s: number) => 1 + (s + 1) * (x - 1) ** 3 + s * (x - 1) ** 2;
/// Angle ramené dans [-π, π]
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/// D'une direction à l'autre, par le plus court
const turn = (from: number, to: number, k: number) => from + wrap(to - from) * k;

/// La porte : elle s'entrouvre, il l'ouvre en grand en s'élançant (elle rebondit
/// au bout de ses gonds), puis elle claque derrière lui
const DOOR = {
	ajar: [at(1), at(10), 0.7],
	wide: [at(29), at(36)],
	shut: [at(52), at(60)],
} as const;

/// Trajet (x, z) : du jardin, par la porte, dans l'allée de droite, jusqu'à
/// hauteur de la table du premier rang. Il passe à égale distance des montants
/// de la porte. Il finit sa course au bout de la courbe et part du point qui
/// s'en trouve à la distance qu'il parcourt dans le clip.
const PATH = new THREE.CatmullRomCurve3(
	[
		[8.6, 13.4],
		[8.4, 12.6],
		[7.95, 11.35],
		[7, 10.55],
		[6.05, 9.65],
		[5.75, 8.3],
		[5.7, 6.7],
		[5.45, 5.15],
	].map(([x, z]) => new THREE.Vector3(x, FLOOR_Y, z)),
	false,
	"centripetal",
);
const PATH_LENGTH = PATH.getLength();

/** Distance parcourue à l'instant `t` : départ et freinage progressifs */
function runDistance(t: number) {
	if (t <= DASH_AT) return 0;
	const ramp = CRUISE_AT - DASH_AT;
	if (t < CRUISE_AT) return (RUN_SPEED * (t - DASH_AT) ** 2) / (2 * ramp);
	const cruised = Math.min(t, BRAKE_AT) - CRUISE_AT;
	const slide = STOP_AT - BRAKE_AT;
	const braked = THREE.MathUtils.clamp(t - BRAKE_AT, 0, slide);
	return RUN_SPEED * (ramp / 2 + cruised + braked - (braked * braked) / (2 * slide));
}
const RUN_START = PATH_LENGTH - runDistance(STOP_AT);
const pathShare = (t: number) => THREE.MathUtils.clamp((RUN_START + runDistance(t)) / PATH_LENGTH, 0, 1);

/** Où il se trouve sur son trajet, au sol, pendant la course */
export const runPosition = (t: number, out: THREE.Vector3) => PATH.getPointAt(pathShare(t), out);
/// Direction de la course (lissée : il ne pivote pas d'un coup dans les virages)
const tmp = { before: new THREE.Vector3(), after: new THREE.Vector3() };
const HEADING_SPAN = 0.35 / PATH_LENGTH;
/** Direction dans laquelle il court (radians, autour de la verticale) */
export function runHeading(t: number) {
	const u = pathShare(t);
	PATH.getPointAt(Math.max(0, u - HEADING_SPAN), tmp.before);
	PATH.getPointAt(Math.min(1, u + HEADING_SPAN), tmp.after);
	return Math.atan2(tmp.after.x - tmp.before.x, tmp.after.z - tmp.before.z);
}

export const TAKEOFF_POINT = PATH.getPointAt(1, new THREE.Vector3());
/// Hauteur du saut au-dessus de la ligne droite entre l'envol et sa place
const LEAP_HEIGHT = 2.1;
/// Dans l'embrasure, il est tourné vers l'élève ; pour sauter, vers sa place
const PEEK_YAW = THREE.MathUtils.degToRad(-128);
const LEAP_YAW = Math.atan2(MILO_SPOT.x - TAKEOFF_POINT.x, MILO_SPOT.z - TAKEOFF_POINT.z);
/** Milieu de son corps, au-dessus de ses pieds : le salto tourne autour */
export const BODY_CENTER = 3.4 * MILO_SCALE;
/// Le salto (un tour en avant) commence une fois ses pieds décollés et finit
/// jambes dépliées ; il se tourne vers l'élève en redescendant
const FLIP = [at(81.5), at(97.5)] as const;
const TURN = [at(87), at(100)] as const;

/** Point de son saut, `s` de 0 (envol) à 1 (réception) : position de ses pieds, debout */
export function leapPosition(s: number, out: THREE.Vector3) {
	out.lerpVectors(TAKEOFF_POINT, MILO_SPOT, s);
	out.y += LEAP_HEIGHT * 4 * s * (1 - s);
	return out;
}

/** Comment il est tourné pendant le saut : salto (radians, vers l'avant) et direction */
export function leapTurn(t: number) {
	return {
		flip: Math.PI * 2 * ease(t, FLIP[0], FLIP[1]),
		yaw: turn(LEAP_YAW, MILO_REST_YAW, ease(t, TURN[0], TURN[1])),
	};
}

export type EntrancePhase = "entering" | "landed" | "done";

export interface Entrance {
	/** Secondes écoulées depuis le début de l'entrée */
	t: number;
	/** Pas d'entrée (cf. cancelEntrance) : tout est déjà en place, rien ne bouge */
	instant: boolean;
	/** Intro passée par l'élève : ni secousse ni poussière à l'atterrissage */
	skipped: boolean;
	phase: EntrancePhase;
	/** Position de Milo (monde) et son orientation */
	position: THREE.Vector3;
	yaw: number;
	/** Salto : rotation vers l'avant, autour du milieu de son corps */
	flip: number;
	/** Il s'étire en décollant (< 0) et s'écrase en se posant (> 0) */
	squash: number;
	/** Ouverture de la porte (0 : fermée, 1 : grande ouverte) */
	door: number;
	/** Dernier point visé par la caméra : la caméra de la classe en repart */
	look: THREE.Vector3;
}

function doorAt(t: number) {
	const { ajar, wide, shut } = DOOR;
	if (t >= shut[0]) {
		const c = clamp01((t - shut[0]) / (shut[1] - shut[0]));
		if (c < 1) return 1 - c ** 3;
		/// Elle claque contre le chambranle et rebondit à peine
		const after = t - shut[1];
		return Math.max(0, Math.sin(after * 26) * 0.05 * Math.exp(-after * 9));
	}
	const opened = ajar[2] * easeOutBack(clamp01((t - ajar[0]) / (ajar[1] - ajar[0])), 1.4);
	return THREE.MathUtils.lerp(opened, 1, easeOutBack(clamp01((t - wide[0]) / (wide[1] - wide[0])), 1.8));
}

/** Met à jour Milo et la porte d'après `entrance.t` */
export function sampleEntrance(e: Entrance) {
	const t = e.t;
	e.door = doorAt(t);
	e.flip = 0;
	e.squash = 0;

	if (t < TAKEOFF_AT) {
		e.phase = "entering";
		runPosition(t, e.position);
		/// (il garde le cap le temps de passer la porte : ses premiers pas contournent
		/// le montant, son corps n'a pas à zigzaguer)
		const heading = turn(PEEK_YAW, runHeading(t), ease(t, at(35), at(47)));
		e.yaw = turn(heading, LEAP_YAW, ease(t, at(69), at(78)));
		e.squash = -0.05 * ease(t, at(78.5), TAKEOFF_AT);
	} else if (t < LAND_AT) {
		e.phase = "entering";
		leapPosition((t - TAKEOFF_AT) / (LAND_AT - TAKEOFF_AT), e.position);
		Object.assign(e, leapTurn(t));
		e.squash = -0.05 * (1 - ease(t, TAKEOFF_AT, at(85))) - 0.03 * ease(t, at(96), LAND_AT);
	} else {
		e.phase = t < ENTRANCE_END ? "landed" : "done";
		e.position.copy(MILO_SPOT);
		e.yaw = MILO_REST_YAW;
		/// Il s'écrase un peu en touchant le sol, puis reprend sa forme
		const since = t - LAND_AT;
		if (!e.instant && !e.skipped && since < 0.5) e.squash = 0.09 * Math.sin(since * 20) * Math.exp(-since * 7);
	}
}

/** Pas d'entrée (mouvements réduits, animation indisponible) : Milo est déjà à sa place */
export function cancelEntrance(e: Entrance) {
	e.t = ENTRANCE_END;
	e.instant = true;
	sampleEntrance(e);
}

export function createEntrance(instant: boolean): Entrance {
	const entrance: Entrance = {
		t: 0,
		instant: false,
		skipped: false,
		phase: "entering",
		position: new THREE.Vector3(),
		yaw: 0,
		flip: 0,
		squash: 0,
		door: 0,
		look: new THREE.Vector3(),
	};
	if (instant) cancelEntrance(entrance);
	else sampleEntrance(entrance);
	return entrance;
}

/** L'élève passe l'intro : Milo est aussitôt à sa place, la caméra file au bureau */
export function skipEntrance(e: Entrance) {
	if (e.t >= LAND_AT) return;
	e.t = SKIP_TO;
	e.skipped = true;
}
