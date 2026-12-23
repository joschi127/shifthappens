/**
 * Kalender teilen über Firebase Storage (ICS-Abo, ADR 0017).
 *
 * - Nutzt die bestehende Google-Anmeldung (GIS-Access-Token -> Firebase Auth) ohne zweites Login-Popup.
 * - Speichert die .ics-Datei unter calendars/{uid}/{32-hex-token}.ics mit Content-Type text/calendar.
 * - Die URL bleibt bei Aktualisierungen und Gerätewechseln stabil; beim Zurücksetzen oder Deaktivieren
 *   wird die alte Datei gelöscht (sofort 404).
 * - Firebase Auth & Storage werden erst bei Bedarf dynamisch geladen.
 */
import { ref } from 'vue';
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { FirebaseStorage } from 'firebase/storage';
import { db } from '../db';
import { generateIcs } from '../utils/ics';
import { getWorkLocation } from './workplaceService';

const SHARE_ENABLED_KEY = 'calendar_share_enabled';
const SHARE_URL_KEY = 'calendar_share_url';
const SHARE_PATH_KEY = 'calendar_share_path';
const SHARE_UPDATED_AT_KEY = 'calendar_share_updated_at';
const SHARE_PENDING_KEY = 'calendar_share_pending';

const PUBLISH_DEBOUNCE_MS = 3000;

export interface FirebaseStorageConfig {
  apiKey: string;
  projectId: string;
  appId: string;
  storageBucket: string;
}

export function readFirebaseStorageConfig(
  env: Record<string, string | undefined> = import.meta.env
): FirebaseStorageConfig {
  const projectId = (env.VITE_FIREBASE_PROJECT_ID ?? '').trim();
  const explicitBucket = (env.VITE_FIREBASE_STORAGE_BUCKET ?? '').trim();
  return {
    apiKey: (env.VITE_FIREBASE_API_KEY ?? '').trim(),
    projectId,
    appId: (env.VITE_FIREBASE_APP_ID ?? '').trim(),
    // Standard-Bucket-Name neuerer Firebase-Projekte als Fallback
    storageBucket: explicitBucket || (projectId ? `${projectId}.firebasestorage.app` : '')
  };
}

export function isCalendarShareConfigured(env?: Record<string, string | undefined>): boolean {
  const cfg = readFirebaseStorageConfig(env);
  return Boolean(cfg.apiKey && cfg.projectId && cfg.appId && cfg.storageBucket);
}

/** Baut die stabile öffentliche Download-URL ohne sich änderndes Firebase-Download-Token. */
export function buildPublicCalendarUrl(storageBucket: string, objectPath: string): string {
  return `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(storageBucket)}/o/${encodeURIComponent(objectPath)}?alt=media`;
}

/** Erzeugt einen kryptografisch zufälligen 128-Bit-Hex-Token (32 Zeichen). */
export function generateShareToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const calendarShareEnabled = ref(localStorage.getItem(SHARE_ENABLED_KEY) === 'true');
export const calendarShareUrl = ref(localStorage.getItem(SHARE_URL_KEY) || '');
export const calendarShareUpdatedAt = ref(localStorage.getItem(SHARE_UPDATED_AT_KEY) || '');
export const calendarShareBusy = ref(false);
export const calendarShareError = ref('');

let cachedFirebase: Promise<{ app: FirebaseApp; auth: Auth; storage: FirebaseStorage; bucket: string }> | null = null;
let publishTimer: ReturnType<typeof setTimeout> | null = null;
let onlineListenerRegistered = false;

async function getFirebaseStorageClient() {
  const config = readFirebaseStorageConfig();
  if (!config.apiKey || !config.projectId || !config.appId || !config.storageBucket) {
    throw new Error('Firebase Storage ist in dieser App-Konfiguration nicht eingerichtet.');
  }

  if (!cachedFirebase) {
    cachedFirebase = (async () => {
      const [{ initializeApp, getApps }, { getAuth }, { getStorage }] = await Promise.all([
        import('firebase/app'),
        import('firebase/auth'),
        import('firebase/storage')
      ]);

      const app = getApps()[0] ?? initializeApp({
        apiKey: config.apiKey,
        projectId: config.projectId,
        appId: config.appId,
        storageBucket: config.storageBucket
      });

      const auth = getAuth(app);
      // Explizite Bucket-URL, falls die Firebase-App zuerst ohne storageBucket (z. B. vom Foto-Import) initialisiert wurde
      const storage = getStorage(app, `gs://${config.storageBucket}`);
      return { app, auth, storage, bucket: config.storageBucket };
    })().catch((err) => {
      cachedFirebase = null;
      throw err;
    });
  }

  return cachedFirebase;
}

