import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import ScreenLayout from "@shared/components/ScreenLayout.component";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useFrame } from "@react-three/fiber";
import Canvas from "@shared/components/SafeCanvas.component";
import * as THREE from "three";
import { Environment, useAnimations } from "@react-three/drei";
import { Lock, Plus, ShoppingBag, Undo2 } from "lucide-react";
import "@features/milo-shop/styles/MiloShop.css";
import "@features/my-milo/styles/MyMilo.css";
import { useNavigate } from "react-router-dom";
import { showToast } from "@shared/store/toast/toast.store";
import { useUserStore } from "@shared/store/user/user.store";
import {
	TYPE_ICONS,
	TYPE_LABELS,
	isWheelType,
	raritySlug,
	type Cosmetic,
	type CosmeticType,
} from "@features/cosmetics/store/cosmetics.model";
import {
	getCosmeticErrorMessage,
	useEquipCosmetic,
	useLocker,
	useUnequipCosmetics,
} from "@features/cosmetics/store/cosmetics.queries";
import { useEquippedMeshNames } from "@features/cosmetics/hooks/useEquippedMeshNames";
import { blockedSlots, slotsFreedBy } from "@features/cosmetics/utils/outfitRules";
import { useDressing } from "@features/my-milo/hooks/useDressing";
import { useMiloInstance } from "@features/my-milo/hooks/useMiloInstance";
import { dressingGesture, type DressingRequest } from "@features/my-milo/utils/dressing";
import {
	alternateIdlesOnLoop,
	applyAngelCircleGlow,
	findAction,
	prepareMiloScene,
	twinAction,
	updateAngelCircleGlow,
} from "@features/my-milo/utils/miloModel";
import CosmeticVisual from "@features/milo-shop/components/CosmeticVisual.component";
import { formatMiloros } from "@features/milo-shop/utils/format";
import LockerPickerModal from "@features/my-milo/components/LockerPickerModal";
import DuelWheel from "@features/my-milo/components/DuelWheel.component";
import InterestsEditor from "@features/interests/components/InterestsEditor.component";
import InterestsPreview from "@features/interests/components/InterestsPreview.component";
import MiloConfirm from "@shared/components/MiloConfirm.component";
import MiloBubble from "@features/my-milo/components/MiloBubble.component";
import { PoofSmoke } from "@features/my-milo/components/MiloPoof.component";
import { POOF_TIMING, pirouetteAt } from "@features/my-milo/utils/miloPoof";
import {
	WHEEL_SLOT_COUNT,
	arrangeWheel,
	assignSlot,
	clearSlot,
} from "@features/cosmetics/utils/wheelSlots";
import { useMiloGaze } from "@features/landing/hooks/useMiloGaze";

/** Ancien stockage local de l'équipement, remplacé par l'API. */
const LEGACY_INVENTORY_KEY = "milo-inventory-storage";

/** Emplacements de la tenue, de la tête aux pieds. */
const OUTFIT_SLOTS: CosmeticType[] = [
	"cosmetic_hat",
	"cosmetic_glasses",
	"cosmetic_mustache",
	"cosmetic_tie",
	"cosmetic_shirt",
	"cosmetic_pant",
	"cosmetic_shoes",
	"cosmetic_gloves",
];
/** Gants et moustaches n'ont pas de case dédiée : affichés seulement si l'élève en possède. */
const OPTIONAL_SLOTS: CosmeticType[] = ["cosmetic_mustache", "cosmetic_gloves"];

/// --- Mise en scène (affichage seulement) ------------------------------------
/// Côté de Milo où se range chaque case : la tête à gauche, le corps à droite
const SLOT_SIDES: Partial<Record<CosmeticType, "left" | "right">> = {
	cosmetic_hat: "left",
	cosmetic_glasses: "left",
	cosmetic_mustache: "left",
	cosmetic_gloves: "left",
	cosmetic_tie: "right",
	cosmetic_shirt: "right",
	cosmetic_pant: "right",
	cosmetic_shoes: "right",
};
/// Hauteur de chaque case dans la scène (en % de la scène)
const SLOT_Y: Partial<Record<CosmeticType, number>> = {
	cosmetic_hat: 23,
	cosmetic_glasses: 39,
	cosmetic_mustache: 55,
	cosmetic_gloves: 71,
	cosmetic_tie: 38,
	cosmetic_shirt: 54,
	cosmetic_pant: 70,
	cosmetic_shoes: 86,
};
/// Ce que dit Milo quand on vient de l'habiller
const OUTFIT_CHEERS = [
	(name: string) => `J'adore ${name} !`,
	(name: string) => `Trop classe, ${name} !`,
	(name: string) => `${name}, c'est tout moi !`,
];
const WHEEL_CHEERS = [
	(name: string) => `${name} est prêt pour le duel !`,
	(name: string) => `Hâte d'envoyer ${name} en duel !`,
];

/// Le casier finit de se fermer (en secondes), puis Milo commence : on voit
/// tout son geste
const SHEET_CLOSING = 0.24;
/// Sur téléphone, les emplacements sont sous Milo : la page remonte d'abord
/// vers lui, et il l'attend pour commencer
const SCROLL_BACK = 0.6;
/// Hauteur de la barre du haut sur téléphone
const TOP_BAR = 64;

/// Clip à jouer quand on équipe un objet (cf. dressing.ts) ; le compteur permet de rejouer le même clip deux fois de suite
type EquipReaction = { clip: string; nonce: number };

