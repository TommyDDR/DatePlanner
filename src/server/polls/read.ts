import type { Prisma } from '@prisma/client';
import { buildAvailability, type Availability } from '@/lib/availability';
import { hasNews } from '@/lib/news';
import { dayFromDate } from '@/lib/paris-day';
import { isPublicId } from '@/lib/public-id';
import { slotKey, startsByDay, type ChoiceKey, type RetainedChoice, type Slot, type SlotsOfPoll } from '@/lib/slots';
import { prisma } from '@/server/db/client';

/**
 * Lectures d'un sondage.
 *
 * Un sondage se lit par son identifiant PUBLIC : quiconque a le lien le voit
 * (FR-013, FR-022). Un identifiant mal formé ne coûte même pas une requête.
 */

export type PollView = {
  id: string;
  publicId: string;
  ownerId: string;
  title: string;
  description: string | null;
  status: 'OPEN' | 'CLOSED';
  requireAccount: boolean;
  notifyOwner: boolean;
  /** Le créateur peut retenir plusieurs dates (décision 039). */
  multipleRetainedDays: boolean;
  /** Les votes des autres se voient avant d'avoir répondu (décision 048). */
  resultsBeforeVote: boolean;
  createdAt: Date;
  /** La version de ce qu'affiche la page (décision 034). */
  activityAt: Date;
  /** Jours proposés, `AAAA-MM-JJ`, dans l'ordre du calendrier. */
  days: string[];
  /**
   * Les horaires de chaque jour qui en a, triés par début (spécification 003).
   * Un jour absent d'ici est un jour entier.
   */
  slots: Record<string, Slot[]>;
  /** Les propositions retenues, triées ; seulement sur un sondage clos. */
  retained: ChoiceKey[];
  /** Les jours qui portent une date retenue, `AAAA-MM-JJ`, triés : ce que le calendrier peint. */
  retainedDays: string[];
  /** Nombre de réponses : même comptage que « Mes sondages » (spécification 002, FR-006). */
  respondents: number;
};

/** Les horaires d'un sondage, par jour, triés par début. */
export async function getPollSlots(pollId: string): Promise<Record<string, Slot[]>> {
  const rows = await prisma.pollSlot.findMany({
    where: { pollDay: { pollId } },
    orderBy: { startMinute: 'asc' },
    select: { startMinute: true, durationMinutes: true, pollDay: { select: { day: true } } },
  });
  const slots: Record<string, Slot[]> = {};
  for (const row of rows) {
    (slots[dayFromDate(row.pollDay.day)] ??= []).push({ minute: row.startMinute, duration: row.durationMinutes });
  }
  return slots;
}

/**
 * Qui a voté pour quoi (FR-020 à FR-022 ; spécification 003, FR-017), en une
 * seule requête. `slots` : les horaires du sondage, que la page a déjà lus ;
 * sans eux, ils sont relus.
 *
 * Le nom d'une réponse connectée est le nom d'affichage ACTUEL du compte, lu
 * au rendu ; celui d'une réponse sans compte, son pseudo. Rien d'autre du
 * compte - ni adresse, ni identifiant - ne sort d'ici.
 */
export async function getPollSynthesis(pollId: string, slots?: SlotsOfPoll): Promise<Availability> {
  // Une seule requête à plat. Par les relations, le client en ferait quatre et
  // recollerait neuf mille lignes en mémoire pour un sondage de soixante jours
  // à trois horaires et cent répondants : le budget de SC-009 n'y tenait plus.
  const [votes, known] = await Promise.all([
    prisma.$queryRaw<Array<{ day: Date; slot: number | null; name: string | null; account: boolean }>>`
      SELECT d."day" AS "day", s."start_minute" AS "slot",
             COALESCE(u."display_name", r."pseudonym") AS "name", (r."user_id" IS NOT NULL) AS "account"
      FROM "vote" v
      JOIN "response" r ON r."id" = v."response_id"
      JOIN "poll_day" d ON d."id" = v."poll_day_id"
      LEFT JOIN "poll_slot" s ON s."id" = v."poll_slot_id"
      LEFT JOIN "user" u ON u."id" = r."user_id"
      WHERE r."poll_id" = ${pollId}::uuid`,
    slots ?? getPollSlots(pollId),
  ]);
  return buildAvailability(
    votes.map((vote) => ({ day: dayFromDate(vote.day), slot: vote.slot, name: vote.name ?? '', account: vote.account })),
    startsByDay(known),
  );
}

