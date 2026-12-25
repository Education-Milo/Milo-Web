import React from "react";
import Emoji3D from "@features/landing/ui/Emoji3D.component";
import type { Emoji3DName } from "@features/landing/data/landing.data";
import "@shared/styles/MiloHeroArt.css";

interface MiloHeroArtProps {
	/// Icônes 3D qui flottent autour de Milo : en haut à gauche, puis à droite
	icons: [Emoji3DName, Emoji3DName];
	/// Clic sur Milo, et ce qu'il fait (pour les lecteurs d'écran)
	onClick?: () => void;
	label?: string;
	/// La scène 3D (cf. MiloHero3D)
	children: React.ReactNode;
}

/// Milo dans l'en-tête d'une page, devant son grand soleil feu : le même cadre
/// partout (Cours, Documents). Voir MiloHeroArt.css pour la carte qui l'accueille.
const MiloHeroArt: React.FC<MiloHeroArtProps> = ({ icons, onClick, label, children }) => {
	const content = (
		<>
			<span className="mh-sun" aria-hidden="true" />
			<Emoji3D name={icons[0]} className="mh-icon mh-icon--1" />
			<Emoji3D name={icons[1]} className="mh-icon mh-icon--2" />
			<div className="mh-milo">{children}</div>
		</>
	);
	return onClick ? (
		<button type="button" className="mh-art" onClick={onClick} aria-label={label}>
			{content}
		</button>
	) : (
		<div className="mh-art" aria-hidden="true">
			{content}
		</div>
	);
};

export default MiloHeroArt;
