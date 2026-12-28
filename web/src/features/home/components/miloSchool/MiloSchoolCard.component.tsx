import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useReducedMotion } from "framer-motion";
import { Mail, MessageCircle, Target } from "lucide-react";
import { ROUTES } from "@shared/constants/routes";
import {
	createMiloSchoolBridge,
	inClassroom,
	schoolScene,
	type MiloSchoolFocus,
	type MiloSchoolPart,
	type MissionsSummary,
} from "@features/home/components/miloSchool/miloSchool.bridge";
import {
	BACK_LINE,
	ENTER_LINE,
	INVITE_LINES,
	POKE_CLIPS,
	POKE_LINES,
	greetingLine,
	idleLines,
	mailHint,
	missionsHint,
	type MiloSchoolContext,
} from "@features/home/utils/miloSchool.talk";
import MiloSchoolScene3D from "@features/home/components/miloSchool/MiloSchoolScene3D.component";
import { NARROW_ASPECT, WIDE_ASPECT, likelyNarrow } from "@features/home/components/miloSchool/miloSchool.plan";
import { homeSeasonLines, resolveHomeNight } from "@features/home/utils/homeTheme";
import "@features/home/styles/MiloSchool.css";
import { versioned } from "@shared/utils/assetVersion";
import { holdBackgroundWork } from "@shared/utils/quietMoment";
import { isWebGLAvailable } from "@shared/utils/webgl";
import { IRIS_CLOSE_MS, afterLiveTime, closeIris, irisClosed, openIris } from "@shared/utils/irisTransition";

/// L'accueil de l'élève, en grand : Milo devant sa salle de classe. La porte
/// mène à la discussion, la pancarte aux missions du jour, la boîte aux
/// lettres aux actualités.

/// Rythme de la bulle
const LINE_EVERY_MS = 8000;
const TYPE_MS = 26;
/// Durée d'une chatouille avant de reprendre le fil
const POKE_MS = 3000;
/// Laisse le temps de passer du bouton à la porte sans que celle-ci claque
const CLOSE_DELAY_MS = 260;
/// Entrée en classe : un rideau en cercle, comme dans les dessins animés, se
/// referme sur Milo quand il arrive à la porte ; il l'encadre un instant dans
/// l'embrasure, puis l'écran devient noir quand il entre, et on change de page
/// (la salle de classe rouvre le rideau sur son écran de chargement)
const irisDelay = (entryMs: number) => Math.max(0, entryMs + 80 - IRIS_CLOSE_MS);
/// Retour de la classe, rideau fermé : si l'école n'est pas prête dans ce
/// délai (page rechargée en classe…), il se rouvre sur l'affiche d'attente
const IRIS_WAIT_MS = 600;
/// Les portraits de Milo (menu, bulles…) attendent que l'école soit en place :
/// dessinés pendant qu'elle arrive, ils la faisaient saccader. Attente maximale
const PORTRAITS_WAIT_MS = 9000;
/// Marge gardée sous les pieds de Milo, en bas d'écran
const BOTTOM_MARGIN_PX = 28;
/// Milo ressort de la classe : la scène prévient quand il est arrivé ; au cas
/// où elle ne tournerait pas (onglet en arrière-plan…), on n'attend pas plus
const EXIT_FALLBACK_MS = 9000;
/// Posée sur <html> pendant l'entrée en classe : le menu s'efface et la scène
/// prend tout l'écran (voir Home.css)
const ENTERING_CLASS = "hp-entering-class";

type Mode = "idle" | "invite" | "poke" | "enter" | "exit";
type DoorSource = "button" | "door";

const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

/** Texte qui s'écrit lettre à lettre (affiché d'un coup si mouvements réduits) */
function useTypewriter(text: string, instant: boolean) {
	const [count, setCount] = useState(instant ? text.length : 0);
	useEffect(() => {
		if (instant) {
			setCount(text.length);
			return;
		}
		setCount(0);
		const id = window.setInterval(() => {
			setCount((current) => {
				if (current >= text.length) {
					window.clearInterval(id);
					return current;
				}
				return current + 1;
			});
		}, TYPE_MS);
		return () => window.clearInterval(id);
	}, [text, instant]);
	return text.slice(0, count);
}

