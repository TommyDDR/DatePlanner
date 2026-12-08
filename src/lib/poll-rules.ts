import { POLL_LIMITS } from '@/config/limits';
import { isPast, isValidDay, type Day } from '@/lib/paris-day';
import {
  isRealParisTime,
  isSlotPast,
  isValidDuration,
  parseChoiceKey,
  type ChoiceKey,
  type ParisClock,
} from '@/lib/slots';

/**
 * Règles d'un sondage et d'une réponse - module PUR.
 *
 * Ce que le formulaire vérifie pour aider, le serveur le revérifie pour
 * décider (constitution II) : les deux appellent ces mêmes fonctions. Aucune
 * ne lève ; chacune rend la valeur normalisée ou le NOM de l'erreur, que la
 * validation traduit en français.
 */

export type RuleError =
  | 'required'
  | 'too_long'
  | 'invalid_email'
  | 'invalid_day'
  | 'past_day'
  | 'no_day'
  | 'too_many_days'
  | 'not_proposed'
  | 'invalid_slot'
  | 'unreal_time'
  | 'past_slot'
  | 'duplicate_slot'
  | 'too_many_slots'
  | 'invalid_duration'
  | 'no_choice';

export type RuleResult<T> = { ok: true; value: T } | { ok: false; error: RuleError };

const ok = <T>(value: T): RuleResult<T> => ({ ok: true, value });
const fail = <T>(error: RuleError): RuleResult<T> => ({ ok: false, error });

/** Longueur en caractères, pas en unités UTF-16 : un émoji compte pour un. */
function charCount(value: string): number {
  return Array.from(value).length;
}

