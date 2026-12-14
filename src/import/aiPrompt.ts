/**
 * Prompt-Erzeugung und Antwort-Auswertung für die KI-gestützte Dienstplan-Erkennung (ADR 0016).
 * Reine Logik ohne Firebase-Abhängigkeit, vollständig in Unit-Tests prüfbar.
 */
import { ShiftType } from '../db';
import { parseShiftCode } from '../utils/shiftCodes';
import { CellResult, DayReading, isFreeCode } from './resolveShifts';

const MONTHS = [
  'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
];
const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

export interface AiPromptContext {
  year: number;
  month: number; // 1–12
  templates: ShiftType[];
  ignoreCodes: string[];
}

export interface AiDayEntry {
  day: number;
  duty?: string | null;
  absence?: string | null;
  standby?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  uncertain?: boolean;
  handwritten?: boolean;
  note?: string | null;
}

export interface AiScheduleResponse {
  days: AiDayEntry[];
}

/** Liefert immer den Folgemonat als Vorauswahl (z. B. Dezember 2026 → { year: 2027, month: 1 }). */
export function getNextMonth(now = new Date()): { year: number; month: number } {
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { year: next.getFullYear(), month: next.getMonth() + 1 };
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function formatMonthLabel(year: number, month: number): string {
  return `${MONTHS[month - 1] ?? ''} ${year}`.trim();
}

/** Beschreibt alle Tage und Wochenenden eines Monats als Spalten-Anker für das Vision-Modell. */
export function buildCalendarSummary(year: number, month: number): {
  daysInMonth: number;
  monthLabel: string;
  dayList: string;
  weekendList: string;
} {
  const daysInMonth = getDaysInMonth(year, month);
  const days: string[] = [];
  const weekends: string[] = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const wd = new Date(year, month - 1, d).getDay();
    const label = `${d} (${WEEKDAYS[wd]})`;
    days.push(label);
    if (wd === 0 || wd === 6) weekends.push(label);
  }

  return {
    daysInMonth,
    monthLabel: formatMonthLabel(year, month),
    dayList: days.join(', '),
    weekendList: weekends.join(', ')
  };
}

/** Sammelt alle hinterlegten Schicht-, Abwesenheits-, Bereitschafts- und Ignorier-Kürzel als Kontext. */
export function collectKnownCodes(templates: ShiftType[], ignoreCodes: string[]): {
  dutyCodes: string[];
  absenceCodes: string[];
  standbyCodes: string[];
  ignoreCodes: string[];
} {
  const duty = new Set<string>();
  const absence = new Set<string>();
  const standby = new Set<string>();

  for (const t of templates) {
    for (const rawCode of t.codes ?? []) {
      const parsed = parseShiftCode(rawCode);
      if (!parsed) continue;
      if (parsed.type === 'single') {
        (t.kind === 'absence' ? absence : duty).add(parsed.code);
      } else {
        duty.add(parsed.first);
        duty.add(parsed.second);
        if (parsed.standby && parsed.standby !== '*') standby.add(parsed.standby);
      }
    }
  }

  return {
    dutyCodes: [...duty],
    absenceCodes: [...absence],
    standbyCodes: [...standby],
    ignoreCodes: ignoreCodes.map(c => c.trim()).filter(Boolean)
  };
}

/**
 * Gruppiert die Tage des Monats in zusammenhängende Werktags- und Wochenend-Blöcke
 * (z. B. "Tag 1 (So): 1 Wochenend-Spalte", "Tag 2–6 (Mo–Fr): 5 Werktags-Spalten"),
 * damit das Vision-Modell die Spalten gegen farbig/grau hinterlegte Wochenenden verankern kann.
 */
