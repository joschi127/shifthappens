/**
 * KI-gestützte Dienstplan-Erkennung über Firebase AI Logic mit App Check (ADR 0016).
 * Firebase, App Check (reCAPTCHA Enterprise) und das AI-SDK werden erst beim ersten Aufruf
 * dynamisch geladen, damit die übrige App klein und ohne externe Skripte bleibt.
 */
import type { FirebaseApp } from 'firebase/app';
import type { AI } from 'firebase/ai';
import { AiPromptContext, buildSchedulePrompt, getDaysInMonth, parseAiScheduleResponse } from './aiPrompt';
import type { DayReading } from './resolveShifts';
import type { ExportedStrip } from './stripCrop';

export class AiRecognitionError extends Error {}
export class AiRecognitionAbortedError extends Error {}

export interface FirebaseAiConfig {
  apiKey: string;
  projectId: string;
  appId: string;
  recaptchaSiteKey: string;
  location: string;
  model: string;
  debugToken?: string;
}

export function readFirebaseAiConfig(env: Record<string, string | undefined> = import.meta.env): FirebaseAiConfig {
  return {
    apiKey: (env.VITE_FIREBASE_API_KEY ?? '').trim(),
    projectId: (env.VITE_FIREBASE_PROJECT_ID ?? '').trim(),
    appId: (env.VITE_FIREBASE_APP_ID ?? '').trim(),
    recaptchaSiteKey: (env.VITE_FIREBASE_RECAPTCHA_SITE_KEY ?? '').trim(),
    location: (env.VITE_FIREBASE_AI_LOCATION ?? '').trim() || 'eu',
    model: (env.VITE_FIREBASE_AI_MODEL ?? '').trim() || 'gemini-3.8-flash',
    debugToken: (env.VITE_FIREBASE_APP_CHECK_DEBUG_TOKEN ?? '').trim() || undefined
  };
}

export function isAiRecognitionConfigured(env?: Record<string, string | undefined>): boolean {
  const cfg = readFirebaseAiConfig(env);
  return Boolean(cfg.apiKey && cfg.projectId && cfg.appId && cfg.recaptchaSiteKey);
}

let cachedClient: Promise<{ app: FirebaseApp; ai: AI }> | null = null;

async function getFirebaseAiClient(config: FirebaseAiConfig): Promise<{ app: FirebaseApp; ai: AI }> {
  if (!cachedClient) {
    cachedClient = (async () => {
      const [{ initializeApp, getApps }, { initializeAppCheck, ReCaptchaEnterpriseProvider }, { getAI, AgentPlatformBackend }] =
        await Promise.all([
          import('firebase/app'),
          import('firebase/app-check'),
          import('firebase/ai')
        ]);

      // Lokale Entwicklung: optionales Debug-Token für App Check vor der Initialisierung setzen
      if (config.debugToken && typeof self !== 'undefined') {
        const globalSelf = self as unknown as Record<string, unknown>;
        globalSelf.FIREBASE_APPCHECK_DEBUG_TOKEN = config.debugToken === 'true' ? true : config.debugToken;
      }

      const app = getApps()[0] ?? initializeApp({
        apiKey: config.apiKey,
        projectId: config.projectId,
        appId: config.appId
      });

      initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(config.recaptchaSiteKey),
        isTokenAutoRefreshEnabled: true
      });

      // Agent Platform Gemini API (früher Vertex AI) mit konfigurierbarer EU-Region
      const ai = getAI(app, { backend: new AgentPlatformBackend(config.location) });
      return { app, ai };
    })().catch((err) => {
      cachedClient = null;
      throw err;
    });
  }
  return cachedClient;
}

