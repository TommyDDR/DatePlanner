import { beforeEach, describe, expect, it } from 'vitest';
import { DEVICE, SESSION } from '@/config/limits';
import { parisClock } from '@/lib/slots';
import { prisma } from '@/server/db/client';
import {
  changePollDaysAction,
  changePollSlotsAction,
  closePollAction,
  deletePollAction,
  deleteResponseAction,
  reopenPollAction,
  setPollOptionsAction,
  setRetainedDaysAction,
  submitResponseAction,
  updatePollDetailsAction,
} from '@/app/s/[publicId]/actions';
import { changePollSlots } from '@/server/polls/edit';
import { getOwnResponse, getPollByPublicId, getPollSynthesis, listOwnerPolls } from '@/server/polls/read';
import { submitResponse } from '@/server/polls/responses';
import { setTestHeaders, testCookies, TestRedirect } from '../setup';
import { resetDatabase } from '../helpers/db';
import {
  createPoll,
  createResponse,
  createSessionFor,
  createUser,
  dayDate,
  dayFromToday,
  retainDays,
  retainedDaysOf,
  sha256,
  votesOf,
} from '../helpers/factories';

/** Ce que le créateur fait de son sondage (FR-024 à FR-028, FR-039, FR-040). */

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

async function signIn(user: { id: string }) {
  testCookies.clear();
  testCookies.set(SESSION.cookieName, await createSessionFor(user.id));
}

async function ownPoll(options: Parameters<typeof createPoll>[0] = {}) {
  const owner = await createUser({ displayName: 'Proprio' });
  const poll = await createPoll({ owner, ...options });
  await signIn(owner);
  return { owner, poll };
}

const days = async (pollId: string) =>
  (await prisma.pollDay.findMany({ where: { pollId }, orderBy: { day: 'asc' } })).map((d) => d.day.toISOString().slice(0, 10));

describe('droits', () => {
  it('répond « introuvable » à chaque action d’un non-créateur', async () => {
    const { poll } = await ownPoll();
    const response = await createResponse({ poll, days: [dayFromToday(3)] });
    await signIn(await createUser());
    const id = poll.publicId;
    const attempts = await Promise.all([
      updatePollDetailsAction(null, form({ publicId: id, title: 'Piraté' })),
      changePollDaysAction(null, form({ publicId: id, add: [dayFromToday(9)], remove: [dayFromToday(5)] })),
      setPollOptionsAction(null, form({ publicId: id, requireAccount: 'on' })),
      closePollAction(null, form({ publicId: id })),
      deleteResponseAction(null, form({ publicId: id, responseId: response.id })),
      deletePollAction(null, form({ publicId: id })),
    ]);
    for (const state of attempts) expect(state?.error).toEqual({ code: 'NOT_FOUND' });
    expect(await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).toMatchObject({ title: poll.title, status: 'OPEN' });
    expect(await prisma.response.count()).toBe(1);
  });

  it('refuse tout sans session', async () => {
    const { poll } = await ownPoll();
    testCookies.clear();
    expect((await closePollAction(null, form({ publicId: poll.publicId })))?.error).toEqual({ code: 'NOT_FOUND' });
  });
});

