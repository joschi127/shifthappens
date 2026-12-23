import { describe, expect, it } from 'vitest';
import { ShiftType } from '../db';
import { applyShiftType, shiftFromType, timesDifferFromType } from './shiftFactory';

const NOW = '2026-10-18T10:00:00.000Z';

const nightType: ShiftType = {
  id: 7,
  name: 'Nachtdienst',
  startTime: '21:00',
  endTime: '23:00',
  color: '#000000',
  order: 2,
  isSplitShift: false,
  defaultPauseMinutes: 0,
  hasNightStandby: true,
  nightStandbyStartTime: '23:00',
  nightStandbyEndTime: '06:00',
  nightStandbyPercentage: 25,
  codes: ['N']
};

const vacation: ShiftType = {
  id: 9, kind: 'absence', name: 'Urlaub', startTime: '08:00', endTime: '16:00', color: '#4caf50', order: 5,
  isSplitShift: false, hasNightStandby: false, codes: ['U']
};

describe('shiftFromType', () => {
  it('übernimmt Zeiten und Optionen der Vorlage und setzt die Herkunft', () => {
    expect(shiftFromType(nightType, '2026-11-03', { source: 'manual', now: NOW })).toEqual({
      date: '2026-11-03',
      kind: 'shift',
      shiftTypeId: 7,
      name: 'Nachtdienst',
      startTime: '21:00',
      endTime: '23:00',
      pauseMinutes: 0,
      isNightStandby: true,
      nightStandbyStartTime: '23:00',
      nightStandbyEndTime: '06:00',
      notes: '',
      isSplitShift: false,
      splitStartTime: undefined,
      splitEndTime: undefined,
      source: 'manual',
      createdAt: NOW,
      updatedAt: NOW,
      lastChangeBy: 'manual'
    });
  });

  it('setzt fehlende Standardpause auf 0', () => {
    expect(shiftFromType({ ...nightType, defaultPauseMinutes: undefined }, '2026-11-03').pauseMinutes).toBe(0);
  });

  it('legt Abwesenheiten ganztägig ohne Uhrzeiten an', () => {
    expect(shiftFromType(vacation, '2026-11-04', { source: 'manual', now: NOW })).toMatchObject({
      kind: 'absence', name: 'Urlaub', startTime: '', endTime: '', pauseMinutes: 0, isNightStandby: false, isSplitShift: false
    });
  });

  it('kennzeichnet importierte Schichten mit Importzeitpunkt und Import-ID', () => {
    expect(shiftFromType(nightType, '2026-11-03', { source: 'import', importId: 'imp-1', now: NOW })).toMatchObject({
      source: 'import', importId: 'imp-1', importedAt: NOW, lastChangeBy: 'import'
    });
  });
});

describe('timesDifferFromType', () => {
  it('erkennt keine Abweichung direkt nach dem Eintragen', () => {
    expect(timesDifferFromType(shiftFromType(nightType, '2026-11-03', { source: 'manual', now: NOW }), nightType)).toBe(false);
  });

  it('erkennt abweichenden Beginn, Pause und Bereitschaft', () => {
    const base = shiftFromType(nightType, '2026-11-03', { source: 'manual', now: NOW });
    expect(timesDifferFromType({ ...base, startTime: '20:30' }, nightType)).toBe(true);
    expect(timesDifferFromType({ ...base, pauseMinutes: 15 }, nightType)).toBe(true);
    expect(timesDifferFromType({ ...base, nightStandbyEndTime: '07:00' }, nightType)).toBe(true);
  });

  it('vergleicht Uhrzeiten unabhängig vom Format und ignoriert Teile, die die Vorlage nicht hat', () => {
    const base = shiftFromType(nightType, '2026-11-03', { source: 'manual', now: NOW });
    expect(timesDifferFromType({ ...base, startTime: '21:00:00' }, nightType)).toBe(false);
    expect(timesDifferFromType({ ...base, splitStartTime: '10:00' }, nightType)).toBe(false);
  });

  it('meldet bei Abwesenheiten nie eine Abweichung', () => {
    expect(timesDifferFromType(shiftFromType(vacation, '2026-11-03'), vacation)).toBe(false);
  });
});

describe('applyShiftType', () => {
  it('übernimmt die neue Vorlage, behält Identität, Herkunft, Notizen und Ort und setzt abweichende Zeiten zurück', () => {
    const old = {
      ...shiftFromType(nightType, '2026-11-03', { source: 'import', importId: 'imp-1', now: NOW }),
      id: 42, notes: 'Notiz', location: 'Außenstelle', customTimes: true, startTime: '20:00'
    };
    const early: ShiftType = { ...nightType, id: 8, name: 'Frühdienst', startTime: '06:00', endTime: '14:00', hasNightStandby: false, defaultPauseMinutes: 30 };
    const later = '2026-11-04T08:00:00.000Z';
    const result = applyShiftType(old, early, later);
    expect(result).toMatchObject({
      id: 42, date: '2026-11-03', shiftTypeId: 8, name: 'Frühdienst', startTime: '06:00', endTime: '14:00', pauseMinutes: 30,
      isNightStandby: false, source: 'import', importId: 'imp-1', importedAt: NOW, createdAt: NOW,
      notes: 'Notiz', location: 'Außenstelle', updatedAt: later, lastChangeBy: 'manual'
    });
    expect(result.customTimes).toBeUndefined();
  });

  it('entfernt den Ort beim Wechsel auf eine Abwesenheit', () => {
    const old = { ...shiftFromType(nightType, '2026-11-03', { source: 'manual', now: NOW }), id: 1, location: 'Außenstelle' };
    expect(applyShiftType(old, vacation, NOW).location).toBeUndefined();
  });
});
