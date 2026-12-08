# Implementation Plan: Choix d'horaires

**Branch**: `feat/choix-horaires` | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/003-choix-horaires/spec.md`

## Summary

Permettre au créateur de préciser, jour par jour, des horaires (heure de début,
durée facultative), et aux répondants de voter par horaire. Un jour sans
horaire reste un jour entier : un sondage où personne n'en ajoute se crée, se
remplit et s'affiche comme aujourd'hui.

Approche : une table `poll_slot`, enfant de `poll_day` ; `vote` et
`retained_day` gagnent un horaire facultatif. Un vote sans horaire reste un
vote de jour entier et, si son jour reçoit des horaires, vaut pour chacun
d'eux **à la lecture** : ajouter un horaire n'écrit jamais dans les votes
(FR-025). Navigateur et serveur désignent une proposition par une clé
textuelle (`AAAA-MM-JJ` ou `AAAA-MM-JJTHH:MM`). Toutes les règles - lecture
d'une heure saisie, heure de fin, « passé » à la minute de Paris, votes à
écrire, comptage par proposition - vivent dans des modules purs partagés par
les formulaires et le serveur. Côté interface : un éditeur d'horaires
repliable sous le calendrier de création, réutilisé dans le panneau du
créateur ; à la réponse, une liste « Horaires proposés » toujours visible et
une bulle ancrée au jour du calendrier, rendues par le même composant. Le
direct, « du nouveau » et les emails réutilisent les mécanismes existants.

## Technical Context

**Language/Version**: TypeScript 5.9.3, Node.js 22 LTS

**Primary Dependencies**: Next.js 16.4.6 (App Router, composants serveur, actions serveur), React 19.2.8, Prisma 7.10.0, Zod 4.5.4, Tailwind CSS 4.3.3 — aucune nouvelle dépendance

**Storage**: PostgreSQL 17 ; une migration `0006_poll_slots` (table `poll_slot`, colonnes et contraintes sur `vote` et `retained_day`, écrites à la main comme les précédentes), sans réécriture de données

**Testing**: Vitest 4.1.11 (unitaires, intégration sur vraie base), Playwright 1.63.0 + `@axe-core/playwright` (bout en bout, accessibilité, performance sur build de production)

**Target Platform**: serveur Linux (conteneur LXC 202), navigateurs récents bureau et mobile

**Project Type**: application web unique (Next.js)

**Performance Goals**: sondage de 60 jours × 3 horaires × 100 répondants affiché complet en < 2 s en 4G (SC-009) ; vote répercuté chez les autres en < 5 s (SC-008)

**Constraints**: sondages existants inchangés, sans migration de données (FR-031) ; heures murales de Paris, aucune conversion de fuseau ; tout le parcours au clavier, au doigt, à 320 px, dans les deux thèmes (FR-029) ; le serveur revérifie chaque horaire dans la transaction (FR-006, FR-014)

**Scale/Scope**: au plus 366 jours × 8 horaires par sondage ; 1 table et 2 tables étendues, 2 modules purs nouveaux et 4 étendus, 1 action serveur nouvelle et 4 étendues, 2 composants nouveaux, 3 pages touchées (`/nouveau`, `/s/{publicId}`, `/mes-sondages`), 1 email

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principe | Vérification | Statut |
|----------|--------------|--------|
| I. Sécurité par construction | `changePollSlots` passe par `lockOwnedPoll` (`WHERE owner_id`), répond « introuvable » à tout autre (FR-028). Aucune saisie libre nouvelle n'est stockée : une heure et une durée sont des entiers bornés, lus par une fonction pure puis par un `CHECK`. Les clés de proposition n'exposent aucun identifiant interne. | OK |
| II. Le serveur décide | Heure valide, réelle, non passée, doublon, plafond, proposition du sondage, clé de jour sur un jour à horaires : tout est revérifié dans la transaction, sur l'horloge de Paris lue par le serveur. Retrait d'horaire conditionnel dans l'ordre même, rattrapé par une clé différée ; créateur sous `FOR UPDATE`, réponses sous `FOR SHARE`. Le vote hérité n'est jamais écrit par le créateur. Le flux reste `{ kind, at }` ; résultats masqués au rendu serveur. | OK |
| III. Logique pure, testée | `slots.ts` et `slots-draft.ts` nouveaux ; `poll-rules`, `availability`, `poll-state`, `validation` étendus : aucune règle dans un composant ou une route. Chaque FR a son test ([quickstart](quickstart.md)) ; contraintes testées sur PostgreSQL ; créer, répondre, direct et clore couverts de bout en bout. | OK |
| IV. Données minimales | Aucune donnée personnelle nouvelle : un horaire décrit le sondage, pas une personne. Conservation et politique de confidentialité inchangées ; les horaires partent avec leur sondage (cascade). | OK |
| V. Accessible, en français | Cases à cocher réelles et nommées, bulle au clavier, états dits et pas seulement peints, cibles tactiles, 320 px, contrôle axe dans les deux thèmes ; animations inchangées. Textes en français, identifiants en anglais. | OK |
| VI. Sobriété | Aucune dépendance, aucune brique. Pas de sélecteur d'heure tiers : un champ texte et une fonction pure. Repli par `<details>` natif. Rien hors de la spec : pas de fin saisie, pas de fuseau, pas d'export. | OK |
| Flux de travail | Branche `feat/choix-horaires` créée avant toute modification ; cycle Spec Kit ; décision à consigner dans `docs/decisions/050-choix-horaires.md` ; `PROJET.md` (état, carte du code, invariants, tableau des exigences) mis à jour à la livraison. | OK |

Re-vérification après conception (Phase 1) : inchangée, aucun écart. Deux
points surveillés, sans violation :

- **Deux accès aux horaires à la réponse** (liste et bulle) : chacun répond à
  une exigence distincte (FR-009, FR-011) et ils partagent un composant et un
  état ([research](research.md), R12). Ce n'est pas une fonctionnalité « au
  cas où ».
- **Comportement existant modifié** : à la mise à jour d'une réponse, les
  votes sur des jours passés sont désormais conservés (R4). Voulu par la spec
  pour les horaires, appliqué aux jours par cohérence ; à dire dans la
  décision 050.

## Project Structure

### Documentation (this feature)

```text
specs/003-choix-horaires/
├── plan.md              # Ce fichier
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── pages.md         # Éditeur, réponse, résultats, panneau du créateur
│   ├── server-actions.md# Clés de proposition, actions, erreurs
│   └── emails.md        # Annonce des dates retenues
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
prisma/
├── schema.prisma                       # + PollSlot ; Vote, RetainedDay : id, pollSlotId
└── migrations/0006_poll_slots/         # table, CHECK, index partiels, clés composées différées