describe('titre, description, jours, options', () => {
  it('modifie le titre et la description', async () => {
    const { poll } = await ownPoll();
    await updatePollDetailsAction(null, form({ publicId: poll.publicId, title: ' Nouveau ', description: '' }));
    expect(await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).toMatchObject({ title: 'Nouveau', description: null });
  });

  it('ajoute des jours, ignore les doublons, refuse un jour passé et le dépassement', async () => {
    const { poll } = await ownPoll({ days: [dayFromToday(3)] });
    const change = (values: { add?: string[]; remove?: string[] }) =>
      changePollDaysAction(null, form({ publicId: poll.publicId, ...values }));
    expect(await change({ add: [dayFromToday(3), dayFromToday(6)] })).toMatchObject({ done: true });
    expect(await days(poll.id)).toEqual([dayFromToday(3), dayFromToday(6)]);
    expect((await change({ add: [dayFromToday(-1)] }))?.error).toMatchObject({ code: 'VALIDATION' });
    const many = Array.from({ length: 366 }, (_, i) => dayFromToday(10 + i));
    expect((await change({ add: many }))?.error).toMatchObject({ code: 'VALIDATION' });
  });

  it('retire un jour sans vote, jamais un jour voté ni le dernier', async () => {
    const { poll } = await ownPoll({ days: [dayFromToday(3), dayFromToday(4), dayFromToday(5)] });
    const remove = (day: string) => changePollDaysAction(null, form({ publicId: poll.publicId, remove: [day] }));
    await createResponse({ poll, days: [dayFromToday(3)] });
    expect(await remove(dayFromToday(4))).toMatchObject({ done: true });
    expect((await remove(dayFromToday(3)))?.error).toEqual({ code: 'DAY_HAS_VOTES', day: dayFromToday(3) });
    await prisma.vote.deleteMany();
    await remove(dayFromToday(5));
    expect((await remove(dayFromToday(3)))?.error).toEqual({ code: 'LAST_DAY' });
    expect(await days(poll.id)).toEqual([dayFromToday(3)]);
  });

  it('ajoute et retire d’un seul envoi, et remplace ainsi le dernier jour', async () => {
    const { poll } = await ownPoll({ days: [dayFromToday(3)] });
    const state = await changePollDaysAction(
      null,
      form({ publicId: poll.publicId, add: [dayFromToday(7), dayFromToday(8)], remove: [dayFromToday(3)] }),
    );
    expect(state).toMatchObject({ done: true });
    expect(await days(poll.id)).toEqual([dayFromToday(7), dayFromToday(8)]);
  });

  it('n’écrit rien quand un des retraits est refusé', async () => {
    const { poll } = await ownPoll({ days: [dayFromToday(3), dayFromToday(4), dayFromToday(5)] });
    await createResponse({ poll, days: [dayFromToday(5)] });
    const state = await changePollDaysAction(
      null,
      form({ publicId: poll.publicId, add: [dayFromToday(9)], remove: [dayFromToday(4), dayFromToday(5)] }),
    );
    expect(state?.error).toEqual({ code: 'DAY_HAS_VOTES', day: dayFromToday(5) });
    expect(await days(poll.id)).toEqual([dayFromToday(3), dayFromToday(4), dayFromToday(5)]);
  });

  it('refuse de retirer une date retenue ou un jour étranger au sondage', async () => {
    const { poll } = await ownPoll({ days: [dayFromToday(3), dayFromToday(4)] });
    await closePollAction(null, form({ publicId: poll.publicId, retainedDays: [dayFromToday(4)] }));
    const retained = await changePollDaysAction(null, form({ publicId: poll.publicId, remove: [dayFromToday(4)] }));
    expect(retained?.error).toMatchObject({ code: 'VALIDATION' });
    const foreign = await changePollDaysAction(null, form({ publicId: poll.publicId, remove: [dayFromToday(9)] }));
    expect(foreign?.error).toEqual({ code: 'NOT_FOUND' });
    expect(await days(poll.id)).toEqual([dayFromToday(3), dayFromToday(4)]);
  });

  it('garde un vote arrivé juste avant un retrait', async () => {
    const { poll } = await ownPoll({ days: [dayFromToday(3), dayFromToday(4)] });
    const pollDay = await prisma.pollDay.findFirstOrThrow({ where: { pollId: poll.id, day: dayDate(dayFromToday(4)) } });
    await createResponse({ poll, days: [dayFromToday(4)] });
    const state = await changePollDaysAction(null, form({ publicId: poll.publicId, remove: [dayFromToday(4)] }));
    expect(state?.error).toMatchObject({ code: 'DAY_HAS_VOTES' });
    expect(await prisma.vote.count({ where: { pollDayId: pollDay.id } })).toBe(1);
  });

  it('enregistre les options', async () => {
    const { poll } = await ownPoll();
    await setPollOptionsAction(null, form({ publicId: poll.publicId, requireAccount: 'on', multipleRetainedDays: 'on' }));
    expect(await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).toMatchObject({
      requireAccount: true,
      notifyOwner: false,
      multipleRetainedDays: true,
      resultsBeforeVote: false,
    });
    await setPollOptionsAction(null, form({ publicId: poll.publicId, resultsBeforeVote: 'on' }));
    expect(await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).toMatchObject({
      requireAccount: false,
      resultsBeforeVote: true,
    });
  });

  it('ne revient à une seule date retenue que s’il n’en reste qu’une', async () => {
    const { poll } = await ownPoll({ status: 'CLOSED', multipleRetainedDays: true });
    await retainDays(poll, [dayFromToday(3), dayFromToday(4)]);
    const single = () => setPollOptionsAction(null, form({ publicId: poll.publicId, notifyOwner: 'on' }));
    expect((await single())?.error).toMatchObject({ code: 'VALIDATION' });
    expect((await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).multipleRetainedDays).toBe(true);

    await setRetainedDaysAction(null, form({ publicId: poll.publicId, retainedDays: [dayFromToday(4)] }));
    expect(await single()).toMatchObject({ done: true });
    expect((await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).multipleRetainedDays).toBe(false);
  });
});

