import { Prisma } from '@prisma/client';
import { fail, ok, type ActionResult } from '@/lib/action-result';
import { dateFromDay, dayFromDate, type Day } from '@/lib/paris-day';
import { validateProposedDays, validateProposedSlots } from '@/lib/poll-rules';
import { parseChoiceKey, parseSlotSpec, slotKey, type ParisClock } from '@/lib/slots';
import { RULE_MESSAGES } from '@/lib/validation';
import { prisma } from '@/server/db/client';
import { cancelPendingForPoll } from '@/server/notifications/outbox';
import { lockOwnedPoll } from './owner-lock';

/**
 * Ce que le créateur change à son sondage (FR-025, FR-027, FR-039, FR-040 ;
 * spécification 003, FR-024 à FR-028, FR-032, FR-036).
 *
 * Chaque écriture porte le propriétaire dans sa condition : pour qui n'est pas
 * le créateur, le sondage est introuvable. Chaque fonction rend l'identifiant
 * INTERNE du sondage, pour que l'appelant prévienne les pages ouvertes.
 */

type Owned = ActionResult<{ pollId: string }>;
const NOT_FOUND = { code: 'NOT_FOUND' } as const;

export async function updatePollDetails(
  ownerId: string,
  publicId: string,
  input: { title: string; description: string | null },
): Promise<Owned> {
  const poll = await prisma.poll.findFirst({ where: { publicId, ownerId }, select: { id: true } });
  if (!poll) return fail(NOT_FOUND);
  const { count } = await prisma.poll.updateMany({
    where: { id: poll.id, ownerId },
    data: { title: input.title, description: input.description },
  });
  return count === 0 ? fail(NOT_FOUND) : ok({ pollId: poll.id });
}

/** Ce qu'une transaction annule en levant : le premier refus, rendu tel quel à l'appelant. */
class Refusal extends Error {
  constructor(readonly outcome: Owned) {
    super('refus');
  }
}

/**
 * Change les jours proposés d'un seul geste (FR-027) : ajoute `add` - doublons
 * ignorés, aucun jour passé, au plus 366 en tout - et retire `remove`, des
 * jours SANS vote. Tout ou rien : un seul refus, et rien n'est écrit.
 *
 * Chaque retrait est conditionnel dans l'ordre même (`NOT EXISTS` un vote),
 * et la clé étrangère différée des votes le rattrape à la validation si un
 * vote s'est glissé entre-temps : jamais un vote n'est effacé par un retrait
 * de jour. `DAY_HAS_VOTES` nomme le jour, pour que le créateur sache lequel.
 */
export async function changePollDays(
  ownerId: string,
  publicId: string,
  change: { add: readonly string[]; remove: readonly string[] },
  today: Day,
): Promise<Owned> {
  try {
    return await prisma.$transaction(async (tx) => {
      const poll = await lockOwnedPoll(tx, ownerId, publicId);
      if (!poll) return fail(NOT_FOUND);
      const existing = await tx.pollDay.findMany({
        where: { pollId: poll.id },
        select: { id: true, day: true, retained: { select: { pollDayId: true } } },
      });
      const byDay = new Map(existing.map((d) => [dayFromDate(d.day), d.id]));
      // Retenu lui-même, ou par un de ses horaires : le jour ne se retire pas.
      const retained = new Set(existing.filter((d) => d.retained.length > 0).map((d) => d.id));

      const remove = new Set(change.remove);
      const targets: Array<{ day: Day; id: string }> = [];
      for (const day of remove) {
        const id = byDay.get(day);
        if (!id) return fail(NOT_FOUND);
        if (retained.has(id)) {
          return fail({ code: 'VALIDATION', fields: { _form: 'Une date retenue ne peut pas être retirée.' } });
        }
        targets.push({ day, id });
      }

      const kept = new Set([...byDay.keys()].filter((day) => !remove.has(day)));
      const fresh = change.add.length > 0 ? validateProposedDays(change.add, today, kept) : null;
      if (fresh && !fresh.ok) return fail({ code: 'VALIDATION', fields: { days: RULE_MESSAGES[fresh.error] } });
      if (kept.size + (fresh?.value.length ?? 0) === 0) return fail({ code: 'LAST_DAY' });

      for (const target of targets) {
        const removed = await tx.$executeRaw`
          DELETE FROM "poll_day" WHERE "id" = ${target.id}::uuid
          AND NOT EXISTS (SELECT 1 FROM "vote" WHERE "poll_day_id" = ${target.id}::uuid)`;
        // Lever annule les retraits déjà faits : tout ou rien.
        if (removed === 0) throw new Refusal(fail({ code: 'DAY_HAS_VOTES', day: target.day }));
      }
      if (fresh && fresh.value.length > 0) {
        await tx.pollDay.createMany({ data: fresh.value.map((day) => ({ pollId: poll.id, day: dateFromDay(day) })) });
      }
      return ok({ pollId: poll.id });
    });
  } catch (error) {
    if (error instanceof Refusal) return error.outcome;
    // La contrainte différée a refusé à la validation : un vote est arrivé.
    // Le verrou du sondage l'empêche en principe ; le jour n'est ici qu'estimé.
    if (isForeignKeyViolation(error)) return fail({ code: 'DAY_HAS_VOTES', day: [...change.remove].sort()[0] ?? '' });
    throw error;
  }
}