/// Taille de Milo dans le .glb (unités), pour doser le saut et la fumée
const MILO_HEIGHT = 7.7;

type PickerTarget = { kind: "outfit"; type: CosmeticType } | { kind: "wheel"; slot: number };

interface MiloModel3DProps {
	reaction: EquipReaction | null;
	/// « Tout enlever » : chaque nouvelle valeur relance pirouette et fumée
	poof: number;
	/// Retrait en cours côté serveur : les accessoires restent cachés
	stripping: boolean;
	/// Dernier objet mis ou retiré : il arrive au bon moment du geste, avec ses
	/// étincelles, ou s'en va dans une bouffée de fumée
	dressing: DressingRequest | null;
	/// Milo qu'on fait tourner en le tenant (lu à chaque image)
	drag: { held: boolean; angle: number };
	/// Milo est chargé et affiché
	onReady?: () => void;
}

/// Milo qu'on tient et qu'on fait tourner : il suit le doigt, puis revient de
/// face en se balançant un peu quand on le lâche (ressort amorti)
const DRAG_FOLLOW = 22;
const SPRING = { stiffness: 70, damping: 7 };
/// Lâché, Milo se rattrape avec son « Arrival », en accéléré : comme s'il
/// atterrissait après qu'on l'a lâché d'un coup
const RELEASE_CLIP = "Arrival";
const RELEASE_SPEED = 1.9;

