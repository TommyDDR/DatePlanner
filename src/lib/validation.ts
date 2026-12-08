import { z } from 'zod';
import { PASSWORD, POLL_LIMITS } from '@/config/limits';
import { passwordRulesMessage } from '@/lib/password-rules';
import { PUBLIC_ID_PATTERN } from '@/lib/public-id';
import {
  normalizeDescription,
  normalizeDisplayName,
  normalizeEmail,
  normalizePseudonym,
  normalizeTitle,
  type RuleError,
  type RuleResult,
} from '@/lib/poll-rules';

/**
 * Schémas des entrées de chaque action serveur (contracts/server-actions.md).
 *
 * Partagés par le formulaire et par le serveur : le formulaire s'en sert pour
 * aider, le serveur pour décider. Les règles de fond (jours passés, plafond,
 * jours proposés) dépendent du jour courant et de la base : elles sont
 * appliquées par le serveur avec `poll-rules`, ces schémas ne vérifient ici
 * que la forme.
 */

export { PUBLIC_ID_PATTERN };
export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Messages des erreurs de `poll-rules`, en français. */
export const RULE_MESSAGES: Record<RuleError, string> = {
  required: 'Ce champ est obligatoire.',
  too_long: 'Ce texte est trop long.',
  invalid_email: 'Adresse email invalide.',
  invalid_day: 'Un des jours est invalide.',
  past_day: 'Un jour déjà passé ne peut pas être choisi.',
  no_day: 'Choisissez au moins un jour.',
  too_many_days: `Un sondage propose au plus ${POLL_LIMITS.maxDays} jours.`,
  not_proposed: 'Un des jours ou horaires choisis ne fait plus partie du sondage.',
  invalid_slot: 'Un des horaires est invalide.',
  unreal_time: 'Cette heure n’existe pas ce jour-là (changement d’heure).',
  past_slot: 'Un horaire déjà passé ne peut pas être choisi.',
  duplicate_slot: 'Ce jour propose déjà cet horaire.',
  too_many_slots: `Un jour propose au plus ${POLL_LIMITS.maxSlotsPerDay} horaires.`,
  invalid_duration: 'La durée va de 5 minutes à 24 heures.',
  no_choice: 'Choisissez au moins un jour ou un horaire.',
};

/** Une règle de `poll-rules` branchée dans Zod, avec des messages propres au champ. */
function rule<T>(
  normalize: (raw: string) => RuleResult<T>,
  messages: Partial<Record<RuleError, string>> = {},
) {
  return z.string().transform((raw, ctx) => {
    const result = normalize(raw);
    if (result.ok) return result.value;
    ctx.addIssue({ code: 'custom', message: messages[result.error] ?? RULE_MESSAGES[result.error], input: raw });
    return z.NEVER;
  });
}

/** Une case à cocher : présente (`on`) ou absente. */
const checkbox = z.preprocess((value) => value === 'on' || value === 'true' || value === true, z.boolean());

export const publicIdSchema = z.string().regex(PUBLIC_ID_PATTERN, 'Sondage introuvable.');
export const daySchema = z.string().regex(DAY_PATTERN, RULE_MESSAGES.invalid_day);
/** Une liste de jours, bornée pour qu'une requête fabriquée ne pèse rien. */
const daysSchema = z.array(daySchema).max(POLL_LIMITS.maxDays * 2, RULE_MESSAGES.too_many_days);

/** Ce qu'un sondage peut porter de propositions, au plus : la borne des listes qui en parlent. */
const MAX_CHOICES = POLL_LIMITS.maxDays * POLL_LIMITS.maxSlotsPerDay;

/** Une proposition : un jour entier `AAAA-MM-JJ`, ou un horaire `AAAA-MM-JJTHH:MM` (spécification 003). */
export const CHOICE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;
/** Un horaire tel que le créateur l'envoie : sa clé, puis `/minutes` s'il a une durée. */
export const SLOT_SPEC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(\/\d{1,4})?$/;
/** La clé d'un horaire, sans durée. */
export const SLOT_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/**
 * Des propositions, sous le nom de champ historique `days` ou `retainedDays` :
 * un jour entier s'y écrit comme avant, un horaire par sa clé.
 */
const choicesSchema = z
  .array(z.string().regex(CHOICE_KEY_PATTERN, RULE_MESSAGES.invalid_day))
  .max(MAX_CHOICES, RULE_MESSAGES.too_many_days);
const slotSpecsSchema = z
  .array(z.string().regex(SLOT_SPEC_PATTERN, RULE_MESSAGES.invalid_slot))
  .max(MAX_CHOICES, RULE_MESSAGES.too_many_slots);
const slotKeysSchema = z
  .array(z.string().regex(SLOT_KEY_PATTERN, RULE_MESSAGES.invalid_slot))
  .max(MAX_CHOICES, RULE_MESSAGES.too_many_slots);

const emailSchema = rule(normalizeEmail, { required: 'Indiquez votre adresse email.' });
const displayNameSchema = rule(normalizeDisplayName, {
  required: 'Indiquez votre nom.',
  too_long: `Au plus ${POLL_LIMITS.displayNameMax} caractères.`,
});
const nextSchema = z.string().max(2000).optional();

/** Un mot de passe CHOISI : longueur, puis les quatre familles (FR-002). */
const newPasswordSchema = z
  .string()
  .min(PASSWORD.min, `Au moins ${PASSWORD.min} caractères.`)
  .max(PASSWORD.max, `Au plus ${PASSWORD.max} caractères.`)
  .superRefine((password, ctx) => {
    const message = passwordRulesMessage(password);
    if (message) ctx.addIssue({ code: 'custom', message, input: password });
  });

