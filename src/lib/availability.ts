import { POLL_LIMITS } from '@/config/limits';
import { slotKey, type ChoiceKey } from '@/lib/slots';

/**
 * Synthèse des votes d'un sondage - module PUR (FR-020, FR-021 ;
 * spécification 003, FR-017 à FR-019).
 *
 * Qui a voté pour quoi, tel que tout porteur du lien le voit : les pastilles
 * du calendrier, l'infobulle d'un jour, la liste « Meilleures dates ». Une
 * seule construction pour les trois : ils ne peuvent pas se contredire.
 *
 * On vote pour une PROPOSITION : un jour entier, ou un horaire d'un jour. Un
 * vote de jour entier donné à un jour qui a reçu des horaires vaut pour chacun
 * d'eux (FR-025) : qui est disponible la journée l'est à toute heure de cette
 * journée. Rien n'est réécrit pour cela, c'est ici que le vote est compté.
 */

export type Voter = {
  name: string;
  /** Réponse donnée avec un compte : elle se distingue d'un pseudo saisi. */
  account: boolean;
};

/** Un vote : son jour, son horaire (minute de début) ou `null` pour le jour entier, son auteur. */
export type VoteRow = { day: string; slot?: number | null; name: string; account: boolean };

/** Les horaires de chaque jour qui en a, en minutes de début. */
export type SlotsByDay = ReadonlyMap<string, readonly number[]>;

/** Les votes d'une proposition. `minute` : `null` pour un jour entier. */
export type ChoiceAvailability = {
  key: ChoiceKey;
  day: string;
  minute: number | null;
  count: number;
  voters: Voter[];
};

/** Les votes d'un horaire, dans l'infobulle de son jour. */
export type SlotGroup = { minute: number; count: number; voters: Voter[] };

/**
 * Ce que le calendrier montre d'un jour. Jour entier : ses votes. Jour à
 * horaires : `count` et `voters` sont ceux de son horaire le plus choisi - le
 * nombre utile pour décider, aucun moment du jour ne réunissant davantage -,
 * et `groups` détaille chaque horaire voté (FR-018).
 */
export type DayAvailability = { day: string; count: number; voters: Voter[]; groups?: SlotGroup[] };

export type Availability = { choices: ChoiceAvailability[]; days: DayAvailability[] };

const BY_NAME = new Intl.Collator('fr', { sensitivity: 'base' });
const NO_SLOTS: SlotsByDay = new Map();

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Les propositions et les jours ayant au moins un vote, dans l'ordre du
 * calendrier, votants par ordre alphabétique.
 */
export function buildAvailability(rows: readonly VoteRow[], slotsByDay: SlotsByDay = NO_SLOTS): Availability {
  const byChoice = new Map<ChoiceKey, ChoiceAvailability>();
  const add = (day: string, minute: number | null, voter: Voter) => {
    const key = minute === null ? day : slotKey(day, minute);
    const choice = byChoice.get(key) ?? { key, day, minute, count: 0, voters: [] };
    choice.voters.push(voter);
    choice.count = choice.voters.length;
    byChoice.set(key, choice);
  };

  for (const row of rows) {
    const voter = { name: row.name, account: row.account };
    const slots = slotsByDay.get(row.day) ?? [];
    if (row.slot !== null && row.slot !== undefined) add(row.day, row.slot, voter);
    // Vote de jour entier : le jour, ou chacun de ses horaires s'il en a.
    else if (slots.length === 0) add(row.day, null, voter);
    else for (const minute of slots) add(row.day, minute, voter);
  }

  const choices = [...byChoice.values()].sort((a, b) => byText(a.key, b.key));
  for (const choice of choices) choice.voters.sort((a, b) => BY_NAME.compare(a.name, b.name));

  const byDay = new Map<string, ChoiceAvailability[]>();
  for (const choice of choices) byDay.set(choice.day, [...(byDay.get(choice.day) ?? []), choice]);
  const days = [...byDay].map(([day, ofDay]): DayAvailability => {
    const whole = ofDay.find((choice) => choice.minute === null);
    if (whole) return { day, count: whole.count, voters: whole.voters };
    // Le plus choisi ; à égalité, le plus tôt (les propositions sont triées).
    const best = ofDay.reduce((top, choice) => (choice.count > top.count ? choice : top));
    return {
      day,
      count: best.count,
      voters: best.voters,
      groups: ofDay.map(({ minute, count, voters }) => ({ minute: minute!, count, voters })),
    };
  });
  return { choices, days };
}

/** Ce qui se classe : une proposition par sa clé, un jour par lui-même. */
type Ranked = { count: number } & ({ key: string } | { day: string });

const rankKey = (item: Ranked) => ('key' in item ? item.key : item.day);

/**
 * Les propositions de la plus votée à la moins votée, pour la liste
 * « Meilleures dates ». À égalité, la plus proche d'abord - jour, puis
 * heure - : c'est celle qu'on aura à organiser en premier.
 */
export function byPopularity<T extends Ranked>(availability: readonly T[]): T[] {
  return [...availability].sort((a, b) => b.count - a.count || byText(rankKey(a), rankKey(b)));
}

/**
 * Les propositions les plus votées, montrées d'emblée, et les autres, repliées
 * (décision 049) : un sondage de quarante jours ne déroule pas quarante lignes.
 */
export function bestDays<T extends Ranked>(
  availability: readonly T[],
  shown: number = POLL_LIMITS.bestDaysShown,
): { best: T[]; others: T[] } {
  const ranked = byPopularity(availability);
  return { best: ranked.slice(0, shown), others: ranked.slice(shown) };
}

/**
 * Les jours qui réunissent le plus de votants - tous, en cas d'égalité -, que
 * le calendrier cerne d'or. Aucun tant que personne n'a voté.
 */
export function mostVotedDays(availability: readonly Pick<DayAvailability, 'day' | 'count'>[]): string[] {
  const best = Math.max(0, ...availability.map((day) => day.count));
  if (best === 0) return [];
  return availability
    .filter((day) => day.count === best)
    .map((day) => day.day)
    .sort();
}

/** Les votants à montrer, et combien restent (« et N autres ») au-delà de vingt. */
export function votersSummary(voters: readonly Voter[], shown: number = POLL_LIMITS.votersShown) {
  return { shown: voters.slice(0, shown), others: Math.max(0, voters.length - shown) };
}

export function voteCountLabel(count: number): string {
  return `${count} vote${count > 1 ? 's' : ''}`;
}
