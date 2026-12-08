import type { ChoiceKey } from '@/lib/slots';

/**
 * États d'un sondage - module PUR (data-model.md, FR-026 ; spécification 003, FR-022).
 *
 *            close(dates?)                      setRetained(dates)
 *   OPEN ─────────────────▶ CLOSED ◀──────────────────────────────┐
 *    ▲                        │  └─────────────────────────────────┘
 *    └────── reopen() ────────┘   (rouvrir efface les dates retenues)
 *
 * Un sondage retient au plus une date, ou plusieurs s'il le permet
 * (`multiple`, décision 039). Les dates retenues sont rendues triées, sans
 * doublon.
 *
 * `announce` dit quelles dates annoncer aux répondants connectés (FR-042) :
 * toutes les dates retenues, quand elles ont changé et qu'il en reste. Des
 * dates inchangées, ou toutes retirées, ne s'annoncent pas.
 */

export type PollState = { status: 'OPEN' | 'CLOSED'; retained: readonly ChoiceKey[] };

export type Transition =
  | { kind: 'close'; retained?: readonly ChoiceKey[] }
  | { kind: 'setRetained'; retained: readonly ChoiceKey[] }
  | { kind: 'reopen' };

/**
 * Ce que la transition doit savoir du sondage : ses PROPOSITIONS - un jour
 * entier par sa clé, un jour à horaires par celles de ses horaires, jamais par
 * la sienne : on n'y retient pas le jour sans heure -, et s'il retient
 * plusieurs dates.
 */
export type PollFrame = { propositions: ReadonlySet<ChoiceKey>; multiple: boolean };

export type TransitionResult =
  | { ok: true; next: PollState; announce: ChoiceKey[] | null }
  | { ok: false; error: 'INVALID_STATE' | 'NOT_A_PROPOSITION' | 'SINGLE_RETAINED_DAY' };

export function applyTransition(state: PollState, transition: Transition, frame: PollFrame): TransitionResult {
  switch (transition.kind) {
    case 'close':
    case 'setRetained': {
      if (state.status !== (transition.kind === 'close' ? 'OPEN' : 'CLOSED')) return { ok: false, error: 'INVALID_STATE' };
      const days = [...new Set(transition.retained ?? [])].sort();
      if (days.some((day) => !frame.propositions.has(day))) return { ok: false, error: 'NOT_A_PROPOSITION' };
      if (days.length > 1 && !frame.multiple) return { ok: false, error: 'SINGLE_RETAINED_DAY' };
      const changed = days.join(',') !== [...state.retained].sort().join(',');
      return { ok: true, next: { status: 'CLOSED', retained: days }, announce: changed && days.length > 0 ? days : null };
    }
    case 'reopen': {
      if (state.status !== 'CLOSED') return { ok: false, error: 'INVALID_STATE' };
      return { ok: true, next: { status: 'OPEN', retained: [] }, announce: null };
    }
  }
}