/** Espaces de début et de fin retirés, suites d'espaces et retours ligne réduits à un espace. */
function singleLine(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function boundedLine(raw: string | null | undefined, max: number): RuleResult<string> {
  const value = singleLine(raw ?? '');
  if (value === '') return fail('required');
  if (charCount(value) > max) return fail('too_long');
  return ok(value);
}

/** Titre : obligatoire, 1 à 120 caractères après retrait des espaces. */
export function normalizeTitle(raw: string | null | undefined): RuleResult<string> {
  return boundedLine(raw, POLL_LIMITS.titleMax);
}

/** Pseudo : 1 à 50 caractères après retrait des espaces. */
export function normalizePseudonym(raw: string | null | undefined): RuleResult<string> {
  return boundedLine(raw, POLL_LIMITS.pseudonymMax);
}

/** Nom d'affichage : 1 à 60 caractères après retrait des espaces. */
export function normalizeDisplayName(raw: string | null | undefined): RuleResult<string> {
  return boundedLine(raw, POLL_LIMITS.displayNameMax);
}

/**
 * Description : facultative, jusqu'à 2 000 caractères. Les retours ligne sont
 * gardés (c'est un texte), les espaces de début et de fin retirés ; vide, elle
 * vaut `null`.
 */
export function normalizeDescription(raw: string | null | undefined): RuleResult<string | null> {
  const value = (raw ?? '').replace(/\r\n?/g, '\n').trim();
  if (value === '') return ok(null);
  if (charCount(value) > POLL_LIMITS.descriptionMax) return fail('too_long');
  return ok(value);
}

/** Adresse email : minuscules, sans espaces, 3 à 254 caractères, une arobase entourée. */
export function normalizeEmail(raw: string | null | undefined): RuleResult<string> {
  const value = (raw ?? '').trim().toLowerCase();
  if (value === '') return fail('required');
  if (value.length > POLL_LIMITS.emailMax) return fail('too_long');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return fail('invalid_email');
  return ok(value);
}

/**
 * Jours proposés par le créateur, à la création comme à l'ajout (FR-008,
 * FR-010, FR-011, FR-027).
 *
 * `existing` porte les jours déjà proposés : ils sont ignorés s'ils reviennent
 * (doublons), et comptent dans le plafond. Rend les seuls jours NOUVEAUX,
 * triés. Sans jour existant, il en faut au moins un.
 */
export function validateProposedDays(
  days: readonly string[],
  today: Day,
  existing: ReadonlySet<Day> = new Set(),
): RuleResult<Day[]> {
  const fresh = new Set<Day>();
  for (const day of days) {
    if (!isValidDay(day)) return fail('invalid_day');
    if (isPast(day, today)) return fail('past_day');
    if (!existing.has(day)) fresh.add(day);
  }
  if (existing.size === 0 && fresh.size === 0) return fail('no_day');
  if (existing.size + fresh.size > POLL_LIMITS.maxDays) return fail('too_many_days');
  return ok([...fresh].sort());
}

/**
 * Jours choisis par un répondant (FR-015 à FR-017).
 *
 * Au moins un ; tous parmi les jours du sondage ; aucun passé. Le moindre jour
 * invalide refuse TOUTE la réponse : on n'enregistre pas une partie de ce que
 * la personne a voulu dire.
 */
export function validateResponseDays(
  days: readonly string[],
  pollDays: ReadonlySet<Day>,
  today: Day,
): RuleResult<Day[]> {
  const chosen = new Set<Day>();
  for (const day of days) {
    if (!isValidDay(day)) return fail('invalid_day');
    if (!pollDays.has(day)) return fail('not_proposed');
    if (isPast(day, today)) return fail('past_day');
    chosen.add(day);
  }
  if (chosen.size === 0) return fail('no_day');
  return ok([...chosen].sort());
}

/** Un sondage accepte encore des réponses : ouvert, et au moins un jour à venir. */
export function acceptsResponses(status: 'OPEN' | 'CLOSED', pollDays: Iterable<Day>, today: Day): boolean {
  if (status !== 'OPEN') return false;
  for (const day of pollDays) if (!isPast(day, today)) return true;
  return false;
}

/**
 * Ce visiteur voit les votes des autres : pastilles, votants, « Meilleures
 * dates » (décision 048).
 *
 * Toujours, si le sondage montre ses résultats avant le vote. Sinon : le
 * créateur, qui a répondu, et tout le monde dès que le sondage n'accepte plus
 * de réponse - il n'y a plus de vote à influencer, et qui n'a pas répondu ne
 * pourrait plus jamais les voir.
 */
export function seesResults(
  poll: { resultsBeforeVote: boolean; accepting: boolean },
  viewer: { isOwner: boolean; hasResponded: boolean },
): boolean {
  return poll.resultsBeforeVote || !poll.accepting || viewer.isOwner || viewer.hasResponded;
}

/* -------------------------------------------------------------------------- */
/* Horaires et propositions (spécification 003)                                */
/* -------------------------------------------------------------------------- */

/**
 * Ce qu'un sondage propose : chaque jour, et les minutes de début de ses
 * horaires. Une liste vide : un jour entier.
 */
export type PollStructure = ReadonlyMap<Day, readonly number[]>;

export type ProposedSlot = { day: Day; minute: number; duration: number | null };

/**
 * Horaires proposés par le créateur, à la création comme à l'ajout (FR-003,
 * FR-004, FR-006, FR-034).
 *
 * `days` : les jours du sondage, seuls à pouvoir en porter. `existing` : les
 * horaires déjà là, qui comptent pour les doublons et le plafond. L'heure de
 * début fait l'identité d'un horaire : deux fois la même le même jour est un
 * doublon, quelle que soit la durée. Rend les horaires NOUVEAUX, triés. Le
 * moindre refus les refuse tous.
 */
export function validateProposedSlots(
  specs: readonly string[],
  days: ReadonlySet<Day>,
  clock: ParisClock,
  existing: PollStructure = new Map(),
): RuleResult<ProposedSlot[]> {
  const fresh: ProposedSlot[] = [];
  const starts = new Map<Day, Set<number>>();
  for (const spec of specs) {
    const [key = '', length, ...rest] = spec.split('/');
    const parsed = parseChoiceKey(key);
    if (!parsed || parsed.minute === null || rest.length > 0) return fail('invalid_slot');
    let duration: number | null = null;
    if (length !== undefined) {
      if (!/^\d{1,4}$/.test(length)) return fail('invalid_slot');
      duration = Number(length);
      if (!isValidDuration(duration)) return fail('invalid_duration');
    }
    const { day, minute } = parsed;
    if (!days.has(day)) return fail('invalid_slot');
    if (!isRealParisTime(day, minute)) return fail('unreal_time');
    if (isSlotPast(day, minute, clock)) return fail('past_slot');
    const ofDay = starts.get(day) ?? new Set(existing.get(day) ?? []);
    if (ofDay.has(minute)) return fail('duplicate_slot');
    ofDay.add(minute);
    if (ofDay.size > POLL_LIMITS.maxSlotsPerDay) return fail('too_many_slots');
    starts.set(day, ofDay);
    fresh.push({ day, minute, duration });
  }
  return ok(fresh.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.minute - b.minute)));
}

/**
 * Propositions choisies par un répondant (FR-008, FR-012 à FR-014).
 *
 * Au moins une ; toutes parmi celles du sondage ; aucune passée. Sur un jour
 * à horaires, on choisit un horaire : la clé du jour seul n'y est pas une
 * proposition. Le moindre refus refuse TOUTE la réponse.
 */
