import { formatChoiceLong, type RetainedChoice } from '@/lib/slots';
import { plural } from '@/lib/text';

/** Les dates retenues nommées sur une ligne ; au-delà, leur nombre. */
const RETAINED_SHOWN = 3;

/**
 * Les dates retenues d'un sondage d'une liste, en jade (décision 039). Une
 * proposition horaire s'écrit avec son heure (spécification 003, FR-023).
 */
export function RetainedDays({ retained }: { retained: readonly RetainedChoice[] }) {
  return (
    <>
      {retained.slice(0, RETAINED_SHOWN).map(({ key, duration }) => (
        <span
          key={key}
          className="rounded-full bg-[var(--color-retained)] px-2.5 py-0.5 text-[var(--color-on-retained)] first-letter:uppercase"
        >
          {formatChoiceLong(key, duration)}
        </span>
      ))}
      {retained.length > RETAINED_SHOWN ? (
        <span className="text-[var(--color-text-muted)]">
          et {plural(retained.length - RETAINED_SHOWN, 'autre date', 'autres dates')}
        </span>
      ) : null}
    </>
  );
}