export function buildVisualRhythm(year: number, month: number): string[] {
  const daysInMonth = getDaysInMonth(year, month);
  const blocks: string[] = [];
  let start = 1;

  while (start <= daysInMonth) {
    const isWe = (d: number) => {
      const wd = new Date(year, month - 1, d).getDay();
      return wd === 0 || wd === 6;
    };
    const weekend = isWe(start);
    let end = start;
    while (end + 1 <= daysInMonth && isWe(end + 1) === weekend) end++;
    const count = end - start + 1;
    const wdStart = WEEKDAYS[new Date(year, month - 1, start).getDay()];
    const wdEnd = WEEKDAYS[new Date(year, month - 1, end).getDay()];
    const range = start === end ? `Tag ${start} (${wdStart})` : `Tag ${start}–${end} (${wdStart}–${wdEnd})`;
    const kind = weekend
      ? (count === 1 ? '1 Wochenend-Spalte (oft schattiert/farbig)' : `${count} Wochenend-Spalten (oft schattiert/farbig)`)
      : (count === 1 ? '1 Werktags-Spalte' : `${count} Werktags-Spalten`);
    blocks.push(`  • ${range}: ${kind}`);
    start = end + 1;
  }

  return blocks;
}

/** Erzeugt den strukturierten Prompt für die Auswertung eines einzelnen Dienstplan-Streifens. */
export function buildSchedulePrompt(ctx: AiPromptContext): string {
  const cal = buildCalendarSummary(ctx.year, ctx.month);
  const rhythm = buildVisualRhythm(ctx.year, ctx.month);
  const codes = collectKnownCodes(ctx.templates, ctx.ignoreCodes);
  const firstWd = new Date(ctx.year, ctx.month - 1, 1).getDay();
  const firstWdLabel = WEEKDAYS[firstWd];
  const firstIsWeekend = firstWd === 0 || firstWd === 6;
  const lastWd = new Date(ctx.year, ctx.month - 1, cal.daysInMonth).getDay();
  const lastWdLabel = WEEKDAYS[lastWd];
  const lastIsWeekend = lastWd === 0 || lastWd === 6;
  const lastWeekendBlock = [...rhythm].reverse().find(line => line.includes('Wochenend'))?.trim().replace(/^•\s*/, '') ?? '';

  const codeHints: string[] = [];
  if (codes.dutyCodes.length) codeHints.push(`- Bekannte Dienstkürzel: ${codes.dutyCodes.join(', ')}`);
  if (codes.absenceCodes.length) codeHints.push(`- Bekannte Abwesenheitskürzel: ${codes.absenceCodes.join(', ')}`);
  if (codes.standbyCodes.length) codeHints.push(`- Bekannte Bereitschaftskürzel: ${codes.standbyCodes.join(', ')}`);
  if (codes.ignoreCodes.length) codeHints.push(`- Kürzel ohne Eintrag (ignorieren/frei): ${codes.ignoreCodes.join(', ')}`);

  return [
    `Du liest den ausgeschnittenen Zeilenstreifen einer einzelnen Person aus einem monatlichen Papier-Dienstplan für ${cal.monthLabel}.`,
    `Der Streifen kann die gesamte Blattbreite umfassen (links und rechts bis zum Blattrand/Tisch) oder bereits links/rechts zugeschnitten sein. Eine Kopfzeile mit Tageszahlen ist nicht enthalten.`,
    ``,
    `KALENDER-ANKER & SPALTEN-RHYTHMUS FÜR ${cal.monthLabel.toUpperCase()}:`,
    `- Exakte Anzahl vollständiger Tagesspalten von links nach rechts: ${cal.daysInMonth} (Tag 1 bis Tag ${cal.daysInMonth}).`,
    `- Links: Tag 1 ist ein ${firstWdLabel}${firstIsWeekend ? ' (Wochenende – oft schattiert/farbig)' : ' (Werktag)'}.`,
    `- Rechts: Tag ${cal.daysInMonth} ist ein ${lastWdLabel}${lastIsWeekend ? ' (Wochenende – oft schattiert/farbig)' : ' (Werktag)'} und liegt als LETZTE Tagesspalte direkt vor eventuellen Summenspalten oder dem rechten Tabellenrand.`,
    `- Visueller Wochen-Rhythmus von links nach rechts (nutze die schattierten Wochenend-Blöcke als feste Ankerpunkte):`,
    ...rhythm,
    ``,
    `AUFBAU & SPALTEN-ABGRENZUNG:`,
    `- Entweder eine einzelne Zeile mit Kürzeln pro Tag, ODER ein Block mit mehreren Unterzeilen für dieselbe Person (typisch links beschriftet mit D = Dienst, S = Sonder/Abwesenheit z. B. U, B = Bereitschaft z. B. B11, A/E = Uhrzeiten Anfang/Ende).`,
    `- LINKS VOR TAG 1 KOMPLETT IGNORIEREN: Am linken Rand können Tisch/Blattrand, die breite Namenszelle der Person (z. B. „Müller, Anna“ oder ein geschwärzter Balken), eine optionale Mitarbeiter-Kürzelspalte (z. B. 2–3 Initialen wie „AB“, „SF“, „PL“ unmittelbar rechts vom Namen) und/oder eine schmale Unterzeilen-Beschriftungsspalte (D/S/B/A/E) stehen – oder auch nur ein schmaler angeschnittener Randrest. All diese Spalten sind KEINE Tage! Tag 1 ist die erste reguläre Tagesspalte (gleiche Breite wie alle anderen Tagesspalten) direkt danach.`,
    `- RECHTS NACH TAG ${cal.daysInMonth} KOMPLETT IGNORIEREN: Direkt nach Tag ${cal.daysInMonth} können Summen-/Stundenspalten (z. B. Ist+Gut, Soll, Übertr., Dezimalzahlen wie 163,74 oder -1,25, leere Zusatzspalten) sowie Blattrand/Tisch folgen. Ignoriere sie vollständig.`,
    `- WICHTIG BEI PAPIERFALZEN: Eine helle oder dunkle Knick-/Falzlinie quer durch eine Zelle teilt diese Zelle NICHT in zwei Tage. Die Spaltenbreite bleibt gleich; ein Wochenende hat immer genau die oben genannten 1 bzw. 2 Spalten.`,
    `- DOPPELTE GEGENPRÜFUNG (VON LINKS UND VON RECHTS): Kontrolliere vor der Ausgabe unbedingt beide Enden! Zähle genau ${cal.daysInMonth} gleich breite Tagesspalten: Tag 1 (${firstWdLabel}) startet direkt nach Name/Initialen/D-S-B-A-E, Tag ${cal.daysInMonth} (${lastWdLabel}) endet direkt vor den Summenspalten bzw. am rechten Tabellenrand${lastWeekendBlock ? `, und der letzte schattierte Wochenend-Block liegt genau auf ${lastWeekendBlock}` : ''}. Wenn eine Spalte übrig bleibt oder das letzte Wochenende verschoben ist, korrigiere die Zählung vor der Ausgabe!`,
    `- UHRZEITEN-UNTERZEILEN (falls vorhanden, typisch A = Anfang, E = Ende): Lies für jeden Tag startTime (Zeile A) und endTime (Zeile E) im 24h-Format HH:mm (z. B. "07:00", "15:30", "05:57", "23:57"). Hat der Plan keine Uhrzeiten oder ist der Tag frei, gib "" zurück.`,
    ...(codeHints.length ? [``, `BEKANNTE KÜRZEL DES NUTZERS (nur als Lesehilfe, z. B. 0 vs. O – unbekannte Kürzel bitte trotzdem exakt so ausgeben wie gedruckt):`, ...codeHints] : []),
    ``,
    `REGELN FÜR DIE AUSGABE:`,
    `1. Gib im Feld "days" exakt ${cal.daysInMonth} Einträge zurück, geordnet von day = 1 bis day = ${cal.daysInMonth}.`,
    `2. "duty": Dienstkürzel des Tages (z. B. "F01", "S04", "N01", "F02") oder "" wenn der Tag frei/leer ist oder nur ein Strich ("-", "–") steht.`,
    `3. "absence": Abwesenheitskürzel aus der Abwesenheits-/Sonderzeile (z. B. "U", "K", "FB") oder "" wenn keines vorhanden ist. Steht ein Abwesenheitskürzel direkt in einer einzeiligen Tabelle, darf es in "absence" oder "duty" stehen.`,
    `4. "standby": Bereitschaftskürzel aus der Bereitschaftszeile (z. B. "B11", "RB") oder "" wenn leer. Achte dabei exakt auf die senkrechten Spaltenlinien: Ordne das Bereitschaftskürzel genau demselben Tag zu, in dessen Spalte es vertikal direkt unter dem zugehörigen Dienst (z. B. einem Nachtdienst wie N01/N06/N08) steht.`,
    `5. "startTime" und "endTime": Start- und Endzeit des Tages aus den Unterzeilen A und E im Format HH:mm (z. B. "07:00" und "15:30"), sonst "". Achte auch hier genau auf die senkrechten Spaltenlinien.`,
    `6. "handwritten": true, wenn in dieser Tagesspalte etwas handschriftlich ergänzt, geändert oder durchgestrichen wurde.`,
    `7. "uncertain": true, wenn der Tag nicht sicher lesbar ist (unscharf, abgeschnitten, stark verzerrt, durchgestrichen, handschriftlich geändert oder Spaltenzuordnung fraglich). Rate niemals stillschweigend!`,
    `8. "note": Kurzer deutscher Hinweis nur wenn uncertain oder handwritten true ist (z. B. "Durchgestrichen", "Handschriftlich geändert", "Schwer lesbar"), sonst "".`
  ].join('\n');
}

