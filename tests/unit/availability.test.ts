import { describe, expect, it } from 'vitest';
import { bestDays, buildAvailability, byPopularity, mostVotedDays, voteCountLabel, votersSummary } from '@/lib/availability';

/** Synthèse des votes (FR-020, FR-021). */

describe('buildAvailability', () => {
  it('compte les votes par jour et nomme les votants, jours triés', () => {
    const result = buildAvailability([
      { day: '2026-10-05', name: 'Zoé', account: false },
      { day: '2026-10-03', name: 'léa', account: true },
      { day: '2026-10-05', name: 'Émile', account: true },
      { day: '2026-10-05', name: 'Aurélien', account: false },
    ]).days;
    expect(result.map((d) => [d.day, d.count])).toEqual([
      ['2026-10-03', 1],
      ['2026-10-05', 3],
    ]);
    // Ordre alphabétique français : accents et casse ne déplacent pas un nom.
    expect(result[1]!.voters.map((v) => v.name)).toEqual(['Aurélien', 'Émile', 'Zoé']);
    expect(result[0]!.voters[0]).toEqual({ name: 'léa', account: true });
  });

  it('ne rend aucun jour sans vote', () => {
    expect(buildAvailability([])).toEqual({ choices: [], days: [] });
  });

  it('garde deux homonymes', () => {
    const [day] = buildAvailability([
      { day: '2026-10-03', name: 'Léa', account: false },
      { day: '2026-10-03', name: 'Léa', account: false },
    ]).days;
    expect(day!.count).toBe(2);
    expect(day!.voters).toHaveLength(2);
  });
});

const synthesis = (counts: Record<string, number>) =>
  Object.entries(counts).map(([day, count]) => ({ day, count, voters: [] }));

describe('byPopularity', () => {
  it('range du plus voté au moins voté, le plus proche d’abord à égalité', () => {
    const days = byPopularity(synthesis({ '2026-10-01': 1, '2026-10-09': 3, '2026-10-04': 3, '2026-10-02': 2 }));
    expect(days.map((d) => d.day)).toEqual(['2026-10-04', '2026-10-09', '2026-10-02', '2026-10-01']);
  });

  it('laisse la synthèse d’origine dans l’ordre du calendrier', () => {
    const availability = synthesis({ '2026-10-01': 1, '2026-10-02': 2 });
    byPopularity(availability);
    expect(availability.map((d) => d.day)).toEqual(['2026-10-01', '2026-10-02']);
  });
});

describe('bestDays', () => {
  const counts = { '2026-10-01': 1, '2026-10-02': 4, '2026-10-03': 2, '2026-10-04': 4, '2026-10-05': 3, '2026-10-06': 1 };

  it('montre les cinq jours les plus votés et replie les autres', () => {
    const { best, others } = bestDays(synthesis({ ...counts, '2026-10-07': 1 }));
    expect(best.map((d) => d.day)).toEqual(['2026-10-02', '2026-10-04', '2026-10-05', '2026-10-03', '2026-10-01']);
    expect(others.map((d) => d.day)).toEqual(['2026-10-06', '2026-10-07']);
  });

  it('ne replie rien jusqu’à cinq jours', () => {
    const { best, others } = bestDays(synthesis(counts).slice(0, 5));
    expect(best).toHaveLength(5);
    expect(others).toEqual([]);
  });
});

describe('mostVotedDays', () => {
  it('rend les jours qui réunissent le plus de votants, tous à égalité', () => {
    expect(mostVotedDays(synthesis({ '2026-10-09': 3, '2026-10-01': 1, '2026-10-04': 3 }))).toEqual([
      '2026-10-04',
      '2026-10-09',
    ]);
  });

  it('ne rend rien tant que personne n’a voté', () => {
    expect(mostVotedDays([])).toEqual([]);
    expect(mostVotedDays(synthesis({ '2026-10-01': 0 }))).toEqual([]);
  });
});

describe('votersSummary', () => {
  const voters = Array.from({ length: 23 }, (_, i) => ({ name: `P${String(i).padStart(2, '0')}`, account: false }));

  it('montre tout le monde jusqu’à vingt', () => {
    expect(votersSummary(voters.slice(0, 20))).toEqual({ shown: voters.slice(0, 20), others: 0 });
  });

  it('résume au-delà : « et N autres »', () => {
    const summary = votersSummary(voters);
    expect(summary.shown).toHaveLength(20);
    expect(summary.others).toBe(3);
  });
});

describe('voteCountLabel', () => {
  it('accorde le nom au nombre', () => {
    expect(voteCountLabel(1)).toBe('1 vote');
    expect(voteCountLabel(4)).toBe('4 votes');
  });
});

