import { fail, ok, type ActionResult } from '@/lib/action-result';
import { dayFromDate } from '@/lib/paris-day';
import { applyTransition, type Transition } from '@/lib/poll-state';
import { slotKey, type ChoiceKey } from '@/lib/slots';
import { prisma } from '@/server/db/client';
import { deliverSoon } from '@/server/notifications/outbox';
import { enqueueRetainedDayAnnouncements } from '@/server/notifications/retained-day';
import { lockOwnedPoll } from './owner-lock';

/**
 * Clore, désigner les dates retenues, rouvrir (FR-026, FR-042 ;
 * spécification 003, FR-022).
 *
 * La transition est décidée par `lib/poll-state` sur l'état relu SOUS VERROU :
 * deux clôtures simultanées n'en appliquent qu'une, et l'annonce des dates
 * retenues n'est mise en file qu'une fois, dans la même transaction.
 *
 * Une date retenue est une PROPOSITION : un jour entier, ou un horaire. Un
 * jour à horaires ne se retient pas sans heure - sa clé n'est pas parmi les
 * propositions du sondage.
 */
export async function transitionPoll(
  ownerId: string,
  publicId: string,
  transition: Transition,
): Promise<ActionResult<{ pollId: string }>> {
  const result = await prisma.$transaction(async (tx) => {
    const poll = await lockOwnedPoll(tx, ownerId, publicId);
    if (!poll) return { outcome: fail({ code: 'NOT_FOUND' }), emails: [] };

    const days = await tx.pollDay.findMany({
      where: { pollId: poll.id },
      select: {
        id: true,
        day: true,
        slots: { select: { id: true, startMinute: true } },
        retained: { select: { pollSlot: { select: { startMinute: true } } } },
      },
    });
    // Chaque proposition du sondage, et les lignes qui la portent.
    const targets = new Map<ChoiceKey, { pollDayId: string; pollSlotId: string | null }>();
    const retained: ChoiceKey[] = [];
    for (const d of days) {
      const day = dayFromDate(d.day);
      if (d.slots.length === 0) targets.set(day, { pollDayId: d.id, pollSlotId: null });
      for (const slot of d.slots) targets.set(slotKey(day, slot.startMinute), { pollDayId: d.id, pollSlotId: slot.id });
      for (const { pollSlot } of d.retained) retained.push(pollSlot ? slotKey(day, pollSlot.startMinute) : day);
    }

    const decided = applyTransition({ status: poll.status, retained }, transition, {
      propositions: new Set(targets.keys()),
      multiple: poll.multipleRetainedDays,
    });
    if (!decided.ok) {
      const outcome =
        decided.error === 'NOT_A_PROPOSITION'
          ? fail({
              code: 'VALIDATION',
              fields: {
                retainedDays: days.some((d) => d.slots.length > 0)
                  ? 'Choisissez parmi les jours et les horaires proposés.'
                  : 'Choisissez parmi les jours proposés.',
              },
            })
          : decided.error === 'SINGLE_RETAINED_DAY'
            ? fail({ code: 'VALIDATION', fields: { retainedDays: 'Ce sondage ne retient qu’une date.' } })
            : fail({ code: 'NOT_FOUND' });
      return { outcome, emails: [] };
    }

    const { next } = decided;
    // Les jours retenus partent AVANT la réouverture : leur clé tient à l'état
    // clos du sondage. Ils reviennent après la clôture, pour la même raison.
    await tx.retainedDay.deleteMany({ where: { pollId: poll.id } });
    await tx.poll.update({
      where: { id: poll.id },
      data: {
        status: next.status,
        closedAt: next.status === 'CLOSED' ? (poll.status === 'CLOSED' ? undefined : new Date()) : null,
      },
    });
    if (next.retained.length > 0) {
      await tx.retainedDay.createMany({
        data: next.retained.map((key) => ({ pollId: poll.id, ...targets.get(key)! })),
      });
    }
    const emails = decided.announce ? await enqueueRetainedDayAnnouncements(tx, poll, decided.announce) : [];
    return { outcome: ok({ pollId: poll.id }), emails };
  });

  // Après la validation : les annonces n'existent que si la transition a eu lieu.
  for (const email of result.emails) deliverSoon(email.id, email.sendAfter);
  return result.outcome;
}

export const closePoll = (ownerId: string, publicId: string, retained: readonly ChoiceKey[]) =>
  transitionPoll(ownerId, publicId, { kind: 'close', retained });

export const setRetainedDays = (ownerId: string, publicId: string, retained: readonly ChoiceKey[]) =>
  transitionPoll(ownerId, publicId, { kind: 'setRetained', retained });

export const reopenPoll = (ownerId: string, publicId: string) => transitionPoll(ownerId, publicId, { kind: 'reopen' });