export function validateChoices(
  keys: readonly string[],
  structure: PollStructure,
  clock: ParisClock,
): RuleResult<ChoiceKey[]> {
  const chosen = new Set<ChoiceKey>();
  for (const key of keys) {
    const parsed = parseChoiceKey(key);
    if (!parsed) return fail(key.includes('T') ? 'invalid_slot' : 'invalid_day');
    const slots = structure.get(parsed.day);
    if (!slots) return fail('not_proposed');
    if (parsed.minute === null) {
      if (slots.length > 0) return fail('not_proposed');
      if (isPast(parsed.day, clock.day)) return fail('past_day');
    } else {
      if (!slots.includes(parsed.minute)) return fail('not_proposed');
      if (isSlotPast(parsed.day, parsed.minute, clock)) return fail('past_slot');
    }
    chosen.add(key);
  }
  if (chosen.size === 0) return fail('no_choice');
  return ok([...chosen].sort());
}

/** Cette proposition du sondage peut encore être cochée. */
function isPickable(day: Day, minute: number | null, clock: ParisClock): boolean {
  return minute === null ? !isPast(day, clock.day) : !isSlotPast(day, minute, clock);
}

/** Un sondage accepte encore des réponses : ouvert, et au moins une proposition à venir. */
export function acceptsChoices(status: 'OPEN' | 'CLOSED', structure: PollStructure, clock: ParisClock): boolean {
  if (status !== 'OPEN') return false;
  for (const [day, slots] of structure) {
    if (slots.length === 0 ? isPickable(day, null, clock) : slots.some((minute) => isPickable(day, minute, clock))) {
      return true;
    }
  }
  return false;
}

/** Un vote tel qu'il est écrit : son jour, et son horaire - `null` pour un vote de jour entier. */
export type StoredVote = { day: Day; minute: number | null };

/**
 * Les votes à écrire pour une réponse (FR-015, FR-025) : ceux qu'elle portait,
 * confrontés à ce que la personne vient d'envoyer. `chosen` sort de
 * `validateChoices` : rien que des propositions du sondage encore cochables.
 *
 *  - Un vote sur une proposition PASSÉE est gardé : la personne ne peut plus
 *    ni la renvoyer ni la décocher, et son vote reste compté.
 *  - Un vote de JOUR ENTIER sur un jour qui a reçu des horaires vaut pour
 *    chacun d'eux. Il est gardé tel quel tant que la personne renvoie cochés
 *    tous les horaires encore cochables de ce jour : elle n'y a rien changé,
 *    et un horaire ajouté plus tard lui sera encore attribué. Dès qu'elle en
 *    décoche un, il devient un vote par horaire resté coché - et par horaire
 *    déjà passé du jour, qui lui était attribué.
 *  - Une réponse nouvelle sur un jour à horaires dit des heures : ses votes
 *    sont par horaire, même si elle les coche tous.
 */
export function resolveVotes(
  existing: readonly StoredVote[],
  chosen: readonly ChoiceKey[],
  structure: PollStructure,
  clock: ParisClock,
): StoredVote[] {
  const chosenByDay = new Map<Day, Array<number | null>>();
  for (const key of chosen) {
    const parsed = parseChoiceKey(key);
    if (parsed) chosenByDay.set(parsed.day, [...(chosenByDay.get(parsed.day) ?? []), parsed.minute]);
  }
  const existingByDay = new Map<Day, Array<number | null>>();
  for (const vote of existing) existingByDay.set(vote.day, [...(existingByDay.get(vote.day) ?? []), vote.minute]);

  const votes: StoredVote[] = [];
  for (const day of new Set([...existingByDay.keys(), ...chosenByDay.keys()])) {
    const slots = structure.get(day);
    if (!slots) continue;
    const sent = chosenByDay.get(day) ?? [];
    const had = existingByDay.get(day) ?? [];
    const hadWhole = had.includes(null);

    if (slots.length === 0) {
      if (sent.includes(null) || (hadWhole && !isPickable(day, null, clock))) votes.push({ day, minute: null });
      continue;
    }

    const pickable = slots.filter((minute) => isPickable(day, minute, clock));
    const past = slots.filter((minute) => !pickable.includes(minute));
    if (hadWhole && pickable.every((minute) => sent.includes(minute))) {
      votes.push({ day, minute: null });
      continue;
    }
    const kept = hadWhole ? past : past.filter((minute) => had.includes(minute));
    for (const minute of slots) {
      if (sent.includes(minute) || kept.includes(minute)) votes.push({ day, minute });
    }
  }
  return votes.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : (a.minute ?? -1) - (b.minute ?? -1)));
}
