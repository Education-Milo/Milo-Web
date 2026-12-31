import React, { Suspense, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, Globe2, Swords, UserPlus, Users } from "lucide-react";
import APIAxios, { APIRoutes } from "@api/axios.api";
import ScreenLayout from "@shared/components/ScreenLayout.component";
import MiloAvatar from "@shared/components/MiloAvatar.component";
import { rankById, rankFor, rankImage } from "@features/duels/components/lobby/duelRanks";
import { displayName, initialOf, type RankingEntry, type RankingScope } from "@features/leaderboard/store/leaderboard.model";
import PlayerSpotlight from "@features/leaderboard/components/PlayerSpotlight.component";
import type { PodiumPlace } from "@features/leaderboard/components/Podium3D.component";
import { lazyDecor } from "@shared/utils/lazyDecor";
import { isWebGLAvailable } from "@shared/utils/webgl";
import { nightNow } from "@features/leaderboard/utils/leaderboardNight";
import { resolveLeaderboardTheme } from "@features/leaderboard/utils/leaderboardTheme";
import "@features/leaderboard/styles/Leaderboard.css";

/// La scène 3D (three.js) n'est chargée qu'avec la page
const loadPodium3D = () => import("@features/leaderboard/components/Podium3D.component");
const Podium3D = lazyDecor(loadPodium3D);

const PLACE_LABEL = ["1er", "2e", "3e"];

/// Podium sans WebGL : les mêmes marches en CSS, avec le portrait du Milo de
/// chaque joueur
const PodiumFlat: React.FC<{ top: RankingEntry[]; scope: RankingScope }> = ({ top, scope }) => (
	<div className="lb-flat" aria-hidden="true">
		{[1, 0, 2].map((i) => {
			const entry = top[i];
			return (
				<div key={i} className={`lb-flat__col lb-flat__col--${i + 1}`}>
					{entry ? (
						<>
							<span className="lb-flat__avatar">
								<MiloAvatar equippedMeshNames={entry.equipped_meshes} initials={initialOf(entry, scope)} />
							</span>
							<b className="lb-flat__name">{displayName(entry, scope)}</b>
							<small className="lb-flat__elo">{entry.elo.toLocaleString("fr-FR")} Elo</small>
						</>
					) : (
						<small className="lb-flat__elo">Place libre</small>
					)}
					<span className="lb-flat__step">{i + 1}</span>
				</div>
			);
		})}
	</div>
);

const SCOPES: { id: RankingScope; label: string; lead: string; icon: React.ReactNode }[] = [
	{ id: "friends", label: "Amis", lead: "Toi et tes amis, classés par cote Elo des duels.", icon: <Users size={16} aria-hidden="true" /> },
	{
		id: "global",
		label: "Tous les joueurs",
		lead: "Les meilleurs joueurs de Milo, classés par cote Elo des duels.",
		icon: <Globe2 size={16} aria-hidden="true" />,
	},
];

