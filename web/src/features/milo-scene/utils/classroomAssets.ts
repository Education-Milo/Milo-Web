import { MILO_MODEL_PATH } from "@features/my-milo/utils/miloModel";
import { versioned } from "@shared/utils/assetVersion";

export const CLASSROOM_MODEL = versioned("/classroom2.glb");

/// Les gestes de Milo quand il entre en classe (un clip seul, sans maillage :
/// il n'est chargé qu'avec la salle)
export const ENTRANCE_MODEL = versioned("/classroom/entree.glb");

/// Les gros fichiers de la salle, suivis en octets par l'écran de chargement
/// (le reste — textures de nuit, environnement — ne pèse presque rien)
export const CLASSROOM_DOWNLOADS = [CLASSROOM_MODEL, MILO_MODEL_PATH] as const;
