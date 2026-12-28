import React, { useCallback, useEffect, useRef, useState } from "react";
import Emoji3D from "@features/landing/ui/Emoji3D.component";
import { FILM_CHAPTERS, FILM_TITLE_END, SECTION_IDS } from "@features/landing/data/landing.data";
import { MEDIA_FILM_WIDE, gsap, prefersReducedMotion, useGSAP } from "@features/landing/lib/gsap";
import { versioned } from "@shared/utils/assetVersion";
import "@features/landing/components/Film/Film.css";

/// Le film de l'école, en arrière-plan plein écran : le même montage en deux
/// cadrages, large (16:9) et carré (téléphone, recadré plan par plan).
/// AV1 d'abord (deux fois plus léger), H.264 pour les navigateurs sans AV1.
/// « poster » est sa première image (le ciel) ; « still » montre l'école, pour
/// les visiteurs chez qui le film ne part pas tout seul.
const files = (name: string) => ({
	name,
	av1: versioned(`/landing/film/${name}-av1.mp4`),
	h264: versioned(`/landing/film/${name}.mp4`),
	poster: versioned(`/landing/film/${name}.webp`),
	still: versioned(`/landing/film/${name}-fixe.webp`),
});
const FILM = { wide: files("ecole"), square: files("ecole-tel") };

/// Rayon du hublot : il grandit pendant que la section monte (en % de la hauteur
/// de l'écran ; sous 50, le rond reste entier), puis s'ouvre d'un coup pour
/// couvrir l'écran (« open », en % de la diagonale, cf. clip-path circle())
const IRIS = { from: 20, to: 43, open: 58 };
/// Le hublot s'ouvre quand le haut de la section passe cette ligne
const IRIS_OPEN_AT = "top 42%";

/// Le film part quand la section occupe déjà la moitié de l'écran : on ne rate
/// pas son arrivée par le ciel. Il s'arrête quand il n'en reste presque rien : à
/// l'arrêt sous le manifeste, la section touche le bord de l'écran sans se voir
const START_RATIO = 0.5;
const STOP_RATIO = 0.01;