describe('clôture', () => {
  it('clôt sans date, puis avec une date qu’on change, puis rouvre', async () => {
    const { poll } = await ownPoll();
    await closePollAction(null, form({ publicId: poll.publicId }));
    expect(await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).toMatchObject({ status: 'CLOSED' });
    expect(await retainedDaysOf(poll.id)).toEqual([]);

    await setRetainedDaysAction(null, form({ publicId: poll.publicId, retainedDays: [dayFromToday(4)] }));
    expect(await retainedDaysOf(poll.id)).toEqual([dayFromToday(4)]);
    await setRetainedDaysAction(null, form({ publicId: poll.publicId, retainedDays: [dayFromToday(5)] }));
    expect(await retainedDaysOf(poll.id)).toEqual([dayFromToday(5)]);

    await reopenPollAction(null, form({ publicId: poll.publicId }));
    expect(await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).toMatchObject({ status: 'OPEN', closedAt: null });
    expect(await retainedDaysOf(poll.id)).toEqual([]);
  });

  it('refuse une date retenue étrangère au sondage, ou sur un sondage ouvert', async () => {
    const { poll } = await ownPoll();
    expect((await setRetainedDaysAction(null, form({ publicId: poll.publicId, retainedDays: [dayFromToday(4)] })))?.error).toEqual({
      code: 'NOT_FOUND',
    });
    expect((await closePollAction(null, form({ publicId: poll.publicId, retainedDays: [dayFromToday(30)] })))?.error).toMatchObject({
      code: 'VALIDATION',
    });
  });

  it('refuse plusieurs dates retenues sans l’option', async () => {
    const { poll } = await ownPoll();
    const state = await closePollAction(
      null,
      form({ publicId: poll.publicId, retainedDays: [dayFromToday(3), dayFromToday(4)] }),
    );
    expect(state?.error).toMatchObject({ code: 'VALIDATION', fields: { retainedDays: expect.any(String) } });
    expect((await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).status).toBe('OPEN');
  });

  it('clôt sur plusieurs dates, en change, puis rouvre, avec l’option', async () => {
    const { poll } = await ownPoll({ multipleRetainedDays: true });
    await closePollAction(
      null,
      form({ publicId: poll.publicId, retainedDays: [dayFromToday(5), dayFromToday(3), dayFromToday(5)] }),
    );
    expect(await retainedDaysOf(poll.id)).toEqual([dayFromToday(3), dayFromToday(5)]);

    await setRetainedDaysAction(null, form({ publicId: poll.publicId, retainedDays: [dayFromToday(3), dayFromToday(4)] }));
    expect(await retainedDaysOf(poll.id)).toEqual([dayFromToday(3), dayFromToday(4)]);
    const remove = await changePollDaysAction(null, form({ publicId: poll.publicId, remove: [dayFromToday(3)] }));
    expect(remove?.error).toMatchObject({ code: 'VALIDATION' });

    await reopenPollAction(null, form({ publicId: poll.publicId }));
    expect((await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).status).toBe('OPEN');
    expect(await retainedDaysOf(poll.id)).toEqual([]);
  });

  it('n’applique qu’une de deux clôtures simultanées, et n’annonce qu’une fois', async () => {
    const { poll } = await ownPoll();
    const voter = await createUser({ email: 'voter@example.test' });
    await createResponse({ poll, user: voter, days: [dayFromToday(3)] });
    const [a, b] = await Promise.all([
      closePollAction(null, form({ publicId: poll.publicId, retainedDays: [dayFromToday(3)] })),
      closePollAction(null, form({ publicId: poll.publicId, retainedDays: [dayFromToday(3)] })),
    ]);
    expect([a?.done, b?.done].filter(Boolean)).toHaveLength(1);
    expect(await prisma.emailOutbox.count({ where: { template: 'RETAINED_DAY' } })).toBe(1);
  });

  it('garde un état cohérent quand clôture et réouverture se croisent', async () => {
    const { poll } = await ownPoll({ status: 'CLOSED' });
    await Promise.all([
      reopenPollAction(null, form({ publicId: poll.publicId })),
      setRetainedDaysAction(null, form({ publicId: poll.publicId, retainedDays: [dayFromToday(3)] })),
    ]);
    const after = await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } });
    if (after.status === 'OPEN') expect(await retainedDaysOf(poll.id)).toEqual([]);
  });
});

