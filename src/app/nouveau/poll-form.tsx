'use client';

import { useActionState, useMemo, useState } from 'react';
import { DatePicker, type MarkState } from '@/components/date-picker';
import { FieldError, FormAlert, SubmitButton } from '@/components/form-parts';
import { SlotEditor } from '@/components/slot-editor';
import { POLL_LIMITS } from '@/config/limits';
import { fieldError, keptText, type FormState } from '@/lib/form-state';
import type { Marks } from '@/lib/date-picker';
import type { ParisClock } from '@/lib/slots';
import { countSlots, draftFromSpecs, EMPTY_SLOTS, keepDays, slotSpecs, type SlotsDraft } from '@/lib/slots-draft';
import { plural } from '@/lib/text';
import { createPollAction } from './actions';

/** Un seul état : « proposé ». Chaque jour marqué part dans un champ `days`. */
const PROPOSED: readonly MarkState[] = [{ label: 'proposé', plural: 'proposés', tone: 'fill', name: 'days' }];

/** Les horaires qu'un refus du serveur a rendus avec le formulaire. */
function keptSlots(state: FormState): SlotsDraft {
  const slots = state?.values?.slots;
  return Array.isArray(slots) ? draftFromSpecs(slots.filter((spec): spec is string => typeof spec === 'string')) : EMPTY_SLOTS;
}

export function PollForm({ clock }: { clock: ParisClock }) {
  const [state, action] = useActionState(createPollAction, null);
  const today = clock.day;
  const [marks, setMarks] = useState<Marks>({});
  const [description, setDescription] = useState('');
  // Les horaires saisis ; après un refus du serveur, ceux qu'il a rendus.
  const [typed, setTyped] = useState<{ from: FormState; slots: SlotsDraft }>({ from: null, slots: EMPTY_SLOTS });
  const days = useMemo(() => Object.keys(marks).sort(), [marks]);
  // Un jour retiré du calendrier emporte ses horaires.
  const slots = keepDays(typed.from === state ? typed.slots : keptSlots(state), days);
  const slotCount = countSlots(slots);
  const count = days.length;
  const tooMany = count > POLL_LIMITS.maxDays;

  const errors = {
    title: fieldError(state, 'title'),
    description: fieldError(state, 'description'),
    days: fieldError(state, 'days'),
    slots: fieldError(state, 'slots'),
  };

  return (
    <form action={action} className="flex flex-col gap-8" noValidate>
      <FormAlert state={state} />

      <div className="flex flex-col gap-5">
        <div>
          <label htmlFor="title" className="mb-1.5 block text-sm font-medium">
            Titre du sondage
          </label>
          <input
            id="title"
            name="title"
            required
            maxLength={POLL_LIMITS.titleMax}
            placeholder="Dîner de rentrée, réunion de bureau…"
            defaultValue={keptText(state, 'title')}
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={errors.title ? 'title-erreur' : undefined}
            className={`field ${errors.title ? 'field-error' : ''}`}
          />
          <FieldError id="title-erreur" message={errors.title} />
        </div>
        <div>
          <label htmlFor="description" className="mb-1.5 block text-sm font-medium">
            Description <span className="font-normal text-[var(--color-text-subtle)]">(facultative)</span>
          </label>
          <textarea
            id="description"
            name="description"
            rows={3}
            maxLength={POLL_LIMITS.descriptionMax}
            defaultValue={keptText(state, 'description')}
            onChange={(event) => setDescription(event.target.value)}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby="description-compte"
            className={`field resize-y ${errors.description ? 'field-error' : ''}`}
          />
          <p id="description-compte" className="mt-1 text-right text-xs text-[var(--color-text-subtle)] tabular-nums">
            {description.length} / {POLL_LIMITS.descriptionMax}
          </p>
          <FieldError id="description-erreur" message={errors.description} />
        </div>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">Jours proposés</legend>
        <p id="jours-aide" className="text-sm text-[var(--color-text-muted)]">
          Cliquez sur les jours, faites glisser pour une plage, ou choisissez une colonne ou une semaine entière.
        </p>
        <DatePicker
          mode="multiple"
          months={2}
          label="Jours proposés"
          today={today}
          min={today}
          states={PROPOSED}
          value={marks}
          onChange={setMarks}
        />
        {tooMany ? (
          <p className="text-sm text-[var(--color-danger)]">Un sondage propose au plus {POLL_LIMITS.maxDays} jours.</p>
        ) : null}
        <FieldError id="jours-erreur" message={errors.days} />

        {/*
          Facultatif, et fermé tant qu'on ne l'ouvre pas : qui ne veut pas
          d'horaires crée son sondage avec les gestes d'avant (spécification
          003, FR-002). Un refus du serveur sur un horaire le rouvre.
        */}
        <details className="group" open={errors.slots ? true : undefined} data-testid="preciser-horaires">
          <summary className="flex cursor-pointer list-none items-center gap-2 py-2 text-sm font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="transition-transform group-open:rotate-90">
              ›
            </span>
            Préciser des horaires (facultatif)
            {slotCount > 0 ? <span className="label-tech">{plural(slotCount, 'horaire')}</span> : null}
          </summary>
          <div className="flex flex-col gap-2 pt-1">
            <p className="text-sm text-[var(--color-text-subtle)]">
              Un jour sans horaire reste une journée entière. La durée est facultative : l’heure de fin s’en déduit.
            </p>
            {days.length === 0 ? (
              <p className="text-sm text-[var(--color-text-muted)]">Choisissez d’abord vos jours dans le calendrier.</p>
            ) : (
              <SlotEditor
                days={days}
                value={slots}
                onChange={(next) => setTyped({ from: state, slots: next })}
                clock={clock}
              />
            )}
          </div>
        </details>
        {slotSpecs(slots).map((spec) => (
          <input key={spec} type="hidden" name="slots" value={spec} />
        ))}
        <FieldError id="horaires-erreur" message={errors.slots} />
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">Options</legend>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="requireAccount"
            defaultChecked={state?.values?.requireAccount === 'on'}
            className="mt-1 size-4 accent-[var(--color-ember)]"
          />
          <span>
            Répondants connectés uniquement
            <span className="block text-sm text-[var(--color-text-subtle)]">
              Sans cette option, on peut répondre sous un simple pseudo.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="notifyOwner"
            defaultChecked={state?.values ? state.values.notifyOwner === 'on' : true}
            className="mt-1 size-4 accent-[var(--color-ember)]"
          />
          <span>
            Me prévenir des nouvelles réponses par email
            <span className="block text-sm text-[var(--color-text-subtle)]">
              Au plus un email toutes les trente minutes, qui les regroupe.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="multipleRetainedDays"
            defaultChecked={state?.values?.multipleRetainedDays === 'on'}
            className="mt-1 size-4 accent-[var(--color-ember)]"
          />
          <span>
            Plusieurs dates retenues
            <span className="block text-sm text-[var(--color-text-subtle)]">
              À la clôture, vous pourrez retenir plusieurs jours, pour un événement sur plusieurs dates.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="resultsBeforeVote"
            defaultChecked={state?.values ? state.values.resultsBeforeVote === 'on' : true}
            className="mt-1 size-4 accent-[var(--color-ember)]"
          />
          <span>
            Résultats visibles avant d’avoir voté
            <span className="block text-sm text-[var(--color-text-subtle)]">
              Sans cette option, un participant ne voit les votes des autres qu’après avoir répondu.
            </span>
          </span>
        </label>
      </fieldset>

      <div>
        <SubmitButton pendingLabel="Création…">Créer le sondage</SubmitButton>
      </div>
    </form>
  );
}