/// Économiseur de données du navigateur : on n'impose pas une vidéo
const savesData = () =>
	(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

/// Le film de présentation, rubrique « Pour les enfants » de la page : sous le
/// texte du manifeste, un hublot s'ouvre sur l'école de Milo. Rien n'est téléchargé avant que la section approche, et la
/// lecture s'arrête dès qu'elle quitte l'écran.
const Film: React.FC = () => {
	const root = useRef<HTMLElement>(null);
	const video = useRef<HTMLVideoElement>(null);
	const bars = useRef<(HTMLSpanElement | null)[]>([]);
	/// La section approche : on charge le film
	const [near, setNear] = useState(false);
	const [wide, setWide] = useState(() => window.matchMedia(MEDIA_FILM_WIDE).matches);
	const [playing, setPlaying] = useState(false);
	const [chapter, setChapter] = useState(0);
	/// Le titre accompagne la descente, puis laisse voir l'école
	const [titled, setTitled] = useState(true);
	/// Mouvements réduits, données économisées : c'est le visiteur qui lance
	const [calm] = useState(() => prefersReducedMotion() || savesData());
	/// Le film ne part pas tout seul : l'image d'attente montre l'école, pas le ciel
	const [still, setStill] = useState(calm);
	/// En pause par sa volonté : on ne relance pas le film dans son dos
	const held = useRef(calm);
	const visible = useRef(false);
	const film = wide ? FILM.wide : FILM.square;

	useEffect(() => {
		const media = window.matchMedia(MEDIA_FILM_WIDE);
		const onChange = () => setWide(media.matches);
		media.addEventListener("change", onChange);
		return () => media.removeEventListener("change", onChange);
	}, []);

	const play = useCallback(() => {
		/// Refusé par le navigateur (économie d'énergie du téléphone…) : le
		/// visiteur lance le film avec le bouton
		video.current?.play().catch((reason: DOMException) => {
			if (reason.name === "NotAllowedError") setStill(true);
		});
	}, []);

	useEffect(() => {
		const el = root.current;
		if (!el) return;
		const approach = new IntersectionObserver(
			([entry]) => {
				if (!entry.isIntersecting) return;
				setNear(true);
				approach.disconnect();
			},
			{ rootMargin: "120% 0px" },
		);
		const onScreen = new IntersectionObserver(
			([entry]) => {
				const player = video.current;
				if (entry.intersectionRatio >= START_RATIO) {
					visible.current = true;
					if (!held.current) play();
				} else if (entry.intersectionRatio < STOP_RATIO && visible.current) {
					/// Sorti de l'écran : à l'arrêt, prêt à recommencer du début
					visible.current = false;
					player?.pause();
					if (player && !held.current) player.currentTime = 0;
				}
			},
			{ threshold: [STOP_RATIO, START_RATIO] },
		);
		/// Jamais avant le premier défilement : quelle que soit la hauteur de
		/// l'écran, le film ne pèse pas sur l'ouverture de la page
		const arm = () => {
			if (window.scrollY < 10) return;
			window.removeEventListener("scroll", arm);
			approach.observe(el);
		};
		window.addEventListener("scroll", arm, { passive: true });
		arm();
		const stage = el.querySelector(".lp-film__stage");
		if (stage) onScreen.observe(stage);
		return () => {
			window.removeEventListener("scroll", arm);
			approach.disconnect();
			onScreen.disconnect();
		};
	}, [play]);

	/// Film (ou cadrage) qui vient d'arriver : il part s'il est déjà à l'écran
	useEffect(() => {
		if (near && visible.current && !held.current) play();
	}, [near, film, play]);

	/// Avancement du chapitre en cours : quatre fois par seconde, lissé par le CSS
	const onTimeUpdate = () => {
		const el = video.current;
		if (!el || !el.duration) return;
		const t = el.currentTime;
		let current = 0;
		FILM_CHAPTERS.forEach((item, i) => {
			if (t >= item.start) current = i;
		});
		setChapter(current);
		setTitled(t < FILM_TITLE_END);
		bars.current.forEach((bar, i) => {
			const from = FILM_CHAPTERS[i].start;
			const to = FILM_CHAPTERS[i + 1]?.start ?? el.duration;
			bar?.style.setProperty("--p", String(i < current ? 1 : i > current ? 0 : Math.min(1, (t - from) / (to - from))));
		});
	};

	const goTo = (index: number) => {
		const el = video.current;
		if (!el) return;
		el.currentTime = FILM_CHAPTERS[index].start + 0.05;
		held.current = false;
		play();
	};

	const toggle = () => {
		const el = video.current;
		if (!el) return;
		held.current = !el.paused;
		if (el.paused) play();
		else el.pause();
	};

	/// Le hublot monte avec la page, puis s'ouvre tout seul en plein écran
	useGSAP(
		() => {
			if (prefersReducedMotion()) return;
			const q = gsap.utils.selector(root);
			const mm = gsap.matchMedia();
			mm.add(MEDIA_FILM_WIDE, () => {
				const stage = q(".lp-film__stage")[0];
				gsap.fromTo(
					stage,
					{ "--rise": IRIS.from },
					{
						"--rise": IRIS.to,
						ease: "none",
						scrollTrigger: { trigger: root.current, start: "top 95%", end: IRIS_OPEN_AT, scrub: true },
					},
				);
				gsap.fromTo(
					stage,
					{ "--open": 0 },
					{
						"--open": IRIS.open,
						duration: 1,
						ease: "power2.inOut",
						/// Ouvert en grand, plus de découpe : la vidéo se joue sans masque
						onUpdate(this: gsap.core.Tween) {
							stage.classList.toggle("is-open", this.progress() === 1);
						},
						scrollTrigger: { trigger: root.current, start: IRIS_OPEN_AT, toggleActions: "play none none reverse" },
					},
				);
				return () => stage.classList.remove("is-open");
			});
		},
		{ scope: root },
	);

	return (
		<section
			className="lp-film"
			id={SECTION_IDS.kids}
			ref={root}
			data-fullscreen={wide || undefined}
			aria-labelledby="lp-film-title"
		>
			<div className="lp-film__stage">
				<h2 id="lp-film-title" className={`lp-display lp-film__title${titled ? " is-on" : ""}`}>
					Bienvenue à l'école de Milo
				</h2>
				<div className="lp-film__ring" aria-hidden="true" />
				<div className="lp-film__screen">
					<div className="lp-film__frame">
						<video
							key={film.name}
							ref={video}
							className="lp-film__video"
							poster={near ? (still ? film.still : film.poster) : undefined}
							muted
							loop
							playsInline
							preload={calm ? "none" : "auto"}
							disablePictureInPicture
							aria-label="Milo accueille l'élève dans son école, explique un cours au tableau, termine ses trois missions du jour, essaie des tenues et brandit son trophée le soir."
							onPlay={() => setPlaying(true)}
							onPause={() => setPlaying(false)}
							onTimeUpdate={onTimeUpdate}
						>
							{near && <source src={film.av1} type='video/mp4; codecs="av01.0.08M.10"' />}
							{/* Dernier recours : si elle échoue aussi, l'image de l'école reste */}
							{near && <source src={film.h264} type="video/mp4" onError={() => setStill(true)} />}
						</video>
					</div>
					<button
						type="button"
						className="lp-film__toggle"
						aria-label={playing ? "Mettre le film en pause" : "Lancer le film"}
						onClick={toggle}
					>
						<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor">
							{playing ? (
								<path d="M7 4.5h3a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1Zm7 0h3a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1Z" />
							) : (
								<path d="M7 4.9v14.2a1.2 1.2 0 0 0 1.8 1l11.4-7.1a1.2 1.2 0 0 0 0-2L8.8 3.9A1.2 1.2 0 0 0 7 4.9Z" />
							)}
						</svg>
					</button>
				</div>
				<ol className="lp-film__chapters">
					{FILM_CHAPTERS.map((item, i) => (
						<li key={item.title}>
							<button
								type="button"
								className={`lp-film__chapter${i === chapter ? " is-on" : ""}`}
								aria-current={i === chapter ? "step" : undefined}
								onClick={() => goTo(i)}
							>
								<Emoji3D name={item.icon} />
								<span className="lp-film__name">{item.title}</span>
								<span className="lp-film__text">{item.text}</span>
								<span
									className="lp-film__progress"
									aria-hidden="true"
									ref={(el) => {
										bars.current[i] = el;
									}}
								/>
							</button>
						</li>
					))}
				</ol>
				<p className="lp-film__caption" aria-hidden="true">
					{FILM_CHAPTERS[chapter].text}
				</p>
			</div>
			<div className="lp-film__wave" aria-hidden="true">
				<svg viewBox="0 0 1440 90" preserveAspectRatio="none">
					<path d="M0,40 C240,90 480,90 720,55 C960,20 1200,10 1440,45 L1440,90 L0,90 Z" />
				</svg>
			</div>
		</section>
	);
};

export default Film;
