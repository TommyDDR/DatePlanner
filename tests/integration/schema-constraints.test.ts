import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/server/db/client';
import { resetDatabase } from '../helpers/db';
import { createPoll, createResponse, createUser, dayFromToday, retainDays, sha256 } from '../helpers/factories';

/**
 * Les contraintes écrites à la main dans la migration initiale
 * (data-model.md) : c'est la base elle-même qui les tient, même si le code se
 * trompe.
 */

beforeEach(resetDatabase);

describe('retained_day', () => {
  it('refuse une date retenue sur un sondage ouvert', async () => {
    const poll = await createPoll();
    await expect(prisma.retainedDay.create({ data: { pollId: poll.id, pollDayId: poll.days[0]!.id } })).rejects.toThrow();
    await expect(
      prisma.retainedDay.create({ data: { pollId: poll.id, pollDayId: poll.days[0]!.id, pollStatus: 'OPEN' } }),
    ).rejects.toThrow();
  });

  it('refuse de rouvrir un sondage qui garde des dates retenues', async () => {
    const poll = await createPoll({ status: 'CLOSED' });
    await retainDays(poll, [dayFromToday(3)]);
    await expect(prisma.poll.update({ where: { id: poll.id }, data: { status: 'OPEN' } })).rejects.toThrow();
  });

  it("refuse une date retenue prise dans un autre sondage", async () => {
    const poll = await createPoll({ status: 'CLOSED' });
    const other = await createPoll({ status: 'CLOSED' });
    await expect(prisma.retainedDay.create({ data: { pollId: poll.id, pollDayId: other.days[0]!.id } })).rejects.toThrow();
  });

  it('accepte plusieurs dates retenues du sondage quand il est clos', async () => {
    const poll = await createPoll({ status: 'CLOSED' });
    await prisma.retainedDay.createMany({
      data: [poll.days[0]!, poll.days[2]!].map((day) => ({ pollId: poll.id, pollDayId: day.id })),
    });
    expect(await prisma.retainedDay.count({ where: { pollId: poll.id } })).toBe(2);
  });

  it('refuse la suppression directe d’un jour retenu', async () => {
    const poll = await createPoll({ status: 'CLOSED' });
    await retainDays(poll, [dayFromToday(3)]);
    await expect(prisma.pollDay.delete({ where: { id: poll.days[0]!.id } })).rejects.toThrow();
  });
});

describe('response', () => {
  it('exige exactement une identité', async () => {
    const poll = await createPoll();
    const user = await createUser();
    await expect(
      prisma.response.create({ data: { pollId: poll.id, userId: user.id, pseudonym: 'Léa' } }),
    ).rejects.toThrow();
    await expect(prisma.response.create({ data: { pollId: poll.id, pseudonym: 'Léa' } })).rejects.toThrow();
    await expect(prisma.response.create({ data: { pollId: poll.id } })).rejects.toThrow();
  });

  it("n'admet qu'une réponse par compte et par appareil", async () => {
    const poll = await createPoll();
    const user = await createUser();
    await prisma.response.create({ data: { pollId: poll.id, userId: user.id } });
    await expect(prisma.response.create({ data: { pollId: poll.id, userId: user.id } })).rejects.toThrow();

    const device = sha256('appareil');
    await prisma.response.create({ data: { pollId: poll.id, pseudonym: 'A', deviceTokenHash: device } });
    await expect(
      prisma.response.create({ data: { pollId: poll.id, pseudonym: 'B', deviceTokenHash: device } }),
    ).rejects.toThrow();
  });
});

describe('vote', () => {
  it('refuse la suppression directe d’un jour voté', async () => {
    const poll = await createPoll();
    const day = dayFromToday(3);
    await createResponse({ poll, days: [day] });
    await expect(prisma.pollDay.delete({ where: { id: poll.days[0]!.id } })).rejects.toThrow();
  });

  it('laisse passer la cascade d’un sondage clos portant des votes et des dates retenues', async () => {
    const poll = await createPoll({ status: 'CLOSED', multipleRetainedDays: true });
    await createResponse({ poll, days: [dayFromToday(3), dayFromToday(4)] });
    await retainDays(poll, [dayFromToday(3), dayFromToday(5)]);

    await prisma.poll.delete({ where: { id: poll.id } });

    expect(await prisma.pollDay.count()).toBe(0);
    expect(await prisma.vote.count()).toBe(0);
    expect(await prisma.retainedDay.count()).toBe(0);
  });

  it('laisse passer la cascade d’un compte dont les sondages portent des votes', async () => {
    const owner = await createUser();
    const poll = await createPoll({ owner });
    await createResponse({ poll, days: [dayFromToday(3)] });

    await prisma.user.delete({ where: { id: owner.id } });

    expect(await prisma.poll.count()).toBe(0);
    expect(await prisma.vote.count()).toBe(0);
  });
});

