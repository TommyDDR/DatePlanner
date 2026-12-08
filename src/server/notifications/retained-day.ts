import { formatChoiceLong, parseChoiceKey, type ChoiceKey } from '@/lib/slots';
import { prisma, type Tx } from '@/server/db/client';
import { RETAINED_OF_DAY, retainedChoices } from '@/server/polls/read';
import { registerComposer } from './compose';
import { absoluteUrl, button, layout, paragraph, textFooter } from './templates';

/**
 * L'annonce des dates retenues (FR-042, contracts/emails.md ; spécification
 * 003, FR-023).
 *
 * Un email par répondant CONNECTÉ - le service ne connaît pas l'adresse d'un
 * pseudo -, dédoublonné, créateur exclu. Mis en file DANS la transaction de la
 * clôture : il n'existe que si la clôture a eu lieu. Il porte TOUTES les dates
 * retenues, triées : des propositions, un jour entier ou un horaire.
 */
export async function enqueueRetainedDayAnnouncements(
  tx: Tx,
  poll: { id: string; ownerId: string },
  choices: readonly ChoiceKey[],
): Promise<Array<{ id: string; sendAfter: Date }>> {
  const respondents = await tx.response.findMany({
    where: { pollId: poll.id, userId: { not: null, notIn: [poll.ownerId] } },
    select: { user: { select: { email: true } } },
    distinct: ['userId'],
  });
  const created: Array<{ id: string; sendAfter: Date }> = [];
  for (const { user } of respondents) {
    if (!user) continue;
    created.push(
      await tx.emailOutbox.create({
        // `days` : le nom date d'avant les horaires ; ce sont des propositions.
        data: { to: user.email, template: 'RETAINED_DAY', pollId: poll.id, payload: { days: [...choices] } },
        select: { id: true, sendAfter: true },
      }),
    );
  }
  return created;
}

/** Les propositions d'une annonce. `{ day }` : une annonce mise en file avant les dates multiples. */
function announcedChoices(payload: unknown): ChoiceKey[] | null {
  const { days, day } = (payload ?? {}) as { days?: unknown; day?: unknown };
  if (Array.isArray(days) && days.length > 0 && days.every((d) => typeof d === 'string')) return [...days].sort();
  return typeof day === 'string' ? [day] : null;
}

/**
 * Composé au départ : si le sondage a été rouvert, ou ses dates changées
 * entre-temps, l'annonce ne dit plus la vérité et elle est annulée - les
 * nouvelles dates ont leur propre annonce. L'heure et la durée d'un horaire
 * sont relues ici : une durée corrigée depuis la clôture part juste.
 */
registerComposer('RETAINED_DAY', async (entry) => {
  const announced = announcedChoices(entry.payload);
  if (!entry.pollId || !announced) return null;
  const poll = await prisma.poll.findUnique({
    where: { id: entry.pollId },
    select: {
      publicId: true,
      title: true,
      status: true,
      days: { where: { retained: { some: {} } }, orderBy: { day: 'asc' }, select: RETAINED_OF_DAY },
    },
  });
  if (!poll || poll.status !== 'CLOSED') return null;
  const retained = retainedChoices(poll.days);
  if (retained.map((choice) => choice.key).join(',') !== announced.join(',')) return null;

  const link = absoluteUrl(`/s/${poll.publicId}`);
  const when = retained.map(({ key, duration }) => formatChoiceLong(key, duration));
  // Une heure se lit à Paris : on le dit une fois, quand une date en porte une.
  const timed = retained.some(({ key }) => parseChoiceKey(key)?.minute != null);
  const zone = timed ? ' (heure de Paris)' : '';
  const subject =
    retained.length === 1
      ? `Date retenue pour « ${poll.title} » : ${when[0]}`
      : `${retained.length} dates retenues pour « ${poll.title} »`;
  const sentence =
    retained.length === 1
      ? `La date retenue pour « ${poll.title} » est le ${when[0]}${zone}.`
      : [`Les dates retenues pour « ${poll.title} » sont${zone} :`, ...when.map((day) => `- le ${day}`)].join('\n');
  return {
    subject,
    text: ['Bonjour,', '', sentence, '', `Voir le sondage : ${link}`, textFooter()].join('\n'),
    html: layout([paragraph('Bonjour,'), paragraph(sentence), button(link, 'Voir le sondage')].join('')),
  };
});
