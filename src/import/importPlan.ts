/**
 * Abgleich der Vorschläge mit vorhandenen Schichten (ADR 0014):
 * - Standard (`overwriteMonth = false`): früher importierte Schichten des Monats werden überschrieben bzw. entfernt;
 *   selbst angelegte bleiben unangetastet, neue Schichten werden zusätzlich eingetragen (`include: true`, Hinweis via `manualConflicts`).
 * - Mit `overwriteMonth = true`: alle bestehenden Schichten des Monats (inkl. manueller) werden beim Speichern ersetzt.
 */
import { Shift, ShiftType } from '../db';
import { calculateLegalPause } from '../utils/pauseCalculator';
import { shiftFromType } from '../utils/shiftFactory';
import { DayProposal } from './resolveShifts';

export interface PlannedShift {
  shift: Shift;              // neue Schicht bzw. neuer Stand
  replaces?: Shift;          // überschriebene, früher importierte Schicht
  manuallyChanged?: boolean; // die überschriebene Schicht wurde seit dem Import von Hand geändert
  manualConflicts: Shift[];  // selbst angelegte Schichten am selben Tag
  include: boolean;          // Vorgabe für die Bestätigungsansicht
}

export interface ImportPlan {
  importId: string;
  planned: PlannedShift[];
  removals: Shift[];         // früher importierte Schichten, die in der neuen Fassung fehlen
}

export interface PlanImportOptions {
  /** Löscht beim Speichern alle vorhandenen Schichten des Monats (auch manuelle) und ersetzt sie durch den Import. */
  overwriteMonth?: boolean;
}

export function planImport(
  proposals: DayProposal[],
  templates: ShiftType[],
  existing: Shift[],
  importId: string,
  now = new Date().toISOString(),
  options: PlanImportOptions = {}
): ImportPlan {
  const overwriteMonth = Boolean(options.overwriteMonth);
  const month = proposals[0]?.date.slice(0, 7) ?? '';
  const inMonth = existing.filter(s => s.date.startsWith(month));
  const importedByDate = new Map<string, Shift[]>();
  if (!overwriteMonth) {
    for (const s of inMonth.filter(s => s.source === 'import')) {
      importedByDate.set(s.date, [...(importedByDate.get(s.date) ?? []), s]);
    }
  }
  const used = new Set<number>();

  const planned: PlannedShift[] = [];
  for (const day of proposals) {
    for (const item of day.items) {
      const type = templates.find(t => t.id === item.shiftTypeId);
      if (!type) continue; // unbekannte Kürzel werden erst nach Zuordnung übernommen
      const shift = shiftFromType(type, day.date, { source: 'import', importId, now });
      // Abweichende Plan-Zeiten für diesen einzelnen Tag übernehmen (Pause automatisch nachberechnen)
      if (item.overrideTimes && type.kind !== 'absence') {
        shift.startTime = item.overrideTimes.startTime;
        shift.endTime = item.overrideTimes.endTime;
        shift.pauseMinutes = calculateLegalPause(shift.startTime, shift.endTime);
        shift.customTimes = true;
      }
      if (item.review) shift.review = { reason: item.review, since: now };

      if (overwriteMonth) {
        planned.push({ shift, manualConflicts: [], include: true });
        continue;
      }

      // Früher importierte Schicht derselben Art am selben Tag überschreiben (gleiche ID, Importzeitpunkt bleibt)
      const previous = (importedByDate.get(day.date) ?? []).find(s => s.id !== undefined && !used.has(s.id) && (s.kind ?? 'shift') === (type.kind ?? 'shift'));
      if (previous?.id !== undefined) {
        used.add(previous.id);
        Object.assign(shift, { id: previous.id, importedAt: previous.importedAt ?? now, createdAt: previous.createdAt ?? now });
        // Von Hand eingetragenen abweichenden Ort beim erneuten Import behalten (ADR 0018)
        if (previous.location && type.kind !== 'absence') shift.location = previous.location;
      }
      const manualConflicts = inMonth.filter(s => s.date === day.date && s.source !== 'import' && (s.kind ?? 'shift') === (type.kind ?? 'shift'));
      // Auch bei manuellen Konflikten zusätzlich importieren (gelber Hinweis statt überspringen)
      planned.push({
        shift, replaces: previous, manuallyChanged: previous?.lastChangeBy === 'manual',
        manualConflicts, include: true
      });
    }
  }
  const removals = overwriteMonth
    ? inMonth.filter(s => s.id !== undefined)
    : inMonth.filter(s => s.source === 'import' && s.id !== undefined && !used.has(s.id));
  return { importId, planned, removals };
}
