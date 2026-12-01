import axios, { type CreateAxiosDefaults, type InternalAxiosRequestConfig } from 'axios';
import { useAuthStore } from '@shared/store/auth/auth.store';
import { stripCitations } from '@shared/utils/stripCitations';

const API_URL = import.meta.env.VITE_API_BASE_URL;

/**
 * Mode cookie (défaut) : le refresh token est posé par le back dans un cookie
 * httpOnly en ajoutant `?cookie=true` aux appels d'authentification, et
 * l'access token ne vit qu'en mémoire.
 *
 * `VITE_AUTH_COOKIE_MODE=false` (dev en http, cookie Secure impossible) :
 * comportement historique, access token persisté, pas de refresh.
 */
export const AUTH_COOKIE_MODE =
  String(import.meta.env.VITE_AUTH_COOKIE_MODE ?? 'true') !== 'false';

/** Paramètres à joindre aux appels /token, /register/*, /profiles/{id}/select, /token/refresh. */
export const authCookieParams = AUTH_COOKIE_MODE ? { cookie: true } : undefined;

const baseConfig: CreateAxiosDefaults = {
  baseURL: API_URL,
  // Indispensable pour que le cookie de refresh parte et revienne
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
};

const APIAxios = axios.create(baseConfig);

/**
 * Instance sans intercepteurs, réservée à /token/refresh et /logout :
 * ces appels ne doivent jamais déclencher eux-mêmes un refresh.
 */
export const AuthAxios = axios.create(baseConfig);

// 🔹 Intercepteur de requête : Bearer access token
APIAxios.interceptors.request.use(
  config => {
    const accessToken = useAuthStore.getState().accessToken;
    if (accessToken) {
      config.headers.Authorization = `Bearer ${accessToken}`;
    }
    return config;
  },
  err => Promise.reject(err)
);

type RetriableConfig = InternalAxiosRequestConfig & { _retry?: boolean };

/** Routes qui ne doivent jamais provoquer de refresh sur 401 (préfixes : '/register' couvre /register/student et /register/parent). */
const AUTH_ENDPOINTS = ['/token', '/register', '/logout'];

// 🔹 Intercepteur de réponse : sur 401, un seul refresh puis rejeu de la requête
APIAxios.interceptors.response.use(
  (response) => {
    // Marqueurs « [cite: N] » hérités des contenus générés : jamais affichés
    if (response.data && typeof response.data === 'object') stripCitations(response.data);
    return response;
  },
  async (error) => {
    const originalRequest = error.config as RetriableConfig | undefined;
    const status = error.response?.status;
    if (status !== 401 || !originalRequest) {
      return Promise.reject(error);
    }

    const url = originalRequest.url ?? '';
    const isAuthRequest = AUTH_ENDPOINTS.some(endpoint => url.includes(endpoint));
    const { accessToken, refreshAccessToken, logout } = useAuthStore.getState();

    // Pas de session, requête d'auth, ou déjà rejouée : on ne boucle jamais.
    if (isAuthRequest || originalRequest._retry || !accessToken) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;
    // Les refresh concurrents sont sérialisés dans le store (une seule requête)
    const newToken = await refreshAccessToken();
    if (newToken) {
      originalRequest.headers.Authorization = `Bearer ${newToken}`;
      return APIAxios(originalRequest);
    }

    // Refresh impossible : vraie déconnexion
    await logout({ remote: false });
    window.location.href = '/login';
    return Promise.reject(error);
  }
);

