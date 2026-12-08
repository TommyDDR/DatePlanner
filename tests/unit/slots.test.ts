import { describe, expect, it } from 'vitest';
import {
  endOf,
  formatChoiceLong,
  formatChoiceShort,
  formatClock,
  formatDuration,
  formatSlot,
  isRealParisTime,
  isSlotPast,
  parisClock,
  parseChoiceKey,
  parseClock,
  parseDuration,
  parseSlotSpec,
  slotKey,
  slotSpec,
} from '@/lib/slots';

/** Horaires : clés, saisie, écriture, horloge de Paris (spécification 003). */

describe('clés de proposition', () => {
  it('écrit la clé d’un horaire sur deux chiffres', () => {
    expect(slotKey('2026-12-12', 960)).toBe('2026-12-12T16:00');
    expect(slotKey('2026-12-12', 545)).toBe('2026-12-12T09:05');
    expect(slotKey('2026-12-12', 0)).toBe('2026-12-12T00:00');
  });

  it('lit un jour entier et un horaire', () => {
    expect(parseChoiceKey('2026-12-11')).toEqual({ day: '2026-12-11', minute: null });
    expect(parseChoiceKey('2026-12-12T16:00')).toEqual({ day: '2026-12-12', minute: 960 });
  });

  it.each(['2026-12-12T24:00', '2026-12-12T9:00', '2026-12-12T16:60', '2026-02-30T10:00', '2026-02-30', 'abc', ''])(
    'refuse la clé mal formée « %s »',
    (key) => {
      expect(parseChoiceKey(key)).toBeNull();
    },
  );

  it('lit un horaire envoyé par le créateur, avec ou sans durée', () => {
    expect(parseSlotSpec('2026-12-12T16:00/120')).toEqual({ day: '2026-12-12', minute: 960, duration: 120 });
    expect(parseSlotSpec('2026-12-12T16:00')).toEqual({ day: '2026-12-12', minute: 960, duration: null });
    expect(parseSlotSpec('2026-12-12T16:00/5')?.duration).toBe(5);
    expect(parseSlotSpec('2026-12-12T16:00/1440')?.duration).toBe(1440);
  });

  it.each(['2026-12-12T16:00/4', '2026-12-12T16:00/1441', '2026-12-12', '2026-12-12T16:00/', '2026-12-12T16:00/abc'])(
    'refuse l’horaire mal formé « %s »',
    (spec) => {
      expect(parseSlotSpec(spec)).toBeNull();
    },
  );

  it('écrit un horaire comme il se relit', () => {
    expect(slotSpec('2026-12-12', { minute: 960, duration: 120 })).toBe('2026-12-12T16:00/120');
    expect(slotSpec('2026-12-12', { minute: 960, duration: null })).toBe('2026-12-12T16:00');
  });

  it('trie des clés dans l’ordre du temps', () => {
    const keys = ['2026-12-12T16:00', '2026-12-11', '2026-12-12T09:30', '2026-12-13', '2026-12-11T19:00'];
    expect([...keys].sort()).toEqual([
      '2026-12-11',
      '2026-12-11T19:00',
      '2026-12-12T09:30',
      '2026-12-12T16:00',
      '2026-12-13',
    ]);
  });
});

describe('écriture d’une heure (FR-030, FR-033)', () => {
  it('écrit l’heure à la française, sur 24 heures', () => {
    expect(formatClock(1140)).toBe('19 h');
    expect(formatClock(1170)).toBe('19 h 30');
    expect(formatClock(545)).toBe('9 h 05');
    expect(formatClock(0)).toBe('0 h');
  });

  it('calcule la fin : début + durée', () => {
    expect(endOf({ minute: 1140, duration: null })).toBeNull();
    expect(endOf({ minute: 1140, duration: 180 })).toEqual({ minute: 1320, nextDay: false });
    expect(endOf({ minute: 1320, duration: 240 })).toEqual({ minute: 120, nextDay: true });
    expect(endOf({ minute: 1380, duration: 60 })).toEqual({ minute: 0, nextDay: true });
  });

  it('écrit un horaire avec sa fin, lendemain compris', () => {
    expect(formatSlot({ minute: 1140, duration: null })).toBe('19 h');
    expect(formatSlot({ minute: 1140, duration: 180 })).toBe('19 h - 22 h');
    expect(formatSlot({ minute: 1170, duration: 90 })).toBe('19 h 30 - 21 h');
    expect(formatSlot({ minute: 1320, duration: 240 })).toBe('22 h - 2 h le lendemain');
    expect(formatSlot({ minute: 0, duration: 1440 })).toBe('0 h - 0 h le lendemain');
  });

  it('écrit une durée', () => {
    expect(formatDuration(30)).toBe('30 min');
    expect(formatDuration(60)).toBe('1 h');
    expect(formatDuration(90)).toBe('1 h 30');
    expect(formatDuration(240)).toBe('4 h');
  });

  it('écrit une proposition en forme longue et en forme courte', () => {
    expect(formatChoiceLong('2026-12-12')).toBe('samedi 12 décembre 2026');
    expect(formatChoiceLong('2026-12-12T16:00')).toBe('samedi 12 décembre 2026 à 16 h');
    expect(formatChoiceLong('2026-12-12T16:00', 120)).toBe('samedi 12 décembre 2026 de 16 h à 18 h');
    expect(formatChoiceLong('2026-12-12T22:00', 240)).toBe('samedi 12 décembre 2026 de 22 h à 2 h le lendemain');
    expect(formatChoiceShort('2026-12-12')).toBe('sam. 12 déc.');
    expect(formatChoiceShort('2026-12-12T16:00', 120)).toBe('sam. 12 déc. · 16 h - 18 h');
    expect(formatChoiceShort('2026-12-12T16:00')).toBe('sam. 12 déc. · 16 h');
  });
});

