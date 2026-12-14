/**
 * Erkannte Kürzel und Uhrzeiten pro Tag in Vorschläge übersetzen (PRD Dienstplan-Import, ADR 0012, 0013, 0016):
 * - Hat der Plan Uhrzeiten (Zeilen A/E), haben die Uhrzeiten Vorrang (Prio 1) und das Kürzel dient als zweiter Faktor / Tie-Breaker (Prio 2).
 * - Hat der Plan keine Uhrzeiten (z. B. einzeilige Pläne oder Abwesenheiten), erfolgt die Zuordnung wie gewohnt über das Kürzel.
 * - Kombinationen über zwei Tage (Nachtdienste) zuerst (über Uhrzeiten oder Kürzel), dann einzelne Schichten.
 * - Abweichungen zwischen Kürzel und Uhrzeiten werden immer transparent als „zu prüfen“ (?!) markiert.
 */
import { ShiftType } from '../db';
import { isStandbyWildcard, matchesStandby, parseShiftCode, sameShiftCode } from '../utils/shiftCodes';
import { sameEntry } from '../utils/tagList';

// Striche jeder Art bedeuten im Dienstplan „frei“ (kein Eintrag)
export const isFreeCode = (code: string) => /^[-–—]+$/.test(code.trim());

export interface CellResult {
  value: string;       // sicher gelesener Wert oder '' (frei bzw. unsicher)
  uncertain: boolean;
  suggestion?: string; // Vorschlag bei unsicherer Lesung
  raw?: string;        // gelesener Rohtext
  review?: string;     // konkreter Prüfhinweis (z. B. Handschrift oder Durchstreichung)
}

export interface DayReading {
  duty: CellResult;
  absence?: CellResult;
  standby?: { labelled: boolean; raw: string };
  startTime?: string;  // HH:mm aus Unterzeile A (optional)
  endTime?: string;    // HH:mm aus Unterzeile E (optional)
}

export type ProposalStatus = 'ok' | 'uncertain' | 'unknown' | 'skipped';

export interface ProposalItem {
  kind: 'duty' | 'absence';
  code: string;              // gelesenes bzw. vorgeschlagenes Kürzel (bei Kombinationen "N01 + F02")
  shiftTypeId?: number;      // zugeordnete Vorlage, falls gefunden
  status: ProposalStatus;    // ok = sicher; uncertain = bitte bestätigen; unknown = kein passendes Kürzel; skipped = diesmal nicht übernehmen
  review?: string;           // Grund für "zu prüfen" beim Speichern ohne Bestätigung
  spansNextDay?: boolean;    // Kombination: Folgetag gehört zu dieser Schicht
  planStartTime?: string;    // im Plan gelesene Startzeit (HH:mm), falls vorhanden
  planEndTime?: string;      // im Plan gelesene Endzeit (HH:mm), falls vorhanden
  overrideTimes?: { startTime: string; endTime: string }; // abweichende Plan-Zeiten für diesen Tag übernehmen
}

export interface DayProposal {
  date: string;              // YYYY-MM-DD
  items: ProposalItem[];
  uncertainEmpty?: boolean;  // Dienstzeile unsicher, vermutlich frei – bitte bestätigen
  consumedByPrevious?: boolean; // Dienst dieses Tages gehört zur Kombination des Vortags
}

export interface ResolveOptions {
  templates: ShiftType[];    // in Reihenfolge der Vorlagenliste
  ignoreCodes: string[];
  year: number;
  month: number;             // 1–12
}

const iso = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

// Gelesener Wert einer Zelle: sicherer Wert oder Vorschlag
const readValue = (cell: CellResult): { code: string; uncertain: boolean; review?: string } =>
  cell.uncertain
    ? { code: cell.suggestion || cell.raw || '', uncertain: true, review: cell.review }
    : { code: cell.value, uncertain: false, review: cell.review };