/** Une ligne de « Mes sondages » (FR-024, FR-044). */
export type MyPollRow = {
  publicId: string;
  title: string;
  respondents: number;
  createdAt: Date;
  status: 'OPEN' | 'CLOSED';
  /** Les propositions retenues, triées : la clé d'un jour, ou celle d'un horaire. */
  retainedDays: ChoiceKey[];
  /** Les mêmes, chacune avec la durée de son horaire : de quoi les écrire. */
  retained: RetainedChoice[];
  /** Un changement que ce compte n'a pas encore vu (décision 034). */
  news: boolean;
};

/** Une ligne de « Auxquels j'ai répondu » : le sondage d'un autre compte. */
export type RespondedPollRow = MyPollRow & { ownerName: string };

/**
 * Les horaires qu'un répondant a cochés LUI-MÊME, et par combien : ceux que le
 * créateur ne peut plus retirer (spécification 003, FR-032). Un vote de jour
 * entier, qui vaut pour chaque horaire de son jour, n'y compte pas. Pour le
 * SEUL créateur : le filtre sur le propriétaire est dans la requête.
 */
export async function listSlotLocks(ownerId: string, pollId: string): Promise<Record<string, number>> {
  const slots = await prisma.pollSlot.findMany({
    where: { pollDay: { pollId, poll: { ownerId } }, votes: { some: {} } },
    select: { startMinute: true, pollDay: { select: { day: true } }, _count: { select: { votes: true } } },
  });
  return Object.fromEntries(
    slots.map((slot) => [slotKey(dayFromDate(slot.pollDay.day), slot.startMinute), slot._count.votes]),
  );
}

/** D'un jour, ce qu'il faut pour nommer ses dates retenues : lui, ou ses horaires retenus. */
export const RETAINED_OF_DAY = {
  day: true,
  retained: { select: { pollSlot: { select: { startMinute: true, durationMinutes: true } } } },
} satisfies Prisma.PollDaySelect;

type RetainedOfDay = Prisma.PollDayGetPayload<{ select: typeof RETAINED_OF_DAY }>;