describe('réponses et suppression', () => {
  it('supprime la réponse d’un participant', async () => {
    const { poll } = await ownPoll();
    const response = await createResponse({ poll, days: [dayFromToday(3)] });
    expect(await deleteResponseAction(null, form({ publicId: poll.publicId, responseId: response.id }))).toMatchObject({
      done: true,
    });
    expect(await prisma.response.count()).toBe(0);
  });

  it('fait baisser le nombre de participants ; clore puis rouvrir ne le change pas (spécification 002)', async () => {
    const { poll } = await ownPoll();
    const response = await createResponse({ poll, days: [dayFromToday(3)], pseudonym: 'Léa' });
    await createResponse({ poll, days: [dayFromToday(4)], pseudonym: 'Noé' });
    expect((await getPollByPublicId(poll.publicId))?.respondents).toBe(2);

    await deleteResponseAction(null, form({ publicId: poll.publicId, responseId: response.id }));
    expect((await getPollByPublicId(poll.publicId))?.respondents).toBe(1);

    await closePollAction(null, form({ publicId: poll.publicId }));
    expect((await getPollByPublicId(poll.publicId))?.respondents).toBe(1);
    await reopenPollAction(null, form({ publicId: poll.publicId }));
    expect((await getPollByPublicId(poll.publicId))?.respondents).toBe(1);
  });

  it('supprime un sondage clos portant des votes et une date retenue, et annule ses emails en attente', async () => {
    const { poll } = await ownPoll({ status: 'CLOSED' });
    await createResponse({ poll, days: [dayFromToday(3), dayFromToday(4)] });
    await retainDays(poll, [dayFromToday(3)]);
    await prisma.emailOutbox.create({ data: { to: 'x@example.test', template: 'OWNER_DIGEST', pollId: poll.id } });

    await expect(deletePollAction(null, form({ publicId: poll.publicId }))).rejects.toThrow(TestRedirect);

    expect(await prisma.poll.count()).toBe(0);
    expect(await prisma.vote.count()).toBe(0);
    expect((await prisma.emailOutbox.findFirstOrThrow()).status).toBe('CANCELLED');
  });
});

describe('mes sondages', () => {
  it('liste les sondages du compte, plus récents d’abord, avec répondants et état', async () => {
    const owner = await createUser();
    const older = await createPoll({ owner, title: 'Ancien' });
    await prisma.poll.update({ where: { id: older.id }, data: { createdAt: new Date(Date.now() - 86_400_000) } });
    const recent = await createPoll({ owner, title: 'Récent', status: 'CLOSED' });
    await retainDays(recent, [dayFromToday(4)]);
    await createResponse({ poll: recent, days: [dayFromToday(3)] });
    await createResponse({ poll: recent, days: [dayFromToday(4)] });
    await createPoll({ title: 'Pas à moi' });

    const list = await listOwnerPolls(owner.id);
    expect(list.map((p) => p.title)).toEqual(['Récent', 'Ancien']);
    expect(list[0]).toMatchObject({ respondents: 2, status: 'CLOSED', retainedDays: [dayFromToday(4)] });
    expect(list[1]).toMatchObject({ respondents: 0, status: 'OPEN', retainedDays: [] });
  });
});

/* -------------------------------------------------------------------------- */
/* Horaires (spécification 003)                                                */
/* -------------------------------------------------------------------------- */

const FRIDAY = dayFromToday(3);
const SATURDAY = dayFromToday(4);
const at = (day: string, time: string) => `${day}T${time}`;

/** Les horaires d'un sondage, par jour : `HH:MM`, suivi de `/minutes` avec une durée. */
async function slotsOf(pollId: string): Promise<Record<string, string[]>> {
  const rows = await prisma.pollSlot.findMany({
    where: { pollDay: { pollId } },
    orderBy: { startMinute: 'asc' },
    include: { pollDay: true },
  });
  const out: Record<string, string[]> = {};
  for (const row of rows) {
    const time = `${String(Math.floor(row.startMinute / 60)).padStart(2, '0')}:${String(row.startMinute % 60).padStart(2, '0')}`;
    (out[row.pollDay.day.toISOString().slice(0, 10)] ??= []).push(
      row.durationMinutes === null ? time : `${time}/${row.durationMinutes}`,
    );
  }
  return out;
}

const changeSlots = (publicId: string, change: { add?: string[]; remove?: string[]; durations?: string[] }) =>
  changePollSlotsAction(null, form({ publicId, add: [], remove: [], durations: [], ...change }));

/** Un répondant sans compte, depuis son propre navigateur. */
async function respondAs(pseudonym: string, publicId: string, days: string[]) {
  testCookies.newBrowser();
  setTestHeaders({ 'x-real-ip': '203.0.113.7' });
  const state = await submitResponseAction(null, form({ publicId, pseudonym, days }));
  return { state, device: testCookies.get(DEVICE.cookieName)! };
}

/** Les votants de chaque proposition votée, tels que la synthèse les compte. */
async function votersByChoice(pollId: string): Promise<Record<string, string[]>> {
  const { choices } = await getPollSynthesis(pollId);
  return Object.fromEntries(choices.map((choice) => [choice.key, choice.voters.map((voter) => voter.name)]));
}

