import { POLL_LIMITS } from '@/config/limits';
import { formatLongDay, formatShortDay, isValidDay, type Day } from '@/lib/paris-day';

/**
 * Horaires d'un jour proposé, à Paris (spécification 003) - module PUR.
 *
 * Un horaire est une heure de DÉBUT, en minutes depuis minuit, et une durée
 * facultative. Comme un jour, c'est une heure murale de Paris, jamais un
 * instant : on compare des couples (jour, minute), sans arithmétique de
 * fuseau. L'heure de fin n'est pas une donnée : elle se déduit du début et de
 * la durée, pour l'affichage seulement (FR-033). Le module ne lit pas
 * l'horloge, on la lui passe.
 *
 * Une PROPOSITION est ce sur quoi on vote : un jour entier, de clé
 * `AAAA-MM-JJ`, ou un horaire, de clé `AAAA-MM-JJTHH:MM`. Triées comme du
 * texte, des clés sont dans l'ordre du temps.
 */

export type SlotKey = string;
export type ChoiceKey = Day | SlotKey;

export type Slot = {
  /** Heure de début : minutes depuis minuit, 0 à 1439. */
  minute: number;
  /** Durée en minutes, 5 à 1440 ; `null` : sans durée. */
  duration: number | null;
};

/** L'heure murale de Paris à un instant : le jour, et la minute dans ce jour. */
export type ParisClock = { day: Day; minute: number };

export const MINUTES_PER_DAY = 1440;

/* -------------------------------------------------------------------------- */
/* Clés                                                                        */
/* -------------------------------------------------------------------------- */

const two = (value: number) => String(value).padStart(2, '0');

/** `AAAA-MM-JJTHH:MM` : la clé d'un horaire. */
export function slotKey(day: Day, minute: number): SlotKey {
  return `${day}T${two(Math.floor(minute / 60))}:${two(minute % 60)}`;
}

const CHOICE_KEY = /^(\d{4}-\d{2}-\d{2})(?:T([01]\d|2[0-3]):([0-5]\d))?$/;
const SLOT_SPEC = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?:\/(\d{1,4}))?$/;

/** Le jour d'une clé, et sa minute si c'est un horaire ; `null` pour une clé mal formée. */
export function parseChoiceKey(key: string): { day: Day; minute: number | null } | null {
  const match = CHOICE_KEY.exec(key);
  if (!match || !isValidDay(match[1]!)) return null;
  return { day: match[1]!, minute: match[2] === undefined ? null : Number(match[2]) * 60 + Number(match[3]) };
}

/** Une durée dans les bornes (FR-034). */
export function isValidDuration(minutes: number): boolean {
  return Number.isInteger(minutes) && minutes >= POLL_LIMITS.slotDurationMin && minutes <= POLL_LIMITS.slotDurationMax;
}

/**
 * Un horaire tel que le créateur l'envoie : `AAAA-MM-JJTHH:MM`, suivi de
 * `/minutes` s'il a une durée. `null` pour une écriture mal formée ou une
 * durée hors bornes.
 */
export function parseSlotSpec(spec: string): ({ day: Day } & Slot) | null {
  const match = SLOT_SPEC.exec(spec);
  if (!match || !isValidDay(match[1]!)) return null;
  const duration = match[4] === undefined ? null : Number(match[4]);
  if (duration !== null && !isValidDuration(duration)) return null;
  return { day: match[1]!, minute: Number(match[2]) * 60 + Number(match[3]), duration };
}

/** L'écriture inverse de `parseSlotSpec`. */
export function slotSpec(day: Day, slot: Slot): string {
  return slot.duration === null ? slotKey(day, slot.minute) : `${slotKey(day, slot.minute)}/${slot.duration}`;
}

/* -------------------------------------------------------------------------- */
/* Saisie (FR-035)                                                             */
/* -------------------------------------------------------------------------- */

export type ClockError = 'invalid_clock' | 'clock_out_of_range';
export type Parsed<E> = { ok: true; value: number } | { ok: false; error: E };

