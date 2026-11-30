import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Check, Copy, MousePointerClick, Pencil, Plus, X } from "lucide-react";
import type { MemoItem } from "@features/milo-scene/store/memo.store";
import { plainText } from "@features/milo-scene/utils/lessonText";

interface NotesPostItProps {
	isHeld: boolean;
	lessonTitle: string;
	items: MemoItem[];
	onAdd: (text: string) => void;
	onRemove: (id: string) => void;
	/** Modifie le texte d'une note */
	onEdit: (id: string, text: string) => void;
	onRevise: () => void;
	onClose: () => void;
	/** Milo répond encore : on attend avant de lui demander de réviser */
	busy: boolean;
	/** Écran étroit : le post-it est hors champ, pas d'aperçu sur le bureau */
	hideIdle?: boolean;
}

const NOTE_MAX = 300;
/** Une note issue d'une explication de Milo peut être plus longue (même borne que le back) */
const EDIT_MAX = 2000;

const formatNoteDate = (timestamp: number) => {
	const date = new Date(timestamp);
	if (Number.isNaN(date.getTime())) return "";
	const today = new Date();
	const sameDay = date.toDateString() === today.toDateString();
	return sameDay
		? `aujourd'hui, ${date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`
		: date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" });
};

/// Le post-it « Mes notes » du bureau : les passages que l'élève garde pour
/// réviser (phrases du tableau, explications de Milo, ses propres notes).
/// Posé, il affiche le nombre de notes ; pris en main, on peut les relire,
/// en ajouter, les copier, ou demander à Milo de nous interroger dessus.
const NotesPostIt: React.FC<NotesPostItProps> = ({
	isHeld,
	lessonTitle,
	items,
	onAdd,
	onRemove,
	onEdit,
	onRevise,
	onClose,
	busy,
	hideIdle = false,
}) => {
	const [draft, setDraft] = useState("");
	const [copied, setCopied] = useState(false);
	const listRef = useRef<HTMLUListElement>(null);
	/// Note en cours de modification, et son texte
	const [editingId, setEditingId] = useState<string | null>(null);
	const [editDraft, setEditDraft] = useState("");
	/// Note dont la suppression attend confirmation
	const [confirmId, setConfirmId] = useState<string | null>(null);

	const startEdit = (item: MemoItem) => {
		setConfirmId(null);
		setEditingId(item.id);
		setEditDraft(plainText(item.text));
	};
	const cancelEdit = () => {
		setEditingId(null);
		setEditDraft("");
	};
	const saveEdit = (item: MemoItem) => {
		const text = editDraft.trim();
		if (text && text !== plainText(item.text)) onEdit(item.id, text.slice(0, EDIT_MAX));
		cancelEdit();
	};

	// Les plus récentes en haut : une nouvelle note apparaît tout de suite,
	// on fait défiler vers le bas pour relire les plus anciennes
	const ordered = useMemo(() => [...items].reverse(), [items]);
	useEffect(() => {
		const list = listRef.current;
		if (list) list.scrollTop = 0;
	}, [items.length, isHeld]);

	if (!isHeld) {
		if (hideIdle) return null;
		return (
			<div className="cls-postit-idle">
				<p className="cls-postit-idle-title">Mes notes</p>
				<span className="cls-postit-idle-count">
					{items.length === 0 ? "vide" : `${items.length} note${items.length > 1 ? "s" : ""}`}
				</span>
				<span className="cls-idle-hint">
					<MousePointerClick size={28} aria-hidden="true" />
					Clique pour ouvrir
				</span>
			</div>
		);
	}

	const add = () => {
		const text = draft.trim();
		if (!text) return;
		onAdd(text.slice(0, NOTE_MAX));
		setDraft("");
	};

	const copy = async () => {
		const text = [`Mes notes — ${lessonTitle}`, "", ...items.map((item) => `• ${plainText(item.text)}`)].join("\n");
		try {
			await navigator.clipboard.writeText(text);
			setCopied(true);
			setTimeout(() => setCopied(false), 1800);
		} catch {
			setCopied(false);
		}
	};

	return (
		<div
			className="cls-postit-held"
			onKeyDown={(e) => {
				if (e.key === "Escape") {
					e.preventDefault();
					onClose();
				}
			}}
		>
			<header className="cls-postit-head">
				<div>
					<p className="cls-postit-title">
						Mes <span className="cls-hl">notes</span>
					</p>
					<p className="cls-postit-sub">Ce que tu gardes pour réviser cette leçon.</p>
				</div>
				<button type="button" className="cls-paper-close" onClick={onClose}>
					<ArrowDown size={16} aria-hidden="true" />
					Reposer
				</button>
			</header>

			{items.length === 0 ? (
				<div className="cls-postit-empty">
					<img src="/landing/emoji/card_index_dividers.webp" alt="" aria-hidden="true" />
					<p>
						<b>Ton post-it est vide.</b>
						<br />
						Choisis une phrase du tableau, puis <b>« Noter »</b> : elle viendra se coller ici.
					</p>
				</div>
			) : (
				<ul className="cls-postit-list" ref={listRef} aria-label="Mes notes, des plus récentes aux plus anciennes">
					{ordered.map((item) => (
						<li key={item.id} className="cls-postit-note">
							<span className="cls-postit-note-src">{item.source}</span>
							<span className="cls-postit-note-date">
								{formatNoteDate(item.savedAt)}
								{item.editedAt ? " · modifiée" : ""}
							</span>

							{editingId === item.id ? (
								<form
									className="cls-postit-edit"
									onSubmit={(e) => {
										e.preventDefault();
										saveEdit(item);
									}}
								>
									<label htmlFor={`cls-postit-edit-${item.id}`} className="cls-sr-only">
										Modifier la note
									</label>
									<textarea
										id={`cls-postit-edit-${item.id}`}
										value={editDraft}
										onChange={(e) => setEditDraft(e.target.value)}
										maxLength={EDIT_MAX}
										rows={3}
										autoFocus
										onKeyDown={(e) => {
											// Échap annule la modification sans reposer le post-it
											if (e.key === "Escape") {
												e.preventDefault();
												e.stopPropagation();
												cancelEdit();
											} else if (e.key === "Enter" && !e.shiftKey) {
												e.preventDefault();
												saveEdit(item);
											}
										}}
									/>
									<div className="cls-postit-edit-actions">
										<button type="button" className="cls-paper-chip" onClick={cancelEdit}>
											Annuler
										</button>
										<button type="submit" className="cls-btn cls-btn--primary cls-btn--sm" disabled={!editDraft.trim()}>
											Enregistrer
										</button>
									</div>
								</form>
							) : (
								<p>{plainText(item.text)}</p>
							)}

							{confirmId === item.id ? (
								<div className="cls-postit-confirm" role="group" aria-label="Confirmer la suppression">
									<span>Supprimer cette note ?</span>
									<button
										type="button"
										className="cls-postit-confirm-yes"
										onClick={() => {
											setConfirmId(null);
											onRemove(item.id);
										}}
									>
										Oui
									</button>
									<button type="button" className="cls-paper-chip" onClick={() => setConfirmId(null)} autoFocus>
										Non
									</button>
								</div>
							) : (
								editingId !== item.id && (
									<div className="cls-postit-actions">
										<button
											type="button"
											className="cls-postit-icon"
											onClick={() => startEdit(item)}
											aria-label="Modifier cette note"
											title="Modifier cette note"
										>
											<Pencil size={14} />
										</button>
										<button
											type="button"
											className="cls-postit-icon cls-postit-icon--remove"
											onClick={() => {
												cancelEdit();
												setConfirmId(item.id);
											}}
											aria-label="Supprimer cette note"
											title="Supprimer cette note"
										>
											<X size={14} />
										</button>
									</div>
								)
							)}
						</li>
					))}
				</ul>
			)}

			<form
				className="cls-postit-add"
				onSubmit={(e) => {
					e.preventDefault();
					add();
				}}
			>
				<label htmlFor="cls-postit-input" className="cls-sr-only">
					Ajouter ma propre note
				</label>
				<input
					id="cls-postit-input"
					value={draft}
					onChange={(e) => setDraft(e.target.value)}
					placeholder="Ajoute ta propre note…"
					maxLength={NOTE_MAX}
					autoComplete="off"
				/>
				<button type="submit" disabled={!draft.trim()} aria-label="Ajouter la note">
					<Plus size={18} />
				</button>
			</form>

			<footer className="cls-postit-foot">
				<button type="button" className="cls-paper-chip" onClick={copy} disabled={items.length === 0}>
					{copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
					{copied ? "Copiées !" : "Copier"}
				</button>
				<button
					type="button"
					className="cls-btn cls-btn--primary cls-btn--sm"
					onClick={onRevise}
					disabled={items.length === 0 || busy}
				>
					<img className="cls-btn-emoji" src="/landing/emoji/brain.webp" alt="" aria-hidden="true" />
					Révise avec Milo
				</button>
			</footer>
		</div>
	);
};

export default NotesPostIt;