describe('changePollSlots', () => {
  const timed = () =>
    ownPoll({ days: [FRIDAY, SATURDAY], slots: { [SATURDAY]: [600, { minute: 960, duration: 120 }] } });

  it('ajoute un horaire à un jour qui en a déjà, sans toucher aux réponses', async () => {
    const { poll } = await timed();
    const response = await createResponse({ poll, days: [at(SATURDAY, '16:00')] });
    const state = await changeSlots(poll.publicId, { add: [at(SATURDAY, '14:00/90')] });
    expect(state).toMatchObject({ done: true });
    expect(await slotsOf(poll.id)).toEqual({ [SATURDAY]: ['10:00', '14:00/90', '16:00/120'] });
    expect(await votesOf(response.id)).toEqual([at(SATURDAY, '16:00')]);
  });

  it('retire un horaire que personne n’a coché, refuse d’en retirer un coché', async () => {
    const { poll } = await timed();
    await createResponse({ poll, days: [at(SATURDAY, '16:00')] });
    expect(await changeSlots(poll.publicId, { remove: [at(SATURDAY, '10:00')] })).toMatchObject({ done: true });
    expect(await slotsOf(poll.id)).toEqual({ [SATURDAY]: ['16:00/120'] });

    const refused = await changeSlots(poll.publicId, { remove: [at(SATURDAY, '16:00')] });
    expect(refused?.error).toEqual({ code: 'SLOT_HAS_VOTES', slot: at(SATURDAY, '16:00') });
    expect(await slotsOf(poll.id)).toEqual({ [SATURDAY]: ['16:00/120'] });
  });

  it('n’écrit rien quand un seul changement de l’envoi est refusé', async () => {
    const { poll } = await timed();
    await createResponse({ poll, days: [at(SATURDAY, '16:00')] });
    const refused = await changeSlots(poll.publicId, {
      add: [at(FRIDAY, '19:00')],
      remove: [at(SATURDAY, '10:00'), at(SATURDAY, '16:00')],
    });
    expect(refused?.error).toMatchObject({ code: 'SLOT_HAS_VOTES' });
    expect(await slotsOf(poll.id)).toEqual({ [SATURDAY]: ['10:00', '16:00/120'] });
  });

  it('change ou retire la durée d’un horaire coché, sans toucher à ses votes (FR-036)', async () => {
    const { poll } = await timed();
    const response = await createResponse({ poll, days: [at(SATURDAY, '16:00')] });
    await changeSlots(poll.publicId, { durations: [at(SATURDAY, '16:00/180')] });
    expect((await slotsOf(poll.id))[SATURDAY]).toEqual(['10:00', '16:00/180']);
    // Sans durée dans l'envoi : elle est retirée.
    await changeSlots(poll.publicId, { durations: [at(SATURDAY, '16:00'), at(SATURDAY, '10:00/45')] });
    expect((await slotsOf(poll.id))[SATURDAY]).toEqual(['10:00/45', '16:00']);
    expect(await votesOf(response.id)).toEqual([at(SATURDAY, '16:00')]);
  });

  it('refuse un doublon de début, un neuvième horaire, une heure passée, une durée hors bornes', async () => {
    const today = dayFromToday(0);
    const { poll } = await ownPoll({
      days: [today, SATURDAY],
      slots: { [SATURDAY]: [600, 660, 720, 780, 840, 900, 960] },
    });
    const refusal = async (add: string[]) => (await changeSlots(poll.publicId, { add }))?.error;
    expect(await refusal([at(SATURDAY, '10:00/60')])).toMatchObject({
      code: 'VALIDATION',
      fields: { slots: 'Ce jour propose déjà cet horaire.' },
    });
    expect(await refusal([at(SATURDAY, '18:00'), at(SATURDAY, '19:00')])).toMatchObject({
      fields: { slots: 'Un jour propose au plus 8 horaires.' },
    });
    expect(await refusal([at(today, '00:00')])).toMatchObject({
      fields: { slots: 'Un horaire déjà passé ne peut pas être choisi.' },
    });
    expect(await refusal([at(SATURDAY, '18:00/4')])).toMatchObject({
      fields: { slots: 'La durée va de 5 minutes à 24 heures.' },
    });
    // Un huitième horaire, lui, passe.
    expect(await changeSlots(poll.publicId, { add: [at(SATURDAY, '18:00')] })).toMatchObject({ done: true });
    expect((await slotsOf(poll.id))[SATURDAY]).toHaveLength(8);
  });

  it('répond « introuvable » pour un jour ou un horaire étranger au sondage', async () => {
    const { poll } = await timed();
    const attempts = await Promise.all([
      changeSlots(poll.publicId, { add: [at(dayFromToday(9), '10:00')] }),
      changeSlots(poll.publicId, { remove: [at(SATURDAY, '11:00')] }),
      changeSlots(poll.publicId, { durations: [at(FRIDAY, '10:00/60')] }),
    ]);
    for (const state of attempts) expect(state?.error).toEqual({ code: 'NOT_FOUND' });
    expect(await slotsOf(poll.id)).toEqual({ [SATURDAY]: ['10:00', '16:00/120'] });
  });

  it('répond « introuvable » à un non-créateur, et sans session (FR-028)', async () => {
    const { poll } = await timed();
    await signIn(await createUser());
    expect((await changeSlots(poll.publicId, { add: [at(FRIDAY, '19:00')] }))?.error).toEqual({ code: 'NOT_FOUND' });
    testCookies.clear();
    expect((await changeSlots(poll.publicId, { remove: [at(SATURDAY, '10:00')] }))?.error).toEqual({ code: 'NOT_FOUND' });
    expect(await slotsOf(poll.id)).toEqual({ [SATURDAY]: ['10:00', '16:00/120'] });
  });

  it('refuse de retirer un jour dont un horaire est coché (FR-026)', async () => {
    const { poll } = await timed();
    await createResponse({ poll, days: [at(SATURDAY, '16:00')] });
    const state = await changePollDaysAction(null, form({ publicId: poll.publicId, remove: [SATURDAY] }));
    expect(state?.error).toEqual({ code: 'DAY_HAS_VOTES', day: SATURDAY });
    expect(await days(poll.id)).toEqual([FRIDAY, SATURDAY]);
  });

  it('retire avec un jour sans vote les horaires qu’il portait', async () => {
    const { poll } = await timed();
    expect(await changePollDaysAction(null, form({ publicId: poll.publicId, remove: [SATURDAY] }))).toMatchObject({
      done: true,
    });
    expect(await prisma.pollSlot.count()).toBe(0);
  });
});