/** « 19 », « 19h », « 19 h 30 », « 19:30 », « 19.30 », « 1930 », « 930 ». */
const CLOCK = /^(\d{1,2})\s*(?:h|:|\.)?\s*(\d{2})?$/;

/**
 * L'heure qu'une personne a tapée, en minutes depuis minuit. Tolérante sur la
 * forme - on tape une heure de dix façons -, stricte sur le fond : « 25h » et
 * « 19h75 » se lisent, et n'existent pas.
 */
export function parseClock(raw: string): Parsed<ClockError> {
  const match = CLOCK.exec(raw.trim().toLowerCase());
  if (!match) return { ok: false, error: 'invalid_clock' };
  const hours = Number(match[1]);
  const minutes = match[2] === undefined ? 0 : Number(match[2]);
  if (hours > 23 || minutes > 59) return { ok: false, error: 'clock_out_of_range' };
  return { ok: true, value: hours * 60 + minutes };
}

/** « 2h », « 2 h 30 », « 1h30 ». */
const DURATION_HOURS = /^(\d{1,2})\s*h\s*(\d{1,2})?\s*(?:min|mn|m)?$/;
/** « 150 », « 45 min ». */
const DURATION_MINUTES = /^(\d{1,4})\s*(?:min|mn|m)?$/;

/**
 * La durée qu'une personne a tapée, en minutes. Un nombre seul compte des
 * minutes ; avec un « h », des heures. Hors bornes, elle est refusée comme une
 * écriture illisible : le message dit les deux.
 */
export function parseDuration(raw: string): Parsed<'invalid_duration'> {
  const text = raw.trim().toLowerCase();
  const hours = DURATION_HOURS.exec(text);
  const minutes = hours ? null : DURATION_MINUTES.exec(text);
  const value = hours ? Number(hours[1]) * 60 + Number(hours[2] ?? 0) : minutes ? Number(minutes[1]) : Number.NaN;
  return isValidDuration(value) ? { ok: true, value } : { ok: false, error: 'invalid_duration' };
}

/* -------------------------------------------------------------------------- */
/* Heure de fin et écriture (FR-030, FR-033)                                   */
/* -------------------------------------------------------------------------- */

/**
 * L'heure de fin, en heure murale : début + durée. `nextDay` quand elle
 * dépasse minuit - la durée s'arrêtant à vingt-quatre heures, jamais plus
 * loin que le lendemain. `null` sans durée.
 */
export function endOf(slot: Slot): { minute: number; nextDay: boolean } | null {
  if (slot.duration === null) return null;
  const end = slot.minute + slot.duration;
  return { minute: end % MINUTES_PER_DAY, nextDay: end >= MINUTES_PER_DAY };
}

/** « 19 h », « 19 h 30 », « 9 h 05 » : l'heure à la française, sur 24 heures. */
export function formatClock(minute: number): string {
  const hours = Math.floor(minute / 60);
  const minutes = minute % 60;
  return minutes === 0 ? `${hours} h` : `${hours} h ${two(minutes)}`;
}

/** « Fin : » de l'éditeur, et la seconde moitié d'un horaire : « 22 h », « 2 h le lendemain ». */
export function formatEnd(end: { minute: number; nextDay: boolean }): string {
  return `${formatClock(end.minute)}${end.nextDay ? ' le lendemain' : ''}`;
}

/** « 19 h », « 19 h - 22 h », « 22 h - 2 h le lendemain ». */
export function formatSlot(slot: Slot): string {
  const end = endOf(slot);
  return end ? `${formatClock(slot.minute)} - ${formatEnd(end)}` : formatClock(slot.minute);
}

/** « 30 min », « 1 h », « 1 h 30 » : une durée. */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return formatClock(minutes);
}

/** « samedi 12 décembre 2026 à 16 h », « … de 16 h à 18 h » ; un jour entier : le jour seul. */
export function formatChoiceLong(key: ChoiceKey, duration: number | null = null): string {
  const parsed = parseChoiceKey(key);
  if (!parsed) return key;
  const day = formatLongDay(parsed.day);
  if (parsed.minute === null) return day;
  const end = endOf({ minute: parsed.minute, duration });
  return end
    ? `${day} de ${formatClock(parsed.minute)} à ${formatEnd(end)}`
    : `${day} à ${formatClock(parsed.minute)}`;
}

