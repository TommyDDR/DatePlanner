import { Prisma } from '@prisma/client';
import { fail, ok, type ActionResult } from '@/lib/action-result';
import { dayFromDate } from '@/lib/paris-day';
import { resolveVotes, validateChoices, type StoredVote } from '@/lib/poll-rules';
import type { ParisClock } from '@/lib/slots';
import { RULE_MESSAGES } from '@/lib/validation';
import { prisma, type Tx } from '@/server/db/client';
import { scheduleOwnerDigest } from '@/server/notifications/digest';
import { deliverSoon } from '@/server/notifications/outbox';

/**
 * Réponses à un sondage (FR-013 à FR-019 ; spécification 003, FR-008 à FR-015).
 *
 * Tout ce que l'interface empêche - jour ou horaire non proposé ou passé,
 * sondage clos, compte exigé - est revérifié ICI, dans la transaction qui
 * écrit les votes (constitution II), à l'heure de Paris lue par le serveur. La
 * moindre proposition invalide refuse toute la réponse.
 */

/**
 * Qui répond : un compte, ou un appareil sans session. Connecté, on n'agit
 * que sur la réponse du COMPTE ; la réponse anonyme que l'appareil aurait
 * donnée auparavant est ignorée - on la retrouve une fois déconnecté.
 */
export type Respondent = { kind: 'user'; userId: string } | { kind: 'device'; deviceTokenHash: string };

function respondentFilter(respondent: Respondent) {
  return respondent.kind === 'user'
    ? { userId: respondent.userId }
    : { deviceTokenHash: respondent.deviceTokenHash, userId: null };
}

type LockedPoll = { id: string; status: 'OPEN' | 'CLOSED'; require_account: boolean };

/**
 * Relit le sondage en posant un verrou PARTAGÉ sur sa ligne : une clôture
 * concurrente (qui écrit la ligne) attend la fin de cette transaction. Une
 * réponse ne peut donc pas se glisser dans un sondage qui se ferme.
 */
async function lockPoll(tx: Tx, publicId: string): Promise<LockedPoll | null> {
  const rows = await tx.$queryRaw<LockedPoll[]>`
    SELECT "id", "status"::text AS "status", "require_account"
    FROM "poll" WHERE "public_id" = ${publicId} FOR SHARE`;
  return rows[0] ?? null;
}

export async function submitResponse(
  publicId: string,
  respondent: Respondent,
  choices: readonly string[],
  pseudonym: string | null,
  clock: ParisClock,
): Promise<ActionResult<{ pollId: string; created: boolean }>> {
  // Deux soumissions simultanées du même répondant : la seconde bute sur
  // l'unicité, puis se rejoue en mise à jour.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { result, digest } = await prisma.$transaction(async (tx) => {
        const written = await writeResponse(tx, publicId, respondent, choices, pseudonym, clock);
        // Une NOUVELLE réponse programme le résumé du créateur (FR-041), dans
        // la même transaction : il n'existe que si la réponse existe. Sa
        // propre réponse ne le programme pas.
        const userId = respondent.kind === 'user' ? respondent.userId : null;
        const scheduled =
          written.ok && written.data.created ? await scheduleOwnerDigest(tx, written.data.pollId, userId) : null;
        return { result: written, digest: scheduled };
      });
      if (digest) deliverSoon(digest.id, digest.sendAfter);
      return result;
    } catch (error) {
      const conflict = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      if (!conflict || attempt === 1) throw error;
    }
  }
  throw new Error('inaccessible');
}

async function writeResponse(
  tx: Tx,
  publicId: string,
  respondent: Respondent,
  choices: readonly string[],
  pseudonym: string | null,
  clock: ParisClock,
): Promise<ActionResult<{ pollId: string; created: boolean }>> {
  const poll = await lockPoll(tx, publicId);
  if (!poll) return fail({ code: 'NOT_FOUND' });
  if (poll.status !== 'OPEN') return fail({ code: 'POLL_CLOSED' });
  if (poll.require_account && respondent.kind !== 'user') return fail({ code: 'ACCOUNT_REQUIRED' });

  const pollDays = await tx.pollDay.findMany({
    where: { pollId: poll.id },
    select: { id: true, day: true, slots: { select: { id: true, startMinute: true } } },
  });
  const byDay = new Map(pollDays.map((d) => [dayFromDate(d.day), d]));
  const structure = new Map(pollDays.map((d) => [dayFromDate(d.day), d.slots.map((slot) => slot.startMinute)]));
  const chosen = validateChoices(choices, structure, clock);
  if (!chosen.ok) {
    // Un sondage de jours entiers garde son message : on n'y parle pas d'horaire.
    const timed = pollDays.some((d) => d.slots.length > 0);
    const error = chosen.error === 'no_choice' && !timed ? 'no_day' : chosen.error;
    return fail({ code: 'VALIDATION', fields: { days: RULE_MESSAGES[error] } });
  }

  const existing = await tx.response.findFirst({
    where: { pollId: poll.id, ...respondentFilter(respondent) },
    select: {
      id: true,
      votes: { select: { pollDay: { select: { day: true } }, pollSlot: { select: { startMinute: true } } } },
    },
  });
  // Ce que la réponse portait décide de ce qu'elle garde : un vote sur une
  // proposition passée, un vote de jour entier resté entier (FR-015, FR-025).
  const stored: StoredVote[] = (existing?.votes ?? []).map((vote) => ({
    day: dayFromDate(vote.pollDay.day),
    minute: vote.pollSlot?.startMinute ?? null,
  }));
  const votes = resolveVotes(stored, chosen.value, structure, clock);

  let responseId: string;
  if (existing) {
    responseId = existing.id;
    await tx.response.update({
      where: { id: existing.id },
      data: { pseudonym: respondent.kind === 'device' ? pseudonym : null, updatedAt: new Date() },
    });
    await tx.vote.deleteMany({ where: { responseId } });
  } else {
    const created = await tx.response.create({
      data: {
        pollId: poll.id,
        userId: respondent.kind === 'user' ? respondent.userId : null,
        pseudonym: respondent.kind === 'device' ? pseudonym : null,
        deviceTokenHash: respondent.kind === 'device' ? respondent.deviceTokenHash : null,
      },
      select: { id: true },
    });
    responseId = created.id;
  }

  await tx.vote.createMany({
    data: votes.map(({ day, minute }) => {
      const pollDay = byDay.get(day)!;
      return {
        responseId,
        pollDayId: pollDay.id,
        pollSlotId: minute === null ? null : pollDay.slots.find((slot) => slot.startMinute === minute)!.id,
      };
    }),
  });
  return ok({ pollId: poll.id, created: !existing });
}

/** Retire la réponse de ce répondant, et elle seule (FR-019). */
export async function withdrawResponse(
  publicId: string,
  respondent: Respondent,
): Promise<ActionResult<{ pollId: string }>> {
  return prisma.$transaction(async (tx) => {
    const poll = await lockPoll(tx, publicId);
    if (!poll) return fail({ code: 'NOT_FOUND' });
    if (poll.status !== 'OPEN') return fail({ code: 'POLL_CLOSED' });
    const { count } = await tx.response.deleteMany({ where: { pollId: poll.id, ...respondentFilter(respondent) } });
    if (count === 0) return fail({ code: 'NOT_FOUND' });
    return ok({ pollId: poll.id });
  });
}