describe('vote hérité du jour entier (FR-025)', () => {
  /** Alice et Bob disponibles le samedi, proposé en jour entier. */
  async function wholeDayVoted() {
    const { owner, poll } = await ownPoll({ days: [FRIDAY, SATURDAY] });
    const alice = await respondAs('Alice', poll.publicId, [SATURDAY]);
    const bob = await respondAs('Bob', poll.publicId, [SATURDAY]);
    await signIn(owner);
    const idOf = async (pseudonym: string) => (await prisma.response.findFirstOrThrow({ where: { pseudonym } })).id;
    return { owner, poll, alice, bob, aliceId: await idOf('Alice'), bobId: await idOf('Bob') };
  }

  /** Le répondant revient avec son navigateur, puis le créateur reprend la main. */
  async function resubmit(owner: { id: string }, device: string, pseudonym: string, publicId: string, chosen: string[]) {
    testCookies.newBrowser();
    testCookies.set(DEVICE.cookieName, device);
    const state = await submitResponseAction(null, form({ publicId, pseudonym, days: chosen }));
    await signIn(owner);
    return state;
  }

  it('accepte des horaires sur un jour entier déjà voté, sans écrire dans les votes', async () => {
    const { poll, aliceId, bobId } = await wholeDayVoted();
    expect(await changeSlots(poll.publicId, { add: [at(SATURDAY, '10:00'), at(SATURDAY, '16:00')] })).toMatchObject({
      done: true,
    });
    // Les votes restent des votes de jour entier.
    expect(await votesOf(aliceId)).toEqual([SATURDAY]);
    expect(await votesOf(bobId)).toEqual([SATURDAY]);
    // Et valent pour chaque horaire.
    expect(await votersByChoice(poll.id)).toEqual({
      [at(SATURDAY, '10:00')]: ['Alice', 'Bob'],
      [at(SATURDAY, '16:00')]: ['Alice', 'Bob'],
    });
    expect((await getPollByPublicId(poll.publicId))!.respondents).toBe(2);
  });

  it('attribue aussi un horaire ajouté plus tard', async () => {
    const { poll } = await wholeDayVoted();
    await changeSlots(poll.publicId, { add: [at(SATURDAY, '10:00')] });
    await changeSlots(poll.publicId, { add: [at(SATURDAY, '14:00')] });
    expect(await votersByChoice(poll.id)).toEqual({
      [at(SATURDAY, '10:00')]: ['Alice', 'Bob'],
      [at(SATURDAY, '14:00')]: ['Alice', 'Bob'],
    });
  });

  it('montre au répondant tous les horaires de son jour cochés', async () => {
    const { poll, alice } = await wholeDayVoted();
    await changeSlots(poll.publicId, { add: [at(SATURDAY, '10:00'), at(SATURDAY, '16:00')] });
    const view = (await getPollByPublicId(poll.publicId))!;
    const own = await getOwnResponse(poll.id, { deviceTokenHash: sha256(alice.device) }, view.slots);
    expect(own?.choices).toEqual([at(SATURDAY, '10:00'), at(SATURDAY, '16:00')]);
  });

  it('cesse l’héritage dès que le répondant décoche un horaire de ce jour', async () => {
    const { owner, poll, alice, aliceId } = await wholeDayVoted();
    await changeSlots(poll.publicId, { add: [at(SATURDAY, '10:00'), at(SATURDAY, '14:00'), at(SATURDAY, '16:00')] });

    // Alice garde 14 h et 16 h : son vote devient un vote par horaire.
    expect(
      await resubmit(owner, alice.device, 'Alice', poll.publicId, [at(SATURDAY, '14:00'), at(SATURDAY, '16:00')]),
    ).toMatchObject({ done: true });
    expect(await votesOf(aliceId)).toEqual([at(SATURDAY, '14:00'), at(SATURDAY, '16:00')]);

    // Un horaire ajouté ensuite est attribué à Bob, plus à Alice.
    await changeSlots(poll.publicId, { add: [at(SATURDAY, '12:00')] });
    expect(await votersByChoice(poll.id)).toEqual({
      [at(SATURDAY, '10:00')]: ['Bob'],
      [at(SATURDAY, '12:00')]: ['Bob'],
      [at(SATURDAY, '14:00')]: ['Alice', 'Bob'],
      [at(SATURDAY, '16:00')]: ['Alice', 'Bob'],
    });
    expect((await getPollByPublicId(poll.publicId))!.respondents).toBe(2);
  });

  it('garde le vote entier d’un répondant qui renvoie tous les horaires cochés', async () => {
    const { owner, poll, bob, bobId } = await wholeDayVoted();
    await changeSlots(poll.publicId, { add: [at(SATURDAY, '10:00'), at(SATURDAY, '16:00')] });
    // Bob ajoute le vendredi sans rien changer au samedi.
    await resubmit(owner, bob.device, 'Bob', poll.publicId, [FRIDAY, at(SATURDAY, '10:00'), at(SATURDAY, '16:00')]);
    expect(await votesOf(bobId)).toEqual([FRIDAY, SATURDAY]);
    // Un horaire ajouté ensuite lui est donc encore attribué.
    await changeSlots(poll.publicId, { add: [at(SATURDAY, '18:00')] });
    expect((await votersByChoice(poll.id))[at(SATURDAY, '18:00')]).toEqual(['Alice', 'Bob']);
  });

  it('laisse retirer un horaire qui ne porte que des votes hérités (FR-032)', async () => {
    const { poll } = await wholeDayVoted();
    await changeSlots(poll.publicId, { add: [at(SATURDAY, '10:00'), at(SATURDAY, '16:00')] });
    expect(await changeSlots(poll.publicId, { remove: [at(SATURDAY, '10:00')] })).toMatchObject({ done: true });
    expect(await votersByChoice(poll.id)).toEqual({ [at(SATURDAY, '16:00')]: ['Alice', 'Bob'] });
  });

  it('rend le jour entier, votes intacts, quand tous ses horaires sont retirés', async () => {
    const { poll, aliceId } = await wholeDayVoted();
    await changeSlots(poll.publicId, { add: [at(SATURDAY, '10:00'), at(SATURDAY, '16:00')] });
    await changeSlots(poll.publicId, { remove: [at(SATURDAY, '10:00'), at(SATURDAY, '16:00')] });
    expect(await slotsOf(poll.id)).toEqual({});
    expect(await votesOf(aliceId)).toEqual([SATURDAY]);
    expect(await votersByChoice(poll.id)).toEqual({ [SATURDAY]: ['Alice', 'Bob'] });
  });
});