src/
├── config/
│   └── limits.ts                       # POLL_LIMITS : maxSlotsPerDay, bornes et choix de durée, slotDaysShown
├── lib/                                # modules PURS
│   ├── slots.ts                        # nouveau : clés, parseClock, parseDuration, fin, formats,
│   │                                   #   parisClock, isSlotPast, isRealParisTime
│   ├── slots-draft.ts                  # nouveau : brouillon de l'éditeur (ajout, retrait, durée, appliquer à tous)
│   ├── poll-rules.ts                   # + validateProposedSlots, validateChoices, resolveVotes ; acceptsResponses par proposition
│   ├── availability.ts                 # synthèse par proposition, pastille du jour, vote hérité
│   ├── poll-state.ts                   # dates retenues en clés de proposition
│   ├── validation.ts                   # schémas : slots, choices, retained, changePollSlots ; messages
│   ├── action-result.ts                # + SLOT_HAS_VOTES
│   └── paris-day.ts                    # inchangé (l'avance sur UTC y est déjà calculée)
├── server/
│   ├── polls/
│   │   ├── create.ts                   # jours et horaires créés ensemble
│   │   ├── edit.ts                     # + changePollSlots
│   │   ├── read.ts                     # PollView : horaires par jour, propositions retenues ; synthèse ; réponse effective
│   │   ├── responses.ts                # écriture par resolveVotes, horloge de Paris
│   │   └── state.ts                    # transition sur des propositions
│   ├── admin/polls.ts                  # dates retenues avec heure
│   └── notifications/retained-day.ts   # charge { choices }, heure et durée relues au départ
├── components/
│   ├── date-picker.tsx                 # + mention de case, jours partiels, rappel d'activation, bulle fournie, votants groupés
│   ├── slot-editor.tsx                 # nouveau : éditeur d'horaires (création et panneau du créateur)
│   ├── slot-choices.tsx                # nouveau : les horaires d'un jour en cases (liste et bulle)
│   └── retained-days.tsx               # propositions retenues, heure comprise
└── app/
    ├── nouveau/
    │   └── poll-form.tsx               # + bloc « Préciser des horaires (facultatif) »
    ├── mes-sondages/page.tsx           # dates retenues avec heure
    └── s/[publicId]/
        ├── page.tsx                    # horloge de Paris, horaires, bandeau clos avec heure
        ├── actions.ts                  # + changePollSlotsAction ; choices, retained
        └── _sections/
            ├── response-form.tsx       # liste « Horaires proposés », bulle, champs choices
            ├── availability-list.tsx   # une ligne par proposition
            └── owner-panel.tsx         # + section « Horaires » ; choix d'un horaire à la clôture

