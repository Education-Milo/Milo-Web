import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import HeroScene3D from "@features/landing/components/Hero/HeroScene3D.component";
import Emoji3D from "@features/landing/ui/Emoji3D.component";
import { HERO_BUBBLE_LINES, SECTION_IDS } from "@features/landing/data/landing.data";
import { MEDIA_DESKTOP_PIN, MEDIA_NO_PIN, SplitText, gsap, prefersReducedMotion, useGSAP } from "@features/landing/lib/gsap";
import { autoPlayPin } from "@features/landing/lib/autoPlayPin";
import { heroState } from "@features/landing/lib/heroState";
import { scrollToSection } from "@features/landing/lib/smoothScroll";
import "@features/landing/components/Hero/Hero.css";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/// Durée du décollage (s), joué d'un coup dès le premier scroll
const HERO_LAUNCH_DURATION = 3.1;

/// Dans la timeline : la fusée quitte le sol, puis sort de l'écran
const LIFT_OFF = 0.56;
const FLIGHT = 0.36;

/// Nuages soufflés au sol : décalage (px, vers le haut en négatif) et taille
const GROUND_PUFFS = [
	{ x: 0, y: 8, size: 170 },
	{ x: -96, y: 2, size: 150 },
	{ x: 98, y: 4, size: 156 },
	{ x: -182, y: 20, size: 124 },
	{ x: 186, y: 18, size: 118 },
	{ x: -54, y: -34, size: 116 },
	{ x: 58, y: -30, size: 122 },
	{ x: -250, y: 34, size: 80 },
	{ x: 252, y: 34, size: 86 },
];
/// Colonne de nuages laissée par la fusée : hauteur en part du vol, décalage
/// (px) et taille. C'est d'elle que sort « En route pour l'aventure ! ».
const COLUMN_PUFFS = [
	{ at: 0.055, x: 26, size: 158 },
	{ at: 0.1, x: -34, size: 164 },
	{ at: 0.145, x: 32, size: 152 },
	{ at: 0.19, x: -28, size: 166 },
	{ at: 0.235, x: 36, size: 150 },
	{ at: 0.28, x: -30, size: 156 },
	{ at: 0.325, x: 28, size: 140 },
	{ at: 0.37, x: -22, size: 128 },
];

/// Traits de vitesse : place dans l'écran (%), longueur (vh)
const SPEED_LINES = [
	{ left: 9, length: 22 },
	{ left: 21, length: 14 },
	{ left: 33, length: 26 },
	{ left: 65, length: 18 },
	{ left: 76, length: 28 },
	{ left: 90, length: 16 },
];

