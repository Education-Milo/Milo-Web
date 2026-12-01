import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import ConfettiBurst from "@shared/components/quiz/ConfettiBurst.component";
import { rankFor, rankImage, type DuelRank } from "@features/duels/components/lobby/duelRanks";
import "@features/duels/styles/LeaguePromotion.css";

/**
 * Cinématique de montée de ligue, façon promotion de rang :
 * l'ancien badge se charge d'énergie puis vole en éclats, des rayons de
 * lumière tournent, le nouveau badge s'écrase au centre avec des ondes de
 * choc, puis le titre « Promotion » et le nom de la ligue apparaissent.
 *
 * Rendu dans un portail sur <body> pour passer au-dessus de tout l'écran de duel.
 * Clic sur « Continuer », Échap ou Entrée pour fermer.
 */

interface LeaguePromotionProps {
	from: DuelRank;
	to: DuelRank;
	/** Cote après le duel, pour la ligne d'objectif suivante */
	elo: number;
	/** Attente avant le début, en secondes (laisse voir l'écran de victoire) */
	delay?: number;
	onClose: () => void;
}

/// Moments clés de la cinématique, en secondes après le début
const T = {
	charge: 0.25,
	shatter: 1.35,
	slam: 1.5,
	title: 1.95,
	footer: 2.6,
};

const SHARDS = 14;
const SPARKS = 22;

/// Pseudo-aléatoire stable : même rendu à chaque passage, pas de Math.random pendant le rendu
const noise = (i: number, salt: number) => {
	const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
	return x - Math.floor(x);
};