/** Übersetzt typische Firebase-/Netzwerkfehler in verständliche deutsche Meldungen. */
export function describeAiError(error: unknown): string {
  if (error instanceof AiRecognitionError) return error.message;
  const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : '';
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const combined = `${code} ${msg}`.toLowerCase();

  if (combined.includes('app-check') || combined.includes('appcheck') || combined.includes('recaptcha')) {
    return 'Die Sicherheitsprüfung (App Check) ist fehlgeschlagen. Bitte die Seite neu laden und erneut versuchen.';
  }
  if (combined.includes('429') || combined.includes('quota') || combined.includes('resource-exhausted')) {
    return 'Das Anfragelimit für die KI-Erkennung wurde vorübergehend erreicht. Bitte etwas später erneut versuchen.';
  }
  if (combined.includes('404') || combined.includes('not-found') || combined.includes('not found')) {
    return 'Das konfigurierte KI-Modell ist in der gewählten Region nicht verfügbar.';
  }
  if (combined.includes('network') || combined.includes('failed to fetch') || combined.includes('offline')) {
    return 'Verbindung zur KI fehlgeschlagen. Bitte Internetverbindung prüfen und erneut versuchen.';
  }
  return 'Die KI-Erkennung ist fehlgeschlagen. Bitte erneut versuchen.';
}

/**
 * Sendet ausschließlich den ausgeschnittenen Streifen (ohne Namen, ohne EXIF) samt Kalender- und
 * Kürzel-Kontext an Gemini und liefert die erkannten Tage als DayReading[] zurück.
 */
export async function recognizeScheduleStrip(
  strip: ExportedStrip,
  context: AiPromptContext,
  options?: { model?: string; signal?: AbortSignal }
): Promise<DayReading[]> {
  if (options?.signal?.aborted) {
    throw new AiRecognitionAbortedError('Erkennung abgebrochen.');
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new AiRecognitionError('Keine Internetverbindung. Für die automatische Dienstplan-Erkennung wird eine aktive Verbindung benötigt.');
  }

  const config = readFirebaseAiConfig();
  if (!config.apiKey || !config.projectId || !config.appId || !config.recaptchaSiteKey) {
    throw new AiRecognitionError(
      'Die KI-Erkennung ist noch nicht eingerichtet. Bitte Firebase- und App-Check-Konfiguration in .env.local bzw. den Build-Variablen hinterlegen.'
    );
  }

  try {
    const [{ ai }, { getGenerativeModel, Schema, ThinkingLevel }] = await Promise.all([
      getFirebaseAiClient(config),
      import('firebase/ai')
    ]);
    if (options?.signal?.aborted) {
      throw new AiRecognitionAbortedError('Erkennung abgebrochen.');
    }

    const responseSchema = Schema.object({
      properties: {
        days: Schema.array({
          items: Schema.object({
            properties: {
              day: Schema.integer(),
              duty: Schema.string(),
              absence: Schema.string(),
              standby: Schema.string(),
              startTime: Schema.string(),
              endTime: Schema.string(),
              uncertain: Schema.boolean(),
              handwritten: Schema.boolean(),
              note: Schema.string()
            }
          })
        })
      }
    });

    const model = getGenerativeModel(ai, {
      model: options?.model || config.model,
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema,
        // Begrenzt das interne Nachdenken auf LOW: konstant schnell (~10–20 s) und sparsam bei Tokens
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }
      }
    });

    const prompt = buildSchedulePrompt(context);
    const result = await model.generateContent(
      [
        { inlineData: { mimeType: strip.mimeType, data: strip.base64 } },
        prompt
      ],
      options?.signal ? { signal: options.signal } : undefined
    );
    if (options?.signal?.aborted) {
      throw new AiRecognitionAbortedError('Erkennung abgebrochen.');
    }

    const rawText = result.response.text();
    return parseAiScheduleResponse(rawText, getDaysInMonth(context.year, context.month));
  } catch (error) {
    if (
      error instanceof AiRecognitionAbortedError ||
      options?.signal?.aborted ||
      (error instanceof Error && error.name === 'AbortError')
    ) {
      throw new AiRecognitionAbortedError('Erkennung abgebrochen.');
    }
    console.error('Firebase AI Logic Fehler:', error);
    throw new AiRecognitionError(describeAiError(error));
  }
}
