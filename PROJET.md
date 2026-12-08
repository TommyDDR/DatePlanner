# DatePlanner - état du projet

Fiche de reprise : où en est le projet, où vit chaque chose, ce qu'il ne faut
pas casser. L'installation et l'exploitation sont dans `README.md`, les mises à
jour dans `deploy.md`, les décisions dans `docs/decisions/`, la spécification
dans `specs/001-date-poll/`.

---

## 1. État

- **Fonctionnalité 001, sondages de dates** : les sept user stories sont
  livrées (création, réponse avec ou sans compte, synthèse en direct, connexion
  Google, gestion par le créateur, page d'accueil, thèmes), avec la page
  compte, les pages légales, la conservation automatique, les fichiers
  d'exploitation et la documentation.
- **Fonctionnalité 002, compteur de participants** (décision 047) : la page
  d'un sondage affiche sous son titre le nombre de réponses, pour tout
  visiteur, à jour en direct (`specs/002-compteur-participants/`).
- **Résultats avant le vote** (décision 048, FR-049) : option du sondage,
  activée par défaut ; désactivée, qui n'a pas encore répondu ne voit pas les
  votes des autres tant que le sondage accepte des réponses.
- **Meilleures dates** (décision 049) : la liste sous le calendrier montre
  les cinq jours les plus votés, les autres repliés.
- **Fonctionnalité 003, choix d'horaires** (décision 050) : le créateur
  précise des horaires jour par jour (début, durée facultative, fin déduite),
  à la création comme après le partage ; on vote par horaire, la synthèse et
  la date retenue se lisent par proposition (`specs/003-choix-horaires/`). Un
  jour sans horaire reste un jour entier : les sondages d'avant ne changent
  pas.
- **Administration** (décision 042) : compte déclaré dans `ADMIN_EMAILS`,
  menu « Administration », liste des utilisateurs avec suppression d'un compte
  et de ses sondages, liste complète des sondages paginée, triée et filtrée.
- **Mise en production** (30 septembre 2026) : VM 102 créée et
  provisionnée, CNAME OVH, route Traefik et certificat Let's Encrypt, unités
  systemd installées, service en ligne sur `https://dateplanner.laserit.fr`,
  sauvegarde nocturne éprouvée une fois. Restent : le client OAuth Google et
  le mot de passe d'application Gmail dans `/opt/dateplanner/.env`, la
  copie des sauvegardes hors du conteneur.
- **Supervision** (décision 044) : Alloy sur le CT 202 pousse mesures, file
  d'envoi et journal vers la supervision de l'hyperviseur, versionnée dans
  le dépôt de laserit.fr ; chaque erreur serveur écrit une ligne
  `server_error` au journal (`src/instrumentation.ts`). Installation :
  `deploy/supervision/README.md`.
- **Nom de domaine** (décision 045) : le service passe sur
  `https://dateplanner.fr` ; `www.dateplanner.fr` et
  `dateplanner.laserit.fr` y sont renvoyés par Traefik.
- **Restauration éprouvée** : le 6 octobre 2026, au passage en conteneur
  LXC (décision 043). `scripts/restore.sh` a rejoué la dernière sauvegarde
  de la VM 102 sur la base vierge du conteneur 202 : 7 sondages,
  3 migrations, `/api/sante` à 200 par Traefik.
- **Sauvegardes du 1er au 6 octobre 2026 manquées** : `backup.sh` sourçait le
  `.env`, où le mot de passe Gmail non quoté lançait une commande. Corrigé
  (`scripts/lib/env-file.sh`), et `/api/sante` signale désormais une
  sauvegarde en retard.

---

## 2. Contrôles avant toute fusion

```bash
npm audit --omit=dev
npm run typecheck
npm run lint
npm test          # Vitest : unitaires + intégration contre dateplanner_test
npm run build
npm run e2e       # Playwright + axe
npm run e2e:perf  # SC-005 sur un build de production
```

L'intégration continue (`.github/workflows/ci.yml`) les rejoue sur chaque
poussée, contre un PostgreSQL 17 en service.

---

## 3. Carte du code

```
src/
  proxy.ts                 nonce et CSP par requête, 404 des liens mal formés, cookie de session prolongé
  instrumentation.ts       une ligne `server_error` au journal par erreur que Next capte
  config/                  valeurs déclarées UNE fois
    identity.ts            nom, domaine ; éditeur et hébergeur lus dans .env
    admin.ts               comptes administrateurs : ADMIN_EMAILS lu dans .env, adresse prouvée exigée
    limits.ts              seaux anti-flood, session, appareil, flux, bornes d'un sondage, résumé, file
    retention.ts           durées de conservation (lues par la maintenance ET la politique)
  lib/                     modules PURS, sans base ni horloge implicite
    poll-rules.ts          jours et horaires valides, propositions acceptables, votes à écrire (`resolveVotes`)
    poll-state.ts          clore, rouvrir, propositions retenues
    availability.ts        synthèse : votes et votants par proposition et par jour
    slots.ts               horaires : clés de proposition, saisie d'une heure et d'une durée, fin, horloge de Paris
    slots-draft.ts         brouillon de l'éditeur d'horaires, écart avec l'enregistré, « appliquer à tous »
    text.ts                pluriels, énumérations, libellé du compteur de participants
    digest.ts              contenu du résumé au créateur
    date-picker.ts         grille, plages, semaines, clavier du calendrier
    paris-day.ts           jours `AAAA-MM-JJ`, « aujourd'hui » à Paris, minuit à Paris
    admin-query.ts         recherche, filtres, tri et page des listes de l'administration, lus dans l'adresse
    validation.ts          schémas Zod des formulaires
    csp.ts, https-redirect.ts, safe-redirect.ts, signed-link.ts, theme.ts, …
  server/
    db/client.ts           Prisma (adaptateur pg)
    auth/                  sessions, mots de passe, service de connexion, Google, appareil, compte
    polls/                 création, lecture, réponses, édition (jours, horaires : `changePollSlots`), états,
                           verrou du créateur
    admin/                 accès (`AdminUser`), comptes (liste, suppression), tous les sondages
    events/bus.ts          LISTEN/NOTIFY vers les flux SSE
    notifications/         file d'envoi, transport, composeurs (réinitialisation, résumé, dates retenues, inactivité)
    ratelimit/             fenêtres glissantes en base
    maintenance/           passage de maintenance et conservation
  app/                     pages et routes (contracts/pages.md, contracts/http-api.md)
    s/[publicId]/          page d'un sondage, ses actions, ses sections (compteur, réponse, synthèse, créateur)
    admin/                 écrans « Utilisateurs » et « Tous les sondages », suppression d'un compte
    api/                   flux, maintenance, santé, retour Google, désactivation du résumé
  components/              calendrier, éditeur d'horaires (`slot-editor`), cases d'un jour (`slot-choices`),
                           thème, formulaires, démonstration de l'accueil
prisma/                    schéma et migration (contraintes écrites à la main)
tests/unit, tests/integration, e2e/
deploy/, scripts/          unités systemd, Traefik, journald, snapshots ; sauvegarde et restauration ;
                           publication et déploiement d'une version (`npm run release`, `npm run deploy`)
deploy/supervision/        Alloy du CT 202 et sa requête de file d'envoi (la supervision vit dans laserit.fr)
```

---

## 4. Invariants à ne pas casser

Sécurité (constitution I) :

- Le contrôle d'accès est DANS la requête : chaque écriture du créateur porte
  `WHERE owner_id = :session` ; celle d'un répondant, `user_id = :session`
  connecté, `device_token_hash = :hash(cookie)` sans session. Zéro ligne
  touchée répond « introuvable », jamais « interdit ».
- Toute saisie est échappée au point de sortie : React dans les pages,
  `escapeHtml` dans la branche HTML des emails. Le seul HTML brut du code est
  le script du thème, une constante (`tests/unit/csp-source.test.ts`).
- CSP à nonce, sans `'unsafe-inline'` pour les scripts ; HTTPS imposé en
  production ; cookies `HttpOnly`, `Secure` en production.
- Jetons de session, d'appareil et de réinitialisation : seule leur empreinte
  SHA-256 est en base.
- Google ne rattache un compte que sur une adresse vérifiée, et le reconnaît
  ensuite par `googleId`. Rattacher un compte jamais prouvé efface son mot de
  passe et ferme ses sessions.
- Aucun secret versionné (`tests/unit/repository-hygiene.test.ts`).
- L'administration n'existe que pour une adresse déclarée dans `ADMIN_EMAILS`
  ET prouvée ; chaque page et chaque action la vérifie (`getAdminUser`),
  jamais une mise en page commune. Pour tout autre visiteur : introuvable.

Le serveur décide (constitution II) :

- Jours proposés, jours passés, sondage clos, compte exigé, retrait d'un jour
  voté : l'interface masque, le serveur refuse, dans la transaction.
- Réponses sous `SELECT … FOR SHARE` du sondage, opérations du créateur sous
  `FOR UPDATE` : une clôture ou un retrait de jour ne croise jamais un vote.
- Les clés `vote → poll_day` et « date retenue → jour » sont différées
  (`docs/decisions/027-cles-etrangeres-differees.md`) : un jour voté ou
  retenu ne disparaît pas seul, un sondage ou un compte supprimé emporte tout.
  Une date retenue tient aussi à l'état clos du sondage, par une clé vers
  `poll(id, status)` (`docs/decisions/039-plusieurs-dates-retenues.md`).
- Le flux en direct ne transporte que `{ kind, at }` : la page se relit
  avec ses propres contrôles d'accès.
- Le compteur de participants de la page d'un sondage (`PollView.respondents`),
  « Mes sondages » et l'administration comptent la même chose : les lignes
  `response` du sondage (`_count.responses`). Le compteur suit le direct par
  la relecture de page, jamais par une donnée ajoutée au flux.
- Les résultats masqués avant le vote (`seesResults`, décision 048) le sont au
  rendu serveur : la synthèse ne part pas vers qui n'a pas à la voir.
- Un vote sans horaire (`vote.poll_slot_id` nul) est un vote de jour entier ;
  si son jour a des horaires, il VAUT pour chacun, à la lecture
  (`buildAvailability`, `getOwnResponse`, décision 050). Ajouter, corriger ou
  retirer un horaire n'écrit JAMAIS dans `vote`.
- Un horaire coché par un répondant, ou retenu, ne se retire pas :
  `NOT EXISTS` dans l'ordre de suppression, puis les clés différées de `vote`
  et `retained_day` vers `poll_slot(poll_day_id, id)`. L'unicité d'un vote et
  d'une date retenue tient à deux index partiels écrits à la main dans
  `0006_poll_slots` : Prisma ne les voit pas, ne pas les « réparer ».
- Les heures sont des heures murales de Paris (`parisClock`), comparées en
  couples (jour, minute), jamais en instants. Un horaire est passé à son heure
  de début ; un jour entier, à la fin de son jour. À la mise à jour d'une
  réponse, un vote sur une proposition passée est conservé (`resolveVotes`).
- Les champs `days` (réponse) et `retainedDays` (clôture) portent des clés de
  PROPOSITION : `AAAA-MM-JJ`, ou `AAAA-MM-JJTHH:MM`. Un jour à horaires n'a pas
  de clé de jour : le serveur la refuse.
- Dans un `<fieldset>` en colonne, un bloc ajouté APRÈS le calendrier le fait
  s'effondrer dans Chromium (requête de conteneur) : les horaires à départager
  d'une date retenue sont rendus hors du `<fieldset>`
  (`RetainedDaysPicker`, `e2e/time-slots.spec.ts`).

Données (constitution IV) :

- Les durées de conservation vivent dans `src/config/retention.ts`, lues par
  la maintenance ET par la politique de confidentialité ; un test confronte le
  texte rendu à ces valeurs.
- Un compte n'est supprimé pour inactivité que 30 jours après l'ENVOI de son
  avertissement (`docs/decisions/029-avertissement-a-l-envoi.md`).
- Un email n'est jamais envoyé dans une transaction métier : mis en file,
  composé au départ, retenté.
- Une sauvegarde qui n'aboutit plus se voit : `scripts/backup.sh` consigne
  chaque réussite dans `backup_run` (`scripts/lib/backup-recorded.sql`, en
  UTC), et `/api/sante` ajoute `"backup": "late"` au-delà de
  `BACKUP.lateAfterHours`. C'est l'absence qui se lit : script en erreur,
  timer arrêté, disque plein. Un test rejoue la requête du script dans un
  autre fuseau que UTC.
- Ce qui part vers la supervision est annoncé, et rien d'autre : le journal
  des SEULES unités `dateplanner*`, sélectionnées deux fois (`matches` et une
  règle `keep`, `deploy/supervision/dateplanner.alloy`), gardé
  `SUPERVISION_RETENTION.logsDays` jours comme journald ; l'état de la file
  d'envoi lu sous un rôle `alloy` qui n'a droit qu'à `status`, `send_after`
  et `created_at` d'`email_outbox`. La ligne `server_error` dit la route et
  sa nature, jamais le message ni l'adresse demandée, qui porte le lien d'un
  sondage. La requête compare les dates de Prisma (UTC, sans fuseau) à
  `now() AT TIME ZONE 'UTC'` ; `tests/integration/supervision-queries.test.ts`
  la rejoue dans le fuseau de Paris, `tests/unit/supervision.test.ts` tient
  le reste.
- Les scripts d'exploitation LISENT le `.env` (`load_env_file`,
  `scripts/lib/env-file.sh`) comme systemd le lit, ils ne le sourcent pas :
  un mot de passe à espaces y a lancé une commande, et la sauvegarde s'est
  arrêtée six nuits de suite pendant que le site tournait.