export interface MiloSchoolCardProps extends MiloSchoolContext {
	/** Titre d'accueil (« Bonsoir, Tinky ! 🌙 ») */
	missions: MissionsSummary;
	onOpenMissions: () => void;
	onOpenNews: () => void;
	/** Gros plan en cours : la caméra s'approche de la pancarte ou de la boîte aux lettres */
	focus?: MiloSchoolFocus | null;
	/** Ce qui s'affiche par-dessus la scène pendant un gros plan (missions, lettre) */
	children?: React.ReactNode;
}

const MiloSchoolCard: React.FC<MiloSchoolCardProps> = ({
	missions,
	onOpenMissions,
	onOpenNews,
	focus = null,
	children,
	...context
}) => {
	const { firstName, streak, weakSubject, pendingMissions, unreadNews = 0 } = context;
	const navigate = useNavigate();
	const reducedMotion = Boolean(useReducedMotion());
	/// L'élève revient de la classe : Milo y est encore, il va en ressortir
	const [comingBack] = useState(() => inClassroom.get() && !reducedMotion);
	const [bridge] = useState(() => {
		const created = createMiloSchoolBridge();
		if (comingBack) {
			created.phase = "exiting";
			created.doorOpen = true;
		}
		/// Mouvements réduits : la scène est déjà en place, rien n'arrive par la
		/// droite. De même au retour de la classe derrière le rideau en cercle :
		/// il se rouvre sur Milo à la porte, sans attendre que l'école arrive.
		if (reducedMotion || (comingBack && irisClosed())) {
			created.arrival = Number.POSITIVE_INFINITY;
			created.arrived = true;
		}
		return created;
	});
	/// Milo est arrivé à sa place (la scène entre par la droite à chaque visite) :
	/// sa bulle s'affiche et ses phrases commencent
	const [landed, setLanded] = useState(() => bridge.arrived);

	const cardRef = useRef<HTMLElement>(null);

	/// Retour sur l'accueil : la scène 3D est restée prête, elle s'affiche aussitôt
	// Sans WebGL (ou si un fichier de l'école n'arrive pas), la scène ne se signalera
	// jamais prête : l'accueil s'affiche tout de suite, avec ses boutons
	const [webgl, setWebgl] = useState(() => isWebGLAvailable() && !schoolScene.failed);
	const [loaded, setLoaded] = useState(() => schoolScene.ready || !webgl);
	const [visible, setVisible] = useState(true);
	/// Forme de la scène : `wide`, toute la cour est dans le cadre ; sinon la boîte
	/// aux lettres en sort, et des boutons prennent le relais. `narrow` : la
	/// pancarte vient tout contre la porte pour rester visible
	const [wide, setWide] = useState(true);
	const [narrow, setNarrow] = useState(likelyNarrow);
	const [night, setNight] = useState(() => resolveHomeNight());

	const [mode, setMode] = useState<Mode>(comingBack ? "exit" : "idle");
	const [line, setLine] = useState(() => (comingBack ? BACK_LINE : greetingLine(context)));
	/// Élément de la scène sous la souris (le dernier signalé fait foi)
	const [hovered, setHovered] = useState<MiloSchoolPart | null>(null);
	const doorSources = useRef(new Set<DoorSource>());
	const invites = useRef(0);
	const closeTimer = useRef<number | undefined>(undefined);
	const timers = useRef<number[]>([]);
	const mounted = useRef(true);

	const talk = useMemo(
		() => ({ firstName, streak, weakSubject, pendingMissions, unreadNews }),
		[firstName, streak, weakSubject, pendingMissions, unreadNews],
	);
	/// (plus les phrases de la saison : neige, Noël… cf. homeTheme.ts)
	const lines = useMemo(() => [...idleLines(talk), ...homeSeasonLines({ narrow })], [talk, narrow]);
	/// Au survol de la pancarte ou de la boîte aux lettres, Milo les commente ;
	/// sinon la bulle suit son fil
	const hinting = mode === "idle" && (hovered === "missions" || hovered === "mail");
	/// (espace insécable avant « ? » et « ! » : ils ne passent pas seuls à la ligne)
	const bubbleText = (hinting ? (hovered === "missions" ? missionsHint(talk) : mailHint(talk)) : line).replace(
		/ (?=[?!:;])/g,
		"\u00a0",
	);
	const shown = useTypewriter(landed ? bubbleText : "", reducedMotion);

	/* ------------------------------------------------ taille, visibilité, ambiance */

	useEffect(() => {
		const card = cardRef.current;
		if (!card) return;
		/// Écran large ou étroit : la scène recadre, l'interface suit
		const measure = () => {
			bridge.bottomPx = BOTTOM_MARGIN_PX;
			/// (en entrant en classe, la scène s'élargit sous le menu : rien ne change de place)
			if (bridge.phase === "entering") return;
			const aspect = card.clientWidth / Math.max(card.clientHeight, 1);
			bridge.wide = aspect >= WIDE_ASPECT;
			setWide(bridge.wide);
			setNarrow(aspect < NARROW_ASPECT);
		};
		const resize = new ResizeObserver(measure);
		resize.observe(card);
		measure();
		/// Rendu en pause quand la page n'est pas à l'écran (onglet, défilement)
		const onScreen = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.02 });
		onScreen.observe(card);
		return () => {
			resize.disconnect();
			onScreen.disconnect();
		};
	}, [bridge]);

	useEffect(() => {
		const id = window.setInterval(() => setNight(resolveHomeNight()), 5 * 60_000);
		return () => window.clearInterval(id);
	}, []);

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	useEffect(
		() => () => {
			window.clearTimeout(closeTimer.current);
			timers.current.forEach((id) => window.clearTimeout(id));
			document.documentElement.classList.remove(ENTERING_CLASS);
		},
		[],
	);

	/// Milo arrive par la droite avec son école ; il salue (la scène s'en
	/// charge) et prend la parole une fois posé
	useEffect(() => {
		bridge.onArrived = () => setLanded(true);
		if (bridge.arrived) setLanded(true);
		return () => {
			bridge.onArrived = null;
		};
	}, [bridge]);

	useEffect(() => {
		if (landed || !webgl) return;
		return holdBackgroundWork(PORTRAITS_WAIT_MS);
	}, [landed, webgl]);

	/// Retour de la classe : une fois la scène affichée, Milo ressort en
	/// marchant ; la scène referme la porte et le ramène à sa place
	useEffect(() => inClassroom.set(false), []);
	/// Retour de la classe, rideau en cercle fermé (cf. irisTransition) : il se
	/// rouvre, vite, sur Milo qui ressort (ci-dessous) ; sans sortie de Milo,
	/// ou si l'école tarde, depuis le centre de l'écran
	useEffect(() => {
		if (!irisClosed() || (comingBack && loaded)) return;
		if (!comingBack) {
			openIris(undefined, { fast: true });
			return;
		}
		return afterLiveTime(IRIS_WAIT_MS, () => openIris(undefined, { fast: true }));
	}, [comingBack, loaded]);
	useEffect(() => {
		if (mode !== "exit" || !loaded) return;
		openIris(() => bridge.iris, { fast: true });
		const done = () => {
			bridge.onExitDone = null;
			setMode((current) => (current === "exit" ? "idle" : current));
			setLine(greetingLine(talk));
		};
		bridge.onExitDone = done;
		const id = window.setTimeout(done, EXIT_FALLBACK_MS);
		return () => {
			window.clearTimeout(id);
			bridge.onExitDone = null;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- une seule fois, à la sortie de Milo
	}, [mode, loaded]);

	/// Gros plan demandé par la page : la caméra suit
	useEffect(() => {
		bridge.focus = focus;
	}, [bridge, focus]);

	const setRoot = useCallback(
		(el: HTMLElement | null) => {
			cardRef.current = el;
			bridge.root = el;
		},
		[bridge],
	);

	const setBubble = useCallback(
		(el: HTMLDivElement | null) => {
			bridge.bubble = el;
		},
		[bridge],
	);

	/* ------------------------------------------------ la bulle */

	/// Au repos, Milo fait la conversation
	useEffect(() => {
		if (mode !== "idle" || hinting || !loaded || !landed || reducedMotion) return;
		let index = 0;
		const id = window.setInterval(() => {
			index = (index + 1) % lines.length;
			setLine(lines[index]);
		}, LINE_EVERY_MS);
		return () => window.clearInterval(id);
	}, [mode, hinting, loaded, landed, lines, reducedMotion]);

	/// Minuteries annulées au démontage (`later` ne lit que des refs)
	const later = (fn: () => void, ms: number) => {
		timers.current.push(window.setTimeout(fn, ms));
	};

	/* ------------------------------------------------ la porte */

	const openDoor = useCallback(() => {
		window.clearTimeout(closeTimer.current);
		if (bridge.phase === "entering" || bridge.phase === "exiting") return;
		if (bridge.phase !== "inviting") {
			bridge.phase = "inviting";
			bridge.doorOpen = true;
			setLine(INVITE_LINES[invites.current++ % INVITE_LINES.length]);
			setMode("invite");
		}
	}, [bridge]);

	const closeDoor = useCallback(() => {
		window.clearTimeout(closeTimer.current);
		closeTimer.current = window.setTimeout(() => {
			if (bridge.phase !== "inviting" || doorSources.current.size) return;
			bridge.phase = "idle";
			bridge.doorOpen = false;
			setMode("idle");
			setLine(pick(lines));
		}, CLOSE_DELAY_MS);
	}, [bridge, lines]);

	const hoverDoor = useCallback(
		(source: DoorSource, on: boolean) => {
			if (on) doorSources.current.add(source);
			else doorSources.current.delete(source);
			if (doorSources.current.size) openDoor();
			else closeDoor();
		},
		[openDoor, closeDoor],
	);

	/** Milo file en classe, la porte se referme derrière lui, et on le rejoint */
	const enterClassroom = useCallback(() => {
		if (bridge.phase === "entering" || bridge.phase === "exiting") return;
		/// Au retour sur l'accueil, Milo ressortira de la classe
		inClassroom.set(true);
		if (reducedMotion || !loaded) {
			navigate(ROUTES.MILO);
			return;
		}
		window.clearTimeout(closeTimer.current);
		/// La porte reste ouverte : la caméra s'y engouffre derrière Milo
		const rect = cardRef.current?.getBoundingClientRect();
		bridge.cover = rect ? { width: rect.width, height: rect.height } : null;
		bridge.iris = null;
		bridge.phase = "entering";
		bridge.doorOpen = true;
		document.documentElement.classList.add(ENTERING_CLASS);
		setLine(ENTER_LINE);
		setMode("enter");
		/// (le rideau suit la tête de Milo, que la scène écrit dans le pont)
		later(() => {
			void closeIris(() => bridge.iris).then(() => {
				if (mounted.current) navigate(ROUTES.MILO);
				else openIris();
			});
		}, irisDelay(bridge.entryMs));
	}, [bridge, loaded, navigate, reducedMotion]);

	const poke = useCallback(() => {
		if (bridge.phase !== "idle") return;
		bridge.reactions.push(pick(POKE_CLIPS));
		setLine(pick(POKE_LINES));
		setMode("poke");
		later(() => {
			setMode((current) => (current === "poke" ? "idle" : current));
		}, POKE_MS);
	}, [bridge]);

	/// Ce que la scène 3D remonte : survol et clics
	useEffect(() => {
		bridge.onHover = (part: MiloSchoolPart | null) => {
			setHovered(part);
			hoverDoor("door", part === "door");
		};
		bridge.onPick = (part: MiloSchoolPart) => {
			/// Pendant un gros plan, la scène attend qu'on recule ; pendant
			/// l'arrivée, que tout soit en place
			if (bridge.focus || !bridge.arrived) return;
			if (part === "door") enterClassroom();
			else if (part === "milo") poke();
			else if (part === "missions") onOpenMissions();
			else onOpenNews();
		};
		return () => {
			bridge.onHover = null;
			bridge.onPick = null;
		};
	}, [bridge, hoverDoor, enterClassroom, poke, onOpenMissions, onOpenNews]);

	const handleReady = useCallback(() => setLoaded(true), []);
	const handleFailed = useCallback(() => {
		setWebgl(false);
		setLoaded(true);
	}, []);

	const entering = mode === "enter";
	const exiting = mode === "exit";
	const missionsLabel =
		missions.total > 0 ? `Missions du jour, ${missions.done} sur ${missions.total} terminées` : "Missions du jour";

	return (
		<section
			ref={setRoot}
			className={[
				"ecl-card",
				focus && "is-focused",
				loaded && "is-loaded",
				!webgl && "no-webgl",
				loaded && landed && "is-landed",
				wide ? "is-wide" : "is-narrow",
				night > 0.5 && "is-night",
				mode === "invite" && "is-open",
				entering && "is-entering",
				hovered !== null && "is-pointing",
			]
				.filter(Boolean)
				.join(" ")}
			aria-label="Accueil : Milo devant sa salle de classe"
		>
			<div className="ecl-stage" aria-hidden="true">
				{/* Affiche dans la charte, le temps que la 3D charge (et à sa place
				    quand elle est indisponible) : crème à pois, soleil feu, Milo */}
				<div className="ecl-placeholder">
					<span className="ecl-placeholder-sun" />
					<img src={versioned("/landing/milo/milo-adopt.webp")} alt="" className="ecl-placeholder-milo" draggable={false} />
					{webgl && (
						<span className="ecl-placeholder-wait">
							<i />
							Milo arrive…
						</span>
					)}
				</div>
				<MiloSchoolScene3D
					bridge={bridge}
					active={visible}
					reducedMotion={reducedMotion}
					gaze={!entering && !exiting}
					night={night}
					narrow={narrow}
					missions={missions}
					unreadNews={unreadNews}
					onReady={handleReady}
					onFailed={handleFailed}
				/>
			</div>

			{/* Titre Luckiest avec un seul mot en orange, puis le chapeau.
			    Plus de « Bon après-midi » : Milo salue déjà dans sa bulle. */}
			<header className="ecl-hello">
				<div className="ecl-hello-titles">
					<h1 className="ecl-hello-title">
						Salut <span className="ecl-hl">{firstName}</span> !
					</h1>
					<p className="ecl-hello-sub">Entre en classe, relève tes missions ou ouvre ton courrier.</p>
				</div>
			</header>

			{/* Raccourcis : visibles sur écran étroit (la boîte aux lettres est
			    hors cadre), et toujours atteignables au clavier */}
			<nav className="ecl-quick" aria-label="Discussion, missions et actualités">
				<button
					type="button"
					className="ecl-quick-btn is-main"
					onClick={enterClassroom}
					onPointerEnter={() => hoverDoor("button", true)}
					onPointerLeave={() => hoverDoor("button", false)}
					onFocus={() => hoverDoor("button", true)}
					onBlur={() => hoverDoor("button", false)}
					aria-label={`Discuter avec Milo, ${firstName}`}
				>
					<MessageCircle size={18} strokeWidth={2.6} aria-hidden="true" />
					<span>Discuter</span>
				</button>
				<button type="button" className="ecl-quick-btn" onClick={onOpenMissions} aria-label={missionsLabel}>
					<Target size={18} strokeWidth={2.6} aria-hidden="true" />
					<span>Missions</span>
				</button>
				<button
					type="button"
					className="ecl-quick-btn"
					onClick={onOpenNews}
					aria-label={unreadNews > 0 ? `Actualités, ${unreadNews} non lues` : "Actualités"}
				>
					<Mail size={18} strokeWidth={2.6} aria-hidden="true" />
					<span>Courrier</span>
					{unreadNews > 0 && <b className="ecl-quick-count">{unreadNews}</b>}
				</button>
			</nav>

			<div
				ref={setBubble}
				className={`ecl-bubble${mode === "invite" || entering ? " is-loud" : ""}`}
				aria-hidden="true"
			>
				<span>{shown}</span>
				<span className="ecl-bubble-rest">{bubbleText.slice(shown.length)}</span>
			</div>

			{children}
		</section>
	);
};

export default MiloSchoolCard;