/* -------------------------------------------------------------------------- */
/* Comptes                                                                     */
/* -------------------------------------------------------------------------- */

export const registerSchema = z.object({
  email: emailSchema,
  displayName: displayNameSchema,
  password: newPasswordSchema,
  next: nextSchema,
});

/** La connexion accepte le mot de passe qui existe, sans règle de composition. */
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Indiquez votre mot de passe.').max(PASSWORD.max),
  next: nextSchema,
});

export const requestPasswordResetSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: newPasswordSchema,
});

export const updateDisplayNameSchema = z.object({ displayName: displayNameSchema });

export const deleteAccountSchema = z.object({
  password: z.string().max(PASSWORD.max).optional(),
});

/* -------------------------------------------------------------------------- */
/* Sondages                                                                    */
/* -------------------------------------------------------------------------- */

const titleSchema = rule(normalizeTitle, {
  required: 'Donnez un titre au sondage.',
  too_long: `Au plus ${POLL_LIMITS.titleMax} caractères.`,
});
const descriptionSchema = z
  .string()
  .optional()
  .pipe(
    z.string().optional().transform((raw, ctx) => {
      const result = normalizeDescription(raw);
      if (result.ok) return result.value;
      ctx.addIssue({ code: 'custom', message: `Au plus ${POLL_LIMITS.descriptionMax} caractères.`, input: raw });
      return z.NEVER;
    }),
  );

export const createPollSchema = z.object({
  title: titleSchema,
  description: descriptionSchema,
  days: daysSchema,
  /** Les horaires des jours qui en ont ; aucun : un sondage de jours entiers. */
  slots: slotSpecsSchema.optional(),
  requireAccount: checkbox,
  notifyOwner: checkbox,
  multipleRetainedDays: checkbox,
  resultsBeforeVote: checkbox,
});

export const updatePollDetailsSchema = z.object({
  publicId: publicIdSchema,
  title: titleSchema,
  description: descriptionSchema,
});

/** Les jours à ajouter et ceux à retirer, envoyés ensemble par le calendrier du créateur. */
export const changePollDaysSchema = z.object({ publicId: publicIdSchema, add: daysSchema, remove: daysSchema });

/**
 * Les horaires à ajouter, ceux à retirer et ceux dont la durée change, envoyés
 * ensemble par l'éditeur du créateur. `durations` : l'horaire avec sa nouvelle
 * durée, ou sans `/minutes` pour la lui retirer.
 */
export const changePollSlotsSchema = z.object({
  publicId: publicIdSchema,
  add: slotSpecsSchema,
  remove: slotKeysSchema,
  durations: slotSpecsSchema,
});

export const setPollOptionsSchema = z.object({
  publicId: publicIdSchema,
  requireAccount: checkbox.optional(),
  notifyOwner: checkbox.optional(),
  multipleRetainedDays: checkbox.optional(),
  resultsBeforeVote: checkbox.optional(),
});

/**
 * Les dates retenues, une par champ `retainedDays` : des propositions, un jour
 * entier ou un horaire. Aucune : clos sans date.
 */
export const closePollSchema = z.object({ publicId: publicIdSchema, retainedDays: choicesSchema });

export const setRetainedDaysSchema = closePollSchema;

export const pollOnlySchema = z.object({ publicId: publicIdSchema });

export const deleteResponseSchema = z.object({
  publicId: publicIdSchema,
  responseId: z.uuid('Réponse introuvable.'),
});

/** La version d'un sondage qu'une page vient d'afficher (décision 034). */
export const markPollSeenSchema = z.object({ publicId: publicIdSchema, version: z.iso.datetime() });

/* -------------------------------------------------------------------------- */
/* Réponses                                                                    */
/* -------------------------------------------------------------------------- */

export const submitResponseSchema = z.object({
  publicId: publicIdSchema,
  // Les propositions cochées : un jour entier, ou un horaire par sa clé.
  days: choicesSchema,
  // Exigé sans session, refusé avec : le serveur tranche selon la session.
  pseudonym: z.string().max(500).optional(),
});

export const pseudonymSchema = rule(normalizePseudonym, {
  required: 'Indiquez votre nom ou un pseudo.',
  too_long: `Au plus ${POLL_LIMITS.pseudonymMax} caractères.`,
});

/* -------------------------------------------------------------------------- */
/* Notifications                                                               */
/* -------------------------------------------------------------------------- */

export const disableOwnerDigestSchema = z.object({ token: z.string().min(10).max(500) });

/* -------------------------------------------------------------------------- */
/* Administration                                                              */
/* -------------------------------------------------------------------------- */

export const adminDeleteUserSchema = z.object({ userId: z.uuid('Compte introuvable.') });

/* -------------------------------------------------------------------------- */
/* Lecture d'un formulaire                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Les champs d'un `FormData` en objet simple. Les clés de `arrays` sont lues
 * en listes (`getAll`) ; les autres gardent leur première valeur. Un champ
 * fichier n'a rien à faire ici : il est ignoré.
 */
export function readForm(form: FormData, arrays: readonly string[] = []): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of new Set(form.keys())) {
    if (arrays.includes(key)) {
      out[key] = form.getAll(key).filter((value): value is string => typeof value === 'string');
    } else {
      const value = form.get(key);
      if (typeof value === 'string') out[key] = value;
    }
  }
  for (const key of arrays) out[key] ??= [];
  return out;
}

/** Le premier message de chaque champ en erreur. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? String(issue.path[0]) : '_form';
    fields[key] ??= issue.message;
  }
  return fields;
}