// Zirkulärer Zeitabstand in Minuten (über Mitternacht hinweg: 23:57 ↔ 00:00 = 3 Min.)
const toMinutes = (hhmm?: string): number | null => {
  if (!hhmm) return null;
  const m = hhmm.match(/^(\d{2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
};

// Typische Dienstplan-Software druckt 23:57 statt 00:00 und 05:57 statt 06:00 (3 Min. Abweichung)
const TIME_TOLERANCE_MINUTES = 5;

export const timeMatches = (expected?: string, actual?: string, tolerance = TIME_TOLERANCE_MINUTES): boolean => {
  const a = toMinutes(expected), b = toMinutes(actual);
  if (a === null || b === null) return false;
  const diff = Math.abs(a - b);
  return Math.min(diff, 1440 - diff) <= tolerance;
};

const sameMainTimes = (t: ShiftType, start?: string, end?: string, tolerance = TIME_TOLERANCE_MINUTES) =>
  timeMatches(t.startTime, start, tolerance) && timeMatches(t.endTime, end, tolerance);

const sameSplitTimes = (t: ShiftType, start?: string, end?: string, tolerance = TIME_TOLERANCE_MINUTES) =>
  Boolean(t.isSplitShift && timeMatches(t.splitStartTime, start, tolerance) && timeMatches(t.splitEndTime, end, tolerance));

// Bevorzugt exakte Zeit-Treffer (0 Min.), fällt sonst auf ±5 Min. Toleranz (z. B. 23:57 ↔ 00:00) zurück
function findTimeMatches(
  types: ShiftType[],
  predicate: (t: ShiftType, tolerance: number) => boolean
): ShiftType[] {
  const exact = types.filter(t => predicate(t, 0));
  return exact.length ? exact : types.filter(t => predicate(t, TIME_TOLERANCE_MINUTES));
}

/**
 * Prüft, ob ein kurzes Basis-Kürzel an der Vorlage (z. B. "F", "N", "S") zu einem Plan-Kürzel passt:
 * - Mit Ziffern dahinter immer (z. B. "F" → "F01", "F02", "N" → "N08")
 * - Mit Buchstaben dahinter (z. B. "F" → "FXX") nur, wenn allowAlphaSuffix = true (z. B. durch passende Uhrzeit bestätigt),
 *   damit Abwesenheiten wie "FB" (Fortbildung) ohne eigene Vorlage nicht fälschlich als Frühdienst "F" gebucht werden.
 */
function matchesShortCode(templateCode: string, planCode: string, allowAlphaSuffix = false): boolean {
  const tpl = templateCode.trim().toUpperCase();
  const plan = planCode.trim().toUpperCase();
  if (!tpl || !plan) return false;
  if (tpl === plan) return true;
  if (!/^[A-ZÄÖÜ]+$/.test(tpl) || !plan.startsWith(tpl)) return false;
  const rest = plan.slice(tpl.length);
  if (!rest) return false;
  return allowAlphaSuffix ? true : /^\d/.test(rest);
}

/** Findet das am besten passende Vorlagen-Kürzel: erst exakt, sonst längstes passendes kurzes Basis-Kürzel (eindeutig). */
function findCodeMatch(
  singles: { code: string; type: ShiftType }[],
  planCode: string,
  allowAlphaSuffix = false
): { code: string; type: ShiftType; viaShortPrefix: boolean } | undefined {
  const exact = singles.find(s => sameEntry(s.code, planCode));
  if (exact) return { ...exact, viaShortPrefix: false };
  const prefixHits = singles
    .filter(s => matchesShortCode(s.code, planCode, allowAlphaSuffix))
    .sort((a, b) => b.code.length - a.code.length);
  if (!prefixHits.length) return undefined;
  const bestLen = prefixHits[0].code.length;
  const top = prefixHits.filter(h => h.code.length === bestLen);
  const uniqueTypes = new Set(top.map(h => h.type.id));
  return uniqueTypes.size === 1 ? { ...top[0], viaShortPrefix: true } : undefined;
}

const templateHasCodes = (t: ShiftType) => (t.codes ?? []).some(c => c.trim().length > 0);

export function resolveShifts(days: DayReading[], options: ResolveOptions): DayProposal[] {
  const { templates, ignoreCodes, year, month } = options;
  const shiftTypes = templates.filter(t => t.kind !== 'absence');
  const absenceTypes = templates.filter(t => t.kind === 'absence');
  const isIgnored = (code: string) => isFreeCode(code) || ignoreCodes.some(c => sameEntry(c, code));

  // Einzelne Kürzel und Kombinationen je Vorlage
  const singles = (types: ShiftType[]) => types.flatMap(t => (t.codes ?? []).map(parseShiftCode)
    .filter((p): p is { type: 'single'; code: string } => p?.type === 'single').map(p => ({ code: p.code, type: t })));
  const shiftSingles = singles(shiftTypes);
  const absenceSingles = singles(absenceTypes);
  const combos = shiftTypes.flatMap(t => (t.codes ?? []).map(parseShiftCode)
    .filter((p): p is { type: 'combo'; first: string; standby?: string; second: string } => p?.type === 'combo').map(p => ({ ...p, type: t })))
    // spezifischste zuerst: mit konkretem Bereitschaftskürzel, mit Platzhalter, ohne
    .sort((a, b) => rank(a.standby) - rank(b.standby));

  // Rückfall für unvollständige Kürzel: erste Vorlage (Listenreihenfolge), deren Kürzel mit dem Text beginnt
  const byPrefix = (text: string, types: ShiftType[]) => text.length >= 1
    ? types.find(t => (t.codes ?? []).some(c => { const p = parseShiftCode(c); return p?.type === 'single' && p.code.toUpperCase().startsWith(text.toUpperCase()); }))
    : undefined;

  const result: DayProposal[] = days.map((_, i) => ({ date: iso(year, month, i + 1), items: [] }));

  for (let d = 0; d < days.length; d++) {
    const day = days[d];
    // Abwesenheit (eigene Zeile, kann zusätzlich zu einer Schicht stehen)
    if (day.absence) {
      const { code, uncertain, review } = readValue(day.absence);
      if (code && !isIgnored(code)) result[d].items.push(itemForCode('absence', code, uncertain, absenceSingles, absenceTypes, byPrefix, review));
    }
    if (result[d].consumedByPrevious) continue;

    const { code, uncertain, review } = readValue(day.duty);
    const hasTimes = Boolean(day.startTime && day.endTime);
    const ignored = !code || isIgnored(code);

    if (ignored && !hasTimes) {
      if (uncertain) result[d].uncertainEmpty = true;
      continue;
    }

    // ---------- 1. Kombination über zwei Tage (Uhrzeiten Prio 1, Kürzel Prio 2) ----------
    const next = days[d + 1];
    if (next) {
      const nextRead = readValue(next.duty);
      const nextHasTimes = Boolean(next.startTime && next.endTime);
      const comboMatch = (allowAlpha: boolean) => (!ignored && nextRead.code && !isIgnored(nextRead.code))
        ? combos.find(c =>
            matchesShortCode(c.first, code, allowAlpha) &&
            matchesShortCode(c.second, nextRead.code, allowAlpha) &&
            (!c.standby || (day.standby && (isStandbyWildcard(c.standby) ? day.standby.labelled : matchesStandby(c.standby, day.standby.raw))))
          )
        : undefined;
      const codeCombo = comboMatch(false);

      const timeCombos = (hasTimes && nextHasTimes)
        ? findTimeMatches(shiftTypes, (t, tol) => sameMainTimes(t, day.startTime, day.endTime, tol) && sameSplitTimes(t, next.startTime, next.endTime, tol))
        : [];

      // Uhrzeiten passen eindeutig zu einer Kombi-Vorlage (oder Kürzel löst Gleichstand auf)
      const matchedTimeCombo = timeCombos.length === 1
        ? timeCombos[0]
        : (codeCombo && timeCombos.some(t => t.id === codeCombo.type.id) ? codeCombo.type : undefined);

      if (matchedTimeCombo) {
        // Bei passender Uhrzeit gilt auch ein kurzes Basis-Kürzel mit Buchstaben-Suffix (z. B. N + B11 + F für N01 + B11 + FXX)
        const agreedWithCode = codeCombo?.type.id === matchedTimeCombo.id || comboMatch(true)?.type.id === matchedTimeCombo.id;
        // Wenn die eindeutig über Uhrzeiten erkannte Vorlage gar keine Kürzel gepflegt hat, direkt ohne ?! übernehmen
        const noCodesNeeded = !templateHasCodes(matchedTimeCombo) && !codeCombo;
        const anyUncertain = uncertain || nextRead.uncertain || (!agreedWithCode && !noCodesNeeded);
        const labelCode = agreedWithCode && codeCombo
          ? [codeCombo.first, codeCombo.standby, codeCombo.second].filter(Boolean).join(' + ')
          : [code, day.standby?.raw, nextRead.code].filter(Boolean).join(' + ') || matchedTimeCombo.name;
        const comboReview = review || nextRead.review || (
          agreedWithCode || noCodesNeeded
            ? 'Unsicher erkannt – bitte prüfen'
            : `Über Uhrzeiten zugeordnet (Kürzel „${labelCode}“) – bitte prüfen`
        );
        result[d].items.push({
          kind: 'duty',
          code: labelCode,
          shiftTypeId: matchedTimeCombo.id,
          status: anyUncertain ? 'uncertain' : 'ok',
          spansNextDay: true,
          planStartTime: day.startTime,
          planEndTime: day.endTime,
          ...(anyUncertain ? { review: comboReview } : {})
        });
        result[d + 1].consumedByPrevious = true;
        continue;
      }

      // Rückfall über Kürzel (Prio 2), wenn keine Kombi per Uhrzeiten passte
      if (codeCombo) {
        const timesConflict =
          (hasTimes && !sameMainTimes(codeCombo.type, day.startTime, day.endTime)) ||
          (nextHasTimes && codeCombo.type.isSplitShift && !sameSplitTimes(codeCombo.type, next.startTime, next.endTime));
        const anyUncertain = uncertain || nextRead.uncertain || timesConflict;
        const comboReview = review || nextRead.review || (
          timesConflict
            ? `Uhrzeiten im Plan (${day.startTime ?? '?'}–${day.endTime ?? '?'} / ${next.startTime ?? '?'}–${next.endTime ?? '?'}) weichen von Vorlage ab – bitte prüfen`
            : 'Unsicher erkannt – bitte prüfen'
        );
        result[d].items.push({
          kind: 'duty',
          code: [codeCombo.first, codeCombo.standby, codeCombo.second].filter(Boolean).join(' + '),
          shiftTypeId: codeCombo.type.id,
          status: anyUncertain ? 'uncertain' : 'ok',
          spansNextDay: true,
          ...(hasTimes ? { planStartTime: day.startTime, planEndTime: day.endTime } : {}),
          ...(anyUncertain ? { review: comboReview } : {})
        });
        result[d + 1].consumedByPrevious = true;
        continue;
      }
    }

    // ---------- 1b. Monatsanfang (1. Tag): Folgetag eines Nachtdienstes aus dem Vormonat ----------
    // Beispiel: 01.12. hat "F02" mit 05:57–07:15 (2. Teil der Nachtschicht vom 30.11.)
    if (d === 0 && hasTimes) {
      const regularMatch = findTimeMatches(shiftTypes, (t, tol) => sameMainTimes(t, day.startTime, day.endTime, tol));
      if (regularMatch.length === 0) {
        const splitFromPrevMonth = findTimeMatches(shiftTypes, (t, tol) => sameSplitTimes(t, day.startTime, day.endTime, tol));
        if (splitFromPrevMonth.length > 0) {
          result[d].consumedByPrevious = true;
          continue;
        }
      }
    }

    // ---------- 2. Abwesenheitskürzel in der Dienstzeile (Pläne ohne eigene Abwesenheitszeile) ----------
    if (!ignored && !hasTimes) {
      const absenceInDuty = absenceSingles.find(s => sameEntry(s.code, code));
      if (absenceInDuty) {
        result[d].items.push(itemForCode('absence', code, uncertain, absenceSingles, absenceTypes, byPrefix, review));
        continue;
      }
    }

    // ---------- 3. Einzelne Schicht (Uhrzeiten Prio 1, Kürzel Prio 2) ----------
    if (hasTimes) {
      const startTime = day.startTime!;
      const endTime = day.endTime!;
      const matchedTimes = findTimeMatches(shiftTypes, (t, tol) => sameMainTimes(t, startTime, endTime, tol));
      const strictCodeMatch = !ignored ? findCodeMatch(shiftSingles, code, false) : undefined;
      const alphaCodeMatch = !ignored ? findCodeMatch(shiftSingles, code, true) : undefined;
      const matchedByCodeStrict = strictCodeMatch?.type;
      const matchedByCodeWithAlpha = alphaCodeMatch?.type;
      // Ein echter Kürzel-Widerspruch liegt nur vor, wenn das Plan-Kürzel EXAKT zu einer anderen Vorlage gehört
      // (nicht, wenn eine andere Vorlage nur ein grobes 1-Buchstaben-Kürzel wie "M" hat, während "tag we" exakt auf 08:00–18:00 passt)
      const exactOtherCodeConflict = Boolean(strictCodeMatch && !strictCodeMatch.viaShortPrefix);

      // Am Monatsende gibt es keinen Folgetag auf diesem Blatt: Kombi-Startkürzel (z. B. N01 + B11) ebenfalls anerkennen
      const monthEndComboMatch = (!next && !ignored)
        ? (allowAlpha: boolean) => combos.find(c =>
            matchesShortCode(c.first, code, allowAlpha) &&
            (!c.standby || (day.standby && (isStandbyWildcard(c.standby) ? day.standby.labelled : matchesStandby(c.standby, day.standby.raw))))
          )?.type
        : () => undefined;

      if (matchedTimes.length === 1) {
        const byTime = matchedTimes[0];
        // Passt das Kürzel (exakt, kurzes Basis-Kürzel oder am Monatsende der erste Teil einer Kombi) zur selben Vorlage?
        const codeMatchesSame = matchedByCodeWithAlpha?.id === byTime.id || monthEndComboMatch(true)?.id === byTime.id;
        // Hat die Vorlage selbst gar keine Kürzel gepflegt (und kein exaktes Kürzel einer anderen Vorlage widerspricht), direkt ohne ?! übernehmen
        const noCodesOnTemplate = !templateHasCodes(byTime) && !exactOtherCodeConflict;

        if (codeMatchesSame || noCodesOnTemplate) {
          result[d].items.push({
            kind: 'duty',
            code: !ignored ? code : `${startTime}–${endTime}`,
            shiftTypeId: byTime.id,
            status: uncertain ? 'uncertain' : 'ok',
            planStartTime: startTime,
            planEndTime: endTime,
            ...(monthEndComboMatch(true)?.id === byTime.id ? { spansNextDay: true } : {}),
            ...(uncertain ? { review: review || 'Unsicher erkannt – bitte prüfen' } : {})
          });
        } else if (matchedByCodeStrict) {
          // Bekanntes Kürzel einer anderen Vorlage, aber andere Uhrzeiten im Plan → Uhrzeiten-Vorlage gewinnt (Prio 1) mit ?!
          result[d].items.push({
            kind: 'duty',
            code,
            shiftTypeId: byTime.id,
            status: 'uncertain',
            planStartTime: startTime,
            planEndTime: endTime,
            review: review || `Abweichende Uhrzeiten bei „${code}“ (${startTime}–${endTime}) – über Uhrzeiten zugeordnet`
          });
        } else {
          // Vorlage hat andere Kürzel gepflegt, Plan-Kürzel unbekannt (z. B. X99) → eindeutig über Uhrzeiten zugeordnet mit ?!
          const displayCode = !ignored ? code : `${startTime}–${endTime}`;
          result[d].items.push({
            kind: 'duty',
            code: displayCode,
            shiftTypeId: byTime.id,
            status: 'uncertain',
            planStartTime: startTime,
            planEndTime: endTime,
            review: review || (!ignored
              ? `Kürzel „${code}“ unbekannt – über Uhrzeiten (${startTime}–${endTime}) zugeordnet`
              : `Über Uhrzeiten (${startTime}–${endTime}) zugeordnet – bitte prüfen`)
          });
        }
        continue;
      }

      if (matchedTimes.length > 1) {
        // Mehrere Vorlagen mit denselben Uhrzeiten → Kürzel löst Gleichstand auf (Prio 2, inkl. kurzes Basis-Kürzel wie "F")
        const tieBreak = !ignored ? matchedTimes.find(t => matchedByCodeWithAlpha?.id === t.id) : undefined;
        if (tieBreak) {
          result[d].items.push({
            kind: 'duty',
            code,
            shiftTypeId: tieBreak.id,
            status: uncertain ? 'uncertain' : 'ok',
            planStartTime: startTime,
            planEndTime: endTime,
            ...(uncertain ? { review: review || 'Unsicher erkannt – bitte prüfen' } : {})
          });
          continue;
        }
        // Kein Kürzel-Gleichstandsbrecher: als offen melden, Plan-Zeiten mitgeben
        result[d].items.push({
          kind: 'duty',
          code: !ignored ? code : `${startTime}–${endTime}`,
          status: 'unknown',
          planStartTime: startTime,
          planEndTime: endTime,
          review: review || `Mehrere Vorlagen passen zu ${startTime}–${endTime} – bitte auswählen`
        });
        continue;
      }

      // Keine Vorlage passt exakt zu den Uhrzeiten (z. B. Ausnahme-F01 mit 08:00–16:00) → Rückfall auf Kürzel (Prio 2)
      if (matchedByCodeStrict) {
        result[d].items.push({
          kind: 'duty',
          code,
          shiftTypeId: matchedByCodeStrict.id,
          status: 'uncertain',
          planStartTime: startTime,
          planEndTime: endTime,
          review: review || `Plan nennt ${startTime}–${endTime} (Vorlage: ${matchedByCodeStrict.startTime}–${matchedByCodeStrict.endTime}) – bitte prüfen`
        });
        continue;
      }

      // Weder Uhrzeit noch Kürzel passt → Präfix-Rückfall oder unbekannt mit Plan-Zeiten
      if (!ignored) {
        const item = itemForCode('duty', code, uncertain, shiftSingles, shiftTypes, byPrefix, review);
        result[d].items.push({ ...item, planStartTime: startTime, planEndTime: endTime });
      } else {
        result[d].items.push({
          kind: 'duty',
          code: `${startTime}–${endTime}`,
          status: 'unknown',
          planStartTime: startTime,
          planEndTime: endTime,
          review: review || `Keine Vorlage für ${startTime}–${endTime} gefunden`
        });
      }
      continue;
    }

    // ---------- 4. Ohne Uhrzeiten: klassische Kürzel-Auflösung ----------
    const singleItem = itemForCode('duty', code, uncertain, shiftSingles, shiftTypes, byPrefix, review);
    if (singleItem.status === 'unknown' && !next) {
      // Am Monatsende liegt der Folgetag einer Kombination (z. B. N01 + B11 + F02) erst im nächsten Monat
      const endCombo = combos.find(c =>
        matchesShortCode(c.first, code, false) &&
        (!c.standby || (day.standby && (isStandbyWildcard(c.standby) ? day.standby.labelled : matchesStandby(c.standby, day.standby.raw))))
      );
      if (endCombo) {
        result[d].items.push({
          kind: 'duty',
          code,
          shiftTypeId: endCombo.type.id,
          status: 'uncertain',
          spansNextDay: true,
          review: review || 'Monatsende – Folgetag liegt im nächsten Monat, bitte prüfen'
        });
        continue;
      }
    }
    result[d].items.push(singleItem);
  }
  return result;
}

const rank = (standby?: string) => !standby ? 2 : isStandbyWildcard(standby) ? 1 : 0;

function itemForCode(kind: 'duty' | 'absence', code: string, uncertain: boolean,
                     singles: { code: string; type: ShiftType }[], types: ShiftType[],
                     byPrefix: (text: string, types: ShiftType[]) => ShiftType | undefined,
                     review?: string): ProposalItem {
  const matched = findCodeMatch(singles, code, false);
  if (matched) {
    return {
      kind, code, shiftTypeId: matched.type.id,
      status: uncertain ? 'uncertain' : 'ok',
      ...(uncertain ? { review: review || 'Unsicher erkannt – bitte prüfen' } : {})
    };
  }
  const prefix = byPrefix(code, types);
  if (prefix) {
    return {
      kind, code, shiftTypeId: prefix.id,
      status: 'uncertain',
      review: review || `Unvollständiges Kürzel „${code}“ – bitte prüfen`
    };
  }
  return { kind, code, status: 'unknown', ...(review ? { review } : {}) };
}

/**
 * Kürzel ab sofort ignorieren: nicht bestätigte Einträge mit diesem Kürzel aus allen Tagen entfernen,
 * wie es resolveShifts für Kürzel aus der Ignorier-Liste tut. Liefert die Anzahl entfernter Einträge.
 */
export function ignoreCodeIn(proposals: DayProposal[], code: string): number {
  let removed = 0;
  for (const day of proposals) {
    const kept = day.items.filter(i => i.status === 'ok' || !sameEntry(i.code, code));
    removed += day.items.length - kept.length;
    day.items = kept;
  }
  return removed;
}

/**
 * Unbekannte Einträge nachträglich zuordnen, z. B. nachdem eine Vorlage angelegt oder ein Kürzel gemerkt wurde.
 * Prüft sowohl exakte/kurze Basis-Kürzel als auch eindeutige Uhrzeiten (bei neu angelegten Vorlagen ohne Kürzel).
 * Liefert die Anzahl neu zugeordneter Einträge.
 */
export function rematchUnknown(proposals: DayProposal[], templates: ShiftType[]): number {
  const singles = (types: ShiftType[]) => types.flatMap(t => (t.codes ?? []).map(parseShiftCode)
    .filter((p): p is { type: 'single'; code: string } => p?.type === 'single').map(p => ({ code: p.code, type: t })));
  const shiftTypes = templates.filter(t => t.kind !== 'absence');
  const allSingles = singles(templates);
  const shiftSingles = singles(shiftTypes);
  const absenceSingles = singles(templates.filter(t => t.kind === 'absence'));

  let matched = 0;
  for (const item of proposals.flatMap(d => d.items)) {
    if (item.status !== 'unknown') continue;
    let type: ShiftType | undefined;

    // 1. Uhrzeiten (Prio 1), falls vorhanden und eindeutig auf eine Schicht-Vorlage passend
    if (item.kind === 'duty' && item.planStartTime && item.planEndTime) {
      const timeHits = findTimeMatches(shiftTypes, (t, tol) => sameMainTimes(t, item.planStartTime, item.planEndTime, tol));
      if (timeHits.length === 1) {
        const hit = timeHits[0];
        const codeMatch = findCodeMatch(shiftSingles, item.code, true);
        if (codeMatch?.type.id === hit.id || !templateHasCodes(hit)) type = hit;
      } else if (timeHits.length > 1) {
        const codeMatch = findCodeMatch(shiftSingles, item.code, true);
        if (codeMatch && timeHits.some(t => t.id === codeMatch.type.id)) type = codeMatch.type;
      }
    }

    // 2. Kürzel (exakt oder kurzes Basis-Kürzel wie "F" → "F01")
    if (!type) {
      const pool = item.kind === 'absence' ? absenceSingles : allSingles;
      type = templates.find(t => (t.codes ?? []).some(c => sameShiftCode(c, item.code)))
        ?? findCodeMatch(pool, item.code, false)?.type;
    }

    if (!type) continue;
    Object.assign(item, { shiftTypeId: type.id, status: 'ok', kind: type.kind === 'absence' ? 'absence' : 'duty', review: undefined });
    matched++;
  }
  return matched;
}
