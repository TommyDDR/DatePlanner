# Quickstart — valider le choix d'horaires

**Spec** : [spec.md](spec.md) · **Modèle** : [data-model.md](data-model.md) ·
**Contrats** : [pages](contracts/pages.md),
[actions serveur](contracts/server-actions.md), [emails](contracts/emails.md)

## Prérequis

- Base PostgreSQL de développement et `.env` en place (voir `README.md`).
- `npm ci`, puis `npm run db:migrate` : la migration `0006_poll_slots`
  s'applique. Vérifier ensuite qu'un sondage créé **avant** s'affiche et se
  vote comme avant (FR-031).

## Contrôles automatisés

```bash
npm audit --omit=dev
npm run typecheck
npm run lint
npm test            # unitaires + intégration sur vraie base
npm run build
npm run e2e         # bout en bout, direct et accessibilité
npm run e2e:perf    # SC-009 sur un build de production
```

## Couverture attendue par exigence

Les parcours de bout en bout cités ci-dessous dans `e2e/create-poll.spec.ts`,
`respond.spec.ts`, `live-updates.spec.ts`, `manage-poll.spec.ts` et
`accessibility.spec.ts` vivent tous dans **`e2e/time-slots.spec.ts`**, et le
rendu des composants dans `tests/unit/slot-components.test.ts` (research.md,
R18).

| Exigence | Test | Attendu |
|----------|------|---------|
| FR-003, FR-030, FR-033 | `tests/unit/slots.test.ts` | clés lues et écrites ; « 19 h », « 19 h 30 », « 19 h - 22 h », « 22 h - 2 h le lendemain » ; fin = début + durée |
| FR-034, FR-035 | `tests/unit/slots.test.ts` | `parseClock` : « 19 », « 19h », « 19:30 », « 19h30 », « 1930 » compris, « 25h », « 19h75 », « abc » refusés avec leur erreur ; `parseDuration` : « 2h30 », « 150 », « 45 min », bornes 5 et 1440 |
| FR-013, cas limites | `tests/unit/slots.test.ts` | `parisClock`, `isSlotPast` à la minute, été et hiver ; `isRealParisTime` refuse 2 h 30 le jour du passage à l'heure d'été |
| FR-004, FR-006 | `tests/unit/poll-rules.test.ts` | `validateProposedSlots` : doublon de début, neuvième horaire, jour étranger, heure passée, durée hors bornes |
| FR-008, FR-012, FR-014 | `tests/unit/poll-rules.test.ts` | `validateChoices` : clé de jour sur un jour à horaires refusée, proposition absente ou passée refusée, aucune refusée |
| FR-015, FR-025 | `tests/unit/poll-rules.test.ts` | `resolveVotes` : chaque ligne du tableau de [data-model](data-model.md) |
| FR-007 | `tests/unit/slots-draft.test.ts` | ajout, retrait, tri ; appliquer à tous : rien d'écrasé, pas de doublon, durée emportée ; jour retiré : horaires retirés |
| FR-017 à FR-019, FR-021 | `tests/unit/availability.test.ts` | comptage par proposition ; vote de jour entier compté dans chaque horaire ; pastille = meilleur horaire ; égalité : la plus proche d'abord ; sondage sans horaire : résultat identique à l'actuel |
| FR-022 | `tests/unit/poll-state.test.ts` | retenir un jour à horaires sans heure refusé ; deux horaires sans l'option refusés ; annonce quand les propositions changent |
| FR-001, FR-002, FR-005, FR-006 | `tests/integration/create-poll.test.ts` | création avec, sans, et en mêlant horaires ; requête fabriquée invalide refusée en entier |
| FR-008, FR-012 à FR-016 | `tests/integration/responses.test.ts` | votes par horaire écrits et relus ; refus total ; vote passé conservé à la mise à jour ; sondage sans horaire : comportement actuel |
| FR-024, FR-025, FR-032 | `tests/integration/poll-owner.test.ts` | ajout sur un jour entier voté : votants comptés dans chaque horaire, puis dans un horaire ajouté plus tard ; réponse modifiée : plus d'héritage ; retrait refusé si coché, permis si seulement hérité ; dernier horaire retiré : jour entier, votes intacts |
| FR-026, FR-028, FR-036 | `tests/integration/poll-owner.test.ts` | jour à horaire coché irretirable ; non-créateur : introuvable ; durée changée sur un horaire coché, votes intacts |
| story 5, scénario 8 | `tests/integration/poll-owner.test.ts` | vote et retrait concurrents : vote gardé, retrait refusé |
| FR-031, contraintes | `tests/integration/schema-constraints.test.ts` | bornes de `poll_slot`, unicité du début, index partiels, horaire d'un autre jour refusé, horaire coché indélébile hors cascade ; lignes d'avant la migration lues comme des jours entiers |
| FR-023 | `tests/integration/notifications.test.ts` | annonce avec heure et durée, relues au départ ; anciennes charges encore lues ; annulée si les propositions retenues ont changé |
| SC-009 | `tests/integration/performance.test.ts`, `e2e/performance.spec.ts` | 60 jours × 3 horaires × 100 répondants : page complète en moins de 2 s |
| FR-001, FR-002, FR-035, SC-001 à SC-003 | `e2e/create-poll.spec.ts` | l'exemple de la spec créé de bout en bout ; création sans horaire : mêmes gestes qu'avant ; « Fin : … » en direct ; message à côté du champ fautif |
| FR-009 à FR-011, SC-005 | `e2e/respond.spec.ts` | horaires lisibles sans interaction ; jour à un horaire coché d'un geste ; jour à plusieurs : bulle, case, « Tout cocher » ; retour : mêmes propositions cochées |
| FR-018 à FR-020, FR-027, SC-008 | `e2e/live-updates.spec.ts` | second navigateur : votes par horaire à jour en moins de 5 s ; résultats masqués : horaires visibles, votes absents |
| FR-022 à FR-024 | `e2e/manage-poll.spec.ts` | horaire ajouté après partage ; horaire coché verrouillé ; clôture sur « samedi 16 h », bandeau avec l'heure |
| FR-029 | `e2e/accessibility.spec.ts` | éditeur, bulle et liste au clavier seul ; axe sans violation, deux thèmes ; 320 px sans défilement horizontal |