Apparence :

- Les jetons de laserit.fr restent identiques (`tests/unit/design-tokens.test.ts`) ;
  ceux propres à DatePlanner (`--color-text-subtle`, `--color-danger`) portent
  le contraste exigé par axe dans les deux thèmes.

---

## 5. Versions épinglées

`save-exact=true` : chaque version est exacte, identique à laserit.fr quand la
dépendance y existe.

| Dépendance | Version | | Dépendance de développement | Version |
|---|---|---|---|---|
| next | 16.4.6 | | typescript | 5.9.3 |
| react, react-dom | 19.2.8 | | eslint | 9.39.5 |
| @prisma/client, @prisma/adapter-pg | 7.10.0 | | eslint-config-next | 16.4.6 |
| pg | 8.23.0 | | prisma | 7.10.0 |
| zod | 4.5.4 | | tailwindcss, @tailwindcss/postcss | 4.3.3 |
| @node-rs/argon2 | 2.2.0 | | vitest | 4.1.11 |
| nodemailer | 10.0.12 | | @playwright/test | 1.63.0 |
| | | | @axe-core/playwright | 4.13.0 |

TypeScript reste en 5.9 tant que `typescript-eslint` ne suit pas la 7.

---

## 6. Exigences et tests

Chaque exigence de `specs/001-date-poll/spec.md` et le fichier qui la vérifie.

