import { describe, expect, it } from 'vitest';
import { ShiftType } from '../db';
import { DayReading, ignoreCodeIn, rematchUnknown, resolveShifts } from './resolveShifts';
import { planImport } from './importPlan';

const base = { color: '#000', isSplitShift: false, hasNightStandby: false, startTime: '07:00', endTime: '15:30' };
const templates: ShiftType[] = [
  { ...base, id: 1, order: 0, name: 'Frühdienst', codes: ['F01'] },
  { ...base, id: 2, order: 1, name: 'Spätdienst', codes: ['S04'] },
  { ...base, id: 3, order: 2, name: 'Nachtdienst', codes: ['N01 + B11 + F02'], startTime: '17:30', endTime: '23:57',
    hasNightStandby: true, nightStandbyStartTime: '23:57', nightStandbyEndTime: '05:57', isSplitShift: true, splitStartTime: '05:57', splitEndTime: '07:15' },
  { ...base, id: 4, order: 3, name: 'Nacht ohne Folgetag', codes: ['N01'] },
  { ...base, id: 5, order: 4, name: 'Urlaub', kind: 'absence', codes: ['U'], startTime: '', endTime: '' }
];

const sure = (value: string) => ({ value, uncertain: false, raw: value });
const unsure = (suggestion: string, raw = '') => ({ value: '', uncertain: true, suggestion, raw });
const day = (duty: ReturnType<typeof sure>, extra: Partial<DayReading> = {}): DayReading => ({ duty, ...extra });
const opts = { templates, ignoreCodes: ['X'], year: 2026, month: 11 };

describe('resolveShifts', () => {
  it('ordnet einzelne Kürzel den Vorlagen zu und ignoriert "frei" und Kürzel ohne Eintrag', () => {
    const r = resolveShifts([day(sure('F01')), day(sure('')), day(sure('X')), day(sure('S04'))], opts);
    expect(r.map(d => d.items.map(i => i.shiftTypeId))).toEqual([[1], [], [], [2]]);
    expect(r[0].date).toBe('2026-11-01');
  });

  it('fasst N01 + B11 + F02 zu einer Schicht zusammen, wenn die Bereitschaft passt', () => {
    const r = resolveShifts([
      day(sure('N01'), { standby: { labelled: true, raw: 'B11' } }),
      day(sure('F02'))
    ], opts);
    expect(r[0].items).toEqual([expect.objectContaining({ shiftTypeId: 3, spansNextDay: true, status: 'ok' })]);
    expect(r[1].consumedByPrevious).toBe(true);
    expect(r[1].items).toEqual([]);
  });

  it('nimmt die einzelne Vorlage, wenn auf N01 nicht F02 folgt', () => {
    const r = resolveShifts([day(sure('N01'), { standby: { labelled: true, raw: 'B11' } }), day(sure('S04'))], opts);
    expect(r.map(d => d.items.map(i => i.shiftTypeId))).toEqual([[4], [2]]);
  });

  it('übernimmt Abwesenheiten zusätzlich zur Dienstzeile', () => {
    const r = resolveShifts([day(sure(''), { absence: sure('U') }), day(sure('F01'), { absence: sure('U') })], opts);
    expect(r.map(d => d.items.map(i => i.shiftTypeId))).toEqual([[5], [5, 1]]);
  });

  it('erkennt Abwesenheitskürzel auch in der Dienstzeile', () => {
    const [d0] = resolveShifts([day(sure('U'))], opts);
    expect(d0.items).toEqual([expect.objectContaining({ kind: 'absence', shiftTypeId: 5, status: 'ok' })]);
  });

  it('markiert unsichere Zellen und nutzt den Vorschlag', () => {
    const [d0] = resolveShifts([day(unsure('F01'))], opts);
    expect(d0.items[0]).toMatchObject({ shiftTypeId: 1, status: 'uncertain', review: expect.any(String) });
  });

  it('löst unvollständige Kürzel über die erste passende Vorlage auf und markiert sie', () => {
    const [d0] = resolveShifts([day(unsure('', 'S'))], opts);
    expect(d0.items[0]).toMatchObject({ shiftTypeId: 2, status: 'uncertain', review: 'Unvollständiges Kürzel „S“ – bitte prüfen' });
  });

  it('kennzeichnet unsichere Zellen, die vermutlich frei sind', () => {
    const [d0, d1] = resolveShifts([day(unsure('')), day(sure(''))], opts);
    expect(d0).toMatchObject({ items: [], uncertainEmpty: true });
    expect(d1.uncertainEmpty).toBeUndefined();
  });

  it('meldet unbekannte Kürzel ohne Zuordnung', () => {
    const [d0] = resolveShifts([day(sure('Q7'))], opts);
    expect(d0.items[0]).toMatchObject({ code: 'Q7', status: 'unknown' });
    expect(d0.items[0].shiftTypeId).toBeUndefined();
  });
});

