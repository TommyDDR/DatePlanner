'use client';

import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { POLL_LIMITS } from '@/config/limits';
import { formatLongDay, formatShortDay, type Day } from '@/lib/paris-day';
import {
  endOf,
  formatClock,
  formatDuration,
  formatEnd,
  formatSlot,
  isRealParisTime,
  isSlotPast,
  parseClock,
  parseDuration,
  slotKey,
  type ParisClock,
  type Slot,
} from '@/lib/slots';
import { addSlot, applyToAll, removeSlot, setDuration, type SlotsDraft } from '@/lib/slots-draft';
import { enumerate, plural } from '@/lib/text';

/**
 * L'éditeur d'horaires du créateur (spécification 003, FR-001, FR-007, FR-035 ;
 * contracts/pages.md).
 *
 * Une ligne par jour proposé : ses horaires, et de quoi en ajouter. Un jour
 * sans horaire reste une journée entière. Le même éditeur sert à la création
 * d'un sondage et dans le panneau de son créateur.
 *
 * Les champs se veulent explicites et rapides : « Début » se tape comme on le
 * dit - « 19 », « 19h30 » -, la durée se choisit d'une touche, et l'heure de
 * fin s'écrit toute seule, à mesure. Elle n'est qu'une information : c'est la
 * durée que l'on choisit, et elle peut mener au lendemain.
 *
 * L'heure de début fait l'identité d'un horaire, et ne se modifie pas : on
 * retire, puis on ajoute. Sa durée, elle, se corrige à tout moment - même sur
 * un horaire verrouillé (`locked`), qu'un répondant a coché ou qui est retenu.
 *
 * Ce que l'éditeur vérifie aide ; le serveur revérifie tout.
 */

type Field = 'start' | 'duration';

const MESSAGES = {
  invalid_clock: 'Heure non comprise. Écrivez par exemple 19h ou 19h30.',
  clock_out_of_range: 'Une heure va de 0 h à 23 h 59.',
  unreal_time: 'Cette heure n’existe pas ce jour-là (changement d’heure).',
  past_slot: 'Cette heure est déjà passée.',
  too_many_slots: `Un jour propose au plus ${POLL_LIMITS.maxSlotsPerDay} horaires.`,
  invalid_duration: 'La durée va de 5 minutes à 24 heures. Écrivez par exemple 2h ou 1h30.',
} as const;

/** La durée en cours de choix : une des durées offertes, une saisie libre (`other`), ou aucune. */
type DurationChoice = number | 'other' | null;

