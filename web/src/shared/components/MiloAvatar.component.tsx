import React, { useEffect, useRef, useState } from "react";

interface MiloAvatarProps {
	/// Maillages équipés par CET utilisateur (champ `mesh_name` des cosmétiques).
	/// Pour soi, ils viennent de GET /user/{id}/locker/equipped ; pour un ami,
	/// du catalogue via useMeshNamesForItemIds.
	equippedMeshNames?: string[];
	/// Repli affiché tant que le portrait n'est pas rendu, ou s'il échoue
	initials: string;
	className?: string;
}

/// Un portrait n'est demandé que lorsqu'il approche de l'écran (px)
const NEAR_SCREEN = "300px";

/// Photo de profil : le Milo de l'utilisateur, avec ses accessoires.
/// Le rendu 3D est mutualisé et mis en cache (cf. miloAvatar.ts), afin qu'une
/// liste d'amis n'ouvre pas un contexte WebGL par carte.
const MiloAvatar: React.FC<MiloAvatarProps> = ({
	equippedMeshNames,
	initials,
	className,
}) => {
	const [src, setSrc] = useState<string | null>(null);
	/// Clé stable : évite de relancer un rendu à chaque re-render du parent
	const key = [...(equippedMeshNames ?? [])].sort().join("|");
	const holder = useRef<HTMLSpanElement>(null);
	const [near, setNear] = useState(false);

	useEffect(() => {
		const element = holder.current;
		if (near || !element) return;
		const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), {
			rootMargin: NEAR_SCREEN,
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [near]);

	useEffect(() => {
		if (!near) return;
		let cancelled = false;
		const names = key ? key.split("|") : [];
		// Three.js n'est chargé qu'ici, après le premier affichage : la barre
		// latérale (présente sur toutes les pages) ne l'embarque plus d'office
		import("@features/my-milo/utils/miloAvatar")
			.then(({ renderMiloAvatar }) => renderMiloAvatar(names, () => cancelled))
			.then((url) => {
				if (!cancelled) setSrc(url);
			})
			.catch(() => {
				/* portrait indisponible : les initiales restent affichées */
			});
		return () => {
			cancelled = true;
		};
	}, [key, near]);

	if (!src) {
		return (
			<span ref={holder} className={className}>
				{initials}
			</span>
		);
	}

	return (
		<img
			src={src}
			alt=""
			className={`milo-avatar-img${className ? ` ${className}` : ""}`}
			draggable={false}
		/>
	);
};

export default MiloAvatar;
