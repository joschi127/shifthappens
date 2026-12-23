import { db } from '../db';
import { markLocalModified } from './googleDriveService';

/** Arbeitsort aus den allgemeinen Einstellungen (leer, wenn nicht eingestellt). */
export async function getWorkLocation(): Promise<string> {
  const entry = await db.importSettings.get('workplace');
  return entry?.key === 'workplace' ? entry.value.location ?? '' : '';
}

/** Speichert den Arbeitsort; markLocalModified stößt Drive-Sync und Neu-Veröffentlichung des Kalender-Abos an. */
export async function saveWorkLocation(location: string): Promise<void> {
  const value = location.trim();
  if (value === (await getWorkLocation())) return;
  await db.importSettings.put({ key: 'workplace', value: { location: value } });
  markLocalModified();
}
