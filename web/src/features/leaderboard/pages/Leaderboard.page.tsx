import React from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import { UserPlus } from "lucide-react";
import APIAxios, { APIRoutes } from "@api/axios.api";
import ScreenLayout from "@shared/components/ScreenLayout.component";
import Emoji3D from "@features/landing/ui/Emoji3D.component";
import MiloAvatar from "@shared/components/MiloAvatar.component";
import { rankById, rankImage } from "@features/duels/components/lobby/duelRanks";
import "@features/leaderboard/styles/Leaderboard.css";

interface RankingEntry {
	rank: number;
	user_id: number;
	username: string;
	first_name: string;
	elo: number;
	ranked_games: number;
	league_id: string;
	league_name: string;
	is_me: boolean;
	/** Skins équipés : l'avatar est le Milo du joueur dans sa tenue */
	equipped_meshes: string[];
}

const MEDALS = ["🥇", "🥈", "🥉"];

/// Classement par cote Elo des duels, entre l'élève et ses amis. Les élèves
/// étant mineurs, le back ne renvoie jamais les autres inscrits.
const LeaderboardPage: React.FC = () => {
	const navigate = useNavigate();
	const reduceMotion = useReducedMotion();
	const { data, isLoading, isError } = useQuery({
		queryKey: ["ranking", "friends"],
		queryFn: async () => (await APIAxios.get<RankingEntry[]>(APIRoutes.GET_Ranking_Friends)).data,
		staleTime: 30 * 1000,
	});
	const me = data?.find((entry) => entry.is_me);
	const alone = data !== undefined && data.length <= 1;

	return (
		<ScreenLayout>
			<div className="lb">
				<section className="lb-hero">
					<div>
						<h1 className="lb-title">
							Le <span className="lb-hl">classement</span>
						</h1>
						<p className="lb-lead">
							Toi et tes amis, classés par cote Elo. Gagne des duels aléatoires pour grimper : battre plus fort
							que toi rapporte plus de points.
						</p>
					</div>
					{me && (
						<div className="lb-me" aria-live="polite">
							<span className="lb-me__rank">{me.rank}</span>
							<span className="lb-me__label">
								{me.rank === 1 ? "Tu es en tête !" : `Ta place sur ${data?.length ?? 0}`}
							</span>
						</div>
					)}
				</section>

				{isLoading && <p className="lb-state">Milo compte les points…</p>}
				{isError && <p className="lb-state lb-state--error">Impossible de charger le classement pour le moment.</p>}

				{data && (
					<ol className="lb-list" aria-label="Classement par cote Elo">
						{data.map((entry, i) => (
							<motion.li
								key={entry.user_id}
								className={`lb-row${entry.is_me ? " is-me" : ""}${entry.rank <= 3 ? " is-podium" : ""}`}
								initial={reduceMotion ? false : { opacity: 0, y: 12 }}
								animate={{ opacity: 1, y: 0 }}
								transition={{ delay: reduceMotion ? 0 : i * 0.04 }}
								aria-current={entry.is_me ? "true" : undefined}
							>
								<span className="lb-row__rank" aria-label={`Rang ${entry.rank}`}>
									{entry.rank <= 3 ? MEDALS[entry.rank - 1] : entry.rank}
								</span>
								<span className="lb-row__avatar" aria-hidden="true">
									<MiloAvatar
										equippedMeshNames={entry.equipped_meshes}
										initials={(entry.first_name || entry.username).slice(0, 1).toUpperCase()}
									/>
								</span>
								<span className="lb-row__name">
									<b>{entry.is_me ? "Toi" : entry.first_name}</b>
									<small>@{entry.username}</small>
								</span>
								<span className="lb-row__league" title={entry.league_name}>
									<img src={rankImage(rankById(entry.league_id))} alt="" draggable={false} />
									<span>{entry.league_name}</span>
								</span>
								<span className="lb-row__xp">
									{entry.elo.toLocaleString("fr-FR")} <small>Elo</small>
								</span>
							</motion.li>
						))}
					</ol>
				)}

				{alone && (
					<div className="lb-empty">
						<Emoji3D name="trophy" className="lb-empty__icon" />
						<p>Ajoute des amis pour te mesurer à eux.</p>
						<button type="button" className="lb-btn" onClick={() => navigate("/friends")}>
							<UserPlus size={18} aria-hidden="true" />
							Trouver des amis
						</button>
					</div>
				)}
			</div>
		</ScreenLayout>
	);
};

export default LeaderboardPage;