/// Bulle de Milo : les phrases s'écrivent puis s'effacent en boucle
function useTypedLines(lines: string[], enabled: boolean) {
	const [text, setText] = useState(lines[0]);
	useEffect(() => {
		if (!enabled) return;
		let cancelled = false;
		(async () => {
			await wait(1800);
			for (let index = 0; !cancelled; index++) {
				const line = lines[index % lines.length];
				for (let i = 0; i <= line.length && !cancelled; i++) {
					setText(line.slice(0, i));
					await wait(45);
				}
				await wait(2600);
				for (let i = line.length; i >= 0 && !cancelled; i--) {
					setText(line.slice(0, i));
					await wait(18);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [lines, enabled]);
	return text;
}

/// Isolée dans son composant : la frappe re-rend la bulle seule, pas la scène 3D
const HeroBubble: React.FC<{ enabled: boolean }> = ({ enabled }) => {
	const text = useTypedLines(HERO_BUBBLE_LINES, enabled);
	return (
		<div className="lp-hero__bubble" aria-live="polite">
			{text}
			<span className="lp-hero__caret" aria-hidden="true" />
		</div>
	);
};

const Hero: React.FC = () => {
	const root = useRef<HTMLElement>(null);
	const [reducedMotion] = useState(prefersReducedMotion);
	const [is3DReady, setIs3DReady] = useState(false);
	const onSceneReady = useCallback(() => setIs3DReady(true), []);

	// Position de la souris partagée avec la scène 3D
	useEffect(() => {
		const onMove = (e: PointerEvent) => {
			heroState.pointerX = e.clientX / window.innerWidth - 0.5;
			heroState.pointerY = e.clientY / window.innerHeight - 0.5;
		};
		window.addEventListener("pointermove", onMove);
		return () => window.removeEventListener("pointermove", onMove);
	}, []);

	useGSAP(
		(_, contextSafe) => {
			if (reducedMotion || !contextSafe) return;
			const q = gsap.utils.selector(root);

			/* Règle anti-saccades : l'intro et la sortie (lancée par le scroll) ne se
			   disputent jamais une propriété sans valeurs de départ explicites (fromTo).
			   Revenir en haut retrouve donc toujours l'état de repos, même si l'on a
			   scrollé pendant l'intro. */
			let intro: gsap.core.Timeline | null = null;
			let scrolled = false;
			const finishIntro = () => {
				scrolled = true;
				if (intro?.isActive()) intro.progress(1);
			};

			/* ---------- Entrée (après chargement des polices, pour un split juste) ---------- */
			const playIntro = contextSafe(() => {
				// Page rechargée au milieu du scroll : la sortie a déjà posé ses valeurs
				if (!root.current || scrolled || window.scrollY > 4) return;
				const split = SplitText.create(q(".lp-hero__title"), { type: "chars,words" });
				intro = gsap
					.timeline({ defaults: { ease: "back.out(1.7)" } })
					.from(split.chars, { y: "0.7em", opacity: 0, rotate: 12, scale: 0.6, duration: 0.8, stagger: 0.022 }, 0.1)
					.from(q("[data-hero-in]"), { opacity: 0, y: 26, duration: 0.7, stagger: 0.09, ease: "power3.out" }, "-=.55")
					.from(q(".lp-hero__sun"), { scale: 0.5, opacity: 0, duration: 1.1, ease: "elastic.out(1, .7)" }, 0.2)
					.from(q(".lp-hero__orbit"), { scale: 0.7, opacity: 0, duration: 1, ease: "power3.out" }, 0.35)
					.from(q(".lp-hero__bubble"), { opacity: 0, scale: 0.3, duration: 0.6 }, 0.9)
					.from(q(".lp-hero__floaty"), { opacity: 0, scale: 0, rotate: -40, duration: 0.8, stagger: 0.1 }, 0.6);
			});
			document.fonts.ready.then(playIntro);

			// Flottaison continue : sur l'image, pas sur son conteneur (animé par l'intro)
			q(".lp-hero__floaty img").forEach((el, i) =>
				gsap.to(el, { y: 16, rotate: i % 2 ? 8 : -8, duration: 3 + i * 0.4, repeat: -1, yoyo: true, ease: "sine.inOut" }),
			);

			const mm = gsap.matchMedia();

			/* ---------- Desktop : Milo décolle sur sa fusée, le soleil devient un portail ---------- */
			mm.add(MEDIA_DESKTOP_PIN, () => {
				const sun = q(".lp-hero__sun")[0];
				const stage = q(".lp-hero__stage")[0];
				// Échelle pour que le soleil couvre tout l'écran depuis son centre
				const sunScale = () => {
					const r = sun.getBoundingClientRect();
					const cx = r.left + r.width / 2;
					const cy = r.top + r.height / 2;
					const far = Math.max(
						Math.hypot(cx, cy),
						Math.hypot(window.innerWidth - cx, cy),
						Math.hypot(cx, window.innerHeight - cy),
						Math.hypot(window.innerWidth - cx, window.innerHeight - cy),
					);
					return (far * 2.1) / r.width;
				};
				const toCenter = () => {
					const r = stage.getBoundingClientRect();
					return window.innerWidth / 2 - (r.left + r.width / 2);
				};
				// Assez haut pour que la fusée et sa flamme sortent de l'écran
				const flyAway = () => -(window.innerHeight + stage.offsetHeight * 1.25);
				const ground = q(".lp-hero__puff--ground");
				const column = q(".lp-hero__puff--column");

				const launch = gsap
					.timeline({ defaults: { ease: "none" } })
					// La 3D suit la timeline, pas le scroll brut
					.fromTo(heroState, { progress: 0 }, { progress: 1, duration: 0.24 }, 0)
					.to(q(".lp-hero__copy"), { xPercent: -40, opacity: 0, ease: "power2.in", duration: 0.3 }, 0)
					.fromTo(q(".lp-hero__bubble"), { scale: 1, opacity: 1, rotate: 0 }, { scale: 0, opacity: 0, rotate: -25, duration: 0.2, ease: "power2.in" }, 0)
					.fromTo(q(".lp-hero__orbit"), { scale: 1, opacity: 1 }, { scale: 1.8, opacity: 0, duration: 0.3 }, 0)
					.to(q(".lp-hero__scroll-cue, .lp-hero__floats"), { opacity: 0, y: -80, duration: 0.15 }, 0)
					.to(stage, { x: toCenter, duration: 0.33, ease: "power2.inOut" }, 0.05)
					.to(q(".lp-hero__milo"), { scale: 1.2, duration: 0.2, ease: "power1.inOut" }, 0.26)
					.fromTo(sun, { scale: 1 }, { scale: sunScale, duration: 0.4, ease: "power2.in" }, 0.22)
					// La fusée pousse sous Milo, tousse, puis s'allume (cf. HeroRocket)
					.fromTo(heroState, { launch: 0 }, { launch: 0.3, duration: LIFT_OFF - 0.26 }, 0.26)
					// Le souffle du moteur gonfle les nuages au sol
					.fromTo(
						ground,
						{ scale: 0, x: 0, y: 30 },
						{
							scale: 1,
							x: (i) => GROUND_PUFFS[i].x,
							y: (i) => GROUND_PUFFS[i].y,
							duration: 0.13,
							stagger: 0.008,
							ease: "back.out(1.6)",
						},
						LIFT_OFF - 0.07,
					)
					// Envol : lent au départ, puis de plus en plus vite
					.to(heroState, { launch: 1, duration: FLIGHT }, LIFT_OFF)
					.to(q(".lp-hero__milo"), { y: flyAway, duration: FLIGHT, ease: "power2.in" }, LIFT_OFF)
					.to(q(".lp-hero__milo"), { rotate: -3, duration: 0.13, ease: "sine.inOut" }, LIFT_OFF)
					.to(q(".lp-hero__milo"), { rotate: 5, duration: FLIGHT - 0.13, ease: "sine.inOut" }, LIFT_OFF + 0.13)
					.fromTo(
						q(".lp-hero__speed i"),
						{ y: "-40vh" },
						{ y: "125vh", duration: 0.17, stagger: { each: 0.035, from: "random" }, ease: "power1.in" },
						LIFT_OFF + 0.08,
					);
				// Chaque nuage naît là où passe la fusée (même courbe que son envol),
				// puis la colonne s'ouvre et laisse la place au texte
				COLUMN_PUFFS.forEach(({ at, x }, i) => {
					const born = LIFT_OFF + FLIGHT * Math.cbrt(at) + 0.01;
					launch
						.fromTo(
							column[i],
							{ scale: 0, x: x * 0.3, y: () => flyAway() * at },
							{ scale: 1, x, y: () => flyAway() * at, duration: 0.07, ease: "back.out(1.8)" },
							born,
						)
						.to(column[i], { scale: 0, x: x * 6, duration: 0.1, ease: "power2.in" }, Math.max(born + 0.06, 0.78 + i * 0.01));
				});
				launch
					.to(ground, { scale: 0, x: (i) => GROUND_PUFFS[i].x * 1.7, duration: 0.14, stagger: 0.006, ease: "power2.in" }, 0.8)
					// Le dégradé plein écran prend le relais du soleil : posé derrière lui
					// quand il couvre l'écran, il se découvre sans que la couleur pâlisse
					.set(q(".lp-hero__fill"), { opacity: 1 }, 0.62)
					.fromTo(sun, { opacity: 1 }, { opacity: 0, duration: 0.1, immediateRender: false }, 0.62)
					.fromTo(q(".lp-hero__portal"), { opacity: 0, scale: 0.4, rotate: -6 }, { opacity: 1, scale: 1, rotate: 0, duration: 0.18, ease: "back.out(2)" }, 0.88)
					.to(q(".lp-hero__portal"), { opacity: 0, yPercent: -40, scale: 1.1, duration: 0.13, ease: "power2.in" }, 1.13);

				// Le décollage se joue en entier dès le premier coup de molette
				const stopLaunch = autoPlayPin(launch, {
					trigger: root.current,
					start: "top top",
					end: "+=200%",
					duration: HERO_LAUNCH_DURATION,
					invalidateOnRefresh: true,
					onPlay: finishIntro,
				});

				return () => {
					stopLaunch();
					heroState.progress = 0;
					heroState.launch = 0;
				};
			});

			/* ---------- Téléphone, petit écran : le même décollage, au rythme du doigt ---------- */
			mm.add(MEDIA_NO_PIN, () => {
				const stage = q<HTMLElement>(".lp-hero__stage")[0];
				const ground = q(".lp-hero__puff--ground");
				// Il commence quand Milo est bien visible, au milieu de l'écran
				const hero = root.current as HTMLElement;
				const fromTop = stage.getBoundingClientRect().top - hero.getBoundingClientRect().top;
				const center = fromTop + stage.offsetHeight / 2;
				const start = gsap.utils.clamp(0.06, 0.4, (center - window.innerHeight * 0.55) / hero.offsetHeight);
				const liftOff = start + 0.2;
				// Écran étroit : les nuages restent près de la fusée
				const spread = Math.min(1, stage.offsetWidth / 580);
				gsap.timeline({
					defaults: { ease: "none" },
					scrollTrigger: {
						trigger: root.current,
						start: "top top",
						end: "bottom top",
						scrub: 0.5,
						onUpdate: (self) => self.progress > 0 && finishIntro(),
					},
				})
					.fromTo(heroState, { progress: 0 }, { progress: 1, duration: start + 0.1 }, 0)
					.fromTo(q(".lp-hero__bubble"), { scale: 1, opacity: 1 }, { scale: 0, opacity: 0, duration: 0.1 }, start)
					.fromTo(heroState, { launch: 0 }, { launch: 0.3, duration: liftOff - start }, start)
					.fromTo(
						ground,
						{ scale: 0, x: 0, y: 24 },
						{
							scale: spread * 0.9,
							x: (i) => GROUND_PUFFS[i].x * spread,
							y: (i) => GROUND_PUFFS[i].y * spread,
							duration: 0.12,
							stagger: 0.006,
							ease: "power2.out",
						},
						liftOff - 0.07,
					)
					.to(heroState, { launch: 1, duration: 1 - liftOff }, liftOff)
					.to(q(".lp-hero__milo"), { y: () => -window.innerHeight * 0.95, rotate: 4, duration: 1 - liftOff, ease: "power1.in" }, liftOff)
					.to(ground, { scale: 0, x: (i) => GROUND_PUFFS[i].x * spread * 1.6, duration: 0.2, stagger: 0.008, ease: "power1.in" }, liftOff + 0.14);

				return () => {
					heroState.progress = 0;
					heroState.launch = 0;
				};
			});
		},
		{ scope: root },
	);

	return (
		<section className="lp-hero" id={SECTION_IDS.concept} ref={root}>
			<div className="lp-hero__bg" aria-hidden="true">
				<div className="lp-hero__dots" />
				<div className="lp-hero__floats">
					<div className="lp-hero__floaty lp-hero__floaty--bulb">
						<Emoji3D name="light_bulb" />
					</div>
					<div className="lp-hero__floaty lp-hero__floaty--globe">
						<Emoji3D name="globe" />
					</div>
				</div>
			</div>

			{/* Dégradé de la charte, plein écran : relie le hero au manifeste */}
			<div className="lp-hero__fill" aria-hidden="true" />
			<div className="lp-hero__speed" aria-hidden="true">
				{SPEED_LINES.map(({ left, length }) => (
					<i key={left} style={{ left: `${left}%`, height: `${length}vh` }} />
				))}
			</div>

			<div className="lp-wrap lp-hero__grid">
				<div className="lp-hero__copy">
					<h1 className="lp-display lp-hero__title">
						Apprendre est un <span className="lp-hl">jeu d'enfant.</span>
					</h1>
					<p className="lp-lead" data-hero-in>
						Les révisions n'ont jamais été aussi amusantes qu'avec Milo. Chaque session devient une aventure
						ludique, interactive et faite pour toi.
					</p>
					<div className="lp-hero__actions" data-hero-in>
						<Link to="/register" className="lp-btn lp-btn--primary">
							Rejoindre l'aventure <ArrowRight size={22} />
						</Link>
						<a
							href={`#${SECTION_IDS.kids}`}
							className="lp-btn lp-btn--ghost"
							onClick={(e) => {
								if (scrollToSection(SECTION_IDS.kids)) e.preventDefault();
							}}
						>
							Visiter l'école
						</a>
					</div>
				</div>

				<div className={`lp-hero__stage${is3DReady ? " is-3d" : ""}`}>
					<div className="lp-hero__orbit" aria-hidden="true">
						<span className="lp-hero__orbit-ring">
							<i />
							<i />
						</span>
					</div>
					<div className="lp-hero__sun" aria-hidden="true" />
					<div className="lp-hero__smoke" aria-hidden="true">
						{COLUMN_PUFFS.map(({ at, size }) => (
							<i key={at} className="lp-hero__puff lp-hero__puff--column" style={{ width: size, height: size }} />
						))}
						{GROUND_PUFFS.map(({ x, size }) => (
							<i key={x} className="lp-hero__puff lp-hero__puff--ground" style={{ width: size, height: size }} />
						))}
					</div>
					<div className="lp-hero__milo">
						<HeroScene3D reducedMotion={reducedMotion} onReady={onSceneReady} />
					</div>
					<HeroBubble enabled={!reducedMotion} />
				</div>
			</div>

			<div className="lp-hero__portal" aria-hidden="true">
				En route pour
				<br />
				l'aventure !
			</div>

			<a
				href={`#${SECTION_IDS.manifesto}`}
				className="lp-hero__scroll-cue"
				onClick={(e) => {
					if (scrollToSection(SECTION_IDS.manifesto)) e.preventDefault();
				}}
			>
				<span className="lp-hero__mouse" aria-hidden="true" />
				Scrolle pour l'aventure
			</a>
		</section>
	);
};

export default Hero;
