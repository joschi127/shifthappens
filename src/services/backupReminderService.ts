/**
 * Erinnerungs-Hinweis (gelber Toast), wenn seit mehr als 3 Tagen weder ein Google-Drive-Sync
 * noch ein manueller Backup-Export stattgefunden hat.
 * Läuft beim App-Start und beim Wiederöffnen der minimierten PWA (visibilitychange) mit Cooldown.
 */
import { toastController } from '@ionic/vue';
import { db } from '../db';
import { getLastSyncTimestampMs, isConnected, syncNow } from './googleDriveService';

const LAST_MANUAL_EXPORT_KEY = 'shifthappens_last_manual_export_iso';
const LAST_REMINDED_AT_KEY = 'shifthappens_backup_reminder_last_shown';
const FIRST_DATA_SEEN_KEY = 'shifthappens_first_data_seen_at';

export const BACKUP_REMINDER_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000; // 3 Tage
export const BACKUP_REMINDER_COOLDOWN_MS = 6 * 60 * 60 * 1000;    // 6 Stunden zwischen zwei Hinweisen

let initialized = false;

export function markManualBackupExported(now: Date = new Date()): void {
  localStorage.setItem(LAST_MANUAL_EXPORT_KEY, now.toISOString());
}

export function getLastManualExportTimestampMs(): number {
  const raw = localStorage.getItem(LAST_MANUAL_EXPORT_KEY);
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

export interface BackupReminderCheckInput {
  nowMs: number;
  hasData: boolean;
  lastSyncMs: number;
  lastManualExportMs: number;
  firstDataSeenMs: number;
  lastRemindedMs: number;
}

/** Reine Entscheidungslogik (gut testbar): Soll der Warn-Toast jetzt gezeigt werden? */
export function isBackupReminderDue(input: BackupReminderCheckInput): boolean {
  if (!input.hasData) return false;
  if (input.lastRemindedMs > 0 && input.nowMs - input.lastRemindedMs < BACKUP_REMINDER_COOLDOWN_MS) {
    return false;
  }
  const latestBackupMs = Math.max(input.lastSyncMs, input.lastManualExportMs);
  const referenceMs = latestBackupMs > 0 ? latestBackupMs : input.firstDataSeenMs;
  if (referenceMs <= 0) return false;
  return input.nowMs - referenceMs > BACKUP_REMINDER_MAX_AGE_MS;
}

async function resolveFirstDataSeenMs(nowMs: number): Promise<number> {
  const stored = Number(localStorage.getItem(FIRST_DATA_SEEN_KEY) || 0);
  if (stored > 0) return stored;

  // Bei bestehenden Nutzern ohne gespeicherten Startzeitpunkt den ältesten Shift-Zeitstempel heranziehen
  let earliest = nowMs;
  const shifts = await db.shifts.toArray();
  for (const s of shifts) {
    const ts = s.createdAt ? new Date(s.createdAt).getTime() : NaN;
    if (!Number.isNaN(ts) && ts > 0 && ts < earliest) {
      earliest = ts;
    }
  }
  localStorage.setItem(FIRST_DATA_SEEN_KEY, String(earliest));
  return earliest;
}

export async function checkAndShowBackupReminder(onOpenSettings: () => void): Promise<boolean> {
  try {
    const [shiftCount, typeCount] = await Promise.all([db.shifts.count(), db.shiftTypes.count()]);
    const hasData = shiftCount > 0 || typeCount > 0;
    if (!hasData) return false;

    const nowMs = Date.now();
    const firstDataSeenMs = await resolveFirstDataSeenMs(nowMs);
    const due = isBackupReminderDue({
      nowMs,
      hasData,
      lastSyncMs: getLastSyncTimestampMs(),
      lastManualExportMs: getLastManualExportTimestampMs(),
      firstDataSeenMs,
      lastRemindedMs: Number(localStorage.getItem(LAST_REMINDED_AT_KEY) || 0)
    });

    if (!due) return false;

    localStorage.setItem(LAST_REMINDED_AT_KEY, String(nowMs));

    const actionButton = isConnected.value
      ? {
          text: 'Sync',
          handler: () => {
            void (async () => {
              const result = await syncNow(true);
              const feedback = await toastController.create({
                message: result.message,
                duration: 3000,
                color: result.success ? 'success' : 'danger'
              });
              await feedback.present();
            })();
          }
        }
      : {
          text: 'Sichern',
          handler: () => {
            onOpenSettings();
          }
        };

    const toast = await toastController.create({
      message: 'Seit mehr als 3 Tagen kein Backup oder Sync',
      duration: 10000,
      color: 'warning',
      buttons: [actionButton, { text: 'OK', role: 'cancel' }]
    });
    await toast.present();
    return true;
  } catch (err) {
    console.warn('Backup-Erinnerung konnte nicht geprüft werden:', err);
    return false;
  }
}

/**
 * Startet die Backup-Erinnerung beim App-Start und beim Wiederöffnen der minimierten PWA (visibilitychange).
 * Wartet jeweils kurz, damit ein laufender Auto-Sync zuerst abschließen kann.
 */
export function initBackupReminder(onOpenSettings: () => void): void {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;

  setTimeout(() => {
    void checkAndShowBackupReminder(onOpenSettings);
  }, 2500);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      setTimeout(() => {
        void checkAndShowBackupReminder(onOpenSettings);
      }, 1500);
    }
  });
}
