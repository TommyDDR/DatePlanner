import { describe, expect, it } from 'vitest';
import {
  acceptsChoices,
  acceptsResponses,
  normalizeDescription,
  normalizeDisplayName,
  normalizeEmail,
  normalizePseudonym,
  normalizeTitle,
  seesResults,
  resolveVotes,
  validateChoices,
  validateProposedDays,
  validateProposedSlots,
  validateResponseDays,
} from '@/lib/poll-rules';

const TODAY = '2026-09-30';

describe('normalizeTitle', () => {
  it('retire les espaces et réduit les suites', () => {
    expect(normalizeTitle('  Dîner   de\nrentrée  ')).toEqual({ ok: true, value: 'Dîner de rentrée' });
  });

  it('exige un titre', () => {
    expect(normalizeTitle('   ')).toEqual({ ok: false, error: 'required' });
    expect(normalizeTitle(null)).toEqual({ ok: false, error: 'required' });
  });

  it('borne à 120 caractères, émojis comptés pour un', () => {
    expect(normalizeTitle('a'.repeat(120)).ok).toBe(true);
    expect(normalizeTitle('a'.repeat(121))).toEqual({ ok: false, error: 'too_long' });
    expect(normalizeTitle('🎉'.repeat(120)).ok).toBe(true);
  });
});

describe('normalizePseudonym et normalizeDisplayName', () => {
  it('refuse un pseudo fait d’espaces', () => {
    expect(normalizePseudonym(' \t ')).toEqual({ ok: false, error: 'required' });
  });

  it('borne le pseudo à 50 et le nom à 60', () => {
    expect(normalizePseudonym('a'.repeat(50)).ok).toBe(true);
    expect(normalizePseudonym('a'.repeat(51)).ok).toBe(false);
    expect(normalizeDisplayName('a'.repeat(60)).ok).toBe(true);
    expect(normalizeDisplayName('a'.repeat(61)).ok).toBe(false);
  });

  it('garde le balisage tel quel : il sera échappé à l’affichage', () => {
    expect(normalizePseudonym('<b>Léa</b>')).toEqual({ ok: true, value: '<b>Léa</b>' });
  });
});

describe('normalizeDescription', () => {
  it('vaut null quand elle est vide', () => {
    expect(normalizeDescription('  \n ')).toEqual({ ok: true, value: null });
  });

  it('garde les retours ligne', () => {
    expect(normalizeDescription(' ligne 1\r\nligne 2 ')).toEqual({ ok: true, value: 'ligne 1\nligne 2' });
  });

  it('borne à 2 000 caractères', () => {
    expect(normalizeDescription('a'.repeat(2000)).ok).toBe(true);
    expect(normalizeDescription('a'.repeat(2001))).toEqual({ ok: false, error: 'too_long' });
  });
});

describe('normalizeEmail', () => {
  it('met en minuscules et retire les espaces', () => {
    expect(normalizeEmail('  Camille@Exemple.FR ')).toEqual({ ok: true, value: 'camille@exemple.fr' });
  });

  it('refuse une adresse mal formée', () => {
    expect(normalizeEmail('camille')).toEqual({ ok: false, error: 'invalid_email' });
    expect(normalizeEmail('')).toEqual({ ok: false, error: 'required' });
  });
});

