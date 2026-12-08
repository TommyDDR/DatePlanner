import { describe, expect, it } from 'vitest';
import {
  addSlot,
  applyToAll,
  countSlots,
  draftFromSpecs,
  EMPTY_SLOTS,
  keepDays,
  removeSlot,
  setDuration,
  slotChanges,
  slotSpecs,
  type SlotsDraft,
} from '@/lib/slots-draft';

/** Le brouillon de l'éditeur d'horaires (spécification 003, FR-001, FR-004, FR-007). */

const FRIDAY = '2026-12-11';
const SATURDAY = '2026-12-12';
const SUNDAY = '2026-12-13';
const CLOCK = { day: '2026-12-01', minute: 600 };

const slot = (minute: number, duration: number | null = null) => ({ minute, duration });

function add(draft: SlotsDraft, day: string, minute: number, duration: number | null = null): SlotsDraft {
  const result = addSlot(draft, day, slot(minute, duration));
  if (!result.ok) throw new Error(result.error);
  return result.draft;
}

describe('addSlot', () => {
  it('range les horaires d’un jour par heure de début, quel que soit l’ordre de saisie', () => {
    const draft = add(add(EMPTY_SLOTS, SATURDAY, 960), SATURDAY, 600);
    expect(draft[SATURDAY]!.map((s) => s.minute)).toEqual([600, 960]);
  });

  it('refuse deux fois la même heure de début, quelle que soit la durée', () => {
    const draft = add(EMPTY_SLOTS, SATURDAY, 600);
    expect(addSlot(draft, SATURDAY, slot(600, 120))).toEqual({ ok: false, error: 'duplicate_slot' });
    // La même heure un autre jour n'est pas un doublon.
    expect(addSlot(draft, FRIDAY, slot(600)).ok).toBe(true);
  });

  it('refuse un neuvième horaire sur un jour', () => {
    let draft: SlotsDraft = EMPTY_SLOTS;
    for (let hour = 8; hour < 16; hour += 1) draft = add(draft, SATURDAY, hour * 60);
    expect(draft[SATURDAY]).toHaveLength(8);
    expect(addSlot(draft, SATURDAY, slot(1200))).toEqual({ ok: false, error: 'too_many_slots' });
  });

  it('ne touche pas au brouillon d’origine', () => {
    const before = add(EMPTY_SLOTS, SATURDAY, 600);
    add(before, SATURDAY, 960);
    expect(before[SATURDAY]).toHaveLength(1);
  });
});

describe('removeSlot et setDuration', () => {
  it('retire un horaire ; le dernier retiré, le jour redevient un jour entier', () => {
    const draft = add(add(EMPTY_SLOTS, SATURDAY, 600), SATURDAY, 960);
    const one = removeSlot(draft, SATURDAY, 600);
    expect(one[SATURDAY]!.map((s) => s.minute)).toEqual([960]);
    expect(removeSlot(one, SATURDAY, 960)).toEqual({});
  });

  it('change ou retire une durée sans toucher à l’heure de début', () => {
    const draft = add(EMPTY_SLOTS, SATURDAY, 960, 120);
    expect(setDuration(draft, SATURDAY, 960, 180)[SATURDAY]).toEqual([slot(960, 180)]);
    expect(setDuration(draft, SATURDAY, 960, null)[SATURDAY]).toEqual([slot(960)]);
  });
});

describe('keepDays', () => {
  it('retire les horaires d’un jour qui n’est plus choisi', () => {
    const draft = add(add(EMPTY_SLOTS, FRIDAY, 1140), SATURDAY, 600);
    expect(keepDays(draft, [SATURDAY, SUNDAY])).toEqual({ [SATURDAY]: [slot(600)] });
  });

  it('rend le même brouillon quand rien ne change', () => {
    const draft = add(EMPTY_SLOTS, FRIDAY, 1140);
    expect(keepDays(draft, [FRIDAY, SATURDAY])).toBe(draft);
  });
});

