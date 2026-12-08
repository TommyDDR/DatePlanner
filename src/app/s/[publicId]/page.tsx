import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SITE_URL } from '@/config/identity';
import { CopyLink } from '@/components/copy-link';
import type { DayBadge } from '@/components/date-picker';
import { LivePoll } from '@/components/live-poll';
import { MarkSeen } from '@/components/mark-seen';
import { POLL_LIMITS } from '@/config/limits';
import { votersSummary, type Availability, type Voter } from '@/lib/availability';
import { acceptsChoices, seesResults } from '@/lib/poll-rules';
import { durationOf, formatChoiceLong, formatSlot, parisClock, slotKey, startsByDay } from '@/lib/slots';
import { readDeviceTokenHash } from '@/server/auth/device';
import { getSessionUser } from '@/server/auth/session';
import {
  getOwnResponse,
  getPollByPublicId,
  getPollSynthesis,
  listResponsesForOwner,
  listSlotLocks,
} from '@/server/polls/read';
import { AvailabilityList } from './_sections/availability-list';
import { OwnerPanel } from './_sections/owner-panel';
import { ParticipantCount } from './_sections/participant-count';
import { ResponseForm } from './_sections/response-form';

type Params = Promise<{ publicId: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const poll = await getPollByPublicId((await params).publicId);
  // Hors index dans tous les cas (FR-037).
  return { title: poll ? poll.title : 'Introuvable', robots: { index: false, follow: false } };
}

const NO_VOTES: Availability = { choices: [], days: [] };

/**
 * Les votants qu'une bulle nomme, et combien d'autres elle ne nomme pas : le
 * reste ne quitte pas le serveur. Un sondage de soixante jours à trois
 * horaires et cent répondants ferait sinon voyager dix-huit mille noms pour
 * n'en montrer que vingt par horaire (spécification 003, SC-009).
 */
function bounded(voters: readonly Voter[], limit: number = POLL_LIMITS.votersShown): { voters: Voter[]; others: number } {
  const { shown, others } = votersSummary(voters, limit);
  return { voters: shown, others };
}

/**
 * Une bulle nomme une vingtaine de personnes, qu'elle porte un jour entier ou
 * plusieurs horaires : ceux-ci se partagent la place, trois noms au moins
 * chacun.
 */
function perGroup(groups: number): number {
  return Math.max(3, Math.ceil(POLL_LIMITS.votersShown / groups));
}