describe('validateProposedDays', () => {
  it('retire les doublons et trie', () => {
    expect(validateProposedDays(['2026-10-03', '2026-10-01', '2026-10-03'], TODAY)).toEqual({
      ok: true,
      value: ['2026-10-01', '2026-10-03'],
    });
  });

  it('accepte aujourd’hui, refuse la veille', () => {
    expect(validateProposedDays([TODAY], TODAY).ok).toBe(true);
    expect(validateProposedDays(['2026-09-29'], TODAY)).toEqual({ ok: false, error: 'past_day' });
  });

  it('exige au moins un jour à la création', () => {
    expect(validateProposedDays([], TODAY)).toEqual({ ok: false, error: 'no_day' });
  });

  it('refuse un jour mal formé', () => {
    expect(validateProposedDays(['2026-02-30'], TODAY)).toEqual({ ok: false, error: 'invalid_day' });
  });

  it('plafonne à 366 jours, existants compris', () => {
    const days = Array.from({ length: 367 }, (_, i) => {
      const date = new Date(Date.UTC(2026, 9, 1 + i));
      return date.toISOString().slice(0, 10);
    });
    expect(validateProposedDays(days.slice(0, 366), TODAY).ok).toBe(true);
    expect(validateProposedDays(days, TODAY)).toEqual({ ok: false, error: 'too_many_days' });
    expect(validateProposedDays(days.slice(366), TODAY, new Set(days.slice(0, 366)))).toEqual({
      ok: false,
      error: 'too_many_days',
    });
  });

  it('ignore à l’ajout les jours déjà proposés, sans exiger de nouveauté', () => {
    const existing = new Set(['2026-10-01']);
    expect(validateProposedDays(['2026-10-01', '2026-10-02'], TODAY, existing)).toEqual({
      ok: true,
      value: ['2026-10-02'],
    });
    expect(validateProposedDays(['2026-10-01'], TODAY, existing)).toEqual({ ok: true, value: [] });
  });
});

describe('validateResponseDays', () => {
  const pollDays = new Set(['2026-09-29', '2026-10-01', '2026-10-02']);

  it('accepte des jours proposés à venir', () => {
    expect(validateResponseDays(['2026-10-02', '2026-10-01'], pollDays, TODAY)).toEqual({
      ok: true,
      value: ['2026-10-01', '2026-10-02'],
    });
  });

  it('refuse toute la réponse pour un seul jour non proposé', () => {
    expect(validateResponseDays(['2026-10-01', '2026-10-05'], pollDays, TODAY)).toEqual({
      ok: false,
      error: 'not_proposed',
    });
  });

  it('refuse un jour proposé mais passé', () => {
    expect(validateResponseDays(['2026-09-29'], pollDays, TODAY)).toEqual({ ok: false, error: 'past_day' });
  });

  it('exige au moins un jour', () => {
    expect(validateResponseDays([], pollDays, TODAY)).toEqual({ ok: false, error: 'no_day' });
  });
});

describe('acceptsResponses', () => {
  it('refuse un sondage clos', () => {
    expect(acceptsResponses('CLOSED', ['2026-10-01'], TODAY)).toBe(false);
  });

  it('refuse un sondage dont tous les jours sont passés', () => {
    expect(acceptsResponses('OPEN', ['2026-09-28', '2026-09-29'], TODAY)).toBe(false);
    expect(acceptsResponses('OPEN', ['2026-09-29', TODAY], TODAY)).toBe(true);
  });
});