| FR | Objet | Tests |
|---|---|---|
| FR-001 | compte local | `tests/integration/auth-service.test.ts` |
| FR-002 | règle du mot de passe | `tests/unit/password-rules.test.ts` |
| FR-003 | connexion Google, rattachement | `tests/integration/google-login.test.ts`, `tests/unit/google-token.test.ts`, `tests/integration/google-routes.test.ts` |
| FR-004 | réinitialisation | `tests/integration/password-reset.test.ts` |
| FR-005 | échecs indifférenciés, freinage | `tests/integration/auth-service.test.ts`, `tests/integration/ratelimit.test.ts` |
| FR-006 | suppression du compte | `tests/integration/account.test.ts` |
| FR-007 | création réservée aux comptes | `tests/integration/create-poll.test.ts`, `e2e/create-poll.spec.ts` |
| FR-008 | titre, description, au moins un jour | `tests/unit/poll-rules.test.ts`, `tests/unit/validation.test.ts`, `tests/integration/create-poll.test.ts` |
| FR-009 | calendrier de laserit.fr | `tests/unit/date-picker.test.ts`, `e2e/create-poll.spec.ts` |
| FR-010 | pas de jour passé à la création | `tests/unit/poll-rules.test.ts`, `tests/integration/create-poll.test.ts`, `e2e/create-poll.spec.ts` |
| FR-011 | au plus 366 jours | `tests/unit/poll-rules.test.ts`, `tests/integration/create-poll.test.ts`, `tests/integration/poll-owner.test.ts` |
| FR-012 | lien impossible à deviner, copie | `tests/integration/create-poll.test.ts`, `e2e/create-poll.spec.ts` |
| FR-013 | consulter et répondre par le lien | `tests/integration/responses.test.ts`, `e2e/respond.spec.ts` |
| FR-014 | compte ou pseudo | `tests/integration/responses.test.ts`, `e2e/respond.spec.ts` |
| FR-015 | seuls les jours proposés à venir | `tests/unit/poll-rules.test.ts`, `e2e/respond.spec.ts` |
| FR-016 | refus serveur d'un jour illégitime | `tests/integration/responses.test.ts` |
| FR-017 | au moins un jour | `tests/unit/poll-rules.test.ts`, `tests/integration/responses.test.ts` |
| FR-018 | une réponse par compte ou appareil | `tests/integration/responses.test.ts`, `tests/integration/schema-constraints.test.ts` |
| FR-019 | modifier, retirer sa réponse | `tests/integration/responses.test.ts`, `e2e/respond.spec.ts` |
| FR-020 | pastilles de votes | `tests/unit/availability.test.ts`, `e2e/live-updates.spec.ts` |
| FR-021 | votants au survol et au focus | `tests/unit/availability.test.ts`, `e2e/live-updates.spec.ts` |
| FR-022 | synthèse visible par tous | `e2e/live-updates.spec.ts`, `e2e/respond.spec.ts` |
| FR-023 | direct sans rechargement | `tests/integration/live-stream.test.ts`, `tests/integration/bus.test.ts`, `e2e/live-updates.spec.ts` |
| FR-024 | liste « Mes sondages » | `tests/integration/poll-owner.test.ts` |
| FR-025 | droits du seul créateur | `tests/integration/poll-owner.test.ts`, `e2e/manage-poll.spec.ts` |
| FR-026 | clore, rouvrir, dates retenues | `tests/unit/poll-state.test.ts`, `tests/integration/poll-owner.test.ts`, `e2e/manage-poll.spec.ts` |
| FR-027 | ajouter des jours, retirer un jour sans vote | `tests/integration/poll-owner.test.ts`, `tests/integration/schema-constraints.test.ts` |
| FR-028 | refus = introuvable | `tests/integration/poll-owner.test.ts`, `e2e/manage-poll.spec.ts` |
| FR-029 | deux thèmes, système puis choix | `e2e/theme.spec.ts`, `tests/unit/theme.test.ts` |
| FR-030 | pas de flash | `e2e/theme.spec.ts` |
| FR-031 | identité de laserit.fr | `tests/unit/design-tokens.test.ts`, `e2e/theme.spec.ts` |
| FR-032 | accueil : démonstration, étapes, appel | `e2e/landing.spec.ts` |
| FR-033 | réduire les animations | `e2e/landing.spec.ts`, `e2e/accessibility.spec.ts` |
| FR-034 | téléphone et clavier | `e2e/accessibility.spec.ts`, `e2e/landing.spec.ts`, `e2e/live-updates.spec.ts` |
| FR-035 | HTTPS seul | `tests/unit/https-redirect.test.ts`, `tests/integration/security.test.ts`, `tests/unit/csp-source.test.ts` |
| FR-036 | mentions légales, confidentialité | `tests/unit/privacy-policy.test.ts`, `tests/integration/retention.test.ts` |
| FR-037 | sondages hors index | `tests/integration/security.test.ts` |
| FR-038 | limites de création | `tests/integration/create-poll.test.ts`, `tests/integration/responses.test.ts`, `tests/integration/ratelimit.test.ts` |
| FR-039 | suppression d'une réponse par le créateur | `tests/integration/poll-owner.test.ts`, `e2e/manage-poll.spec.ts` |
| FR-040 | compte exigé | `tests/integration/create-poll.test.ts`, `tests/integration/poll-owner.test.ts`, `tests/integration/responses.test.ts`, `e2e/respond.spec.ts` |
| FR-041 | résumé au créateur, désactivation | `tests/integration/notifications.test.ts`, `tests/unit/digest.test.ts`, `tests/unit/signed-link.test.ts` |
| FR-042 | annonce des dates retenues | `tests/integration/notifications.test.ts` |
| FR-043 | échec d'envoi sans effet sur l'action | `tests/integration/outbox.test.ts`, `tests/integration/notifications.test.ts` |
| FR-045 | plusieurs dates retenues | `tests/unit/poll-state.test.ts`, `tests/integration/poll-owner.test.ts`, `tests/integration/create-poll.test.ts`, `tests/integration/schema-constraints.test.ts`, `e2e/manage-poll.spec.ts` |
| FR-046 | administrateur déclaré et prouvé, liste des utilisateurs | `tests/unit/admin.test.ts`, `tests/integration/admin.test.ts`, `e2e/admin.spec.ts` |
| FR-047 | suppression d'un compte par l'administrateur | `tests/integration/admin.test.ts`, `e2e/admin.spec.ts` |
| FR-048 | tous les sondages : pages, tri, filtres | `tests/unit/admin.test.ts`, `tests/unit/paris-day.test.ts`, `tests/integration/admin.test.ts`, `e2e/admin.spec.ts` |
| FR-049 | résultats visibles ou non avant d'avoir voté | `tests/unit/poll-rules.test.ts`, `tests/unit/validation.test.ts`, `tests/integration/create-poll.test.ts`, `tests/integration/poll-owner.test.ts`, `e2e/respond.spec.ts` |