const MiloModel3D = ({ reaction, poof, stripping, dressing: dressingRequest, drag, onReady }: MiloModel3DProps) => {
	/// Copie dédiée : la rotation et la position posées ici resteraient sinon
	/// sur la scène du .glb, partagée avec tous les autres écrans
	const { scene, animations } = useMiloInstance();
	const { actions, mixer } = useAnimations(animations, scene);
	/// Il suit le curseur des yeux, sauf quand on le tient pour le faire tourner
	useMiloGaze(scene, () => !drag.held);
	/// Action qui joue en ce moment : tout fondu part d'elle. Sans ce suivi,
	/// équiper un chapeau pendant l'arrivée faisait partir HatLook d'un Idle
	/// arrêté, l'arrivée restait à plein poids et les deux poses se mélangeaient.
	const currentRef = useRef<THREE.AnimationAction | null>(null);
	const getCurrentAction = useCallback(() => currentRef.current, []);
	/// Ses vêtements (cf. dressingFx)
	const dressing = useDressing(scene, dressingRequest, getCurrentAction);
	const groupRef = useRef<THREE.Group>(null);
	const spinRef = useRef<THREE.Group>(null);
	const dragRef = useRef<THREE.Group>(null);
	const dragVelocity = useRef(0);
	const wasHeld = useRef(false);
	const announced = useRef(false);

	const { equippedMeshNames, accessoryMeshNames } = useEquippedMeshNames();

	/// Dès la phase de rendu, avant le premier frame : évite d'afficher Milo une
	/// frame en T-pose avec tous les accessoires visibles
	useMemo(() => {
		if (scene) prepareMiloScene(scene);
	}, [scene]);

	/// Pirouette : instant de départ (horloge du canvas), accessoires cachés
	/// sous la fumée, et dernières valeurs lues depuis la boucle de rendu
	const poofStart = useRef<number | null>(null);
	const poofPending = useRef(false);
	const bare = useRef(false);
	const equippedRef = useRef(equippedMeshNames);
	const strippingRef = useRef(stripping);
	equippedRef.current = equippedMeshNames;
	strippingRef.current = stripping;

	useEffect(() => {
		if (poof > 0) poofPending.current = true;
	}, [poof]);

	useEffect(() => {
		if (!scene) return;
		/// Pendant la pirouette, c'est elle qui décide : les accessoires ne
		/// disparaissent que sous la fumée, même si le serveur répond avant
		if (poofPending.current || poofStart.current !== null) return;
		dressing.setOutfit(equippedMeshNames);
		applyAngelCircleGlow(scene);
		scene.visible = true;
		if (!announced.current) {
			announced.current = true;
			/// (optionnel au cas où : en rechargement à chaud, la scène recevait
			/// parfois le nouveau code avec les anciennes props, et plantait)
			onReady?.();
		}
	}, [scene, dressing, equippedMeshNames, accessoryMeshNames, onReady]);

	const idleAction = useCallback(
		() => findAction(actions, "Idle") ?? findAction(actions, Object.keys(actions)[0] ?? ""),
		[actions],
	);

	const fadeTo = useCallback((wanted: THREE.AnimationAction | null, once: boolean, speed = 1) => {
		if (!wanted) return;
		const prev = currentRef.current;
		if (prev === wanted && !once) return;
		/// (même geste relancé avant sa fin : on fond vers son double)
		const next = prev === wanted && wanted.isRunning() ? twinAction(mixer, wanted) : wanted;
		next.reset();
		next.setEffectiveTimeScale(speed);
		next.setEffectiveWeight(1);
		next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
		next.clampWhenFinished = once;
		next.play();
		if (prev && prev !== next) next.crossFadeFrom(prev, 0.3, false);
		currentRef.current = next;
	}, [mixer]);

	/// Entrée en scène, puis attente en boucle
	useEffect(() => {
		if (Object.keys(actions).length === 0) return;
		const arrival = findAction(actions, "Arrival");
		if (arrival) fadeTo(arrival, true);
		else fadeTo(idleAction(), false);
	}, [actions, fadeTo, idleAction]);

	/// Un clip joué une fois (arrivée, réaction à un équipement) revient à
	/// l'attente, sauf s'il a déjà été remplacé par un autre
	useEffect(() => {
		const onFinished = (e: { action: THREE.AnimationAction }) => {
			if (e.action === currentRef.current) fadeTo(idleAction(), false);
		};
		mixer.addEventListener("finished", onFinished);
		return () => {
			mixer.removeEventListener("finished", onFinished);
		};
	}, [mixer, fadeTo, idleAction]);

	/// À chaque fin de boucle d'attente, Milo passe à une autre (Idle, Idle2…)
	useEffect(
		() => alternateIdlesOnLoop(mixer, actions, () => currentRef.current, (next) => fadeTo(next, false)),
		[mixer, actions, fadeTo],
	);

	/// Réaction à l'objet qu'on vient d'équiper (jamais au chargement : la
	/// réaction n'existe qu'après un choix dans le casier)
	useEffect(() => {
		if (!reaction) return;
		fadeTo(findAction(actions, reaction.clip), true);
	}, [reaction, actions, fadeTo]);

	useFrame((state, delta) => {
		if (groupRef.current) {
			/// Entrée par la gauche. `damp` (et un pas de temps borné) plutôt que
			/// lerp(x, 1, delta * 4) : au-delà de delta = 0,5 s (onglet en
			/// arrière-plan, image figée pendant un chargement), ce lerp dépassait
			/// sa cible de plus en plus à chaque image et Milo partait à des
			/// centaines d'unités hors de la loge : il ne réapparaissait jamais.
			groupRef.current.position.x = THREE.MathUtils.damp(groupRef.current.position.x, 1, 4, Math.min(delta, 0.1));
		}
		updateAngelCircleGlow(scene, state.clock.elapsedTime);

		/// On le tient : il suit le doigt. Lâché : il revient de face (ressort)
		const turn = dragRef.current;
		/// On vient de le lâcher : il se réceptionne (Arrival en accéléré),
		/// sauf pendant la pirouette de « Tout enlever »
		if (wasHeld.current && !drag.held && poofStart.current === null) {
			fadeTo(findAction(actions, RELEASE_CLIP), true, RELEASE_SPEED);
		}
		wasHeld.current = drag.held;
		if (turn) {
			const dt = Math.min(delta, 0.05);
			if (drag.held) {
				turn.rotation.y = THREE.MathUtils.damp(turn.rotation.y, drag.angle, DRAG_FOLLOW, dt);
				dragVelocity.current = 0;
			} else if (Math.abs(turn.rotation.y) > 0.0005 || Math.abs(dragVelocity.current) > 0.0005) {
				dragVelocity.current += (-SPRING.stiffness * turn.rotation.y - SPRING.damping * dragVelocity.current) * dt;
				turn.rotation.y += dragVelocity.current * dt;
			} else {
				turn.rotation.y = 0;
			}
		}

		const now = state.clock.elapsedTime;
		if (poofPending.current) {
			poofPending.current = false;
			poofStart.current = now;
		}
		const spin = spinRef.current;
		if (poofStart.current === null || !spin) return;

		const t = now - poofStart.current;
		const pose = pirouetteAt(Math.min(t, POOF_TIMING.duration));
		spin.rotation.y = pose.rotationY;
		spin.position.y = pose.lift * MILO_HEIGHT;
		spin.scale.set(pose.scaleXZ, pose.scaleY, pose.scaleXZ);

		/// Sous le nuage : plus aucun accessoire
		if (!bare.current && t >= POOF_TIMING.hideAt) {
			bare.current = true;
			dressing.wear([]);
		}
		/// Fumée dissipée et serveur d'accord : retour à l'état réel (vide, ou
		/// la tenue d'avant si le retrait a échoué)
		if (t >= POOF_TIMING.smokeStart + POOF_TIMING.smokeLife + 0.15 && !strippingRef.current) {
			poofStart.current = null;
			bare.current = false;
			spin.rotation.y = 0;
			spin.position.y = 0;
			spin.scale.set(1, 1, 1);
			dressing.setOutfit(equippedRef.current);
		}
	});

	return (
		<group ref={groupRef} position={[-20, -4, -7]}>
			<group ref={dragRef}>
				<group ref={spinRef} position={[0, 0, -1]}>
					<primitive object={scene} scale={1} rotation={[0, -0.05, 0]} />
					<primitive object={dressing.group} />
				</group>
				<group position={[0, 0, -1]}>
					<PoofSmoke start={poofStart} height={MILO_HEIGHT} />
				</group>
			</group>
		</group>
	);
};