/**
 * Stellt sicher, dass der Nutzer in Firebase Auth angemeldet ist.
 * Nutzt erst die gespeicherte Firebase-Session (Refresh-Token); fehlt diese, wird das bestehende
 * Google-OAuth-Access-Token ohne zusätzliches Popup in eine Firebase-Session umgewandelt.
 */
async function ensureFirebaseGoogleUser(getGoogleAccessToken?: () => Promise<string | null>): Promise<{
  uid: string;
  storage: FirebaseStorage;
  bucket: string;
}> {
  const { auth, storage, bucket } = await getFirebaseStorageClient();
  await auth.authStateReady();

  if (auth.currentUser) {
    return { uid: auth.currentUser.uid, storage, bucket };
  }

  const accessToken = getGoogleAccessToken ? await getGoogleAccessToken() : null;
  if (!accessToken) {
    throw new Error('Bitte zuerst mit Google anmelden.');
  }

  const { GoogleAuthProvider, signInWithCredential } = await import('firebase/auth');
  const credential = GoogleAuthProvider.credential(null, accessToken);
  const result = await signInWithCredential(auth, credential);
  return { uid: result.user.uid, storage, bucket };
}

/**
 * Nach einem Google-Login (z. B. beim Verbinden in den Einstellungen) still in Firebase Auth anmelden,
 * sofern Kalender teilen aktiviert ist.
 */
export async function syncFirebaseAuthWithGoogleToken(accessToken: string): Promise<void> {
  if (!calendarShareEnabled.value || !isCalendarShareConfigured()) return;
  try {
    const { auth } = await getFirebaseStorageClient();
    await auth.authStateReady();
    if (auth.currentUser) return;
    const { GoogleAuthProvider, signInWithCredential } = await import('firebase/auth');
    await signInWithCredential(auth, GoogleAuthProvider.credential(null, accessToken));
  } catch (err) {
    console.warn('Firebase-Anmeldung mit Google-Token fehlgeschlagen:', err);
  }
}

/** Meldet die Firebase-Session beim Trennen der Google-Verbindung lokal ab (ohne die geteilte Datei zu löschen). */
export async function signOutCalendarShareLocally(): Promise<void> {
  if (publishTimer) {
    clearTimeout(publishTimer);
    publishTimer = null;
  }
  localStorage.removeItem(SHARE_ENABLED_KEY);
  localStorage.removeItem(SHARE_URL_KEY);
  localStorage.removeItem(SHARE_PATH_KEY);
  localStorage.removeItem(SHARE_UPDATED_AT_KEY);
  localStorage.removeItem(SHARE_PENDING_KEY);
  calendarShareEnabled.value = false;
  calendarShareUrl.value = '';
  calendarShareUpdatedAt.value = '';
  calendarShareError.value = '';

  if (cachedFirebase) {
    try {
      const { auth } = await cachedFirebase;
      const { signOut } = await import('firebase/auth');
      await signOut(auth);
    } catch {
      // Beim Abmelden ignorieren
    }
  }
}

function saveShareState(objectPath: string, url: string, updatedIso: string) {
  localStorage.setItem(SHARE_ENABLED_KEY, 'true');
  localStorage.setItem(SHARE_PATH_KEY, objectPath);
  localStorage.setItem(SHARE_URL_KEY, url);
  localStorage.setItem(SHARE_UPDATED_AT_KEY, updatedIso);
  localStorage.removeItem(SHARE_PENDING_KEY);

  calendarShareEnabled.value = true;
  calendarShareUrl.value = url;
  calendarShareUpdatedAt.value = updatedIso;
  calendarShareError.value = '';
}

function clearShareState() {
  localStorage.removeItem(SHARE_ENABLED_KEY);
  localStorage.removeItem(SHARE_PATH_KEY);
  localStorage.removeItem(SHARE_URL_KEY);
  localStorage.removeItem(SHARE_UPDATED_AT_KEY);
  localStorage.removeItem(SHARE_PENDING_KEY);

  calendarShareEnabled.value = false;
  calendarShareUrl.value = '';
  calendarShareUpdatedAt.value = '';
  calendarShareError.value = '';
}

