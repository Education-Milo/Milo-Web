/// Chacun son tour : des chargements lourds qui se suivent au lieu de tomber
/// tous en même temps (les Milo du podium, par exemple).
export function createTurnQueue() {
	interface Turn {
		order: number;
		start: () => void;
	}
	const waiting: Turn[] = [];
	let current: Turn | null = null;
	let whenDone: (() => void) | null = null;

	const next = () => {
		if (current) return;
		if (waiting.length === 0) {
			whenDone?.();
			whenDone = null;
			return;
		}
		waiting.sort((a, b) => a.order - b.order);
		current = waiting.shift() ?? null;
		current?.start();
	};

	return {
		/// Appelée une fois que tout le monde est passé
		onceDone(callback: () => void) {
			whenDone = callback;
		},
		/// Demande un tour (les plus petits `order` d'abord). Renvoie la fonction à
		/// appeler une fois le chargement fini, ou s'il n'est plus utile.
		request(order: number, start: () => void) {
			const turn: Turn = { order, start };
			waiting.push(turn);
			/// (après les demandes faites au même moment, pour les classer d'abord)
			queueMicrotask(next);
			return () => {
				const index = waiting.indexOf(turn);
				if (index >= 0) waiting.splice(index, 1);
				if (current !== turn) return;
				current = null;
				queueMicrotask(next);
			};
		},
	};
}

export type TurnQueue = ReturnType<typeof createTurnQueue>;