## Vérification manuelle

1. `npm run dev`, « Créer un sondage » : choisir vendredi et samedi, valider
   sans ouvrir « Préciser des horaires » sur un premier sondage : parcours
   identique à aujourd'hui.
2. Second sondage : ouvrir « Préciser des horaires », taper « 19 » au
   vendredi, Entrée ; au samedi « 10 » puis « 16 » avec « 2 h » : la ligne
   « Fin : 18 h » apparaît avant l'ajout. Créer, copier le lien : moins d'une
   minute (SC-002).
3. Fenêtre privée sur le lien : les trois horaires se lisent sans rien
   toucher. Cocher vendredi d'un clic au calendrier ; cliquer samedi : la
   bulle propose 10 h et 16 h - 18 h ; cocher 16 h, valider.
4. Dans la première fenêtre, sans recharger : samedi porte « 1 », « Meilleures
   dates » liste « ven. · 19 h » et « sam. · 16 h - 18 h ».
5. Troisième sondage, en jours entiers : y répondre « samedi » depuis la
   fenêtre privée. Côté créateur, ajouter 10 h et 16 h au samedi : la note
   annonce que la personne comptera pour chaque horaire, et c'est le cas.
   Ajouter 14 h : elle y compte aussi. Retirer les trois horaires : le samedi
   redevient un jour entier, vote intact.
6. Depuis la fenêtre privée, sur un jour devenu à horaires : tout est coché ;
   décocher 10 h, valider ; côté créateur, ajouter 12 h : la personne n'y
   figure pas.
7. Tenter de retirer un horaire coché : il est gris, sans bouton de retrait ;
   changer sa durée reste possible.
8. Saisir « 22 » avec « 4 h » : « Fin : 2 h le lendemain ». Saisir « 25h » :
   message à côté du champ, saisie conservée.
9. Clore en retenant samedi : le choix entre 10 h et 16 h est demandé ; le
   bandeau et l'email (répondant connecté) portent l'heure.
10. Téléphone, 320 px, thème sombre puis clair : éditeur, liste et bulle sans
    défilement horizontal ; tout se fait au doigt.
11. Clavier seul : créer l'exemple et y répondre sans souris.
