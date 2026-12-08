'use client';

import { useActionState, useMemo, useState } from 'react';
import { ActionForm, ConfirmSubmit } from '@/components/action-form';
import { CopyLink } from '@/components/copy-link';
import { DatePicker, type DayBadge, type MarkState } from '@/components/date-picker';
import { FieldError, FormAlert, SubmitButton } from '@/components/form-parts';
import { SlotEditor } from '@/components/slot-editor';
import { POLL_LIMITS } from '@/config/limits';
import { byPopularity, voteCountLabel } from '@/lib/availability';
import { addDays, monthsToShow } from '@/lib/date-picker';
import { draftChanges, draftFromMarks, draftMarks, EMPTY_DRAFT, lockedDays, type DaysDraft, type SavedDays } from '@/lib/days-draft';
import { fieldError, type FormState } from '@/lib/form-state';
import { formatLongDay } from '@/lib/paris-day';
import {
  choiceKeys,
  durationOf,
  formatChoiceLong,
  formatChoiceShort,
  formatSlot,
  parseChoiceKey,
  slotKey,
  type ChoiceKey,
  type ParisClock,
  type SlotsOfPoll,
} from '@/lib/slots';
import { slotChanges, slotSpecs, type SlotsDraft } from '@/lib/slots-draft';
import { enumerate, plural } from '@/lib/text';
import {
  changePollDaysAction,
  changePollSlotsAction,
  closePollAction,
  deletePollAction,
  deleteResponseAction,
  reopenPollAction,
  setPollOptionsAction,
  setRetainedDaysAction,
  updatePollDetailsAction,
} from '../actions';

/** Un seul état : « proposé ». Les champs partent du brouillon, pas du calendrier. */
const PROPOSED: readonly MarkState[] = [{ label: 'proposé', plural: 'proposés', tone: 'fill' }];

type Props = {
  publicId: string;
  shareUrl: string;
  title: string;
  description: string | null;
  status: 'OPEN' | 'CLOSED';
  /** Les propositions retenues, triées : un jour entier, ou un horaire. */
  retained: ChoiceKey[];
  days: string[];
  /** Les horaires des jours qui en ont ; un jour absent est un jour entier (spécification 003). */
  slots: SlotsOfPoll;
  /** Les horaires qu'un répondant a cochés lui-même, et par combien : ils ne se retirent plus. */
  slotLocks: Record<string, number>;
  /** Les votes de chaque horaire, par jour puis par minute de début. */
  slotCounts: Record<string, Record<number, number>>;
  clock: ParisClock;
  /** Pastilles de votes, par jour : un jour voté ne se retire plus. */
  badges: Record<string, DayBadge>;
  responses: Array<{ id: string; name: string; account: boolean }>;
  requireAccount: boolean;
  notifyOwner: boolean;
  multipleRetainedDays: boolean;
  resultsBeforeVote: boolean;
  today: string;
  /** Faux juste après la création : le bandeau « Sondage créé » montre déjà le lien. */
  showShare: boolean;
};

const SECTION = 'flex flex-col gap-3 border-t border-[var(--color-rule)] pt-5';
const TITLE = 'text-base font-semibold';

/**
 * Le panneau du créateur (contracts/pages.md), rendu à lui seul : partage,
 * titre, jours, options, clôture, réponses, suppression. Chaque geste est une
 * action serveur qui revérifie le propriétaire (FR-028).
 */
