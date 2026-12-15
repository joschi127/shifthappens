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
  BACKUP_REMINDER_COOLDOWN_MS,
  BACKUP_REMINDER_MAX_AGE_MS,
  getLastManualExportTimestampMs,
  isBackupReminderDue,
  markManualBackupExported
} = await import('./backupReminderService');

describe('backupReminderService', () => {
  const now = new Date('2026-12-15T20:00:00.000Z').getTime();
  const fourDaysAgo = now - (BACKUP_REMINDER_MAX_AGE_MS + 60 * 60 * 1000);
  const twoDaysAgo = now - (2 * 24 * 60 * 60 * 1000);

  it('warnt nicht, wenn noch keine Daten vorhanden sind', () => {
    expect(
      isBackupReminderDue({
        nowMs: now,
        hasData: false,
        lastSyncMs: 0,
        lastManualExportMs: 0,
        firstDataSeenMs: fourDaysAgo,
        lastRemindedMs: 0
      })
    ).toBe(false);
  });

  it('warnt, wenn letzter Sync und letzter Export mehr als 3 Tage her sind', () => {
    expect(
      isBackupReminderDue({
        nowMs: now,
        hasData: true,
        lastSyncMs: fourDaysAgo,
        lastManualExportMs: fourDaysAgo,
        firstDataSeenMs: fourDaysAgo,
        lastRemindedMs: 0
      })
    ).toBe(true);
  });

  it('warnt nicht, wenn ein manueller Export innerhalb der letzten 3 Tage erfolgte', () => {
    expect(
      isBackupReminderDue({
        nowMs: now,
        hasData: true,
        lastSyncMs: fourDaysAgo,
        lastManualExportMs: twoDaysAgo,
        firstDataSeenMs: fourDaysAgo,
        lastRemindedMs: 0
      })
    ).toBe(false);
  });

  it('warnt nicht, wenn ein Google-Drive-Sync innerhalb der letzten 3 Tage erfolgte', () => {
    expect(
      isBackupReminderDue({
        nowMs: now,
        hasData: true,
        lastSyncMs: twoDaysAgo,
        lastManualExportMs: 0,
        firstDataSeenMs: fourDaysAgo,
        lastRemindedMs: 0
      })
    ).toBe(false);
  });

  it('warnt, wenn noch nie gesichert wurde und seit über 3 Tagen Daten vorliegen', () => {
    expect(
      isBackupReminderDue({
        nowMs: now,
        hasData: true,
        lastSyncMs: 0,
        lastManualExportMs: 0,
        firstDataSeenMs: fourDaysAgo,
        lastRemindedMs: 0
      })
    ).toBe(true);
  });

  it('respektiert den Cooldown zwischen zwei Hinweisen', () => {
    expect(
      isBackupReminderDue({
        nowMs: now,
        hasData: true,
        lastSyncMs: fourDaysAgo,
        lastManualExportMs: 0,
        firstDataSeenMs: fourDaysAgo,
        lastRemindedMs: now - (BACKUP_REMINDER_COOLDOWN_MS - 60_000)
      })
    ).toBe(false);

    expect(
      isBackupReminderDue({
        nowMs: now,
        hasData: true,
        lastSyncMs: fourDaysAgo,
        lastManualExportMs: 0,
        firstDataSeenMs: fourDaysAgo,
        lastRemindedMs: now - (BACKUP_REMINDER_COOLDOWN_MS + 60_000)
      })
    ).toBe(true);
  });

  it('speichert den Zeitstempel des manuellen Exports', () => {
    const d = new Date('2026-12-15T18:30:00.000Z');
    markManualBackupExported(d);
    expect(getLastManualExportTimestampMs()).toBe(d.getTime());
  });
});
