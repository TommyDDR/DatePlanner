import { POLL_LIMITS } from '@/config/limits';
import type { Day } from '@/lib/paris-day';
import { isSlotPast, parseSlotSpec, slotKey, slotSpec, type ParisClock, type Slot, type SlotsOfPoll } from '@/lib/slots';

/**
 * Les horaires d'un sondage tels que le créateur les saisit - module PUR
 * (spécification 003, FR-001, FR-004, FR-007).
 *
 * Le brouillon dit, pour chaque jour qui en a, ses horaires triés par heure de
 * début ; un jour absent est un jour entier. Chaque fonction rend un nouveau
 * brouillon : l'éditeur n'en tient qu'un, qu'il remplace.
 *
 * À la création, le brouillon part tel quel avec le formulaire (`slotSpecs`).
 * Sur un sondage déjà partagé, c'est son ÉCART avec les horaires enregistrés
 * qui part (`slotChanges`) : ceux à ajouter, ceux à retirer, ceux dont la
 * durée change.
 */

export type SlotsDraft = SlotsOfPoll;

export const EMPTY_SLOTS: SlotsDraft = {};

export type DraftError = 'duplicate_slot' | 'too_many_slots';

export type DraftResult = { ok: true; draft: SlotsDraft } | { ok: false; error: DraftError };

function withDay(draft: SlotsDraft, day: Day, slots: readonly Slot[]): SlotsDraft {
  const next: Record<Day, readonly Slot[]> = { ...draft };
  if (slots.length === 0) delete next[day];
  else next[day] = [...slots].sort((a, b) => a.minute - b.minute);
  return next;
}

/**
 * Ajoute un horaire à un jour. L'heure de début fait l'identité de l'horaire :
 * la même, deux fois le même jour, est un doublon quelle que soit la durée.
 */
export function addSlot(draft: SlotsDraft, day: Day, slot: Slot): DraftResult {
  const ofDay = draft[day] ?? [];
  if (ofDay.some((other) => other.minute === slot.minute)) return { ok: false, error: 'duplicate_slot' };
  if (ofDay.length >= POLL_LIMITS.maxSlotsPerDay) return { ok: false, error: 'too_many_slots' };
  return { ok: true, draft: withDay(draft, day, [...ofDay, slot]) };
}

/** Retire un horaire ; le dernier retiré, le jour redevient un jour entier. */
export function removeSlot(draft: SlotsDraft, day: Day, minute: number): SlotsDraft {
  return withDay(
    draft,
    day,
    (draft[day] ?? []).filter((slot) => slot.minute !== minute),
  );
}

/** Change la durée d'un horaire, ou la lui retire (`null`). Son heure de début ne change pas. */
export function setDuration(draft: SlotsDraft, day: Day, minute: number, duration: number | null): SlotsDraft {
  return withDay(
    draft,
    day,
    (draft[day] ?? []).map((slot) => (slot.minute === minute ? { ...slot, duration } : slot)),
  );
}

/**
 * Ne garde que les horaires des jours encore choisis : un jour retiré du
 * calendrier emporte les siens. Rend le MÊME brouillon quand rien ne change.
 */
export function keepDays(draft: SlotsDraft, days: readonly Day[]): SlotsDraft {
  const kept = new Set(days);
  const gone = Object.keys(draft).filter((day) => !kept.has(day));
  if (gone.length === 0) return draft;
  const next: Record<Day, readonly Slot[]> = { ...draft };
  for (const day of gone) delete next[day];
  return next;
}

/** Le nombre d'horaires du brouillon, tous jours confondus. */
export function countSlots(draft: SlotsDraft): number {
  return Object.values(draft).reduce((sum, slots) => sum + slots.length, 0);
}

/** Chaque horaire tel qu'il part avec le formulaire, dans l'ordre du temps. */
export function slotSpecs(draft: SlotsDraft): string[] {
  return Object.keys(draft)
    .sort()
    .flatMap((day) => (draft[day] ?? []).map((slot) => slotSpec(day, slot)));
}

/** Le brouillon que dessinent des horaires renvoyés par le serveur après un refus. */
export function draftFromSpecs(specs: readonly string[]): SlotsDraft {
  let draft: SlotsDraft = EMPTY_SLOTS;
  for (const spec of specs) {
    const parsed = parseSlotSpec(spec);
    if (!parsed) continue;
    const added = addSlot(draft, parsed.day, { minute: parsed.minute, duration: parsed.duration });
    if (added.ok) draft = added.draft;
  }
  return draft;
}

/**
 * Applique les horaires d'un jour à tous les autres (FR-007). Rien n'est
 * écrasé : un jour qui porte déjà la même heure de début garde son horaire, et
 * sa durée. Un horaire n'est pas posé sur un jour où il serait déjà passé, ni
 * en surnombre : `skipped` nomme les jours qui n'ont pas tout reçu. `applied`
 * compte ceux qui ont reçu au moins un horaire.
 */
export function applyToAll(
  draft: SlotsDraft,
  sourceDay: Day,
  days: readonly Day[],
  clock: ParisClock,
): { draft: SlotsDraft; applied: number; skipped: Day[] } {
  const source = draft[sourceDay] ?? [];
  let next = draft;
  let applied = 0;
  const skipped: Day[] = [];
  for (const day of days) {
    if (day === sourceDay) continue;
    let received = false;
    let missed = false;
    for (const slot of source) {
      if (isSlotPast(day, slot.minute, clock)) continue;
      const added = addSlot(next, day, slot);
      if (added.ok) {
        next = added.draft;
        received = true;
      } else if (added.error === 'too_many_slots') missed = true;
    }
    if (received) applied += 1;
    if (missed) skipped.push(day);
  }
  return { draft: next, applied, skipped };
}

/**
 * L'écart entre les horaires enregistrés et le brouillon : ce que le créateur
 * envoie d'un sondage déjà partagé. `durations` porte l'horaire avec sa
 * nouvelle durée - sans durée, elle lui est retirée.
 */
export function slotChanges(
  saved: SlotsOfPoll,
  draft: SlotsDraft,
): { add: string[]; remove: string[]; durations: string[] } {
  const add: string[] = [];
  const remove: string[] = [];
  const durations: string[] = [];
  for (const day of [...new Set([...Object.keys(saved), ...Object.keys(draft)])].sort()) {
    const before = saved[day] ?? [];
    const after = draft[day] ?? [];
    for (const slot of after) {
      const known = before.find((other) => other.minute === slot.minute);
      if (!known) add.push(slotSpec(day, slot));
      else if (known.duration !== slot.duration) durations.push(slotSpec(day, slot));
    }
    for (const slot of before) {
      if (!after.some((other) => other.minute === slot.minute)) remove.push(slotKey(day, slot.minute));
    }
  }
  return { add, remove, durations };
}
