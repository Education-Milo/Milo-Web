import React, { useMemo } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { BookOpen, FileUp, Home } from "lucide-react";
import type { SubjectResult } from "@features/ocr/types/ocr.types";
import { ROUTES } from "@shared/constants/routes";
import Emoji3D from "@features/landing/ui/Emoji3D.component";
import "@features/ocr/components/BulletinResult/BulletinResult.css";

/** Note à partir de laquelle une matière compte comme un point fort */
const STRONG_GRADE = 14;
/** Écart avec la moyenne de classe qui fait passer une matière en point fort */
const STRONG_GAP = 2;
/** Sous cette note, la matière est à travailler */
const WEAK_GRADE = 10;
/** Écart sous la moyenne de classe qui fait passer une matière à travailler */
const WEAK_GAP = 1;

type Level = "strong" | "weak" | "ok" | "unknown";

const levelOf = ({ grade, class_average }: SubjectResult): Level => {
	if (grade === null) return "unknown";
	if (grade < WEAK_GRADE) return "weak";
	if (class_average !== null && grade < class_average - WEAK_GAP) return "weak";
	if (grade >= STRONG_GRADE) return "strong";
	if (class_average !== null && grade >= class_average + STRONG_GAP) return "strong";
	return "ok";
};

const formatGrade = (value: number | null) =>
	value === null ? "–" : value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });

const LEVEL_LABEL: Record<Level, string> = {
	strong: "Point fort",
	weak: "À travailler",
	ok: "Dans la moyenne",
	unknown: "Pas de note",
};

interface BulletinResultProps {
	subjects: SubjectResult[];
	onImportAnother: () => void;
}

/// Résultat de l'analyse d'un bulletin : une ligne par matière (note, moyenne
/// de la classe, appréciation), les points forts et les matières à travailler.
export const BulletinResult: React.FC<BulletinResultProps> = ({ subjects, onImportAnother }) => {
	const navigate = useNavigate();
	const reduceMotion = useReducedMotion();

	const rows = useMemo(() => subjects.map((s) => ({ ...s, level: levelOf(s) })), [subjects]);
	const strong = rows.filter((r) => r.level === "strong");
	const weak = rows.filter((r) => r.level === "weak");
	const graded = rows.filter((r) => r.grade !== null);
	// Moyenne simple des matières notées : le bulletin ne donne pas les coefficients
	const average = graded.length
		? graded.reduce((sum, r) => sum + (r.grade ?? 0), 0) / graded.length
		: null;

	return (
		<motion.section
			className="oi-upload br"
			aria-labelledby="br-title"
			initial={reduceMotion ? false : { opacity: 0, y: 20 }}
			animate={{ opacity: 1, y: 0 }}
			transition={{ type: "spring", stiffness: 200, damping: 20 }}
		>
			<div className="oi-section__head">
				<h2 id="br-title" className="oi-section__title">
					Ton <span className="oi-hl">bulletin</span> analysé
				</h2>
				<p className="oi-section__sub">
					Milo a lu {subjects.length} matière{subjects.length > 1 ? "s" : ""}. Voici ce qu'il en retient.
				</p>
			</div>

			{subjects.length === 0 ? (
				<p className="oi-file-error" role="alert">
					Milo n'a trouvé aucune matière sur ce document. Vérifie que la photo est nette et que les notes sont visibles.
				</p>
			) : (
				<>
					<div className="br-summary">
						<div className="br-tile">
							<span className="br-tile__label">Moyenne des matières</span>
							<span className="br-tile__value">{average === null ? "–" : `${formatGrade(average)} / 20`}</span>
						</div>
						<div className="br-tile br-tile--strong">
							<Emoji3D name="trophy" className="br-tile__icon" />
							<span className="br-tile__label">Points forts</span>
							<span className="br-tile__list">
								{strong.length ? strong.map((r) => r.subject).join(", ") : "Pas encore : on y travaille !"}
							</span>
						</div>
						<div className="br-tile br-tile--weak">
							<Emoji3D name="light_bulb" className="br-tile__icon" />
							<span className="br-tile__label">À travailler</span>
							<span className="br-tile__list">
								{weak.length ? weak.map((r) => r.subject).join(", ") : "Aucune matière en difficulté"}
							</span>
						</div>
					</div>

					<div className="br-table-wrap">
						<table className="br-table">
							<caption className="oi-sr-only">Notes par matière</caption>
							<thead>
								<tr>
									<th scope="col">Matière</th>
									<th scope="col">Ta note</th>
									<th scope="col">Classe</th>
									<th scope="col">Bilan</th>
									<th scope="col">Appréciation</th>
								</tr>
							</thead>
							<tbody>
								{rows.map((r, i) => (
									<tr key={`${r.subject}-${i}`}>
										<th scope="row">{r.subject}</th>
										<td className="br-num">{formatGrade(r.grade)}</td>
										<td className="br-num">{formatGrade(r.class_average)}</td>
										<td>
											<span className={`br-level br-level--${r.level}`}>{LEVEL_LABEL[r.level]}</span>
										</td>
										<td className="br-comment">{r.comment || "–"}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</>
			)}

			<div className="oi-actions">
				<button type="button" className="oi-btn oi-btn--ghost" onClick={() => navigate(ROUTES.HOME)}>
					<Home size={18} aria-hidden="true" />
					Accueil
				</button>
				<button type="button" className="oi-btn oi-btn--ghost" onClick={onImportAnother}>
					<FileUp size={18} aria-hidden="true" />
					Importer un autre document
				</button>
				{weak.length > 0 && (
					<button type="button" className="oi-btn oi-btn--primary" onClick={() => navigate(ROUTES.COURSES)}>
						<BookOpen size={20} strokeWidth={2.4} aria-hidden="true" />
						Réviser avec Milo
					</button>
				)}
			</div>
		</motion.section>
	);
};
