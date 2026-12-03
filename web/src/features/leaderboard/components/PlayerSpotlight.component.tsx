import React, { useEffect } from "react";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import { Flame, Swords, Trophy, X, Zap, GraduationCap, Target } from "lucide-react";
import APIAxios, { APIRoutes } from "@api/axios.api";
import { useUserStore } from "@shared/store/user/user.store";
import type { DuelStatsData } from "@shared/types/duels";
import { useFriendCard } from "@features/friends/hooks/useFriendCard";
import { rankById, rankFor, rankImage } from "@features/duels/components/lobby/duelRanks";
import { displayName, type RankingEntry, type RankingScope } from "@features/leaderboard/store/leaderboard.model";

/// Fiche du joueur mis en avant sur le podium (clic sur son Milo) : son Milo
/// est cadré à gauche par la caméra, la fiche s'affiche à droite (en bas sur
/// un écran étroit). Ce qu'elle montre dépend de qui c'est :
///   - un ami : sa présence en direct, sa série, son XP, sa classe et vos
///     duels l'un contre l'autre ;
///   - toi : ton bilan de duels ;
///   - un inconnu (classement de tous les joueurs, des mineurs) : seulement
///     ce que montre déjà le classement.

const PLACE_MEDAL = ["🥇", "🥈", "🥉"];

/** Nombre qui défile jusqu'à sa valeur */
const CountUp: React.FC<{ value: number; suffix?: string; delay?: number }> = ({ value, suffix = "", delay = 0 }) => {
	const reduce = useReducedMotion();
	const mv = useMotionValue(reduce ? value : 0);
	const text = useTransform(mv, (v) => `${Math.round(v).toLocaleString("fr-FR")}${suffix}`);
	useEffect(() => {
		if (reduce) {
			mv.set(value);
			return;
		}
		const controls = animate(mv, value, { duration: 1.1, delay, ease: [0.2, 0.8, 0.2, 1] });
		return () => controls.stop();
	}, [mv, value, delay, reduce]);
	return <motion.span>{text}</motion.span>;
};

interface Stat {
	icon: React.ReactNode;
	label: string;
	value: React.ReactNode;
	tone?: "fire" | "gold" | "green" | "blue";
}

const listMotion = {
	hidden: {},
	show: { transition: { staggerChildren: 0.06, delayChildren: 0.25 } },
};
const itemMotion = {
	hidden: { opacity: 0, y: 14, scale: 0.96 },
	show: { opacity: 1, y: 0, scale: 1, transition: { type: "spring" as const, stiffness: 380, damping: 26 } },
};

/** Statistiques d'un ami (profil public, présence, vos duels) */
const useFriendStats = (entry: RankingEntry, enabled: boolean) => {
	const card = useFriendCard(enabled ? entry.user_id : 0);
	if (!enabled) return null;
	const h2h = card.headToHead;
	const stats: Stat[] = [];
	if (card.profile?.streak !== undefined)
		stats.push({ icon: <Flame size={18} />, label: "Série", value: <CountUp value={card.profile.streak} suffix=" j" />, tone: "fire" });
	if (card.profile?.xp !== undefined) stats.push({ icon: <Zap size={18} />, label: "XP", value: <CountUp value={card.profile.xp} />, tone: "gold" });
	if (card.profile?.class_) stats.push({ icon: <GraduationCap size={18} />, label: "Classe", value: card.profile.class_, tone: "blue" });
	if (h2h)
		stats.push({
			icon: <Swords size={18} />,
			label: "Vos duels",
			value: (
				<span className="lb-spot__h2h">
					<b className="is-win">{h2h.wins}</b>–{h2h.draws}–<b className="is-loss">{h2h.losses}</b>
				</span>
			),
			tone: "green",
		});
	return { stats, presence: card.presence };
};

/** Ton bilan de duels */
const useMyStats = (enabled: boolean) => {
	const user = useUserStore((state) => state.user);
	const duel = useQuery<DuelStatsData>({
		queryKey: ["duels", "stats"],
		queryFn: async () => (await APIAxios.get<DuelStatsData>(APIRoutes.GET_DuelStats)).data,
		staleTime: 30_000,
		enabled,
	});
	if (!enabled) return null;
	const stats: Stat[] = [];
	if (duel.data) {
		stats.push({ icon: <Trophy size={18} />, label: "Victoires", value: <CountUp value={duel.data.wins} />, tone: "gold" });
		stats.push({ icon: <Target size={18} />, label: "Réussite", value: <CountUp value={Math.round(duel.data.winrate * (duel.data.winrate <= 1 ? 100 : 1))} suffix=" %" />, tone: "green" });
	}
	if (user?.streak !== undefined) stats.push({ icon: <Flame size={18} />, label: "Série", value: <CountUp value={user.streak} suffix=" j" />, tone: "fire" });
	if (user?.xp !== undefined) stats.push({ icon: <Zap size={18} />, label: "XP", value: <CountUp value={user.xp} />, tone: "gold" });
	return { stats };
};

