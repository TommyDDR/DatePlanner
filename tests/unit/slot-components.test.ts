import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AvailabilityList } from '@/app/s/[publicId]/_sections/availability-list';
import { DatePicker } from '@/components/date-picker';
import { RetainedDays } from '@/components/retained-days';
import { SlotChoices } from '@/components/slot-choices';
import { SlotEditor } from '@/components/slot-editor';
import { buildAvailability } from '@/lib/availability';

/**
 * Le rendu des composants des horaires (spécification 003), sans navigateur :
 * ce qu'ils écrivent, et ce qu'un lecteur d'écran y entend. Les gestes sont
 * l'affaire des tests de bout en bout.
 */

const SATURDAY = '2026-12-12';
const CLOCK = { day: '2026-12-07', minute: 900 };
const SLOTS = [
  { minute: 600, duration: null },
  { minute: 960, duration: 120 },
];
const noop = () => undefined;

describe('SlotChoices', () => {
  it('rend une case à cocher par horaire, nommée par son jour, son heure et ses votes', () => {
    const html = renderToStaticMarkup(
      createElement(SlotChoices, {
        day: SATURDAY,
        slots: SLOTS,
        checked: new Set([960]),
        onToggle: noop,
        onToggleAll: noop,
        clock: CLOCK,
        counts: { 960: 2 },
      }),
    );
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="samedi 12 décembre 2026, 10 h"');
    expect(html).toContain('aria-label="samedi 12 décembre 2026, 16 h - 18 h, 2 votes"');
    // Deux horaires cochables : « Tout cocher » tant qu'il en reste un à cocher.
    expect(html).toContain('Tout cocher');
  });

  it('propose « Tout décocher » quand tout est coché, et rien pour un seul horaire', () => {
    const all = renderToStaticMarkup(
      createElement(SlotChoices, { day: SATURDAY, slots: SLOTS, checked: new Set([600, 960]), clock: CLOCK }),
    );
    expect(all).toContain('Tout décocher');
    const one = renderToStaticMarkup(
      createElement(SlotChoices, { day: SATURDAY, slots: SLOTS.slice(0, 1), checked: new Set<number>(), clock: CLOCK }),
    );
    expect(one).not.toContain('Tout cocher');
  });

  it('montre un horaire passé barré et non cochable, et dit s’il était choisi (FR-013)', () => {
    const today = [
      { minute: 600, duration: null },
      { minute: 1200, duration: null },
    ];
    const html = renderToStaticMarkup(
      createElement(SlotChoices, { day: CLOCK.day, slots: today, checked: new Set([600]), clock: CLOCK }),
    );
    expect(html).toContain('aria-label="lundi 7 décembre 2026, 10 h, choisi, passé"');
    expect(html.match(/disabled=""/g)).toHaveLength(1);
    // Un seul horaire encore cochable : pas de « Tout cocher ».
    expect(html).not.toContain('Tout cocher');
  });

  it('en consultation, écrit les horaires sans case', () => {
    const html = renderToStaticMarkup(
      createElement(SlotChoices, {
        day: SATURDAY,
        slots: SLOTS,
        checked: new Set<number>(),
        clock: CLOCK,
        counts: { 600: 1 },
        readOnly: true,
      }),
    );
    expect(html).not.toContain('type="checkbox"');
    expect(html).toContain('16 h - 18 h');
    expect(html).toContain('samedi 12 décembre 2026, 10 h, 1 vote');
  });
});