export function OwnerPanel(props: Props) {
  const { publicId } = props;
  const hidden = <input type="hidden" name="publicId" value={publicId} />;

  return (
    <section aria-labelledby="gestion" className="surface-raised flex flex-col gap-5 p-4 sm:p-6">
      <div className="flex flex-col gap-1">
        <p className="label-tech">Vous êtes le créateur</p>
        <h2 id="gestion" className="text-lg font-semibold">
          Gérer le sondage
        </h2>
      </div>

      {props.showShare ? <CopyLink url={props.shareUrl} /> : null}

      <ClosingSection {...props} />

      <div className={SECTION}>
        <h3 className={TITLE}>Titre et description</h3>
        <ActionForm action={updatePollDetailsAction} success="Enregistré.">
          {(state) => (
            <>
              {hidden}
              <label htmlFor="gestion-titre" className="text-sm font-medium">
                Titre
              </label>
              <input
                id="gestion-titre"
                name="title"
                required
                maxLength={POLL_LIMITS.titleMax}
                defaultValue={props.title}
                className="field"
              />
              <FieldError id="gestion-titre-erreur" message={fieldError(state, 'title')} />
              <label htmlFor="gestion-description" className="text-sm font-medium">
                Description
              </label>
              <textarea
                id="gestion-description"
                name="description"
                rows={3}
                maxLength={POLL_LIMITS.descriptionMax}
                defaultValue={props.description ?? ''}
                className="field resize-y"
              />
              <div>
                <SubmitButton className="btn-ghost">Enregistrer</SubmitButton>
              </div>
            </>
          )}
        </ActionForm>
      </div>

      <DaysSection {...props} />

      <SlotsSection {...props} />

      <div className={SECTION}>
        <h3 className={TITLE}>Options</h3>
        <ActionForm action={setPollOptionsAction} success="Options enregistrées.">
          {() => (
            <>
              {hidden}
              <label className="flex items-start gap-3">
                <input type="checkbox" name="requireAccount" defaultChecked={props.requireAccount} className="mt-1 size-4 accent-[var(--color-ember)]" />
                <span>Répondants connectés uniquement</span>
              </label>
              <label className="flex items-start gap-3">
                <input type="checkbox" name="notifyOwner" defaultChecked={props.notifyOwner} className="mt-1 size-4 accent-[var(--color-ember)]" />
                <span>Me prévenir des nouvelles réponses par email</span>
              </label>
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  name="multipleRetainedDays"
                  defaultChecked={props.multipleRetainedDays}
                  className="mt-1 size-4 accent-[var(--color-ember)]"
                />
                <span>Plusieurs dates retenues</span>
              </label>
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  name="resultsBeforeVote"
                  defaultChecked={props.resultsBeforeVote}
                  className="mt-1 size-4 accent-[var(--color-ember)]"
                />
                <span>Résultats visibles avant d’avoir voté</span>
              </label>
              <div>
                <SubmitButton className="btn-ghost">Enregistrer les options</SubmitButton>
              </div>
            </>
          )}
        </ActionForm>
      </div>

      <div className={SECTION}>
        <h3 className={TITLE}>Réponses reçues</h3>
        {props.responses.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">Aucune réponse pour l’instant.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-[var(--color-rule)]">
            {props.responses.map((response) => (
              <li key={response.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span>
                  {response.name}
                  {response.account ? <span className="label-tech ml-2 !text-[var(--color-jade)]">compte</span> : null}
                </span>
                <ActionForm action={deleteResponseAction} className="flex flex-col gap-2">
                  {() => (
                    <>
                      {hidden}
                      <input type="hidden" name="responseId" value={response.id} />
                      <ConfirmSubmit
                        label="Supprimer"
                        confirmLabel="Supprimer la réponse"
                        question={`Supprimer la réponse de ${response.name} ?`}
                      />
                    </>
                  )}
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={SECTION}>
        <h3 className={TITLE}>Supprimer le sondage</h3>
        <p className="text-sm text-[var(--color-text-muted)]">Le sondage et toutes ses réponses disparaissent ; le lien ne mène plus à rien.</p>
        <ActionForm action={deletePollAction}>
          {() => (
            <>
              {hidden}
              <ConfirmSubmit
                label="Supprimer le sondage"
                confirmLabel="Supprimer définitivement"
                question="Supprimer ce sondage et toutes ses réponses ?"
              />
            </>
          )}
        </ActionForm>
      </div>
    </section>
  );
}

/** Les propositions les plus votées offertes d'une touche, au-dessus du calendrier. */
const FAVORITES_SHOWN = 3;

/** Le jour d'une proposition. */
const dayOf = (key: ChoiceKey) => parseChoiceKey(key)?.day ?? key;

/** Les jours qui portent une proposition, sans doublon, triés. */
const daysOf = (keys: readonly ChoiceKey[]) => [...new Set(keys.map(dayOf))].sort();

/**
 * Les dates retenues, choisies sur un calendrier plutôt que dans une liste :
 * un sondage peut proposer toute une année, et la liste déroulante devenait
 * interminable. Seuls les jours proposés se choisissent, pastilles de votes
 * en vue ; les propositions les plus votées se prennent aussi d'une touche.
 *
 * Une date retenue est une PROPOSITION (spécification 003, FR-022) : sur un
 * jour à plusieurs horaires, le calendrier choisit le jour, et ses horaires
 * se présentent dessous - le plus voté d'abord pris. Un jour à horaires ne se
 * retient pas sans heure.
 *
 * Une seule date, ou plusieurs si le sondage le permet (décision 039) :
 * chacune part dans un champ caché `retainedDays` ; sans date retenue, aucun
 * ne part.
 */
function RetainedDaysPicker({
  days,
  slots,
  slotCounts,
  badges,
  today,
  value,
  multiple,
}: Pick<Props, 'days' | 'slots' | 'slotCounts' | 'badges' | 'today'> & { value: readonly ChoiceKey[]; multiple: boolean }) {
  const [chosen, setChosen] = useState<readonly ChoiceKey[]>(value);
  // Un raccourci qui prend un jour remonte le calendrier, qui s'ouvre alors sur son mois.
  const [jump, setJump] = useState<{ count: number; day: string | null }>({ count: 0, day: null });
  const min = days[0] ?? today;
  const max = days[days.length - 1] ?? today;
  const disabled = useMemo(() => {
    const proposed = new Set(days);
    const out: string[] = [];
    for (let day = min; day <= max; day = addDays(day, 1)) if (!proposed.has(day)) out.push(day);
    return out;
  }, [days, min, max]);

  /** Les votes d'une proposition : ceux de son horaire, ou la pastille de son jour entier. */
  const countOf = useMemo(() => {
    return (key: ChoiceKey) => {
      const parsed = parseChoiceKey(key);
      if (!parsed) return 0;
      return parsed.minute === null ? (badges[parsed.day]?.count ?? 0) : (slotCounts[parsed.day]?.[parsed.minute] ?? 0);
    };
  }, [badges, slotCounts]);
  const favorites = useMemo(
    () =>
      byPopularity(choiceKeys(days, slots).map((key) => ({ key, count: countOf(key) })))
        .filter(({ count }) => count > 0)
        .slice(0, FAVORITES_SHOWN),
    [days, slots, countOf],
  );
  const markedMonths = useMemo(() => [...new Set(days.map((day) => day.slice(0, 7)))], [days]);
  const label = multiple ? 'Dates retenues' : 'Date retenue';
  const label_ = (key: ChoiceKey) => formatChoiceShort(key, durationOf(slots, key));

  /** Ce qu'on retient d'un jour en le choisissant au calendrier : lui, ou son horaire le plus voté. */
  function defaultOf(day: string): ChoiceKey {
    const ofDay = slots[day] ?? [];
    if (ofDay.length === 0) return day;
    const best = byPopularity(ofDay.map((slot) => ({ key: slotKey(day, slot.minute), count: countOf(slotKey(day, slot.minute)) })));
    return best[0]!.key;
  }

  /** Le calendrier a changé de jours : ceux qui restent gardent leur choix, les nouveaux prennent le leur. */
  function onDays(next: readonly string[]) {
    const kept = chosen.filter((key) => next.includes(dayOf(key)));
    const known = new Set(kept.map(dayOf));
    setChosen([...kept, ...next.filter((day) => !known.has(day)).map(defaultOf)].sort());
  }

  /** En choix simple, le raccourci prend sa proposition ; en choix multiple, il l'ajoute ou la rend. */
  function pickFavorite(key: ChoiceKey) {
    if (multiple && chosen.includes(key)) {
      setChosen(chosen.filter((other) => other !== key));
      return;
    }
    setChosen(multiple ? [...chosen, key].sort() : [key]);
    setJump(({ count }) => ({ count: count + 1, day: dayOf(key) }));
  }

  /** Un horaire d'un jour choisi : en choix simple il remplace, en choix multiple il s'ajoute ou se rend. */
  function pickSlot(key: ChoiceKey) {
    if (!multiple) setChosen([key]);
    else setChosen(chosen.includes(key) ? chosen.filter((other) => other !== key) : [...chosen, key].sort());
  }

  const chosenDays = daysOf(chosen);
  // Les jours choisis qui proposent plusieurs horaires : il faut dire lequel.
  const toSettle = chosenDays.filter((day) => (slots[day]?.length ?? 0) > 1);

  return (
    <div className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">{label}</legend>
        {chosen.map((key) => (
          <input key={key} type="hidden" name="retainedDays" value={key} />
        ))}
        {favorites.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-[var(--color-text-muted)]">Les plus choisis :</span>
            {favorites.map(({ key, count }) => (
              <button
                key={key}
                type="button"
                aria-pressed={chosen.includes(key)}
                aria-label={`${formatChoiceLong(key, durationOf(slots, key))}, ${voteCountLabel(count)}`}
                onClick={() => pickFavorite(key)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm transition-colors ${
                  chosen.includes(key)
                    ? 'bg-[var(--color-jade)] font-semibold text-[var(--color-on-jade)]'
                    : 'border border-[var(--color-rule-strong)] hover:border-[var(--color-ember)] hover:text-[var(--color-ember)]'
                }`}
              >
                <span className="first-letter:uppercase">{label_(key)}</span>
                <span className="font-mono text-xs">{count}</span>
              </button>
            ))}
          </div>
        ) : null}
        <DatePicker
          key={jump.count}
          mode={multiple ? 'multiple' : 'single'}
          months={monthsToShow(days)}
          label={label}
          today={today}
          min={min}
          max={max}
          disabled={disabled}
          highlighted={days}
          highlightLabel="jour proposé"
          matchLabel="date retenue"
          disabledLabel="non proposé"
          value={Object.fromEntries(chosenDays.map((day) => [day, 1]))}
          onChange={(marks) => onDays(Object.keys(marks).filter((day) => marks[day]).sort())}
          badges={badges}
          markedMonths={markedMonths}
          initialDay={(favorites[0] ? dayOf(favorites[0].key) : null) ?? days.find((day) => day >= today) ?? null}
          openOn={jump.day}
          summary={
            // Toujours sous la légende, même court : « Aucune date retenue » ne se colle pas à ses pastilles.
            <p aria-live="polite" className="basis-full text-xs text-[var(--color-text-muted)]">
              {chosen.length > 0 ? (
                <>
                  {chosen.length === 1 ? 'Retenue : ' : 'Retenues : '}
                  <span className="font-medium text-[var(--color-text)]">{retainedSummary(chosen, slots)}</span>
                  {' · '}
                  <button
                    type="button"
                    onClick={() => setChosen([])}
                    className="text-[var(--color-ember)] underline-offset-2 hover:underline"
                  >
                    Sans date retenue
                  </button>
                </>
              ) : (
                'Aucune date retenue'
              )}
            </p>
          }
        />
      </fieldset>
      {toSettle.map((day) => (
        <div
          key={day}
          role={multiple ? 'group' : 'radiogroup'}
          aria-label={`Horaire retenu, ${formatLongDay(day)}`}
          data-retained-slots={day}
          className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4"
        >
          <p className="shrink-0 text-sm font-medium first-letter:uppercase sm:w-56">{formatLongDay(day)}</p>
          <div className="flex flex-wrap gap-2">
            {slots[day]!.map((slot) => {
              const key = slotKey(day, slot.minute);
              const count = countOf(key);
              const picked = chosen.includes(key);
              return (
                <label
                  key={key}
                  className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm transition-colors ${
                    picked
                      ? 'border-[var(--color-jade)] bg-[var(--color-jade)] font-semibold text-[var(--color-on-jade)]'
                      : 'border-[var(--color-rule-strong)] hover:border-[var(--color-ember)]'
                  }`}
                >
                  <input
                    type={multiple ? 'checkbox' : 'radio'}
                    // Sans `name` : le groupe ne part pas avec le formulaire, les champs cachés s'en chargent.
                    checked={picked}
                    onChange={() => pickSlot(key)}
                    aria-label={`${formatSlot(slot)}, ${voteCountLabel(count)}`}
                    className="size-4 accent-[var(--color-ember)]"
                  />
                  <span aria-hidden="true">{formatSlot(slot)}</span>
                  <span aria-hidden="true" className="font-mono text-xs">
                    {count}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Au-delà, le résumé compte les dates au lieu de les nommer. */
const SUMMARY_NAMED = 3;

/** « lundi 12 octobre 2026 à 16 h » ; « lun. 12 oct. et mar. 13 oct. · 16 h » ; « 5 dates ». */
function retainedSummary(keys: readonly ChoiceKey[], slots: SlotsOfPoll): string {
  if (keys.length === 1) return formatChoiceLong(keys[0]!, durationOf(slots, keys[0]!));
  if (keys.length > SUMMARY_NAMED) return `${keys.length} dates`;
  return enumerate(keys.map((key) => formatChoiceShort(key, durationOf(slots, key))));
}

function ClosingSection({
  publicId,
  status,
  retained,
  multipleRetainedDays,
  days,
  slots,
  slotCounts,
  badges,
  today,
}: Props) {
  // Les jours, les horaires, les dates enregistrées ou l'option changent : le choix en cours repart d'eux.
  const picker = (
    <RetainedDaysPicker
      key={`${choiceKeys(days, slots).join(',')}|${retained.join(',')}|${multipleRetainedDays}`}
      days={days}
      slots={slots}
      slotCounts={slotCounts}
      badges={badges}
      today={today}
      value={retained}
      multiple={multipleRetainedDays}
    />
  );
  const hidden = <input type="hidden" name="publicId" value={publicId} />;
  if (status === 'OPEN') {
    return (
      <div className={SECTION}>
        <h3 className={TITLE}>Clore le sondage</h3>
        <p className="text-sm text-[var(--color-text-muted)]">
          {multipleRetainedDays
            ? 'Plus personne ne pourra répondre. Désignez les dates retenues : les répondants connectés en seront prévenus par email.'
            : 'Plus personne ne pourra répondre. Désignez la date retenue : les répondants connectés en seront prévenus par email.'}
        </p>
        <ActionForm action={closePollAction}>
          {(state) => (
            <>
              {hidden}
              {picker}
              <FieldError id="clore-erreur" message={fieldError(state, 'retainedDays')} />
              <div>
                <SubmitButton>Clore le sondage</SubmitButton>
              </div>
            </>
          )}
        </ActionForm>
      </div>
    );
  }
  return (
    <div className={SECTION}>
      <h3 className={TITLE}>Sondage clos</h3>
      <ActionForm
        action={setRetainedDaysAction}
        success={multipleRetainedDays ? 'Dates retenues enregistrées.' : 'Date retenue enregistrée.'}
      >
        {(state) => (
          <>
            {hidden}
            {picker}
            <FieldError id="retenue-erreur" message={fieldError(state, 'retainedDays')} />
            <div>
              <SubmitButton className="btn-ghost">
                {multipleRetainedDays ? 'Enregistrer les dates retenues' : 'Enregistrer la date retenue'}
              </SubmitButton>
            </div>
          </>
        )}
      </ActionForm>
      <ActionForm action={reopenPollAction}>
        {() => (
          <>
            {hidden}
            <div>
              <SubmitButton className="btn-ghost">Rouvrir le sondage</SubmitButton>
            </div>
          </>
        )}
      </ActionForm>
    </div>
  );
}

/**
 * Les jours proposés, sur le seul calendrier (FR-027, décision 031) : un jour
 * orangé est proposé et sans vote - un clic le retire -, un jour gris a déjà
 * reçu un vote et reste, un jour libre s'ajoute d'un clic. Rien ne part avant
 * « Enregistrer les jours », qui envoie ajouts et retraits ensemble.
 */
function DaysSection(props: Props) {
  const [state, action] = useActionState(changePollDaysAction, null);
  return (
    <div className={SECTION}>
      <h3 className={TITLE}>Jours proposés</h3>
      <p className="text-sm text-[var(--color-text-subtle)]">
        Touchez un jour libre pour l’ajouter, un jour orangé pour le retirer. Les jours grisés ont déjà reçu un vote :
        ils restent.
      </p>
      <form action={action} className="flex flex-col gap-3">
        {/* Les jours enregistrés changent : le brouillon repart de zéro. */}
        <DaysEditor key={props.days.join(',')} {...props} state={state} />
      </form>
    </div>
  );
}

function DaysEditor({ publicId, days, badges, retained, today, state }: Props & { state: FormState }) {
  const [draft, setDraft] = useState<DaysDraft>(EMPTY_DRAFT);
  // Un jour retenu, ou dont un horaire l'est, ne se retire pas.
  const retainedDays = useMemo(() => daysOf(retained), [retained]);
  // Relu à chaque mise à jour en direct : un vote arrivé pendant qu'on
  // prépare ses changements verrouille aussitôt son jour.
  const saved = useMemo<SavedDays>(
    () => ({ days, voted: new Set(Object.keys(badges).filter((day) => badges[day]!.count > 0)), retainedDays }),
    [days, badges, retainedDays],
  );
  const locked = useMemo(() => lockedDays(saved), [saved]);
  const marks = useMemo(() => draftMarks(saved, draft), [saved, draft]);
  const changes = draftChanges(saved, draft);
  const dirty = changes.add.length + changes.remove.length > 0;
  const markedMonths = [
    ...new Set([...days, ...changes.add].filter((day) => day >= today).map((day) => day.slice(0, 7))),
  ].sort();

  return (
    <>
      <input type="hidden" name="publicId" value={publicId} />
      {changes.add.map((day) => (
        <input key={`add-${day}`} type="hidden" name="add" value={day} />
      ))}
      {changes.remove.map((day) => (
        <input key={`remove-${day}`} type="hidden" name="remove" value={day} />
      ))}
      {/* Un retrait devancé par un vote est dit ci-dessous : l'erreur du serveur n'y ajouterait rien. */}
      {state?.error?.code === 'DAY_HAS_VOTES' && changes.overtaken.length > 0 ? null : <FormAlert state={state} />}
      {changes.overtaken.length > 0 ? (
        <p
          role="alert"
          data-testid="retrait-devance"
          className="rounded-[10px] border border-[color-mix(in_oklab,var(--color-rust)_45%,transparent)] bg-[color-mix(in_oklab,var(--color-rust)_8%,transparent)] px-4 py-3 text-sm"
        >
          {overtakenMessage(changes.overtaken)}
        </p>
      ) : null}
      <DatePicker
        mode="multiple"
        months={2}
        label="Jours proposés"
        today={today}
        min={today}
        states={PROPOSED}
        value={marks}
        onChange={(next) => setDraft((previous) => draftFromMarks(next, saved, previous))}
        locked={locked}
        lockedLabel="déjà voté"
        withdrawn={changes.remove}
        withdrawnLabel="à retirer"
        badges={badges}
        retainedDays={retainedDays}
        markedMonths={markedMonths}
        initialDay={days.find((day) => day >= today) ?? null}
        summary={
          <p aria-live="polite" className="text-xs text-[var(--color-text-muted)]">
            {dirty ? (
              <>
                {[
                  changes.add.length > 0 ? `${dayCount(changes.add.length)} à ajouter` : null,
                  changes.remove.length > 0 ? `${dayCount(changes.remove.length)} à retirer` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                {' · '}
                <button
                  type="button"
                  onClick={() => setDraft(EMPTY_DRAFT)}
                  className="text-[var(--color-ember)] underline-offset-2 hover:underline"
                >
                  Annuler les changements
                </button>
              </>
            ) : (
              'Aucun changement'
            )}
          </p>
        }
      />
      <FieldError id="jours-erreur" message={fieldError(state, 'days')} />
      {changes.remaining === 0 ? (
        <p className="text-sm text-[var(--color-danger)]">Un sondage garde au moins un jour.</p>
      ) : null}
      <div>
        <SubmitButton className="btn-ghost" disabled={!dirty || changes.remaining === 0}>
          Enregistrer les jours
        </SubmitButton>
      </div>
      {state?.done && !dirty ? (
        <p role="status" className="text-sm text-[var(--color-jade)]">
          Jours enregistrés.
        </p>
      ) : null}
    </>
  );
}

/**
 * Les horaires d'un sondage déjà partagé (spécification 003, FR-024, FR-032,
 * FR-036) : le même éditeur qu'à la création, sur les jours enregistrés et à
 * venir. Rien ne part avant « Enregistrer les horaires », qui envoie ajouts,
 * retraits et durées changées ensemble.
 *
 * Un horaire qu'un répondant a coché, ou qui est retenu, ne se retire plus :
 * il est grisé, et dit pourquoi. Sa durée, elle, se corrige toujours. Un jour
 * entier déjà voté accepte des horaires : ses votes valent pour chacun
 * (FR-025), et une note le dit avant qu'on en ajoute.
 */
function SlotsSection(props: Props) {
  const [state, action] = useActionState(changePollSlotsAction, null);
  return (
    <div className={SECTION}>
      <h3 className={TITLE}>Horaires</h3>
      <p className="text-sm text-[var(--color-text-subtle)]">
        Précisez un ou plusieurs horaires par jour ; un jour sans horaire reste une journée entière. Un jour ajouté au
        calendrier s’enregistre d’abord : enregistrez les jours pour leur donner des horaires.
      </p>
      <form action={action} className="flex flex-col gap-3">
        {/* Les horaires enregistrés changent : le brouillon repart d'eux. */}
        <SlotsForm key={`${props.days.join(',')}|${slotSpecs(props.slots).join(',')}`} {...props} state={state} />
      </form>
    </div>
  );
}

function SlotsForm({
  publicId,
  days,
  slots,
  slotLocks,
  retained,
  badges,
  clock,
  state,
}: Props & { state: FormState }) {
  const [draft, setDraft] = useState<SlotsDraft>(slots);
  const upcoming = useMemo(() => days.filter((day) => day >= clock.day), [days, clock.day]);
  const changes = slotChanges(slots, draft);
  const dirty = changes.add.length + changes.remove.length + changes.durations.length > 0;

  // Relu à chaque mise à jour en direct : un horaire coché pendant qu'on
  // prépare ses changements se verrouille aussitôt.
  const locked = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [day, ofDay] of Object.entries(slots)) {
      for (const slot of ofDay) {
        const key = slotKey(day, slot.minute);
        const voters = slotLocks[key] ?? 0;
        if (retained.includes(key)) out[key] = 'date retenue';
        else if (voters > 0) out[key] = `choisi par ${plural(voters, 'répondant')}`;
      }
    }
    return out;
  }, [slots, slotLocks, retained]);

  const notes = useMemo(() => {
    const out: Record<string, string> = {};
    for (const day of upcoming) {
      if ((slots[day]?.length ?? 0) > 0) continue;
      const voters = badges[day]?.count ?? 0;
      if (retained.includes(day)) out[day] = 'Date retenue : changez-la avant de lui donner des horaires.';
      else if (voters === 1) out[day] = 'La personne disponible ce jour-là comptera pour chaque horaire.';
      else if (voters > 1) out[day] = `Les ${voters} personnes disponibles ce jour-là compteront pour chaque horaire.`;
    }
    return out;
  }, [upcoming, slots, badges, retained]);

  if (upcoming.length === 0) {
    return <p className="text-sm text-[var(--color-text-muted)]">Tous les jours proposés sont passés.</p>;
  }

  return (
    <>
      <input type="hidden" name="publicId" value={publicId} />
      {changes.add.map((spec) => (
        <input key={`add-${spec}`} type="hidden" name="add" value={spec} />
      ))}
      {changes.remove.map((key) => (
        <input key={`remove-${key}`} type="hidden" name="remove" value={key} />
      ))}
      {changes.durations.map((spec) => (
        <input key={`durations-${spec}`} type="hidden" name="durations" value={spec} />
      ))}
      <FormAlert state={state} />
      <SlotEditor days={upcoming} value={draft} onChange={setDraft} clock={clock} locked={locked} notes={notes} />
      <FieldError id="horaires-erreur" message={fieldError(state, 'slots')} />
      <p aria-live="polite" className="text-xs text-[var(--color-text-muted)]">
        {dirty ? (
          <>
            {[
              changes.add.length > 0 ? `${plural(changes.add.length, 'horaire')} à ajouter` : null,
              changes.remove.length > 0 ? `${plural(changes.remove.length, 'horaire')} à retirer` : null,
              changes.durations.length > 0
                ? `${plural(changes.durations.length, 'durée')} à changer`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            {' · '}
            <button
              type="button"
              onClick={() => setDraft(slots)}
              className="text-[var(--color-ember)] underline-offset-2 hover:underline"
            >
              Annuler les changements
            </button>
          </>
        ) : (
          'Aucun changement'
        )}
      </p>
      <div>
        <SubmitButton className="btn-ghost" disabled={!dirty}>
          Enregistrer les horaires
        </SubmitButton>
      </div>
      {state?.done && !dirty ? (
        <p role="status" className="text-sm text-[var(--color-jade)]">
          Horaires enregistrés.
        </p>
      ) : null}
    </>
  );
}

function dayCount(n: number): string {
  return `${n} jour${n > 1 ? 's' : ''}`;
}

/** « Le lundi 12 octobre vient de recevoir un vote : il reste dans le sondage. » */
function overtakenMessage(days: readonly string[]): string {
  const names = days.map((day) => `le ${formatLongDay(day)}`);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}` : names[0]!;
  const subject = list.charAt(0).toUpperCase() + list.slice(1);
  return names.length > 1
    ? `${subject} viennent de recevoir un vote : ils restent dans le sondage.`
    : `${subject} vient de recevoir un vote : il reste dans le sondage.`;
}

