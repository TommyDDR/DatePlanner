import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { dayButton, dayFromToday, db, finger, resetDatabase, signInAs, signUp } from './helpers';

/**
 * Spécification 003 - Choix d'horaires : préciser des horaires en créant un
 * sondage (US1), répondre par horaire (US2), lire les votes par horaire (US3),
 * retenir un horaire (US4), les ajuster après le partage (US5), les appliquer
 * à tous les jours (US6).
 *
 * L'exemple de la spécification sert partout : vendredi 19 h, samedi 10 h ou
 * samedi 16 h - ici, deux jours à venir quelconques.
 */

test.beforeEach(resetDatabase);

const FRIDAY = dayFromToday(3);
const SATURDAY = dayFromToday(4);
const at = (day: string, time: string) => `${day}T${time}`;

/** « lundi 5 octobre 2026 » : un jour écrit comme sur les pages. */
const longDay = (day: string) =>
  new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${day}T12:00:00Z`),
  );

type Slots = Record<string, Array<number | { minute: number; duration: number }>>;

/** Vendredi 19 h ; samedi 10 h et 16 h - 18 h. */
const EXAMPLE: Slots = { [FRIDAY]: [1140], [SATURDAY]: [600, { minute: 960, duration: 120 }] };

async function seedPoll(
  options: {
    ownerId?: string;
    days?: string[];
    slots?: Slots;
    resultsBeforeVote?: boolean;
    multipleRetainedDays?: boolean;
  } = {},
): Promise<{ publicId: string; ownerId: string }> {
  const ownerId =
    options.ownerId ??
    (
      await db.user.create({
        data: { email: `proprio-${Date.now()}-${randomBytes(3).toString('hex')}@exemple.test`, displayName: 'Proprio' },
      })
    ).id;
  const publicId = randomBytes(16).toString('base64url');
  const slots = options.slots ?? EXAMPLE;
  await db.poll.create({
    data: {
      publicId,
      ownerId,
      title: 'Soirée jeux',
      resultsBeforeVote: options.resultsBeforeVote ?? true,
      multipleRetainedDays: options.multipleRetainedDays ?? false,
      days: {
        create: (options.days ?? [FRIDAY, SATURDAY]).map((day) => ({
          day: new Date(`${day}T00:00:00Z`),
          slots: {
            create: (slots[day] ?? []).map((slot) =>
              typeof slot === 'number'
                ? { startMinute: slot }
                : { startMinute: slot.minute, durationMinutes: slot.duration },
            ),
          },
        })),
      },
    },
  });
  return { publicId, ownerId };
}

/** Une réponse sans compte posée en base : des jours entiers (`AAAA-MM-JJ`) ou des horaires (`AAAA-MM-JJTHH:MM`). */
async function seedResponse(publicId: string, pseudonym: string, choices: string[]) {
  const poll = await db.poll.findUniqueOrThrow({ where: { publicId }, include: { days: { include: { slots: true } } } });
  await db.response.create({
    data: {
      pollId: poll.id,
      pseudonym,
      deviceTokenHash: randomBytes(32).toString('hex'),
      votes: {
        create: choices.map((choice) => {
          const [day, time] = choice.split('T');
          const pollDay = poll.days.find((d) => d.day.toISOString().slice(0, 10) === day)!;
          if (!time) return { pollDayId: pollDay.id };
          const minute = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
          return { pollDayId: pollDay.id, pollSlotId: pollDay.slots.find((slot) => slot.startMinute === minute)!.id };
        }),
      },
    },
  });
}

/** Les votes écrits en base, triés : la clé d'un jour entier, ou celle d'un horaire. */
async function storedVotes(publicId: string, pseudonym: string): Promise<string[]> {
  const response = await db.response.findFirstOrThrow({
    where: { poll: { publicId }, pseudonym },
    include: { votes: { include: { pollDay: true, pollSlot: true } } },
  });
  return response.votes
    .map((vote) => {
      const day = vote.pollDay.day.toISOString().slice(0, 10);
      if (!vote.pollSlot) return day;
      const minute = vote.pollSlot.startMinute;
      return `${day}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    })
    .sort();
}

const slotList = (page: Page) => page.getByTestId('horaires-proposes');
const dayPanel = (page: Page, day: string) => page.locator(`[data-day-panel="${day}"]`);
const ownerPanel = (page: Page) => page.getByRole('region', { name: 'Gérer le sondage' });
const editorRow = (scope: Page | ReturnType<Page['locator']>, day: string) => scope.locator(`[data-slot-row="${day}"]`);

