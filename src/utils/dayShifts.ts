/**
 * Schichten, die einen Kalendertag betreffen: die an diesem Tag eingetragenen und
 * die vom Vortag, die über Mitternacht in diesen Tag hineinreichen (z. B. Nachtschichten).
 */
import { getPreviousDayISO } from './timeUtils';

export interface DayShiftEntry<T> {
  shift: T;
  /** true, wenn die Schicht am Vortag eingetragen ist und nur in diesen Tag hineinreicht */
  fromPreviousDay: boolean;
}

export function shiftsForDay<T extends { date: string; startTime: string }>(
  shifts: readonly T[],
  date: string,
  reachesNextDay: (shift: T) => boolean
): DayShiftEntry<T>[] {
  const byStart = (a: T, b: T) => a.startTime.localeCompare(b.startTime);
  const previousDate = getPreviousDayISO(date);
  const carried = shifts.filter(s => s.date === previousDate && reachesNextDay(s)).sort(byStart);
  const own = shifts.filter(s => s.date === date).sort(byStart);
  // Fortsetzungen vom Vortag zuerst, sie liegen zeitlich am Tagesanfang
  return [
    ...carried.map(shift => ({ shift, fromPreviousDay: true })),
    ...own.map(shift => ({ shift, fromPreviousDay: false }))
  ];
}