describe('slotSpecs et countSlots', () => {
  it('écrit chaque horaire dans l’ordre du temps, durée comprise', () => {
    const draft = add(add(add(EMPTY_SLOTS, SATURDAY, 960, 120), FRIDAY, 1140), SATURDAY, 600);
    expect(slotSpecs(draft)).toEqual(['2026-12-11T19:00', '2026-12-12T10:00', '2026-12-12T16:00/120']);
    expect(countSlots(draft)).toBe(3);
  });

  it('ne dit rien d’un jour entier', () => {
    expect(slotSpecs(EMPTY_SLOTS)).toEqual([]);
    expect(countSlots(EMPTY_SLOTS)).toBe(0);
  });

  it('se relit depuis ce qu’il a écrit, en ignorant une écriture mal formée', () => {
    const draft = add(add(EMPTY_SLOTS, SATURDAY, 960, 120), FRIDAY, 1140);
    expect(draftFromSpecs([...slotSpecs(draft), 'n’importe quoi'])).toEqual(draft);
  });
});

describe('applyToAll (FR-007)', () => {
  const days = [FRIDAY, SATURDAY, SUNDAY];

  it('pose les horaires d’un jour sur tous les autres, durée comprise', () => {
    const { draft, applied, skipped } = applyToAll(add(EMPTY_SLOTS, FRIDAY, 1140, 120), FRIDAY, days, CLOCK);
    expect(draft[SATURDAY]).toEqual([slot(1140, 120)]);
    expect(draft[SUNDAY]).toEqual([slot(1140, 120)]);
    expect(applied).toBe(2);
    expect(skipped).toEqual([]);
  });

  it('n’écrase rien : un jour garde ses horaires, et sa durée pour une même heure de début', () => {
    const start = add(add(add(EMPTY_SLOTS, FRIDAY, 1140, 120), SATURDAY, 600), SUNDAY, 1140, 60);
    const { draft, applied } = applyToAll(start, FRIDAY, days, CLOCK);
    expect(draft[SATURDAY]).toEqual([slot(600), slot(1140, 120)]);
    expect(draft[SUNDAY]).toEqual([slot(1140, 60)]);
    // Dimanche portait déjà 19 h : il n'a rien reçu.
    expect(applied).toBe(1);
  });

  it('ne pose pas un neuvième horaire, et nomme le jour qui n’a pas tout reçu', () => {
    let start = add(EMPTY_SLOTS, FRIDAY, 1140);
    for (let hour = 8; hour < 16; hour += 1) start = add(start, SATURDAY, hour * 60);
    const { draft, skipped } = applyToAll(start, FRIDAY, days, CLOCK);
    expect(draft[SATURDAY]).toHaveLength(8);
    expect(skipped).toEqual([SATURDAY]);
  });

  it('ne pose pas un horaire déjà passé sur un jour', () => {
    const today = { day: SATURDAY, minute: 720 };
    const start = add(add(EMPTY_SLOTS, SUNDAY, 600), SUNDAY, 960);
    const { draft } = applyToAll(start, SUNDAY, [SATURDAY, SUNDAY], today);
    // À midi, 10 h est passé ce samedi ; 16 h ne l'est pas.
    expect(draft[SATURDAY]).toEqual([slot(960)]);
  });
});

describe('slotChanges', () => {
  const saved = { [SATURDAY]: [slot(600), slot(960, 120)] };

  it('ne dit rien quand le brouillon est l’enregistré', () => {
    expect(slotChanges(saved, saved)).toEqual({ add: [], remove: [], durations: [] });
  });

  it('sépare les ajouts, les retraits et les durées changées', () => {
    const draft = add(setDuration(removeSlot(saved, SATURDAY, 600), SATURDAY, 960, 180), SATURDAY, 840);
    expect(slotChanges(saved, add(draft, FRIDAY, 1140, 60))).toEqual({
      add: ['2026-12-11T19:00/60', '2026-12-12T14:00'],
      remove: ['2026-12-12T10:00'],
      durations: ['2026-12-12T16:00/180'],
    });
  });

  it('écrit sans durée l’horaire à qui on la retire', () => {
    expect(slotChanges(saved, setDuration(saved, SATURDAY, 960, null)).durations).toEqual(['2026-12-12T16:00']);
  });

  it('retire tous les horaires d’un jour rendu entier', () => {
    expect(slotChanges(saved, EMPTY_SLOTS).remove).toEqual(['2026-12-12T10:00', '2026-12-12T16:00']);
  });
});
