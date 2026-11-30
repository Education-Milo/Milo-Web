/**
 * Rangs de duel (10 paliers), déduits de la cote Elo renvoyée par le back
 * (GET /duels/stats). Les seuils reprennent à l'identique LEAGUES dans
 * backend/elo.py : les modifier aux deux endroits.
 * Chaque rang a son badge (public/duels/rangs) et sa couleur d'accent.
 */
export interface DuelRank {
	id: string;
	name: string;
	/** Cote Elo minimale pour l'atteindre */
	from: number;
	/** Couleur principale du rang (fonds, barres) */
	color: string;
	/** Teinte foncée pour la tranche en relief et le texte */
	edge: string;
}

export const DUEL_RANKS: DuelRank[] = [
	{ id: "bois", name: "Bois", from: 0, color: "#A86B3C", edge: "#6E4223" },
	{ id: "fer", name: "Fer", from: 1050, color: "#7D8494", edge: "#4B5160" },
	{ id: "bronze", name: "Bronze", from: 1100, color: "#C9773E", edge: "#8A4A1E" },
	{ id: "argent", name: "Argent", from: 1175, color: "#9FB0C8", edge: "#5E6F88" },
	{ id: "or", name: "Or", from: 1250, color: "#F2B321", edge: "#B07A00" },
	{ id: "saphir", name: "Cristal", from: 1350, color: "#3FA9F5", edge: "#1A6FB0" },
	{ id: "emeraude", name: "Émeraude", from: 1450, color: "#2FB463", edge: "#167A3D" },
	{ id: "diamant", name: "Diamant", from: 1575, color: "#5B7CFA", edge: "#2F47B8" },
	{ id: "amethyste", name: "Améthyste", from: 1700, color: "#9B5DE5", edge: "#5E2E9E" },
	{ id: "legende", name: "Légende", from: 1850, color: "#F4A62A", edge: "#2F47B8" },
];

export const rankImage = (rank: DuelRank) => `/duels/rangs/${rank.id}.webp`;

/** Cote de départ d'un joueur qui n'a pas encore fait de duel classé (ELO_START du back) */
export const ELO_START = 1000;

export const rankFor = (elo: number) => {
	let index = 0;
	DUEL_RANKS.forEach((rank, i) => {
		if (elo >= rank.from) index = i;
	});
	const current = DUEL_RANKS[index];
	const next = DUEL_RANKS[index + 1] ?? null;
	// Le Bois commence à 0 : la barre part de la cote de départ pour rester lisible
	const base = index === 0 ? Math.min(ELO_START, elo) : current.from;
	const progress = next ? Math.min(1, Math.max(0, (elo - base) / (next.from - base))) : 1;
	return { index, current, next, progress, pointsToNext: next ? next.from - elo : 0 };
};

export const rankById = (id: string) => DUEL_RANKS.find((rank) => rank.id === id) ?? DUEL_RANKS[0];
