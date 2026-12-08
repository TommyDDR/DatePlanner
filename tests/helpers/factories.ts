import { createHash, randomBytes } from 'node:crypto';
import type { PollStatus } from '@prisma/client';
import { todayInParis } from '@/lib/paris-day';
import { parseChoiceKey, slotKey } from '@/lib/slots';
import { prisma } from '@/server/db/client';

/**
 * Fabriques des tests d'intégration.
 *
 * Elles écrivent directement en base, sans passer par les actions : un test
 * prépare la situation qu'il examine, il ne rejoue pas tout le parcours.
 */

let counter = 0;
function unique(): string {
  counter += 1;
  return `${Date.now().toString(36)}${counter}`;
}

/** Un jour `AAAA-MM-JJ` en date de minuit UTC, la forme d'une colonne DATE. */
export function dayDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

/**
 * Le jour à `offset` jours d'aujourd'hui, au format `AAAA-MM-JJ` - aujourd'hui
 * s'entendant à Paris, comme pour le serveur : sinon un test lancé entre minuit
 * et deux heures verrait « demain » déjà arrivé.
 */
export function dayFromToday(offset: number): string {
  const date = new Date(`${todayInParis(new Date())}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export async function createUser(
  overrides: Partial<{
    email: string;
    displayName: string;
    passwordHash: string | null;
    googleId: string | null;
    emailProvedAt: Date | null;
    lastActiveAt: Date;
  }> = {},
) {
  return prisma.user.create({
    data: {
      email: overrides.email ?? `u${unique()}@exemple.test`,
      displayName: overrides.displayName ?? 'Camille',
      passwordHash: overrides.passwordHash === undefined ? null : overrides.passwordHash,
      googleId: overrides.googleId ?? null,
      emailProvedAt: overrides.emailProvedAt ?? null,
      ...(overrides.lastActiveAt ? { lastActiveAt: overrides.lastActiveAt } : {}),
    },
  });
}

/** Une session en base et son jeton en clair, à poser dans le bocal à cookies. */
export async function createSessionFor(userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await prisma.session.create({
    data: {
      userId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 30 * 86_400_000),
    },
  });
  return token;
}

export async function createPoll(
  options: {
    owner?: { id: string };
    days?: string[];
    status?: PollStatus;
    requireAccount?: boolean;
    notifyOwner?: boolean;
    multipleRetainedDays?: boolean;
    resultsBeforeVote?: boolean;
    title?: string;
    description?: string | null;
    /**
     * Les horaires de certains jours : minutes de début, ou `{ minute, duration }`.
     * Un jour absent d'ici est un jour entier.
     */
    slots?: Record<string, Array<number | { minute: number; duration?: number }>>;
  } = {},
) {
  const owner = options.owner ?? (await createUser());
  const days = options.days ?? [dayFromToday(3), dayFromToday(4), dayFromToday(5)];
  const slotsOf = (day: string) =>
    (options.slots?.[day] ?? []).map((slot) =>
      typeof slot === 'number'
        ? { startMinute: slot, durationMinutes: null }
        : { startMinute: slot.minute, durationMinutes: slot.duration ?? null },
    );
  return prisma.poll.create({
    data: {
      publicId: randomBytes(16).toString('base64url'),
      ownerId: owner.id,
      title: options.title ?? 'Dîner de rentrée',
      description: options.description ?? null,
      status: options.status ?? 'OPEN',
      requireAccount: options.requireAccount ?? false,
      notifyOwner: options.notifyOwner ?? true,
      multipleRetainedDays: options.multipleRetainedDays ?? false,
      resultsBeforeVote: options.resultsBeforeVote ?? true,
      days: { create: days.map((day) => ({ day: dayDate(day), slots: { create: slotsOf(day) } })) },
    },
    include: { days: { orderBy: { day: 'asc' } } },
  });
}

/**
 * Les lignes que désignent des propositions d'un sondage : pour un jour
 * entier (`AAAA-MM-JJ`), son jour ; pour un horaire (`AAAA-MM-JJTHH:MM`), son
 * jour et son horaire. Une clé de JOUR sur un jour à horaires désigne le jour
 * seul : c'est ainsi que s'écrit un vote de jour entier donné avant que le
 * jour ne reçoive ses horaires.
 */
async function targetsOf(pollId: string, keys: readonly string[]) {
  const pollDays = await prisma.pollDay.findMany({ where: { pollId }, include: { slots: true } });
  return keys.map((key) => {
    const parsed = parseChoiceKey(key);
    const pollDay = pollDays.find((d) => d.day.toISOString().slice(0, 10) === parsed?.day);
    if (!parsed || !pollDay) throw new Error(`Proposition étrangère au sondage : ${key}`);
    if (parsed.minute === null) return { pollDayId: pollDay.id, pollSlotId: null };
    const slot = pollDay.slots.find((s) => s.startMinute === parsed.minute);
    if (!slot) throw new Error(`Horaire étranger au sondage : ${key}`);
    return { pollDayId: pollDay.id, pollSlotId: slot.id };
  });
}

export async function createResponse(options: {
  poll: { id: string };
  /** Les propositions votées : des jours entiers, ou des horaires par leur clé. */
  days: string[];
  user?: { id: string };
  pseudonym?: string;
  deviceTokenHash?: string;
}) {
  const votes = await targetsOf(options.poll.id, options.days);
  return prisma.response.create({
    data: {
      pollId: options.poll.id,
      userId: options.user?.id ?? null,
      pseudonym: options.user ? null : (options.pseudonym ?? 'Léa'),
      deviceTokenHash: options.user ? null : (options.deviceTokenHash ?? sha256(unique())),
      votes: { create: votes },
    },
  });
}

/** Retient ces propositions d'un sondage CLOS, sans passer par la clôture. */
export async function retainDays(poll: { id: string }, days: string[]) {
  const targets = await targetsOf(poll.id, days);
  await prisma.retainedDay.createMany({ data: targets.map((target) => ({ pollId: poll.id, ...target })) });
}

/** Les dates retenues d'un sondage, triées : la clé d'un jour entier, ou celle d'un horaire. */
export async function retainedDaysOf(pollId: string): Promise<string[]> {
  const rows = await prisma.retainedDay.findMany({
    where: { pollId },
    select: { pollDay: { select: { day: true } }, pollSlot: { select: { startMinute: true } } },
  });
  return rows
    .map((row) => {
      const day = row.pollDay.day.toISOString().slice(0, 10);
      return row.pollSlot ? slotKey(day, row.pollSlot.startMinute) : day;
    })
    .sort();
}

/**
 * Les votes d'une réponse tels qu'ils sont ÉCRITS, triés : la clé d'un jour
 * pour un vote de jour entier - même si ce jour a reçu des horaires depuis -,
 * la clé d'un horaire pour un vote explicite.
 */
export async function votesOf(responseId: string): Promise<string[]> {
  const rows = await prisma.vote.findMany({
    where: { responseId },
    select: { pollDay: { select: { day: true } }, pollSlot: { select: { startMinute: true } } },
  });
  return rows
    .map((row) => {
      const day = row.pollDay.day.toISOString().slice(0, 10);
      return row.pollSlot ? slotKey(day, row.pollSlot.startMinute) : day;
    })
    .sort();
}