// 🔹 Routes centralisées
export const APIRoutes = {
  // Inscription : une route par rôle, le rôle est déduit de la route
  POST_Register_Student: '/register/student',
  POST_Register_Parent: '/register/parent',
  POST_Login: '/token',
  POST_Refresh: '/token/refresh',
  POST_Logout: '/logout',
  POST_LogoutAll: '/logout/all',
  // Quitte le profil, garde la session de compte : retour à « Qui est-ce ? »
  POST_Logout_Profile: '/logout/profile',
  // Réinitialisation par code à 6 chiffres (sans authentification).
  // L'ancienne route /forgotPassword est obsolète : ne plus l'utiliser.
  POST_Password_Forgot: '/password/forgot',
  POST_Password_Reset: '/password/reset',

  // Profils du compte (jeton de compte ou jeton d'un profil du compte)
  GET_Profiles: '/profiles',
  POST_Profile: '/profiles',
  POST_Profile_Select: (profileId: number) => `/profiles/${profileId}/select`,
  PUT_Profile_Pin: (profileId: number) => `/profiles/${profileId}/pin`,
  DELETE_Profile: (profileId: number) => `/profiles/${profileId}`,
  // Réglages du compte : email et mot de passe ne passent plus par PUT /users/{id}
  GET_Account: '/account',
  PUT_Account_Email: '/account/email',
  PUT_Account_Password: '/account/password',
  DELETE_Account: '/account',

  // Double authentification : connexion en deux temps (sans Bearer)
  POST_Login_2FA: '/token/2fa',
  POST_Login_2FA_Email: '/token/2fa/email',
  // Réglages du second facteur (Bearer)
  GET_2FA_Status: '/2fa/status',
  POST_2FA_Totp_Setup: '/2fa/totp/setup',
  POST_2FA_Totp_Confirm: '/2fa/totp/confirm',
  DELETE_2FA_Totp: '/2fa/totp',
  POST_2FA_Email_Enable: '/2fa/email/enable',
  POST_2FA_Email_Confirm: '/2fa/email/confirm',
  POST_2FA_Email_Send_Code: '/2fa/email/send-code',
  DELETE_2FA_Email: '/2fa/email',
  POST_2FA_Recovery_Codes: '/2fa/recovery-codes',
  GET_2FA_Devices: '/2fa/devices',
  DELETE_2FA_Device: (deviceId: number | string) => `/2fa/devices/${deviceId}`,
  DELETE_2FA_Devices: '/2fa/devices',
  // Sessions ouvertes (une par refresh token)
  GET_Sessions: '/sessions',
  PATCH_Session: (sessionId: number | string) => `/sessions/${sessionId}`,
  DELETE_Session: (sessionId: number | string) => `/sessions/${sessionId}`,

  // User API
  GET_Me: '/users/me',
  PUT_Update_user: (userId: string) => `/users/${userId}`,
  POST_Add_User_Interest: (userId: string) => `/users/${userId}/interests`,
  DELETE_User_Interest: (userId: string, interestId: string) => `/users/${userId}/interests/${interestId}`,
  GET_User_By_Id: (userId: string) => `/users/${userId}`,
  GET_User_Search: '/users/search',
  GET_User_By_Username: (username: string) => `/users/by-username/${username}`,
  GET_Users_Presence: (ids: string) => `/users/presence?ids=${ids}`,

  // Friend API
  GET_Friends: '/friends',
  DELETE_FRIEND: (friendId: number) => `/friends/${friendId}`,
  POST_SEND_FRIEND_REQUEST: (friendId: number) => `/friends/${friendId}`,
  PATCH_ACCEPT_FRIEND_REQUEST: (friendId: number) => `/friends/${friendId}/accept`,
  PATCH_BLOCK_FRIEND: (friendId: number) => `/friends/${friendId}/block`,
  // Le paramètre est l'id utilisateur de l'ami, pas l'id de la relation
  PUT_PIN_FRIEND: (friendUserId: number) => `/friends/${friendUserId}/pin`,
  DELETE_PIN_FRIEND: (friendUserId: number) => `/friends/${friendUserId}/pin`,

  // Admin API (rôle Admin uniquement)
  POST_Admin_User_Role: (userId: number | string) => `/admin/users/${userId}/role`,
  GET_Admin_Audit: '/admin/audit',
  GET_Admin_Dashboard: '/admin/dashboard',
  GET_Admin_Users: '/admin/users',
  GET_Admin_User_Stats: (userId: number | string) => `/admin/users/${userId}/stats`,
  GET_Admin_User_Activity: (userId: number | string) => `/admin/users/${userId}/activity`,
  GET_Admin_Demo_Accounts: '/admin/demo-accounts',
  POST_Admin_Demo_Accounts: '/admin/demo-accounts',
  POST_Admin_Demo_Token: (userId: number | string) => `/admin/demo-accounts/${userId}/token`,
  DELETE_Admin_Demo_Account: (userId: number | string) => `/admin/demo-accounts/${userId}`,
  DELETE_Admin_User_2FA: (userId: number | string) => `/admin/users/${userId}/2fa`,
  // Modération et usage de l'IA (comptes de démo exclus des agrégats)
  GET_Admin_Moderation: '/admin/moderation',
  GET_Admin_Moderation_Events: '/admin/moderation/events',
  GET_Admin_AI_Usage: '/admin/ai-usage',
  // Programmes scolaires : catalogue matières > cours > chapitres > leçons
  GET_Admin_Catalogue: '/admin/catalogue',
  POST_Admin_Catalogue_Node: (type: string) => `/admin/${type}`,
  PATCH_Admin_Catalogue_Node: (type: string, id: number) => `/admin/${type}/${id}`,
  DELETE_Admin_Catalogue_Node: (type: string, id: number) => `/admin/${type}/${id}`,
  POST_Admin_Programme_Import: '/admin/programmes/import',
  POST_Admin_Programme_Extract_PDF: '/admin/programmes/extract-pdf',
  // Base de connaissances (RAG) partagée par tous les élèves
  GET_Admin_RAG_Documents: '/admin/rag/documents',
  POST_Admin_RAG_Documents: '/admin/rag/documents',
  PUT_Admin_RAG_Document: (filename: string) => `/admin/rag/documents/${encodeURIComponent(filename)}`,
  DELETE_Admin_RAG_Document: (filename: string) => `/admin/rag/documents/${encodeURIComponent(filename)}`,
  POST_Add_Programme_To_RAG: '/add_programme_to_rag',

  // Cosmetics API (boutique et casier)
  GET_Cosmetics: '/cosmetics',
  POST_Cosmetics_Add: '/cosmetics/add',
  DELETE_Cosmetics_Delete: (cosmeticId: number) => `/cosmetics/delete/${cosmeticId}`,
  PUT_Cosmetics_Update: (cosmeticId: number) => `/cosmetics/update/${cosmeticId}`,
  // Image servie sans Bearer (GET /cosmetics/{id}/image, via cosmeticImageSrc) ;
  // téléversement en multipart et retour à l'emoji, réservés aux admins
  PUT_Cosmetic_Image: (cosmeticId: number) => `/cosmetics/${cosmeticId}/image`,
  DELETE_Cosmetic_Image: (cosmeticId: number) => `/cosmetics/${cosmeticId}/image`,
  GET_Locker: (userId: string | number) => `/user/${userId}/locker`,
  POST_Locker_Add: (userId: string | number) => `/user/${userId}/locker/add`,
  PUT_Locker_Equip: (userId: string | number) => `/user/${userId}/locker/equip`,
  // DELETE sans paramètre : retire tout ; ?type=... : retire un emplacement
  DELETE_Locker_Equip: (userId: string | number) => `/user/${userId}/locker/equip`,
  GET_Locker_Equipped: (userId: string | number) => `/user/${userId}/locker/equipped`,

  // Missions API
  GET_Missions_Today: '/missions/today',
  GET_Missions_Monthly: '/missions/monthly',
  GET_Ranking_Friends: '/ranking/friends',
  /** Meilleurs joueurs de Milo, tous inscrits confondus (pseudos seulement) */
  GET_Ranking_Global: '/ranking/global',

  // Notes de l'élève (post-it de la classe)
  GET_Notes: '/notes',
  POST_Note: '/notes',
  Note: (noteId: number) => `/notes/${noteId}`,
  POST_Mission_Reroll: (missionId: number) => `/missions/${missionId}/reroll`,

  // Tracking API (télémétrie élève)
  POST_Tracking_Performance: '/tracking/performance',
  POST_Tracking_Activity: '/tracking/activity',
  GET_Tracking_Stats_Me: '/tracking/stats/me',
  // Suivi d'un enfant par son parent : profil Parent, enfant du même compte famille
  GET_Parent_Child_Stats: (childId: number) => `/parent/children/${childId}/stats`,
  GET_Parent_Child_Activity: (childId: number) => `/parent/children/${childId}/activity`,
  // Bilans hebdomadaires : rédige celui de la semaine écoulée à la première visite
  GET_Parent_Child_Reports: (childId: number) => `/parent/children/${childId}/reports`,
  GET_Tracking_Performance_Me: '/tracking/performance/me',
  GET_Tracking_Activity_Me: '/tracking/activity/me',

  // Duel API
  POST_Challenge: (targetUserId: number) => `/duels/challenge/${targetUserId}`,
  POST_AcceptChallenge: (challengeId: string) => `/duels/challenge/${challengeId}/accept`,
  POST_DeclineChallenge: (challengeId: string) => `/duels/challenge/${challengeId}/decline`,
  GET_PendingChallenges: '/duels/pending',
  GET_DuelHistory: '/duels/history',
  GET_DuelStats: '/duels/stats',

  // Course API
  GET_Subjects: '/get_subjects',
  GET_Courses: '/get_courses',
  GET_Chapters: '/get_chapters',
  GET_Lessons: '/get_lessons',
  POST_Chat_Lesson: '/chat_lesson',
  POST_QCM_Lesson: '/qcm_lesson',
  POST_Lesson_Question: '/chat_lesson_question',
  POST_Free_Chat: '/chat',


  // OCR
  POST_OCR_Report_Card: '/ocr/report_card',
  POST_OCR_Exercise_generation: '/ocr/exercise_generation',
  POST_OCR_Course_qcm: '/ocr/course_qcm',
};

export default APIAxios;
