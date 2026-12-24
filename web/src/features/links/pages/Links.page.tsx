import React, { useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight, ClipboardList } from "lucide-react";
import { FaInstagram, FaLinkedinIn, FaTiktok } from "react-icons/fa";
import { SiNotion } from "react-icons/si";
import SubPage from "@features/landing/components/SubPage/SubPage.component";
import PageHero from "@features/landing/components/SubPage/PageHero.component";
import { gsap, prefersReducedMotion, useGSAP } from "@features/landing/lib/gsap";
import DuelMilo3D, { type DuelDance } from "@features/duels/components/DuelMilo3D.component";
import { LINKS_GREETING, MILO_LINKS, type LinkIcon, type MiloLink } from "@features/links/data/links.data";
import { trackEvent } from "@shared/lib/analytics";
import { versioned } from "@shared/utils/assetVersion";
import "@features/links/styles/Links.css";

const ICONS: Record<LinkIcon, React.ReactNode> = {
	milo: <img src="/icon-192.png" alt="" width={40} height={40} draggable={false} />,
	beta: <ClipboardList size={26} strokeWidth={2.4} />,
	instagram: <FaInstagram size={28} />,
	tiktok: <FaTiktok size={24} />,
	linkedin: <FaLinkedinIn size={24} />,
	notion: <SiNotion size={24} />,
};

/// Page « liens » publique (remplace le Linktree), dans le gabarit des pages
/// FAQ et Contact. Milo, à côté des liens, présente celui qu'on survole.
const LinksPage: React.FC = () => {
	const body = useRef<HTMLDivElement>(null);
	const [active, setActive] = useState<MiloLink | null>(null);
	const [dance, setDance] = useState<DuelDance | null>(null);
	const danceSeq = useRef(0);
	const [miloReady, setMiloReady] = useState(false);

	const wave = useCallback(() => {
		danceSeq.current += 1;
		setDance({ clip: "Hello", seq: danceSeq.current });
	}, []);

	const handleReady = useCallback(() => {
		setMiloReady(true);
		window.setTimeout(wave, 400);
	}, [wave]);

	/// Mêmes entrées que la page Contact : les cartes montent, Milo arrive de côté
	useGSAP(
		() => {
			if (prefersReducedMotion()) return;
			const q = gsap.utils.selector(body);
			gsap.from(q(".lk-presenter"), { x: -40, opacity: 0, duration: 0.8, delay: 0.2, ease: "power3.out" });
			gsap.from(q(".lk-card"), {
				y: 40,
				opacity: 0,
				duration: 0.7,
				stagger: 0.07,
				delay: 0.25,
				ease: "power3.out",
				clearProps: "transform,opacity",
			});
		},
		{ scope: body },
	);

	const cardProps = (link: MiloLink) => ({
		className: `lk-card lk-card--${link.id}`,
		onMouseEnter: () => setActive(link),
		onMouseLeave: () => setActive(null),
		onFocus: () => setActive(link),
		onBlur: () => setActive(null),
		onClick: () =>
			link.internal
				? trackEvent("cta_click", { cta: "liens_site", target: link.href })
				: trackEvent("outbound_click", { link: link.id, url: link.href }),
	});

	const cardContent = (link: MiloLink) =>
		link.featured ? (
			<>
				<span className="lk-card__text">
					<b className="lk-card__label">{link.label}</b>
					<span className="lk-card__pitch">{link.pitch}</span>
				</span>
				<span className="lk-card__go">
					C'est parti
					<ArrowRight size={18} aria-hidden="true" />
				</span>
				<img className="lk-feature__milo" src={versioned("/landing/milo/milo-adopt.webp")} alt="" draggable={false} decoding="async" />
			</>
		) : (
			<>
				<span className={`lk-chip lk-chip--${link.icon}`} aria-hidden="true">
					{ICONS[link.icon]}
				</span>
				<span className="lk-card__text">
					<b className="lk-card__label">{link.label}</b>
					<span className="lk-card__hint">{link.hint}</span>
				</span>
				<ArrowUpRight className="lk-card__arrow" size={22} aria-hidden="true" />
			</>
		);

	const hero = (
		<PageHero
			icon="globe"
			floats={["speech_balloon", "sparkles"]}
			title={
				<>
					Tous les liens de <span className="lp-hl">Milo</span>
				</>
			}
			lead="Nos réseaux, la bêta et la feuille de route du projet."
		/>
	);

	return (
		<SubPage hero={hero} className="lk">
			<div className="lk-layout" ref={body}>
				<aside className="lk-presenter" aria-label="Milo">
					<p className="lk-bubble" role="status" aria-live="polite">
						{active?.pitch ?? LINKS_GREETING}
					</p>
					<button
						type="button"
						className={`lk-milo${miloReady ? " is-ready" : ""}`}
						onClick={wave}
						aria-label="Faire coucou à Milo"
					>
						<img className="lk-milo__fallback" src={versioned("/landing/milo/milo-contact.webp")} alt="" draggable={false} />
						<DuelMilo3D
							className="lk-milo__3d"
							equippedMeshNames={[]}
							state="waiting"
							dance={dance}
							facing="right"
							onReady={handleReady}
							maxDpr={1.75}
						/>
					</button>
				</aside>

				<ul className="lk-grid">
					{MILO_LINKS.map((link) => (
						<li key={link.id} className={`lk-grid__item lk-grid__item--${link.id}`}>
							{link.internal ? (
								<Link to={link.href} {...cardProps(link)}>
									{cardContent(link)}
								</Link>
							) : (
								<a href={link.href} target="_blank" rel="noopener noreferrer" {...cardProps(link)}>
									{cardContent(link)}
									<span className="lk-sr"> (nouvel onglet)</span>
								</a>
							)}
						</li>
					))}
				</ul>
			</div>
		</SubPage>
	);
};

export default LinksPage;
