import { POLL_LIMITS } from '@/config/limits';
import { bestDays, voteCountLabel, votersSummary, type ChoiceAvailability } from '@/lib/availability';
import { durationOf, formatChoiceLong, formatChoiceShort, type ChoiceKey, type SlotsOfPoll } from '@/lib/slots';

/**
 * « Meilleures dates » (FR-021, research.md R9, décision 049 ; spécification
 * 003, FR-019).
 *
 * Toujours visible sous le calendrier : c'est elle qui sert l'écran tactile,
 * où le toucher d'un jour reste réservé à la sélection, et les lecteurs
 * d'écran, qui y lisent tout d'un trait. Une ligne par PROPOSITION votée - un
 * jour entier, ou un horaire -, de la plus votée à la moins votée, la plus
 * proche d'abord à égalité : la réponse à « quand ? » est en haut. Seules les
 * premières se montrent d'emblée, les autres se déplient à la demande - pas
 * au-delà de soixante lignes en tout, le calendrier portant le reste. Les
 * plus votées portent la pastille dorée du calendrier. Une date retenue y est
 * mise en tête de sa ligne.
 */
export function AvailabilityList({
  availability,
  retained,
  slots = {},
}: {
  availability: readonly ChoiceAvailability[];
  /** Les propositions retenues. */
  retained: readonly ChoiceKey[];
  /** Les horaires du sondage : la durée de chacun s'écrit sur sa ligne. */
  slots?: SlotsOfPoll;
}) {
  if (availability.length === 0) {
    return <p className="text-sm text-[var(--color-text-muted)]">Personne n’a encore répondu.</p>;
  }
  const top = Math.max(...availability.map((choice) => choice.count));
  const kept = new Set(retained);
  const { best, others: rest } = bestDays(availability);
  // Le repli ne déroule pas tout un grand sondage : les suivantes, puis leur nombre.
  const others = rest.slice(0, POLL_LIMITS.bestDaysListed - best.length);
  const unlisted = rest.length - others.length;
  // Tant que le sondage ne propose que des jours, on parle de dates.
  const timed = Object.keys(slots).length > 0;

  const rows = (choices: readonly ChoiceAvailability[]) => (
    <ul className="flex flex-col divide-y divide-[var(--color-rule)]">
      {choices.map((choice) => (
        <ChoiceRow
          key={choice.key}
          availability={choice}
          duration={durationOf(slots, choice.key)}
          retained={kept.has(choice.key)}
          leading={choice.count === top}
          alone={availability.length === 1}
        />
      ))}
    </ul>
  );

  return (
    <div className="flex flex-col" data-testid="disponibilites">
      {rows(best)}
      {others.length > 0 ? (
        <details className="group border-t border-[var(--color-rule)]" data-testid="autres-dates">
          <summary className="flex cursor-pointer list-none items-center gap-2 py-2.5 text-sm font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="transition-transform group-open:rotate-90">
              ›
            </span>
            {rest.length > 1
              ? `Voir les ${rest.length} autres ${timed ? 'propositions' : 'dates'}`
              : `Voir 1 autre ${timed ? 'proposition' : 'date'}`}
          </summary>
          <div className="border-t border-[var(--color-rule)]">
            {rows(others)}
            {unlisted > 0 ? (
              <p
                className="border-t border-[var(--color-rule)] py-2.5 text-sm text-[var(--color-text-muted)]"
                data-testid="dates-non-listees"
              >
                {`et ${unlisted} autre${unlisted > 1 ? 's' : ''}, moins ${unlisted > 1 ? 'votées' : 'votée'} : leurs votes se lisent au calendrier.`}
              </p>
            ) : null}
          </div>
        </details>
      ) : null}
    </div>
  );
}

function ChoiceRow({
  availability: { key, count, voters },
  duration,
  retained,
  leading,
  alone,
}: {
  availability: ChoiceAvailability;
  /** La durée de l'horaire ; `null` pour un jour entier ou un horaire sans durée. */
  duration: number | null;
  retained: boolean;
  leading: boolean;
  /** Seule proposition votée : « le plus choisi » ne dirait rien. */
  alone: boolean;
}) {
  const { shown, others } = votersSummary(voters, POLL_LIMITS.listVotersShown);

  return (
    <li className="flex flex-col gap-1 py-2 sm:flex-row sm:items-baseline sm:gap-4" data-choice={key}>
      <p className="flex shrink-0 flex-wrap items-center gap-2 sm:w-64">
        <span
          className={`grid h-6 min-w-6 place-items-center rounded-full px-1.5 font-mono text-xs font-semibold ${
            retained
              ? 'bg-[var(--color-retained)] text-[var(--color-on-retained)]'
              : leading
                ? 'bg-[var(--color-leading)] text-[var(--color-on-leading)]'
                : 'bg-[var(--color-vote)] text-[var(--color-on-vote)]'
          }`}
          aria-hidden="true"
          data-badge={retained ? 'retained' : leading ? 'leading' : 'vote'}
        >
          {count}
        </span>
        <span className="font-medium first-letter:uppercase" aria-hidden="true">
          {formatChoiceShort(key, duration)}
        </span>
        <span className="sr-only">
          {formatChoiceLong(key, duration)} : {voteCountLabel(count)}
        </span>
        {retained ? <span className="label-tech !text-[var(--color-jade)]">date retenue</span> : null}
        {leading && !retained && !alone ? <span className="label-tech">le plus choisi</span> : null}
      </p>
      <p className="text-sm text-[var(--color-text-muted)]">
        {shown.map((voter, index) => (
          <span key={`${voter.name}-${index}`}>
            {index > 0 ? ', ' : null}
            {voter.name}
            {voter.account ? <span className="sr-only"> (avec un compte)</span> : null}
            {voter.account ? (
              <span aria-hidden="true" title="Réponse avec un compte" className="ml-0.5 text-[var(--color-jade)]">
                ✓
              </span>
            ) : null}
          </span>
        ))}
        {others > 0 ? ` et ${others} autre${others > 1 ? 's' : ''}` : null}
      </p>
    </li>
  );
}
