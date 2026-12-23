import { describe, it, expect } from 'vitest';
import { shiftsForDay } from './dayShifts';
import { reachesNextDay } from './shiftParts';
import { getPreviousDayISO } from './timeUtils';

type S = { id: number; date: string; startTime: string; endTime: string };
const night: S = { id: 1, date: '2026-12-07', startTime: '21:00', endTime: '06:00' };
const early: S = { id: 2, date: '2026-12-08', startTime: '06:00', endTime: '14:00' };
const late: S = { id: 3, date: '2026-12-07', startTime: '14:00', endTime: '22:00' };
const all = [early, night, late];

describe('shiftsForDay', () => {
  it('zeigt am Folgetag die Nachtschicht vom Vortag als Fortsetzung, vor den eigenen Schichten', () => {
    expect(shiftsForDay(all, '2026-12-08', reachesNextDay)).toEqual([
      { shift: night, fromPreviousDay: true },
      { shift: early, fromPreviousDay: false }
    ]);
  });

  it('zeigt am Eintragungstag nur die eigenen Schichten, nach Startzeit sortiert', () => {
    expect(shiftsForDay(all, '2026-12-07', reachesNextDay)).toEqual([
      { shift: late, fromPreviousDay: false },
      { shift: night, fromPreviousDay: false }
    ]);
  });

  it('übernimmt keine Vortagsschicht, die vor Mitternacht endet', () => {
    expect(shiftsForDay([late], '2026-12-08', reachesNextDay)).toEqual([]);
  });

  it('funktioniert über Monats- und Jahresgrenzen', () => {
    const silvester: S = { id: 4, date: '2026-12-31', startTime: '22:00', endTime: '06:00' };
    expect(shiftsForDay([silvester], '2027-01-01', reachesNextDay)).toEqual([{ shift: silvester, fromPreviousDay: true }]);
  });
});

describe('getPreviousDayISO', () => {
  it('rechnet über Monats-, Jahres- und Schaltjahrgrenzen', () => {
    expect(getPreviousDayISO('2027-01-01')).toBe('2026-12-31');
    expect(getPreviousDayISO('2028-03-01')).toBe('2028-02-29');
    expect(getPreviousDayISO('2026-03-30')).toBe('2026-03-29');
  });
});
