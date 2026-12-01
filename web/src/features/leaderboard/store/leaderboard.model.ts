/// Ligne du classement Elo renvoyée par GET /ranking/friends
export interface RankingEntry {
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

export type RankingScope = "friends" | "global";

/// Nom affiché d'un joueur : « Toi » pour l'élève connecté. Au classement
/// global, les autres joueurs sont des inconnus (mineurs) : pseudo seulement,
/// jamais le prénom.
export const displayName = (entry: RankingEntry, scope: RankingScope = "friends") =>
	entry.is_me ? "Toi" : scope === "global" ? entry.username : entry.first_name || entry.username;

export const initialOf = (entry: RankingEntry, scope: RankingScope = "friends") =>
	displayName({ ...entry, is_me: false }, scope).slice(0, 1).toUpperCase();