const cleanCode = (value?: string | null): string => {
  const trimmed = (value ?? '').trim();
  if (!trimmed || isFreeCode(trimmed)) return '';
  return trimmed;
};

// Normiert Uhrzeiten auf HH:mm (z. B. "7:00" → "07:00"), verwirft ungültige Werte
export const cleanTime = (value?: string | null): string => {
  const m = (value ?? '').trim().match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m) return '';
  const h = Number(m[1]), min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
};

/**
 * Übersetzt die JSON-Antwort des KI-Modells in DayReading[] für resolveShifts().
 * Stellt sicher, dass jeder Tag 1..daysInMonth vorhanden ist; fehlende Tage werden als unsicher markiert.
 */
export function parseAiScheduleResponse(raw: string | AiScheduleResponse, daysInMonth: number): DayReading[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      throw new Error('Die Antwort der KI konnte nicht als JSON gelesen werden.');
    }
  }

  const list = Array.isArray(parsed)
    ? parsed
    : (parsed && typeof parsed === 'object' && Array.isArray((parsed as AiScheduleResponse).days))
      ? (parsed as AiScheduleResponse).days
      : null;

  if (!list) {
    throw new Error('Die Antwort der KI enthält keine Tagesliste.');
  }

  const byDay = new Map<number, AiDayEntry>();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const dayNum = Math.round(Number((entry as AiDayEntry).day));
    if (Number.isInteger(dayNum) && dayNum >= 1 && dayNum <= daysInMonth && !byDay.has(dayNum)) {
      byDay.set(dayNum, entry as AiDayEntry);
    }
  }

  const result: DayReading[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const entry = byDay.get(d);
    if (!entry) {
      result.push({
        duty: { value: '', uncertain: true, raw: '', review: 'Tag wurde nicht erkannt – bitte prüfen' }
      });
      continue;
    }

    const dutyCode = cleanCode(entry.duty);
    const absenceCode = cleanCode(entry.absence);
    const standbyCode = cleanCode(entry.standby);
    const startTime = cleanTime(entry.startTime);
    const endTime = cleanTime(entry.endTime);
    const handwritten = Boolean(entry.handwritten);
    const uncertain = Boolean(entry.uncertain) || handwritten;
    const note = (entry.note ?? '').trim();
    const review = uncertain
      ? (note || (handwritten ? 'Handschriftliche Änderung – bitte prüfen' : 'Unsicher erkannt – bitte prüfen'))
      : undefined;

    const toCell = (code: string, isUncertain: boolean): CellResult => (
      isUncertain
        ? { value: '', uncertain: true, suggestion: code, raw: code, review }
        : { value: code, uncertain: false, raw: code }
    );

    const reading: DayReading = {
      duty: toCell(dutyCode, uncertain && (Boolean(dutyCode) || !absenceCode)),
      ...(startTime ? { startTime } : {}),
      ...(endTime ? { endTime } : {})
    };

    if (absenceCode) {
      reading.absence = toCell(absenceCode, uncertain);
    }

    if (standbyCode) {
      reading.standby = { labelled: true, raw: standbyCode };
    }

    result.push(reading);
  }

  return result;
}
