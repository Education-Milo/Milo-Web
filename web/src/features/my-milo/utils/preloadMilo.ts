import { versioned } from "@shared/utils/assetVersion";

/// La 3D de Milo (Three.js et son modèle, plus de 4 Mo) ne fait pas partie du
/// démarrage du site : la connexion, la FAQ ou les pages légales s'ouvrent sans
/// elle. Pour ne pas l'attendre là où Milo est à l'écran, elle est téléchargée
/// d'avance, en arrière-plan, dès qu'on sait qu'on va le voir : session
/// rouverte, formulaire de connexion ou d'inscription en cours de saisie, page
/// publique qui le montre.
///
/// Ce fichier est chargé partout : il ne doit rien importer de miloModel.ts ni
/// de Three.js, sinon toute la 3D revient dans le démarrage.

/// Modèle 3D de Milo, décrit dans miloModel.ts
/// (adresse avec l'empreinte du fichier : chaque export est retéléchargé, cf. versioned)
export const MILO_MODEL_PATH = versioned("/MiloV22.glb");

let started = false;

export function preloadMilo() {
	if (started) return;
	started = true;
	/// Le modèle, de loin le plus lourd, part sans attendre Three.js, qui reprend
	/// ce téléchargement au lieu d'en lancer un autre (d'où `crossOrigin` : il
	/// faut exactement la même requête que la sienne)
	const link = document.createElement("link");
	link.rel = "preload";
	link.as = "fetch";
	link.crossOrigin = "anonymous";
	link.href = MILO_MODEL_PATH;
	document.head.append(link);
	/// Le Milo des duels : il lit le modèle dès son chargement (useGLTF.preload)
	import("@features/duels/components/DuelMilo3D.component").catch(() => {
		/* réseau coupé : la page qui montre Milo réessaiera elle-même */
	});
}

/// Pour une page qui montre Milo : `lazy(withMilo(() => import(…)))`. Sa 3D part
/// en même temps que la page, sans attendre qu'elle soit arrivée.
export const withMilo =
	<T,>(load: () => Promise<T>) =>
	() => {
		preloadMilo();
		return load();
	};
