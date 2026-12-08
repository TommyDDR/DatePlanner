import { describe, expect, it } from 'vitest';
import {
  changePollSlotsSchema,
  closePollSchema,
  createPollSchema,
  fieldErrors,
  readForm,
  RULE_MESSAGES,
  submitResponseSchema,
} from '@/lib/validation';

function form(entries: Array<[string, string]>): FormData {
  const data = new FormData();
  for (const [key, value] of entries) data.append(key, value);
  return data;
}

describe('readForm', () => {
  it('lit les listes et les champs simples', () => {
    const values = readForm(
      form([
        ['title', 'Dîner'],
        ['days', '2026-10-01'],
        ['days', '2026-10-02'],
      ]),
      ['days'],
    );
    expect(values).toEqual({ title: 'Dîner', days: ['2026-10-01', '2026-10-02'] });
  });

  it('donne une liste vide à une liste absente', () => {
    expect(readForm(form([]), ['days'])).toEqual({ days: [] });
  });
});

describe('createPollSchema', () => {
  it('normalise titre et description, lit les cases à cocher', () => {
    const parsed = createPollSchema.parse({
      title: '  Dîner  ',
      description: '   ',
      days: ['2026-10-01'],
      notifyOwner: 'on',
      multipleRetainedDays: 'on',
    });
    expect(parsed).toEqual({
      title: 'Dîner',
      description: null,
      days: ['2026-10-01'],
      requireAccount: false,
      notifyOwner: true,
      multipleRetainedDays: true,
      resultsBeforeVote: false,
    });
  });

  it('signale le titre manquant avec son message', () => {
    const result = createPollSchema.safeParse({ title: ' ', days: [] });
    expect(result.success).toBe(false);
    expect(fieldErrors(result.error!)).toMatchObject({ title: 'Donnez un titre au sondage.' });
  });

  it('refuse un jour mal écrit', () => {
    const result = createPollSchema.safeParse({ title: 'x', days: ['1/10/2026'] });
    expect(result.success).toBe(false);
  });
});

describe('dates retenues', () => {
  it('aucun champ vaut aucune date ; chaque champ, une date', () => {
    const none = readForm(form([['publicId', 'a'.repeat(22)]]), ['retainedDays']);
    expect(closePollSchema.parse(none).retainedDays).toEqual([]);
    const two = readForm(
      form([
        ['publicId', 'a'.repeat(22)],
        ['retainedDays', '2026-10-01'],
        ['retainedDays', '2026-10-03'],
      ]),
      ['retainedDays'],
    );
    expect(closePollSchema.parse(two).retainedDays).toEqual(['2026-10-01', '2026-10-03']);
  });

  it('refuse un jour mal écrit', () => {
    expect(closePollSchema.safeParse({ publicId: 'a'.repeat(22), retainedDays: [''] }).success).toBe(false);
  });
});

describe('submitResponseSchema', () => {
  it('refuse un identifiant de sondage mal formé', () => {
    expect(submitResponseSchema.safeParse({ publicId: '../etc', days: [] }).success).toBe(false);
  });
});

/** Horaires et propositions (spécification 003). */
describe('horaires', () => {
  const publicId = 'a'.repeat(22);
  const base = { title: 'Dîner', days: ['2026-12-11', '2026-12-12'] };

  it('crée sans horaire : le champ peut manquer', () => {
    expect(createPollSchema.parse(base).slots).toBeUndefined();
  });

  it('accepte des horaires, avec ou sans durée', () => {
    const slots = ['2026-12-11T19:00', '2026-12-12T16:00/120'];
    expect(createPollSchema.parse({ ...base, slots }).slots).toEqual(slots);
  });

  it.each(['2026-12-11', '19:00', '2026-12-11T19h00', '2026-12-11T19:00/', '2026-12-11T19:00/12345'])(
    'refuse l’horaire mal formé « %s »',
    (slot) => {
      const result = createPollSchema.safeParse({ ...base, slots: [slot] });
      expect(result.success).toBe(false);
      if (!result.success) expect(fieldErrors(result.error).slots).toBe(RULE_MESSAGES.invalid_slot);
    },
  );

  it('borne la liste des horaires', () => {
    const many = Array.from({ length: 366 * 8 + 1 }, () => '2026-12-11T19:00');
    expect(createPollSchema.safeParse({ ...base, slots: many }).success).toBe(false);
  });

  it('lit une réponse et des dates retenues en propositions : un jour, ou un horaire', () => {
    const choices = ['2026-12-11', '2026-12-12T16:00'];
    expect(submitResponseSchema.parse({ publicId, days: choices }).days).toEqual(choices);
    expect(closePollSchema.parse({ publicId, retainedDays: choices }).retainedDays).toEqual(choices);
    expect(submitResponseSchema.safeParse({ publicId, days: ['2026-12-12T16h'] }).success).toBe(false);
  });

  it('lit les changements d’horaires du créateur', () => {
    const change = {
      publicId,
      add: ['2026-12-12T14:00/90'],
      remove: ['2026-12-12T10:00'],
      durations: ['2026-12-12T16:00'],
    };
    expect(changePollSlotsSchema.parse(change)).toEqual(change);
    // On retire un horaire par sa clé, sans durée.
    expect(changePollSlotsSchema.safeParse({ ...change, remove: ['2026-12-12T10:00/60'] }).success).toBe(false);
    expect(changePollSlotsSchema.safeParse({ ...change, remove: ['2026-12-12'] }).success).toBe(false);
  });

  it('dit chaque refus en français', () => {
    expect(RULE_MESSAGES.invalid_slot).toBe('Un des horaires est invalide.');
    expect(RULE_MESSAGES.unreal_time).toBe('Cette heure n’existe pas ce jour-là (changement d’heure).');
    expect(RULE_MESSAGES.past_slot).toBe('Un horaire déjà passé ne peut pas être choisi.');
    expect(RULE_MESSAGES.duplicate_slot).toBe('Ce jour propose déjà cet horaire.');
    expect(RULE_MESSAGES.too_many_slots).toBe('Un jour propose au plus 8 horaires.');
    expect(RULE_MESSAGES.invalid_duration).toBe('La durée va de 5 minutes à 24 heures.');
    expect(RULE_MESSAGES.no_choice).toBe('Choisissez au moins un jour ou un horaire.');
  });
});
