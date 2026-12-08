import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { fail, ok, type ActionResult } from '@/lib/action-result';
import { dateFromDay } from '@/lib/paris-day';
import { validateProposedDays, validateProposedSlots } from '@/lib/poll-rules';
import type { ParisClock } from '@/lib/slots';
import { RULE_MESSAGES } from '@/lib/validation';
import { prisma } from '@/server/db/client';

/**
 * Création d'un sondage (FR-007 à FR-012 ; spécification 003, FR-001 à FR-006).
 *
 * Les jours et les horaires sont revalidés ICI avec l'heure de Paris, même
 * s'ils l'ont été dans le navigateur : le serveur décide (constitution II).
 */

export type CreatePollInput = {
  title: string;
  description: string | null;
  days: readonly string[];
  /** Les horaires des jours qui en ont : `AAAA-MM-JJTHH:MM`, suivi de `/minutes` avec une durée. */
  slots?: readonly string[];
  requireAccount: boolean;
  notifyOwner: boolean;
  multipleRetainedDays: boolean;
  resultsBeforeVote: boolean;
};

/** 128 bits aléatoires en base64url : 22 caractères, impossibles à deviner (FR-012). */
export function newPublicId(): string {
  return randomBytes(16).toString('base64url');
}

export async function createPoll(
  ownerId: string,
  input: CreatePollInput,
  clock: ParisClock,
): Promise<ActionResult<{ publicId: string }>> {
  const days = validateProposedDays(input.days, clock.day);
  if (!days.ok) return fail({ code: 'VALIDATION', fields: { days: RULE_MESSAGES[days.error] } });
  // Un horaire ne se pose que sur un jour du sondage : le moindre refus, et
  // rien n'est créé.
  const slots = validateProposedSlots(input.slots ?? [], new Set(days.value), clock);
  if (!slots.ok) return fail({ code: 'VALIDATION', fields: { slots: RULE_MESSAGES[slots.error] } });

  // Une collision sur 128 bits n'arrive pas ; la contrainte d'unicité reste
  // pourtant la seule garantie, et un nouvel essai coûte une ligne.
  for (let attempt = 0; attempt < 3; attempt++) {
    const publicId = newPublicId();
    const now = new Date();
    try {
      await prisma.poll.create({
        data: {
          publicId,
          ownerId,
          title: input.title,
          description: input.description,
          requireAccount: input.requireAccount,
          notifyOwner: input.notifyOwner,
          multipleRetainedDays: input.multipleRetainedDays,
          resultsBeforeVote: input.resultsBeforeVote,
          ownerDigestCursor: now,
          // Le créateur connaît ce qu'il vient de créer : rien de nouveau pour lui.
          activityAt: now,
          ownerSeenAt: now,
          days: {
            create: days.value.map((day) => ({
              day: dateFromDay(day),
              slots: {
                create: slots.value
                  .filter((slot) => slot.day === day)
                  .map((slot) => ({ startMinute: slot.minute, durationMinutes: slot.duration })),
              },
            })),
          },
        },
      });
      return ok({ publicId });
    } catch (error) {
      const collision =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        JSON.stringify(error.meta ?? {}).includes('public_id');
      if (!collision) throw error;
    }
  }
  throw new Error('Impossible de tirer un identifiant public libre.');
}
