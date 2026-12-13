'use client';

import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { DatePicker, type CellNote, type DayBadge, type MarkState } from '@/components/date-picker';
import { FieldError, FormAlert, Honeypot, SubmitButton } from '@/components/form-parts';
import { SlotChoices } from '@/components/slot-choices';
import { POLL_LIMITS } from '@/config/limits';
import { addDays, monthsToShow, type Marks } from '@/lib/date-picker';
import { fieldError, keptText } from '@/lib/form-state';
import { formatLongDay, formatShortDay } from '@/lib/paris-day';
import {
  compactClock,
  formatSlot,
  isSlotPast,
  slotKey,
  type ChoiceKey,
  type ParisClock,
  type SlotsOfPoll,
} from '@/lib/slots';
import { plural } from '@/lib/text';
import { submitResponseAction, withdrawResponseAction } from '../actions';

/**
 * Un seul état : « disponible ». Les champs ne partent pas du calendrier : un
 * jour à horaires envoie ses horaires cochés, pas lui-même (`choices`).
 */
const AVAILABLE: readonly MarkState[] = [{ label: 'disponible', plural: 'disponibles', tone: 'fill' }];

type Props = {
  publicId: string;
  /** Jours proposés par le créateur, `AAAA-MM-JJ`, triés. */
  pollDays: string[];
  /** Les horaires des jours qui en ont ; un jour absent est un jour entier (spécification 003). */
  slots: SlotsOfPoll;
  /** L'heure de Paris au rendu : un horaire dont l'heure est passée ne se coche plus. */
  clock: ParisClock;
  /** Le sondage accepte des réponses : ouvert, avec au moins une proposition à venir. */
  accepting: boolean;
  closed: boolean;
  requireAccount: boolean;
  user: { displayName: string } | null;
  /** Les propositions de la réponse enregistrée : un jour entier, ou un horaire. */
  existing: { pseudonym: string | null; choices: ChoiceKey[] } | null;
  /** Pastilles de votes, par jour. */
  badges: Record<string, DayBadge>;
  /** Les votes de chaque horaire, par jour puis par minute de début ; vide si les résultats sont masqués. */
  slotCounts: Record<string, Record<number, number>>;
  /** Faux : les votes des autres sont masqués avant le vote, `badges` est vide (décision 048). */
  resultsVisible: boolean;
  /** Mois (`AAAA-MM`) qui portent des jours proposés. */
  markedMonths: string[];
  /** Les jours qui portent une date retenue, triés. */
  retainedDays: string[];
};

/**
 * Le calendrier du sondage et le formulaire de réponse (contracts/pages.md).
 *
 * Seules les propositions à venir se choisissent (FR-015) : les autres restent
 * visibles, barrées ou hors bornes. Le serveur revérifie tout. Quand on ne
 * peut pas répondre - sondage clos, propositions passées, compte exigé -, le
 * même calendrier se montre en consultation, pastilles comprises.
 */
export function ResponseForm(props: Props) {
  const { publicId, accepting, closed, requireAccount, user, existing } = props;
  const timed = Object.keys(props.slots).length > 0;

  if (closed) {
    return (
      <ReadOnly {...props}>
        <p className="text-[var(--color-text-muted)]">Ce sondage est clos : il n’accepte plus de réponse.</p>
      </ReadOnly>
    );
  }
  if (!accepting) {
    return (
      <ReadOnly {...props}>
        <p className="text-[var(--color-text-muted)]">
          {timed
            ? 'Toutes les propositions sont passées : ce sondage n’accepte plus de réponse.'
            : 'Tous les jours proposés sont passés : ce sondage n’accepte plus de réponse.'}
        </p>
      </ReadOnly>
    );
  }
  if (!user && requireAccount) {
    return (
      <ReadOnly {...props}>
        <p>
          Le créateur de ce sondage demande de répondre avec un compte.{' '}
          <Link
            href={`/connexion?suite=${encodeURIComponent(`/s/${publicId}`)}`}
            className="font-medium text-[var(--color-ember)] underline underline-offset-4"
          >
            Se connecter pour répondre
          </Link>
        </p>
        {existing ? <WithdrawForm publicId={publicId} label="Retirer ma réponse sans compte" /> : null}
      </ReadOnly>
    );
  }
  // La réponse enregistrée change (créée, modifiée, retirée) : le formulaire
  // repart d'elle, propositions cochées comprises.
  return <AnswerForm {...props} key={existing ? `${existing.pseudonym}|${existing.choices.join(',')}` : 'nouvelle'} />;
}

