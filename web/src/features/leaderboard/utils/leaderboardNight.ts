import { nightMixAt } from "@features/milo-scene/hooks/useDayNight";

/** Jour ou nuit selon l'heure de l'appareil, comme l'accueil (0 : jour, 1 : nuit).
 *  ?ciel=nuit ou ?ciel=jour dans l'adresse pour le forcer (tests). */
export function nightNow() {
	const forced = new URLSearchParams(window.location.search).get("ciel");
	if (forced === "nuit") return 1;
	if (forced === "jour") return 0;
	return nightMixAt(new Date());
}
