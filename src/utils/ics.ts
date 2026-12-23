import type { Shift } from '../db';
import { shiftParts } from './shiftParts';

export const ICS_TIMEZONE = 'Europe/Berlin';
export const ICS_DEFAULT_MONTHS_BACK = 2;
export const ICS_FILENAME = 'shifthappens-dienstplan.ics';

export interface IcsOptions {
  /** Bezugszeitpunkt für das 2-Monats-Fenster und DTSTAMP (Standard: jetzt). */
  now?: Date;
  /** Anzahl Monate rückwirkend ab `now` (Standard: 2). */
  monthsBack?: number;
  /** Alle Schichten ohne Datumsfilter exportieren (Standard: false). */
  includeAll?: boolean;
  /** Kalendername für X-WR-CALNAME (Standard: "Dienstplan"). */
  calendarName?: string;
  /** Arbeitsort für LOCATION in jedem Schicht-Termin; ein abweichender Ort an der Schicht hat Vorrang (Abwesenheiten erhalten keinen Ort). */
  location?: string;
}

// Standard-Zeitzonenblock für Europe/Berlin (MEZ/MESZ nach EU-Regel), damit auch strenge Parser wie Outlook/OX ihn akzeptieren
const VTIMEZONE_EUROPE_BERLIN = [
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Berlin',
  'X-LIC-LOCATION:Europe/Berlin',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0200',
  'TZNAME:CEST',
  'DTSTART:19700329T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'TZNAME:CET',
  'DTSTART:19701025T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE'
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Addiert `days` Kalendertage zu einem ISO-Datum (YYYY-MM-DD) ohne Zeitzonen-Versatz. */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/** Berechnet das früheste einzuschließende ISO-Datum (`monthsBack` Monate vor `now`). */
export function computeCutoffIsoDate(now: Date, monthsBack: number): string {
  const year = now.getFullYear();
  const month = now.getMonth() - monthsBack;
  const day = now.getDate();
  const cutoff = new Date(year, month, day);
  return `${cutoff.getFullYear()}-${pad2(cutoff.getMonth() + 1)}-${pad2(cutoff.getDate())}`;
}

function isoDateToIcsDate(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

function formatUtcTimestamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}` +
    `${pad2(date.getUTCMonth() + 1)}` +
    `${pad2(date.getUTCDate())}T` +
    `${pad2(date.getUTCHours())}` +
    `${pad2(date.getUTCMinutes())}` +
    `${pad2(date.getUTCSeconds())}Z`
  );
}

function formatLocalDateTime(isoDate: string, minutesOfDay: number): string {
  const hours = Math.floor(minutesOfDay / 60);
  const mins = minutesOfDay % 60;
  return `${isoDateToIcsDate(isoDate)}T${pad2(hours)}${pad2(mins)}00`;
}

/** Escaping für RFC-5545-Textwerte (SUMMARY etc.). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Zeilenumbruch nach RFC 5545 (max. 75 UTF-8-Oktette pro Zeile, Fortsetzung mit CRLF + Leerzeichen).
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;

  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  // Erste Zeile darf 75 Bytes, Folgezeilen wegen führendem Leerzeichen 74 Bytes Nutzlast enthalten
  let limit = 75;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > limit && current.length > 0) {
      chunks.push(current);
      current = ch;
      currentBytes = chBytes;
      limit = 74;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks.join('\r\n ');
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

interface TimeBlock {
  key: 'main' | 'standby' | 'split';
  startAbs: number; // Minuten ab 00:00 des Schichtdatums
  endAbs: number;   // Minuten ab 00:00 des Schichtdatums
}

/**
 * Baut zusammenhängende Zeitblöcke aus einer Schicht:
 * - Direkt anschließende Nachtbereitschaft wird mit dem Hauptteil verschmolzen (PRD: erkennbar, wann man weg ist).
 * - Geteilte Schichten (Lücke) bleiben ein eigener Termin.
 */
function buildShiftBlocks(shift: Shift): TimeBlock[] {
  const parts = shiftParts(shift);
  const blocks: TimeBlock[] = [];

  for (const p of parts) {
    if (p.minutes <= 0) continue;
    const startAbs = p.startDay * 1440 + toMinutes(p.start);
    const endAbs = startAbs + p.minutes;

    const prev = blocks[blocks.length - 1];
    if (p.part === 'standby' && prev && prev.endAbs === startAbs) {
      prev.endAbs = endAbs;
    } else {
      blocks.push({ key: p.part, startAbs, endAbs });
    }
  }

  return blocks;
}

function shiftUidBase(shift: Shift): string {
  if (shift.id !== undefined) return `shift-${shift.id}`;
  // Fallback für noch nicht gespeicherte Schichten (z. B. in Tests)
  const slug = shift.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'entry';
  return `shift-${shift.date}-${slug}`;
}

function resolveDtstamp(shift: Shift, fallbackNow: Date): string {
  const iso = shift.updatedAt || shift.createdAt;
  if (iso) {
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) {
      return formatUtcTimestamp(parsed);
    }
  }
  return formatUtcTimestamp(fallbackNow);
}

/**
 * Erzeugt eine RFC-5545-konforme iCalendar-Datei (.ics) aus den übergebenen Schichten.
 * Notizen werden aus Datenschutzgründen niemals exportiert.
 */
export function generateIcs(shifts: Shift[], options: IcsOptions = {}): string {
  const now = options.now ?? new Date();
  const monthsBack = options.monthsBack ?? ICS_DEFAULT_MONTHS_BACK;
  const calendarName = options.calendarName?.trim() || 'Dienstplan';
  const defaultLocation = options.location?.trim();
  const cutoffDate = options.includeAll ? null : computeCutoffIsoDate(now, monthsBack);

  const filtered = shifts
    .filter((s) => Boolean(s.date) && (!cutoffDate || s.date >= cutoffDate))
    .slice()
    .sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      const startCmp = (a.startTime || '').localeCompare(b.startTime || '');
      if (startCmp !== 0) return startCmp;
      return (a.id ?? 0) - (b.id ?? 0);
    });

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ShiftHappens//Dienstplan//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    `X-WR-TIMEZONE:${ICS_TIMEZONE}`,
    ...VTIMEZONE_EUROPE_BERLIN
  ];

  for (const shift of filtered) {
    const title = (shift.name || 'Schicht').trim();
    const uidBase = shiftUidBase(shift);
    const dtstamp = resolveDtstamp(shift, now);

    if (shift.kind === 'absence') {
      const startDate = isoDateToIcsDate(shift.date);
      // RFC 5545: DTEND bei VALUE=DATE ist exklusiv (Folgetag)
      const endDate = isoDateToIcsDate(addDaysToIsoDate(shift.date, 1));
      lines.push(
        'BEGIN:VEVENT',
        `UID:${uidBase}-absence@shifthappens`,
        `DTSTAMP:${dtstamp}`,
        `DTSTART;VALUE=DATE:${startDate}`,
        `DTEND;VALUE=DATE:${endDate}`,
        `SUMMARY:${escapeIcsText(title)}`,
        'END:VEVENT'
      );
      continue;
    }

    const location = shift.location?.trim() || defaultLocation;
    const locationLines = location ? [`LOCATION:${escapeIcsText(location)}`] : [];
    const blocks = buildShiftBlocks(shift);
    for (const block of blocks) {
      let cursor = block.startAbs;
      let segmentIndex = 0;

      while (cursor < block.endAbs) {
        const dayIndex = Math.floor(cursor / 1440);
        const dayStartAbs = dayIndex * 1440;
        const nextMidnightAbs = (dayIndex + 1) * 1440;

        const crossesMidnight = block.endAbs >= nextMidnightAbs;
        // Bewusst 23:59 statt 00:00 (PRD): verhindert ganztägige Darstellung in Outlook
        const segEndMinute = crossesMidnight ? 23 * 60 + 59 : block.endAbs - dayStartAbs;
        const segStartMinute = cursor - dayStartAbs;

        const segDate = addDaysToIsoDate(shift.date, dayIndex);
        const isContinuation = segmentIndex > 0;
        // Gleiche Begriffe wie Kalenderansicht und Vorlagen-Verwaltung
        const summary =
          block.key === 'split' && dayIndex > 0
            ? `${title} (2. Schichthälfte)`
            : isContinuation
              ? `${title} (Ende der Schicht)`
              : title;
        const suffix = isContinuation
          ? segmentIndex === 1
            ? `${block.key}-cont`
            : `${block.key}-cont${segmentIndex}`
          : block.key;

        lines.push(
          'BEGIN:VEVENT',
          `UID:${uidBase}-${suffix}@shifthappens`,
          `DTSTAMP:${dtstamp}`,
          `DTSTART;TZID=${ICS_TIMEZONE}:${formatLocalDateTime(segDate, segStartMinute)}`,
          `DTEND;TZID=${ICS_TIMEZONE}:${formatLocalDateTime(segDate, segEndMinute)}`,
          `SUMMARY:${escapeIcsText(summary)}`,
          ...locationLines,
          'END:VEVENT'
        );

        // Bei Ende genau um 00:00 keinen leeren 0-Minuten-Folgetermin erzeugen
        if (block.endAbs <= nextMidnightAbs) break;
        cursor = nextMidnightAbs;
        segmentIndex += 1;
      }
    }
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

/**
 * Exportiert Schichten als einmalige .ics-Datei (Teilen-Menü auf Mobilgeräten oder direkter Download).
 */
export async function downloadOrShareIcs(
  shifts: Shift[],
  options: IcsOptions = {}
): Promise<'shared' | 'downloaded'> {
  const icsContent = generateIcs(shifts, options);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });

  if (typeof navigator !== 'undefined' && typeof File !== 'undefined' && typeof navigator.share === 'function') {
    const file = new File([blob], ICS_FILENAME, { type: 'text/calendar' });
    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: 'Dienstplan (.ics)',
        files: [file]
      });
      return 'shared';
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = ICS_FILENAME;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return 'downloaded';
}
