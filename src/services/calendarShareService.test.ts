import { describe, it, expect, vi } from 'vitest';

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
    clear: () => data.clear(),
    get length() { return data.size; }
  };
};
vi.stubGlobal('localStorage', memoryStorage());

const {
  buildPublicCalendarUrl,
  describeShareError,
  generateShareToken,
  isCalendarShareConfigured,
  readFirebaseStorageConfig
} = await import('./calendarShareService');

describe('calendarShareService helpers', () => {
  it('liest Firebase-Storage-Konfiguration und ergänzt Standard-Bucket aus projectId', () => {
    const cfg = readFirebaseStorageConfig({
      VITE_FIREBASE_API_KEY: 'key',
      VITE_FIREBASE_PROJECT_ID: 'mein-projekt',
      VITE_FIREBASE_APP_ID: '1:123:web:abc'
    });
    expect(cfg.storageBucket).toBe('mein-projekt.firebasestorage.app');
    expect(isCalendarShareConfigured({
      VITE_FIREBASE_API_KEY: 'key',
      VITE_FIREBASE_PROJECT_ID: 'mein-projekt',
      VITE_FIREBASE_APP_ID: '1:123:web:abc'
    })).toBe(true);
  });

  it('bevorzugt explizites VITE_FIREBASE_STORAGE_BUCKET', () => {
    const cfg = readFirebaseStorageConfig({
      VITE_FIREBASE_API_KEY: 'key',
      VITE_FIREBASE_PROJECT_ID: 'mein-projekt',
      VITE_FIREBASE_APP_ID: '1:123:web:abc',
      VITE_FIREBASE_STORAGE_BUCKET: 'custom-bucket.appspot.com'
    });
    expect(cfg.storageBucket).toBe('custom-bucket.appspot.com');
  });

  it('meldet nicht konfiguriert, wenn Pflichtwerte fehlen', () => {
    expect(isCalendarShareConfigured({ VITE_FIREBASE_PROJECT_ID: 'nur-id' })).toBe(false);
  });

  it('baut stabile öffentliche Storage-URL mit URL-kodiertem Pfad', () => {
    const url = buildPublicCalendarUrl(
      'mein-projekt.firebasestorage.app',
      'calendars/uid123/0123456789abcdef0123456789abcdef.ics'
    );
    expect(url).toBe(
      'https://firebasestorage.googleapis.com/v0/b/mein-projekt.firebasestorage.app/o/calendars%2Fuid123%2F0123456789abcdef0123456789abcdef.ics?alt=media'
    );
  });

  it('erzeugt 32-stellige Hex-Tokens (128 Bit)', () => {
    const t1 = generateShareToken();
    const t2 = generateShareToken();
    expect(t1).toMatch(/^[a-f0-9]{32}$/);
    expect(t2).toMatch(/^[a-f0-9]{32}$/);
    expect(t1).not.toBe(t2);
  });

  it('übersetzt typische Firebase-Fehler verständlich auf Deutsch', () => {
    expect(describeShareError({ code: 'storage/unauthorized' })).toContain('Zugriff auf Firebase Storage verweigert');
    expect(describeShareError({ code: 'auth/operation-not-allowed' })).toContain('Google-Anmeldung');
    expect(describeShareError(new Error('Failed to fetch'))).toContain('Keine Internetverbindung');
  });
});