const MyMiloPage: React.FC = () => {
	const navigate = useNavigate();
	const userId = useUserStore((state) => state.user?.id);
	const [reaction, setReaction] = useState<EquipReaction | null>(null);
	/// « Tout enlever » : déclencheur de la pirouette, et retrait en cours
	const [poof, setPoof] = useState(0);
	const [stripping, setStripping] = useState(false);
	/// Objet que Milo enfile ou retire
	const [dressing, setDressing] = useState<DressingRequest | null>(null);
	const dressingNonce = useRef(0);
	const gestureTimer = useRef(0);
	useEffect(() => () => window.clearTimeout(gestureTimer.current), []);
	/// Attente avant que Milo commente (ms) : le temps qu'il enfile l'objet
	const cheerDelay = useRef(0);
	const [quiet, setQuiet] = useState(false);
	const quietTimer = useRef(0);
	useEffect(() => () => window.clearTimeout(quietTimer.current), []);
	const calm = useReducedMotion() ?? false;
	/// Milo qu'on fait tourner en le tenant (lu par la scène à chaque image)
	const drag = useRef({ held: false, angle: 0 });
	const dragX = useRef<{ x: number; id: number } | null>(null);
	const [grabbing, setGrabbing] = useState(false);
	/// Milo affiché (« Milo arrive… » d'ici là) ; la scène est recréée si le
	/// navigateur lui retire son contexte WebGL (sinon Milo restait invisible)
	const [modelReady, setModelReady] = useState(false);
	const handleModelReady = useCallback(() => setModelReady(true), []);
	const [canvasKey, setCanvasKey] = useState(0);
	const liveCanvas = useRef<HTMLCanvasElement | null>(null);
	const [picker, setPicker] = useState<PickerTarget | null>(null);
	// Force le recalcul de la roue quand les emplacements mémorisés changent
	const [slotVersion, setSlotVersion] = useState(0);

	const { data: locker, isLoading, isError } = useLocker();
	const equipMutation = useEquipCosmetic();
	const unequipMutation = useUnequipCosmetics();
	const isBusy = equipMutation.isPending || unequipMutation.isPending;

	useEffect(() => {
		try {
			localStorage.removeItem(LEGACY_INVENTORY_KEY);
		} catch {
			// stockage indisponible : rien à nettoyer
		}
	}, []);

	const items = useMemo(() => locker?.items ?? [], [locker]);
	const wheelSize = locker?.wheel_size ?? WHEEL_SLOT_COUNT;
	const wheelUsed = locker?.wheel_used ?? 0;

	/// Tenue : l'objet équipé par emplacement (clé absente = rien)
	const equippedByType = useMemo(() => {
		const map = new Map<CosmeticType, Cosmetic>();
		items.forEach((item) => {
			if (item.is_equipped && !isWheelType(item.type)) map.set(item.type, item);
		});
		return map;
	}, [items]);

	/// Emplacements fermés par un costume porté (le cadeau ferme « Cravates
	/// & nœuds »), avec le costume qui les ferme
	const blocked = useMemo(() => blockedSlots(equippedByType.values()), [equippedByType]);
	const notifyBlocked = useCallback(
		(type: CosmeticType, costume: Cosmetic) =>
			showToast(`« ${TYPE_LABELS[type]} » est fermé tant que Milo porte ${costume.name}.`, "info"),
		[],
	);

	const outfitSlots = useMemo(
		() =>
			OUTFIT_SLOTS.filter(
				(type) => !OPTIONAL_SLOTS.includes(type) || items.some((item) => item.type === type),
			),
		[items],
	);

	/// Roue : objets équipés répartis dans six cases, ordre mémorisé localement
	const wheelItems = useMemo(
		() => items.filter((item) => item.is_equipped && isWheelType(item.type)),
		[items],
	);
	const wheelSlots = useMemo(
		() => arrangeWheel(wheelItems, userId),
		// slotVersion : les emplacements mémorisés ont changé
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[wheelItems, userId, slotVersion],
	);
	const ownedWheelItems = useMemo(() => items.filter((item) => isWheelType(item.type)), [items]);

	const notifyError = useCallback((error: unknown) => showToast(getCosmeticErrorMessage(error), "error"), []);

	// ── Tenue ────────────────────────────────────────────────────────────────
	/// Ramène Milo à l'écran s'il en dépasse trop ; vrai si la page a dû bouger
	const bringMiloIntoView = () => {
		const canvas = liveCanvas.current;
		if (!canvas) return false;
		const { top, bottom, height } = canvas.getBoundingClientRect();
		const seen = Math.min(bottom, window.innerHeight) - Math.max(top, TOP_BAR);
		if (seen >= Math.min(height, window.innerHeight - TOP_BAR) * 0.85) return false;
		canvas.scrollIntoView({ behavior: "smooth", block: "center" });
		return true;
	};

	/// Milo enfile l'objet avec le geste qui va avec, ou le retire. (animations
	/// réduites : l'objet apparaît, ou disparaît, simplement)
	const playDressing = (kind: DressingRequest["kind"], item: Cosmetic) => {
		window.clearTimeout(gestureTimer.current);
		const gesture = dressingGesture(item.type);
		if (calm || !gesture) return;
		dressingNonce.current += 1;
		const nonce = dressingNonce.current;
		const wait = kind === "on" && bringMiloIntoView() ? SCROLL_BACK : SHEET_CLOSING;
		setDressing({
			nonce,
			kind,
			type: item.type,
			rarity: item.rarity,
			mesh: item.mesh_name,
			replaces: equippedByType.get(item.type)?.mesh_name,
			wait,
		});
		if (kind === "off") return;
		gestureTimer.current = window.setTimeout(() => setReaction({ clip: gesture.clip, nonce }), wait * 1000);
		/// Il s'habille : sa bulle s'efface (elle cacherait le chapeau qui tombe),
		/// puis revient avec son commentaire
		cheerDelay.current = (wait + gesture.setAt) * 1000;
		setQuiet(true);
		window.clearTimeout(quietTimer.current);
		quietTimer.current = window.setTimeout(() => setQuiet(false), cheerDelay.current);
	};

	const equipOutfit = async (item: Cosmetic) => {
		if (isBusy) return;
		const costume = blocked.get(item.type);
		if (costume) {
			notifyBlocked(item.type, costume);
			return;
		}
		setPicker(null);
		playDressing("on", item);
		/// Un costume retire en arrivant ce qu'il empêche de porter
		const freed = slotsFreedBy(item, equippedByType.keys()).map((type) => equippedByType.get(type));
		try {
			await equipMutation.mutateAsync({ cosmeticId: item.id, equipped: true });
			for (const other of freed) {
				if (other) await unequipMutation.mutateAsync(other.type);
			}
			const names = freed.flatMap((other) => (other ? [other.name] : []));
			if (names.length > 0) {
				showToast(`Milo a enlevé ${names.join(", ")} : ça ne va pas avec ${item.name}.`, "info");
			}
		} catch (error) {
			notifyError(error);
		}
	};

	const unequipType = (type: CosmeticType) => {
		if (isBusy) return;
		setPicker(null);
		const item = equippedByType.get(type);
		if (item) playDressing("off", item);
		unequipMutation.mutate(type, { onError: notifyError });
	};

	// ── Roue ─────────────────────────────────────────────────────────────────
	const placeInWheelSlot = async (slot: number, item: Cosmetic) => {
		if (isBusy || userId === undefined) return;
		const current = wheelSlots[slot];
		try {
			// Déjà dans la roue ailleurs : simple déplacement, aucun appel serveur
			if (item.is_equipped) {
				if (current && current.id !== item.id) {
					await equipMutation.mutateAsync({ cosmeticId: current.id, equipped: false });
				}
				assignSlot(userId, slot, item.id);
				setSlotVersion((v) => v + 1);
				setPicker(null);
				return;
			}
			if (current) {
				await equipMutation.mutateAsync({ cosmeticId: current.id, equipped: false });
			}
			await equipMutation.mutateAsync({ cosmeticId: item.id, equipped: true });
			assignSlot(userId, slot, item.id);
			setSlotVersion((v) => v + 1);
			setPicker(null);
		} catch (error) {
			notifyError(error);
		}
	};

	const clearWheelSlot = (slot: number) => {
		if (isBusy || userId === undefined) return;
		const current = wheelSlots[slot];
		if (!current) return;
		equipMutation.mutate(
			{ cosmeticId: current.id, equipped: false },
			{
				onSuccess: () => {
					clearSlot(userId, slot);
					setSlotVersion((v) => v + 1);
					setPicker(null);
				},
				onError: notifyError,
			},
		);
	};

	// « Tout enlever » demande confirmation : un clic de trop vidait la tenue et la roue
	const [confirmUnequip, setConfirmUnequip] = useState(false);
	const equippedCount = equippedByType.size + wheelUsed;

	const unequipAll = () => {
		setConfirmUnequip(false);
		if (isBusy) return;
		/// Pirouette et pouf de fumée, seulement si Milo porte quelque chose
		if (equippedByType.size > 0 && !calm) {
			setPoof((n) => n + 1);
			setStripping(true);
		}
		unequipMutation.mutate(undefined, {
			onSettled: () => setStripping(false),
			onSuccess: (data) => {
				showToast(
					data.unequipped === 0
						? "Milo ne portait déjà rien."
						: `Tout est retiré (${data.unequipped}). Tes objets restent dans ton casier.`,
					data.unequipped === 0 ? "info" : "success",
				);
			},
			onError: notifyError,
		});
	};

	// ── Popup courante ───────────────────────────────────────────────────────
	const pickerProps = (() => {
		if (!picker) return null;
		if (picker.kind === "outfit") {
			const current = equippedByType.get(picker.type) ?? null;
			return {
				title: TYPE_LABELS[picker.type],
				subtitle: "Choisis ce que Milo porte à cet emplacement",
				icon: <span aria-hidden="true">{TYPE_ICONS[picker.type]}</span>,
				items: items.filter((item) => item.type === picker.type),
				currentId: current?.id ?? null,
				emptyText: `Tu ne possèdes encore aucun objet de type « ${TYPE_LABELS[picker.type]} ».`,
				onPick: (item: Cosmetic) => void equipOutfit(item),
				onUnequip: () => unequipType(picker.type),
			};
		}
		const current = wheelSlots[picker.slot];
		const usedElsewhere = new Set(
			wheelSlots.filter((s, i): s is Cosmetic => Boolean(s) && i !== picker.slot).map((s) => s.id),
		);
		return {
			title: `Emplacement ${picker.slot + 1} de la roue`,
			subtitle: "Un sticker ou une danse à utiliser pendant les duels",
			icon: <img src="/landing/emoji/crossed_swords.webp" alt="" draggable={false} />,
			items: ownedWheelItems,
			currentId: current?.id ?? null,
			usedElsewhereIds: usedElsewhere,
			emptyText: "Tu ne possèdes encore ni sticker ni danse.",
			onPick: (item: Cosmetic) => void placeInWheelSlot(picker.slot, item),
			onUnequip: () => clearWheelSlot(picker.slot),
		};
	})();

	// ── Mise en scène (affichage seulement) ──────────────────────────────────
	/// Milo commente ce qu'on vient de lui mettre. On compare l'équipement à
	/// celui du rendu précédent ; le premier chargement ne déclenche rien.
	const [cheer, setCheer] = useState<string | null>(null);
	const cheerTimer = useRef(0);
	useEffect(() => () => window.clearTimeout(cheerTimer.current), []);
	const seenOutfit = useRef<Map<CosmeticType, number> | null>(null);
	const seenWheel = useRef<Set<number> | null>(null);
	useEffect(() => {
		if (!locker) return;
		const outfit = new Map([...equippedByType].map(([type, item]) => [type, item.id]));
		const wheel = new Set(wheelItems.map((item) => item.id));
		const prevOutfit = seenOutfit.current;
		const prevWheel = seenWheel.current;
		seenOutfit.current = outfit;
		seenWheel.current = wheel;
		if (!prevOutfit || !prevWheel) return;

		const newOutfit = [...equippedByType.values()].find((item) => prevOutfit.get(item.type) !== item.id);
		const newWheel = wheelItems.find((item) => !prevWheel.has(item.id));
		/// (il le dit une fois l'objet en place, pas pendant qu'il l'enfile)
		const say = (text: string, about?: Cosmetic) => {
			window.clearTimeout(cheerTimer.current);
			cheerTimer.current = window.setTimeout(() => {
				/// (refusé entre-temps par le serveur : il n'en parle pas)
				if (!about || seenOutfit.current?.get(about.type) === about.id) setCheer(text);
			}, cheerDelay.current);
			cheerDelay.current = 0;
		};
		if (newOutfit) say(OUTFIT_CHEERS[newOutfit.id % OUTFIT_CHEERS.length](newOutfit.name), newOutfit);
		else if (newWheel) say(WHEEL_CHEERS[newWheel.id % WHEEL_CHEERS.length](newWheel.name));
		else if (outfit.size === 0 && wheel.size === 0 && (prevOutfit.size > 0 || prevWheel.size > 0)) {
			say("Me revoilà au naturel !");
		}
	}, [locker, equippedByType, wheelItems]);

	const bubbleText = isLoading
		? "J'ouvre mon casier…"
		: isError
			? "Mon casier refuse de s'ouvrir…"
			: (cheer ??
				(equippedByType.size === 0
					? "Je n'ai rien sur le dos ! Choisis-moi une tenue."
					: "Touche une case pour changer ma tenue."));

	return (
		<ScreenLayout>
			<div className="mm">
				<div className="mm-wrap">
					{/* ---------- En-tête ---------- */}
					<motion.header
						className="mm-head"
						initial={calm ? false : { opacity: 0, y: -14 }}
						animate={{ opacity: 1, y: 0 }}
						transition={{ duration: 0.45, ease: "easeOut" }}
					>
						<div className="mm-head__copy">
							{/* Charte : jamais tout le titre en orange, il reste à l'encre */}
							<h1 className="mm-title">Personnalisation</h1>
							<p className="mm-lead">Habille Milo, prépare ta roue de duel et dis-lui ce que tu aimes.</p>
						</div>

						<div className="mm-head__side">
							<div className="mm-head__stats">
								{locker && (
									<div className="mm-wallet" title="Ton solde de miloros">
										<img src="/landing/emoji/coin.webp" alt="" className="mm-wallet__coin" draggable={false} />
										<span className="mm-wallet__text">
											<span className="mm-wallet__amount">{formatMiloros(locker.miloro_coin)}</span>
											<span className="mm-wallet__unit">miloros</span>
										</span>
									</div>
								)}
								<div className="mm-stat" title="Objets dans ton casier">
									<img src="/landing/emoji/t_shirt.webp" alt="" className="mm-stat__icon" draggable={false} />
									<span className="mm-stat__text">
										<span className="mm-stat__value">{items.length}</span>
										<span className="mm-stat__unit">{items.length > 1 ? "objets" : "objet"}</span>
									</span>
								</div>
							</div>
							<div className="mm-head__actions">
								<button type="button" className="mm-btn mm-btn--primary" onClick={() => navigate("/boutique")}>
									<ShoppingBag size={19} aria-hidden="true" /> Boutique
								</button>
								<button
									type="button"
									className="mm-btn mm-btn--ghost"
									onClick={() => setConfirmUnequip(true)}
									disabled={isBusy}
									title="Retire la tenue complète et la roue. Tes objets restent dans ton casier."
								>
									<Undo2 size={18} aria-hidden="true" /> Tout enlever
								</button>
							</div>
						</div>
					</motion.header>

					<div className="mm-main">
						{/* ---------- Loge : Milo et sa tenue ---------- */}
						<motion.section
							className={`mm-stage${isBusy ? " is-busy" : ""}`}
							aria-labelledby="mm-outfit-title"
							initial={calm ? false : { opacity: 0, y: 16 }}
							animate={{ opacity: 1, y: 0 }}
							transition={{ type: "spring", stiffness: 120, damping: 18, delay: 0.05 }}
						>
							<div className="mm-stage__inner">
								<div className="mm-stage__scene" aria-hidden="true">
									<div className="mm-stage__orbit"><i /><i /><i /></div>
									<div className="mm-stage__sun" />
									<div className="mm-stage__podium" />
									<div className="mm-stage__shadow" />
									<img className="mm-stage__float mm-stage__float--1" src="/landing/emoji/sparkles.webp" alt="" />
									{!modelReady && (
										<span className="mm-stage__wait">
											<i />
											Milo arrive…
										</span>
									)}
									{/* On tient Milo pour le faire tourner ; lâché, il revient de face */}
									<div
										className={`mm-stage__grab${grabbing ? " is-grabbing" : ""}`}
										onPointerDown={(event) => {
											dragX.current = { x: event.clientX, id: event.pointerId };
											drag.current.held = true;
											drag.current.angle = 0;
											setGrabbing(true);
											try {
												event.currentTarget.setPointerCapture(event.pointerId);
											} catch {
												/// (pointeur déjà relâché : on le suit sans capture)
											}
										}}
										onPointerMove={(event) => {
											if (!dragX.current || dragX.current.id !== event.pointerId) return;
											drag.current.angle += (event.clientX - dragX.current.x) * 0.012;
											dragX.current.x = event.clientX;
										}}
										onPointerUp={() => {
											dragX.current = null;
											drag.current.held = false;
											setGrabbing(false);
										}}
										onPointerCancel={() => {
											dragX.current = null;
											drag.current.held = false;
											setGrabbing(false);
										}}
									/>
								</div>

								<div className="mm-stage__canvas" aria-hidden="true">
									{/* offsetSize : le canvas prend la taille de mise en page de sa
									    boîte, sans les transformations des parents. Sinon, mesuré
									    pendant une animation d'entrée, il restait trop petit (et Milo
									    décalé de son socle) jusqu'au premier scroll. */}
									<Canvas
										key={canvasKey}
										aria-hidden="true"
										camera={{ position: [0, 0, 5], fov: 45 }}
										resize={{ offsetSize: true }}
										/// La toile laisse passer les clics : R3F l'y autorise d'office
										/// (pointer-events: auto), ce qui cachait la zone où l'on tient
										/// Milo pour le faire tourner. Rien n'est cliquable dans la scène.
										style={{ pointerEvents: "none" }}
										onCreated={({ gl }) => {
											const canvas = gl.domElement;
											liveCanvas.current = canvas;
											/// Contexte retiré par le navigateur (trop de scènes 3D, GPU
											/// réinitialisé…) : on recrée la scène. Les pertes des toiles
											/// déjà remplacées ou démontées sont ignorées.
											canvas.addEventListener("webglcontextlost", () => {
												if (liveCanvas.current !== canvas || !canvas.isConnected) return;
												liveCanvas.current = null;
												setModelReady(false);
												setCanvasKey((k) => k + 1);
											});
										}}
									>
										{/* Reflets de Milo : HDR servi par le site (le preset de drei le téléchargeait
										    sur githack, et la scène l'attendait ~1,6 s) */}
										<Environment files="/hdri/venice_sunset_1k.hdr" environmentIntensity={1.2} />
										<directionalLight position={[5, 5, 5]} intensity={0.8} color="#fff1e0" castShadow />
										<ambientLight intensity={0.2} />
										<MiloModel3D
											reaction={reaction}
											poof={poof}
											stripping={stripping}
											dressing={dressing}
											drag={drag.current}
											onReady={handleModelReady}
										/>
									</Canvas>
								</div>

								<header className="mm-stage__head">
									<h2 id="mm-outfit-title" className="mm-h2">Sa tenue</h2>
									{locker && (
										<span className="mm-count" aria-label={`${equippedByType.size} emplacements remplis sur ${outfitSlots.length}`}>
											{equippedByType.size}/{outfitSlots.length}
										</span>
									)}
								</header>

								<MiloBubble text={bubbleText} className={`mm-stage__bubble${quiet ? " is-quiet" : ""}`} />

								{isError && (
									<div className="mm-stage__error" role="alert">
										<img src="/landing/emoji/locked.webp" alt="" draggable={false} />
										<p>Impossible de charger ton casier pour le moment.</p>
									</div>
								)}

								{isLoading && (
									<ul className="mm-slots is-loading" aria-label="Ouverture du casier...">
										{OUTFIT_SLOTS.filter((t) => !OPTIONAL_SLOTS.includes(t)).map((type) => (
											<li
												key={type}
												className={`mm-slot-wrap is-${SLOT_SIDES[type]}`}
												style={{ "--y": `${SLOT_Y[type]}%` } as React.CSSProperties}
											>
												<span className="mm-slot mm-slot--skeleton" />
											</li>
										))}
									</ul>
								)}

								{locker && (
										<ul className="mm-slots">
											{outfitSlots.map((type, index) => {
												/// Fermé par un costume : rien n'y est porté, même si le
												/// serveur y garde un objet (Milo ne l'affiche pas)
												const costume = blocked.get(type);
												const item = costume ? undefined : equippedByType.get(type);
												const side = SLOT_SIDES[type] ?? "right";
												return (
													<li
														key={type}
														className={`mm-slot-wrap is-${side}`}
														style={{ "--y": `${SLOT_Y[type] ?? 50}%` } as React.CSSProperties}
													>
														<motion.button
															type="button"
															className={`mm-slot ${item ? `is-filled ms-r-${raritySlug(item.rarity)}` : costume ? "is-blocked" : "is-empty"}`}
															onClick={() =>
																costume ? notifyBlocked(type, costume) : setPicker({ kind: "outfit", type })
															}
															disabled={isBusy}
															title={
																item
																	? `${TYPE_LABELS[type]} : ${item.name}`
																	: costume
																		? `${TYPE_LABELS[type]} : fermé tant que Milo porte ${costume.name}`
																		: `${TYPE_LABELS[type]} : rien d'équipé`
															}
															initial={calm ? false : { opacity: 0, x: side === "left" ? -26 : 26, scale: 0.9 }}
															animate={{ opacity: 1, x: 0, scale: 1 }}
															transition={{ type: "spring", stiffness: 220, damping: 20, delay: 0.45 + index * 0.06 }}
														>
															<motion.span
																key={item?.id ?? "empty"}
																className="mm-slot__visual"
																initial={calm ? false : { scale: 0.45, rotate: -18 }}
																animate={{ scale: 1, rotate: 0 }}
																transition={{ type: "spring", stiffness: 420, damping: 16 }}
															>
																{item ? (
																	<CosmeticVisual item={item} className="mm-slot__img" />
																) : (
																	<>
																		<span className="mm-slot__ghost" aria-hidden="true">{TYPE_ICONS[type]}</span>
																		{costume ? (
																			<Lock className="mm-slot__lock" size={18} strokeWidth={2.6} />
																		) : (
																			<Plus className="mm-slot__plus" size={18} strokeWidth={3} />
																		)}
																	</>
																)}
															</motion.span>
															{item && <span key={`burst-${item.id}`} className="mm-burst" aria-hidden="true" />}
															<span className="mm-slot__text">
																<span className="mm-slot__type">{TYPE_LABELS[type]}</span>
																<span className="mm-slot__name">
																	{item ? item.name : costume ? `Pas avec ${costume.name}` : "Ajouter"}
																</span>
															</span>
															{item?.rarity === "legendaire" && (
																<img src="/landing/emoji/sparkles.webp" alt="" className="mm-slot__legend" draggable={false} />
															)}
														</motion.button>
													</li>
												);
											})}
										</ul>
								)}
							</div>
						</motion.section>

						{/* ---------- Roue des duels ---------- */}
						<motion.section
							className="mm-wheelcard"
							aria-labelledby="mm-wheel-title"
							initial={calm ? false : { opacity: 0, y: 22 }}
							animate={{ opacity: 1, y: 0 }}
							transition={{ type: "spring", stiffness: 120, damping: 18, delay: 0.15 }}
						>
							<div className="mm-wheelcard__layout">
							<header className="mm-wheelcard__head">
								<h2 id="mm-wheel-title" className="mm-h2">Roue des duels</h2>
								{locker && (
									<span className={`mm-count${wheelUsed >= wheelSize ? " is-full" : ""}`}>
										{wheelUsed}/{wheelSize}
									</span>
								)}
							</header>
							<p className="mm-wheelcard__hint">
								Stickers et danses envoyés à ton adversaire pendant un duel. Touche une case pour la remplir.
							</p>

							<div className="mm-wheelcard__body">
								{locker ? (
									<DuelWheel
										slots={wheelSlots}
										used={wheelUsed}
										size={wheelSize}
										disabled={isBusy}
										onOpenSlot={(slot) => setPicker({ kind: "wheel", slot })}
									/>
								) : (
									<div className={`mm-wheel mm-wheel--placeholder${isError ? " is-error" : ""}`} aria-hidden="true">
										<div className="mm-wheel__hub">
											{isError ? (
												<img src="/landing/emoji/locked.webp" alt="" className="mm-wheel__hub-icon" draggable={false} />
											) : (
												<span className="mm-spin-ring" />
											)}
										</div>
									</div>
								)}
							</div>

							{locker && (
								<p className="mm-wheelcard__foot">
									<img src="/landing/emoji/video_game.webp" alt="" draggable={false} />
									<span>
										{ownedWheelItems.length === 0
											? "Aucun sticker ni danse dans ton casier pour l'instant."
											: `${ownedWheelItems.length} ${ownedWheelItems.length > 1 ? "stickers et danses" : "sticker ou danse"} dans ton casier.`}
									</span>
								</p>
							)}
							</div>
						</motion.section>
					</div>

					{/* ---------- Centres d'intérêt : Milo s'en sert pour personnaliser les exercices ---------- */}
					<motion.section
						className="mm-interests"
						aria-labelledby="mm-interests-title"
						initial={calm ? false : { opacity: 0, y: 22 }}
						animate={{ opacity: 1, y: 0 }}
						transition={{ type: "spring", stiffness: 120, damping: 18, delay: 0.25 }}
					>
						<div className="mm-interests__layout">
							<div className="mm-interests__main">
								<header className="mm-interests__head">
									<h2 id="mm-interests-title" className="mm-h2">Centres d'intérêt</h2>
									<p className="mm-interests__hint">
										Milo s'en sert pour créer des exercices qui parlent de ce que tu aimes.
									</p>
								</header>
								<InterestsEditor />
							</div>
							<InterestsPreview />
						</div>
					</motion.section>
				</div>

				<MiloConfirm
					isOpen={confirmUnequip}
					title="Tout enlever ?"
					message={
						<>
							<p>
								{equippedCount > 0 ? (
									<>
										Milo va retirer <b>toute sa tenue</b> et vider <b>ta roue de duel</b>.
									</>
								) : (
									<>Milo ne porte rien pour l'instant.</>
								)}
							</p>
							<p>Pas d'inquiétude : tes objets restent dans ton casier, tu pourras les remettre quand tu veux.</p>
						</>
					}
					confirmLabel="Oui, tout enlever"
					cancelLabel="Non, je garde"
					onConfirm={unequipAll}
					onCancel={() => setConfirmUnequip(false)}
				/>

				<AnimatePresence>
					{pickerProps && (
						<LockerPickerModal
							key="picker"
							{...pickerProps}
							busy={isBusy}
							onClose={() => setPicker(null)}
							onShop={() => navigate("/boutique")}
						/>
					)}
				</AnimatePresence>
			</div>
		</ScreenLayout>
	);
};

export default MyMiloPage;