function isForeignKeyViolation(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code === 'P2003';
  return error instanceof Error && /foreign key|23503/i.test(error.message);
}

/**
 * Change les horaires d'un sondage d'un seul geste (spécification 003,
 * FR-024, FR-032, FR-036) : ajoute `add`, retire `remove`, change la durée de
 * `durations`. Tout ou rien : un seul refus, et rien n'est écrit.
 *
 * Cette fonction n'écrit JAMAIS dans les votes. Ajouter un horaire à un jour
 * entier déjà voté est permis : les votes de ce jour valent pour chacun de ses
 * horaires, à la lecture (FR-025). Un horaire ne se retire que si aucun
 * répondant ne l'a coché lui-même - un vote hérité du jour entier ne l'en
 * empêche pas, il reste acquis au jour. Le retrait est conditionnel dans
 * l'ordre même (`NOT EXISTS` un vote sur cet horaire), et la clé étrangère
 * différée des votes le rattrape à la validation.
 *
 * La durée est une information : elle se change même sur un horaire coché ou
 * retenu. L'heure de début, elle, ne se change pas : on retire, puis on ajoute.
 */
export async function changePollSlots(
  ownerId: string,
  publicId: string,
  change: { add: readonly string[]; remove: readonly string[]; durations: readonly string[] },
  clock: ParisClock,
): Promise<Owned> {
  const invalid = (message: string) => fail({ code: 'VALIDATION', fields: { slots: message } });
  try {
    return await prisma.$transaction(async (tx) => {
      const poll = await lockOwnedPoll(tx, ownerId, publicId);
      if (!poll) return fail(NOT_FOUND);
      const days = await tx.pollDay.findMany({
        where: { pollId: poll.id },
        select: {
          id: true,
          day: true,
          slots: { select: { id: true, startMinute: true } },
          retained: { select: { pollSlotId: true } },
        },
      });
      const byDay = new Map(days.map((d) => [dayFromDate(d.day), d]));
      const slotOf = (key: string) => {
        const parsed = parseChoiceKey(key);
        const day = parsed ? byDay.get(parsed.day) : undefined;
        return day?.slots.find((slot) => slot.startMinute === parsed?.minute) ?? null;
      };

      const removed = new Set<string>();
      const targets: Array<{ key: string; id: string }> = [];
      for (const key of new Set(change.remove)) {
        const slot = slotOf(key);
        if (!slot) return fail(NOT_FOUND);
        if (days.some((d) => d.retained.some((r) => r.pollSlotId === slot.id))) {
          return invalid('Un horaire retenu ne peut pas être retiré.');
        }
        removed.add(slot.id);
        targets.push({ key, id: slot.id });
      }

      const durations: Array<{ id: string; duration: number | null }> = [];
      for (const spec of change.durations) {
        const parsed = parseSlotSpec(spec);
        if (!parsed) return invalid(RULE_MESSAGES.invalid_duration);
        const slot = slotOf(slotKey(parsed.day, parsed.minute));
        if (!slot || removed.has(slot.id)) return fail(NOT_FOUND);
        durations.push({ id: slot.id, duration: parsed.duration });
      }

      // Les horaires gardés comptent pour les doublons et le plafond.
      const kept = new Map(
        days.map((d) => [
          dayFromDate(d.day),
          d.slots.filter((slot) => !removed.has(slot.id)).map((slot) => slot.startMinute),
        ]),
      );
      const fresh = validateProposedSlots(change.add, new Set(byDay.keys()), clock, kept);
      if (!fresh.ok) {
        // Un jour étranger au sondage est, pour qui l'envoie, introuvable.
        const foreign = change.add.some((spec) => !byDay.has(spec.slice(0, 10)));
        return fresh.error === 'invalid_slot' && foreign ? fail(NOT_FOUND) : invalid(RULE_MESSAGES[fresh.error]);
      }
      for (const slot of fresh.value) {
        // Un jour retenu « entier » ne reçoit pas d'horaire : la date retenue deviendrait ambiguë.
        if (byDay.get(slot.day)!.retained.some((r) => r.pollSlotId === null)) {
          return invalid('Ce jour est une date retenue : changez-la avant de lui donner des horaires.');
        }
      }

      for (const target of targets) {
        const deleted = await tx.$executeRaw`
          DELETE FROM "poll_slot" WHERE "id" = ${target.id}::uuid
          AND NOT EXISTS (SELECT 1 FROM "vote" WHERE "poll_slot_id" = ${target.id}::uuid)`;
        // Lever annule les retraits déjà faits : tout ou rien.
        if (deleted === 0) throw new Refusal(fail({ code: 'SLOT_HAS_VOTES', slot: target.key }));
      }
      for (const { id, duration } of durations) {
        await tx.pollSlot.update({ where: { id }, data: { durationMinutes: duration } });
      }
      if (fresh.value.length > 0) {
        await tx.pollSlot.createMany({
          data: fresh.value.map((slot) => ({
            pollDayId: byDay.get(slot.day)!.id,
            startMinute: slot.minute,
            durationMinutes: slot.duration,
          })),
        });
      }
      return ok({ pollId: poll.id });
    });
  } catch (error) {
    if (error instanceof Refusal) return error.outcome;
    // La contrainte différée a refusé à la validation : un vote est arrivé.
    // Le verrou du sondage l'empêche en principe ; l'horaire n'est ici qu'estimé.
    if (isForeignKeyViolation(error)) return fail({ code: 'SLOT_HAS_VOTES', slot: [...change.remove].sort()[0] ?? '' });
    throw error;
  }
}

