import React, { useRef, useState } from "react";
import Emoji3D from "@features/landing/ui/Emoji3D.component";
import { APP_SCREENS, SECTION_IDS } from "@features/landing/data/landing.data";
import { gsap, prefersReducedMotion, useGSAP } from "@features/landing/lib/gsap";
import { revealTitle, revealUp } from "@features/landing/lib/animations";
import { versioned } from "@shared/utils/assetVersion";
import "@features/landing/components/AppScreens/AppScreens.css";

const FORMATS = {
	computer: { suffix: "", width: 1440, height: 900 },
	phone: { suffix: "-tel", width: 560, height: 1120 },
};

/// Glissement du doigt (px) à partir duquel on change d'écran
const SWIPE = 40;

interface FrameProps {
	format: keyof typeof FORMATS;
	/// Écrans à télécharger
	wanted: number[];
	/// Écrans ouverts, du plus ancien au plus récent : le dernier est affiché
	opened: number[];
}

/// Un cadre et ses images empilées. Celle qu'on vient de choisir n'apparaît
/// qu'une fois arrivée ; d'ici là, on voit toujours la précédente.
const Frame: React.FC<FrameProps> = ({ format, wanted, opened }) => {
	const { suffix, width, height } = FORMATS[format];
	const [loaded, setLoaded] = useState<number[]>([]);
	const current = opened[opened.length - 1];

	return (
		<div className={`lp-screens__frame lp-screens__frame--${format}`}>
			<div className="lp-screens__view">
				{wanted.map((i) => (
					<img
						key={APP_SCREENS[i].id}
						className={`lp-screens__image${loaded.includes(i) ? " is-loaded" : ""}${i === current ? " is-on" : ""}`}
						style={{ zIndex: opened.indexOf(i) + 1 }}
						src={versioned(`/landing/ecrans/${APP_SCREENS[i].id}${suffix}.webp`)}
						alt=""
						width={width}
						height={height}
						loading="lazy"
						decoding="async"
						draggable={false}
						onLoad={() => setLoaded((list) => [...list, i])}
					/>
				))}
			</div>
		</div>
	);
};

/// Les vrais écrans de l'app, sur ordinateur et sur téléphone, un onglet chacun.
/// Une image n'est téléchargée que si on vise son onglet (ou si on y arrive).
const AppScreens: React.FC = () => {
	const root = useRef<HTMLElement>(null);
	const tabs = useRef<(HTMLButtonElement | null)[]>([]);
	const touch = useRef({ x: 0, y: 0 });
	const [wanted, setWanted] = useState([0]);
	const [opened, setOpened] = useState([0]);
	const current = opened[opened.length - 1];
	const screen = APP_SCREENS[current];

	const want = (i: number) => setWanted((list) => (list.includes(i) ? list : [...list, i]));

	const open = (i: number) => {
		want(i);
		setOpened((list) => [...list.filter((n) => n !== i), i]);
		// Sur téléphone, la barre d'onglets suit l'écran affiché
		const tab = tabs.current[i];
		const bar = tab?.closest(".lp-screens__tabs");
		if (tab && bar) {
			bar.scrollTo({
				left: tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2,
				behavior: prefersReducedMotion() ? "auto" : "smooth",
			});
		}
	};

	const onKeyDown = (event: React.KeyboardEvent) => {
		const count = APP_SCREENS.length;
		const targets: Record<string, number> = {
			ArrowRight: (current + 1) % count,
			ArrowLeft: (current + count - 1) % count,
			Home: 0,
			End: count - 1,
		};
		const target = targets[event.key];
		if (target === undefined) return;
		event.preventDefault();
		open(target);
		tabs.current[target]?.focus({ preventScroll: true });
	};

	const onTouchEnd = (event: React.TouchEvent) => {
		const { clientX, clientY } = event.changedTouches[0];
		const dx = clientX - touch.current.x;
		// Un défilement de la page un peu de travers n'est pas un glissement
		if (Math.abs(dx) < 1.5 * Math.abs(clientY - touch.current.y)) return;
		if (dx < -SWIPE && current < APP_SCREENS.length - 1) open(current + 1);
		if (dx > SWIPE && current > 0) open(current - 1);
	};

	/// Les cadres se redressent en entrant à l'écran
	useGSAP(
		() => {
			if (prefersReducedMotion()) return;
			const q = gsap.utils.selector(root);
			revealTitle(q(".lp-screens__title")[0]);
			revealUp(q(".lp-screens__tabs"));
			// Repris à chaque passage de deux cadres à un seul (AppScreens.css) :
			// l'inclinaison finale du téléphone vient du CSS
			gsap.matchMedia().add({ both: "(min-width: 701px)", phone: "(max-width: 700px)" }, () => {
				const scrollTrigger = { trigger: q(".lp-screens__stage")[0], start: "top bottom", end: "top 35%", scrub: true };
				// La perspective est posée à part : dans le from(), elle serait animée aussi
				gsap.set(q(".lp-screens__frame--computer"), { transformPerspective: 1400 });
				gsap.from(q(".lp-screens__frame--computer"), { rotateX: 22, scale: 0.92, y: 70, ease: "none", scrollTrigger });
				gsap.from(q(".lp-screens__frame--phone"), { y: 130, rotate: 12, ease: "none", scrollTrigger });
			});
		},
		{ scope: root },
	);

	return (
		<section className="lp-screens" id={SECTION_IDS.screens} ref={root} aria-labelledby="lp-screens-title">
			<div className="lp-wrap">
				<h2 id="lp-screens-title" className="lp-display lp-section-title lp-screens__title">
					Fais le tour <span className="lp-hl">de l'app</span>
				</h2>
				<div className="lp-screens__tabs" role="tablist" aria-label="Écrans de l'app" onKeyDown={onKeyDown}>
					{APP_SCREENS.map((item, i) => (
						<button
							key={item.id}
							ref={(el) => {
								tabs.current[i] = el;
							}}
							type="button"
							role="tab"
							id={`lp-screens-tab-${item.id}`}
							className={`lp-screens__tab${i === current ? " is-on" : ""}`}
							aria-selected={i === current}
							aria-controls="lp-screens-panel"
							tabIndex={i === current ? 0 : -1}
							onClick={() => open(i)}
							onPointerEnter={() => want(i)}
						>
							<Emoji3D name={item.icon} />
							{item.label}
						</button>
					))}
				</div>
				<div id="lp-screens-panel" role="tabpanel" aria-labelledby={`lp-screens-tab-${screen.id}`}>
					<p className="lp-lead lp-screens__text">{screen.text}</p>
					<div
						className="lp-screens__stage"
						onTouchStart={(event) => {
							touch.current = { x: event.touches[0].clientX, y: event.touches[0].clientY };
						}}
						onTouchEnd={onTouchEnd}
					>
						<Frame format="computer" wanted={wanted} opened={opened} />
						<Frame format="phone" wanted={wanted} opened={opened} />
					</div>
				</div>
			</div>
		</section>
	);
};

export default AppScreens;