async function uploadIcsToPath(storage: FirebaseStorage, objectPath: string): Promise<void> {
  const [shifts, location] = await Promise.all([db.shifts.toArray(), getWorkLocation()]);
  const icsContent = generateIcs(shifts, { location });
  const { ref: storageRef, uploadBytes } = await import('firebase/storage');
  const fileRef = storageRef(storage, objectPath);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  await uploadBytes(fileRef, blob, {
    contentType: 'text/calendar; charset=utf-8',
    cacheControl: 'no-cache, max-age=300'
  });
}

async function findExistingCalendarPath(storage: FirebaseStorage, uid: string): Promise<string | null> {
  const { ref: storageRef, listAll } = await import('firebase/storage');
  const folderRef = storageRef(storage, `calendars/${uid}`);
  const result = await listAll(folderRef);
  const existing = result.items.find((item) => /^[a-f0-9]{32}\.ics$/.test(item.name));
  return existing ? existing.fullPath : null;
}

async function deleteAllUserCalendarFiles(storage: FirebaseStorage, uid: string): Promise<void> {
  const { ref: storageRef, listAll, deleteObject } = await import('firebase/storage');
  const folderRef = storageRef(storage, `calendars/${uid}`);
  const result = await listAll(folderRef);
  await Promise.all(
    result.items.map((item) =>
      deleteObject(item).catch((err) => {
        if (err?.code !== 'storage/object-not-found') throw err;
      })
    )
  );
}

/**
 * Aktiviert „Kalender teilen“ (oder übernimmt eine bereits auf einem anderen Gerät erzeugte URL desselben Google-Kontos).
 */
export async function enableCalendarShare(
  getGoogleAccessToken: () => Promise<string | null>
): Promise<{ url: string; reusedExisting: boolean }> {
  calendarShareBusy.value = true;
  calendarShareError.value = '';
  try {
    const { uid, storage, bucket } = await ensureFirebaseGoogleUser(getGoogleAccessToken);
    const existingPath = await findExistingCalendarPath(storage, uid);
    const objectPath = existingPath ?? `calendars/${uid}/${generateShareToken()}.ics`;
    await uploadIcsToPath(storage, objectPath);
    const url = buildPublicCalendarUrl(bucket, objectPath);
    saveShareState(objectPath, url, new Date().toISOString());
    registerOnlineRetry();
    return { url, reusedExisting: Boolean(existingPath) };
  } catch (err: any) {
    calendarShareError.value = describeShareError(err);
    throw err;
  } finally {
    calendarShareBusy.value = false;
  }
}

/**
 * Aktualisiert die veröffentlichte .ics-Datei im Hintergrund (nutzt das persistierte Firebase-Refresh-Token).
 */
export async function publishSharedCalendarNow(
  getGoogleAccessToken?: () => Promise<string | null>,
  silent = true
): Promise<boolean> {
  if (!calendarShareEnabled.value || !isCalendarShareConfigured()) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    localStorage.setItem(SHARE_PENDING_KEY, 'true');
    return false;
  }

  if (!silent) calendarShareBusy.value = true;
  try {
    const { uid, storage, bucket } = await ensureFirebaseGoogleUser(getGoogleAccessToken);
    let objectPath = localStorage.getItem(SHARE_PATH_KEY);
    if (!objectPath || !objectPath.startsWith(`calendars/${uid}/`)) {
      objectPath = (await findExistingCalendarPath(storage, uid)) ?? `calendars/${uid}/${generateShareToken()}.ics`;
    }
    await uploadIcsToPath(storage, objectPath);
    const url = buildPublicCalendarUrl(bucket, objectPath);
    saveShareState(objectPath, url, new Date().toISOString());
    return true;
  } catch (err: any) {
    localStorage.setItem(SHARE_PENDING_KEY, 'true');
    if (!silent) {
      calendarShareError.value = describeShareError(err);
      throw err;
    }
    console.warn('Hintergrund-Aktualisierung des geteilten Kalenders fehlgeschlagen:', err);
    return false;
  } finally {
    if (!silent) calendarShareBusy.value = false;
  }
}

