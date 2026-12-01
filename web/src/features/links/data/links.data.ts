/// Liens de la page publique /liens (ex-Linktree : linktr.ee/milo_education).
///
/// ⚠️ Imports RELATIFS uniquement (aucun ici) : ce fichier est aussi lu par
/// tools/seo/prerender.ts, qui génère la version statique de la page.

export type LinkIcon = "milo" | "beta" | "instagram" | "tiktok" | "linkedin" | "notion";


export interface MiloLink {
	id: string;
	label: string;
	/** Petite ligne sous le titre */
	hint: string;
	href: string;
	icon: LinkIcon;
	/** Ce que Milo dit quand on survole (ou cible au clavier) le lien */
	pitch: string;
	/** Lien interne au site (pas de nouvel onglet) */
	internal?: boolean;
	/** Mis en avant en tête de liste */
	featured?: boolean;
}

export const LINKS_GREETING = "Salut, moi c'est Milo ! Voici où me retrouver.";

export const MILO_LINKS: MiloLink[] = [
	{
		id: "site",
		label: "Réviser avec Milo",
		hint: "milo-education.fr",
		href: "/",
		icon: "milo",
		internal: true,
		featured: true,
		pitch: "Cours, QCM, missions et duels entre amis, de la 6e à la 3e.",
	},
	{
		id: "beta",
		label: "Rejoins les bêta-testeurs",
		hint: "Teste Milo avant tout le monde",
		href: "https://docs.google.com/forms/d/e/1FAIpQLSfx9qfe8mfrwe-0COSIAUjHyz27EkFT3G2yskC3QYi2muqWRQ/viewform",
		icon: "beta",
		pitch: "Teste l'appli avant sa sortie et dis-nous ce qu'il faut améliorer.",
	},
	{
		id: "instagram",
		label: "Instagram",
		hint: "@milo_educ",
		href: "https://www.instagram.com/milo_educ",
		icon: "instagram",
		pitch: "Les nouveautés de l'appli et des astuces de révision.",
	},
	{
		id: "tiktok",
		label: "TikTok",
		hint: "@milo_education",
		href: "https://www.tiktok.com/@milo_education",
		icon: "tiktok",
		pitch: "Des vidéos courtes pour réviser.",
	},
	{
		id: "linkedin",
		label: "LinkedIn",
		hint: "Milo Education",
		href: "https://www.linkedin.com/company/milo-education/",
		icon: "linkedin",
		pitch: "L'équipe d'étudiants Epitech derrière Milo.",
	},
	{
		id: "backlog",
		label: "UX Backlog du projet",
		hint: "Notre feuille de route sur Notion",
		href: "https://www.notion.so/2e65de35b0488085bc30ccc930aa1e16?v=2e65de35b04880df9305000c7ce6fae4",
		icon: "notion",
		pitch: "Ce qu'on prépare pour les prochaines versions.",
	},
];