/// Classement par cote Elo des duels : entre l'élève et ses amis (par défaut),
/// ou parmi tous les joueurs de Milo. Au global, les autres joueurs étant des
/// inconnus et mineurs, seul leur pseudo est affiché.
const LeaderboardPage: React.FC = () => {
	const navigate = useNavigate();
	const reduceMotion = useReducedMotion() ?? false;
	const [params, setParams] = useSearchParams();
	const scope: RankingScope = params.get("vue") === "global" ? "global" : "friends";
	const setScope = (next: RankingScope) =>
		setParams(next === "global" ? { vue: "global" } : {}, { replace: true });
	const { data, isLoading, isError } = useQuery({
		queryKey: ["ranking", scope],
		queryFn: async () =>
			(await APIAxios.get<RankingEntry[]>(scope === "global" ? APIRoutes.GET_Ranking_Global : APIRoutes.GET_Ranking_Friends))
				.data,
		staleTime: 30 * 1000,
		// Le classement global peut ne pas encore exister côté serveur : pas d'insistance
		retry: scope === "global" ? false : 3,
	});
	/// Le décor est demandé en même temps que les joueurs, sans attendre leur réponse
	useEffect(() => {
		if (isWebGLAvailable()) loadPodium3D().catch(() => undefined);
	}, []);
	/// Ciel d'attente : aux couleurs de la saison et de l'heure, comme la scène
	const look = `${resolveLeaderboardTheme() === "noel" ? " is-snowy" : ""}${nightNow() > 0.5 ? " is-night" : ""}`;
	const scopeInfo = SCOPES.find((item) => item.id === scope) ?? SCOPES[0];
	const me = data?.find((entry) => entry.is_me);
	const top = data?.slice(0, 3) ?? [];
	const rest = data?.slice(3) ?? [];
	const alone = scope === "friends" && data !== undefined && data.length <= 1;
	const myRank = me ? rankFor(me.elo) : null;
	/// Il y a de quoi lire sous la scène : on invite à descendre
	const hasBelow = Boolean(myRank) || rest.length > 0 || alone;
	/// Milo mis en avant sur le podium (clic) : sa fiche s'affiche
	const [focus, setFocus] = useState<PodiumPlace | null>(null);
	const focusedEntry = focus ? top[focus - 1] : undefined;
	const topKey = top.map((entry) => entry.user_id).join();
	useEffect(() => setFocus(null), [scope, topKey]);
	useEffect(() => {
		if (!focus) return;
		const onKey = (event: KeyboardEvent) => event.key === "Escape" && setFocus(null);
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [focus]);
	const scrollToRest = () =>
		document.getElementById("lb-suite")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });

	return (
		<ScreenLayout>
			<div className="lb">
				<section className={`lb-hero${look}${focus ? " is-focus" : ""}`} aria-labelledby="lb-title">
					{top.length > 0 ? (
						/* (le temps que la 3D arrive : le ciel, comme pendant le chargement) */
						<Suspense fallback={<div className="lb-hero__sky" aria-hidden="true" />}>
							<Podium3D
								top={top}
								scope={scope}
								reduceMotion={reduceMotion}
								fallback={<PodiumFlat top={top} scope={scope} />}
								focus={focus}
								onFocus={setFocus}
							/>
						</Suspense>
					) : (
						<div className="lb-hero__sky" aria-hidden="true" />
					)}

					<motion.header
						className="lb-hero__head"
						initial={reduceMotion ? false : { opacity: 0, y: -16 }}
						animate={{ opacity: 1, y: 0 }}
						transition={{ duration: 0.5, delay: 0.2 }}
					>
						<div className="lb-card lb-card--title">
							<h1 id="lb-title" className="lb-title">
								Le classement
							</h1>
							<p className="lb-lead">{scopeInfo.lead}</p>
							<div className="lb-tabs" role="group" aria-label="Qui afficher">
								{SCOPES.map((item) => (
									<button
										key={item.id}
										type="button"
										className={`lb-tab${item.id === scope ? " is-active" : ""}`}
										aria-pressed={item.id === scope}
										onClick={() => setScope(item.id)}
									>
										{item.icon}
										{item.label}
									</button>
								))}
							</div>
						</div>
						{me && myRank && (
							<div className="lb-card lb-card--me" aria-live="polite">
								<span className="lb-me__rank">
									{me.rank}
									<sup>{me.rank === 1 ? "er" : "e"}</sup>
								</span>
								<span className="lb-me__info">
									<b>{scope === "friends" ? `Ta place sur ${data?.length ?? 0}` : "Ta place"}</b>
									<span>
										{me.elo.toLocaleString("fr-FR")} Elo · {me.league_name}
									</span>
								</span>
							</div>
						)}
					</motion.header>

					{isLoading && <p className="lb-state">Milo compte les points…</p>}
					{isError && (
						<p className="lb-state lb-state--error">
							{scope === "global"
								? "Le classement de tous les joueurs n'est pas encore disponible."
								: "Impossible de charger le classement pour le moment."}
						</p>
					)}

					<motion.div
						className="lb-hero__cta"
						initial={reduceMotion ? false : { opacity: 0, y: 16 }}
						animate={{ opacity: 1, y: 0 }}
						transition={{ duration: 0.5, delay: 0.6 }}
					>
						<button type="button" className="lb-btn" onClick={() => navigate("/duels")}>
							<Swords size={20} aria-hidden="true" />
							Lancer un duel
						</button>
						{hasBelow && (
							<button type="button" className="lb-more" onClick={scrollToRest}>
								{rest.length > 0 ? "La suite du classement" : "Ta progression"}
								<ChevronDown size={18} aria-hidden="true" />
							</button>
						)}
					</motion.div>

					<AnimatePresence>
						{focus && focusedEntry && (
							<PlayerSpotlight
								key={focusedEntry.user_id}
								entry={focusedEntry}
								place={focus}
								scope={scope}
								onClose={() => setFocus(null)}
								onChallenge={() => navigate("/duels")}
							/>
						)}
					</AnimatePresence>

					{top.length > 0 && (
						<ol className="lb-sr" aria-label="Podium">
							{top.map((entry, i) => (
								<li key={entry.user_id}>
									{PLACE_LABEL[i]} : {displayName(entry, scope)}, {entry.elo} Elo, ligue {entry.league_name}
								</li>
							))}
						</ol>
					)}
				</section>

				{/* Sous la scène : la progression de l'élève et la suite du classement */}
				<div className="lb-body" id="lb-suite">
					{myRank && (
						<section className="lb-progress" aria-label="Ta progression">
							<img src={rankImage(myRank.current)} alt="" className="lb-progress__badge" draggable={false} />
							<div className="lb-progress__body">
								<p className="lb-progress__title">
									{myRank.next ? (
										<>
											Plus que <b>{myRank.pointsToNext} points</b> avant la ligue {myRank.next.name}
										</>
									) : (
										<>Tu es au sommet : ligue {myRank.current.name}</>
									)}
								</p>
								<div className="lb-bar" style={{ "--league": myRank.current.color } as React.CSSProperties}>
									<motion.span
										className="lb-bar__fill"
										initial={reduceMotion ? false : { scaleX: 0 }}
										animate={{ scaleX: myRank.progress }}
										transition={{ duration: 1, delay: 0.8, ease: [0.2, 0.8, 0.2, 1] }}
									/>
								</div>
							</div>
							{myRank.next && (
								<img src={rankImage(myRank.next)} alt="" className="lb-progress__badge is-next" draggable={false} />
							)}
						</section>
					)}

					{rest.length > 0 && (
						<section className="lb-board" aria-labelledby="lb-board-title">
							<h2 id="lb-board-title" className="lb-board__title">
								La suite du classement
							</h2>
							<ol className="lb-list" aria-label="Classement par cote Elo, à partir de la 4e place">
								{rest.map((entry, i) => {
									const league = rankById(entry.league_id);
									const progress = rankFor(entry.elo).progress;
									/// Trou dans le classement (ta place, loin du top global) : séparateur
									const previous = i === 0 ? top[top.length - 1] : rest[i - 1];
									const gap = previous !== undefined && entry.rank > previous.rank + 1;
									return (
										<React.Fragment key={entry.user_id}>
										{gap && (
											<li className="lb-gap" aria-hidden="true">
												<span />
											</li>
										)}
										<motion.li
											className={`lb-row${entry.is_me ? " is-me" : ""}`}
											style={{ "--league": league.color, "--league-edge": league.edge } as React.CSSProperties}
											initial={reduceMotion ? false : { opacity: 0, y: 18 }}
											whileInView={{ opacity: 1, y: 0 }}
											viewport={{ once: true, margin: "-40px" }}
											transition={{ duration: 0.45, delay: Math.min(i, 6) * 0.05 }}
											aria-current={entry.is_me ? "true" : undefined}
										>
											<span className="lb-row__rank" aria-label={`Rang ${entry.rank}`}>
												{entry.rank}
											</span>
											<span className="lb-row__avatar" aria-hidden="true">
												<MiloAvatar equippedMeshNames={entry.equipped_meshes} initials={initialOf(entry, scope)} />
											</span>
											<span className="lb-row__main">
												<span className="lb-row__name">
													<b>{displayName(entry, scope)}</b>
													{scope === "friends" && <small>@{entry.username}</small>}
												</span>
												<span className="lb-bar lb-bar--thin" aria-hidden="true">
													<motion.span
														className="lb-bar__fill"
														initial={reduceMotion ? false : { scaleX: 0 }}
														whileInView={{ scaleX: progress }}
														viewport={{ once: true }}
														transition={{ duration: 0.9, delay: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
													/>
												</span>
											</span>
											<span className="lb-row__league" title={entry.league_name}>
												<img src={rankImage(league)} alt="" draggable={false} />
												<span>{entry.league_name}</span>
											</span>
											<span className="lb-row__elo">
												{entry.elo.toLocaleString("fr-FR")} <small>Elo</small>
											</span>
										</motion.li>
										</React.Fragment>
									);
								})}
							</ol>
						</section>
					)}

					{alone && (
						<div className="lb-empty">
							<p>
								<b>Le podium t'attend.</b> Ajoute des amis pour te mesurer à eux.
							</p>
							<button type="button" className="lb-btn" onClick={() => navigate("/friends")}>
								<UserPlus size={18} aria-hidden="true" />
								Trouver des amis
							</button>
						</div>
					)}
				</div>
			</div>
		</ScreenLayout>
	);
};

export default LeaderboardPage;