describe('vote et retrait d’horaire concurrents', () => {
  it('ne perd jamais un vote, et ne laisse jamais un vote sans son horaire', async () => {
    for (let round = 0; round < 6; round += 1) {
      await resetDatabase();
      const { owner, poll } = await ownPoll({ days: [FRIDAY, SATURDAY], slots: { [SATURDAY]: [600, 960] } });
      // Les deux gestes partent ensemble, par les services : le bocal à cookies des tests est commun.
      const clock = parisClock(new Date());
      const [removed, answered] = await Promise.all([
        changePollSlots(owner.id, poll.publicId, { add: [], remove: [at(SATURDAY, '10:00')], durations: [] }, clock),
        submitResponse(
          poll.publicId,
          { kind: 'device', deviceTokenHash: sha256('appareil-' + round) },
          [at(SATURDAY, '10:00')],
          'Léa',
          clock,
        ),
      ]);

      const slotLeft = (await slotsOf(poll.id))[SATURDAY]?.includes('10:00') ?? false;
      const votes = await prisma.vote.count({ where: { pollSlotId: { not: null } } });
      if (answered.ok) {
        // Le vote est là : l'horaire aussi, et le retrait a été refusé.
        expect(votes).toBe(1);
        expect(slotLeft).toBe(true);
        expect(removed).toMatchObject({ ok: false, error: { code: 'SLOT_HAS_VOTES' } });
      } else {
        // Le retrait est passé d'abord : la réponse est refusée en entier.
        expect(answered).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
        expect(removed.ok).toBe(true);
        expect(votes).toBe(0);
        expect(slotLeft).toBe(false);
        expect(await prisma.response.count()).toBe(0);
      }
    }
  });
});

