import { describe, expect, it } from 'vitest';
import { ShiftType } from '../db';
import {
  buildCalendarSummary,
  buildSchedulePrompt,
  buildVisualRhythm,
  collectKnownCodes,
  getNextMonth,
  parseAiScheduleResponse
} from './aiPrompt';
import { resolveShifts } from './resolveShifts';

const base = { color: '#000', isSplitShift: false, hasNightStandby: false, startTime: '07:00', endTime: '15:30' };
const templates: ShiftType[] = [
  { ...base, id: 1, order: 0, name: 'Frühdienst', startTime: '07:00', endTime: '15:30', codes: ['F01'] },
  { ...base, id: 2, order: 1, name: 'Spätdienst', startTime: '13:00', endTime: '21:00', codes: ['S04'] },
  {
    ...base,
    id: 3,
    order: 2,
    name: 'Nachtdienst',
    startTime: '17:30',
    endTime: '23:57',
    codes: ['N01 + B11 + F02'],
    hasNightStandby: true,
    nightStandbyStartTime: '23:57',
    nightStandbyEndTime: '05:57',
    isSplitShift: true,
    splitStartTime: '05:57',
    splitEndTime: '07:15'
  },
  { ...base, id: 4, order: 3, name: 'Urlaub', kind: 'absence', codes: ['U'], startTime: '', endTime: '' }
];

describe('getNextMonth', () => {
  it('liefert im Dezember den Januar des Folgejahrs', () => {
    expect(getNextMonth(new Date(2026, 11, 14))).toEqual({ year: 2027, month: 1 });
  });

  it('springt auch am Monatsende (31. Januar) sauber in den Februar statt in den März', () => {
    expect(getNextMonth(new Date(2026, 0, 31))).toEqual({ year: 2026, month: 2 });
  });
});

describe('buildCalendarSummary & buildSchedulePrompt', () => {
  it('gruppiert den Monat in zusammenhängende Werktags- und Wochenend-Blöcke', () => {
    const rhythm = buildVisualRhythm(2026, 11);
    expect(rhythm[0]).toContain('Tag 1 (So): 1 Wochenend-Spalte');
    expect(rhythm[1]).toContain('Tag 2–6 (Mo–Fr): 5 Werktags-Spalten');
    expect(rhythm[rhythm.length - 2]).toContain('Tag 28–29 (Sa–So): 2 Wochenend-Spalten');
    expect(rhythm[rhythm.length - 1]).toContain('Tag 30 (Mo): 1 Werktags-Spalte');
  });

  it('enthält exakte Tagesanzahl, alle Wochenenden und die bekannten Kürzel des Nutzers', () => {
    const cal = buildCalendarSummary(2026, 11);
    expect(cal.daysInMonth).toBe(30);
    expect(cal.monthLabel).toBe('November 2026');
    expect(cal.weekendList).toContain('1 (So)');
    expect(cal.weekendList).toContain('7 (Sa)');
    expect(cal.weekendList).toContain('29 (So)');

    const prompt = buildSchedulePrompt({ year: 2026, month: 11, templates, ignoreCodes: ['X'] });
    expect(prompt).toContain('November 2026');
    expect(prompt).toContain('30 (Tag 1 bis Tag 30)');
    expect(prompt).toContain('Tag 28–29 (Sa–So)');
    expect(prompt).toContain('F01, S04, N01, F02');
    expect(prompt).toContain('B11');
    expect(prompt).toContain('U');
    expect(prompt).toContain('X');
  });

  it('trennt Dienst-, Abwesenheits-, Bereitschafts- und Ignorier-Kürzel sauber', () => {
    expect(collectKnownCodes(templates, ['X', ' '])).toEqual({
      dutyCodes: ['F01', 'S04', 'N01', 'F02'],
      absenceCodes: ['U'],
      standbyCodes: ['B11'],
      ignoreCodes: ['X']
    });
  });
});

describe('parseAiScheduleResponse', () => {
  it('wandelt strukturierte JSON-Antwort inkl. Uhrzeiten, Bereitschaft, Abwesenheit und Handschrift in DayReading[] um', () => {
    const json = JSON.stringify({
      days: [
        { day: 1, duty: 'N01', absence: '', standby: 'B11', startTime: '17:30', endTime: '23:57', uncertain: false, handwritten: false, note: '' },
        { day: 2, duty: 'F02', absence: '', standby: '', startTime: '5:57', endTime: '07:15', uncertain: false, handwritten: false, note: '' },
        { day: 3, duty: '-', absence: 'U', standby: '', startTime: '', endTime: '', uncertain: false, handwritten: false, note: '' },
        { day: 4, duty: 'S', absence: '', standby: '', startTime: '13:00', endTime: '21:00', uncertain: true, handwritten: true, note: 'Handschriftlich ersetzt' }
      ]
    });

    const readings = parseAiScheduleResponse(json, 5);
    expect(readings).toHaveLength(5);
    expect(readings[0].startTime).toBe('17:30');
    expect(readings[1].startTime).toBe('05:57');
    expect(readings[1].endTime).toBe('07:15');
    // Fehlender Tag 5 wird als unsicher markiert statt stillschweigend frei
    expect(readings[4].duty.uncertain).toBe(true);

    const proposals = resolveShifts(readings, { templates, ignoreCodes: ['X'], year: 2026, month: 11 });
    expect(proposals[0].items[0]).toMatchObject({ shiftTypeId: 3, spansNextDay: true, status: 'ok' });
    expect(proposals[1].consumedByPrevious).toBe(true);
    expect(proposals[2].items[0]).toMatchObject({ shiftTypeId: 4, kind: 'absence', status: 'ok' });
    expect(proposals[3].items[0]).toMatchObject({
      shiftTypeId: 2,
      status: 'uncertain',
      review: 'Handschriftlich ersetzt'
    });
    expect(proposals[4].uncertainEmpty).toBe(true);
  });

  it('akzeptiert JSON mit Markdown-Codeblock-Rahmen und wirft bei ungültigem JSON', () => {
    const readings = parseAiScheduleResponse('```json\n{"days":[{"day":1,"duty":"F01"}]}\n```', 1);
    expect(readings[0].duty).toEqual({ value: 'F01', uncertain: false, raw: 'F01' });
    expect(() => parseAiScheduleResponse('kein json', 1)).toThrow();
  });
});