/** Ce que la case d'un jour à horaires dit de lui : son heure, ou combien il en propose. */
function slotNotes(slots: SlotsOfPoll, chosenOf?: (day: string) => number): Record<string, CellNote> {
  const notes: Record<string, CellNote> = {};
  for (const [day, ofDay] of Object.entries(slots)) {
    if (ofDay.length === 0) continue;
    if (ofDay.length === 1) {
      notes[day] = { text: compactClock(ofDay[0]!.minute), label: formatSlot(ofDay[0]!) };
      continue;
    }
    const chosen = chosenOf?.(day) ?? 0;
    notes[day] =
      chosen > 0
        ? {
            text: `${chosen}/${ofDay.length}`,
            label: `${plural(chosen, 'horaire')} sur ${ofDay.length} ${chosen > 1 ? 'choisis' : 'choisi'}`,
          }
        : { text: `${ofDay.length} hor.`, label: plural(ofDay.length, 'horaire') };
  }
  return notes;
}

/**
 * « Horaires proposés » : une ligne par jour à horaires, toujours visible sous
 * le calendrier (FR-009). Les premiers jours d'emblée, les suivants repliés :
 * un sondage de soixante jours ne déroule pas soixante lignes.
 */
function SlotList({ days, children }: { days: readonly string[]; children: (day: string) => React.ReactNode }) {
  // Les jours repliés ne sont rendus qu'une fois dépliés : soixante jours à
  // trois horaires feraient sinon cent quatre-vingts cases à monter d'emblée,
  // pour une liste que presque personne n'ouvre (SC-009).
  const [unfolded, setUnfolded] = useState(false);
  if (days.length === 0) return null;
  const shown = days.slice(0, POLL_LIMITS.slotDaysShown);
  const folded = days.slice(POLL_LIMITS.slotDaysShown);
  const rows = (list: readonly string[]) => (
    <ul className="flex flex-col divide-y divide-[var(--color-rule)]">
      {list.map((day) => (
        <li key={day} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:gap-4">
          <p className="shrink-0 font-medium first-letter:uppercase sm:w-32">
            <span aria-hidden="true">{formatShortDay(day)}</span>
            <span className="sr-only">{formatLongDay(day)}</span>
          </p>
          {children(day)}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="flex flex-col" data-testid="horaires-proposes">
      <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm font-medium">
        Horaires proposés
        <span className="label-tech">Heures de Paris</span>
      </p>
      {rows(shown)}
      {folded.length > 0 ? (
        <details
          className="group border-t border-[var(--color-rule)]"
          data-testid="autres-jours-a-horaires"
          onToggle={(event) => setUnfolded(event.currentTarget.open)}
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 py-2.5 text-sm font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="transition-transform group-open:rotate-90">
              ›
            </span>
            {folded.length > 1 ? `Voir les ${folded.length} autres jours` : 'Voir 1 autre jour'}
          </summary>
          <div className="border-t border-[var(--color-rule)]">{unfolded ? rows(folded) : null}</div>
        </details>
      ) : null}
    </div>
  );
}

function ReadOnly({
  pollDays,
  slots,
  clock,
  existing,
  badges,
  slotCounts,
  markedMonths,
  retainedDays,
  children,
}: Props & { children: React.ReactNode }) {
  const today = clock.day;
  const firstUpcoming = pollDays.find((day) => day >= today) ?? pollDays[pollDays.length - 1] ?? today;
  const notes = useMemo(() => slotNotes(slots), [slots]);
  const own = useMemo(() => new Set(existing?.choices ?? []), [existing]);
  return (
    <div className="flex flex-col gap-4">
      {children}
      <DatePicker
        mode="multiple"
        readOnly
        months={monthsToShow(pollDays)}
        label="Disponibilités"
        today={today}
        highlighted={pollDays}
        highlightLabel="jour proposé"
        badges={badges}
        cellNotes={notes}
        retainedDays={retainedDays}
        markedMonths={markedMonths}
        initialDay={retainedDays[0] ?? firstUpcoming}
      />
      <SlotList days={pollDays.filter((day) => (slots[day]?.length ?? 0) > 0)}>
        {(day) => (
          <SlotChoices
            day={day}
            slots={slots[day]!}
            checked={new Set(slots[day]!.filter((slot) => own.has(slotKey(day, slot.minute))).map((slot) => slot.minute))}
            clock={clock}
            counts={slotCounts[day]}
            readOnly
          />
        )}
      </SlotList>
    </div>
  );
}

function AnswerForm({
  publicId,
  pollDays,
  slots,
  clock,
  user,
  existing,
  badges,
  slotCounts,
  resultsVisible,
  markedMonths,
}: Props) {
  const [state, action] = useActionState(submitResponseAction, null);
  const today = clock.day;
  const timed = Object.keys(slots).length > 0;

  /** Les propositions encore cochables de chaque jour : lui-même, ou ses horaires à venir. */
  const pickableOf = useMemo(() => {
    const byDay = new Map<string, ChoiceKey[]>();
    for (const day of pollDays) {
      const ofDay = slots[day] ?? [];
      const keys =
        ofDay.length === 0
          ? day >= today
            ? [day]
            : []
          : ofDay.filter((slot) => !isSlotPast(day, slot.minute, clock)).map((slot) => slotKey(day, slot.minute));
      if (keys.length > 0) byDay.set(day, keys);
    }
    return byDay;
  }, [pollDays, slots, clock, today]);
  const pickable = useMemo(() => [...pickableOf.keys()], [pickableOf]);

  const [chosen, setChosen] = useState<ReadonlySet<ChoiceKey>>(() => {
    const open = new Set([...pickableOf.values()].flat());
    return new Set((existing?.choices ?? []).filter((key) => open.has(key)));
  });
  /** Le jour à plusieurs horaires dont le volet est déplié dans le calendrier. */
  const [opened, setOpened] = useState<string | null>(null);

  // Un jour est marqué dès qu'une de ses propositions est cochée.
  const marks = useMemo<Marks>(
    () =>
      Object.fromEntries(
        pickable.filter((day) => pickableOf.get(day)!.some((key) => chosen.has(key))).map((day) => [day, 1]),
      ),
    [pickable, pickableOf, chosen],
  );

  /**
   * Le calendrier a changé des marques - un jour, un glissé, une colonne, une
   * semaine, « Tout effacer » : un jour qui se marque coche toutes ses
   * propositions cochables, un jour qui se démarque les décoche toutes.
   */
  function onMarks(next: Marks) {
    const result = new Set(chosen);
    for (const day of pickable) {
      const now = Boolean(next[day]);
      if (now === Boolean(marks[day])) continue;
      for (const key of pickableOf.get(day)!) {
        if (now) result.add(key);
        else result.delete(key);
      }
    }
    setChosen(result);
  }

  function toggle(key: ChoiceKey) {
    const result = new Set(chosen);
    if (result.has(key)) result.delete(key);
    else result.add(key);
    setChosen(result);
  }

  function toggleAll(day: string, check: boolean) {
    const result = new Set(chosen);
    for (const key of pickableOf.get(day) ?? []) {
      if (check) result.add(key);
      else result.delete(key);
    }
    setChosen(result);
  }

  /** Les minutes de début des horaires cochés d'un jour - ceux de la réponse, passés compris. */
  function checkedOf(day: string): Set<number> {
    const own = new Set(existing?.choices ?? []);
    return new Set(
      (slots[day] ?? [])
        .filter((slot) => {
          const key = slotKey(day, slot.minute);
          return isSlotPast(day, slot.minute, clock) ? own.has(key) : chosen.has(key);
        })
        .map((slot) => slot.minute),
    );
  }

  const choices = (day: string) => (
    <SlotChoices
      day={day}
      slots={slots[day]!}
      checked={checkedOf(day)}
      onToggle={(minute) => toggle(slotKey(day, minute))}
      onToggleAll={(check) => toggleAll(day, check)}
      clock={clock}
      counts={slotCounts[day]}
    />
  );

  // Bornes : du premier au dernier jour encore cochable ; entre les deux, les
  // jours non proposés sont montrés barrés et ne se choisissent pas.
  const min = pickable[0] ?? today;
  const max = pickable[pickable.length - 1] ?? today;
  const disabled = useMemo(() => {
    const proposed = new Set(pickable);
    const out: string[] = [];
    for (let day = min; day <= max; day = addDays(day, 1)) if (!proposed.has(day)) out.push(day);
    return out;
  }, [pickable, min, max]);

  const notes = useMemo(
    () =>
      slotNotes(slots, (day) => (pickableOf.get(day) ?? []).filter((key) => chosen.has(key)).length),
    [slots, pickableOf, chosen],
  );
  // Les jours à horaires encore à venir, aujourd'hui compris : ses horaires passés s'y lisent barrés.
  const slotDays = pollDays.filter((day) => (slots[day]?.length ?? 0) > 0 && day >= today);

  const pseudonymError = fieldError(state, 'pseudonym');
  const daysError = fieldError(state, 'days');

  // Un envoi refusé ramène au premier champ en erreur : sur un téléphone, le
  // nom est loin au-dessus du bouton, et son message passerait inaperçu.
  const pseudonymRef = useRef<HTMLInputElement>(null);
  const daysErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = smooth ? 'smooth' : 'auto';
    const field = fieldError(state, 'pseudonym') ? pseudonymRef.current : null;
    if (field) {
      field.focus({ preventScroll: true });
      field.scrollIntoView({ block: 'center', behavior });
    } else if (fieldError(state, 'days')) {
      daysErrorRef.current?.scrollIntoView({ block: 'center', behavior });
    }
  }, [state]);
  const help = timed
    ? 'Cochez les jours et les horaires qui vous conviennent.'
    : 'Cochez les jours qui vous conviennent.';

  return (
    <div className="flex flex-col gap-4">
      {existing ? (
        <p role="status" className="text-sm text-[var(--color-jade)]">
          Votre réponse est enregistrée : vous pouvez la modifier ou la retirer.
        </p>
      ) : null}
      <form action={action} className="flex flex-col gap-5" noValidate>
        <input type="hidden" name="publicId" value={publicId} />
        {/* Une proposition par champ : un jour entier, ou un horaire par sa clé. */}
        {[...chosen].sort().map((key) => (
          <input key={key} type="hidden" name="days" value={key} />
        ))}
        <Honeypot />
        <FormAlert state={state} />

        {user ? (
          <p className="text-sm text-[var(--color-text-muted)]">
            Vous répondez sous le nom de <span className="font-medium text-[var(--color-text)]">{user.displayName}</span>.
          </p>
        ) : (
          <div>
            <label htmlFor="pseudonym" className="mb-1.5 block text-sm font-medium">
              Votre nom ou un pseudo
            </label>
            <input
              ref={pseudonymRef}
              id="pseudonym"
              name="pseudonym"
              required
              maxLength={POLL_LIMITS.pseudonymMax}
              autoComplete="nickname"
              defaultValue={keptText(state, 'pseudonym') ?? existing?.pseudonym ?? ''}
              aria-invalid={pseudonymError ? true : undefined}
              aria-describedby={pseudonymError ? 'pseudonym-erreur' : 'pseudonym-aide'}
              className={`field max-w-sm ${pseudonymError ? 'field-error' : ''}`}
            />
            <p id="pseudonym-aide" className="mt-1.5 text-sm text-[var(--color-text-subtle)]">
              Visible par toutes les personnes qui ont le lien.{' '}
              <Link
                href={`/connexion?suite=${encodeURIComponent(`/s/${publicId}`)}`}
                className="text-[var(--color-ember)] underline underline-offset-4"
              >
                Se connecter pour répondre
              </Link>
            </p>
            <FieldError id="pseudonym-erreur" message={pseudonymError} />
          </div>
        )}

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Vos disponibilités</legend>
          <p className="text-sm text-[var(--color-text-subtle)]">
            {resultsVisible
              ? `${help} Les pastilles comptent les votes déjà reçus ; survolez un jour pour voir qui a voté.`
              : `${help} Les votes des autres s’afficheront une fois votre réponse enregistrée.`}
          </p>
          <DatePicker
            mode="multiple"
            months={monthsToShow(pickable)}
            label="Vos disponibilités"
            today={today}
            min={min}
            max={max}
            disabled={disabled}
            highlighted={pickable}
            highlightLabel="jour proposé"
            matchLabel="jour choisi"
            disabledLabel="non proposé"
            states={AVAILABLE}
            value={marks}
            onChange={onMarks}
            badges={badges}
            cellNotes={notes}
            markedMonths={markedMonths}
            // Un jour entier ou à un seul horaire bascule d'un geste (FR-010) ;
            // un jour à plusieurs horaires les présente sur place (FR-011).
            onDayActivate={(day) => {
              if ((pickableOf.get(day)?.length ?? 0) < 2) return false;
              setOpened(opened === day ? null : day);
              return true;
            }}
            dayPanel={
              opened && pickableOf.has(opened)
                ? {
                    day: opened,
                    label: `Horaires du ${formatLongDay(opened)}`,
                    onClose: () => setOpened(null),
                    content: (
                      <div className="flex flex-col gap-2">
                        <p className="flex items-baseline justify-between gap-3 text-sm font-medium first-letter:uppercase">
                          {formatLongDay(opened)}
                          <button
                            type="button"
                            onClick={() => setOpened(null)}
                            className="text-sm font-normal text-[var(--color-text-muted)] underline-offset-4 hover:text-[var(--color-ember)] hover:underline"
                          >
                            Fermer
                          </button>
                        </p>
                        {choices(opened)}
                      </div>
                    ),
                  }
                : null
            }
          />
          <SlotList days={slotDays}>{choices}</SlotList>
          <div ref={daysErrorRef}>
            <FieldError id="jours-erreur" message={daysError} />
          </div>
        </fieldset>

        <div>
          <SubmitButton pendingLabel="Enregistrement…">{existing ? 'Mettre à jour' : 'Valider ma réponse'}</SubmitButton>
        </div>
      </form>
      {existing ? <WithdrawForm publicId={publicId} label="Retirer ma réponse" /> : null}
    </div>
  );
}

function WithdrawForm({ publicId, label }: { publicId: string; label: string }) {
  const [state, action] = useActionState(withdrawResponseAction, null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="publicId" value={publicId} />
      <FormAlert state={state} fieldsHandled={false} />
      <div>
        <SubmitButton className="btn-danger" pendingLabel="Retrait…">
          {label}
        </SubmitButton>
      </div>
    </form>
  );
}