const LeaguePromotion: React.FC<LeaguePromotionProps> = ({ from, to, elo, delay = 0, onClose }) => {
	const reduceMotion = Boolean(useReducedMotion());
	const [started, setStarted] = useState(delay <= 0);
	const [visible, setVisible] = useState(true);
	const continueRef = useRef<HTMLButtonElement>(null);
	const { next } = rankFor(elo);

	useEffect(() => {
		if (started) return;
		const timer = window.setTimeout(() => setStarted(true), delay * 1000);
		return () => window.clearTimeout(timer);
	}, [started, delay]);

	// Focus sur le bouton une fois qu'il est apparu, fermeture au clavier
	useEffect(() => {
		if (!started) return;
		const focusTimer = window.setTimeout(
			() => continueRef.current?.focus({ preventScroll: true }),
			(reduceMotion ? 0.2 : T.footer + 0.2) * 1000,
		);
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") setVisible(false);
		};
		window.addEventListener("keydown", onKey);
		return () => {
			window.clearTimeout(focusTimer);
			window.removeEventListener("keydown", onKey);
		};
	}, [started, reduceMotion]);

	if (!started) return null;

	const style = {
		"--lp-from": from.color,
		"--lp-to": to.color,
		"--lp-edge": to.edge,
	} as React.CSSProperties;

	// Version sobre si l'utilisateur limite les animations : pas d'éclats ni de secousse
	const d = (t: number) => (reduceMotion ? 0 : t);

	return createPortal(
		<AnimatePresence onExitComplete={onClose}>
			{visible && (
				<motion.div
					className="lp-overlay"
					style={style}
					role="dialog"
					aria-modal="true"
					aria-labelledby="lp-title"
					initial={{ opacity: 0 }}
					animate={{ opacity: 1 }}
					exit={{ opacity: 0, transition: { duration: 0.35 } }}
					transition={{ duration: 0.4 }}
				>
					<div className="lp-vignette" aria-hidden="true" />

					{/* Flash blanc à l'impact */}
					{!reduceMotion && (
						<motion.div
							className="lp-flash"
							aria-hidden="true"
							initial={{ opacity: 0 }}
							animate={{ opacity: [0, 0.95, 0] }}
							transition={{ duration: 0.55, delay: T.shatter, times: [0, 0.15, 1] }}
						/>
					)}

					<motion.div
						className="lp-stage"
						animate={reduceMotion ? undefined : { x: [0, -10, 9, -6, 4, 0], y: [0, 6, -5, 3, -2, 0] }}
						transition={{ duration: 0.45, delay: T.slam + 0.05 }}
					>
						{/* Rayons de lumière tournants derrière le badge */}
						<motion.div
							className="lp-rays"
							aria-hidden="true"
							initial={{ opacity: 0, scale: 0.4 }}
							animate={{ opacity: 1, scale: 1 }}
							transition={{ duration: 0.8, delay: d(T.shatter), ease: "easeOut" }}
						/>
						<motion.div
							className="lp-halo"
							aria-hidden="true"
							initial={{ opacity: 0, scale: 0.2 }}
							animate={{ opacity: 1, scale: 1 }}
							transition={{ duration: 0.6, delay: d(T.slam), ease: "easeOut" }}
						/>

						{/* Ancien badge : charge d'énergie, tremblement, puis disparition */}
						{!reduceMotion && (
							<motion.img
								src={rankImage(from)}
								alt=""
								aria-hidden="true"
								className="lp-badge lp-badge--old"
								draggable={false}
								initial={{ opacity: 0, scale: 0.7 }}
								animate={{
									opacity: [0, 1, 1, 1, 0],
									scale: [0.7, 1, 1.04, 1.12, 1.5],
									rotate: [0, 0, -3, 3, 0],
									filter: [
										"brightness(1) drop-shadow(0 0 0px transparent)",
										"brightness(1) drop-shadow(0 0 0px transparent)",
										"brightness(1.4) drop-shadow(0 0 18px var(--lp-from))",
										"brightness(2.4) drop-shadow(0 0 40px #ffffff)",
										"brightness(3) drop-shadow(0 0 60px #ffffff)",
									],
								}}
								transition={{
									duration: T.shatter + 0.15 - T.charge,
									delay: T.charge,
									times: [0, 0.25, 0.6, 0.92, 1],
									ease: "easeIn",
								}}
							/>
						)}

						{/* Éclats de l'ancien badge */}
						{!reduceMotion &&
							Array.from({ length: SHARDS }, (_, i) => {
								const angle = (i / SHARDS) * Math.PI * 2 + noise(i, 1) * 0.5;
								const dist = 180 + noise(i, 2) * 220;
								return (
									<motion.span
										key={i}
										className="lp-shard"
										aria-hidden="true"
										style={{ width: 10 + noise(i, 3) * 18, height: 14 + noise(i, 4) * 22 }}
										initial={{ opacity: 0, x: 0, y: 0, rotate: 0, scale: 1 }}
										animate={{
											opacity: [0, 1, 0],
											x: Math.cos(angle) * dist,
											y: Math.sin(angle) * dist + 60,
											rotate: (noise(i, 5) - 0.5) * 720,
											scale: 0.4,
										}}
										transition={{ duration: 0.9, delay: T.shatter, ease: [0.15, 0.7, 0.3, 1] }}
									/>
								);
							})}

						{/* Ondes de choc à l'impact du nouveau badge */}
						{!reduceMotion &&
							[0, 0.14, 0.3].map((extra, i) => (
								<motion.span
									key={i}
									className="lp-ring"
									aria-hidden="true"
									initial={{ opacity: 0, scale: 0.3 }}
									animate={{ opacity: [0, 0.9, 0], scale: [0.3, 1.2, 2.4] }}
									transition={{ duration: 1.1, delay: T.slam + extra, ease: "easeOut" }}
								/>
							))}

						{/* Nouveau badge : chute, impact, puis flottement */}
						<motion.img
							src={rankImage(to)}
							alt={`Ligue ${to.name}`}
							className="lp-badge lp-badge--new"
							draggable={false}
							initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 2.6, y: -40 }}
							animate={
								reduceMotion
									? { opacity: 1 }
									: { opacity: 1, scale: [2.6, 0.92, 1.05, 1], y: [-40, 0, 0, 0] }
							}
							transition={{ duration: 0.6, delay: d(T.slam), times: [0, 0.55, 0.8, 1], ease: "easeOut" }}
						/>
						{/* Étincelles qui montent en continu */}
						{!reduceMotion &&
							Array.from({ length: SPARKS }, (_, i) => (
								<motion.span
									key={`s${i}`}
									className="lp-spark"
									aria-hidden="true"
									style={{ left: `${10 + noise(i, 6) * 80}%`, width: 4 + noise(i, 7) * 6 }}
									initial={{ opacity: 0, y: 0 }}
									animate={{ opacity: [0, 1, 0], y: -(220 + noise(i, 8) * 200) }}
									transition={{
										duration: 2.2 + noise(i, 9) * 1.6,
										delay: T.slam + 0.2 + noise(i, 10) * 2,
										repeat: Infinity,
										repeatDelay: noise(i, 11) * 1.2,
										ease: "easeOut",
									}}
								/>
							))}
					</motion.div>

					{/* Texte */}
					<div className="lp-text">
						<motion.p
							className="lp-kicker"
							initial={{ opacity: 0, letterSpacing: reduceMotion ? "0.35em" : "1.4em" }}
							animate={{ opacity: 1, letterSpacing: "0.35em" }}
							transition={{ duration: 0.7, delay: d(T.title), ease: "easeOut" }}
						>
							Promotion
						</motion.p>
						<motion.h2
							id="lp-title"
							className="lp-name"
							initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.85 }}
							animate={{ opacity: 1, y: 0, scale: 1 }}
							transition={{ type: "spring", stiffness: 260, damping: 16, delay: d(T.title + 0.15) }}
						>
							{to.name}
						</motion.h2>
						<motion.p
							className="lp-sub"
							initial={{ opacity: 0, y: 10 }}
							animate={{ opacity: 1, y: 0 }}
							transition={{ delay: d(T.footer) }}
						>
							<span>
								{from.name} → <b>{to.name}</b> · {elo} Elo
							</span>
							<span className="lp-sub__next">
								{next ? `Prochaine ligue : ${next.name} à ${next.from} Elo` : "Tu as atteint la ligue la plus haute !"}
							</span>
						</motion.p>
						<motion.button
							ref={continueRef}
							type="button"
							className="qz-btn lp-continue"
							onClick={() => setVisible(false)}
							initial={{ opacity: 0, y: 16 }}
							animate={{ opacity: 1, y: 0 }}
							transition={{ delay: d(T.footer + 0.2) }}
						>
							Continuer
						</motion.button>
					</div>

					{!reduceMotion && <ConfettiBurst fixed count={90} spread={620} originX={50} originY={40} delay={T.slam + 0.1} />}
				</motion.div>
			)}
		</AnimatePresence>,
		document.body,
	);
};

export default LeaguePromotion;
