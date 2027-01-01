import React, { useEffect, useRef, useState, type CSSProperties } from "react";

interface FlyingItem {
	name: string;
	/// En % de la scène : x = milieu de l'objet, y = son bord haut
	x: number;
	y: number;
	width: number;
	tilt: number;
}

/// Les objets qui s'échappent de la malle, dans l'ordre où ils jaillissent.
/// Pour en changer un : une image détourée de 240 px dans /public/boutique
const FLYING_ITEMS: FlyingItem[] = [
	{ name: "casque-vr", x: 13, y: 22, width: 24, tilt: -10 },
	{ name: "couronne", x: 88, y: 18, width: 20, tilt: 13 },
	{ name: "lunettes", x: 9, y: 51, width: 24, tilt: -6 },
	{ name: "casque-gamer", x: 94, y: 48, width: 20, tilt: 10 },
];

/// Passé ce délai, la scène se montre même si une image tarde encore
const LATE = 4000;

/// Vrai une fois toutes les images décodées : elles arrivent ensemble, en
/// douceur, au lieu de surgir l'une après l'autre au fil du téléchargement
function useImagesReady(root: React.RefObject<HTMLElement | null>): boolean {
	const [ready, setReady] = useState(false);

	useEffect(() => {
		let alive = true;
		const show = () => {
			if (alive) setReady(true);
		};
		const images = Array.from(root.current?.querySelectorAll("img") ?? []);
		void Promise.allSettled(images.map((image) => image.decode())).then(show);
		const late = setTimeout(show, LATE);
		return () => {
			alive = false;
			clearTimeout(late);
		};
	}, [root]);

	return ready;
}

/// En-tête de la boutique : Milo jaillit de sa malle à costumes, et les objets
/// s'en échappent. Trois couches (malle, Milo, avant de la malle) : il sort
/// vraiment de derrière le bord. Tout bouge en CSS (transform et opacité).
const ShopHeroArt: React.FC = () => {
	const scene = useRef<HTMLDivElement>(null);
	const ready = useImagesReady(scene);

	return (
		<div ref={scene} className={`ms-hero__art${ready ? " is-ready" : ""}`} aria-hidden="true">
			<div className="ms-hero__sun" />
			<div className="ms-hero__stage">
				<img className="ms-hero__trunk" src="/boutique/malle.webp" alt="" draggable={false} />
				{FLYING_ITEMS.map((item, i) => (
					<span
						key={item.name}
						className="ms-hero__item"
						style={{ "--x": item.x, "--y": item.y, "--w": item.width, "--tilt": `${item.tilt}deg`, "--i": i } as CSSProperties}
					>
						<img src={`/boutique/${item.name}.webp`} alt="" draggable={false} />
					</span>
				))}
				<div className="ms-hero__milo">
					<img src="/boutique/milo.webp" alt="" draggable={false} />
				</div>
				<img className="ms-hero__front" src="/boutique/malle-avant.webp" alt="" draggable={false} />
				<span className="ms-hero__hat">
					<img src="/boutique/haut-de-forme.webp" alt="" draggable={false} />
				</span>
			</div>
		</div>
	);
};

export default ShopHeroArt;
