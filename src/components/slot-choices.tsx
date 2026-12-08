'use client';

import { voteCountLabel } from '@/lib/availability';
import { formatLongDay, type Day } from '@/lib/paris-day';
import { formatSlot, isSlotPast, type ParisClock, type Slot } from '@/lib/slots';

/**
 * Les horaires d'UN jour, à cocher (spécification 003, FR-011, FR-013).
 *
 * Le même composant sert deux fois sur la page d'un sondage : dans la liste
 * « Horaires proposés », toujours visible sous le calendrier, et dans le volet
 * qu'un jour à plusieurs horaires déplie dans le calendrier. Les deux lisent
 * le même état : ils ne peuvent pas se contredire.
 *
 * Chaque horaire est une vraie case à cocher, nommée par son jour et son
 * heure. Un horaire passé reste montré, barré, avec ses votes : il ne se coche
 * plus, et s'il l'était il le reste. En consultation (`readOnly`), plus de
 * case : les horaires se lisent, avec leurs votes.
 */
export function SlotChoices({
  day,
  slots,
  checked,
  onToggle,
  onToggleAll,
  clock,
  counts,
  readOnly = false,
}: {
  day: Day;
  slots: readonly Slot[];
  /** Les minutes de début des horaires cochés de ce jour. */
  checked: ReadonlySet<number>;
  onToggle?: (minute: number) => void;
  /** Coche tous les horaires encore cochables du jour, ou les décoche tous. */
  onToggleAll?: (check: boolean) => void;
  clock: ParisClock;
  /** Les votes de chaque horaire, par minute de début ; absent : résultats masqués. */
  counts?: Readonly<Record<number, number>>;
  readOnly?: boolean;
}) {
  const pickable = slots.filter((slot) => !isSlotPast(day, slot.minute, clock));
  const allChecked = pickable.length > 0 && pickable.every((slot) => checked.has(slot.minute));
  const longDay = formatLongDay(day);

  return (
    <div className="flex flex-wrap items-center gap-2" data-slot-day={day}>
      {slots.map((slot) => {
        const past = isSlotPast(day, slot.minute, clock);
        const isChecked = checked.has(slot.minute);
        const count = counts?.[slot.minute] ?? 0;
        const text = formatSlot(slot);
        const name = [
          longDay,
          text,
          count > 0 ? voteCountLabel(count) : null,
          past ? (isChecked ? 'choisi, passé' : 'passé') : null,
        ]
          .filter(Boolean)
          .join(', ');
        const votes =
          count > 0 ? (
            <span
              aria-hidden="true"
              className="grid h-5 min-w-5 place-items-center rounded-full bg-[var(--color-vote)] px-1 font-mono text-[0.65rem] font-semibold text-[var(--color-on-vote)]"
            >
              {count}
            </span>
          ) : null;

        if (readOnly) {
          return (
            <span
              key={slot.minute}
              data-slot={slot.minute}
              className={`inline-flex min-h-9 items-center gap-2 rounded-full border border-[var(--color-rule-strong)] px-3 text-sm ${past ? 'text-[var(--color-text-subtle)]' : ''}`}
            >
              <span aria-hidden="true" className={past ? 'line-through' : ''}>
                {text}
              </span>
              <span className="sr-only">{name}</span>
              {votes}
            </span>
          );
        }

        return (
          <label
            key={slot.minute}
            data-slot={slot.minute}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm transition-colors ${
              past
                ? 'cursor-not-allowed border-[var(--color-rule)] text-[var(--color-text-subtle)]'
                : isChecked
                  ? 'cursor-pointer border-[var(--color-jade)] bg-[var(--color-jade)] font-semibold text-[var(--color-on-jade)]'
                  : 'cursor-pointer border-[var(--color-rule-strong)] hover:border-[var(--color-ember)] hover:text-[var(--color-ember)]'
            }`}
          >
            <input
              type="checkbox"
              checked={isChecked}
              disabled={past}
              onChange={() => onToggle?.(slot.minute)}
              aria-label={name}
              className="size-4 accent-[var(--color-ember)]"
            />
            <span aria-hidden="true" className={past ? 'line-through' : ''}>
              {text}
            </span>
            {past ? (
              <span aria-hidden="true" className="label-tech !text-[0.6rem]">
                {isChecked ? 'choisi, passé' : 'passé'}
              </span>
            ) : null}
            {votes}
          </label>
        );
      })}
      {!readOnly && pickable.length > 1 ? (
        <button
          type="button"
          onClick={() => onToggleAll?.(!allChecked)}
          aria-label={`${allChecked ? 'Tout décocher' : 'Tout cocher'}, ${longDay}`}
          className="min-h-11 px-2 text-sm text-[var(--color-ember)] underline-offset-4 hover:underline"
        >
          {allChecked ? 'Tout décocher' : 'Tout cocher'}
        </button>
      ) : null}
    </div>
  );
}