tests/
├── unit/
│   ├── slots.test.ts                   # nouveau
│   ├── slots-draft.test.ts             # nouveau
│   ├── poll-rules.test.ts              # horaires proposés, propositions choisies, resolveVotes
│   ├── availability.test.ts            # par proposition, hérité, non-régression sans horaire
│   ├── poll-state.test.ts              # propositions retenues
│   └── validation.test.ts              # nouveaux schémas
└── integration/
    ├── create-poll.test.ts
    ├── responses.test.ts
    ├── poll-owner.test.ts              # changePollSlots, héritage, concurrence
    ├── schema-constraints.test.ts      # poll_slot, index partiels, clés différées
    ├── notifications.test.ts           # annonce avec heure
    └── performance.test.ts             # 60 × 3 × 100

e2e/
├── create-poll.spec.ts                 # l'exemple de la spec ; création sans horaire inchangée
├── respond.spec.ts                     # un horaire, plusieurs horaires, retour
├── live-updates.spec.ts                # votes par horaire en direct, résultats masqués
├── manage-poll.spec.ts                 # horaires après partage, clôture sur un horaire
├── accessibility.spec.ts               # clavier, axe, 320 px
└── performance.spec.ts                 # SC-009

docs/decisions/050-choix-horaires.md
PROJET.md
```

**Structure Decision**: application Next.js unique existante, organisation
inchangée. Les règles entrent dans `src/lib/` (deux modules nouveaux, quatre
étendus), les écritures dans `src/server/polls/`, l'interface dans deux
composants partagés et les sections existantes de la page d'un sondage.
`DatePicker` reste générique : il ne connaît pas les horaires, seulement des
mentions de case, des jours partiels et une bulle qu'on lui confie.

## Ordre de livraison

Les stories de la spec se livrent dans cet ordre, chacune testable seule ; le
socle les précède toutes.

| Étape | Contenu | Stories |
|-------|---------|---------|
| Socle | migration, `slots.ts`, clés de proposition, limites, lectures (`PollView`, synthèse par proposition) sans changement visible | — |
| 1 | éditeur d'horaires à la création, `createPoll` | US1 (P1) |
| 2 | réponse par horaire : `resolveVotes`, liste, bulle | US2 (P1) |
| 3 | « Meilleures dates » et bulle des votants par horaire, performance | US3 (P2) |
| 4 | dates retenues par proposition, bandeau, « Mes sondages », email | US4 (P3) |
| 5 | `changePollSlots`, section « Horaires » du créateur, vote hérité | US5 (P3) |
| 6 | « Appliquer à tous les jours » | US6 (P4) |

Avant d'écrire du code d'interface ou d'action serveur : lire le guide
correspondant dans `node_modules/next/dist/docs/` (consigne d'`AGENTS.md`,
Next.js 16).

## Complexity Tracking

Aucun écart à la constitution : section sans objet.
