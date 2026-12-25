/// Travaux de fond (les portraits de Milo…) : utiles, mais jamais pressés. Ils
/// attendent qu'aucune scène 3D ne soit en train de s'installer, puis un creux
/// dans le travail du navigateur : l'écran ne se fige pas pour eux.

const holds = new Set<symbol>();
const waiting = new Set<() => void>();

const isQuiet = () => holds.size === 0;

/// Une scène s'installe : les travaux de fond attendent. Renvoie de quoi les
/// relancer ; au bout de `maxMs`, ils reprennent de toute façon.
export function holdBackgroundWork(maxMs: number) {
	const hold = Symbol("scene");
	holds.add(hold);
	const release = () => {
		window.clearTimeout(timer);
		if (!holds.delete(hold) || !isQuiet()) return;
		const resumed = [...waiting];
		waiting.clear();
		resumed.forEach((resume) => resume());
	};
	const timer = window.setTimeout(release, maxMs);
	return release;
}

const idle = () =>
	new Promise<void>((resolve) => {
		if (typeof requestIdleCallback === "function") requestIdleCallback(() => resolve(), { timeout: 400 });
		else setTimeout(resolve, 30);
	});

/// Attend le prochain moment calme
export async function quietMoment() {
	do {
		if (!isQuiet()) await new Promise<void>((resolve) => waiting.add(resolve));
		await idle();
	} while (!isQuiet());
}
