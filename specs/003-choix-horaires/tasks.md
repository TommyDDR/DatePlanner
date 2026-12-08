# Tasks: Choix d'horaires

**Input**: Design documents from `specs/003-choix-horaires/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/pages.md](contracts/pages.md), [contracts/server-actions.md](contracts/server-actions.md), [contracts/emails.md](contracts/emails.md), [quickstart.md](quickstart.md)

**Tests**: inclus. La constitution (principe III) exige au moins un test automatisé par exigence FR-xxx ; la correspondance est dans [quickstart.md](quickstart.md).

**Organization**: tâches groupées par user story, chacune testable seule.

## Format: `[ID] [P?] [Story] Description`

- **[P]** : parallélisable (fichiers différents, aucune dépendance sur une tâche inachevée)
- **[Story]** : user story concernée (US1 à US6)

Vocabulaire (data-model.md) : une **proposition** est un jour entier (clé `AAAA-MM-JJ`) ou un horaire (clé `AAAA-MM-JJTHH:MM`) ; un horaire s'écrit avec sa durée `AAAA-MM-JJTHH:MM/minutes` à la création et à l'édition. Les FR cités sans préfixe sont ceux de `specs/003-choix-horaires/spec.md` ; « 001 FR-xxx » renvoie à `specs/001-date-poll/spec.md`.

---

## Phase 1: Setup

**Purpose**: point de départ vérifié ; projet, dépendances et base existent déjà.

- [X] T001 Vérifier que la branche courante est `feat/choix-horaires` et que `npm run typecheck`, `npm run lint` et `npm test` passent avant toute modification (référence de départ)
- [X] T002 Lire dans `node_modules/next/dist/docs/` les guides des formulaires et actions serveur (`useActionState`, Server Actions) et des composants client de la version installée (consigne d'`AGENTS.md`) ; noter dans `specs/003-choix-horaires/research.md`, sous un titre « R17 — Next.js 16 », tout écart avec l'usage actuel de `src/app/s/[publicId]/actions.ts`, ou « aucun écart »

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: la table des horaires, le module pur des heures, les clés de proposition et les lectures, dont dépendent toutes les stories. Rien de visible ne change : un sondage sans horaire se lit et s'affiche comme avant.

**⚠️ CRITICAL**: aucune story ne commence avant la fin de cette phase.

### Tests (écrits d'abord, doivent échouer)

- [X] T003 [P] Créer `tests/unit/slots.test.ts`, partie clés et formats : `slotKey('2026-12-12', 960)` vaut `'2026-12-12T16:00'` ; `parseChoiceKey` rend `{ day, minute: null }` pour `'2026-12-11'`, `{ day, minute: 960 }` pour `'2026-12-12T16:00'`, `null` pour `'2026-12-12T24:00'`, `'2026-12-12T9:00'`, `'2026-02-30T10:00'` et `'abc'` ; `parseSlotSpec('2026-12-12T16:00/120')` rend `{ day, minute: 960, duration: 120 }`, sans `/minutes` rend `duration: null`, `/4` et `/1441` rendent `null` ; `formatClock(1140)` vaut « 19 h », `formatClock(1170)` « 19 h 30 », `formatClock(545)` « 9 h 05 », `formatClock(0)` « 0 h » ; `formatSlot({ minute: 1140, duration: null })` « 19 h », `{1140, 180}` « 19 h - 22 h », `{1170, 90}` « 19 h 30 - 21 h », `{1320, 240}` « 22 h - 2 h le lendemain », `{0, 1440}` « 0 h - 0 h le lendemain » ; un tableau de clés trié comme du texte est chronologique — FR-003, FR-030, FR-033
- [X] T004 [P] Dans `tests/unit/slots.test.ts`, partie saisie : `parseClock` rend `{ ok: true, value: 1140 }` pour « 19 », « 19h », « 19 h », « 19H », « 19:00 », « 1900 », et `1170` pour « 19:30 », « 19h30 », « 19 h 30 », « 19.30 », « 1930 » ; `570` pour « 930 » et « 9h30 » ; erreur `'invalid_clock'` pour « », « abc », « 19h3x » ; erreur `'clock_out_of_range'` pour « 25h », « 19h75 », « 2460 ». `parseDuration` rend `150` pour « 2h30 », « 2 h 30 », « 150 », « 150 min », `45` pour « 45 min » et « 45 », `120` pour « 2h » et « 2 h » ; erreur `'invalid_duration'` pour « », « abc », « 4 » (moins de 5 minutes), « 25h » et « 1441 » ; `5` et `1440` acceptés — FR-034, FR-035
- [X] T005 [P] Dans `tests/unit/slots.test.ts`, partie horloge : `parisClock(new Date('2026-12-07T14:05:00Z'))` vaut `{ day: '2026-12-07', minute: 905 }` (hiver, UTC+1) ; `parisClock(new Date('2026-07-01T22:30:00Z'))` vaut `{ day: '2026-07-02', minute: 30 }` (été, UTC+2) ; `isSlotPast('2026-12-07', 600, { day: '2026-12-07', minute: 900 })` vrai, avec `minute: 600` vrai (heure atteinte), avec `minute: 599` faux, jour antérieur vrai, jour postérieur faux ; `isRealParisTime('2026-03-29', 150)` faux (2 h 30 le jour du passage à l'heure d'été), `('2026-03-29', 180)` vrai, `('2026-10-25', 150)` vrai (heure qui existe deux fois), un jour ordinaire toujours vrai — FR-013, cas limites
- [X] T006 [P] Dans `tests/unit/availability.test.ts`, ajouter un `describe('par proposition')` : `buildAvailability(rows, slotsByDay)` avec `rows` portant `slot: number | null` ; (a) sans aucun horaire, le résultat par jour est identique à celui d'avant pour les jeux de données déjà présents dans le fichier (non-régression, FR-016) ; (b) deux votes explicites pour samedi 16 h et un pour samedi 10 h : propositions `…T16:00` à 2 et `…T10:00` à 1, pastille du samedi à 2 (meilleur horaire, pas 3) ; (c) un vote de jour entier (`slot: null`) sur un jour qui a 10 h et 16 h compte dans les deux propositions, et aucune proposition de clé de jour n'existe pour ce jour ; (d) `byPopularity` à égalité : jour le plus proche d'abord, puis heure la plus tôt ; (e) les votants d'un jour à horaires sont groupés par horaire, triés par nom ; (f) `mostVotedDays` compare les pastilles de jour — FR-017 à FR-019, FR-025
- [X] T007 [P] Dans `tests/integration/schema-constraints.test.ts`, ajouter un `describe('poll_slot')` (SQL brut via le client de test, comme les cas existants) : `start_minute` à `-1` et `1440` refusés, `0` et `1439` acceptés ; `duration_minutes` à `4` et `1441` refusés, `5`, `1440` et `NULL` acceptés ; deux horaires de même `(poll_day_id, start_minute)` refusés ; un vote dont `poll_slot_id` désigne un horaire d'un AUTRE jour refusé à la validation ; deux votes de jour entier de la même réponse le même jour refusés ; deux votes de la même réponse sur le même horaire refusés ; deux votes de la même réponse sur deux horaires du même jour acceptés ; supprimer un horaire qui porte un vote explicite échoue à la validation de la transaction ; supprimer le sondage emporte jours, horaires et votes ; mêmes cas d'unicité et de clé pour `retained_day` — data-model.md, FR-031

### Implémentation

- [X] T008 Dans `prisma/schema.prisma` : ajouter le modèle `PollSlot` (`@@map("poll_slot")`) avec `id String @id @default(uuid()) @db.Uuid`, `pollDayId @map("poll_day_id") @db.Uuid`, `startMinute Int @map("start_minute") @db.SmallInt` (commentaire `///` : « minutes depuis minuit à Paris, 0 à 1439 (CHECK dans la migration) »), `durationMinutes Int? @map("duration_minutes") @db.SmallInt` (« nul, ou 5 à 1440 »), relation vers `PollDay` en `onDelete: Cascade`, `@@unique([pollDayId, startMinute])`, `@@unique([pollDayId, id])`. Sur `Vote` et `RetainedDay` : ajouter `id String @id @default(uuid()) @db.Uuid`, retirer le `@@id` composé, ajouter `pollSlotId String? @map("poll_slot_id") @db.Uuid` et la relation composée `[pollDayId, pollSlotId] → PollSlot[pollDayId, id]` en `onDelete: NoAction, onUpdate: NoAction` (commentaire : rendue DIFFÉRÉE par la migration, décision 027) ; `PollDay.retained` devient `RetainedDay[]` ; ajouter `PollDay.slots PollSlot[]`
- [X] T009 Créer `prisma/migrations/0006_poll_slots/migration.sql` (généré par `npm run db:migrate -- --create-only --name poll_slots`, puis complété à la main, sur le modèle de `0003_retained_days`) : table `poll_slot` et ses index ; `CHECK ("start_minute" BETWEEN 0 AND 1439)` ; `CHECK ("duration_minutes" IS NULL OR "duration_minutes" BETWEEN 5 AND 1440)` ; `vote` et `retained_day` : colonne `id UUID NOT NULL DEFAULT gen_random_uuid()` devenant clé primaire à la place de la clé composée, colonne `poll_slot_id UUID` nulle ; index uniques partiels `("response_id","poll_day_id") WHERE "poll_slot_id" IS NULL` et `("response_id","poll_slot_id") WHERE "poll_slot_id" IS NOT NULL` sur `vote`, les mêmes avec `"poll_id"` sur `retained_day` ; clés `("poll_day_id","poll_slot_id") REFERENCES "poll_slot"("poll_day_id","id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED` ; garder l'index `vote_poll_day_id_idx` et la clé existante vers `poll_day`. Commentaires SQL en français. Aucune ligne existante modifiée au-delà de l'`id` généré. Appliquer, lancer `npx prisma generate` : fait passer T007
- [X] T010 Dans `src/config/limits.ts`, ajouter à `POLL_LIMITS` : `maxSlotsPerDay: 8`, `slotDurationMin: 5`, `slotDurationMax: 1440`, `durationPresets: [30, 60, 90, 120, 180, 240]`, `slotDaysShown: 7` (« Horaires proposés » : jours montrés d'emblée), chacun avec son commentaire en français citant FR-004, FR-034 ou FR-035
- [X] T011 Créer `src/lib/slots.ts`, module PUR sans horloge implicite (en-tête de commentaire en français, sur le modèle de `src/lib/paris-day.ts`) : types `ChoiceKey`, `SlotKey`, `Slot = { minute: number; duration: number | null }` ; `slotKey`, `parseChoiceKey`, `parseSlotSpec`, `slotSpec` (écriture inverse) ; `parseClock` et `parseDuration` rendant `{ ok: true; value } | { ok: false; error }` avec les erreurs `'invalid_clock'`, `'clock_out_of_range'`, `'invalid_duration'` ; `endOf(slot) → { minute, nextDay } | null` (fin = (début + durée) mod 1440, `nextDay` si début + durée ≥ 1440) ; `formatClock`, `formatSlot`, `formatDuration` (« 30 min », « 1 h », « 1 h 30 ») ; `parisClock(now: Date) → { day, minute }` ; `isSlotPast(day, minute, clock)` ; `isRealParisTime(day, minute)` (s'appuie sur `startOfParisDay` de `src/lib/paris-day.ts`) ; `formatChoiceLong(key, duration)` (« samedi 12 décembre 2026 à 16 h », « … de 16 h à 18 h », « … de 22 h à 2 h le lendemain ») et `formatChoiceShort` (« sam. 12 déc. · 16 h - 18 h »). Bornes lues dans `POLL_LIMITS`. Fait passer T003, T004, T005
- [X] T012 Dans `src/lib/availability.ts` : `VoteRow` gagne `slot: number | null` ; `buildAvailability(rows, slotsByDay: ReadonlyMap<string, readonly number[]>)` rend `{ choices: ChoiceAvailability[]; days: DayAvailability[] }` où `ChoiceAvailability = { key, day, minute: number | null, count, voters }` et `DayAvailability` garde `{ day, count, voters }` et gagne `groups?: Array<{ minute, count, voters }>` pour un jour à horaires ; un vote `slot: null` sur un jour à horaires compte dans chacun de ses horaires (FR-025) ; `count` d'un jour à horaires = maximum de ses propositions (FR-018) ; `byPopularity`, `bestDays` génériques sur `{ key, count }` (clé croissante à égalité) ; `mostVotedDays` inchangée sur les jours. Adapter le commentaire d'en-tête. Fait passer T006 ; les tests existants du fichier passent après adaptation de leurs appels
- [X] T013 Dans `src/server/polls/read.ts` : `PollView` gagne `slots: Record<string, Slot[]>` (par jour, triés par début ; absent ou vide : jour entier) et `retained: ChoiceKey[]` à la place de `retainedDays` (garder `retainedDays: string[]`, les jours distincts de `retained`, pour le calendrier) ; `getPollByPublicId` lit `days.slots` et `days.retained.slot` ; `getPollSynthesis(pollId, slotsByDay)` sélectionne `pollSlot.startMinute` et appelle le nouveau `buildAvailability` ; `OwnResponse` devient `{ pseudonym, choices: ChoiceKey[] }`, les propositions EFFECTIVES de la réponse (un vote de jour entier sur un jour à horaires rend la clé de chacun de ses horaires, FR-025) ; `MyPollRow.retainedDays` devient `retained: Array<{ key: ChoiceKey; duration: number | null }>` (adapter `MY_POLL_ROW` : la relation `retained` est désormais une liste)
- [X] T014 Adapter les appelants pour que tout compile et s'affiche comme avant, sans fonction nouvelle : `src/app/s/[publicId]/page.tsx` (appel de `getPollSynthesis`, `badges` construits depuis `days`, `AvailabilityList` reçoit `choices`), `src/app/s/[publicId]/_sections/availability-list.tsx` (itère sur des `ChoiceAvailability`, libellé par `formatShortDay` pour l'instant), `src/app/s/[publicId]/_sections/response-form.tsx` (`existing.choices`), `src/components/retained-days.tsx`, `src/app/mes-sondages/page.tsx`, `src/app/admin/sondages/page.tsx`, `src/server/admin/polls.ts`, `src/server/polls/state.ts`, `src/server/polls/edit.ts`, `src/server/notifications/retained-day.ts` (relation `retained` devenue liste : `some` / `none` à la place de `isNot: null`). Lancer `npm run typecheck`
- [X] T015 Dans `tests/helpers/factories.ts` : `createPoll` accepte `slots?: Record<string, Array<number | { minute: number; duration?: number }>>` (par jour) et les crée ; `createResponse` accepte `choices?: string[]` (clés de proposition, écrites en votes explicites ou de jour entier selon la clé) en plus de `days` ; `retainDays` accepte des clés de proposition ; ajouter `choicesOf(responseId)` rendant les votes STOCKÉS sous forme de clés. Faire de même dans `e2e/helpers.ts` si un assistant de création y existe
- [X] T016 Lancer `npm run typecheck`, `npm run lint`, `npm test` et `npm run e2e` : tout est vert, aucun test existant n'a changé d'attendu (FR-031, FR-016)

**Checkpoint**: la base accepte des horaires, les lectures les connaissent, l'interface est inchangée.

---

## Phase 3: User Story 1 - Préciser des horaires en créant un sondage (Priority: P1) 🎯 MVP

**Goal**: sur `/nouveau`, le créateur ajoute à chaque jour choisi zéro, un ou plusieurs horaires (début, durée facultative) ; sans y toucher, il crée un sondage de jours entiers avec les gestes d'aujourd'hui.

**Independent Test**: créer un sondage avec vendredi 19 h, samedi 10 h et samedi 16 h, ouvrir son lien dans une fenêtre privée : les trois propositions s'affichent avec leur heure. Créer un autre sondage sans toucher aux horaires : parcours et résultat d'aujourd'hui.

### Tests (écrits d'abord, doivent échouer)

- [X] T017 [P] [US1] Dans `tests/unit/poll-rules.test.ts`, ajouter un `describe('validateProposedSlots')` : `validateProposedSlots(specs, days, clock, existing?)` rend les horaires nouveaux groupés par jour, triés par début ; erreurs nommées : `'invalid_slot'` (spécification mal formée ou jour absent de `days`), `'unreal_time'` (2 h 30 le 2026-03-29), `'past_slot'` (aujourd'hui, heure atteinte), `'duplicate_slot'` (même début deux fois le même jour, dans l'envoi ou avec `existing`, quelle que soit la durée), `'too_many_slots'` (un neuvième horaire sur un jour, existants compris), `'invalid_duration'` ; un envoi vide est valide et rend une liste vide — FR-003, FR-004, FR-006, FR-034
- [X] T018 [P] [US1] Créer `tests/unit/slots-draft.test.ts` : `addSlot(draft, day, slot)` insère trié par début et refuse `'duplicate_slot'` et `'too_many_slots'` ; `removeSlot` ; `setDuration(draft, day, minute, duration | null)` ; `keepDays(draft, days)` retire les horaires des jours qui ne sont plus choisis ; `slotSpecs(draft)` rend les `SlotSpec` triés ; `countSlots(draft)` ; un jour sans horaire n'apparaît pas dans `slotSpecs` — FR-001, FR-004, scénarios US1-4 à US1-6
- [X] T019 [P] [US1] Dans `tests/unit/validation.test.ts` : `createPollSchema` accepte `slots` absent (liste vide) et une liste de `SlotSpec` bien formées, refuse une entrée mal formée avec le message de `invalid_slot`, et refuse plus de `POLL_LIMITS.maxDays * POLL_LIMITS.maxSlotsPerDay` entrées ; `RULE_MESSAGES` porte les messages de `contracts/server-actions.md` pour `invalid_slot`, `unreal_time`, `past_slot`, `duplicate_slot`, `too_many_slots`, `invalid_duration`
- [X] T020 [P] [US1] Dans `tests/integration/create-poll.test.ts`, ajouter un `describe('horaires')` : `createPoll` avec deux jours et `slots: ['J1T19:00', 'J2T10:00', 'J2T16:00/120']` crée 3 lignes `poll_slot` (durée 120 sur la dernière) et `getPollByPublicId` rend `slots` triés ; sans `slots` : aucune ligne `poll_slot` ; un jour avec horaire et un jour sans cohabitent (FR-005) ; un horaire sur un jour hors de `days`, un doublon de début, un neuvième horaire, une durée de 4 minutes, une heure déjà passée aujourd'hui : `VALIDATION` sur le champ `slots`, et AUCUN sondage créé (compter les lignes `poll`) — FR-001, FR-002, FR-005, FR-006, scénario US1-11
- [X] T021 [US1] Dans `e2e/create-poll.spec.ts`, ajouter « l'exemple de la spécification » : après `signUp`, saisir un titre, choisir deux jours à venir au calendrier, ouvrir « Préciser des horaires (facultatif) », sur le premier jour « Ajouter un horaire », taper « 19 » dans « Début », Entrée ; sur le second, « 10 », Entrée, puis « 16 », bouton « 2 h » : la ligne « Fin : 18 h » est visible AVANT l'ajout ; créer ; sur la page du sondage ouverte dans un contexte anonyme, les textes « 19 h », « 10 h » et « 16 h - 18 h » sont visibles sans interaction. Second test : créer un sondage sans ouvrir le bloc, avec exactement les gestes du test de création existant, et vérifier en base qu'il n'a aucun horaire — FR-001, FR-002, FR-009, SC-001, SC-002, scénarios US1-1, US1-2, US1-8
- [X] T022 [US1] Dans `e2e/create-poll.spec.ts`, ajouter « champs explicites » : les libellés « Début » et « Durée (facultatif) » sont visibles ; « 19h30 » puis « 1 h 30 » affiche « Fin : 21 h » ; « 22 » puis « 4 h » affiche « Fin : 2 h le lendemain » ; « 25h » affiche à côté du champ « Une heure va de 0 h à 23 h 59. » et le champ garde « 25h » ; « abc » affiche « Heure non comprise. Écrivez par exemple 19h ou 19h30. » ; ajouter deux fois « 10 » affiche « Ce jour propose déjà 10 h. » ; saisir 16 h puis 10 h : les étiquettes se lisent « 10 h » puis « 16 h » ; décocher le jour au calendrier retire sa ligne — FR-004, FR-033, FR-035, scénarios US1-4 à US1-6, US1-9, US1-10

### Implémentation

- [X] T023 [US1] Dans `src/lib/poll-rules.ts` : ajouter à `RuleError` `'invalid_slot' | 'unreal_time' | 'past_slot' | 'duplicate_slot' | 'too_many_slots' | 'invalid_duration' | 'no_choice'` ; écrire `validateProposedSlots(specs, days: ReadonlySet<Day>, clock, existing?: ReadonlyMap<Day, readonly number[]>)` selon T017, avec son commentaire citant FR-003, FR-004, FR-006. Fait passer T017
- [X] T024 [P] [US1] Créer `src/lib/slots-draft.ts`, module PUR : `SlotsDraft = Readonly<Record<Day, readonly Slot[]>>`, `EMPTY_SLOTS`, et les fonctions de T018. Fait passer T018
- [X] T025 [US1] Dans `src/lib/validation.ts` : `SLOT_SPEC_PATTERN`, `slotSpecsSchema` (liste bornée à `maxDays * maxSlotsPerDay`), champ `slots: slotSpecsSchema.default([])` dans `createPollSchema` ; messages de `RULE_MESSAGES` pour les erreurs nouvelles, mot pour mot ceux de `contracts/server-actions.md` (apostrophes typographiques comme le reste du fichier). Fait passer T019
- [X] T026 [US1] Dans `src/server/polls/create.ts` : `CreatePollInput.slots: readonly string[]` ; `createPoll(ownerId, input, clock)` reçoit l'horloge de Paris (`{ day, minute }`) à la place de `today` ; après `validateProposedDays`, appeler `validateProposedSlots` sur les jours validés et rendre `VALIDATION` sur `slots` au moindre refus ; créer jours et horaires dans le même `prisma.poll.create` (`days: { create: [{ day, slots: { create: [...] } }] }`). Dans `src/app/nouveau/actions.ts` : lire `slots` en liste (`readForm(form, ['days', 'slots'])`) et passer `parisClock(new Date())`. Fait passer T020
- [X] T027 [US1] Créer `src/components/slot-editor.tsx` (`'use client'`), l'éditeur d'horaires de `contracts/pages.md` : props `days: readonly Day[]`, `value: SlotsDraft`, `onChange`, `clock`, et (pour US5) `locked?: Readonly<Record<SlotKey, string>>`, `notes?: Readonly<Record<Day, string>>`. Une ligne par jour : jour en forme courte, étiquettes d'horaires triées (`formatSlot`), « Journée entière » sans horaire, bouton « Ajouter un horaire » (désactivé à 8, avec « Un jour propose au plus 8 horaires. »). Le formulaire d'un horaire s'ouvre dans la ligne : champ texte « Début » (`<label>` visible, `inputMode="numeric"`, aide « Par exemple 19h ou 19h30 »), groupe « Durée (facultatif) » de boutons `aria-pressed` issus de `POLL_LIMITS.durationPresets` plus « Autre » ouvrant un champ « Durée », ligne « Fin : … » en `aria-live="polite"` recalculée par `endOf`, boutons « Ajouter » et « Fermer » ; Entrée ajoute, Échap ferme et rend le focus à « Ajouter un horaire » ; après un ajout le formulaire reste ouvert, vidé, focus sur « Début » ; erreurs de `parseClock`, `parseDuration`, `isRealParisTime`, `isSlotPast` et du brouillon affichées à côté du champ fautif, reliées par `aria-describedby`, saisie conservée, avec les messages du tableau de `contracts/pages.md`. Activer une étiquette rouvre le formulaire, début figé, pour changer la durée ; à côté, un bouton de retrait nommé « Retirer {heure} du {jour long} ». Mention « Heures de Paris » une fois. Cibles tactiles ≥ 44 px, retour à la ligne à 320 px, jetons de couleur existants — FR-001, FR-003, FR-029, FR-030, FR-033, FR-035
- [X] T028 [US1] Dans `src/app/nouveau/poll-form.tsx` : état `slots` (`SlotsDraft`), resserré par `keepDays` à chaque changement de `marks` ; sous le calendrier « Jours proposés », un `<details>` fermé par défaut dont le `<summary>` est « Préciser des horaires (facultatif) » suivi du nombre d'horaires saisis s'il y en a ; dedans, « Choisissez d'abord vos jours dans le calendrier. » sans jour, sinon `<SlotEditor>` ; un champ caché `slots` par `SlotSpec` ; `FieldError` pour le champ `slots` ; après un refus du serveur, rouvrir le bloc et restaurer les horaires depuis `state.values`. La page `src/app/nouveau/page.tsx` passe l'horloge de Paris au formulaire. Fait passer T021, T022
- [X] T029 [US1] Dans `src/app/s/[publicId]/_sections/response-form.tsx` (et `page.tsx` qui lui passe `slots` et l'horloge) : sous le calendrier, en consultation comme en réponse, rendre la liste « Horaires proposés » en LECTURE seule pour l'instant : une ligne par jour à horaires (jour en forme courte, puis chaque horaire par `formatSlot`), mention « Heures de Paris », `data-testid="horaires-proposes"` ; rien n'est rendu pour un sondage sans horaire — FR-009, FR-030 (rend vérifiable le test indépendant de US1 ; US2 la rend interactive)

**Checkpoint**: US1 livrable seule : un sondage à horaires se crée et se lit ; on n'y répond pas encore par horaire.

---

## Phase 4: User Story 2 - Répondre en choisissant ses horaires (Priority: P1)

**Goal**: le répondant coche des propositions ; un jour à un horaire se coche d'un geste, un jour à plusieurs présente ses horaires sur place ; il retrouve ses choix à son retour.

**Independent Test**: sur le sondage de l'exemple, sans compte, saisir un pseudo, cocher vendredi 19 h et samedi 16 h, valider : la réponse porte ces deux propositions, pas samedi 10 h.

### Tests (écrits d'abord, doivent échouer)

- [X] T030 [P] [US2] Dans `tests/unit/poll-rules.test.ts`, ajouter `describe('validateChoices')` : `validateChoices(keys, structure, clock)` où `structure` donne par jour ses horaires (vide : jour entier) ; accepte une clé de jour sur un jour entier à venir et une clé d'horaire existant à venir ; `'invalid_day'` ou `'invalid_slot'` pour une clé mal formée ; `'not_proposed'` pour un jour absent, un horaire absent, une clé de jour sur un jour à horaires, une clé d'horaire sur un jour entier ; `'past_day'` / `'past_slot'` ; `'no_choice'` sans clé ; doublons fondus ; résultat trié. Et `acceptsResponses(status, structure, clock)` : vrai si ouvert et une proposition au moins non passée ; faux quand le seul jour est aujourd'hui et que tous ses horaires sont passés — FR-008, FR-012 à FR-014
- [X] T031 [P] [US2] Dans `tests/unit/poll-rules.test.ts`, ajouter `describe('resolveVotes')`, un test par ligne du tableau « Écriture d'une réponse » de `data-model.md` : jour entier à venir coché / décoché ; jour entier passé déjà voté : conservé ; jour à horaires sans vote : explicites = cochés ; explicites existants dont un passé : cochés + le passé ; vote de jour entier hérité et TOUS les horaires cochables envoyés : jour entier conservé ; hérité et une partie seulement : explicites = cochés + horaires passés du jour ; jour à horaires tous passés : votes conservés. Le résultat est une liste de `{ day, minute: number | null }` — FR-015, FR-025, research.md R3 et R4
- [X] T032 [P] [US2] Dans `tests/integration/responses.test.ts`, ajouter `describe('horaires')` : `submitResponse` avec `['J1T19:00', 'J2T16:00']` écrit deux votes explicites (`choicesOf`) et `getOwnResponse` les rend ; un second envoi `['J2T10:00']` les remplace ; clé de jour sur un jour à horaires, horaire inconnu, horaire passé (horloge passée en paramètre), liste vide : `VALIDATION` sur `choices` et les votes existants sont INTACTS ; un vote sur un horaire devenu passé est conservé lors d'une mise à jour qui ne le renvoie pas ; sondage sans horaire : les tests existants du fichier passent en remplaçant seulement le nom du paramètre ; `respondents` vaut 1 pour une réponse à trois horaires (FR-021) — FR-008, FR-012 à FR-016, FR-021, scénarios US2-5, US2-6, US2-7
- [X] T033 [US2] Dans `e2e/respond.spec.ts`, ajouter « répondre à un sondage à horaires » (sondage de l'exemple créé par `db`) : sans rien toucher, « 19 h », « 10 h », « 16 h » sont visibles dans `horaires-proposes` ; cliquer le vendredi au calendrier (`dayButton`) le coche d'un geste et coche sa case dans la liste ; cliquer le samedi ouvre une bulle nommée par le jour avec deux cases et « Tout cocher » ; cocher 16 h : le samedi est annoncé « 1 horaire sur 2 choisi » ; valider avec un pseudo ; en base, la réponse porte vendredi 19 h et samedi 16 h ; recharger : les deux sont cochés ; « Tout cocher » puis valider : trois votes — FR-009 à FR-011, FR-015, SC-005, scénarios US2-1 à US2-3, US2-5
- [X] T034 [US2] Dans `e2e/respond.spec.ts`, ajouter « au clavier et au doigt » : au clavier seul, atteindre le samedi, Entrée ouvre la bulle, Espace coche un horaire, Échap ferme et rend le focus au jour, puis valider ; avec `finger(page)` à 390 px de large, cocher un horaire par une tape dans la liste « Horaires proposés » sans ouvrir de bulle ; un sondage sans horaire ne rend ni liste ni bulle et son parcours existant passe inchangé — FR-016, FR-029, scénarios US2-4, US2-8

### Implémentation

- [X] T035 [US2] Dans `src/lib/poll-rules.ts` : `validateChoices` et `resolveVotes` (types `PollStructure = ReadonlyMap<Day, readonly number[]>`, `StoredVote = { day: Day; minute: number | null }`), `acceptsResponses` par proposition avec l'horloge ; garder `validateResponseDays` tant qu'un appelant existe, puis la retirer ; commentaires citant FR-008, FR-012 à FR-015, FR-025. Fait passer T030, T031
- [X] T036 [US2] Dans `src/lib/validation.ts` : `CHOICE_KEY_PATTERN`, `choicesSchema` (liste bornée), `submitResponseSchema.choices` à la place de `days` ; messages `no_choice` (« Choisissez au moins un jour ou un horaire. ») et `not_proposed` (« Un des jours ou horaires choisis ne fait plus partie du sondage. »)
- [X] T037 [US2] Dans `src/server/polls/responses.ts` : `submitResponse(publicId, respondent, choices, pseudonym, clock)` ; `writeResponse` lit jours et horaires du sondage sous le verrou partagé, valide par `validateChoices` (`VALIDATION` sur `choices`), lit les votes existants de la réponse, calcule `resolveVotes`, supprime les seuls votes à remplacer et crée les nouveaux (`pollSlotId` renseigné pour un horaire) ; mettre à jour le commentaire d'en-tête. Dans `src/app/s/[publicId]/actions.ts` : `readForm(form, ['choices'])`, `parisClock(new Date())`. Fait passer T032
- [X] T038 [P] [US2] Créer `src/components/slot-choices.tsx` (`'use client'`) : les horaires d'UN jour en cases à cocher réelles ; props `day`, `slots`, `checked: ReadonlySet<number>`, `onToggle(minute)`, `onToggleAll()`, `clock`, `counts?: Readonly<Record<number, number>>`, `readOnly?` ; chaque case nommée « {jour long}, {horaire}[, N votes] » ; « Tout cocher » / « Tout décocher » dès deux horaires cochables ; un horaire passé est barré, désactivé, dit « passé », et « choisi, passé » s'il est coché ; cibles ≥ 44 px, retour à la ligne à 320 px — FR-011, FR-013, FR-029
- [X] T039 [US2] Dans `src/components/date-picker.tsx`, ajouter des props facultatives, sans effet quand elles sont absentes : `cellNotes?: Readonly<Record<Day, { text: string; label: string }>>` (courte mention sous le numéro, `label` lu par les lecteurs d'écran), `partial?: readonly Day[]` (jour marqué en partie : aplat atténué et état dit), `onDayActivate?: (day: Day, anchor: HTMLElement) => boolean` (appelée au clic, à la tape, à Entrée et à Espace AVANT le cycle des marques ; `true` : le calendrier ne change pas la marque), `dayPanel?: { day: Day; label: string; content: React.ReactNode; onClose: () => void } | null` (bulle ancrée au jour, placée comme la bulle des votants, `role="group"` nommé, fermée par Échap ou un clic dehors, focus rendu au jour). Les gestes de groupe (glissé, colonne, semaine) restent des changements de marques rendus par `onChange`. Documenter chaque prop comme les existantes — FR-010, FR-011
- [X] T040 [US2] Dans `src/app/s/[publicId]/_sections/response-form.tsx`, `AnswerForm` : état `chosen: ReadonlySet<ChoiceKey>` initialisé depuis `existing.choices` (propositions encore cochables) ; les marques du calendrier en sont DÉRIVÉES (jour marqué si une de ses propositions est cochée, `partial` si pas toutes) ; `onChange` du calendrier : un jour qui passe à marqué coche toutes ses propositions cochables, un jour démarqué les décoche toutes (gestes de groupe et jour entier) ; `onDayActivate` : jour entier ou à un horaire → laisser faire (`false`), jour à plusieurs horaires → ouvrir `dayPanel` avec `<SlotChoices>` (`true`) ; `cellNotes` : « 19 h » pour un horaire, « 3 hor. » / « 3 horaires » sinon ; retirer `name: 'days'` de l'état du calendrier et rendre un champ caché `choices` par proposition cochée ; la liste « Horaires proposés » de T029 devient interactive avec `<SlotChoices>` par jour à venir, les `POLL_LIMITS.slotDaysShown` premiers montrés, les suivants dans un `<details>` « Voir les N autres jours » ; texte d'aide « Cochez les jours et les horaires qui vous conviennent. » ; `FieldError` sur `choices` ; la `key` de `AnswerForm` suit `existing.choices`. `ReadOnly` rend la liste avec `readOnly`. Fait passer T033, T034
- [X] T041 [US2] Dans `src/app/s/[publicId]/page.tsx` : calculer `clock = parisClock(new Date())`, `accepting` par le nouveau `acceptsResponses`, passer `slots`, `clock` et les comptes par horaire (vides si `resultsVisible` est faux) à `ResponseForm` ; ajuster le texte « Tous les jours proposés sont passés » en « Toutes les propositions sont passées : ce sondage n’accepte plus de réponse. » quand le sondage a un horaire — FR-013, FR-020

**Checkpoint**: US1 + US2 : le parcours minimal créer → répondre par horaire fonctionne de bout en bout.

---

## Phase 5: User Story 3 - Voir quel horaire rassemble le plus de monde (Priority: P2)

**Goal**: votes et votants se lisent par horaire, dans la bulle du calendrier et dans « Meilleures dates », en direct, résultats masqués respectés.

**Independent Test**: sur le sondage de l'exemple, deux réponses pour samedi 16 h et une pour samedi 10 h : « Meilleures dates » place samedi 16 h en tête avec 2 votes et ses deux noms, et le samedi du calendrier porte « 2 ».

### Tests (écrits d'abord, doivent échouer)

- [X] T042 [P] [US3] Dans `e2e/live-updates.spec.ts`, ajouter « votes par horaire » : sondage de l'exemple avec deux réponses pour samedi 16 h et une pour samedi 10 h (par `db`) ; `disponibilites` liste d'abord « sam. … · 16 h » avec 2 et deux noms, puis « sam. … · 10 h » avec 1 ; la pastille du samedi vaut « 2 » ; au survol du samedi, la bulle liste les votants sous « 16 h » et sous « 10 h » ; un second contexte vote pour 10 h : l'observateur voit « 10 h » passer à 2 en moins de 5 s sans recharger — FR-017 à FR-020, SC-008, scénarios US3-1 à US3-5
- [X] T043 [P] [US3] Dans `e2e/respond.spec.ts`, ajouter « résultats masqués, horaires visibles » : sondage à horaires `resultsBeforeVote: false` avec des votes ; un visiteur qui n'a pas répondu voit les horaires dans `horaires-proposes`, aucun nombre de votes sur les cases, aucune pastille, et `resultats-masques` ; le HTML reçu ne contient le nom d'aucun votant — FR-020, scénario US3-6
- [X] T044 [P] [US3] Dans `tests/integration/performance.test.ts` et `e2e/performance.spec.ts`, ajouter le cas 60 jours × 3 horaires × 100 répondants cochant tous les horaires (18 000 votes) avec le même seuil que le cas existant (page complète en moins de 2 s) — SC-009

### Implémentation

- [X] T045 [US3] Dans `src/app/s/[publicId]/page.tsx` : borner côté serveur les votants envoyés au navigateur, par jour et par horaire, aux `POLL_LIMITS.votersShown` premiers plus le nombre des autres (`votersSummary`) ; construire `badges` avec `count` (pastille du jour) et `groups` ; n'envoyer ni `badges`, ni comptes par horaire, ni propositions quand `resultsVisible` est faux — research.md R14, FR-020. Fait passer T044
- [X] T046 [US3] Dans `src/components/date-picker.tsx` : `DayBadge` gagne `groups?: ReadonlyArray<{ label: string; count: number; voters: readonly Voter[]; others: number }>` ; la bulle des votants d'un jour qui a des `groups` les rend en sections titrées par l'horaire et son nombre, « et N autres » par section ; le libellé accessible du jour dit le meilleur nombre et le nombre d'horaires ; sans `groups`, rendu inchangé — FR-018, scénario US3-3
- [X] T047 [US3] Dans `src/app/s/[publicId]/_sections/availability-list.tsx` : une ligne par proposition, libellée par `formatChoiceShort` (durée lue dans `slots`), forme longue par `formatChoiceLong` pour les lecteurs d'écran ; `key` React = clé de proposition ; « date retenue » comparée aux propositions retenues ; le résumé du repli dit « Voir les N autres propositions » quand le sondage a au moins un horaire, « autres dates » sinon ; mettre à jour le commentaire d'en-tête — FR-019, scénarios US3-1, US3-4, US3-7
- [X] T048 [US3] Dans `src/components/slot-choices.tsx` et `response-form.tsx` : afficher sur chaque case d'horaire son nombre de votes quand les comptes sont fournis. Fait passer T042, T043

**Checkpoint**: US1 à US3 : on décide sur l'horaire le plus choisi.

---

## Phase 6: User Story 4 - Retenir un horaire à la clôture (Priority: P3)

**Goal**: la date retenue est une proposition, affichée et annoncée avec son heure.

**Independent Test**: clore le sondage de l'exemple en retenant samedi 16 h : la page annonce « samedi … à 16 h », l'email aux répondants connectés aussi.

### Tests (écrits d'abord, doivent échouer)

- [X] T049 [P] [US4] Dans `tests/unit/poll-state.test.ts`, adapter et étendre : `PollState.retained` et `PollFrame.propositions` portent des clés de proposition ; retenir la clé de jour d'un jour à horaires rend `NOT_A_PROPOSITION` ; deux horaires du même jour sans `multiple` rendent `SINGLE_RETAINED_DAY`, avec `multiple` sont acceptés et triés ; `announce` est non nul quand les propositions changent (10 h → 16 h le même jour) et nul quand elles sont identiques — FR-022
- [X] T050 [P] [US4] Dans `tests/integration/poll-owner.test.ts`, ajouter `describe('date retenue horaire')` : `closePoll(owner, publicId, ['J2T16:00'])` écrit une ligne `retained_day` avec `poll_slot_id` ; `getPollByPublicId` rend `retained: ['J2T16:00']` et `retainedDays: ['J2']` ; `closePoll` avec `['J2']` (jour à horaires) : `VALIDATION` sur `retained` ; `listOwnerPolls` rend la proposition retenue avec sa durée ; rouvrir efface ; `setPollOptions` refuse de retirer « Plusieurs dates retenues » tant que deux horaires du même jour sont retenus — FR-022, FR-023, scénarios US4-1, US4-4
- [X] T051 [P] [US4] Dans `tests/integration/notifications.test.ts` : l'annonce d'un sondage clos sur `J2T16:00` (durée 120) a pour objet « Date retenue pour « {titre} » : {jour long} à 16 h » et contient « de 16 h à 18 h » et « (heure de Paris) » ; changer la durée en base avant le départ change le texte envoyé ; une entrée en file à l'ancienne charge `{ days: ['J1'] }` ou `{ day: 'J1' }` sur un jour entier retenu part encore ; l'annonce est annulée si la proposition retenue a changé — FR-023, contracts/emails.md
- [X] T052 [US4] Dans `e2e/manage-poll.spec.ts`, ajouter « clore sur un horaire » : le créateur ouvre « Clore », choisit le samedi au calendrier : ses deux horaires apparaissent en boutons radio avec leurs votes, le plus voté présélectionné ; choisir 16 h, clore ; le bandeau `bandeau-clos` contient « à 16 h » ; « Mes sondages » montre la date retenue avec « 16 h » ; un visiteur anonyme voit le même bandeau — FR-022, FR-023, scénarios US4-1 à US4-3

### Implémentation

- [X] T053 [US4] Dans `src/lib/poll-state.ts` : `PollState.retained: readonly ChoiceKey[]`, transitions `{ kind: 'close'; retained? }` et `{ kind: 'setRetained'; retained }`, `PollFrame.propositions: ReadonlySet<ChoiceKey>`, erreur `NOT_A_PROPOSITION` à la place de `NOT_A_POLL_DAY` ; schéma du commentaire d'en-tête mis à jour. Fait passer T049
- [X] T054 [US4] Dans `src/lib/validation.ts` : `closePollSchema` et `setRetainedDaysSchema` portent `retained: choicesSchema` à la place de `retainedDays`. Dans `src/server/polls/state.ts` : construire `propositions` depuis jours et horaires (un jour à horaires n'y met que ses horaires), écrire `retainedDay` avec `pollSlotId`, messages « Choisissez parmi les propositions du sondage. » et « Ce sondage ne retient qu’une date. » sur le champ `retained`. Dans `src/app/s/[publicId]/actions.ts` : `arrays: ['retained']`. Dans `src/server/polls/edit.ts` : `changePollDays` refuse toujours de retirer un jour retenu, que la date retenue soit le jour ou un de ses horaires. Fait passer T050
- [X] T055 [US4] Dans `src/server/notifications/retained-day.ts` : charge `{ choices: ChoiceKey[] }` ; `announcedDays` devient `announcedChoices` et lit aussi `{ days }` et `{ day }` ; le composeur relit les propositions retenues et leurs durées, annule si elles diffèrent de l'annonce, écrit objet et phrases par `formatChoiceLong`, ajoute « (heure de Paris) » une fois si une date porte une heure. Fait passer T051
- [X] T056 [US4] Dans `src/app/s/[publicId]/_sections/owner-panel.tsx`, `RetainedDaysPicker` : état `chosen` en clés de proposition ; le calendrier choisit des JOURS ; pour chaque jour choisi qui a plusieurs horaires, un groupe sous le calendrier, nommé par le jour, de boutons radio (ou de cases si `multiple`) par horaire avec son nombre de votes, le plus voté présélectionné ; un jour à un horaire retient cet horaire sans question ; « Les plus choisis » propose des propositions (`formatChoiceShort`) ; `retainedSummary` par `formatChoiceLong` / `formatChoiceShort` ; un champ caché `retained` par proposition (retirer `name="retainedDays"` du calendrier)
- [X] T057 [P] [US4] Afficher l'heure partout où une date retenue paraît : bandeau « Sondage clos » de `src/app/s/[publicId]/page.tsx` (`formatChoiceLong`), `src/components/retained-days.tsx` (prop `retained: Array<{ key; duration }>`, `formatChoiceShort`), `src/app/mes-sondages/page.tsx`, `src/app/admin/sondages/page.tsx` et `src/server/admin/polls.ts`. Fait passer T052

**Checkpoint**: US1 à US4 : la décision finale garde l'heure.

---

## Phase 7: User Story 5 - Ajuster les horaires d'un sondage déjà partagé (Priority: P3)

**Goal**: après le partage, le créateur ajoute des horaires (y compris à un jour entier déjà voté, dont les votes valent alors pour chaque horaire), corrige une durée, retire un horaire que personne n'a coché lui-même.

**Independent Test**: sur un sondage où samedi 16 h a un vote et samedi 10 h aucun : retirer 10 h réussit, retirer 16 h est refusé, ajouter 14 h réussit et 14 h devient cochable pour tous.

### Tests (écrits d'abord, doivent échouer)

- [X] T058 [P] [US5] Dans `tests/integration/poll-owner.test.ts`, ajouter `describe('changePollSlots')` : ajout de 14 h à un samedi qui a 10 h et 16 h, réponses intactes ; retrait de 10 h sans vote réussi ; retrait de 16 h coché : `SLOT_HAS_VOTES` avec `slot: 'J2T16:00'` et RIEN n'est écrit du même envoi (tout ou rien) ; changement de durée sur 16 h coché réussi, votes intacts ; durée retirée par une spécification sans `/minutes` ; doublon de début, neuvième horaire, heure passée, durée hors bornes : `VALIDATION` sur `slots` ; jour ou horaire étranger au sondage : `NOT_FOUND` ; un autre compte que le créateur : `NOT_FOUND` et rien d'écrit ; ajout sur un jour retenu « entier » et retrait d'un horaire retenu : `VALIDATION` ; `changePollDays` refuse (`DAY_HAS_VOTES`) de retirer un jour dont un horaire est coché — FR-024, FR-026, FR-028, FR-032, FR-036, scénarios US5-1, US5-2
- [X] T059 [P] [US5] Dans `tests/integration/poll-owner.test.ts`, ajouter `describe('vote hérité du jour entier')` : Alice et Bob votent samedi en jour entier ; `changePollSlots` ajoute 10 h et 16 h : aucun vote n'est écrit ni supprimé (`choicesOf` rend toujours la clé de jour), `getPollSynthesis` compte Alice et Bob dans 10 h et dans 16 h, `getOwnResponse` d'Alice rend les deux clés d'horaire ; ajouter 14 h : ils y comptent aussi ; Alice renvoie 14 h et 16 h : ses votes deviennent explicites sur ces deux horaires, elle ne compte plus pour 10 h ; ajouter 12 h : Bob y compte, pas Alice ; Bob renvoie TOUS les horaires cochables : son vote reste de jour entier ; retirer un horaire qui ne porte que des votes hérités réussit ; retirer tous les horaires d'un jour où seul Bob vote : le jour redevient entier, le vote de Bob intact ; `respondents` vaut 2 tout du long — FR-021, FR-024, FR-025, FR-032, scénarios US5-3 à US5-7
- [X] T060 [P] [US5] Dans `tests/integration/poll-owner.test.ts`, ajouter « vote et retrait concurrents » sur le modèle du test de concurrence existant pour les jours : lancer en parallèle `submitResponse` sur un horaire et `changePollSlots` qui le retire, plusieurs fois ; dans tous les cas le vote existe à la fin OU la réponse a été refusée avec `not_proposed`, jamais un vote orphelin ni un vote effacé ; et quand le vote existe, l'horaire existe — scénario US5-8, constitution II
- [X] T061 [P] [US5] Dans `tests/integration/poll-news.test.ts` : après `changePollSlotsAction` (ou `changePollSlots` suivi de `recordActivity` comme le fait l'action), un répondant connecté voit `news: true` dans `listRespondedPolls`, pas le créateur — FR-027, scénario US5-9
- [X] T062 [US5] Dans `e2e/manage-poll.spec.ts`, ajouter « horaires après le partage » : sur un sondage en jours entiers où un visiteur a voté samedi, le créateur ouvre la section « Horaires », lit la note « La personne disponible ce jour-là comptera pour chaque horaire. », ajoute 10 h et 16 h, « Enregistrer les horaires » ; le visiteur, sans recharger, voit ses deux horaires cochés en moins de 5 s ; le créateur voit 16 h et 10 h retirables (votes hérités seulement) ; le visiteur décoche 10 h et valide ; chez le créateur, 16 h passe au gris avec « choisi par 1 répondant », sans bouton de retrait, mais sa durée se change ; retirer 10 h réussit — FR-024, FR-025, FR-027, FR-032, FR-036

### Implémentation

- [X] T063 [US5] Dans `src/lib/action-result.ts` : erreur `{ code: 'SLOT_HAS_VOTES'; slot: string }` et son message dans `errorMessage` (« {jour long} à {heure} vient d’être choisi par un répondant : cet horaire ne peut plus être retiré. », par `formatChoiceLong`). Dans `src/lib/validation.ts` : `changePollSlotsSchema = { publicId, add: slotSpecsSchema, remove: choicesSchema, durations: slotSpecsSchema }`
- [X] T064 [US5] Dans `src/server/polls/edit.ts`, écrire `changePollSlots(ownerId, publicId, change: { add; remove; durations }, clock)` sur le modèle de `changePollDays` : transaction, `lockOwnedPoll`, lecture des jours avec horaires et dates retenues ; `NOT_FOUND` pour un jour ou un horaire étranger ; `VALIDATION` pour un ajout sur un jour retenu sans horaire et pour le retrait d'un horaire retenu ; `validateProposedSlots` sur `add` avec les horaires gardés (existants moins `remove`) ; retraits par `DELETE FROM "poll_slot" WHERE "id" = … AND NOT EXISTS (SELECT 1 FROM "vote" WHERE "poll_slot_id" = …)`, `Refusal` portant `SLOT_HAS_VOTES` si zéro ligne ; durées par `updateMany` bornées par `parseSlotSpec` ; créations par `createMany` ; violation de clé différée à la validation rendue en `SLOT_HAS_VOTES`. Aucune écriture dans `vote`. Commentaire d'en-tête citant FR-024, FR-025, FR-032, FR-036. Fait passer T058, T059, T060
- [X] T065 [US5] Dans `src/app/s/[publicId]/actions.ts` : `changePollSlotsAction` par `ownerAction(form, changePollSlotsSchema, …, 'poll', { arrays: ['add', 'remove', 'durations'] })` ; comme pour `DAY_HAS_VOTES`, relire la page sur `SLOT_HAS_VOTES`. Fait passer T061
- [X] T066 [US5] Dans `src/app/s/[publicId]/page.tsx` et `src/server/polls/read.ts` : pour le SEUL créateur, calculer par horaire le nombre de votes explicites (verrou) et par jour entier voté le nombre de votants (note), et les passer à `OwnerPanel` avec `slots` et `clock`
- [X] T067 [US5] Dans `src/app/s/[publicId]/_sections/owner-panel.tsx`, ajouter sous « Jours proposés » la section « Horaires » : `<SlotEditor>` sur les jours enregistrés et à venir, initialisé depuis `slots` ; `locked` pour un horaire coché (« choisi par N répondant(s) ») ou retenu (« date retenue ») : gris, sans retrait, durée modifiable ; `notes` pour un jour entier voté (« La personne disponible ce jour-là comptera pour chaque horaire. » / « Les N personnes disponibles… ») ; phrase « Enregistrez les jours pour leur donner des horaires. » quand le brouillon des jours contient des ajouts ; le formulaire calcule l'écart avec l'enregistré (fonction pure `slotChanges(saved, draft)` à ajouter à `src/lib/slots-draft.ts`, testée dans `tests/unit/slots-draft.test.ts`) et envoie `add`, `remove`, `durations` par « Enregistrer les horaires » ; message de `SLOT_HAS_VOTES` affiché, brouillon recalé sur la page relue. Fait passer T062

**Checkpoint**: US1 à US5 : un sondage partagé se corrige sans perdre un vote.

---

## Phase 8: User Story 6 - Reprendre les mêmes horaires sur plusieurs jours (Priority: P4)

**Goal**: les horaires d'un jour s'appliquent d'un geste à tous les autres jours.

**Independent Test**: choisir cinq jours, ajouter 19 h au premier, « Appliquer à tous les jours » : les cinq portent 19 h.

### Tests (écrits d'abord, doivent échouer)

- [X] T068 [P] [US6] Dans `tests/unit/slots-draft.test.ts`, ajouter `describe('applyToAll')` : `applyToAll(draft, sourceDay, days, clock)` copie les horaires du jour source, durée comprise, sur chaque autre jour ; un jour cible qui a déjà 10 h et reçoit 19 h porte 10 h et 19 h ; un horaire de même début déjà présent garde SA durée ; un jour cible à 8 horaires n'en reçoit pas un neuvième et figure dans `skipped` ; un horaire déjà passé sur un jour cible (aujourd'hui) n'est pas copié ; le résultat dit combien de jours ont reçu au moins un horaire — FR-007, scénarios US6-1, US6-2
- [X] T069 [US6] Dans `e2e/create-poll.spec.ts`, ajouter « appliquer à tous les jours » : cinq jours choisis, 19 h avec « 2 h » ajouté au premier, bouton « Appliquer à tous les jours » de sa ligne : les cinq lignes portent « 19 h - 21 h » et l'annonce « 19 h - 21 h ajouté à 4 jours » est visible ; créer : 5 horaires en base. Dans `e2e/manage-poll.spec.ts` : sur un sondage partagé, le geste atteint aussi un jour entier déjà voté, dont le votant compte ensuite pour l'horaire — FR-007, scénarios US6-1, US6-3

### Implémentation

- [X] T070 [US6] Dans `src/lib/slots-draft.ts` : `applyToAll` selon T068. Fait passer T068
- [X] T071 [US6] Dans `src/components/slot-editor.tsx` : bouton « Appliquer à tous les jours » sur la ligne d'un jour qui a au moins un horaire, quand il y a d'autres jours ; résultat annoncé dans une région polie (« {horaires} ajouté(s) à N jours », et « N jours en ont déjà 8 » s'il y a des `skipped`). Fait passer T069

**Checkpoint**: les six stories fonctionnent.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [X] T072 [P] Dans `e2e/accessibility.spec.ts` : le contrôle axe dans les deux thèmes couvre `/nouveau` avec l'éditeur ouvert et un formulaire d'horaire en erreur, une page de sondage à horaires avec la bulle d'un jour ouverte, et le panneau du créateur avec la section « Horaires » ; à 320 px de large, aucune de ces vues n'a de défilement horizontal (`scrollWidth <= clientWidth`) avec un jour à 8 horaires — FR-029
- [X] T073 [P] Dans `e2e/respond.spec.ts`, ajouter « horaire passé » : sondage dont le jour même porte un horaire à 0 h 01 et un à 23 h 58 (créés par `db`), ignoré si le test tourne entre 23 h 58 et 0 h 02 à Paris ; le premier est barré, non cochable, le second cochable ; une requête fabriquée (`page.request` ou action serveur appelée avec la clé de l'horaire passé) est refusée — FR-013, FR-014, SC-006, scénario US2-9
- [X] T074 [P] Créer `docs/decisions/050-choix-horaires.md` (sections « Décision » et « Pourquoi », format de `docs/decisions/049-meilleures-dates-repliees.md`) : horaires par jour sans mode de sondage ; début seul comme identité, durée informative, fin calculée ; clé de proposition ; vote de jour entier hérité à la lecture et devenu explicite à la première modification du jour ; pastille = meilleur horaire ; retrait permis sur votes hérités ; votes sur propositions passées conservés à la mise à jour (changement de comportement pour les jours) ; champ texte tolérant plutôt que sélecteur natif ; liste et bulle sur un même composant. Section « Limite connue » : fin murale un jour de changement d'heure ; horaires seulement sur les jours enregistrés
- [X] T075 [P] Mettre à jour `PROJET.md` : « État » (fonctionnalité 003, décision 050) ; carte du code (`lib/slots.ts`, `lib/slots-draft.ts`, `components/slot-editor.tsx`, `components/slot-choices.tsx`, `changePollSlots`) ; invariants : « un vote sans horaire sur un jour à horaires vaut pour chacun, à la lecture ; ajouter un horaire n'écrit jamais dans `vote` », « un horaire coché ou retenu ne se retire pas : `NOT EXISTS` dans l'ordre et clé différée », « heures murales de Paris, comparées sans instant » ; tableau « Fonctionnalité 003 » des FR-001 à FR-036 avec leurs tests, d'après `specs/003-choix-horaires/quickstart.md`
- [X] T076 [P] Mettre à jour les contrats de référence de la fonctionnalité 001 pour qu'ils restent vrais : `specs/001-date-poll/contracts/server-actions.md` (renvoi vers `specs/003-choix-horaires/contracts/server-actions.md` pour `createPoll`, `changePollSlots`, `closePoll`, `setRetainedDays`, `submitResponse`, erreur `SLOT_HAS_VOTES`) et `specs/001-date-poll/contracts/pages.md`, `emails.md` (renvois équivalents) ; dans `specs/001-date-poll/spec.md`, hypothèse « Jours entiers » : ajouter « sauf horaires précisés par le créateur (spécification 003) »
- [X] T077 Vérifier `src/app/confidentialite/page.tsx` et `tests/unit/privacy-policy.test.ts` : aucune donnée personnelle nouvelle, aucun texte à changer ; si la politique énumère ce que contient un sondage, y ajouter « horaires proposés »
- [ ] T078 Dérouler [quickstart.md](quickstart.md) : `npm audit --omit=dev` (0 faille), `npm run typecheck`, `npm run lint` (0 erreur, 0 avertissement), `npm test`, `npm run build` (0 avertissement), `npm run e2e`, `npm run e2e:perf` ; puis la vérification manuelle (étapes 1 à 11), dont le parcours au clavier seul et à 320 px ; sur une copie de la base de production restaurée par `scripts/restore.sh`, appliquer la migration et vérifier qu'un sondage existant s'affiche et se vote comme avant (FR-031, SC-010)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)** : immédiat.
- **Foundational (Phase 2)** : après Setup ; bloque toutes les stories.
- **US1 (Phase 3)** : après Phase 2.
- **US2 (Phase 4)** : après Phase 2 ; ses tests créent leurs sondages par `db` et ne dépendent pas de l'éditeur de US1, mais T040 rend interactive la liste posée par T029.
- **US3 (Phase 5)** : après US2 (il faut des votes par horaire à l'écran).
- **US4 (Phase 6)** : après Phase 2 ; indépendante de US3, T057 touche `page.tsx` comme T041 et T045 : à enchaîner.
- **US5 (Phase 7)** : après US1 (réutilise `SlotEditor`) et US2 (`resolveVotes`).
- **US6 (Phase 8)** : après US1 ; son cas « sondage partagé » après US5.
- **Polish (Phase 9)** : après les stories livrées ; T078 en dernier.

### Within Each Phase

- Les tests d'une phase sont écrits d'abord et doivent échouer avant l'implémentation qui les fait passer.
- Phase 2 : T008 → T009 (schéma, puis migration) ; T010 → T011 ; T012 → T013 → T014 → T015 → T016.
- US1 : T023 et T025 → T026 ; T024 → T027 → T028 ; T029 après T014.
- US2 : T035 → T036 → T037 ; T038 et T039 → T040 → T041.
- US4 : T053 → T054 → T055 ; T056 après T054 ; T057 en dernier.
- US5 : T063 → T064 → T065 → T066 → T067.
- Tâches sur un même fichier : séquentielles (`poll-rules.test.ts` : T017, T030, T031 ; `poll-owner.test.ts` : T050, T058, T059, T060 ; `respond.spec.ts` : T033, T034, T043, T073 ; `date-picker.tsx` : T039, T046 ; `page.tsx` : T014, T041, T045, T057, T066).

### Parallel Opportunities

- Phase 2 : T003 à T007 (fichiers de test distincts, sauf T003 à T005 dans le même fichier : une seule personne) ; T010 en parallèle de T008.
- US1 : T017 à T020 ; puis T024 en parallèle de T023/T025.
- US2 : T030 à T032 ; T038 en parallèle de T035 à T037.
- US3 : T042, T043, T044.
- US4 : T049, T050, T051 ; T057 en parallèle de T056.
- US5 : T058 à T061 (T058 à T060 dans le même fichier : une seule personne).
- US4 et US6 peuvent avancer en parallèle de US3 une fois US2 livrée.
- Polish : T072 à T076.

---

## Parallel Example: Foundational

```text
Task: "T003–T005 tests/unit/slots.test.ts — clés, formats, saisie, horloge de Paris"
Task: "T006 tests/unit/availability.test.ts — synthèse par proposition, vote hérité"
Task: "T007 tests/integration/schema-constraints.test.ts — poll_slot, index partiels, clés différées"
```

## Parallel Example: User Story 1

```text
Task: "T017 tests/unit/poll-rules.test.ts — validateProposedSlots"
Task: "T018 tests/unit/slots-draft.test.ts — brouillon de l'éditeur"
Task: "T019 tests/unit/validation.test.ts — schéma slots, messages"
Task: "T020 tests/integration/create-poll.test.ts — création avec horaires"
```

## Parallel Example: User Story 2

```text
Task: "T030+T031 tests/unit/poll-rules.test.ts — validateChoices, resolveVotes"
Task: "T032 tests/integration/responses.test.ts — votes par horaire"
Task: "T038 src/components/slot-choices.tsx — cases d'un jour"
```

---

## Implementation Strategy

### MVP First (User Stories 1 et 2)

US1 seule ne suffit pas : un horaire proposé auquel on ne peut pas répondre n'a pas de valeur (la spec donne P1 aux deux).

1. Phases 1 et 2 : socle, sans changement visible, tests existants verts.
2. Phase 3 (US1) : créer un sondage à horaires. **STOP and VALIDATE** : test indépendant US1.
3. Phase 4 (US2) : y répondre. **STOP and VALIDATE** : test indépendant US2.
4. Livrable : un sondage à horaires se crée et se remplit ; les résultats se lisent déjà par proposition dans « Meilleures dates » (T014), sans le détail par horaire dans la bulle.

Ne pas déployer entre US1 et US2 : sans US2, le formulaire de réponse ne connaît que les jours, et un sondage à horaires n'enregistrerait que des votes de jour entier.

### Incremental Delivery

1. Socle → US1 → US2 : MVP (une pull request, ou deux fusionnées ensemble).
2. US3 : résultats par horaire, performance.
3. US4 : date retenue avec heure, email.
4. US5 : modifier après le partage, vote hérité.
5. US6 : appliquer à tous les jours.
6. Polish : accessibilité, décision 050, `PROJET.md`, contrôles complets.

---

## Notes

- Aucune dépendance nouvelle ; une migration (`0006_poll_slots`), sans réécriture de données.
- Le flux `/api/s/[publicId]/flux` ne change pas : il ne transporte toujours que `{ kind, at }`.
- Commentaires et textes en français, identifiants en anglais (constitution V) ; apostrophes typographiques dans les textes d'interface, comme le code existant.
- Toute règle va dans `src/lib/` (pur, testé), jamais dans un composant ni une route (constitution III).
- Commit après chaque phase ; livraison par pull request vers `main`.

---

## Notes d'exécution (2026-12-08)

Écarts avec la lettre des tâches, détaillés dans [research.md](research.md), R18 :

- **Champs de formulaire** : `days` (réponse) et `retainedDays` (clôture) gardent leur nom et portent des propositions ; les tâches qui nomment `choices` et `retained` (T019, T036, T040, T054, T056) sont faites sous ces noms.
- **Parcours de bout en bout** : T021, T022, T033, T034, T042, T043, T052, T062, T069, T072 et T073 vivent dans `e2e/time-slots.spec.ts` ; le rendu des composants (T027, T038, T046, T047) est aussi tenu par `tests/unit/slot-components.test.ts`.
- **Volet d'un jour** (T039, T040) : déplié sous la grille, dans le calendrier, plutôt qu'en bulle ancrée à la case.
- **T014, T035** : `validateResponseDays` et `acceptsResponses` restent, à côté de `validateChoices` et `acceptsChoices`.
- **T045** : la synthèse est devenue une requête SQL à plat (`getPollSynthesis`), mesurée à 9 000 votes.
- **T069** : « appliquer à tous les jours » est joué de bout en bout à la création ; sur un sondage partagé, le vote hérité qu'il produit est tenu par les tests d'intégration de `changePollSlots`, pas par un parcours.
- **T078, reste à faire** : la vérification manuelle du quickstart (étapes 1 à 11, dont le lecteur d'écran), `npm audit --omit=dev`, et la migration rejouée sur une copie restaurée de la production. La migration `0006_poll_slots` a été rejouée ici sur une base à l'ancien schéma portant des votes et une date retenue : lignes conservées, identifiants donnés, unicité tenue.