/**
 * Options du sondage (FR-040, FR-041, décision 039). Désactiver le résumé
 * annule celui en attente ; un sondage qui a retenu plusieurs dates les garde
 * toutes, ou n'en garde qu'une avant de revenir à une seule.
 */
export async function setPollOptions(
  ownerId: string,
  publicId: string,
  options: { requireAccount: boolean; notifyOwner: boolean; multipleRetainedDays: boolean; resultsBeforeVote: boolean },
): Promise<Owned> {
  return prisma.$transaction(async (tx) => {
    const poll = await lockOwnedPoll(tx, ownerId, publicId);
    if (!poll) return fail(NOT_FOUND);
    if (!options.multipleRetainedDays && (await tx.retainedDay.count({ where: { pollId: poll.id } })) > 1) {
      return fail({
        code: 'VALIDATION',
        fields: { _form: 'Plusieurs dates sont retenues : n’en gardez qu’une avant de décocher « Plusieurs dates retenues ».' },
      });
    }
    await tx.poll.update({ where: { id: poll.id }, data: options });
    if (!options.notifyOwner) {
      await tx.emailOutbox.updateMany({
        where: { pollId: poll.id, template: 'OWNER_DIGEST', status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
    }
    return ok({ pollId: poll.id });
  });
}

/** Supprime la réponse d'un participant (FR-039). */
export async function deleteResponse(ownerId: string, publicId: string, responseId: string): Promise<Owned> {
  const poll = await prisma.poll.findFirst({ where: { publicId, ownerId }, select: { id: true } });
  if (!poll) return fail(NOT_FOUND);
  const { count } = await prisma.response.deleteMany({ where: { id: responseId, poll: { id: poll.id, ownerId } } });
  return count === 0 ? fail(NOT_FOUND) : ok({ pollId: poll.id });
}

/** Supprime le sondage, ses jours, réponses et votes ; annule ses emails en attente (FR-025). */
export async function deletePoll(ownerId: string, publicId: string): Promise<Owned> {
  return prisma.$transaction(async (tx) => {
    const poll = await lockOwnedPoll(tx, ownerId, publicId);
    if (!poll) return fail(NOT_FOUND);
    await cancelPendingForPoll(poll.id, tx);
    await tx.poll.delete({ where: { id: poll.id } });
    return ok({ pollId: poll.id });
  });
}
