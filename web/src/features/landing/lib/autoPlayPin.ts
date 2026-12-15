import { ScrollTrigger } from "@features/landing/lib/gsap";
import { getLenis, isProgrammaticScroll } from "@features/landing/lib/smoothScroll";

/// Après l'animation, le scroll reste bloqué un instant : l'inertie du
/// trackpad ne fait pas filer la page jusqu'à la section suivante.
const COOLDOWN_MS = 450;

type AutoPlayPinVars = Omit<ScrollTrigger.Vars, "pin" | "scrub" | "animation" | "invalidateOnRefresh"> & {
	/// Durée de l'animation jouée en avant (secondes)
	duration: number;
	/// Facteur de vitesse quand on remonte (l'animation se rejoue à l'envers)
	reverseSpeed?: number;
	/// Recalcule les valeurs dépendant de la fenêtre (fonctions) à chaque refresh.
	/// La timeline ne doit alors contenir que des to / fromTo (pas de from).
	invalidateOnRefresh?: boolean;
	/// Appelé au lancement de l'animation (dans un sens ou dans l'autre)
	onPlay?: () => void;
};

/// Épingle une section et joue sa timeline d'un coup dès le premier scroll,
/// au lieu de la lier à la molette (scrub) : l'utilisateur n'a pas à scroller
/// pendant toute l'animation. Le scroll est bloqué le temps qu'elle se joue,
/// puis la page reprend à la sortie de l'épinglage. En remontant, la timeline
/// se rejoue à l'envers. Un défilement lancé par le code (ancre, navbar)
/// traverse la section en suivant le scroll, sans blocage.
/// Retourne un nettoyage à appeler au démontage (débloque le scroll si besoin).
export function autoPlayPin(timeline: gsap.core.Timeline, vars: AutoPlayPinVars) {
	const { duration, reverseSpeed = 1.6, invalidateOnRefresh = false, onPlay, ...trigger } = vars;
	const rawDuration = timeline.duration();
	timeline.pause(0);

	let atEnd = false;
	let busy = false;
	let cooldown = 0;

	/// Place la timeline sans la jouer : sens normal, à l'arrêt, sans callback
	const seek = (progress: number) => {
		timeline.eventCallback("onComplete", null).eventCallback("onReverseComplete", null);
		timeline.pause().reversed(false).progress(progress);
	};

	const play = (st: ScrollTrigger, forward: boolean) => {
		busy = true;
		onPlay?.();
		const lenis = getLenis();
		// La section est épinglée : sauter au bout de l'épinglage ne se voit pas
		const target = forward ? st.end : st.start;
		if (lenis) {
			lenis.scrollTo(target, { immediate: true, force: true });
			lenis.stop();
		} else {
			window.scrollTo({ top: target, behavior: "instant" });
		}

		const done = () => {
			atEnd = forward;
			cooldown = window.setTimeout(() => {
				busy = false;
				getLenis()?.start();
			}, COOLDOWN_MS);
		};
		seek(forward ? 0 : 1);
		timeline.timeScale((rawDuration / duration) * (forward ? 1 : reverseSpeed));
		timeline.eventCallback(forward ? "onComplete" : "onReverseComplete", done);
		if (forward) timeline.play();
		else timeline.reverse();
	};

	ScrollTrigger.create({
		...trigger,
		pin: true,
		onUpdate: (self) => {
			if (busy) return;
			// Ancre ou bouton : la section suit simplement le défilement
			if (isProgrammaticScroll()) {
				seek(self.progress);
				atEnd = self.progress >= 1;
				return;
			}
			const inside = self.progress > 0 && self.progress < 1;
			if (!inside) return;
			if (!atEnd && self.direction === 1) play(self, true);
			else if (atEnd && self.direction === -1) play(self, false);
		},
		// Saut d'un coup par-dessus la section (touche Fin, barre de défilement)
		onLeave: () => {
			if (busy) return;
			seek(1);
			atEnd = true;
		},
		onLeaveBack: () => {
			if (busy) return;
			seek(0);
			atEnd = false;
		},
		// Mesures faites au repos : les valeurs en fonction seront recalculées
		onRefreshInit: () => {
			if (!busy && invalidateOnRefresh) {
				seek(0);
				timeline.invalidate();
			}
		},
		// Rétablit l'état selon la position (page rechargée plus bas, redimensionnement)
		onRefresh: (self) => {
			if (busy) return;
			atEnd = self.progress > 0;
			seek(atEnd ? 1 : 0);
		},
	});

	return () => {
		window.clearTimeout(cooldown);
		if (busy) getLenis()?.start();
		busy = false;
	};
}
