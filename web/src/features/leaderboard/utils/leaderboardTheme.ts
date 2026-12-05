/// ════════════════════════════════════════════════════════════════════════
///  THÈME DU CLASSEMENT (la remise des prix) : le seul endroit à modifier
/// ════════════════════════════════════════════════════════════════════════
///
///   "auto"   → le podium se décore tout seul pour les fêtes
///              (du 1er décembre au 6 janvier, cf. LEADERBOARD_CHRISTMAS.period)
///   "noel"   → toujours décoré pour Noël
///   "normal" → jamais décoré
///
/// Pour voir un thème sans toucher au code, ajouter ?classement=noel (ou
/// ?classement=normal) à l'adresse de la page du classement.
///
/// Même principe que l'accueil (home/utils/homeTheme.ts) et la salle de
/// classe (milo-scene/utils/classroomTheme.ts).
export const LEADERBOARD_THEME: LeaderboardThemeSetting = "auto";

/// Réglages de la déco de Noël
export const LEADERBOARD_CHRISTMAS = {
	/** Période du mode "auto" (jours inclus ; elle chevauche le nouvel an) */
	period: { from: { month: 12, day: 1 }, to: { month: 1, day: 6 } },
	/** Flocons qui tombent (un seul appel de dessin ; déplacés à chaque image) */
	snowflakes: 180,
	/** Fanions et ballons aux couleurs de Noël : rouge, sapin, crème, or */
	colors: ["#D9342B", "#2E7D4F", "#FFF4E5", "#FCB218"],
} as const;

export type LeaderboardThemeSetting = "auto" | "noel" | "normal";
export type LeaderboardTheme = "noel" | "normal";

const isTheme = (value: string | null): value is LeaderboardTheme => value === "noel" || value === "normal";

/** La date tombe dans la période des fêtes */
function inChristmasPeriod(date: Date) {
	const { from, to } = LEADERBOARD_CHRISTMAS.period;
	const today = (date.getMonth() + 1) * 100 + date.getDate();
	const start = from.month * 100 + from.day;
	const end = to.month * 100 + to.day;
	return start <= end ? today >= start && today <= end : today >= start || today <= end;
}

/** Thème affiché : ?classement=… dans l'adresse, sinon LEADERBOARD_THEME */
export function resolveLeaderboardTheme(date = new Date()): LeaderboardTheme {
	if (typeof window !== "undefined") {
		const forced = new URLSearchParams(window.location.search).get("classement");
		if (isTheme(forced)) return forced;
	}
	if (LEADERBOARD_THEME === "auto") return inChristmasPeriod(date) ? "noel" : "normal";
	return LEADERBOARD_THEME;
}
