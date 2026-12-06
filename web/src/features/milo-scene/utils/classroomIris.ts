import type { IrisTarget } from "@shared/utils/irisTransition";

/// Sortie de classe vers l'accueil : le rideau en cercle (cf. irisTransition)
/// se referme sur la tête de Milo. La scène 3D fournit de quoi la situer à
/// l'écran (px dans la fenêtre), calculée à la demande à chaque image du
/// rideau ; `null` tant que Milo n'est pas dans la scène.
export const classroomIris: { locate: (() => IrisTarget | null) | null } = { locate: null };