describe('planImport', () => {
  const proposals = resolveShifts([day(sure('F01')), day(sure('S04')), day(sure(''))], opts);

  it('legt neue Schichten als importiert an', () => {
    const plan = planImport(proposals, templates, [], 'imp-1', '2026-10-18T10:00:00.000Z');
    expect(plan.planned.map(p => [p.shift.date, p.shift.shiftTypeId, p.shift.source, p.include])).toEqual([
      ['2026-11-01', 1, 'import', true], ['2026-11-02', 2, 'import', true]
    ]);
    expect(plan.removals).toEqual([]);
  });

  it('überschreibt früher importierte Schichten, entfernt entfallene und importiert bei manuellen zusätzlich mit Hinweis', () => {
    const existing = [
      { id: 10, date: '2026-11-01', kind: 'shift', source: 'import', importedAt: 'alt', lastChangeBy: 'manual', name: 'Spät', startTime: '', endTime: '', pauseMinutes: 0, isNightStandby: false, notes: '', isSplitShift: false },
      { id: 11, date: '2026-11-03', kind: 'shift', source: 'import', name: 'Früh', startTime: '', endTime: '', pauseMinutes: 0, isNightStandby: false, notes: '', isSplitShift: false },
      { id: 12, date: '2026-11-02', kind: 'shift', source: 'manual', name: 'Eigene', startTime: '', endTime: '', pauseMinutes: 0, isNightStandby: false, notes: '', isSplitShift: false },
      { id: 13, date: '2026-12-01', kind: 'shift', source: 'import', name: 'Anderer Monat', startTime: '', endTime: '', pauseMinutes: 0, isNightStandby: false, notes: '', isSplitShift: false }
    ] as const;
    const plan = planImport(proposals, templates, existing as any, 'imp-2');
    const first = plan.planned[0];
    expect(first.shift).toMatchObject({ id: 10, importedAt: 'alt', shiftTypeId: 1 });
    expect(first.manuallyChanged).toBe(true);
    expect(plan.planned[1]).toMatchObject({ include: true, manualConflicts: [expect.objectContaining({ id: 12 })] });
    expect(plan.removals.map(s => s.id)).toEqual([11]);
  });

  it('behält beim erneuten Import einen abweichenden Ort und markiert übernommene Plan-Zeiten als abweichend', () => {
    const existing = [
      { id: 10, date: '2026-11-01', kind: 'shift', source: 'import', name: 'Früh', location: 'Außenstelle', startTime: '07:00', endTime: '15:30', pauseMinutes: 0, isNightStandby: false, notes: '', isSplitShift: false }
    ] as const;
    const withTimes = resolveShifts([day(sure('F01')), day(sure('S04'))], opts);
    withTimes[1].items[0].overrideTimes = { startTime: '12:00', endTime: '20:00' };
    const plan = planImport(withTimes, templates, existing as any, 'imp-4');
    expect(plan.planned[0].shift).toMatchObject({ id: 10, location: 'Außenstelle' });
    expect(plan.planned[0].shift.customTimes).toBeUndefined();
    expect(plan.planned[1].shift).toMatchObject({ startTime: '12:00', endTime: '20:00', customTimes: true });
  });

  it('ersetzt mit overwriteMonth alle bestehenden Einträge des Monats (inkl. manueller), lässt andere Monate unberührt', () => {
    const existing = [
      { id: 10, date: '2026-11-01', kind: 'shift', source: 'import', name: 'Spät', startTime: '', endTime: '', pauseMinutes: 0, isNightStandby: false, notes: '', isSplitShift: false },
      { id: 12, date: '2026-11-02', kind: 'shift', source: 'manual', name: 'Eigene', startTime: '', endTime: '', pauseMinutes: 0, isNightStandby: false, notes: '', isSplitShift: false },
      { id: 13, date: '2026-12-01', kind: 'shift', source: 'manual', name: 'Anderer Monat', startTime: '', endTime: '', pauseMinutes: 0, isNightStandby: false, notes: '', isSplitShift: false }
    ] as const;
    const plan = planImport(proposals, templates, existing as any, 'imp-3', '2026-10-18T10:00:00.000Z', { overwriteMonth: true });
    expect(plan.removals.map(s => s.id)).toEqual([10, 12]);
    expect(plan.planned).toHaveLength(2);
    expect(plan.planned.every(p => p.include && p.manualConflicts.length === 0 && p.shift.id === undefined)).toBe(true);
  });
});

