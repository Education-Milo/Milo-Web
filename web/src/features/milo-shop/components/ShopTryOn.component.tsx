import React, { Suspense, useCallback, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { RotateCcw, RotateCw } from "lucide-react";
import type { DuelDance } from "@features/duels/components/DuelMilo3D.component";
import { useEquipped } from "@features/cosmetics/store/cosmetics.queries";
import { useEquippedMeshNames } from "@features/cosmetics/hooks/useEquippedMeshNames";
import type { Cosmetic } from "@features/cosmetics/store/cosmetics.model";
import { outfitWith, wearableOutfit } from "@features/cosmetics/utils/outfitRules";
import { dressingGesture, type DressingRequest } from "@features/my-milo/utils/dressing";
import CosmeticVisual from "@features/milo-shop/components/CosmeticVisual.component";
import { lazyDecor } from "@shared/utils/lazyDecor";

/// Cabine d'essayage : le Milo de l'élève, en entier et avec sa tenue
/// actuelle, enfile l'objet devant lui, avec le geste qui va avec (cf.
/// dressing.ts) et les mêmes effets que dans « Mon Milo ». « Sans / Avec »
/// compare à la tenue actuelle ; on le fait tourner en le glissant. Une danse,
/// il la danse. Scène 3D partagée (canal « shop ») : rouvrir la cabine est immédiat.

const SharedMilo3D = lazyDecor(() => import("@shared/components/SharedMilo3D.component"));

/// Rotation par glissé (radians par pixel) et par bouton
const DRAG_SPIN = 0.012;
const STEP_SPIN = Math.PI / 4;

/// La scène persiste d'une ouverture à l'autre : ses numéros d'animation doivent toujours croître
let danceSeq = 0;

const ShopTryOn: React.FC<{ item: Cosmetic }> = ({ item }) => {
	const reduceMotion = Boolean(useReducedMotion());
	const { data: equipped } = useEquipped();
	/// (enregistre aussi les maillages du catalogue : ceux qui ne sont pas portés restent cachés)
	useEquippedMeshNames();
	const isDance = item.type === "dance";

	/// Tenue actuelle, et la même avec l'objet à la place de celui de son
	/// emplacement (et sans ce qui ne va pas avec lui : essayer une cravate
	/// retire le costume cadeau, cf. outfitRules)
	const current = useMemo(
		() =>
			wearableOutfit(Object.values(equipped?.skins ?? {}))
				.map((skin) => skin.mesh_name)
				.filter((name): name is string => Boolean(name)),
		[equipped],
	);
	const withItem = useMemo(
		() =>
			outfitWith(Object.values(equipped?.skins ?? {}), item)
				.map((skin) => skin.mesh_name)
				.filter((name): name is string => Boolean(name)),
		[equipped, item],
	);

	const [mode, setMode] = useState<"with" | "without">("with");
	const [wearing, setWearing] = useState(false);
	const [dance, setDance] = useState<DuelDance | null>(null);
	const [dressing, setDressing] = useState<DressingRequest | null>(null);
	const [ready, setReady] = useState(false);
	const [spun, setSpun] = useState(false);
	/// Milo fait un geste ou danse
	const [busy, setBusy] = useState(false);
	const spinRef = useMemo(() => ({ current: 0 }), []);
	const drag = useRef<{ x: number; id: number } | null>(null);

	const play = useCallback((clip: string, now = false) => {
		danceSeq += 1;
		setDance({ clip, seq: danceSeq, now });
	}, []);

	/// Milo met ou retire l'objet : l'effet suit son geste (sans animation :
	/// l'objet apparaît, ou disparaît, simplement)
	const dress = useCallback(
		(on: boolean) => {
			setWearing(on);
			if (reduceMotion) return;
			if (on) play(dressingGesture(item.type)?.clip ?? "", true);
			else if (busy) play("Idle", true);
			setDressing({
				nonce: danceSeq += 1,
				kind: on ? "on" : "off",
				type: item.type,
				rarity: item.rarity,
				mesh: item.mesh_name,
				replaces: equipped?.skins[item.type]?.mesh_name,
			});
		},
		[item, equipped, busy, play, reduceMotion],
	);

	const handleReady = useCallback(() => {
		setReady(true);
		if (isDance) {
			if (!reduceMotion && item.mesh_name) play(item.mesh_name);
		} else dress(true);
		// eslint-disable-next-line react-hooks/exhaustive-deps -- une fois, quand Milo apparaît
	}, []);

	const choose = (next: "with" | "without") => {
		if (next === mode) return;
		setMode(next);
		dress(next === "with");
	};

	/* --- On fait tourner Milo en le glissant --- */
	const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
		drag.current = { x: event.clientX, id: event.pointerId };
		event.currentTarget.setPointerCapture(event.pointerId);
	};
	const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
		if (!drag.current || drag.current.id !== event.pointerId) return;
		spinRef.current += (event.clientX - drag.current.x) * DRAG_SPIN;
		drag.current.x = event.clientX;
		if (!spun) setSpun(true);
	};
	const onPointerUp = () => {
		drag.current = null;
	};
	const turn = (dir: number) => {
		spinRef.current += dir * STEP_SPIN;
		setSpun(true);
	};

	const meshes = isDance || !wearing ? current : withItem;

	return (
		<div className={`ms-tryon${ready ? " is-ready" : ""}`}>
			<div
				className="ms-tryon__cabin"
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={onPointerUp}
				onPointerCancel={onPointerUp}
			>
				<span className="ms-tryon__floor" aria-hidden="true" />
				{/* L'objet, le temps que Milo arrive */}
				<span className="ms-tryon__placeholder" aria-hidden="true">
					<CosmeticVisual item={item} className="ms-modal__visual" />
				</span>
				{!reduceMotion || !isDance ? (
					<Suspense fallback={null}>
						<SharedMilo3D
							channel="shop"
							equippedMeshNames={meshes}
							dance={dance}
							facing="front"
							spinRef={spinRef}
							dressing={dressing}
							onBusyChange={setBusy}
							onReady={handleReady}
							firstMountDelayMs={350}
							className="ms-tryon__milo"
						/>
					</Suspense>
				) : null}

				{/* L'objet essayé, en vignette */}
				<span className="ms-tryon__badge" aria-hidden="true">
					<CosmeticVisual item={item} />
				</span>

				{/* (une fois son geste fini : elle cacherait ses chaussures) */}
				{ready && !spun && !busy && (
					<span className="ms-tryon__hint" aria-hidden="true">
						Glisse pour le faire tourner
					</span>
				)}
				<div className="ms-tryon__turn">
					<button type="button" onClick={() => turn(-1)} aria-label="Tourner Milo vers la gauche">
						<RotateCcw size={18} strokeWidth={2.6} aria-hidden="true" />
					</button>
					<button type="button" onClick={() => turn(1)} aria-label="Tourner Milo vers la droite">
						<RotateCw size={18} strokeWidth={2.6} aria-hidden="true" />
					</button>
				</div>
			</div>

			{isDance ? (
				<button
					type="button"
					className="ms-btn ms-btn--ghost ms-btn--sm ms-tryon__replay"
					onClick={() => item.mesh_name && play(item.mesh_name)}
					disabled={!ready || reduceMotion}
				>
					Rejouer la danse
				</button>
			) : (
				<div className="ms-tryon__switch" role="radiogroup" aria-label="Comparer avec ta tenue actuelle">
					{(["without", "with"] as const).map((value) => (
						<button
							key={value}
							type="button"
							role="radio"
							aria-checked={mode === value}
							className={mode === value ? "is-on" : ""}
							onClick={() => choose(value)}
						>
							{mode === value && (
								<motion.span
									layoutId="msTryonSwitch"
									className="ms-tryon__switch-bg"
									transition={{ type: "spring", stiffness: 420, damping: 32 }}
								/>
							)}
							<span>{value === "with" ? "Avec" : "Sans"}</span>
						</button>
					))}
				</div>
			)}
		</div>
	);
};

export default ShopTryOn;
