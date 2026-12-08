import { beforeEach, describe, expect, it } from 'vitest';
import { POLL_LIMITS, RATE_LIMITS, SESSION } from '@/config/limits';
import { prisma } from '@/server/db/client';
import { createPollAction } from '@/app/nouveau/actions';
import { testCookies, TestRedirect } from '../setup';
import { resetDatabase } from '../helpers/db';
import { createSessionFor, createUser, dayFromToday } from '../helpers/factories';

/** Création d'un sondage (FR-007 à FR-012, FR-038, FR-040, FR-041). */

beforeEach(async () => {
  await resetDatabase();
  testCookies.clear();
});

function form(values: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) {
    for (const item of Array.isArray(value) ? value : [value]) data.append(key, item);
  }
  return data;
}

async function signIn() {
  const user = await createUser();
  testCookies.set(SESSION.cookieName, await createSessionFor(user.id));
  return user;
}

/** Lance l'action ; rend la destination de sa redirection, ou son état d'erreur. */
async function submit(values: Record<string, string | string[]>) {
  try {
    return { state: await createPollAction(null, form(values)) };
  } catch (error) {
    if (error instanceof TestRedirect) return { redirect: error.location };
    throw error;
  }
}

describe('createPollAction', () => {
  it('exige une session', async () => {
    const result = await submit({ title: 'Dîner', days: [dayFromToday(2)] });
    expect(result.redirect).toBe('/connexion?suite=%2Fnouveau');
    expect(await prisma.poll.count()).toBe(0);
  });

  it('crée le sondage et renvoie sur son lien', async () => {
    const user = await signIn();
    const result = await submit({
      title: '  Dîner de rentrée ',
      description: 'Chez Léa',
      days: [dayFromToday(3), dayFromToday(1), dayFromToday(3)],
      notifyOwner: 'on',
    });
    const poll = await prisma.poll.findFirstOrThrow({ include: { days: { orderBy: { day: 'asc' } } } });
    expect(result.redirect).toBe(`/s/${poll.publicId}?cree=1`);
    expect(poll.publicId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(poll).toMatchObject({
      ownerId: user.id,
      title: 'Dîner de rentrée',
      description: 'Chez Léa',
      status: 'OPEN',
      requireAccount: false,
      notifyOwner: true,
      multipleRetainedDays: false,
      resultsBeforeVote: false,
    });
    expect(poll.days.map((d) => d.day.toISOString().slice(0, 10))).toEqual([dayFromToday(1), dayFromToday(3)]);
    expect(Math.abs(poll.ownerDigestCursor.getTime() - poll.createdAt.getTime())).toBeLessThan(5000);
  });

  it('enregistre l’option « répondants connectés uniquement »', async () => {
    await signIn();
    await submit({ title: 'Réunion', days: [dayFromToday(2)], requireAccount: 'on' });
    expect(await prisma.poll.findFirstOrThrow()).toMatchObject({ requireAccount: true, notifyOwner: false });
  });

  it('enregistre l’option « plusieurs dates retenues »', async () => {
    await signIn();
    await submit({ title: 'Stage', days: [dayFromToday(2)], multipleRetainedDays: 'on' });
    expect(await prisma.poll.findFirstOrThrow()).toMatchObject({ multipleRetainedDays: true });
  });

  it('enregistre l’option « résultats visibles avant d’avoir voté »', async () => {
    await signIn();
    await submit({ title: 'Vote', days: [dayFromToday(2)], resultsBeforeVote: 'on' });
    expect(await prisma.poll.findFirstOrThrow()).toMatchObject({ resultsBeforeVote: true });
  });

  it('refuse un titre vide et garde la saisie', async () => {
    await signIn();
    const result = await submit({ title: '   ', description: 'garde-moi', days: [dayFromToday(2)] });
    expect(result.state).toMatchObject({
      error: { code: 'VALIDATION', fields: { title: 'Donnez un titre au sondage.' } },
      values: { description: 'garde-moi', days: [dayFromToday(2)] },
    });
    expect(await prisma.poll.count()).toBe(0);
  });

  it('refuse un sondage sans jour, un jour passé, et plus de 366 jours', async () => {
    await signIn();
    expect((await submit({ title: 'x', days: [] })).state?.error).toMatchObject({ fields: { days: expect.any(String) } });
    expect((await submit({ title: 'x', days: [dayFromToday(-1)] })).state?.error).toMatchObject({
      fields: { days: 'Un jour déjà passé ne peut pas être choisi.' },
    });
    const tooMany = Array.from({ length: POLL_LIMITS.maxDays + 1 }, (_, i) => dayFromToday(i + 1));
    expect((await submit({ title: 'x', days: tooMany })).state?.error).toMatchObject({
      fields: { days: `Un sondage propose au plus ${POLL_LIMITS.maxDays} jours.` },
    });
    expect(await prisma.poll.count()).toBe(0);
  });

  it('donne à chaque sondage un lien distinct', async () => {
    await signIn();
    await submit({ title: 'a', days: [dayFromToday(1)] });
    await submit({ title: 'b', days: [dayFromToday(1)] });
    const polls = await prisma.poll.findMany();
    expect(new Set(polls.map((p) => p.publicId)).size).toBe(2);
  });

  it('borne les créations par compte', async () => {
    await signIn();
    for (let i = 0; i < RATE_LIMITS.pollCreatePerUser.limit; i++) await submit({ title: `s${i}`, days: [dayFromToday(1)] });
    const refused = await submit({ title: 'de trop', days: [dayFromToday(1)] });
    expect(refused.state?.error).toMatchObject({ code: 'RATE_LIMITED' });
  });
});

/** Créer un sondage à horaires (spécification 003, FR-001 à FR-006). */
describe('horaires', () => {
  const FRIDAY = dayFromToday(3);
  const SATURDAY = dayFromToday(4);
  const at = (day: string, time: string) => `${day}T${time}`;

  async function stored() {
    const slots = await prisma.pollSlot.findMany({ orderBy: { startMinute: 'asc' }, include: { pollDay: true } });
    return slots
      .map((slot) => [slot.pollDay.day.toISOString().slice(0, 10), slot.startMinute, slot.durationMinutes] as const)
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
  }

  it('crée l’exemple de la spécification : vendredi 19 h, samedi 10 h ou samedi 16 h', async () => {
    await signIn();
    const result = await submit({
      title: 'Dîner',
      days: [FRIDAY, SATURDAY],
      slots: [at(SATURDAY, '16:00/120'), at(FRIDAY, '19:00'), at(SATURDAY, '10:00')],
    });
    expect(result.redirect).toMatch(/^\/s\//);
    expect(await stored()).toEqual([
      [FRIDAY, 1140, null],
      [SATURDAY, 600, null],
      [SATURDAY, 960, 120],
    ]);
  });

  it('crée sans horaire un sondage de jours entiers, comme avant (FR-002)', async () => {
    await signIn();
    await submit({ title: 'Dîner', days: [FRIDAY, SATURDAY] });
    expect(await prisma.poll.count()).toBe(1);
    expect(await prisma.pollSlot.count()).toBe(0);
  });

  it('mêle un jour entier et un jour à horaires (FR-005)', async () => {
    await signIn();
    await submit({ title: 'Dîner', days: [FRIDAY, SATURDAY], slots: [at(SATURDAY, '18:00')] });
    expect(await stored()).toEqual([[SATURDAY, 1080, null]]);
    expect(await prisma.pollDay.count()).toBe(2);
  });

  it.each([
    ['un horaire sur un jour qui n’est pas proposé', () => [at(dayFromToday(9), '10:00')], 'Un des horaires est invalide.'],
    ['deux fois la même heure le même jour', () => [at(SATURDAY, '10:00'), at(SATURDAY, '10:00/60')], 'Ce jour propose déjà cet horaire.'],
    [
      'un neuvième horaire',
      () => Array.from({ length: 9 }, (_, index) => at(SATURDAY, `${String(8 + index).padStart(2, '0')}:00`)),
      'Un jour propose au plus 8 horaires.',
    ],
    ['une durée de quatre minutes', () => [at(SATURDAY, '10:00/4')], 'La durée va de 5 minutes à 24 heures.'],
    ['une heure déjà passée aujourd’hui', () => [at(dayFromToday(0), '00:00')], 'Un horaire déjà passé ne peut pas être choisi.'],
    ['une heure qui n’existe pas', () => [at(SATURDAY, '25:00')], 'Un des horaires est invalide.'],
  ])('refuse %s, et ne crée rien', async (_label, slots, message) => {
    await signIn();
    const result = await submit({ title: 'Dîner', days: [dayFromToday(0), FRIDAY, SATURDAY], slots: slots() });
    expect(result.state?.error).toMatchObject({ code: 'VALIDATION', fields: { slots: message } });
    // Le moindre horaire refusé refuse toute la création.
    expect(await prisma.poll.count()).toBe(0);
    // La saisie est rendue au formulaire.
    expect(result.state?.values?.slots).toEqual(slots());
  });
});
