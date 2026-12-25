import { lazy, type ComponentType, type ReactNode } from "react";

/// lazy() pour un décor (une scène 3D…) : si son fichier ne se télécharge pas
/// (réseau coupé, site mis à jour pendant la visite), la page s'affiche sans
/// lui, ou avec son `fallback` s'il en a un. Avec lazy() seul, cette erreur
/// ferait disparaître toute la page.
export const lazyDecor = <P,>(load: () => Promise<{ default: ComponentType<P> }>) =>
	lazy(() => load().catch(() => ({ default: Missing as ComponentType<P> })));

const Missing = ({ fallback = null }: { fallback?: ReactNode }) => fallback;