export function SlotEditor({
  days,
  value,
  onChange,
  clock,
  locked = {},
  notes = {},
}: {
  /** Les jours qui peuvent porter des horaires, dans l'ordre du calendrier. */
  days: readonly Day[];
  value: SlotsDraft;
  onChange: (next: SlotsDraft) => void;
  clock: ParisClock;
  /** Les horaires qui ne se retirent pas, par clé, et pourquoi : « choisi par 2 répondants ». */
  locked?: Readonly<Record<string, string>>;
  /** Ce qu'il faut savoir d'un jour avant de lui donner des horaires. */
  notes?: Readonly<Record<Day, string>>;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  /** Le jour dont le formulaire est ouvert, et l'horaire dont on change la durée (sinon : on ajoute). */
  const [open, setOpen] = useState<{ day: Day; editing: number | null } | null>(null);
  const [start, setStart] = useState('');
  const [choice, setChoice] = useState<DurationChoice>(null);
  const [custom, setCustom] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [announcement, setAnnouncement] = useState('');

  function focus(selector: string) {
    // Après le rendu : le champ visé vient peut-être d'apparaître.
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(selector)?.focus());
  }

  function openFor(day: Day, slot: Slot | null) {
    setOpen({ day, editing: slot?.minute ?? null });
    setStart(slot ? formatClock(slot.minute) : '');
    const preset = slot?.duration != null && POLL_LIMITS.durationPresets.some((minutes) => minutes === slot.duration);
    setChoice(slot?.duration == null ? null : preset ? slot.duration : 'other');
    setCustom(slot?.duration != null && !preset ? formatDuration(slot.duration) : '');
    setErrors({});
    focus(slot ? `[data-duration-group="${day}"] button` : `[data-start-field="${day}"]`);
  }

  function close() {
    const day = open?.day;
    setOpen(null);
    setErrors({});
    if (day) focus(`[data-add-slot="${day}"]`);
  }

  /** La durée choisie, lue : un nombre de minutes, `null` sans durée, ou l'erreur. */
  function readDuration(): { ok: true; value: number | null } | { ok: false } {
    if (choice === null) return { ok: true, value: null };
    if (choice !== 'other') return { ok: true, value: choice };
    if (custom.trim() === '') return { ok: true, value: null };
    const parsed = parseDuration(custom);
    return parsed.ok ? { ok: true, value: parsed.value } : { ok: false };
  }

  /** L'heure de fin, tant que le début et la durée se lisent : ce qu'annonce la ligne « Fin : ». */
  function previewEnd(editing: number | null): string | null {
    const parsed = parseClock(start);
    const minute = editing ?? (parsed.ok ? parsed.value : null);
    const duration = readDuration();
    if (minute === null || !duration.ok || duration.value === null) return null;
    const end = endOf({ minute, duration: duration.value });
    return end ? formatEnd(end) : null;
  }

  function submit() {
    if (!open) return;
    const { day, editing } = open;
    const duration = readDuration();
    if (!duration.ok) {
      setErrors({ duration: MESSAGES.invalid_duration });
      focus(`[data-duration-field="${day}"]`);
      return;
    }
    if (editing !== null) {
      onChange(setDuration(value, day, editing, duration.value));
      setAnnouncement(`${formatSlot({ minute: editing, duration: duration.value })}, ${formatLongDay(day)}`);
      close();
      return;
    }
    const parsed = parseClock(start);
    const refuse = (message: string) => {
      setErrors({ start: message });
      focus(`[data-start-field="${day}"]`);
    };
    if (!parsed.ok) return refuse(MESSAGES[parsed.error]);
    if (!isRealParisTime(day, parsed.value)) return refuse(MESSAGES.unreal_time);
    if (isSlotPast(day, parsed.value, clock)) return refuse(MESSAGES.past_slot);
    const added = addSlot(value, day, { minute: parsed.value, duration: duration.value });
    if (!added.ok) {
      return refuse(
        added.error === 'duplicate_slot'
          ? `Ce jour propose déjà ${formatClock(parsed.value)}.`
          : MESSAGES.too_many_slots,
      );
    }
    onChange(added.draft);
    setAnnouncement(`${formatSlot({ minute: parsed.value, duration: duration.value })} ajouté, ${formatLongDay(day)}`);
    // Le formulaire reste ouvert, vidé : on enchaîne les horaires d'un même jour.
    setStart('');
    setChoice(null);
    setCustom('');
    setErrors({});
    focus(`[data-start-field="${day}"]`);
  }

  function onFieldKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Enter') {
      // Entrée ajoute l'horaire ; sans cela, elle enverrait le formulaire qui entoure l'éditeur.
      event.preventDefault();
      submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }

  function applyEverywhere(day: Day) {
    const result = applyToAll(value, day, days, clock);
    onChange(result.draft);
    const what = enumerate((value[day] ?? []).map(formatSlot));
    const full =
      result.skipped.length > 0
        ? ` ${plural(result.skipped.length, 'jour')} en ${result.skipped.length > 1 ? 'ont' : 'a'} déjà ${POLL_LIMITS.maxSlotsPerDay}.`
        : '';
    setAnnouncement(
      result.applied === 0
        ? `Aucun autre jour à compléter.${full}`
        : `${what} ajouté à ${plural(result.applied, 'jour')}.${full}`,
    );
  }

  return (
    <div ref={root} className="flex flex-col gap-1" data-testid="editeur-horaires">
      <p className="label-tech">Heures de Paris</p>
      <ul className="flex flex-col divide-y divide-[var(--color-rule)]">
        {days.map((day) => {
          const slots = value[day] ?? [];
          const full = slots.length >= POLL_LIMITS.maxSlotsPerDay;
          const isOpen = open?.day === day;
          const longDay = formatLongDay(day);
          return (
            <li key={day} className="flex flex-col gap-2 py-3" data-slot-row={day}>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                <p className="shrink-0 font-medium first-letter:uppercase sm:w-32">
                  <span aria-hidden="true">{formatShortDay(day)}</span>
                  <span className="sr-only">{longDay}</span>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {slots.length === 0 ? (
                    <span className="text-sm text-[var(--color-text-subtle)]">Journée entière</span>
                  ) : null}
                  {slots.map((slot) => {
                    const reason = locked[slotKey(day, slot.minute)];
                    const text = formatSlot(slot);
                    return (
                      <span
                        key={slot.minute}
                        data-slot-chip={slotKey(day, slot.minute)}
                        className={`inline-flex min-h-11 items-center rounded-full border text-sm ${
                          reason
                            ? 'border-[var(--color-rule)] bg-[var(--color-locked)] text-[var(--color-text-muted)]'
                            : 'border-[var(--color-rule-strong)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => openFor(day, slot)}
                          aria-label={`${text}, ${longDay}${reason ? `, ${reason}` : ''} : changer la durée`}
                          title="Changer la durée"
                          data-slot-label=""
                          className="min-h-11 rounded-full px-3 hover:text-[var(--color-ember)]"
                        >
                          {text}
                          {reason ? <span className="ml-2 text-xs">{reason}</span> : null}
                        </button>
                        {reason ? null : (
                          <button
                            type="button"
                            onClick={() => {
                              onChange(removeSlot(value, day, slot.minute));
                              setAnnouncement(`${text} retiré, ${longDay}`);
                              if (open?.day === day && open.editing === slot.minute) setOpen(null);
                            }}
                            aria-label={`Retirer ${text} du ${longDay}`}
                            title="Retirer"
                            className="grid min-h-11 min-w-9 place-items-center rounded-full pr-1 text-[var(--color-text-muted)] hover:text-[var(--color-danger)]"
                          >
                            <span aria-hidden="true">×</span>
                          </button>
                        )}
                      </span>
                    );
                  })}
                  {isOpen ? null : (
                    <button
                      type="button"
                      data-add-slot={day}
                      onClick={() => openFor(day, null)}
                      disabled={full}
                      aria-describedby={full ? `${id}-${day}-plein` : undefined}
                      className="min-h-11 px-2 text-sm text-[var(--color-ember)] underline-offset-4 hover:underline disabled:text-[var(--color-text-subtle)] disabled:no-underline"
                    >
                      Ajouter un horaire
                    </button>
                  )}
                  {slots.length > 0 && days.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => applyEverywhere(day)}
                      aria-label={`Appliquer à tous les jours les horaires du ${longDay}`}
                      className="min-h-11 px-2 text-sm text-[var(--color-text-muted)] underline-offset-4 hover:text-[var(--color-ember)] hover:underline"
                    >
                      Appliquer à tous les jours
                    </button>
                  ) : null}
                </div>
              </div>
              {full && !isOpen ? (
                <p id={`${id}-${day}-plein`} className="text-sm text-[var(--color-text-subtle)]">
                  {MESSAGES.too_many_slots}
                </p>
              ) : null}
              {notes[day] ? <p className="text-sm text-[var(--color-text-muted)]">{notes[day]}</p> : null}

              {isOpen ? (
                <div
                  role="group"
                  aria-label={
                    open.editing === null
                      ? `Nouvel horaire, ${longDay}`
                      : `Durée de ${formatClock(open.editing)}, ${longDay}`
                  }
                  className="flex flex-col gap-3 rounded-[10px] border border-[var(--color-rule-strong)] p-3"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-6">
                    <div className="sm:w-40">
                      <label htmlFor={`${id}-${day}-debut`} className="mb-1.5 block text-sm font-medium">
                        Début
                      </label>
                      <input
                        id={`${id}-${day}-debut`}
                        data-start-field={day}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        enterKeyHint="done"
                        value={start}
                        readOnly={open.editing !== null}
                        onChange={(event) => {
                          setStart(event.target.value);
                          if (errors.start) setErrors({ ...errors, start: undefined });
                        }}
                        onKeyDown={onFieldKeyDown}
                        aria-invalid={errors.start ? true : undefined}
                        aria-describedby={errors.start ? `${id}-${day}-debut-erreur` : `${id}-${day}-debut-aide`}
                        className={`field ${errors.start ? 'field-error' : ''} ${open.editing !== null ? 'opacity-70' : ''}`}
                      />
                      {errors.start ? (
                        <p id={`${id}-${day}-debut-erreur`} role="alert" className="mt-1.5 text-sm text-[var(--color-danger)]">
                          {errors.start}
                        </p>
                      ) : (
                        <p id={`${id}-${day}-debut-aide`} className="mt-1.5 text-sm text-[var(--color-text-subtle)]">
                          {open.editing === null
                            ? 'Par exemple 19h ou 19h30'
                            : 'L’heure de début ne se modifie pas : retirez l’horaire, puis ajoutez-en un.'}
                        </p>
                      )}
                    </div>

                    <fieldset className="flex min-w-0 flex-col gap-1.5">
                      <legend className="mb-1.5 text-sm font-medium">
                        Durée <span className="font-normal text-[var(--color-text-subtle)]">(facultatif)</span>
                      </legend>
                      <div className="flex flex-wrap gap-2" data-duration-group={day}>
                        {POLL_LIMITS.durationPresets.map((minutes) => (
                          <DurationButton
                            key={minutes}
                            pressed={choice === minutes}
                            onClick={() => {
                              setChoice(choice === minutes ? null : minutes);
                              setErrors({ ...errors, duration: undefined });
                            }}
                            onKeyDown={onFieldKeyDown}
                          >
                            {formatDuration(minutes)}
                          </DurationButton>
                        ))}
                        <DurationButton
                          pressed={choice === 'other'}
                          onClick={() => {
                            const next = choice === 'other' ? null : 'other';
                            setChoice(next);
                            setErrors({ ...errors, duration: undefined });
                            if (next) focus(`[data-duration-field="${day}"]`);
                          }}
                          onKeyDown={onFieldKeyDown}
                        >
                          Autre
                        </DurationButton>
                      </div>
                      {choice === 'other' ? (
                        <div className="mt-1.5 sm:w-40">
                          <label htmlFor={`${id}-${day}-duree`} className="mb-1.5 block text-sm font-medium">
                            Durée
                          </label>
                          <input
                            id={`${id}-${day}-duree`}
                            data-duration-field={day}
                            type="text"
                            autoComplete="off"
                            enterKeyHint="done"
                            value={custom}
                            onChange={(event) => {
                              setCustom(event.target.value);
                              if (errors.duration) setErrors({ ...errors, duration: undefined });
                            }}
                            onKeyDown={onFieldKeyDown}
                            aria-invalid={errors.duration ? true : undefined}
                            aria-describedby={
                              errors.duration ? `${id}-${day}-duree-erreur` : `${id}-${day}-duree-aide`
                            }
                            className={`field ${errors.duration ? 'field-error' : ''}`}
                          />
                          {errors.duration ? null : (
                            <p id={`${id}-${day}-duree-aide`} className="mt-1.5 text-sm text-[var(--color-text-subtle)]">
                              Par exemple 2h30 ou 45 min
                            </p>
                          )}
                        </div>
                      ) : null}
                      {errors.duration ? (
                        <p id={`${id}-${day}-duree-erreur`} role="alert" className="text-sm text-[var(--color-danger)]">
                          {errors.duration}
                        </p>
                      ) : null}
                    </fieldset>
                  </div>

                  {/* Toujours là, même vide : une région qui apparaît ne s'annonce pas. */}
                  <p aria-live="polite" data-end-preview={day} className="min-h-5 text-sm">
                    {(() => {
                      const end = previewEnd(open.editing);
                      return end ? (
                        <>
                          Fin : <span className="font-medium">{end}</span>
                        </>
                      ) : null;
                    })()}
                  </p>

                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" className="btn-ghost" onClick={submit}>
                      {open.editing === null ? 'Ajouter' : 'Enregistrer la durée'}
                    </button>
                    <button
                      type="button"
                      onClick={close}
                      className="min-h-11 px-2 text-sm underline-offset-4 hover:underline"
                    >
                      Fermer
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {/* Ce qui vient de changer, dit à tous : un geste sur un jour en touche parfois plusieurs. */}
      <p role="status" data-testid="horaires-annonce" className="min-h-5 text-sm text-[var(--color-text-muted)]">
        {announcement}
      </p>
    </div>
  );
}

function DurationButton({
  pressed,
  onClick,
  onKeyDown,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      onKeyDown={(event) => {
        // Entrée et Espace pressent le bouton : seul Échap remonte à l'éditeur.
        if (event.key === 'Escape') onKeyDown(event);
      }}
      className={`min-h-11 rounded-full px-3 text-sm transition-colors ${
        pressed
          ? 'bg-[var(--color-ember)] font-semibold text-[var(--color-on-ember)]'
          : 'border border-[var(--color-rule-strong)] hover:border-[var(--color-ember)] hover:text-[var(--color-ember)]'
      }`}
    >
      {children}
    </button>
  );
}