describe('parseClock (FR-035)', () => {
  it.each([
    ['19', 1140],
    ['19h', 1140],
    ['19 h', 1140],
    ['19H', 1140],
    ['19:00', 1140],
    ['1900', 1140],
    [' 19 ', 1140],
    ['19:30', 1170],
    ['19h30', 1170],
    ['19 h 30', 1170],
    ['19.30', 1170],
    ['1930', 1170],
    ['930', 570],
    ['9h30', 570],
    ['0', 0],
    ['23h59', 1439],
  ])('comprend « %s »', (raw, minute) => {
    expect(parseClock(raw)).toEqual({ ok: true, value: minute });
  });

  it.each(['', 'abc', '19h3x', '19h3', 'dix-neuf', '19h30m'])('ne comprend pas « %s »', (raw) => {
    expect(parseClock(raw)).toEqual({ ok: false, error: 'invalid_clock' });
  });

  it.each(['25h', '19h75', '2460', '24'])('refuse l’heure qui n’existe pas « %s »', (raw) => {
    expect(parseClock(raw)).toEqual({ ok: false, error: 'clock_out_of_range' });
  });
});

describe('parseDuration (FR-034, FR-035)', () => {
  it.each([
    ['2h30', 150],
    ['2 h 30', 150],
    ['150', 150],
    ['150 min', 150],
    ['45 min', 45],
    ['45', 45],
    ['2h', 120],
    ['2 h', 120],
    ['1h30', 90],
    ['5', 5],
    ['1440', 1440],
    ['24h', 1440],
  ])('comprend « %s »', (raw, minutes) => {
    expect(parseDuration(raw)).toEqual({ ok: true, value: minutes });
  });

  it.each(['', 'abc', '4', '25h', '1441', '0', '2h30x'])('refuse « %s »', (raw) => {
    expect(parseDuration(raw)).toEqual({ ok: false, error: 'invalid_duration' });
  });
});

describe('horloge de Paris (FR-013)', () => {
  it('lit l’heure murale, hiver comme été', () => {
    expect(parisClock(new Date('2026-12-07T14:05:00Z'))).toEqual({ day: '2026-12-07', minute: 905 });
    expect(parisClock(new Date('2026-07-01T22:30:00Z'))).toEqual({ day: '2026-07-02', minute: 30 });
    expect(parisClock(new Date('2026-12-07T23:00:00Z'))).toEqual({ day: '2026-12-08', minute: 0 });
  });

  it('juge un horaire passé à la minute', () => {
    const clock = { day: '2026-12-07', minute: 900 };
    expect(isSlotPast('2026-12-07', 600, clock)).toBe(true);
    expect(isSlotPast('2026-12-07', 900, clock)).toBe(true);
    expect(isSlotPast('2026-12-07', 901, clock)).toBe(false);
    expect(isSlotPast('2026-12-06', 1439, clock)).toBe(true);
    expect(isSlotPast('2026-12-08', 0, clock)).toBe(false);
    expect(isSlotPast('2026-12-07', 600, { day: '2026-12-07', minute: 599 })).toBe(false);
  });

  it('refuse l’heure qui n’existe pas la nuit du passage à l’heure d’été', () => {
    expect(isRealParisTime('2026-03-29', 150)).toBe(false);
    expect(isRealParisTime('2026-03-29', 120)).toBe(false);
    expect(isRealParisTime('2026-03-29', 179)).toBe(false);
    expect(isRealParisTime('2026-03-29', 119)).toBe(true);
    expect(isRealParisTime('2026-03-29', 180)).toBe(true);
  });

  it('accepte l’heure qui existe deux fois, et toute heure d’un jour ordinaire', () => {
    expect(isRealParisTime('2026-10-25', 150)).toBe(true);
    expect(isRealParisTime('2026-12-12', 0)).toBe(true);
    expect(isRealParisTime('2026-12-12', 150)).toBe(true);
    expect(isRealParisTime('2026-12-12', 1439)).toBe(true);
    expect(isRealParisTime('2026-07-14', 720)).toBe(true);
  });
});
