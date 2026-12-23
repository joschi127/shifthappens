import { describe, it, expect } from 'vitest';
import type { Shift } from '../db';
import { addDaysToIsoDate, computeCutoffIsoDate, escapeIcsText, foldIcsLine, generateIcs } from './ics';

function makeShift(partial: Partial<Shift>): Shift {
  return {
    id: 1,
    date: '2026-12-20',
    name: 'Frühdienst',
    startTime: '07:00',
    endTime: '15:00',
    pauseMinutes: 30,
    isNightStandby: false,
    notes: 'Geheime Notiz mit Patientennamen',
    isSplitShift: false,
    updatedAt: '2026-12-15T10:00:00.000Z',
    ...partial
  };
}

function extractEvents(ics: string): string[] {
  const matches = ics.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g);
  return matches ?? [];
}

describe('ics generator', () => {
  const fixedNow = new Date('2026-12-15T12:00:00.000Z');

  it('erzeugt gültige VCALENDAR-Struktur mit CRLF und VTIMEZONE Europe/Berlin', () => {
    const ics = generateIcs([makeShift({})], { now: fixedNow });

    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics).not.toMatch(/(?<!\r)\n/);
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('VERSION:2.0\r\n');
    expect(ics).toContain('BEGIN:VTIMEZONE\r\nTZID:Europe/Berlin\r\n');
    expect(ics).toContain('END:VCALENDAR\r\n');
  });

  it('setzt den Arbeitsort als LOCATION in jeden Schicht-Termin, auch in die Teile nach Mitternacht', () => {
    const ics = generateIcs(
      [
        makeShift({ id: 1, startTime: '21:00', endTime: '06:00', name: 'Nachtdienst' }),
        makeShift({ id: 2, date: '2026-12-22', kind: 'absence', name: 'Urlaub', startTime: '', endTime: '' })
      ],
      { now: fixedNow, location: '  Klinikum Süd, Hauptstraße 1; 12345 Musterstadt ' }
    );
    const events = extractEvents(ics);
    const shiftEvents = events.filter(e => !e.includes('VALUE=DATE'));
    expect(shiftEvents).toHaveLength(2);
    for (const e of shiftEvents) {
      expect(e).toContain('LOCATION:Klinikum Süd\\, Hauptstraße 1\\; 12345 Musterstadt\r\n');
    }
    // Abwesenheiten (ganztägig) bekommen keinen Ort
    expect(events.find(e => e.includes('VALUE=DATE'))).not.toContain('LOCATION');
  });

  it('nimmt einen abweichenden Ort der Schicht statt des Arbeitsorts', () => {
    const ics = generateIcs(
      [makeShift({ id: 1, location: 'Fortbildungszentrum' }), makeShift({ id: 2, date: '2026-12-21', location: '  ' })],
      { now: fixedNow, location: 'Klinikum Süd' }
    );
    const events = extractEvents(ics);
    expect(events[0]).toContain('LOCATION:Fortbildungszentrum\r\n');
    expect(events[1]).toContain('LOCATION:Klinikum Süd\r\n');
  });

  it('lässt LOCATION weg, wenn kein Arbeitsort eingestellt ist', () => {
    for (const options of [{ now: fixedNow, location: '   ' }, { now: fixedNow }]) {
      for (const e of extractEvents(generateIcs([makeShift({})], options))) expect(e).not.toContain('LOCATION');
    }
  });

  it('exportiert niemals Notizen', () => {
    const ics = generateIcs([makeShift({ notes: 'Sehr private Info 123' })], { now: fixedNow });
    expect(ics).not.toContain('Sehr private Info 123');
    expect(ics).not.toContain('DESCRIPTION:');
  });

  it('erzeugt einen einzelnen Termin für normale Schichten mit stabiler UID', () => {
    const ics = generateIcs([makeShift({ id: 42, date: '2026-12-20', name: 'Frühdienst', startTime: '06:30', endTime: '14:30' })], {
      now: fixedNow
    });

    const events = extractEvents(ics);
    expect(events).toHaveLength(1);
    expect(events[0]).toContain('UID:shift-42-main@shifthappens');
    expect(events[0]).toContain('DTSTART;TZID=Europe/Berlin:20261220T063000');
    expect(events[0]).toContain('DTEND;TZID=Europe/Berlin:20261220T143000');
    expect(events[0]).toContain('SUMMARY:Frühdienst');
  });

  it('teilt Spätdienst mit anschließender Nachtbereitschaft sauber an Mitternacht (23:59 / 00:00)', () => {
    const ics = generateIcs(
      [
        makeShift({
          id: 7,
          date: '2026-12-31',
          name: 'Spätdienst',
          startTime: '14:00',
          endTime: '22:00',
          isNightStandby: true,
          nightStandbyStartTime: '22:00',
          nightStandbyEndTime: '06:00'
        })
      ],
      { now: fixedNow }
    );

    const events = extractEvents(ics);
    expect(events).toHaveLength(2);

    expect(events[0]).toContain('UID:shift-7-main@shifthappens');
    expect(events[0]).toContain('DTSTART;TZID=Europe/Berlin:20261231T140000');
    expect(events[0]).toContain('DTEND;TZID=Europe/Berlin:20261231T235900');
    expect(events[0]).toContain('SUMMARY:Spätdienst');

    // Jahreswechsel 31.12. -> 01.01.
    expect(events[1]).toContain('UID:shift-7-main-cont@shifthappens');
    expect(events[1]).toContain('DTSTART;TZID=Europe/Berlin:20270101T000000');
    expect(events[1]).toContain('DTEND;TZID=Europe/Berlin:20270101T060000');
    expect(events[1]).toContain('SUMMARY:Spätdienst (Ende der Schicht)');
  });

  it('beendet Schichten mit Ende genau 00:00 um 23:59 ohne leeren Folgetermin', () => {
    const ics = generateIcs(
      [makeShift({ id: 9, date: '2026-12-20', name: 'Spät', startTime: '16:00', endTime: '00:00' })],
      { now: fixedNow }
    );

    const events = extractEvents(ics);
    expect(events).toHaveLength(1);
    expect(events[0]).toContain('DTSTART;TZID=Europe/Berlin:20261220T160000');
    expect(events[0]).toContain('DTEND;TZID=Europe/Berlin:20261220T235900');
  });

  it('erzeugt zwei separate Termine für geteilte Schichten (Split-Shift)', () => {
    const ics = generateIcs(
      [
        makeShift({
          id: 11,
          date: '2026-12-22',
          name: 'Teildienst',
          startTime: '07:00',
          endTime: '11:00',
          isSplitShift: true,
          splitStartTime: '16:00',
          splitEndTime: '20:00'
        })
      ],
      { now: fixedNow }
    );

    const events = extractEvents(ics);
    expect(events).toHaveLength(2);
    expect(events[0]).toContain('UID:shift-11-main@shifthappens');
    expect(events[0]).toContain('DTSTART;TZID=Europe/Berlin:20261222T070000');
    expect(events[0]).toContain('DTEND;TZID=Europe/Berlin:20261222T110000');
    expect(events[1]).toContain('UID:shift-11-split@shifthappens');
    expect(events[1]).toContain('DTSTART;TZID=Europe/Berlin:20261222T160000');
    expect(events[1]).toContain('DTEND;TZID=Europe/Berlin:20261222T200000');
  });

  it('benennt die 2. Schichthälfte am Folgetag wie in der Vorlagen-Verwaltung, am selben Tag ohne Zusatz', () => {
    const ics = generateIcs(
      [
        makeShift({ id: 12, date: '2026-12-22', name: 'Geteilt', startTime: '18:00', endTime: '22:00', isSplitShift: true, splitStartTime: '06:00', splitEndTime: '09:00' }),
        makeShift({ id: 13, date: '2026-12-23', name: 'Teildienst', startTime: '07:00', endTime: '11:00', isSplitShift: true, splitStartTime: '16:00', splitEndTime: '20:00' })
      ],
      { now: fixedNow }
    );
    const summaries = extractEvents(ics).map(e => e.match(/SUMMARY:(.*)\r\n/)?.[1]);
    expect(summaries).toEqual(['Geteilt', 'Geteilt (2. Schichthälfte)', 'Teildienst', 'Teildienst']);
  });

  it('gibt Abwesenheiten als ganztägigen Termin mit exklusivem DTEND aus', () => {
    const ics = generateIcs(
      [
        makeShift({
          id: 15,
          date: '2026-12-24',
          kind: 'absence',
          name: 'Urlaub',
          startTime: '',
          endTime: ''
        })
      ],
      { now: fixedNow }
    );

    const events = extractEvents(ics);
    expect(events).toHaveLength(1);
    expect(events[0]).toContain('UID:shift-15-absence@shifthappens');
    expect(events[0]).toContain('DTSTART;VALUE=DATE:20261224');
    expect(events[0]).toContain('DTEND;VALUE=DATE:20261225');
    expect(events[0]).toContain('SUMMARY:Urlaub');
  });

  it('filtert Schichten älter als 2 Monate heraus und behält aktuelle sowie künftige', () => {
    const ics = generateIcs(
      [
        makeShift({ id: 1, date: '2026-10-14', name: 'Zu alt' }),
        makeShift({ id: 2, date: '2026-10-15', name: 'Genau Grenze' }),
        makeShift({ id: 3, date: '2027-02-01', name: 'Zukunft' })
      ],
      { now: fixedNow }
    );

    expect(ics).not.toContain('Zu alt');
    expect(ics).toContain('Genau Grenze');
    expect(ics).toContain('Zukunft');
  });

  it('escaped Sonderzeichen und faltet überlange Zeilen nach RFC 5545', () => {
    expect(escapeIcsText('A, B; C\\D\nE')).toBe('A\\, B\\; C\\\\D\\nE');

    const longLine = 'SUMMARY:' + 'Ä'.repeat(50); // 100 UTF-8-Bytes
    const folded = foldIcsLine(longLine);
    expect(folded).toContain('\r\n ');
    for (const part of folded.split('\r\n')) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    }
  });

  it('berechnet Datums-Helfer korrekt über Monats- und Jahresgrenzen', () => {
    expect(addDaysToIsoDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToIsoDate('2028-02-28', 1)).toBe('2028-02-29'); // Schaltjahr
    expect(computeCutoffIsoDate(new Date(2026, 11, 15), 2)).toBe('2026-10-15');
  });
});
