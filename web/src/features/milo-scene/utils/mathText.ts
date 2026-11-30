/// L'IA écrit parfois ses formules en LaTeX (« \( \frac{1}{4} \) »). Le tableau
/// les affichait telles quelles : on les réécrit ici en texte lisible à la
/// craie (1/4, ×, ², √…), sans dépendance de rendu mathématique.

const SYMBOLS: [RegExp, string][] = [
	[/\\times/g, "×"],
	[/\\div/g, "÷"],
	[/\\cdot/g, "·"],
	[/\\pm/g, "±"],
	[/\\leq?(?![a-z])/g, "≤"],
	[/\\geq?(?![a-z])/g, "≥"],
	[/\\neq/g, "≠"],
	[/\\approx/g, "≈"],
	[/\\infty/g, "∞"],
	[/\\pi/g, "π"],
	[/\\alpha/g, "α"],
	[/\\beta/g, "β"],
	[/\\theta/g, "θ"],
	[/\\Delta/g, "Δ"],
	[/\\degree|\^\{?\\circ\}?/g, "°"],
	[/\\rightarrow|\\to(?![a-z])/g, "→"],
	[/\\Rightarrow/g, "⇒"],
	[/\\ldots|\\dots/g, "…"],
	[/\\%/g, "%"],
	[/\\left|\\right/g, ""],
	[/\\[,;:!]|\\quad|\\qquad|~/g, " "],
];

const SUPERSCRIPTS: Record<string, string> = {
	"0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
	"+": "⁺", "-": "⁻", "n": "ⁿ",
};

const toSuperscript = (value: string) =>
	[...value].every((c) => c in SUPERSCRIPTS) ? [...value].map((c) => SUPERSCRIPTS[c]).join("") : `^(${value})`;

/** Contenu d'un argument {…}, accolades imbriquées comprises */
const GROUP = "\\{((?:[^{}]|\\{[^{}]*\\})*)\\}";

/** Réécrit une formule LaTeX (sans ses délimiteurs) en texte simple */
export const latexToText = (latex: string): string => {
	let out = latex;
	// \frac{a}{b} et \dfrac{a}{b}, en boucle pour les fractions imbriquées
	const frac = new RegExp(`\\\\d?t?frac\\s*${GROUP}\\s*${GROUP}`, "g");
	for (let i = 0; i < 4 && frac.test(out); i++) {
		out = out.replace(frac, (_, a: string, b: string) => {
			const wrap = (s: string) => (/^[\w.,]+$/.test(s.trim()) ? s.trim() : `(${s.trim()})`);
			return `${wrap(a)}/${wrap(b)}`;
		});
	}
	out = out.replace(new RegExp(`\\\\sqrt\\s*${GROUP}`, "g"), (_, a: string) => `√(${a.trim()})`);
	out = out.replace(new RegExp(`\\\\(?:text|textbf|mathrm|mathbf|operatorname)\\s*${GROUP}`, "g"), "$1");
	for (const [pattern, symbol] of SYMBOLS) out = out.replace(pattern, symbol);
	out = out.replace(/\^\{([^{}]+)\}/g, (_, p: string) => toSuperscript(p.trim()));
	out = out.replace(/\^([0-9n+-])/g, (_, p: string) => toSuperscript(p));
	out = out.replace(/_\{([^{}]+)\}/g, "$1").replace(/_(\w)/g, "$1");
	// Commandes restantes inconnues : on garde le mot, sans la barre oblique
	out = out.replace(/\\([a-zA-Z]+)/g, "$1");
	out = out.replace(/[{}]/g, "");
	return out.replace(/\s{2,}/g, " ").trim();
};

/** Repère les formules délimitées dans un texte et les réécrit */
export const mathToText = (text: string): string => {
	if (!/[\\$]/.test(text)) return text;
	return (
		text
			.replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => latexToText(m))
			.replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => latexToText(m))
			.replace(/\$\$([\s\S]+?)\$\$/g, (_, m: string) => latexToText(m))
			// $…$ seulement si le contenu ressemble à du LaTeX (sinon, c'est peut-être un prix)
			.replace(/\$([^$\n]+?)\$/g, (whole, m: string) => (/[\\^_{}]/.test(m) ? latexToText(m) : whole))
	);
};