/** Ouvre le formulaire d'un jour, saisit une heure, éventuellement une durée, et ajoute. */
async function addSlot(scope: Page | ReturnType<Page['locator']>, day: string, start: string, duration?: string) {
  const row = editorRow(scope, day);
  const add = row.getByRole('button', { name: 'Ajouter un horaire' });
  if (await add.isVisible()) await add.click();
  await row.getByLabel('Début').fill(start);
  if (duration) await row.getByRole('button', { name: duration, exact: true }).click();
  await row.getByLabel('Début').press('Enter');
}

/* -------------------------------------------------------------------------- */
/* US1 - Préciser des horaires en créant un sondage                            */
/* -------------------------------------------------------------------------- */

test('créer l’exemple de la spécification, et le lire sans rien toucher', async ({ page, browser }) => {
  await signUp(page);
  await page.goto('/nouveau');
  await page.getByLabel('Titre du sondage').fill('Soirée jeux');
  await dayButton(page, FRIDAY).click();
  await dayButton(page, SATURDAY).click();

  await page.getByText('Préciser des horaires (facultatif)').click();
  const editor = page.getByTestId('editeur-horaires');
  await expect(editorRow(editor, FRIDAY)).toContainText('Journée entière');

  await addSlot(editor, FRIDAY, '19');
  await expect(editorRow(editor, FRIDAY).locator('[data-slot-label]')).toHaveText(['19 h']);

  // Saisis dans le désordre, rangés par heure de début (scénario 5).
  await editorRow(editor, SATURDAY).getByRole('button', { name: 'Ajouter un horaire' }).click();
  await editorRow(editor, SATURDAY).getByLabel('Début').fill('16');
  await editorRow(editor, SATURDAY).getByRole('button', { name: '2 h', exact: true }).click();
  // L'heure de fin se lit AVANT l'ajout (scénario 8).
  await expect(editorRow(editor, SATURDAY).locator('[data-end-preview]')).toHaveText('Fin : 18 h');
  await editorRow(editor, SATURDAY).getByRole('button', { name: 'Ajouter', exact: true }).click();
  await addSlot(editor, SATURDAY, '10');
  await expect(editorRow(editor, SATURDAY).locator('[data-slot-label]')).toHaveText(['10 h', '16 h - 18 h']);
  await expect(page.getByTestId('preciser-horaires')).toContainText('3 horaires');

  await page.getByRole('button', { name: 'Créer le sondage' }).click();
  await page.waitForURL(/\/s\/[A-Za-z0-9_-]{22}\?cree=1$/);
  const publicId = new URL(page.url()).pathname.split('/')[2]!;

  // En base : trois horaires, dont un avec sa durée.
  const slots = await db.pollSlot.findMany({ where: { pollDay: { poll: { publicId } } }, orderBy: { startMinute: 'asc' } });
  expect(slots.map((slot) => [slot.startMinute, slot.durationMinutes])).toEqual([
    [600, null],
    [960, 120],
    [1140, null],
  ]);

  // Un visiteur lit les trois propositions sans interaction (FR-009).
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/s/${publicId}`);
  await expect(slotList(visitor)).toContainText('19 h');
  await expect(slotList(visitor)).toContainText('10 h');
  await expect(slotList(visitor)).toContainText('16 h - 18 h');
  await expect(slotList(visitor)).toContainText('Heures de Paris');
  await expect(dayButton(visitor, FRIDAY)).toHaveAttribute('data-note', '19h');
  await expect(dayButton(visitor, SATURDAY)).toHaveAttribute('data-note', '2 hor.');
});

test('créer sans horaire se fait avec les gestes d’avant, et donne des jours entiers', async ({ page }) => {
  await signUp(page);
  await page.goto('/nouveau');
  await page.getByLabel('Titre du sondage').fill('Pique-nique');
  await dayButton(page, FRIDAY).click();
  await dayButton(page, SATURDAY).click();
  // Le bloc des horaires est là, fermé : rien à y faire.
  await expect(page.getByTestId('preciser-horaires')).not.toHaveAttribute('open', '');
  await expect(page.getByTestId('editeur-horaires')).toBeHidden();
  await page.getByRole('button', { name: 'Créer le sondage' }).click();
  await page.waitForURL(/\/s\/[A-Za-z0-9_-]{22}\?cree=1$/);

  expect(await db.pollSlot.count()).toBe(0);
  expect(await db.pollDay.count()).toBe(2);
  await expect(slotList(page)).toHaveCount(0);
});

test('les champs d’un horaire sont explicites : libellés, fin en direct, erreur à côté du champ', async ({ page }) => {
  await signUp(page);
  await page.goto('/nouveau');
  await dayButton(page, FRIDAY).click();
  await dayButton(page, SATURDAY).click();
  await page.getByText('Préciser des horaires (facultatif)').click();
  const row = editorRow(page, SATURDAY);
  await row.getByRole('button', { name: 'Ajouter un horaire' }).click();

  await expect(row.getByLabel('Début')).toBeFocused();
  await expect(row.getByText('Par exemple 19h ou 19h30')).toBeVisible();
  await expect(row.getByRole('group', { name: /Durée/ })).toBeVisible();
  const end = row.locator('[data-end-preview]');

  // La fin se calcule à mesure, lendemain compris (scénarios 8 et 9).
  await row.getByLabel('Début').fill('19h30');
  await row.getByRole('button', { name: '1 h 30', exact: true }).click();
  await expect(end).toHaveText('Fin : 21 h');
  await row.getByLabel('Début').fill('22');
  await row.getByRole('button', { name: '4 h', exact: true }).click();
  await expect(end).toHaveText('Fin : 2 h le lendemain');
  // Une durée libre.
  await row.getByRole('button', { name: 'Autre', exact: true }).click();
  await row.getByLabel('Durée', { exact: true }).fill('45 min');
  await expect(end).toHaveText('Fin : 22 h 45');

  // Une saisie refusée est expliquée à côté du champ, et gardée (scénario 10).
  await row.getByLabel('Début').fill('25h');
  await row.getByLabel('Début').press('Enter');
  await expect(row.getByText('Une heure va de 0 h à 23 h 59.')).toBeVisible();
  await expect(row.getByLabel('Début')).toHaveValue('25h');
  await expect(row.getByLabel('Début')).toHaveAttribute('aria-invalid', 'true');
  await row.getByLabel('Début').fill('abc');
  await row.getByLabel('Début').press('Enter');
  await expect(row.getByText('Heure non comprise. Écrivez par exemple 19h ou 19h30.')).toBeVisible();
  await row.getByLabel('Durée', { exact: true }).fill('3 jours');
  await row.getByLabel('Début').fill('20');
  await row.getByLabel('Début').press('Enter');
  await expect(row.getByText('La durée va de 5 minutes à 24 heures. Écrivez par exemple 2h ou 1h30.')).toBeVisible();
  await expect(row.locator('[data-slot-label]')).toHaveCount(0);

  // Deux fois la même heure : la seconde est refusée (scénario 4).
  await row.getByRole('button', { name: 'Autre', exact: true }).click();
  await row.getByLabel('Début').fill('10');
  await row.getByLabel('Début').press('Enter');
  await expect(row.locator('[data-slot-label]')).toHaveText(['10 h']);
  await row.getByLabel('Début').fill('10h00');
  await row.getByLabel('Début').press('Enter');
  await expect(row.getByText('Ce jour propose déjà 10 h.')).toBeVisible();
  await expect(row.locator('[data-slot-label]')).toHaveCount(1);

  // Échap ferme le formulaire et rend le focus au bouton d'ajout.
  await row.getByLabel('Début').press('Escape');
  await expect(row.getByRole('button', { name: 'Ajouter un horaire' })).toBeFocused();

  // Retirer le jour du calendrier retire sa ligne et ses horaires (scénario 6).
  await dayButton(page, SATURDAY).click();
  await expect(editorRow(page, SATURDAY)).toHaveCount(0);
  await expect(page.locator('input[name="slots"]')).toHaveCount(0);
});

/* -------------------------------------------------------------------------- */
/* US2 - Répondre en choisissant ses horaires                                  */
/* -------------------------------------------------------------------------- */

test('répondre par horaire : un geste pour un jour à un horaire, ses horaires sur place pour un autre', async ({ page }) => {
  const { publicId } = await seedPoll();
  await page.goto(`/s/${publicId}`);
  await page.getByLabel('Votre nom ou un pseudo').fill('Léa');

  // Vendredi n'a que 19 h : un clic le coche, comme un jour entier (FR-010).
  await dayButton(page, FRIDAY).click();
  await expect(dayPanel(page, FRIDAY)).toHaveCount(0);
  await expect(page.locator(`input[name="days"][value="${at(FRIDAY, '19:00')}"]`)).toHaveCount(1);
  await expect(slotList(page).getByRole('checkbox', { name: `${longDay(FRIDAY)}, 19 h` })).toBeChecked();

  // Samedi en a deux : un clic les présente sur place (FR-011).
  await dayButton(page, SATURDAY).click();
  const panel = dayPanel(page, SATURDAY);
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('checkbox')).toHaveCount(2);
  await expect(page.locator(`input[name="days"][value^="${SATURDAY}"]`)).toHaveCount(0);
  await panel.getByRole('checkbox', { name: /16 h - 18 h/ }).check();
  await expect(dayButton(page, SATURDAY)).toHaveAttribute('data-note', '1/2');
  await expect(dayButton(page, SATURDAY)).toHaveAccessibleName(/1 horaire sur 2 choisi/);
  // La liste sous le calendrier dit la même chose.
  await expect(slotList(page).getByRole('checkbox', { name: /16 h - 18 h/ })).toBeChecked();
  await expect(slotList(page).getByRole('checkbox', { name: `${longDay(SATURDAY)}, 10 h` })).not.toBeChecked();
  await panel.getByRole('button', { name: 'Fermer' }).click();
  await expect(panel).toHaveCount(0);

  await page.getByRole('button', { name: 'Valider ma réponse' }).click();
  await expect(page.getByText('Votre réponse est enregistrée')).toBeVisible();
  expect(await storedVotes(publicId, 'Léa')).toEqual([at(FRIDAY, '19:00'), at(SATURDAY, '16:00')]);

  // De retour, elle retrouve exactement ses choix (scénario 5).
  await page.reload();
  await expect(slotList(page).getByRole('checkbox', { name: /19 h/ })).toBeChecked();
  await expect(slotList(page).getByRole('checkbox', { name: /16 h - 18 h/ })).toBeChecked();
  await expect(slotList(page).getByRole('checkbox', { name: `${longDay(SATURDAY)}, 10 h, 0 vote` })).toHaveCount(0);

  // « Tout cocher » prend tous les horaires du jour d'un geste (scénario 3).
  await slotList(page).getByRole('button', { name: `Tout cocher, ${longDay(SATURDAY)}` }).click();
  await expect(dayButton(page, SATURDAY)).toHaveAttribute('data-note', '2/2');
  await page.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect.poll(() => storedVotes(publicId, 'Léa')).toEqual([at(FRIDAY, '19:00'), at(SATURDAY, '10:00'), at(SATURDAY, '16:00')]);
});

test('répondre au clavier seul, puis au doigt', async ({ page, browser }) => {
  const { publicId } = await seedPoll();
  await page.goto(`/s/${publicId}`);
  await page.getByLabel('Votre nom ou un pseudo').fill('Noé');

  // Au clavier : Entrée sur le samedi déplie ses horaires, le focus y entre.
  await dayButton(page, SATURDAY).focus();
  await page.keyboard.press('Enter');
  const panel = dayPanel(page, SATURDAY);
  await expect(panel.getByRole('checkbox').first()).toBeFocused();
  await page.keyboard.press('Space');
  await expect(panel.getByRole('checkbox').first()).toBeChecked();
  // Échap referme et rend le focus au jour.
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(dayButton(page, SATURDAY)).toBeFocused();
  await page.getByRole('button', { name: 'Valider ma réponse' }).press('Enter');
  await expect(page.getByText('Votre réponse est enregistrée')).toBeVisible();
  expect(await storedVotes(publicId, 'Noé')).toEqual([at(SATURDAY, '10:00')]);

  // Au doigt, sur un téléphone : la liste suffit, sans ouvrir de volet.
  const phone = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true });
  const mobile = await phone.newPage();
  await mobile.goto(`/s/${publicId}`);
  await mobile.getByLabel('Votre nom ou un pseudo').fill('Zoé');
  const target = slotList(mobile).getByRole('checkbox', { name: /16 h - 18 h/ });
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const touch = await finger(mobile);
  await touch.down(box.x + box.width / 2, box.y + box.height / 2);
  await touch.up();
  await expect(target).toBeChecked();
  await expect(dayPanel(mobile, SATURDAY)).toHaveCount(0);
  await mobile.getByRole('button', { name: 'Valider ma réponse' }).click();
  await expect(mobile.getByText('Votre réponse est enregistrée')).toBeVisible();
  expect(await storedVotes(publicId, 'Zoé')).toEqual([at(SATURDAY, '16:00')]);
  // Rien ne déborde à cette largeur.
  expect(await mobile.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('un glissé sur plusieurs jours coche tous leurs horaires', async ({ page }) => {
  const { publicId } = await seedPoll();
  await page.goto(`/s/${publicId}`);
  // Selon la date du jour, la semaine visée tombe sous le bas de l'écran : des
  // coordonnées lues d'avance n'y atteindraient rien. Survoler fait défiler
  // jusqu'à la case, et attend qu'elle soit prête.
  await dayButton(page, SATURDAY).hover();
  await dayButton(page, FRIDAY).hover();
  await page.mouse.down();
  await dayButton(page, SATURDAY).hover();
  await page.mouse.up();
  await expect(page.locator('input[name="days"]')).toHaveCount(3);
  await expect(dayButton(page, SATURDAY)).toHaveAttribute('data-note', '2/2');
});

test('un horaire passé se lit barré et ne se coche plus, même par une requête fabriquée', async ({ page }) => {
  const today = dayFromToday(0);
  // Minuit est passé dès la première minute ; 23 h 59 ne l'est pas - sauf à 23 h 59.
  const lastMinute = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date());
  test.skip(lastMinute === '23:59', 'La dernière minute du jour : plus aucun horaire à venir aujourd’hui.');
  const { publicId } = await seedPoll({ days: [today, FRIDAY], slots: { [today]: [0, 1439], [FRIDAY]: [1140] } });
  await page.goto(`/s/${publicId}`);

  const past = slotList(page).getByRole('checkbox', { name: /0 h, passé/ });
  await expect(past).toBeDisabled();
  await expect(slotList(page).getByRole('checkbox', { name: /23 h 59/ })).toBeEnabled();

  // Le champ caché retouché à la main : le serveur refuse toute la réponse (FR-014).
  await page.getByLabel('Votre nom ou un pseudo').fill('Léa');
  await dayButton(page, FRIDAY).click();
  await page.locator(`input[name="days"][value="${at(FRIDAY, '19:00')}"]`).evaluate((input, value) => {
    (input as HTMLInputElement).value = value;
  }, at(today, '00:00'));
  await page.getByRole('button', { name: 'Valider ma réponse' }).click();
  await expect(page.getByText('Un horaire déjà passé ne peut pas être choisi.')).toBeVisible();
  expect(await db.response.count()).toBe(0);
});

/* -------------------------------------------------------------------------- */
/* US3 - Voir quel horaire rassemble le plus de monde                          */
/* -------------------------------------------------------------------------- */

test('les votes se lisent par horaire, et suivent le direct', async ({ page, browser }) => {
  const { publicId } = await seedPoll();
  await seedResponse(publicId, 'Alice', [at(SATURDAY, '16:00')]);
  await seedResponse(publicId, 'Bob', [at(SATURDAY, '16:00')]);
  await seedResponse(publicId, 'Chloé', [at(SATURDAY, '10:00')]);
  await page.goto(`/s/${publicId}`);

  // « Meilleures dates » : une ligne par proposition, la plus votée d'abord.
  const rows = page.getByTestId('disponibilites').locator('li');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('16 h - 18 h');
  await expect(rows.nth(0)).toContainText('Alice, Bob');
  await expect(rows.nth(1)).toContainText('10 h');
  await expect(rows.nth(1)).toContainText('Chloé');

  // La pastille du samedi : son horaire le plus choisi, pas les trois personnes (FR-018).
  await expect(dayButton(page, SATURDAY)).toHaveAttribute('data-votes', '2');
  // La bulle détaille chaque horaire.
  await dayButton(page, SATURDAY).hover();
  const tooltip = page.getByRole('tooltip').filter({ hasText: '16 h - 18 h · 2 votes' });
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText('10 h · 1 vote');
  await expect(tooltip).toContainText('Chloé');
  // Les cases de la liste portent leurs votes.
  await expect(slotList(page).getByRole('checkbox', { name: /16 h - 18 h, 2 votes/ })).toBeVisible();

  // Un autre visiteur vote pour 10 h : la page suit sans recharger (SC-008).
  const other = await (await browser.newContext()).newPage();
  await other.goto(`/s/${publicId}`);
  await other.getByLabel('Votre nom ou un pseudo').fill('David');
  await slotList(other).getByRole('checkbox', { name: /, 10 h/ }).check();
  await other.getByRole('button', { name: 'Valider ma réponse' }).click();
  const tenOClock = page.getByTestId('disponibilites').locator(`[data-choice="${at(SATURDAY, '10:00')}"]`);
  await expect(tenOClock).toContainText('Chloé, David', { timeout: 5000 });
  // À égalité, la proposition la plus tôt passe devant.
  await expect(rows.nth(0)).toContainText('Chloé, David');
  await expect(slotList(page).getByRole('checkbox', { name: /, 10 h, 2 votes/ })).toBeVisible();
});

test('résultats masqués avant le vote : les horaires se lisent, pas les votes', async ({ page }) => {
  const { publicId } = await seedPoll({ resultsBeforeVote: false });
  await seedResponse(publicId, 'Alice-la-discrète', [at(SATURDAY, '16:00')]);
  const response = await page.goto(`/s/${publicId}`);

  await expect(slotList(page)).toContainText('16 h - 18 h');
  await expect(page.getByTestId('resultats-masques')).toBeVisible();
  await expect(dayButton(page, SATURDAY)).not.toHaveAttribute('data-votes');
  await expect(slotList(page).getByRole('checkbox', { name: /vote/ })).toHaveCount(0);
  // Rien de la synthèse ne quitte le serveur.
  expect(await response!.text()).not.toContain('Alice-la-discrète');
});

/* -------------------------------------------------------------------------- */
/* US4 - Retenir un horaire à la clôture                                       */
/* -------------------------------------------------------------------------- */

test('clore sur un horaire : il faut dire lequel, et il s’affiche partout', async ({ page, browser, baseURL }) => {
  const email = await signUp(page, { name: 'Camille' });
  const owner = await db.user.findUniqueOrThrow({ where: { email } });
  const { publicId } = await seedPoll({ ownerId: owner.id });
  await seedResponse(publicId, 'Alice', [at(SATURDAY, '16:00')]);
  await seedResponse(publicId, 'Bob', [at(SATURDAY, '16:00')]);
  await seedResponse(publicId, 'Chloé', [at(SATURDAY, '10:00')]);
  await page.goto(`/s/${publicId}`);

  const closing = ownerPanel(page).getByRole('group', { name: 'Date retenue' });
  await dayButton(page, SATURDAY).and(closing.locator('[data-day]')).click();
  // Les horaires du samedi se présentent, le plus voté pris d'abord (scénario 1).
  const slots = ownerPanel(page).getByRole('radiogroup', { name: `Horaire retenu, ${longDay(SATURDAY)}` });
  // Le calendrier reste en vue une fois les horaires présentés.
  await expect(closing.locator(`[data-day="${FRIDAY}"]`)).toBeVisible();
  await expect(slots.getByRole('radio')).toHaveCount(2);
  await expect(slots.getByRole('radio', { name: /16 h - 18 h, 2 votes/ })).toBeChecked();
  await slots.getByRole('radio', { name: /10 h, 1 vote/ }).check();
  await expect(closing.locator('input[name="retainedDays"]')).toHaveValue(at(SATURDAY, '10:00'));
  await slots.getByRole('radio', { name: /16 h - 18 h/ }).check();
  await ownerPanel(page).getByRole('button', { name: 'Clore le sondage' }).click();

  const banner = page.getByTestId('bandeau-clos');
  await expect(banner).toContainText(`${longDay(SATURDAY)} de 16 h à 18 h`);
  await expect(page.getByTestId('disponibilites').locator('li').first()).toContainText('date retenue');

  // « Mes sondages » et un simple visiteur voient la même heure (scénario 2).
  await page.goto('/mes-sondages');
  await expect(page.getByTestId('mes-sondages')).toContainText('de 16 h à 18 h');
  const visitor = await (await browser.newContext({ baseURL })).newPage();
  await visitor.goto(`/s/${publicId}`);
  await expect(visitor.getByTestId('bandeau-clos')).toContainText('de 16 h à 18 h');
});

/* -------------------------------------------------------------------------- */
/* US5 - Ajuster les horaires d'un sondage déjà partagé                        */
/* -------------------------------------------------------------------------- */

test('donner des horaires à un jour entier déjà voté, puis verrouiller celui qu’un répondant coche', async ({
  page,
  browser,
  baseURL,
}) => {
  const email = await signUp(page, { name: 'Camille' });
  const owner = await db.user.findUniqueOrThrow({ where: { email } });
  // Un sondage de jours entiers ; un visiteur y répond « samedi ».
  const { publicId } = await seedPoll({ ownerId: owner.id, slots: {} });
  const visitorContext = await browser.newContext({ baseURL });
  const visitor = await visitorContext.newPage();
  await visitor.goto(`/s/${publicId}`);
  await visitor.getByLabel('Votre nom ou un pseudo').fill('Léa');
  await dayButton(visitor, SATURDAY).click();
  await visitor.getByRole('button', { name: 'Valider ma réponse' }).click();
  await expect(visitor.getByText('Votre réponse est enregistrée')).toBeVisible();

  // Le créateur ajoute 10 h et 16 h au samedi : une note dit ce que deviennent les votes.
  await page.goto(`/s/${publicId}`);
  const editor = ownerPanel(page).getByTestId('editeur-horaires');
  await expect(editorRow(editor, SATURDAY)).toContainText('La personne disponible ce jour-là comptera pour chaque horaire.');
  await addSlot(editor, SATURDAY, '10');
  await addSlot(editor, SATURDAY, '16', '2 h');
  await expect(ownerPanel(page)).toContainText('2 horaires à ajouter');
  await ownerPanel(page).getByRole('button', { name: 'Enregistrer les horaires' }).click();
  await expect(ownerPanel(page).getByText('Horaires enregistrés.')).toBeVisible();

  // Chez le visiteur, sans recharger : ses deux horaires sont cochés (FR-025).
  await expect(slotList(visitor).getByRole('checkbox', { name: /, 10 h/ })).toBeChecked({ timeout: 5000 });
  await expect(slotList(visitor).getByRole('checkbox', { name: /16 h - 18 h/ })).toBeChecked();
  // En base, son vote est resté un vote de jour entier.
  expect(await storedVotes(publicId, 'Léa')).toEqual([SATURDAY]);
  // Et « Meilleures dates » le compte dans les deux.
  await expect(page.getByTestId('disponibilites').locator('li')).toHaveCount(2);

  // Tant que les votes ne sont qu'hérités, les deux horaires se retirent encore.
  await expect(editorRow(editor, SATURDAY).getByRole('button', { name: /^Retirer/ })).toHaveCount(2);

  // Le visiteur décoche 10 h : son vote devient un vote pour 16 h.
  await slotList(visitor).getByRole('checkbox', { name: /, 10 h/ }).uncheck();
  await visitor.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect.poll(() => storedVotes(publicId, 'Léa')).toEqual([at(SATURDAY, '16:00')]);

  // Chez le créateur, 16 h se verrouille : gris, sa raison dite, plus de retrait (FR-032).
  const locked = editor.locator(`[data-slot-chip="${at(SATURDAY, '16:00')}"]`);
  await expect(locked).toContainText('choisi par 1 répondant', { timeout: 5000 });
  await expect(editorRow(editor, SATURDAY).getByRole('button', { name: /^Retirer/ })).toHaveCount(1);

  // Sa durée, elle, se corrige toujours (FR-036).
  await locked.getByRole('button', { name: /changer la durée/ }).click();
  await editorRow(editor, SATURDAY).getByRole('button', { name: '3 h', exact: true }).click();
  await editorRow(editor, SATURDAY).getByRole('button', { name: 'Enregistrer la durée' }).click();
  // Et 10 h, que plus personne n'a coché, se retire.
  await editorRow(editor, SATURDAY).getByRole('button', { name: /^Retirer 10 h/ }).click();
  await ownerPanel(page).getByRole('button', { name: 'Enregistrer les horaires' }).click();
  await expect(ownerPanel(page).getByText('Horaires enregistrés.')).toBeVisible();
  const slots = await db.pollSlot.findMany({ where: { pollDay: { poll: { publicId } } } });
  expect(slots.map((slot) => [slot.startMinute, slot.durationMinutes])).toEqual([[960, 180]]);
  expect(await storedVotes(publicId, 'Léa')).toEqual([at(SATURDAY, '16:00')]);
});

/* -------------------------------------------------------------------------- */
/* US6 - Reprendre les mêmes horaires sur plusieurs jours                      */
/* -------------------------------------------------------------------------- */

test('appliquer les horaires d’un jour à tous les autres', async ({ page }) => {
  await signUp(page);
  await page.goto('/nouveau');
  await page.getByLabel('Titre du sondage').fill('Tous les soirs');
  const days = [3, 4, 5, 6, 7].map(dayFromToday);
  // Un clic par jour : la série peut passer à la ligne, ou au mois suivant.
  for (const day of days) await dayButton(page, day).click();
  await page.getByText('Préciser des horaires (facultatif)').click();
  const editor = page.getByTestId('editeur-horaires');
  await addSlot(editor, days[0]!, '19', '2 h');
  // Un jour qui a déjà le sien le garde.
  await addSlot(editor, days[2]!, '10');

  await editorRow(editor, days[0]!).getByRole('button', { name: 'Appliquer à tous les jours' }).click();
  await expect(page.getByTestId('horaires-annonce')).toHaveText('19 h - 21 h ajouté à 4 jours.');
  for (const day of days) {
    await expect(editorRow(editor, day).locator('[data-slot-label]').last()).toHaveText('19 h - 21 h');
  }
  await expect(editorRow(editor, days[2]!).locator('[data-slot-label]')).toHaveText(['10 h', '19 h - 21 h']);

  await page.getByRole('button', { name: 'Créer le sondage' }).click();
  await page.waitForURL(/\/s\/[A-Za-z0-9_-]{22}\?cree=1$/);
  expect(await db.pollSlot.count()).toBe(6);
  expect(await db.pollSlot.count({ where: { startMinute: 1140, durationMinutes: 120 } })).toBe(5);
});

/* -------------------------------------------------------------------------- */
/* Accessibilité (FR-029)                                                      */
/* -------------------------------------------------------------------------- */

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function violations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.flatMap((violation) => violation.nodes.map((node) => `${violation.id} : ${node.target.join(' ')}`));
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`les écrans des horaires passent axe, thème ${colorScheme}, et tiennent dans 320 px`, async ({ browser, baseURL }) => {
    const owner = await db.user.create({
      data: { email: `axe-${colorScheme}-${randomBytes(3).toString('hex')}@exemple.test`, displayName: 'Proprio' },
    });
    const eight = Array.from({ length: 8 }, (_, index) => ({ minute: (8 + index) * 60 + 30, duration: 90 }));
    const { publicId } = await seedPoll({ ownerId: owner.id, slots: { [FRIDAY]: [1140], [SATURDAY]: eight } });
    await seedResponse(publicId, 'Alice', [at(SATURDAY, '08:30'), at(FRIDAY, '19:00')]);

    const context = await browser.newContext({ colorScheme, reducedMotion: 'reduce', baseURL });
    await signInAs(context, owner.id, baseURL!);
    const page = await context.newPage();
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

    // La création, éditeur ouvert sur un formulaire en erreur.
    await page.goto('/nouveau');
    await dayButton(page, FRIDAY).click();
    await page.getByText('Préciser des horaires (facultatif)').click();
    await editorRow(page, FRIDAY).getByRole('button', { name: 'Ajouter un horaire' }).click();
    await editorRow(page, FRIDAY).getByLabel('Début').fill('25h');
    await editorRow(page, FRIDAY).getByLabel('Début').press('Enter');
    await expect(editorRow(page, FRIDAY).getByRole('alert')).toBeVisible();
    expect(await violations(page)).toEqual([]);

    // Le sondage, vu par son créateur : liste, volet d'un jour déplié, section « Horaires ».
    await page.goto(`/s/${publicId}`);
    await page.locator('#votre-reponse ~ * [data-day]').first().waitFor();
    await page.getByRole('grid', { name: /^Vos disponibilités/ }).first().locator(`[data-day="${SATURDAY}"]`).click();
    await expect(dayPanel(page, SATURDAY)).toBeVisible();
    expect(await violations(page)).toEqual([]);

    // À 320 px, huit horaires passent à la ligne : rien ne déborde.
    await page.setViewportSize({ width: 320, height: 720 });
    expect(await fits()).toBe(true);
    await page.goto('/nouveau');
    await dayButton(page, FRIDAY).click();
    await page.getByText('Préciser des horaires (facultatif)').click();
    await editorRow(page, FRIDAY).getByRole('button', { name: 'Ajouter un horaire' }).click();
    expect(await fits()).toBe(true);
    await context.close();
  });
}