describe('Uhrzeiten als Prio 1, Kürzel als Prio 2', () => {
  const timedTemplates: ShiftType[] = [
    { ...base, id: 1, order: 0, name: 'Frühdienst', startTime: '07:00', endTime: '15:30', codes: ['F01'] },
    { ...base, id: 2, order: 1, name: 'Spätdienst', startTime: '13:00', endTime: '21:00', codes: ['S04'] },
    {
      ...base, id: 3, order: 2, name: 'Nachtdienst', codes: ['N01 + B11 + F02'],
      startTime: '17:30', endTime: '23:57',
      hasNightStandby: true, nightStandbyStartTime: '23:57', nightStandbyEndTime: '05:57',
      isSplitShift: true, splitStartTime: '05:57', splitEndTime: '07:15'
    },
    { ...base, id: 4, order: 3, name: 'Mitteldienst', startTime: '08:00', endTime: '18:00', codes: ['M01'] }
  ];
  const timedOpts = { templates: timedTemplates, ignoreCodes: [], year: 2026, month: 8 };

  it('ordnen unbekanntes Kürzel (FXX) eindeutig über die Uhrzeiten zu und markieren ?!', () => {
    const [d0] = resolveShifts([day(sure('FXX'), { startTime: '07:00', endTime: '15:30' })], timedOpts);
    expect(d0.items[0]).toMatchObject({
      shiftTypeId: 1,
      status: 'uncertain',
      planStartTime: '07:00',
      planEndTime: '15:30'
    });
    expect(d0.items[0].review).toContain('FXX');
  });

  it('ordnen Nachtdienst-Kombi trotz unbekanntem Folgetag-Kürzel (FXX) über Uhrzeiten zu', () => {
    const r = resolveShifts([
      day(sure('N01'), { standby: { labelled: true, raw: 'B11' }, startTime: '17:30', endTime: '23:57' }),
      day(sure('FXX'), { startTime: '05:57', endTime: '07:15' })
    ], timedOpts);
    expect(r[0].items[0]).toMatchObject({ shiftTypeId: 3, spansNextDay: true, status: 'uncertain' });
    expect(r[1].consumedByPrevious).toBe(true);
  });

  it('bevorzugen bei bekanntem Kürzel mit anderen Zeiten die passende Uhrzeiten-Vorlage (Prio 1)', () => {
    // F01 hat ausnahmsweise 08:00–18:00 → passt zu Mitteldienst (id 4)
    const [d0] = resolveShifts([day(sure('F01'), { startTime: '08:00', endTime: '18:00' })], timedOpts);
    expect(d0.items[0]).toMatchObject({ shiftTypeId: 4, status: 'uncertain', planStartTime: '08:00', planEndTime: '18:00' });
    expect(d0.items[0].review).toContain('08:00–18:00');
  });

  it('fallen auf das Kürzel zurück und zeigen ?! bei abweichenden Ausnahme-Zeiten ohne eigene Vorlage', () => {
    // F01 mit 08:00–16:00 (keine Vorlage hat 08:00–16:00)
    const [d0] = resolveShifts([day(sure('F01'), { startTime: '08:00', endTime: '16:00' })], timedOpts);
    expect(d0.items[0]).toMatchObject({ shiftTypeId: 1, status: 'uncertain', planStartTime: '08:00', planEndTime: '16:00' });
    expect(d0.items[0].review).toContain('08:00–16:00');

    // Plan-Zeiten übernehmen überschreibt Start/Ende und berechnet Pause neu
    d0.items[0].overrideTimes = { startTime: '08:00', endTime: '16:00' };
    d0.items[0].status = 'ok';
    d0.items[0].review = undefined;
    const plan = planImport([d0], timedTemplates, [], 'imp-override');
    expect(plan.planned[0].shift).toMatchObject({ startTime: '08:00', endTime: '16:00', pauseMinutes: 30 });
  });

  it('nutzen das Kürzel als Tie-Breaker, wenn zwei Vorlagen dieselben Uhrzeiten haben', () => {
    const dupTemplates: ShiftType[] = [
      { ...base, id: 1, order: 0, name: 'Früh Station', startTime: '07:00', endTime: '15:30', codes: ['F01'] },
      { ...base, id: 2, order: 1, name: 'Früh Büro', startTime: '07:00', endTime: '15:30', codes: ['F09'] }
    ];
    const [d0] = resolveShifts([day(sure('F09'), { startTime: '07:00', endTime: '15:30' })], { ...timedOpts, templates: dupTemplates });
    expect(d0.items[0]).toMatchObject({ shiftTypeId: 2, status: 'ok' });
  });

  it('übernehmen Schichten und Nachtdienste ohne ?! direkt als ok, wenn gar keine Kürzel gepflegt sind und die Uhrzeit eindeutig passt', () => {
    const noCodeTemplates: ShiftType[] = [
      { ...base, id: 1, order: 0, name: 'Frühdienst', startTime: '07:00', endTime: '15:30' },
      {
        ...base, id: 3, order: 1, name: 'Nachtdienst',
        startTime: '17:30', endTime: '23:57',
        hasNightStandby: true, nightStandbyStartTime: '23:57', nightStandbyEndTime: '05:57',
        isSplitShift: true, splitStartTime: '05:57', splitEndTime: '07:15'
      }
    ];
    const r = resolveShifts([
      day(sure('F01'), { startTime: '07:00', endTime: '15:30' }),
      day(sure('N01'), { standby: { labelled: true, raw: 'B11' }, startTime: '17:30', endTime: '23:57' }),
      day(sure('F02'), { startTime: '05:57', endTime: '07:15' })
    ], { ...timedOpts, templates: noCodeTemplates });
    expect(r[0].items[0]).toMatchObject({ shiftTypeId: 1, status: 'ok' });
    expect(r[0].items[0].review).toBeUndefined();
    expect(r[1].items[0]).toMatchObject({ shiftTypeId: 3, spansNextDay: true, status: 'ok' });
    expect(r[1].items[0].review).toBeUndefined();
    expect(r[2].consumedByPrevious).toBe(true);
  });

  it('wenden kurze Basis-Kürzel wie F auch auf F01/F02 (und bei passender Zeit FXX) an, ohne FB falsch zuzuordnen', () => {
    const shortTemplates: ShiftType[] = [
      { ...base, id: 1, order: 0, name: 'Frühdienst', startTime: '07:00', endTime: '15:30', codes: ['F'] },
      {
        ...base, id: 3, order: 1, name: 'Nachtdienst', codes: ['N + B11 + F'],
        startTime: '17:30', endTime: '23:57',
        hasNightStandby: true, nightStandbyStartTime: '23:57', nightStandbyEndTime: '05:57',
        isSplitShift: true, splitStartTime: '05:57', splitEndTime: '07:15'
      }
    ];
    const r = resolveShifts([
      day(sure('F01')), // ohne Uhrzeiten: F + Ziffern passt
      day(sure('FXX'), { startTime: '07:00', endTime: '15:30' }), // mit passender Uhrzeit: F + XX passt als ok
      day(sure('FB')), // ohne Uhrzeiten und ohne eigene Vorlage FB: darf NICHT als Frühdienst F landen
      day(sure('N01'), { standby: { labelled: true, raw: 'B11' }, startTime: '17:30', endTime: '23:57' }),
      day(sure('FXX'), { startTime: '05:57', endTime: '07:15' })
    ], { ...timedOpts, templates: shortTemplates });
    expect(r[0].items[0]).toMatchObject({ shiftTypeId: 1, status: 'ok' });
    expect(r[1].items[0]).toMatchObject({ shiftTypeId: 1, status: 'ok' });
    expect(r[2].items[0]).toMatchObject({ code: 'FB', status: 'unknown' });
    expect(r[3].items[0]).toMatchObject({ shiftTypeId: 3, spansNextDay: true, status: 'ok' });
    expect(r[4].consumedByPrevious).toBe(true);
  });

  it('gleichen 23:57/05:57 im Plan per ±5-Minuten-Toleranz mit 00:00/06:00 in der Nachtdienst-Vorlage ab (auch ohne Kürzel und mit N + B + F)', () => {
    const realTemplatesNoCodes: ShiftType[] = [
      { ...base, id: 2, order: 0, name: 'mittel', startTime: '10:00', endTime: '18:00' },
      { ...base, id: 6, order: 1, name: 'tag we', startTime: '08:00', endTime: '18:00' },
      {
        ...base, id: 4, order: 2, name: 'nacht',
        startTime: '17:30', endTime: '00:00',
        hasNightStandby: true, nightStandbyStartTime: '00:00', nightStandbyEndTime: '06:00',
        isSplitShift: true, splitStartTime: '06:00', splitEndTime: '07:15'
      }
    ];
    const r1 = resolveShifts([
      day(sure('N01'), { standby: { labelled: true, raw: 'B11' }, startTime: '17:30', endTime: '23:57' }),
      day(sure('F02'), { startTime: '05:57', endTime: '07:15' }),
      day(sure('M01'), { startTime: '08:00', endTime: '18:00' })
    ], { ...timedOpts, templates: realTemplatesNoCodes });
    expect(r1[0].items[0]).toMatchObject({ shiftTypeId: 4, spansNextDay: true, status: 'ok' });
    expect(r1[1].consumedByPrevious).toBe(true);
    expect(r1[2].items[0]).toMatchObject({ shiftTypeId: 6, status: 'ok' });

    // Mit Kurzkürzeln: mittel hat "M", tag we hat keins, nacht hat "N + B + F"
    const realTemplatesShort = realTemplatesNoCodes.map(t =>
      t.id === 2 ? { ...t, codes: ['M'] } : t.id === 4 ? { ...t, codes: ['N + B + F'] } : t
    );
    const r2 = resolveShifts([
      day(sure('N01'), { standby: { labelled: true, raw: 'B11' }, startTime: '17:30', endTime: '23:57' }),
      day(sure('F02'), { startTime: '05:57', endTime: '07:15' }),
      day(sure('M01'), { startTime: '08:00', endTime: '18:00' })
    ], { ...timedOpts, templates: realTemplatesShort });
    expect(r2[0].items[0]).toMatchObject({ shiftTypeId: 4, spansNextDay: true, status: 'ok' });
    expect(r2[1].consumedByPrevious).toBe(true);
    // tag we passt exakt auf 08:00–18:00; grobes Gruppen-Kürzel "M" auf mittel löst kein Fehl-?! aus
    expect(r2[2].items[0]).toMatchObject({ shiftTypeId: 6, status: 'ok' });
  });

  it('erkennt Nachtdienst am Monatsletzten (ohne Folgetag im selben Monat) mit und ohne Uhrzeiten', () => {
    const nachtShort: ShiftType = {
      ...base, id: 4, order: 4, name: 'Nacht',
      startTime: '17:30', endTime: '00:00',
      hasNightStandby: true, nightStandbyStartTime: '00:00', nightStandbyEndTime: '06:00',
      isSplitShift: true, splitStartTime: '06:00', splitEndTime: '07:15',
      codes: ['N + B + F']
    };
    // Mit Uhrzeiten am Monatsletzten → direkt ok ohne ?!
    const withTimes = resolveShifts(
      [day(sure('N01'), { standby: { labelled: true, raw: 'B11' }, startTime: '17:30', endTime: '23:57' })],
      { ...timedOpts, templates: [nachtShort] }
    );
    expect(withTimes[0].items[0]).toMatchObject({ shiftTypeId: 4, spansNextDay: true, status: 'ok' });

    // Ohne Uhrzeiten am Monatsletzten → Vorschlag mit Hinweis auf Monatsende statt unknown
    const withoutTimes = resolveShifts(
      [day(sure('N01'), { standby: { labelled: true, raw: 'B11' } })],
      { ...timedOpts, templates: [nachtShort] }
    );
    expect(withoutTimes[0].items[0]).toMatchObject({ shiftTypeId: 4, spansNextDay: true, status: 'uncertain' });
    expect(withoutTimes[0].items[0].review).toContain('Monatsende');
  });

  it('erkennt am 1. des Monats den Folgetag (F02, 05:57–07:15) eines Nachtdienstes aus dem Vormonat', () => {
    const templatesWithShort = [
      { ...base, id: 1, order: 1, name: 'früh', startTime: '07:00', endTime: '15:30', codes: ['F'] },
      {
        ...base, id: 4, order: 4, name: 'nacht',
        startTime: '17:30', endTime: '00:00',
        hasNightStandby: true, nightStandbyStartTime: '00:00', nightStandbyEndTime: '06:00',
        isSplitShift: true, splitStartTime: '06:00', splitEndTime: '07:15',
        codes: ['N + B + F']
      }
    ];
    const r = resolveShifts(
      [
        day(sure('F02'), { startTime: '05:57', endTime: '07:15' }),
        day(sure('F01'), { startTime: '07:00', endTime: '15:30' })
      ],
      { ...timedOpts, templates: templatesWithShort }
    );
    expect(r[0].consumedByPrevious).toBe(true);
    expect(r[0].items).toEqual([]);
    expect(r[1].items[0]).toMatchObject({ shiftTypeId: 1, status: 'ok' });
  });
});