describe('SlotEditor', () => {
  const days = ['2026-12-11', SATURDAY];

  it('écrit « Journée entière » pour un jour sans horaire, et ses horaires pour un autre', () => {
    const html = renderToStaticMarkup(
      createElement(SlotEditor, { days, value: { [SATURDAY]: SLOTS }, onChange: noop, clock: CLOCK }),
    );
    expect(html).toContain('Journée entière');
    expect(html).toContain('16 h - 18 h');
    expect(html).toContain('Heures de Paris');
    expect(html.match(/Ajouter un horaire/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Retirer 10 h du samedi 12 décembre 2026"');
    // Un seul jour porte des horaires : lui seul propose de les appliquer aux autres.
    expect(html.match(/>Appliquer à tous les jours</g)).toHaveLength(1);
  });

  it('verrouille un horaire coché : sa raison est dite, et il ne se retire pas (FR-032)', () => {
    const html = renderToStaticMarkup(
      createElement(SlotEditor, {
        days,
        value: { [SATURDAY]: SLOTS },
        onChange: noop,
        clock: CLOCK,
        locked: { '2026-12-12T16:00': 'choisi par 2 répondants' },
        notes: { '2026-12-11': 'La personne disponible ce jour-là comptera pour chaque horaire.' },
      }),
    );
    expect(html).toContain('choisi par 2 répondants');
    expect(html).not.toContain('Retirer 16 h - 18 h');
    expect(html).toContain('Retirer 10 h du samedi');
    expect(html).toContain('La personne disponible ce jour-là comptera pour chaque horaire.');
  });

  it('n’offre plus d’ajout à un jour qui a ses huit horaires', () => {
    const eight = Array.from({ length: 8 }, (_, index) => ({ minute: (8 + index) * 60, duration: null }));
    const html = renderToStaticMarkup(
      createElement(SlotEditor, { days: [SATURDAY], value: { [SATURDAY]: eight }, onChange: noop, clock: CLOCK }),
    );
    expect(html).toContain('disabled=""');
    expect(html).toContain('Un jour propose au plus 8 horaires.');
  });
});

describe('AvailabilityList', () => {
  const slots = { [SATURDAY]: SLOTS };
  const { choices } = buildAvailability(
    [
      { day: SATURDAY, slot: 960, name: 'Alice', account: false },
      { day: SATURDAY, slot: 960, name: 'Bob', account: true },
      { day: SATURDAY, slot: 600, name: 'Chloé', account: false },
      { day: '2026-12-11', slot: null, name: 'Alice', account: false },
    ],
    new Map([[SATURDAY, [600, 960]]]),
  );

  it('écrit une ligne par proposition, la plus votée d’abord, avec son heure et sa durée (FR-019)', () => {
    const html = renderToStaticMarkup(
      createElement(AvailabilityList, { availability: choices, retained: ['2026-12-12T16:00'], slots }),
    );
    const order = [...html.matchAll(/data-choice="([^"]+)"/g)].map((match) => match[1]);
    // À égalité de votes (un chacun), la plus proche d'abord : vendredi, puis samedi 10 h.
    expect(order).toEqual(['2026-12-12T16:00', '2026-12-11', '2026-12-12T10:00']);
    expect(html).toContain('sam. 12 déc. · 16 h - 18 h');
    expect(html).toContain('samedi 12 décembre 2026 de 16 h à 18 h : 2 votes');
    expect(html).toContain('date retenue');
  });

  it('reste identique pour un sondage sans horaire', () => {
    const days = buildAvailability([{ day: '2026-12-11', name: 'Alice', account: false }]).choices;
    const html = renderToStaticMarkup(createElement(AvailabilityList, { availability: days, retained: [] }));
    expect(html).toContain('ven. 11 déc.');
    expect(html).toContain('vendredi 11 décembre 2026 : 1 vote');
  });
});

describe('RetainedDays', () => {
  it('écrit une date retenue avec son heure (FR-023)', () => {
    const html = renderToStaticMarkup(
      createElement(RetainedDays, {
        retained: [
          { key: '2026-12-11', duration: null },
          { key: '2026-12-12T16:00', duration: 120 },
          { key: '2026-12-12T22:00', duration: 240 },
        ],
      }),
    );
    expect(html).toContain('vendredi 11 décembre 2026</span>');
    expect(html).toContain('samedi 12 décembre 2026 de 16 h à 18 h');
    expect(html).toContain('de 22 h à 2 h le lendemain');
  });
});

describe('DatePicker et les horaires', () => {
  const base = {
    mode: 'multiple' as const,
    today: '2026-12-07',
    label: 'Vos disponibilités',
    highlighted: ['2026-12-11', SATURDAY],
    initialDay: SATURDAY,
  };

  it('écrit la mention d’un jour à horaires et la fait lire', () => {
    const html = renderToStaticMarkup(
      createElement(DatePicker, {
        ...base,
        cellNotes: { [SATURDAY]: { text: '2 hor.', label: '2 horaires' }, '2026-12-11': { text: '19h', label: '19 h' } },
      }),
    );
    expect(html).toContain('data-note="2 hor."');
    expect(html).toMatch(/aria-label="samedi 12 décembre 2026[^"]* - 2 horaires"/);
    expect(html).toMatch(/aria-label="vendredi 11 décembre 2026[^"]* - 19 h"/);
  });

  it('déplie le volet d’un jour sous la grille, nommé, et marque ce jour comme ouvert (FR-011)', () => {
    const html = renderToStaticMarkup(
      createElement(DatePicker, {
        ...base,
        dayPanel: {
          day: SATURDAY,
          label: 'Horaires du samedi 12 décembre 2026',
          onClose: noop,
          content: createElement('p', null, 'contenu du volet'),
        },
      }),
    );
    expect(html).toContain('role="group" aria-label="Horaires du samedi 12 décembre 2026"');
    expect(html).toContain('contenu du volet');
    expect(html).toContain('aria-expanded="true"');
  });

  it('détaille les votants d’un jour à horaires, horaire par horaire (FR-018)', () => {
    const html = renderToStaticMarkup(
      createElement(DatePicker, {
        ...base,
        readOnly: true,
        badges: {
          [SATURDAY]: {
            count: 2,
            voters: [],
            groups: [
              { label: '10 h', count: 1, voters: [{ name: 'Chloé', account: false }] },
              { label: '16 h - 18 h', count: 2, voters: [{ name: 'Alice', account: false }], others: 1 },
            ],
          },
        },
      }),
    );
    expect(html).toContain('10 h · 1 vote');
    expect(html).toContain('16 h - 18 h · 2 votes');
    expect(html).toContain('et 1 autre');
    expect(html).toContain('data-votes="2"');
  });

  it('sans rien de tout cela, ne rend ni mention ni volet', () => {
    const html = renderToStaticMarkup(createElement(DatePicker, base));
    expect(html).not.toContain('data-note');
    expect(html).not.toContain('data-day-panel');
  });
});

describe('AvailabilityList, grand sondage', () => {
  it('n’écrit pas plus de soixante lignes, et dit combien il en reste (SC-009)', () => {
    const rows = Array.from({ length: 70 }, (_, index) => ({
      day: `2027-01-${String((index % 28) + 1).padStart(2, '0')}`,
      slot: 480 + Math.floor(index / 28) * 60,
      name: `P${index}`,
      account: false,
    }));
    const slots = new Map<string, number[]>();
    for (const row of rows) slots.set(row.day, [...(slots.get(row.day) ?? []), row.slot]);
    const { choices } = buildAvailability(rows, slots);
    expect(choices).toHaveLength(70);
    const html = renderToStaticMarkup(createElement(AvailabilityList, { availability: choices, retained: [], slots: { x: [] } }));
    expect(html.match(/data-choice=/g)).toHaveLength(60);
    expect(html).toContain('Voir les 65 autres propositions');
    expect(html).toContain('et 10 autres, moins votées : leurs votes se lisent au calendrier.');
  });

  it('écrit tout jusqu’à soixante propositions', () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({
      day: `2027-01-${String(index + 1).padStart(2, '0')}`,
      name: 'Léa',
      account: false,
    }));
    const html = renderToStaticMarkup(
      createElement(AvailabilityList, { availability: buildAvailability(rows).choices, retained: [] }),
    );
    expect(html.match(/data-choice=/g)).toHaveLength(12);
    expect(html).toContain('Voir les 7 autres dates');
    expect(html).not.toContain('se lisent au calendrier');
  });
});
