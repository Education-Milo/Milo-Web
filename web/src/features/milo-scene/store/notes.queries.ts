import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import APIAxios, { APIRoutes } from "@api/axios.api";
import { useUserStore } from "@shared/store/user/user.store";
import { canPlay } from "@shared/constants/roles";
import { useMemoStore, type MemoItem } from "@features/milo-scene/store/memo.store";

/// Notes de l'élève, enregistrées sur son profil (GET/POST /notes,
/// PATCH/DELETE /notes/{id}). Elles étaient gardées dans le navigateur :
/// useMigrateLocalNotes les envoie une fois au serveur.

export interface StudentNote {
	id: number;
	text: string;
	source: string;
	lesson_id: number | null;
	lesson_title: string | null;
	created_at: string;
	updated_at: string;
}

/** Leçon d'une note : un id, ou null pour la discussion libre */
export type NotesScope = number | null;

export const NOTES_QUERY_KEY = ["notes"] as const;
const scopeKey = (scope: NotesScope) => [...NOTES_QUERY_KEY, scope ?? "free"] as const;

/// Le back renvoie des dates UTC sans fuseau : on le précise pour que le
/// navigateur ne les lise pas comme des heures locales.
const toTimestamp = (iso: string) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);

/** Forme attendue par le post-it */
export const toMemoItem = (note: StudentNote): MemoItem => ({
	id: String(note.id),
	text: note.text,
	source: note.source,
	savedAt: toTimestamp(note.created_at),
	editedAt: note.updated_at !== note.created_at ? toTimestamp(note.updated_at) : undefined,
});

export const useNotes = (scope: NotesScope) => {
	const role = useUserStore((state) => state.user?.role);
	return useQuery({
		queryKey: scopeKey(scope),
		queryFn: async () =>
			(
				await APIAxios.get<StudentNote[]>(APIRoutes.GET_Notes, {
					params: scope === null ? { free: true } : { lesson_id: scope },
				})
			).data,
		enabled: canPlay(role),
		staleTime: 60 * 1000,
	});
};

interface NewNote {
	text: string;
	source: string;
	lesson_id: NotesScope;
	lesson_title?: string;
}

/// Ajout, modification, suppression : la liste de la leçon est mise à jour
/// tout de suite, puis rechargée pour rester alignée sur le serveur.
export const useNoteMutations = (scope: NotesScope) => {
	const queryClient = useQueryClient();
	const key = scopeKey(scope);
	const setList = (update: (list: StudentNote[]) => StudentNote[]) =>
		queryClient.setQueryData<StudentNote[]>(key, (current) => update(current ?? []));
	const refresh = () => void queryClient.invalidateQueries({ queryKey: NOTES_QUERY_KEY });

	const add = useMutation({
		mutationFn: async (note: NewNote) => (await APIAxios.post<StudentNote>(APIRoutes.POST_Note, note)).data,
		onSuccess: (note) => setList((list) => (list.some((n) => n.id === note.id) ? list : [note, ...list])),
		onSettled: refresh,
	});
	const update = useMutation({
		mutationFn: async ({ id, text }: { id: number; text: string }) =>
			(await APIAxios.patch<StudentNote>(APIRoutes.Note(id), { text })).data,
		onSuccess: (note) => setList((list) => list.map((n) => (n.id === note.id ? note : n))),
		onSettled: refresh,
	});
	const remove = useMutation({
		mutationFn: async (id: number) => {
			await APIAxios.delete(APIRoutes.Note(id));
			return id;
		},
		onMutate: (id) => setList((list) => list.filter((n) => n.id !== id)),
		onSettled: refresh,
	});
	return { add, update, remove };
};

/// Notes laissées dans le navigateur par l'ancienne version : envoyées une
/// fois au serveur, puis effacées du navigateur leçon par leçon, quand
/// leur envoi a réussi.
export const useMigrateLocalNotes = () => {
	const role = useUserStore((state) => state.user?.role);
	const queryClient = useQueryClient();
	const started = useRef(false);

	useEffect(() => {
		if (started.current || !canPlay(role)) return;
		const local = useMemoStore.getState().memos;
		const keys = Object.keys(local).filter((key) => (local[key] ?? []).length > 0);
		if (keys.length === 0) return;
		started.current = true;

		void (async () => {
			for (const key of keys) {
				const lessonId = key.startsWith("lesson-") ? Number(key.slice("lesson-".length)) : null;
				if (lessonId !== null && Number.isNaN(lessonId)) continue;
				try {
					// Dans l'ordre d'origine : les plus anciennes d'abord
					for (const memo of local[key]) {
						await APIAxios.post(APIRoutes.POST_Note, {
							text: memo.text.trim(),
							source: memo.source || "Mes propres notes",
							lesson_id: lessonId,
						});
					}
					useMemoStore.getState().clear(key);
				} catch (error) {
					// On réessaiera à la prochaine ouverture de la classe
					console.error("Envoi des notes du navigateur impossible :", error);
				}
			}
			void queryClient.invalidateQueries({ queryKey: NOTES_QUERY_KEY });
		})();
	}, [role, queryClient]);
};