Fonctionnalité 002 (`specs/002-compteur-participants/spec.md`) :

| FR | Objet | Tests |
|---|---|---|
| 002 FR-001 | compteur visible sans interaction | `e2e/respond.spec.ts` |
| 002 FR-002 | un participant = une réponse | `tests/integration/responses.test.ts`, `tests/integration/poll-owner.test.ts` |
| 002 FR-003 | visible de tous, ouvert ou clos | `e2e/respond.spec.ts` |
| 002 FR-004 | libellé accordé, message à zéro | `tests/unit/text.test.ts`, `e2e/respond.spec.ts` |
| 002 FR-005 | direct sans rechargement | `e2e/live-updates.spec.ts` |
| 002 FR-006 | même nombre que « Mes sondages » | `tests/integration/responses.test.ts` |
| 002 FR-007 | annoncé, sans voler le focus | `e2e/live-updates.spec.ts`, `e2e/accessibility.spec.ts` |
| 002 FR-008 | un entier, aucune donnée en plus | `tests/integration/responses.test.ts` |

Fonctionnalité 003 (`specs/003-choix-horaires/spec.md`) :

| FR | Objet | Tests |
|---|---|---|
| 003 FR-001, FR-002, FR-005 | horaires facultatifs, jour par jour ; jours entiers et jours à horaires mêlés | `tests/integration/create-poll.test.ts`, `e2e/time-slots.spec.ts` |
| 003 FR-003, FR-030, FR-033 | début, durée facultative, fin déduite, écriture d'une heure | `tests/unit/slots.test.ts`, `e2e/time-slots.spec.ts` |
| 003 FR-004, FR-006, FR-034 | pas de doublon de début, huit au plus, durée bornée, refus serveur | `tests/unit/poll-rules.test.ts`, `tests/unit/slots-draft.test.ts`, `tests/integration/create-poll.test.ts`, `tests/integration/schema-constraints.test.ts` |
| 003 FR-007 | appliquer à tous les jours | `tests/unit/slots-draft.test.ts`, `e2e/time-slots.spec.ts` |
| 003 FR-008, FR-012, FR-014 | propositions cochées, refus total | `tests/unit/poll-rules.test.ts`, `tests/integration/responses.test.ts`, `e2e/time-slots.spec.ts` |
| 003 FR-009 à FR-011 | horaires lisibles, un geste pour un horaire unique, volet pour plusieurs | `tests/unit/slot-components.test.ts`, `e2e/time-slots.spec.ts` |
| 003 FR-013 | horaire passé à son heure, à Paris | `tests/unit/slots.test.ts`, `tests/unit/slot-components.test.ts`, `e2e/time-slots.spec.ts` |
| 003 FR-015, FR-025 | votes à écrire, vote hérité du jour entier | `tests/unit/poll-rules.test.ts`, `tests/integration/responses.test.ts`, `tests/integration/poll-owner.test.ts`, `e2e/time-slots.spec.ts` |
| 003 FR-016, FR-031 | sondage sans horaire inchangé | `tests/unit/availability.test.ts`, `tests/integration/responses.test.ts`, `tests/integration/schema-constraints.test.ts`, `e2e/time-slots.spec.ts` |
| 003 FR-017 à FR-020 | votes par proposition, pastille du meilleur horaire, direct, résultats masqués | `tests/unit/availability.test.ts`, `tests/unit/slot-components.test.ts`, `e2e/time-slots.spec.ts` |
| 003 FR-021 | un participant par réponse | `tests/integration/responses.test.ts`, `tests/integration/poll-owner.test.ts` |
| 003 FR-022, FR-023 | proposition retenue, heure affichée et annoncée | `tests/unit/poll-state.test.ts`, `tests/integration/poll-owner.test.ts`, `tests/integration/notifications.test.ts`, `e2e/time-slots.spec.ts` |
| 003 FR-024, FR-026, FR-028, FR-032, FR-036 | horaires après le partage, retrait protégé, durée corrigible, droits | `tests/integration/poll-owner.test.ts`, `e2e/time-slots.spec.ts` |
| 003 FR-027 | « du nouveau » sur un changement d'horaires | `tests/integration/poll-news.test.ts` |
| 003 FR-029 | clavier, doigt, axe, 320 px | `e2e/time-slots.spec.ts` |
| 003 FR-035 | champs explicites et tolérants | `tests/unit/slots.test.ts`, `e2e/time-slots.spec.ts` |

Critères de succès mesurés : 003 SC-009 (`tests/integration/performance.test.ts`), SC-003 (`e2e/live-updates.spec.ts`), SC-004
(`tests/integration/responses.test.ts`), SC-005
(`tests/integration/performance.test.ts`, `e2e/performance.spec.ts` sur un
build de production, décision 040), SC-006
(`e2e/landing.spec.ts`), SC-007 (`e2e/theme.spec.ts`), SC-009
(`e2e/accessibility.spec.ts`).