/** Votes par proposition (spécification 003, FR-017 à FR-019, FR-025). */
describe('par proposition', () => {
  const SATURDAY = '2026-12-12';
  const slots = new Map([[SATURDAY, [600, 960]]]);
  const vote = (day: string, slot: number | null, name: string) => ({ day, slot, name, account: false });

  it('sans horaire, rend les jours comme avant et une proposition par jour', () => {
    const rows = [
      { day: '2026-10-05', name: 'Zoé', account: false },
      { day: '2026-10-03', name: 'léa', account: true },
      { day: '2026-10-05', name: 'Émile', account: true },
    ];
    const { days, choices } = buildAvailability(rows);
    expect(days).toEqual([
      { day: '2026-10-03', count: 1, voters: [{ name: 'léa', account: true }] },
      {
        day: '2026-10-05',
        count: 2,
        voters: [
          { name: 'Émile', account: true },
          { name: 'Zoé', account: false },
        ],
      },
    ]);
    expect(choices.map((c) => [c.key, c.minute, c.count])).toEqual([
      ['2026-10-03', null, 1],
      ['2026-10-05', null, 2],
    ]);
  });

  it('compte chaque horaire, et donne au jour le nombre de son horaire le plus choisi', () => {
    const { choices, days } = buildAvailability(
      [vote(SATURDAY, 960, 'Alice'), vote(SATURDAY, 960, 'Bob'), vote(SATURDAY, 600, 'Chloé')],
      slots,
    );
    expect(choices.map((c) => [c.key, c.count])).toEqual([
      ['2026-12-12T10:00', 1],
      ['2026-12-12T16:00', 2],
    ]);
    // Trois personnes ont coché ce samedi, mais aucun moment n'en réunit plus de deux.
    expect(days).toHaveLength(1);
    expect(days[0]!.count).toBe(2);
    expect(days[0]!.voters.map((v) => v.name)).toEqual(['Alice', 'Bob']);
  });

  it('groupe les votants d’un jour par horaire, triés par nom', () => {
    const { days } = buildAvailability(
      [vote(SATURDAY, 960, 'Zoé'), vote(SATURDAY, 960, 'Alice'), vote(SATURDAY, 600, 'Chloé')],
      slots,
    );
    expect(days[0]!.groups).toEqual([
      { minute: 600, count: 1, voters: [{ name: 'Chloé', account: false }] },
      {
        minute: 960,
        count: 2,
        voters: [
          { name: 'Alice', account: false },
          { name: 'Zoé', account: false },
        ],
      },
    ]);
  });

  it('compte un vote de jour entier dans chaque horaire de son jour', () => {
    const { choices, days } = buildAvailability([vote(SATURDAY, null, 'Alice'), vote(SATURDAY, 960, 'Bob')], slots);
    expect(choices.map((c) => [c.key, c.voters.map((v) => v.name)])).toEqual([
      ['2026-12-12T10:00', ['Alice']],
      ['2026-12-12T16:00', ['Alice', 'Bob']],
    ]);
    // Un jour à horaires n'est pas lui-même une proposition.
    expect(choices.some((c) => c.key === SATURDAY)).toBe(false);
    expect(days[0]!.count).toBe(2);
  });

  it('mêle jours entiers et jours à horaires', () => {
    const { choices } = buildAvailability([vote('2026-12-11', null, 'Alice'), vote(SATURDAY, 600, 'Alice')], slots);
    expect(choices.map((c) => c.key)).toEqual(['2026-12-11', '2026-12-12T10:00']);
  });

  it('classe à égalité la proposition la plus proche : le jour, puis l’heure', () => {
    const ranked = byPopularity([
      { key: '2026-12-12T16:00', count: 2 },
      { key: '2026-12-13', count: 2 },
      { key: '2026-12-12T10:00', count: 2 },
      { key: '2026-12-11T19:00', count: 1 },
      { key: '2026-12-14', count: 3 },
    ]);
    expect(ranked.map((c) => c.key)).toEqual([
      '2026-12-14',
      '2026-12-12T10:00',
      '2026-12-12T16:00',
      '2026-12-13',
      '2026-12-11T19:00',
    ]);
  });

  it('cerne d’or les jours d’après leur pastille', () => {
    const { days } = buildAvailability(
      [vote(SATURDAY, 960, 'Alice'), vote(SATURDAY, 600, 'Bob'), vote('2026-12-11', null, 'Alice')],
      slots,
    );
    expect(mostVotedDays(days)).toEqual(['2026-12-11', '2026-12-12']);
  });
});