export default async function PollPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ publicId }, query] = await Promise.all([params, searchParams]);
  const poll = await getPollByPublicId(publicId);
  if (!poll) notFound();

  const user = await getSessionUser();
  const isOwner = user?.id === poll.ownerId;
  const shareUrl = `${SITE_URL}/s/${poll.publicId}`;
  // L'heure de Paris, lue une fois : un horaire dont l'heure est atteinte est passé.
  const clock = parisClock(new Date());
  const today = clock.day;
  const structure = new Map(poll.days.map((day) => [day, [] as number[]]));
  for (const [day, starts] of startsByDay(poll.slots)) structure.set(day, starts);

  // Connecté : la réponse du compte ; sans session : celle de l'appareil.
  const deviceTokenHash = user ? null : await readDeviceTokenHash();
  const [own, synthesis] = await Promise.all([
    getOwnResponse(poll.id, user ? { userId: user.id } : deviceTokenHash ? { deviceTokenHash } : null, poll.slots),
    getPollSynthesis(poll.id, poll.slots),
  ]);
  const accepting = acceptsChoices(poll.status, structure, clock);
  // Résultats masqués avant le vote (décision 048) : rien de la synthèse ne
  // quitte le serveur, ni pastille ni nom.
  const resultsVisible = seesResults(
    { resultsBeforeVote: poll.resultsBeforeVote, accepting },
    { isOwner, hasResponded: own !== null },
  );
  const availability = resultsVisible ? synthesis : NO_VOTES;

  const badges: Record<string, DayBadge> = Object.fromEntries(
    availability.days.map(({ day, count, voters, groups }) => [
      day,
      {
        count,
        ...bounded(voters),
        // Un jour à horaires : ses votants, horaire par horaire (FR-018).
        groups: groups?.map((group) => ({
          label: formatSlot({ minute: group.minute, duration: durationOf(poll.slots, slotKey(day, group.minute)) }),
          count: group.count,
          ...bounded(group.voters, perGroup(groups.length)),
        })),
      },
    ]),
  );
  // Les votes de chaque horaire, pour les cases de « Horaires proposés ».
  const slotCounts: Record<string, Record<number, number>> = {};
  for (const choice of availability.choices) {
    if (choice.minute !== null) (slotCounts[choice.day] ??= {})[choice.minute] = choice.count;
  }
  const markedMonths = [...new Set(poll.days.map((day) => day.slice(0, 7)))];
  const created = isOwner && query.cree === '1';
  // Les réponses à modérer : lues pour le SEUL créateur, filtre dans la requête.
  const moderated = isOwner && user ? await listResponsesForOwner(user.id, poll.id) : [];
  // Les horaires qu'un répondant a cochés lui-même, et ne se retirent donc plus : pour le SEUL créateur.
  const slotLocks = isOwner && user ? await listSlotLocks(user.id, poll.id) : {};
  // Le créateur et un répondant connecté retrouvent ce sondage dans « Mes sondages ».
  const listed = user !== null && (isOwner || own !== null);

  return (
    <article className="mx-auto flex max-w-4xl flex-col gap-8 px-4 py-10 sm:px-6 sm:py-14">
      <LivePoll publicId={poll.publicId} />
      {listed ? <MarkSeen publicId={poll.publicId} version={poll.activityAt.toISOString()} /> : null}

      {created ? (
        <section aria-labelledby="sondage-cree" className="surface-raised flex flex-col gap-4 p-5 sm:p-6">
          <h2 id="sondage-cree" className="text-lg font-semibold">
            Sondage créé : partagez-le
          </h2>
          <p className="text-sm text-[var(--color-text-muted)]">
            Envoyez ce lien à vos invités. Ils pourront répondre sans créer de compte.
          </p>
          <CopyLink url={shareUrl} />
        </section>
      ) : null}

      <header className="flex flex-col gap-3">
        <p className="label-tech">Sondage de dates</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{poll.title}</h1>
        {poll.description ? (
          <p className="max-w-2xl whitespace-pre-line text-[var(--color-text-muted)]">{poll.description}</p>
        ) : null}
        <ParticipantCount count={poll.respondents} />
      </header>

      {poll.status === 'CLOSED' ? (
        <section
          aria-label="Sondage clos"
          data-testid="bandeau-clos"
          className="flex flex-col gap-1 rounded-[var(--radius-card)] border border-[var(--color-rule-strong)] p-4 sm:flex-row sm:items-center sm:gap-4"
        >
          <p className="label-tech">Sondage clos</p>
          {poll.retained.length > 0 ? (
            <p className="flex flex-wrap items-center gap-2">
              {poll.retained.length > 1 ? 'Dates retenues :' : 'Date retenue :'}
              {poll.retained.map((key) => (
                <span
                  key={key}
                  className="rounded-full bg-[var(--color-retained)] px-3 py-1 font-semibold text-[var(--color-on-retained)] first-letter:uppercase"
                >
                  {formatChoiceLong(key, durationOf(poll.slots, key))}
                </span>
              ))}
            </p>
          ) : (
            <p className="text-[var(--color-text-muted)]">Le créateur a arrêté les réponses.</p>
          )}
        </section>
      ) : null}

      <section aria-labelledby="votre-reponse" className="surface flex flex-col gap-5 p-4 sm:p-6">
        <h2 id="votre-reponse" className="text-lg font-semibold">
          {own ? 'Votre réponse' : 'Répondre'}
        </h2>
        <ResponseForm
          publicId={poll.publicId}
          pollDays={poll.days}
          slots={poll.slots}
          clock={clock}
          accepting={accepting}
          closed={poll.status === 'CLOSED'}
          requireAccount={poll.requireAccount}
          user={user ? { displayName: user.displayName } : null}
          existing={own}
          badges={badges}
          slotCounts={slotCounts}
          resultsVisible={resultsVisible}
          markedMonths={markedMonths}
          retainedDays={poll.retainedDays}
        />
      </section>

      <section aria-labelledby="meilleures-dates" className="flex flex-col gap-3">
        <h2 id="meilleures-dates" className="text-lg font-semibold">
          Meilleures dates
        </h2>
        {resultsVisible ? (
          <AvailabilityList availability={availability.choices} retained={poll.retained} slots={poll.slots} />
        ) : (
          <p className="text-sm text-[var(--color-text-muted)]" data-testid="resultats-masques">
            Les réponses des autres s’afficheront une fois la vôtre enregistrée.
          </p>
        )}
      </section>

      {isOwner ? (
        <OwnerPanel
          publicId={poll.publicId}
          shareUrl={shareUrl}
          title={poll.title}
          description={poll.description}
          status={poll.status}
          retained={poll.retained}
          days={poll.days}
          slots={poll.slots}
          slotLocks={slotLocks}
          slotCounts={slotCounts}
          clock={clock}
          badges={badges}
          responses={moderated.map(({ id, name, account }) => ({ id, name, account }))}
          requireAccount={poll.requireAccount}
          notifyOwner={poll.notifyOwner}
          multipleRetainedDays={poll.multipleRetainedDays}
          resultsBeforeVote={poll.resultsBeforeVote}
          today={today}
          showShare={!created}
        />
      ) : null}
    </article>
  );
}