interface PlayerSpotlightProps {
	entry: RankingEntry;
	place: 1 | 2 | 3;
	scope: RankingScope;
	onClose: () => void;
	onChallenge: () => void;
}

const PlayerSpotlight: React.FC<PlayerSpotlightProps> = ({ entry, place, scope, onClose, onChallenge }) => {
	const reduce = useReducedMotion();
	const isFriend = scope === "friends" && !entry.is_me;
	const friend = useFriendStats(entry, isFriend);
	const mine = useMyStats(entry.is_me);
	const league = rankById(entry.league_id);
	const progress = rankFor(entry.elo);
	const name = displayName(entry, scope);

	const stats: Stat[] = [
		{ icon: <Swords size={18} />, label: "Duels classés", value: <CountUp value={entry.ranked_games} />, tone: "blue" },
		...(friend?.stats ?? []),
		...(mine?.stats ?? []),
	];

	return (
		<motion.aside
			className="lb-spot"
			aria-label={`Fiche de ${name}`}
			initial={reduce ? false : { opacity: 0, x: 60, scale: 0.97 }}
			animate={{ opacity: 1, x: 0, scale: 1 }}
			exit={reduce ? { opacity: 0 } : { opacity: 0, x: 60, scale: 0.97 }}
			transition={{ type: "spring", stiffness: 260, damping: 28 }}
		>
			<button type="button" className="lb-spot__close" onClick={onClose} aria-label="Fermer la fiche">
				<X size={18} aria-hidden="true" />
			</button>

			<header className="lb-spot__head">
				<motion.span
					className={`lb-spot__medal lb-spot__medal--${place}`}
					initial={reduce ? false : { scale: 0, rotate: -30 }}
					animate={{ scale: 1, rotate: 0 }}
					transition={{ type: "spring", stiffness: 420, damping: 16, delay: 0.12 }}
					aria-hidden="true"
				>
					{PLACE_MEDAL[place - 1]}
				</motion.span>
				<div className="lb-spot__who">
					<h2 className="lb-spot__name">{name}</h2>
					<p className="lb-spot__sub">
						{entry.is_me ? "C'est toi !" : isFriend ? `@${entry.username}` : `${place}${place === 1 ? "er" : "e"} du classement`}
						{friend?.presence && (
							<span className={`lb-spot__presence is-${friend.presence}`}>
								{friend.presence === "online" ? "En ligne" : friend.presence === "in-game" ? "En duel" : "Hors ligne"}
							</span>
						)}
					</p>
				</div>
			</header>

			<section className="lb-spot__league" style={{ "--league": league.color, "--league-edge": league.edge } as React.CSSProperties}>
				<motion.img
					src={rankImage(league)}
					alt=""
					className="lb-spot__badge"
					draggable={false}
					initial={reduce ? false : { scale: 0.4, opacity: 0, y: 8 }}
					animate={{ scale: 1, opacity: 1, y: 0 }}
					transition={{ type: "spring", stiffness: 300, damping: 18, delay: 0.2 }}
				/>
				<div className="lb-spot__elo">
					<span className="lb-spot__elo-value">
						<CountUp value={entry.elo} delay={0.15} /> <small>Elo</small>
					</span>
					<span className="lb-spot__league-name">Ligue {entry.league_name}</span>
					<div className="lb-bar lb-spot__bar" style={{ "--league": league.color } as React.CSSProperties}>
						<motion.span
							className="lb-bar__fill"
							initial={reduce ? false : { scaleX: 0 }}
							animate={{ scaleX: progress.progress }}
							transition={{ duration: 1.1, delay: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
						/>
					</div>
					<span className="lb-spot__next">
						{progress.next ? (
							<>
								Plus que <b>{progress.pointsToNext}</b> points avant la ligue {progress.next.name}
							</>
						) : (
							<>Tout en haut : ligue {progress.current.name}</>
						)}
					</span>
				</div>
			</section>

			<motion.ul className="lb-spot__stats" variants={listMotion} initial={reduce ? false : "hidden"} animate="show">
				{stats.map((stat) => (
					<motion.li key={stat.label} className={`lb-spot__stat${stat.tone ? ` is-${stat.tone}` : ""}`} variants={itemMotion}>
						<span className="lb-spot__stat-icon" aria-hidden="true">
							{stat.icon}
						</span>
						<span className="lb-spot__stat-label">{stat.label}</span>
						<b className="lb-spot__stat-value">{stat.value}</b>
					</motion.li>
				))}
			</motion.ul>

			{(isFriend || entry.is_me) && (
				<motion.button
					type="button"
					className="lb-btn lb-spot__cta"
					onClick={onChallenge}
					initial={reduce ? false : { opacity: 0, y: 10 }}
					animate={{ opacity: 1, y: 0 }}
					transition={{ delay: 0.55 }}
				>
					<Swords size={18} aria-hidden="true" />
					{entry.is_me ? "Lancer un duel" : `Défier ${name}`}
				</motion.button>
			)}
		</motion.aside>
	);
};

export default PlayerSpotlight;