describe('seesResults', () => {
  const visitor = { isOwner: false, hasResponded: false };
  const hidden = { resultsBeforeVote: false, accepting: true };

  it('montre les résultats à tous quand le sondage les montre avant le vote', () => {
    expect(seesResults({ resultsBeforeVote: true, accepting: true }, visitor)).toBe(true);
  });

  it('sinon, les masque à qui n’a pas encore répondu', () => {
    expect(seesResults(hidden, visitor)).toBe(false);
  });

  it('les montre au créateur et à qui a répondu', () => {
    expect(seesResults(hidden, { isOwner: true, hasResponded: false })).toBe(true);
    expect(seesResults(hidden, { isOwner: false, hasResponded: true })).toBe(true);
  });

  it('les montre à tous dès que le sondage n’accepte plus de réponse', () => {
    expect(seesResults({ resultsBeforeVote: false, accepting: false }, visitor)).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* Horaires et propositions (spécification 003)                                */
/* -------------------------------------------------------------------------- */

const FRIDAY = '2026-12-11';
const SATURDAY = '2026-12-12';
const SUNDAY = '2026-12-13';
/** Lundi 7 décembre 2026, 15 h, à Paris. */
const CLOCK = { day: '2026-12-07', minute: 900 };

describe('validateProposedSlots', () => {
  const days = new Set([CLOCK.day, FRIDAY, SATURDAY]);

  it('rend les horaires nouveaux, triés par jour puis par heure', () => {
    expect(
      validateProposedSlots(['2026-12-12T16:00/120', '2026-12-11T19:00', '2026-12-12T10:00'], days, CLOCK),
    ).toEqual({
      ok: true,
      value: [
        { day: FRIDAY, minute: 1140, duration: null },
        { day: SATURDAY, minute: 600, duration: null },
        { day: SATURDAY, minute: 960, duration: 120 },
      ],
    });
  });

  it('accepte de n’en recevoir aucun : un sondage de jours entiers', () => {
    expect(validateProposedSlots([], days, CLOCK)).toEqual({ ok: true, value: [] });
  });

  it.each(['2026-12-12', '2026-12-12T25:00', 'abc', '2026-12-12T10:00/12/3', '2026-12-12T10:00/x'])(
    'refuse l’écriture mal formée « %s »',
    (spec) => {
      expect(validateProposedSlots([spec], days, CLOCK)).toEqual({ ok: false, error: 'invalid_slot' });
    },
  );

  it('refuse un horaire sur un jour qui n’est pas du sondage', () => {
    expect(validateProposedSlots(['2026-12-13T10:00'], days, CLOCK)).toEqual({ ok: false, error: 'invalid_slot' });
  });

  it('refuse une durée hors de cinq minutes à vingt-quatre heures', () => {
    expect(validateProposedSlots(['2026-12-12T10:00/4'], days, CLOCK)).toEqual({ ok: false, error: 'invalid_duration' });
    expect(validateProposedSlots(['2026-12-12T10:00/1441'], days, CLOCK)).toEqual({
      ok: false,
      error: 'invalid_duration',
    });
    expect(validateProposedSlots(['2026-12-12T10:00/5', '2026-12-12T11:00/1440'], days, CLOCK).ok).toBe(true);
  });

  it('refuse une heure déjà passée aujourd’hui, à la minute', () => {
    expect(validateProposedSlots(['2026-12-07T10:00'], days, CLOCK)).toEqual({ ok: false, error: 'past_slot' });
    expect(validateProposedSlots(['2026-12-07T15:00'], days, CLOCK)).toEqual({ ok: false, error: 'past_slot' });
    expect(validateProposedSlots(['2026-12-07T15:01'], days, CLOCK).ok).toBe(true);
  });

  it('refuse une heure qui n’existe pas la nuit du passage à l’heure d’été', () => {
    expect(validateProposedSlots(['2027-03-28T02:30'], new Set(['2027-03-28']), CLOCK)).toEqual({
      ok: false,
      error: 'unreal_time',
    });
  });

  it('refuse deux fois la même heure de début le même jour, quelle que soit la durée', () => {
    expect(validateProposedSlots(['2026-12-12T10:00', '2026-12-12T10:00/60'], days, CLOCK)).toEqual({
      ok: false,
      error: 'duplicate_slot',
    });
    // Avec un horaire déjà au sondage.
    expect(validateProposedSlots(['2026-12-12T10:00'], days, CLOCK, new Map([[SATURDAY, [600]]]))).toEqual({
      ok: false,
      error: 'duplicate_slot',
    });
    // La même heure un autre jour n'est pas un doublon.
    expect(validateProposedSlots(['2026-12-11T10:00', '2026-12-12T10:00'], days, CLOCK).ok).toBe(true);
  });

  it('refuse un neuvième horaire sur un jour, ceux du sondage compris', () => {
    const nine = Array.from({ length: 9 }, (_, i) => `2026-12-12T${String(8 + i).padStart(2, '0')}:00`);
    expect(validateProposedSlots(nine, days, CLOCK)).toEqual({ ok: false, error: 'too_many_slots' });
    expect(validateProposedSlots(nine.slice(0, 8), days, CLOCK).ok).toBe(true);
    const existing = new Map([[SATURDAY, [0, 60, 120, 180, 240, 300, 360]]]);
    expect(validateProposedSlots(nine.slice(0, 2), days, CLOCK, existing)).toEqual({
      ok: false,
      error: 'too_many_slots',
    });
  });
});

/** Vendredi en jour entier, samedi à 10 h et 16 h. */
const STRUCTURE = new Map<string, number[]>([
  [FRIDAY, []],
  [SATURDAY, [600, 960]],
]);

describe('validateChoices', () => {
  it('accepte un jour entier et des horaires, triés, sans doublon', () => {
    expect(validateChoices(['2026-12-12T16:00', FRIDAY, '2026-12-12T16:00'], STRUCTURE, CLOCK)).toEqual({
      ok: true,
      value: [FRIDAY, '2026-12-12T16:00'],
    });
  });

  it('refuse une clé mal formée', () => {
    expect(validateChoices(['12/12/2026'], STRUCTURE, CLOCK)).toEqual({ ok: false, error: 'invalid_day' });
    expect(validateChoices(['2026-12-12T9:00'], STRUCTURE, CLOCK)).toEqual({ ok: false, error: 'invalid_slot' });
  });

  it('refuse ce que le sondage ne propose pas', () => {
    const refused = { ok: false, error: 'not_proposed' };
    expect(validateChoices([SUNDAY], STRUCTURE, CLOCK)).toEqual(refused);
    expect(validateChoices(['2026-12-12T14:00'], STRUCTURE, CLOCK)).toEqual(refused);
    // Un jour à horaires ne se coche pas sans heure ; un jour entier ne se coche pas à une heure.
    expect(validateChoices([SATURDAY], STRUCTURE, CLOCK)).toEqual(refused);
    expect(validateChoices(['2026-12-11T10:00'], STRUCTURE, CLOCK)).toEqual(refused);
  });

  it('refuse une proposition passée, et toute la réponse avec elle', () => {
    const today = new Map<string, number[]>([
      ['2026-12-06', []],
      [CLOCK.day, [600, 1200]],
    ]);
    expect(validateChoices(['2026-12-06'], today, CLOCK)).toEqual({ ok: false, error: 'past_day' });
    expect(validateChoices(['2026-12-07T20:00', '2026-12-07T10:00'], today, CLOCK)).toEqual({
      ok: false,
      error: 'past_slot',
    });
    expect(validateChoices(['2026-12-07T20:00'], today, CLOCK).ok).toBe(true);
  });

  it('exige au moins une proposition', () => {
    expect(validateChoices([], STRUCTURE, CLOCK)).toEqual({ ok: false, error: 'no_choice' });
  });
});

describe('acceptsChoices', () => {
  it('refuse un sondage clos', () => {
    expect(acceptsChoices('CLOSED', STRUCTURE, CLOCK)).toBe(false);
  });

  it('accepte tant qu’une proposition est à venir', () => {
    expect(acceptsChoices('OPEN', STRUCTURE, CLOCK)).toBe(true);
    expect(acceptsChoices('OPEN', new Map([[CLOCK.day, [600, 1200]]]), CLOCK)).toBe(true);
    // Un jour entier reste ouvert jusqu'à la fin de son jour.
    expect(acceptsChoices('OPEN', new Map([[CLOCK.day, []]]), CLOCK)).toBe(true);
  });

  it('refuse quand le seul jour est aujourd’hui et que tous ses horaires sont passés', () => {
    expect(acceptsChoices('OPEN', new Map([[CLOCK.day, [600, 900]]]), CLOCK)).toBe(false);
    expect(acceptsChoices('OPEN', new Map([['2026-12-06', []]]), CLOCK)).toBe(false);
  });
});

describe('resolveVotes', () => {
  const whole = (day: string) => ({ day, minute: null });
  const at = (day: string, minute: number) => ({ day, minute });
  /** Aujourd'hui à 15 h : 10 h est passé, 20 h ne l'est pas. */
  const TODAY_SLOTS = new Map<string, number[]>([[CLOCK.day, [600, 1200]]]);

  it('jour entier à venir : coché, il est voté ; décoché, il ne l’est plus', () => {
    expect(resolveVotes([], [FRIDAY], STRUCTURE, CLOCK)).toEqual([whole(FRIDAY)]);
    expect(resolveVotes([whole(FRIDAY)], ['2026-12-12T10:00'], STRUCTURE, CLOCK)).toEqual([at(SATURDAY, 600)]);
  });

  it('jour entier passé déjà voté : le vote est gardé', () => {
    const structure = new Map<string, number[]>([
      ['2026-12-06', []],
      [FRIDAY, []],
    ]);
    expect(resolveVotes([whole('2026-12-06')], [FRIDAY], structure, CLOCK)).toEqual([
      whole('2026-12-06'),
      whole(FRIDAY),
    ]);
  });

  it('jour à horaires, réponse nouvelle : des votes par horaire, même si tout est coché', () => {
    expect(resolveVotes([], ['2026-12-12T10:00', '2026-12-12T16:00'], STRUCTURE, CLOCK)).toEqual([
      at(SATURDAY, 600),
      at(SATURDAY, 960),
    ]);
  });

  it('jour à horaires, votes par horaire : remplacés par l’envoi', () => {
    expect(resolveVotes([at(SATURDAY, 600)], ['2026-12-12T16:00'], STRUCTURE, CLOCK)).toEqual([at(SATURDAY, 960)]);
  });

  it('garde un vote sur un horaire passé, que la personne ne peut plus renvoyer', () => {
    expect(resolveVotes([at(CLOCK.day, 600)], ['2026-12-07T20:00'], TODAY_SLOTS, CLOCK)).toEqual([
      at(CLOCK.day, 600),
      at(CLOCK.day, 1200),
    ]);
    // Un horaire passé qu'elle n'avait pas coché ne lui est pas attribué.
    expect(resolveVotes([], ['2026-12-07T20:00'], TODAY_SLOTS, CLOCK)).toEqual([at(CLOCK.day, 1200)]);
  });

  it('vote de jour entier hérité : gardé tel quel quand tous les horaires cochables sont renvoyés', () => {
    expect(resolveVotes([whole(SATURDAY)], ['2026-12-12T10:00', '2026-12-12T16:00'], STRUCTURE, CLOCK)).toEqual([
      whole(SATURDAY),
    ]);
    // Aujourd'hui, seul 20 h est encore cochable : le renvoyer suffit.
    expect(resolveVotes([whole(CLOCK.day)], ['2026-12-07T20:00'], TODAY_SLOTS, CLOCK)).toEqual([whole(CLOCK.day)]);
  });

  it('vote de jour entier hérité : devient un vote par horaire dès qu’un horaire est décoché', () => {
    expect(resolveVotes([whole(SATURDAY)], ['2026-12-12T16:00'], STRUCTURE, CLOCK)).toEqual([at(SATURDAY, 960)]);
    // Tout décoché sur ce jour, mais un autre jour coché : plus rien le samedi.
    expect(resolveVotes([whole(SATURDAY)], [FRIDAY], STRUCTURE, CLOCK)).toEqual([whole(FRIDAY)]);
  });

  it('vote de jour entier hérité, converti : les horaires déjà passés du jour lui restent', () => {
    const structure = new Map<string, number[]>([
      [CLOCK.day, [600, 1200, 1320]],
      [FRIDAY, []],
    ]);
    // 10 h est passé ; elle garde 22 h et décoche 20 h.
    expect(resolveVotes([whole(CLOCK.day)], ['2026-12-07T22:00'], structure, CLOCK)).toEqual([
      at(CLOCK.day, 600),
      at(CLOCK.day, 1320),
    ]);
  });

  it('jour à horaires tous passés : les votes sont gardés, entiers ou par horaire', () => {
    const structure = new Map<string, number[]>([
      [CLOCK.day, [600, 840]],
      ['2026-12-06', [600]],
      [FRIDAY, []],
    ]);
    expect(resolveVotes([whole(CLOCK.day), at('2026-12-06', 600)], [FRIDAY], structure, CLOCK)).toEqual([
      at('2026-12-06', 600),
      whole(CLOCK.day),
      whole(FRIDAY),
    ]);
  });

  it('ignore un vote dont le jour n’est plus au sondage', () => {
    expect(resolveVotes([whole(SUNDAY)], [FRIDAY], STRUCTURE, CLOCK)).toEqual([whole(FRIDAY)]);
  });
});