/** Plant eine entprellte Hintergrund-Aktualisierung nach Änderungen an Schichten. */
export function scheduleCalendarSharePublish(): void {
  if (!calendarShareEnabled.value || !isCalendarShareConfigured()) return;
  localStorage.setItem(SHARE_PENDING_KEY, 'true');
  registerOnlineRetry();

  if (publishTimer) clearTimeout(publishTimer);
  publishTimer = setTimeout(() => {
    publishTimer = null;
    void publishSharedCalendarNow(undefined, true);
  }, PUBLISH_DEBOUNCE_MS);
}

/** Löscht die alte Datei und legt eine neue mit neuem Link an (alter Link liefert sofort 404). */
export async function resetCalendarShareLink(
  getGoogleAccessToken: () => Promise<string | null>
): Promise<string> {
  calendarShareBusy.value = true;
  calendarShareError.value = '';
  try {
    const { uid, storage, bucket } = await ensureFirebaseGoogleUser(getGoogleAccessToken);
    await deleteAllUserCalendarFiles(storage, uid);
    const objectPath = `calendars/${uid}/${generateShareToken()}.ics`;
    await uploadIcsToPath(storage, objectPath);
    const url = buildPublicCalendarUrl(bucket, objectPath);
    saveShareState(objectPath, url, new Date().toISOString());
    return url;
  } catch (err: any) {
    calendarShareError.value = describeShareError(err);
    throw err;
  } finally {
    calendarShareBusy.value = false;
  }
}

/** Deaktiviert „Kalender teilen“ und löscht die Datei im Firebase Storage. */
export async function disableCalendarShare(
  getGoogleAccessToken: () => Promise<string | null>
): Promise<void> {
  calendarShareBusy.value = true;
  calendarShareError.value = '';
  try {
    const { uid, storage } = await ensureFirebaseGoogleUser(getGoogleAccessToken);
    await deleteAllUserCalendarFiles(storage, uid);
    clearShareState();
  } catch (err: any) {
    calendarShareError.value = describeShareError(err);
    throw err;
  } finally {
    calendarShareBusy.value = false;
  }
}

/**
 * Löscht ggf. vorhandene geteilte Kalenderdateien beim vollständigen Cloud-Reset („Alle Daten inkl. Cloud löschen“).
 * Tut nichts, wenn Kalender teilen nicht konfiguriert oder nie aktiviert war.
 */
export async function deleteSharedCalendarOnCloudReset(
  getGoogleAccessToken: () => Promise<string | null>
): Promise<void> {
  if (!calendarShareEnabled.value || !isCalendarShareConfigured()) return;
  const { uid, storage } = await ensureFirebaseGoogleUser(getGoogleAccessToken);
  await deleteAllUserCalendarFiles(storage, uid);
  clearShareState();
}

function registerOnlineRetry() {
  if (onlineListenerRegistered || typeof window === 'undefined') return;
  onlineListenerRegistered = true;
  window.addEventListener('online', () => {
    if (calendarShareEnabled.value && localStorage.getItem(SHARE_PENDING_KEY) === 'true') {
      void publishSharedCalendarNow(undefined, true);
    }
  });
}

/** Beim App-Start aufrufen: holt ausstehende Uploads nach, falls Änderungen offline erfolgten. */
export function initCalendarShare(): void {
  if (!calendarShareEnabled.value || !isCalendarShareConfigured()) return;
  registerOnlineRetry();
  if (localStorage.getItem(SHARE_PENDING_KEY) === 'true') {
    void publishSharedCalendarNow(undefined, true);
  }
}

export function describeShareError(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : '';
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const combined = `${code} ${msg}`.toLowerCase();

  if (combined.includes('storage/unauthorized') || combined.includes('permission')) {
    return 'Zugriff auf Firebase Storage verweigert. Bitte Google-Anmeldung erneuern oder Storage-Regeln prüfen.';
  }
  if (combined.includes('auth/operation-not-allowed')) {
    return 'Google-Anmeldung ist in Firebase Authentication noch nicht aktiviert.';
  }
  if (combined.includes('network') || combined.includes('offline') || combined.includes('failed to fetch')) {
    return 'Keine Internetverbindung. Bitte später erneut versuchen.';
  }
  return msg || 'Kalender-Freigabe fehlgeschlagen.';
}
