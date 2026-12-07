import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { dayButton, dayCenter, dayFromToday, db, finger, resetDatabase, signInAs } from './helpers';

/**
 * US3 - Voir qui est disponible, à jour pour tout le monde (scénarios 1 à 5,
 * SC-003, SC-008, cas limite « plusieurs mois »).
 */

test.beforeEach(resetDatabase);

async function createPoll(days: string[]): Promise<string> {
  const owner = await db.user.create({ data: { email: `proprio-${Date.now()}@exemple.test`, displayName: 'Proprio' } });
  const publicId = randomBytes(16).toString('base64url');
  await db.poll.create({
    data: {
      publicId,
      ownerId: owner.id,
      title: 'Week-end au vert',
      days: { create: days.map((day) => ({ day: new Date(`${day}T00:00:00Z`) })) },
    },
  });
  return publicId;
}

/** Des réponses sans compte posées en base, une par pseudo, sur ce jour. */
async function seedResponses(publicId: string, pseudonyms: string[], day: string) {
  const poll = await db.poll.findUniqueOrThrow({ where: { publicId }, include: { days: true } });
  const pollDay = poll.days.find((d) => d.day.toISOString().slice(0, 10) === day)!;
  for (const pseudonym of pseudonyms) {
    await db.response.create({
      data: {
        pollId: poll.id,
        pseudonym,
        deviceTokenHash: randomBytes(32).toString('hex'),
        votes: { create: [{ pollDayId: pollDay.id }] },
      },
    });
  }
}

test('une réponse apparaît chez les autres en moins de cinq secondes, sans recharger', async ({ browser }) => {
  const day = dayFromToday(3);
  const publicId = await createPoll([day, dayFromToday(4)]);

  const viewerContext = await browser.newContext();
  const viewer = await viewerContext.newPage();
  await viewer.goto(`/s/${publicId}`);
  await expect(dayButton(viewer, day)).not.toHaveAttribute('data-votes');
  await expect(viewer.getByText('Personne n’a encore répondu.')).toBeVisible();
  // Laisse au flux le temps de s'ouvrir (première compilation de la route).
  await viewer.waitForTimeout(1500);

  const respondentContext = await browser.newContext();
  const respondent = await respondentContext.newPage();
  await respondent.goto(`/s/${publicId}`);
  await respondent.getByLabel('Votre nom ou un pseudo').fill('Léa');
  await dayButton(respondent, day).click();
  await respondent.getByRole('button', { name: 'Valider ma réponse' }).click();
  await expect(respondent.getByText('Votre réponse est enregistrée')).toBeVisible();

  // Scénarios 1 et 5 : la pastille arrive chez l'autre, sans rechargement.
  await expect(dayButton(viewer, day)).toHaveAttribute('data-votes', '1', { timeout: 5000 });
  await expect(dayButton(viewer, dayFromToday(4))).not.toHaveAttribute('data-votes');

  // Scénario 3 : survol et focus clavier montrent les votants.
  await dayButton(viewer, day).hover();
  const tooltip = viewer.getByRole('tooltip');
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText('Léa');
  await expect(tooltip).toContainText('1 vote');
  await viewer.mouse.move(0, 0);
  await dayButton(viewer, day).focus();
  await expect(viewer.getByRole('tooltip')).toBeVisible();

  // La liste « Meilleures dates » dit la même chose.
  await expect(viewer.getByTestId('disponibilites')).toContainText('Léa');

  await viewerContext.close();
  await respondentContext.close();
});

test('sur téléphone, la liste des disponibilités reste lisible sans survol', async ({ browser }) => {
  const day = dayFromToday(3);
  const publicId = await createPoll([day]);
  const poll = await db.poll.findUniqueOrThrow({ where: { publicId }, include: { days: true } });
  await db.response.create({
    data: {
      pollId: poll.id,
      pseudonym: 'Noé',
      deviceTokenHash: randomBytes(32).toString('hex'),
      votes: { create: [{ pollDayId: poll.days[0]!.id }] },
    },
  });

  const phone = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
  const page = await phone.newPage();
  await page.goto(`/s/${publicId}`);
  await expect(page.getByTestId('disponibilites')).toContainText('Noé');
  await expect(dayButton(page, day)).toHaveAttribute('data-votes', '1');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await phone.close();
});