describe('Umgang mit unbekannten Kürzeln', () => {
  const read = () => resolveShifts([day(sure('Q7')), day(sure('F01')), day(sure('Q7')), day(sure('S04'))], opts);

  it('übersprungene Einträge werden nicht übernommen', () => {
    const r = read();
    r[0].items[0].status = 'skipped';
    const plan = planImport(r, templates, [], 'import-1');
    expect(plan.planned.map(p => p.shift.date)).toEqual(['2026-11-02', '2026-11-04']);
  });

  it('„immer ignorieren“ entfernt das Kürzel an allen Tagen, bestätigte Einträge bleiben', () => {
    const r = read();
    expect(r[0].items[0].status).toBe('unknown');
    expect(ignoreCodeIn(r, 'q7')).toBe(2);
    expect(r.map(d => d.items.length)).toEqual([0, 1, 0, 1]);
  });

  it('ordnet unbekannte Kürzel nach dem Anlegen einer passenden Vorlage zu', () => {
    const r = read();
    const withNew = [...templates, { ...base, id: 9, order: 9, name: 'Teamtag', codes: ['Q7'] }];
    expect(rematchUnknown(r, withNew)).toBe(2);
    expect(r[2].items[0]).toMatchObject({ shiftTypeId: 9, status: 'ok', kind: 'duty' });
    expect(rematchUnknown(r, withNew)).toBe(0);
  });

  it('rematchUnknown nutzt auch kurze Basis-Kürzel und eindeutige Uhrzeiten neuer Vorlagen', () => {
    const r = resolveShifts([
      day(sure('D03'), { startTime: '08:00', endTime: '12:00' }),
      day(sure('D05'), { startTime: '08:00', endTime: '12:00' })
    ], opts);
    expect(r[0].items[0].status).toBe('unknown');
    expect(r[1].items[0].status).toBe('unknown');

    // Neue Vorlage ohne Kürzel, nur mit passenden Uhrzeiten
    const withTimeOnly = [...templates, { ...base, id: 10, order: 10, name: 'Kurztag', startTime: '08:00', endTime: '12:00', codes: [] }];
    expect(rematchUnknown(r, withTimeOnly)).toBe(2);
    expect(r[0].items[0]).toMatchObject({ shiftTypeId: 10, status: 'ok' });
    expect(r[1].items[0]).toMatchObject({ shiftTypeId: 10, status: 'ok' });

    // Neue Vorlage mit kurzem Basis-Kürzel ohne Uhrzeiten
    const rShort = resolveShifts([day(sure('Q07')), day(sure('Q08'))], opts);
    const withShort = [...templates, { ...base, id: 11, order: 11, name: 'Q-Dienst', codes: ['Q'] }];
    expect(rematchUnknown(rShort, withShort)).toBe(2);
    expect(rShort[1].items[0]).toMatchObject({ shiftTypeId: 11, status: 'ok' });
  });
});