/** Les propositions retenues que portent ces jours, triées. */
export function retainedChoices(days: readonly RetainedOfDay[]): RetainedChoice[] {
  return days
    .flatMap((d) =>
      d.retained.map(({ pollSlot }) => ({
        key: pollSlot ? slotKey(dayFromDate(d.day), pollSlot.startMinute) : dayFromDate(d.day),
        duration: pollSlot?.durationMinutes ?? null,
      })),
    )
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

const MY_POLL_ROW = {
  publicId: true,
  title: true,
  createdAt: true,
  status: true,
  activityAt: true,
  days: { where: { retained: { some: {} } }, orderBy: { day: 'asc' }, select: RETAINED_OF_DAY },
  _count: { select: { responses: true } },
} satisfies Prisma.PollSelect;

type MyPollRecord = Prisma.PollGetPayload<{ select: typeof MY_POLL_ROW }>;

function toMyPollRow(poll: MyPollRecord, seenAt: Date | null): MyPollRow {
  const retained = retainedChoices(poll.days);
  return {
    publicId: poll.publicId,
    title: poll.title,
    respondents: poll._count.responses,
    createdAt: poll.createdAt,
    status: poll.status,
    retainedDays: retained.map((choice) => choice.key),
    retained,
    news: hasNews(poll.activityAt, seenAt),
  };
}

/** Les sondages d'un compte, les plus récents d'abord. Le filtre sur le propriétaire est dans la requête. */
export async function listOwnerPolls(ownerId: string): Promise<MyPollRow[]> {
  const polls = await prisma.poll.findMany({
    where: { ownerId },
    orderBy: { createdAt: 'desc' },
    select: { ...MY_POLL_ROW, ownerSeenAt: true },
  });
  return polls.map((poll) => toMyPollRow(poll, poll.ownerSeenAt));
}

/**
 * Les sondages d'AUTRES comptes auxquels ce compte a répondu, sa réponse la
 * plus récente d'abord. Seules les réponses connectées comptent : une réponse
 * sans compte appartient à un appareil, pas au compte. Le filtre sur le
 * répondant est dans la requête.
 */
export async function listRespondedPolls(userId: string): Promise<RespondedPollRow[]> {
  const responses = await prisma.response.findMany({
    where: { userId, poll: { ownerId: { not: userId } } },
    orderBy: { createdAt: 'desc' },
    select: { seenAt: true, poll: { select: { ...MY_POLL_ROW, owner: { select: { displayName: true } } } } },
  });
  return responses.map(({ seenAt, poll }) => ({ ...toMyPollRow(poll, seenAt), ownerName: poll.owner.displayName }));
}

/**
 * Les identifiants INTERNES des sondages de « Mes sondages » : créés par le
 * compte, ou auxquels il a répondu avec lui. Pour le flux en direct, jamais
 * pour une page.
 */
export async function listMyPollIds(userId: string): Promise<string[]> {
  const polls = await prisma.poll.findMany({
    where: { OR: [{ ownerId: userId }, { responses: { some: { userId } } }] },
    select: { id: true },
  });
  return polls.map((poll) => poll.id);
}

/** Une réponse telle que le créateur la modère (FR-039). */
export type ModeratedResponse = { id: string; name: string; account: boolean; createdAt: Date };

/** Les réponses d'un sondage, pour son SEUL créateur : le filtre sur le propriétaire est dans la requête. */
export async function listResponsesForOwner(ownerId: string, pollId: string): Promise<ModeratedResponse[]> {
  const responses = await prisma.response.findMany({
    where: { pollId, poll: { ownerId } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, pseudonym: true, createdAt: true, user: { select: { displayName: true } } },
  });
  return responses.map((r) => ({
    id: r.id,
    name: r.user?.displayName ?? r.pseudonym ?? '',
    account: r.user !== null,
    createdAt: r.createdAt,
  }));
}

/**
 * La réponse de ce répondant à ce sondage : son pseudo et ses propositions,
 * telles qu'elles VALENT. Un vote de jour entier sur un jour qui a reçu des
 * horaires y figure par la clé de chacun d'eux (spécification 003, FR-025).
 */
export type OwnResponse = { pseudonym: string | null; choices: ChoiceKey[] };

/**
 * La réponse de l'acteur courant (FR-019) : connecté, celle de son COMPTE ;
 * sans session, celle de son appareil. La réponse anonyme d'un appareil n'est
 * jamais relue pour un utilisateur connecté.
 */
export async function getOwnResponse(
  pollId: string,
  actor: { userId: string } | { deviceTokenHash: string } | null,
  slots: SlotsOfPoll = {},
): Promise<OwnResponse | null> {
  if (!actor) return null;
  const response = await prisma.response.findFirst({
    where: {
      pollId,
      ...('userId' in actor ? { userId: actor.userId } : { deviceTokenHash: actor.deviceTokenHash, userId: null }),
    },
    select: {
      pseudonym: true,
      votes: { select: { pollDay: { select: { day: true } }, pollSlot: { select: { startMinute: true } } } },
    },
  });
  if (!response) return null;
  const choices = response.votes.flatMap((vote) => {
    const day = dayFromDate(vote.pollDay.day);
    if (vote.pollSlot) return [slotKey(day, vote.pollSlot.startMinute)];
    const ofDay = slots[day] ?? [];
    return ofDay.length === 0 ? [day] : ofDay.map((slot) => slotKey(day, slot.minute));
  });
  return { pseudonym: response.pseudonym, choices: choices.sort() };
}

export async function getPollByPublicId(publicId: string): Promise<PollView | null> {
  if (!isPublicId(publicId)) return null;
  const poll = await prisma.poll.findUnique({
    where: { publicId },
    include: {
      days: {
        orderBy: { day: 'asc' },
        select: {
          ...RETAINED_OF_DAY,
          slots: { orderBy: { startMinute: 'asc' }, select: { startMinute: true, durationMinutes: true } },
        },
      },
      _count: { select: { responses: true } },
    },
  });
  if (!poll) return null;
  const slots: Record<string, Slot[]> = {};
  for (const d of poll.days) {
    if (d.slots.length > 0) {
      slots[dayFromDate(d.day)] = d.slots.map((slot) => ({ minute: slot.startMinute, duration: slot.durationMinutes }));
    }
  }
  return {
    id: poll.id,
    publicId: poll.publicId,
    ownerId: poll.ownerId,
    title: poll.title,
    description: poll.description,
    status: poll.status,
    requireAccount: poll.requireAccount,
    notifyOwner: poll.notifyOwner,
    multipleRetainedDays: poll.multipleRetainedDays,
    resultsBeforeVote: poll.resultsBeforeVote,
    createdAt: poll.createdAt,
    activityAt: poll.activityAt,
    days: poll.days.map((d) => dayFromDate(d.day)),
    slots,
    retained: retainedChoices(poll.days).map((choice) => choice.key),
    retainedDays: poll.days.filter((d) => d.retained.length > 0).map((d) => dayFromDate(d.day)),
    respondents: poll._count.responses,
  };
}