test('au doigt, un appui long montre les votants du jour sans le choisir', async ({ browser }) => {
  const [voted, other] = [dayFromToday(3), dayFromToday(4)];
  const publicId = await createPoll([voted, other]);
  const poll = await db.poll.findUniqueOrThrow({ where: { publicId }, include: { days: true } });
  const votedId = poll.days.find((d) => d.day.toISOString().slice(0, 10) === voted)!.id;
  await db.response.create({
    data: {
      pollId: poll.id,
      pseudonym: 'Noé',
      deviceTokenHash: randomBytes(32).toString('hex'),
      votes: { create: [{ pollDayId: votedId }] },
    },
  });

  const phone = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
  const page = await phone.newPage();
  await page.goto(`/s/${publicId}`);
  // Une tape choisit le jour, sans ouvrir de bulle : la page est hydratée.
  await dayButton(page, other).tap();
  await expect(dayButton(page, other)).toHaveAttribute('data-mark', 'fill');
  await dayButton(page, voted).tap();
  await expect(dayButton(page, voted)).toHaveAttribute('data-mark', 'fill');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await dayButton(page, voted).tap();
  await expect(dayButton(page, voted)).not.toHaveAttribute('data-mark');

  // L'appui long ouvre la bulle, et le jour ne bascule pas.
  const at = await dayCenter(page, voted);
  const touch = await finger(page);
  await touch.down(at.x, at.y);
  await page.waitForTimeout(600);
  await touch.up();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText('Noé');
  await expect(dayButton(page, voted)).not.toHaveAttribute('data-mark');

  // Le toucher suivant la referme.
  await page.getByRole('heading', { level: 1 }).tap();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await phone.close();
});

test('un sondage sur plusieurs mois s’ouvre sur le premier jour à venir et signale ses mois', async ({ page }) => {
  // J-40, J+3 et J+40 tombent toujours dans trois mois distincts : plus que
  // les deux mois que montre la fenêtre, d'où les mois signalés.
  const first = dayFromToday(3);
  const later = dayFromToday(40);
  const publicId = await createPoll([dayFromToday(-40), first, later]);
  await page.goto(`/s/${publicId}`);
  await expect(dayButton(page, first)).toBeVisible();
  const chips = page.locator('[data-marked-month]');
  await expect(chips).toHaveCount(3);
  await chips.last().click();
  await expect(dayButton(page, later)).toBeVisible();
});

test('les jours vont du plus voté au moins voté, et les plus votés portent une pastille dorée', async ({ page }) => {
  const [early, middle, late] = [dayFromToday(3), dayFromToday(4), dayFromToday(5)];
  const publicId = await createPoll([early, middle, late]);
  const poll = await db.poll.findUniqueOrThrow({ where: { publicId }, include: { days: true } });
  const dayId = (day: string) => poll.days.find((d) => d.day.toISOString().slice(0, 10) === day)!.id;
  // Deux votes le 4 et le 5, un seul le 3 : à égalité, le plus proche d'abord.
  for (const [pseudonym, days] of [
    ['Ana', [middle, late]],
    ['Bob', [middle]],
    ['Cy', [late]],
    ['Dan', [early]],
  ] as const) {
    await db.response.create({
      data: {
        pollId: poll.id,
        pseudonym,
        deviceTokenHash: randomBytes(32).toString('hex'),
        votes: { create: days.map((day) => ({ pollDayId: dayId(day) })) },
      },
    });
  }

  await page.goto(`/s/${publicId}`);
  const rows = page.getByTestId('disponibilites').locator('li');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Bob');
  await expect(rows.nth(1)).toContainText('Cy');
  await expect(rows.nth(2)).toContainText('Dan');
  await expect(rows.nth(0).locator('[data-badge]')).toHaveAttribute('data-badge', 'leading');
  await expect(rows.nth(1).locator('[data-badge]')).toHaveAttribute('data-badge', 'leading');
  await expect(rows.nth(2).locator('[data-badge]')).toHaveAttribute('data-badge', 'vote');

  const badge = (day: string) => dayButton(page, day).locator('[data-badge]');
  await expect(badge(middle)).toHaveAttribute('data-badge', 'leading');
  await expect(badge(late)).toHaveAttribute('data-badge', 'leading');
  await expect(badge(early)).toHaveAttribute('data-badge', 'vote');
  await expect(dayButton(page, middle)).toHaveAccessibleName(/le plus choisi/);
});

