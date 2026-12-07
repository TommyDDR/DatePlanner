import { POLL_LIMITS } from '@/config/limits';
import { bestDays, voteCountLabel, votersSummary, type DayAvailability } from '@/lib/availability';
import { formatLongDay, formatShortDay } from '@/lib/paris-day';

/**
 * « Meilleures dates » (FR-021, research.md R9, décision 049).
 *
 * Toujours visible sous le calendrier : c'est elle qui sert l'écran tactile,
 * où le toucher d'un jour reste réservé à la sélection, et les lecteurs
 * d'écran, qui y lisent tout d'un trait. Les jours y vont du plus voté au
 * moins voté, le plus proche d'abord à égalité : la réponse à « quel jour ? »
 * est en haut. Seuls les premiers se montrent d'emblée, les autres se
 * déplient à la demande. Les plus votés portent la pastille dorée du
 * calendrier. Une date retenue y est mise en tête de sa ligne.
 */
export function AvailabilityList({
  availability,
  retainedDays,
}: {
  availability: readonly DayAvailability[];
  retainedDays: readonly string[];
}) {
  if (availability.length === 0) {
    return <p className="text-sm text-[var(--color-text-muted)]">Personne n’a encore répondu.</p>;
  }
  const top = Math.max(...availability.map((day) => day.count));
  const retained = new Set(retainedDays);
  const { best, others } = bestDays(availability);

  const rows = (days: readonly DayAvailability[]) => (
    <ul className="flex flex-col divide-y divide-[var(--color-rule)]">
      {days.map((day) => (
        <DayRow
          key={day.day}
          availability={day}
          retained={retained.has(day.day)}
          leading={day.count === top}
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
            {others.length > 1 ? `Voir les ${others.length} autres dates` : 'Voir 1 autre date'}
          </summary>
          <div className="border-t border-[var(--color-rule)]">{rows(others)}</div>
        </details>
      ) : null}
    </div>
  );
}

function DayRow({
  availability: { day, count, voters },
  retained,
  leading,
  alone,
}: {
  availability: DayAvailability;
  retained: boolean;
  leading: boolean;
  /** Seul jour voté : « le plus choisi » ne dirait rien. */
  alone: boolean;
}) {
  const { shown, others } = votersSummary(voters, POLL_LIMITS.listVotersShown);

  return (
    <li className="flex flex-col gap-1 py-2 sm:flex-row sm:items-baseline sm:gap-4">
      <p className="flex shrink-0 items-center gap-2 sm:w-64">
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
          {formatShortDay(day)}
        </span>
        <span className="sr-only">
          {formatLongDay(day)} : {voteCountLabel(count)}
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