describe('date retenue horaire (FR-022, FR-023)', () => {
  const timed = (options: Parameters<typeof createPoll>[0] = {}) =>
    ownPoll({ days: [FRIDAY, SATURDAY], slots: { [SATURDAY]: [600, { minute: 960, duration: 120 }] }, ...options });

  it('retient un horaire à la clôture', async () => {
    const { owner, poll } = await timed();
    expect(await closePollAction(null, form({ publicId: poll.publicId, retainedDays: [at(SATURDAY, '16:00')] }))).toMatchObject({
      done: true,
    });
    expect(await retainedDaysOf(poll.id)).toEqual([at(SATURDAY, '16:00')]);
    const view = (await getPollByPublicId(poll.publicId))!;
    expect(view.retained).toEqual([at(SATURDAY, '16:00')]);
    expect(view.retainedDays).toEqual([SATURDAY]);
    const [row] = await listOwnerPolls(owner.id);
    expect(row!.retained).toEqual([{ key: at(SATURDAY, '16:00'), duration: 120 }]);
  });

  it('refuse de retenir sans heure un jour à horaires', async () => {
    const { poll } = await timed();
    const state = await closePollAction(null, form({ publicId: poll.publicId, retainedDays: [SATURDAY] }));
    expect(state?.error).toMatchObject({ code: 'VALIDATION', fields: { retainedDays: expect.any(String) } });
    expect((await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).status).toBe('OPEN');
  });

  it('ne retient deux horaires du même jour qu’avec « Plusieurs dates retenues »', async () => {
    const both = [at(SATURDAY, '10:00'), at(SATURDAY, '16:00')];
    const single = await timed();
    expect((await closePollAction(null, form({ publicId: single.poll.publicId, retainedDays: both })))?.error).toMatchObject({
      code: 'VALIDATION',
    });

    const multiple = await timed({ multipleRetainedDays: true });
    await closePollAction(null, form({ publicId: multiple.poll.publicId, retainedDays: both }));
    expect(await retainedDaysOf(multiple.poll.id)).toEqual(both);
    // L'option ne se retire pas tant que les deux sont retenus.
    const state = await setPollOptionsAction(null, form({ publicId: multiple.poll.publicId }));
    expect(state?.error).toMatchObject({ code: 'VALIDATION' });
  });

  it('mêle un jour entier et un horaire, puis les efface à la réouverture', async () => {
    const { poll } = await timed({ multipleRetainedDays: true });
    await closePollAction(null, form({ publicId: poll.publicId, retainedDays: [at(SATURDAY, '10:00'), FRIDAY] }));
    expect(await retainedDaysOf(poll.id)).toEqual([FRIDAY, at(SATURDAY, '10:00')]);
    await reopenPollAction(null, form({ publicId: poll.publicId }));
    expect(await retainedDaysOf(poll.id)).toEqual([]);
  });

  it('protège un horaire retenu et son jour, et refuse des horaires sur un jour retenu entier', async () => {
    const { poll } = await timed({ status: 'CLOSED' });
    await retainDays(poll, [at(SATURDAY, '16:00')]);

    expect((await changeSlots(poll.publicId, { remove: [at(SATURDAY, '16:00')] }))?.error).toMatchObject({
      code: 'VALIDATION',
    });
    expect((await changePollDaysAction(null, form({ publicId: poll.publicId, remove: [SATURDAY] })))?.error).toMatchObject({
      code: 'VALIDATION',
    });

    await prisma.retainedDay.deleteMany();
    await retainDays(poll, [FRIDAY]);
    expect((await changeSlots(poll.publicId, { add: [at(FRIDAY, '19:00')] }))?.error).toMatchObject({
      code: 'VALIDATION',
      fields: { slots: expect.stringContaining('date retenue') },
    });
    expect(await slotsOf(poll.id)).toEqual({ [SATURDAY]: ['10:00', '16:00/120'] });
  });
});
