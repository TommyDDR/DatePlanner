import { describe, expect, it } from 'vitest';
import { applyTransition, type PollFrame, type PollState } from '@/lib/poll-state';

/** États d'un sondage (data-model.md, « Transitions d'état »). */

const DAYS = new Set(['2026-10-01', '2026-10-02', '2026-10-03']);
const SINGLE: PollFrame = { propositions: DAYS, multiple: false };
const MULTIPLE: PollFrame = { propositions: DAYS, multiple: true };
const OPEN: PollState = { status: 'OPEN', retained: [] };
const CLOSED: PollState = { status: 'CLOSED', retained: [] };

describe('close', () => {
  it('clôt sans date retenue, sans rien annoncer', () => {
    expect(applyTransition(OPEN, { kind: 'close' }, SINGLE)).toEqual({ ok: true, next: CLOSED, announce: null });
  });

  it('clôt avec une date retenue du sondage, et l’annonce', () => {
    expect(applyTransition(OPEN, { kind: 'close', retained: ['2026-10-02'] }, SINGLE)).toEqual({
      ok: true,
      next: { status: 'CLOSED', retained: ['2026-10-02'] },
      announce: ['2026-10-02'],
    });
  });

  it('refuse un jour étranger au sondage', () => {
    expect(applyTransition(OPEN, { kind: 'close', retained: ['2026-10-09'] }, SINGLE)).toEqual({
      ok: false,
      error: 'NOT_A_PROPOSITION',
    });
  });

  it('refuse plusieurs dates à un sondage qui n’en retient qu’une', () => {
    expect(applyTransition(OPEN, { kind: 'close', retained: ['2026-10-01', '2026-10-02'] }, SINGLE)).toEqual({
      ok: false,
      error: 'SINGLE_RETAINED_DAY',
    });
  });

  it('retient plusieurs dates, triées et sans doublon, si le sondage le permet', () => {
    const days = ['2026-10-03', '2026-10-01', '2026-10-03'];
    expect(applyTransition(OPEN, { kind: 'close', retained: days }, MULTIPLE)).toEqual({
      ok: true,
      next: { status: 'CLOSED', retained: ['2026-10-01', '2026-10-03'] },
      announce: ['2026-10-01', '2026-10-03'],
    });
  });

  it('refuse de clore un sondage déjà clos', () => {
    expect(applyTransition(CLOSED, { kind: 'close' }, SINGLE)).toEqual({ ok: false, error: 'INVALID_STATE' });
  });
});

describe('setRetained', () => {
  it('n’existe que sur un sondage clos', () => {
    expect(applyTransition(OPEN, { kind: 'setRetained', retained: ['2026-10-01'] }, SINGLE)).toEqual({
      ok: false,
      error: 'INVALID_STATE',
    });
  });

  it('annonce une date nouvelle, pas une date inchangée ni une date retirée', () => {
    const withDay: PollState = { status: 'CLOSED', retained: ['2026-10-01'] };
    expect(applyTransition(withDay, { kind: 'setRetained', retained: ['2026-10-02'] }, SINGLE)).toMatchObject({
      ok: true,
      announce: ['2026-10-02'],
    });
    expect(applyTransition(withDay, { kind: 'setRetained', retained: ['2026-10-01'] }, SINGLE)).toMatchObject({
      ok: true,
      announce: null,
    });
    expect(applyTransition(withDay, { kind: 'setRetained', retained: [] }, SINGLE)).toEqual({
      ok: true,
      next: CLOSED,
      announce: null,
    });
  });

  it('annonce toutes les dates restantes quand l’une s’ajoute ou se retire', () => {
    const withDays: PollState = { status: 'CLOSED', retained: ['2026-10-01', '2026-10-02'] };
    const set = (retained: string[]) => applyTransition(withDays, { kind: 'setRetained', retained }, MULTIPLE);
    expect(set(['2026-10-01', '2026-10-02', '2026-10-03'])).toMatchObject({
      announce: ['2026-10-01', '2026-10-02', '2026-10-03'],
    });
    expect(set(['2026-10-02'])).toMatchObject({ announce: ['2026-10-02'] });
    expect(set(['2026-10-02', '2026-10-01'])).toMatchObject({ ok: true, announce: null });
    expect(set([])).toMatchObject({ ok: true, announce: null });
  });
});

describe('reopen', () => {
  it('rouvre et efface les dates retenues', () => {
    const closed: PollState = { status: 'CLOSED', retained: ['2026-10-01', '2026-10-02'] };
    expect(applyTransition(closed, { kind: 'reopen' }, MULTIPLE)).toEqual({ ok: true, next: OPEN, announce: null });
  });

  it('refuse de rouvrir un sondage ouvert', () => {
    expect(applyTransition(OPEN, { kind: 'reopen' }, SINGLE)).toEqual({ ok: false, error: 'INVALID_STATE' });
  });
});

/** Dates retenues parmi des propositions horaires (spécification 003, FR-022). */
describe('propositions horaires', () => {
  // Vendredi en jour entier ; samedi à deux horaires : le samedi seul n'est pas une proposition.
  const PROPOSITIONS = new Set(['2026-12-11', '2026-12-12T10:00', '2026-12-12T16:00']);
  const single: PollFrame = { propositions: PROPOSITIONS, multiple: false };
  const multiple: PollFrame = { propositions: PROPOSITIONS, multiple: true };
  const open: PollState = { status: 'OPEN', retained: [] };

  it('retient un horaire', () => {
    expect(applyTransition(open, { kind: 'close', retained: ['2026-12-12T16:00'] }, single)).toEqual({
      ok: true,
      next: { status: 'CLOSED', retained: ['2026-12-12T16:00'] },
      announce: ['2026-12-12T16:00'],
    });
  });

  it('refuse de retenir sans heure un jour à horaires', () => {
    expect(applyTransition(open, { kind: 'close', retained: ['2026-12-12'] }, single)).toEqual({
      ok: false,
      error: 'NOT_A_PROPOSITION',
    });
  });

  it('ne retient deux horaires du même jour que si le sondage le permet', () => {
    const both = ['2026-12-12T16:00', '2026-12-12T10:00'];
    expect(applyTransition(open, { kind: 'close', retained: both }, single)).toEqual({
      ok: false,
      error: 'SINGLE_RETAINED_DAY',
    });
    expect(applyTransition(open, { kind: 'close', retained: both }, multiple)).toMatchObject({
      ok: true,
      next: { retained: ['2026-12-12T10:00', '2026-12-12T16:00'] },
    });
  });

  it('annonce quand l’horaire retenu change, pas quand il reste le même', () => {
    const closed: PollState = { status: 'CLOSED', retained: ['2026-12-12T10:00'] };
    expect(applyTransition(closed, { kind: 'setRetained', retained: ['2026-12-12T16:00'] }, single)).toMatchObject({
      ok: true,
      announce: ['2026-12-12T16:00'],
    });
    expect(applyTransition(closed, { kind: 'setRetained', retained: ['2026-12-12T10:00'] }, single)).toMatchObject({
      ok: true,
      announce: null,
    });
  });
});