test('au-delà de cinq jours votés, les autres dates sont repliées et se déplient (décision 049)', async ({ page }) => {
  const days = [3, 4, 5, 6, 7, 8, 9].map(dayFromToday);
  const publicId = await createPoll(days);
  // Deux votes sur le dernier jour : il passe en tête ; les deux plus tardifs des autres sont repliés.
  await seedResponses(publicId, ['Ana', 'Bob'], days[6]!);
  for (const [index, day] of days.slice(0, 6).entries()) await seedResponses(publicId, [`Invité ${index + 1}`], day);

  await page.goto(`/s/${publicId}`);
  const rows = page.getByTestId('disponibilites').locator('li');
  await expect(rows).toHaveCount(7);
  await expect(rows.nth(0)).toContainText('Ana, Bob');
  await expect(rows.nth(4)).toBeVisible();
  await expect(rows.nth(5)).toBeHidden();

  await page.getByText('Voir les 2 autres dates').click();
  await expect(rows.nth(5)).toBeVisible();
  await expect(rows.nth(6)).toContainText('Invité 6');
});

test('le compteur de participants suit réponses et retraits chez les autres, sans recharger (spécification 002)', async ({
  browser,
}) => {
  const day = dayFromToday(3);
  const publicId = await createPoll([day, dayFromToday(4)]);
  await seedResponses(publicId, ['Noé', 'Inès'], day);

  const viewerContext = await browser.newContext();
  const viewer = await viewerContext.newPage();
  await viewer.goto(`/s/${publicId}`);
  const counter = viewer.getByTestId('compteur-participants');
  await expect(counter).toHaveText('2 participants');
  // Le focus de l'observateur, posé sur un jour, ne doit pas bouger (FR-007).
  await dayButton(viewer, dayFromToday(4)).focus();
  await viewer.waitForTimeout(1500);

  const respondentContext = await browser.newContext();
  const respondent = await respondentContext.newPage();
  await respondent.goto(`/s/${publicId}`);
  await respondent.getByLabel('Votre nom ou un pseudo').fill('Léa');
  await dayButton(respondent, day).click();
  await respondent.getByRole('button', { name: 'Valider ma réponse' }).click();
  await expect(respondent.getByText('Votre réponse est enregistrée')).toBeVisible();

  // US2-1 : la nouvelle réponse arrive en moins de cinq secondes.
  await expect(counter).toHaveText('3 participants', { timeout: 5000 });
  await expect(counter).toHaveAttribute('role', 'status');
  await expect(dayButton(viewer, dayFromToday(4))).toBeFocused();

  // US2-3 : changer ses jours ne change pas le nombre.
  await dayButton(respondent, dayFromToday(4)).click();
  await respondent.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(dayButton(viewer, dayFromToday(4))).toHaveAttribute('data-votes', '1', { timeout: 5000 });
  await expect(counter).toHaveText('3 participants');

  // US2-4 : retirer sa réponse fait baisser le nombre.
  await respondent.getByRole('button', { name: 'Retirer ma réponse' }).click();
  await expect(counter).toHaveText('2 participants', { timeout: 5000 });

  await viewerContext.close();
  await respondentContext.close();
});

test('le compteur baisse chez les autres quand le créateur supprime une réponse (spécification 002)', async ({
  browser,
  baseURL,
}) => {
  const day = dayFromToday(3);
  const publicId = await createPoll([day]);
  await seedResponses(publicId, ['Léa', 'Noé', 'Inès'], day);

  const viewerContext = await browser.newContext();
  const viewer = await viewerContext.newPage();
  await viewer.goto(`/s/${publicId}`);
  const counter = viewer.getByTestId('compteur-participants');
  await expect(counter).toHaveText('3 participants');
  await viewer.waitForTimeout(1500);

  const owner = await db.poll.findUniqueOrThrow({ where: { publicId }, select: { ownerId: true } });
  const ownerContext = await browser.newContext();
  await signInAs(ownerContext, owner.ownerId, baseURL!);
  const ownerPage = await ownerContext.newPage();
  await ownerPage.goto(`/s/${publicId}`);
  const panel = ownerPage.getByRole('region', { name: 'Gérer le sondage' });
  await panel.getByRole('button', { name: 'Supprimer', exact: true }).first().click();
  await panel.getByRole('button', { name: 'Supprimer la réponse' }).click();

  // US2-2 : la suppression arrive en moins de cinq secondes.
  await expect(counter).toHaveText('2 participants', { timeout: 5000 });

  await viewerContext.close();
  await ownerContext.close();
});
