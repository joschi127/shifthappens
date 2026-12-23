import { Shift, ShiftKind, ShiftSource, ShiftType } from '../db';
import { formatToHHmm } from './timeUtils';

export const isAbsence = (item: { kind?: ShiftKind }): boolean => item.kind === 'absence';

export interface ShiftOrigin {
  source: ShiftSource;
  importId?: string;
  now?: string;  // ISO-Zeitpunkt, für Tests überschreibbar
}

// Erzeugt eine Schicht mit den Standardwerten der Vorlage (ADR 0006) und ihrer Herkunft (ADR 0014)
export function shiftFromType(type: ShiftType, date: string, origin: ShiftOrigin = { source: 'manual' }): Shift {
  const now = origin.now ?? new Date().toISOString();
  const provenance: Partial<Shift> = {
    source: origin.source,
    createdAt: now,
    updatedAt: now,
    lastChangeBy: origin.source,
    ...(origin.source === 'import' ? { importedAt: now, importId: origin.importId } : {})
  };

  if (isAbsence(type)) {
    // Abwesenheiten sind ganztägig: keine Uhrzeiten, Pausen, Bereitschaft oder geteilte Schicht (ADR 0012)
    return {
      date,
      kind: 'absence',
      shiftTypeId: type.id,
      name: type.name,
      startTime: '',
      endTime: '',
      pauseMinutes: 0,
      isNightStandby: false,
      notes: '',
      isSplitShift: false,
      ...provenance
    };
  }

  return {
    date,
    kind: 'shift',
    shiftTypeId: type.id,
    name: type.name,
    startTime: type.startTime,
    endTime: type.endTime,
    pauseMinutes: type.defaultPauseMinutes || 0,
    isNightStandby: type.hasNightStandby,
    nightStandbyStartTime: type.nightStandbyStartTime,
    nightStandbyEndTime: type.nightStandbyEndTime,
    notes: '',
    isSplitShift: type.isSplitShift,
    splitStartTime: type.splitStartTime,
    splitEndTime: type.splitEndTime,
    ...provenance
  };
}

type ShiftTimeFields = Pick<Shift,
  'startTime' | 'endTime' | 'pauseMinutes' | 'nightStandbyStartTime' | 'nightStandbyEndTime' | 'splitStartTime' | 'splitEndTime'>;

/**
 * Weichen Zeiten oder Pause einer Schicht von ihrer Vorlage ab? Bereitschaft und 2. Teil zählen nur,
 * wenn die Vorlage sie hat. Abwesenheiten haben keine Zeiten und weichen nie ab.
 */
export function timesDifferFromType(shift: ShiftTimeFields, type: ShiftType): boolean {
  if (isAbsence(type)) return false;
  // Sekunden (z. B. aus ion-datetime) ignorieren
  const same = (a?: string, b?: string) => formatToHHmm(a).slice(0, 5) === formatToHHmm(b).slice(0, 5);
  if (!same(shift.startTime, type.startTime) || !same(shift.endTime, type.endTime)) return true;
  if ((shift.pauseMinutes || 0) !== (type.defaultPauseMinutes || 0)) return true;
  if (type.hasNightStandby && (!same(shift.nightStandbyStartTime, type.nightStandbyStartTime) || !same(shift.nightStandbyEndTime, type.nightStandbyEndTime))) return true;
  if (type.isSplitShift && (!same(shift.splitStartTime, type.splitStartTime) || !same(shift.splitEndTime, type.splitEndTime))) return true;
  return false;
}

/**
 * Wechselt eine eingetragene Schicht auf eine (andere) Vorlage: übernimmt deren Werte wie beim Eintragen
 * (ADR 0006), behält aber Identität, Herkunft, Notizen und abweichenden Ort. Abweichende Zeiten entfallen.
 */
export function applyShiftType(shift: Shift, type: ShiftType, now = new Date().toISOString()): Shift {
  const fresh = shiftFromType(type, shift.date, { source: shift.source ?? 'manual', importId: shift.importId, now });
  const result: Shift = {
    ...fresh,
    id: shift.id,
    source: shift.source,
    createdAt: shift.createdAt ?? now,
    importedAt: shift.importedAt,
    importId: shift.importId,
    notes: shift.notes ?? '',
    review: shift.review,
    updatedAt: now,
    lastChangeBy: 'manual',
    customTimes: undefined,
    location: isAbsence(type) ? undefined : shift.location
  };
  return result;
}