describe('email_outbox', () => {
  it("n'admet qu'un résumé en attente par sondage", async () => {
    const poll = await createPoll();
    const data = { to: 'a@exemple.test', template: 'OWNER_DIGEST' as const, pollId: poll.id };
    await prisma.emailOutbox.create({ data });
    await expect(prisma.emailOutbox.create({ data })).rejects.toThrow();
    await prisma.emailOutbox.create({ data: { ...data, status: 'SENT' } });
  });
});

/**
 * Horaires (spécification 003, migration 0006_poll_slots) : les bornes d'un
 * horaire, l'unicité d'un vote et d'une date retenue, l'horaire protégé par
 * son vote.
 */
describe('poll_slot', () => {
  const slot = (pollDayId: string, startMinute: number, durationMinutes: number | null = null) =>
    prisma.pollSlot.create({ data: { pollDayId, startMinute, durationMinutes } });

  it('borne l’heure de début à une journée', async () => {
    const poll = await createPoll();
    const day = poll.days[0]!.id;
    await expect(slot(day, -1)).rejects.toThrow();
    await expect(slot(day, 1440)).rejects.toThrow();
    await slot(day, 0);
    await slot(day, 1439);
    expect(await prisma.pollSlot.count()).toBe(2);
  });

  it('borne la durée de cinq minutes à vingt-quatre heures, ou l’admet absente', async () => {
    const poll = await createPoll();
    const day = poll.days[0]!.id;
    await expect(slot(day, 600, 4)).rejects.toThrow();
    await expect(slot(day, 600, 1441)).rejects.toThrow();
    await slot(day, 600, 5);
    await slot(day, 660, 1440);
    await slot(day, 720, null);
    expect(await prisma.pollSlot.count()).toBe(3);
  });

  it('refuse deux horaires de même début le même jour, quelle que soit la durée', async () => {
    const poll = await createPoll();
    await slot(poll.days[0]!.id, 600);
    await expect(slot(poll.days[0]!.id, 600, 60)).rejects.toThrow();
    // La même heure un autre jour passe.
    await slot(poll.days[1]!.id, 600);
  });

  it('part avec son jour, et avec son sondage', async () => {
    const poll = await createPoll({ slots: { [dayFromToday(3)]: [600, 960], [dayFromToday(4)]: [600] } });
    await prisma.pollDay.delete({ where: { id: poll.days[0]!.id } });
    expect(await prisma.pollSlot.count()).toBe(1);
    await prisma.poll.delete({ where: { id: poll.id } });
    expect(await prisma.pollSlot.count()).toBe(0);
  });
});