/** « sam. 12 déc. · 16 h - 18 h » ; un jour entier : « sam. 12 déc. ». */
export function formatChoiceShort(key: ChoiceKey, duration: number | null = null): string {
  const parsed = parseChoiceKey(key);
  if (!parsed) return key;
  const day = formatShortDay(parsed.day);
  return parsed.minute === null ? day : `${day} · ${formatSlot({ minute: parsed.minute, duration })}`;
}

/* -------------------------------------------------------------------------- */
/* Horloge de Paris (FR-013)                                                   */
/* -------------------------------------------------------------------------- */

const PARIS_CLOCK = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/** L'heure murale de Paris à cet instant. */
export function parisClock(now: Date): ParisClock {
  const parts = Object.fromEntries(PARIS_CLOCK.formatToParts(now).map((part) => [part.type, part.value]));
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/**
 * Un horaire est passé quand son jour l'est, ou que c'est aujourd'hui et que
 * son heure de début est atteinte. Un jour entier, lui, reste jugé à la fin
 * de son jour (`isPast`).
 */
export function isSlotPast(day: Day, minute: number, clock: ParisClock): boolean {
  return day < clock.day || (day === clock.day && minute <= clock.minute);
}

/**
 * Cette heure existe à Paris ce jour-là. La nuit du passage à l'heure d'été,
 * on saute de 2 h à 3 h : 2 h 30 n'est l'heure de personne. Paris n'avance
 * sur UTC que d'une ou deux heures : on essaie les deux, et l'heure existe si
 * l'un des deux instants se relit comme elle.
 */
export function isRealParisTime(day: Day, minute: number): boolean {
  if (!isValidDay(day)) return false;
  const wall = new Date(`${day}T00:00:00.000Z`).getTime() + minute * 60_000;
  return [1, 2].some((hours) => {
    const clock = parisClock(new Date(wall - hours * 3_600_000));
    return clock.day === day && clock.minute === minute;
  });
}

/* -------------------------------------------------------------------------- */
/* Les horaires d'un sondage                                                   */
/* -------------------------------------------------------------------------- */

/** Les horaires de chaque jour qui en a, triés par début ; un jour absent est un jour entier. */
export type SlotsOfPoll = Readonly<Record<Day, readonly Slot[]>>;

/** Une proposition retenue et, pour un horaire, sa durée : de quoi l'écrire. */
export type RetainedChoice = { key: ChoiceKey; duration: number | null };

/** Les minutes de début de chaque jour à horaires : ce que la synthèse et les règles attendent. */
export function startsByDay(slots: SlotsOfPoll): Map<Day, number[]> {
  return new Map(Object.entries(slots).map(([day, ofDay]) => [day, ofDay.map((slot) => slot.minute)]));
}

/** La durée de l'horaire que désigne cette clé ; `null` pour un jour entier, un horaire sans durée ou inconnu. */
export function durationOf(slots: SlotsOfPoll, key: ChoiceKey): number | null {
  const parsed = parseChoiceKey(key);
  if (!parsed || parsed.minute === null) return null;
  return slots[parsed.day]?.find((slot) => slot.minute === parsed.minute)?.duration ?? null;
}

/**
 * Les propositions d'un sondage, dans l'ordre du temps : un jour entier par
 * sa clé, un jour à horaires par celles de ses horaires - lui-même n'en est
 * pas une (FR-008).
 */
export function choiceKeys(days: readonly Day[], slots: SlotsOfPoll): ChoiceKey[] {
  return days.flatMap((day) => {
    const ofDay = slots[day] ?? [];
    return ofDay.length === 0 ? [day] : ofDay.map((slot) => slotKey(day, slot.minute));
  });
}

/** « 19h », « 19h30 » : l'heure au plus court, pour la case d'un calendrier. */
export function compactClock(minute: number): string {
  const minutes = minute % 60;
  return `${Math.floor(minute / 60)}h${minutes === 0 ? '' : two(minutes)}`;
}