describe('vote et horaires', () => {
  async function timed() {
    const poll = await createPoll({ slots: { [dayFromToday(3)]: [600, 960], [dayFromToday(4)]: [600] } });
    const slots = await prisma.pollSlot.findMany({ orderBy: [{ pollDay: { day: 'asc' } }, { startMinute: 'asc' }] });
    const response = await prisma.response.create({
      data: { pollId: poll.id, pseudonym: 'Léa', deviceTokenHash: sha256('appareil') },
    });
    return { poll, response, friday: poll.days[0]!, saturday: poll.days[1]!, slots };
  }

  it('admet plusieurs votes d’une réponse le même jour, un par horaire', async () => {
    const { response, friday, slots } = await timed();
    await prisma.vote.createMany({
      data: [slots[0]!, slots[1]!].map((s) => ({ responseId: response.id, pollDayId: friday.id, pollSlotId: s.id })),
    });
    expect(await prisma.vote.count()).toBe(2);
  });

  it('refuse deux votes de la même réponse sur le même horaire', async () => {
    const { response, friday, slots } = await timed();
    const vote = { responseId: response.id, pollDayId: friday.id, pollSlotId: slots[0]!.id };
    await prisma.vote.create({ data: vote });
    await expect(prisma.vote.create({ data: vote })).rejects.toThrow();
  });

  it('refuse deux votes de jour entier de la même réponse le même jour', async () => {
    const { response, friday } = await timed();
    await prisma.vote.create({ data: { responseId: response.id, pollDayId: friday.id } });
    await expect(prisma.vote.create({ data: { responseId: response.id, pollDayId: friday.id } })).rejects.toThrow();
  });

  it('refuse un vote dont l’horaire est celui d’un autre jour', async () => {
    const { response, friday, slots } = await timed();
    // slots[2] est l'horaire du samedi.
    await expect(
      prisma.vote.create({ data: { responseId: response.id, pollDayId: friday.id, pollSlotId: slots[2]!.id } }),
    ).rejects.toThrow();
  });

  it('refuse la suppression directe d’un horaire coché, pas celle d’un horaire libre', async () => {
    const { response, friday, slots } = await timed();
    await prisma.vote.create({ data: { responseId: response.id, pollDayId: friday.id, pollSlotId: slots[0]!.id } });
    await expect(prisma.pollSlot.delete({ where: { id: slots[0]!.id } })).rejects.toThrow();
    await prisma.pollSlot.delete({ where: { id: slots[1]!.id } });
    expect(await prisma.pollSlot.count()).toBe(2);
  });

  it('laisse partir un sondage dont des horaires sont cochés et retenus', async () => {
    const { poll, response, friday, slots } = await timed();
    await prisma.vote.create({ data: { responseId: response.id, pollDayId: friday.id, pollSlotId: slots[0]!.id } });
    await prisma.poll.update({ where: { id: poll.id }, data: { status: 'CLOSED' } });
    await prisma.retainedDay.create({ data: { pollId: poll.id, pollDayId: friday.id, pollSlotId: slots[0]!.id } });
    await prisma.poll.delete({ where: { id: poll.id } });
    expect(await prisma.pollSlot.count()).toBe(0);
    expect(await prisma.vote.count()).toBe(0);
    expect(await prisma.retainedDay.count()).toBe(0);
  });

  it('lit comme un vote de jour entier une ligne écrite sans identifiant ni horaire, comme avant la migration', async () => {
    const { response, saturday } = await timed();
    // Ce qu'écrivait le code d'avant, à l'identifiant près, que la migration a donné aux lignes existantes.
    await prisma.$executeRaw`
      INSERT INTO "vote" ("id", "response_id", "poll_day_id")
      VALUES (${randomUUID()}::uuid, ${response.id}::uuid, ${saturday.id}::uuid)`;
    const vote = await prisma.vote.findFirstOrThrow();
    expect(vote.pollSlotId).toBeNull();
  });
});

describe('retained_day et horaires', () => {
  async function closedTimed() {
    const poll = await createPoll({ status: 'CLOSED', slots: { [dayFromToday(3)]: [600, 960], [dayFromToday(4)]: [600] } });
    const slots = await prisma.pollSlot.findMany({ orderBy: [{ pollDay: { day: 'asc' } }, { startMinute: 'asc' }] });
    return { poll, friday: poll.days[0]!, slots };
  }

  it('admet deux horaires retenus le même jour, pas deux fois le même', async () => {
    const { poll, friday, slots } = await closedTimed();
    const retained = (pollSlotId: string) => ({ pollId: poll.id, pollDayId: friday.id, pollSlotId });
    await prisma.retainedDay.create({ data: retained(slots[0]!.id) });
    await prisma.retainedDay.create({ data: retained(slots[1]!.id) });
    await expect(prisma.retainedDay.create({ data: retained(slots[0]!.id) })).rejects.toThrow();
  });

  it('refuse de retenir deux fois le même jour entier', async () => {
    const poll = await createPoll({ status: 'CLOSED' });
    const retained = { pollId: poll.id, pollDayId: poll.days[0]!.id };
    await prisma.retainedDay.create({ data: retained });
    await expect(prisma.retainedDay.create({ data: retained })).rejects.toThrow();
  });

  it('refuse un horaire retenu pris dans un autre jour, et la suppression d’un horaire retenu', async () => {
    const { poll, friday, slots } = await closedTimed();
    await expect(
      prisma.retainedDay.create({ data: { pollId: poll.id, pollDayId: friday.id, pollSlotId: slots[2]!.id } }),
    ).rejects.toThrow();
    await prisma.retainedDay.create({ data: { pollId: poll.id, pollDayId: friday.id, pollSlotId: slots[0]!.id } });
    await expect(prisma.pollSlot.delete({ where: { id: slots[0]!.id } })).rejects.toThrow();
  });
});
