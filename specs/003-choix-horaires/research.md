# Phase 0 — Recherche : choix d'horaires

**Spec** : [spec.md](spec.md) · **Plan** : [plan.md](plan.md) · **Date** : 2026-12-07

Le contexte technique ne contient aucun « NEEDS CLARIFICATION » : la pile est
celle du projet, sans dépendance nouvelle. Les points ci-dessous fixent les
choix de conception, lus dans le code existant (`prisma/schema.prisma`,
`src/lib/poll-rules.ts`, `src/lib/availability.ts`, `src/lib/poll-state.ts`,
`src/server/polls/*`, `src/components/date-picker.tsx`).

---

## R1 — Où vit un horaire

- **Decision** : une table `poll_slot`, enfant de `poll_day` : heure de début en
  minutes depuis minuit (`start_minute`, 0 à 1439), durée facultative en minutes
  (`duration_minutes`, 5 à 1440 ou `NULL`), unique par `(poll_day_id,
  start_minute)`. `poll_day` ne change pas. Un jour sans ligne `poll_slot` est
  un jour entier.
- **Rationale** : la spec fait de l'heure de début l'identité de l'horaire
  (FR-004) et de la durée une information (FR-033, FR-036) : l'unicité porte
  donc sur le début seul, et la durée se met à jour en place sans toucher aux
  votes. Des minutes entières se comparent, se trient et se bornent par un
  simple `CHECK`, sans fuseau : comme `poll_day.day`, c'est une heure murale de
  Paris, jamais un instant. Les sondages existants n'ont aucune ligne
  `poll_slot` : ils restent des sondages de jours entiers sans migration de
  données (FR-031).
- **Alternatives considered** : une table unique « proposition » où le jour
  entier serait une ligne sans heure (réécrit `poll_day`, toutes ses clés et
  toutes les lectures existantes, pour un gain nul) ; une colonne `TIME`
  (Prisma la lit comme une date du 1er janvier 1970, source d'erreurs de
  fuseau que les minutes entières évitent) ; un tableau d'heures dans
  `poll_day` (pas de clé étrangère possible depuis un vote, donc plus de
  protection « un horaire voté ne se retire pas » en base).

## R2 — Sur quoi porte un vote, et le vote hérité du jour entier

- **Decision** : `vote` gagne une colonne `poll_slot_id` facultative.
  `NULL` : vote de jour entier ; renseignée : vote sur cet horaire. Un vote de
  jour entier porté par un jour qui a des horaires **vaut pour chacun d'eux**,
  à la lecture : rien n'est réécrit quand le créateur ajoute des horaires.
- **Rationale** : c'est la traduction directe de FR-025. Le vote garde ce que
  la personne a dit (« disponible ce jour-là ») ; un horaire ajouté plus tard
  lui est attribué sans écriture, donc sans course avec une réponse
  concurrente, et retirer tous les horaires rend le jour entier avec ses votes
  intacts (story 5, scénario 7). La règle « aucun vote n'est supprimé par une
  modification » (001 FR-027) tient par construction : ajouter un horaire
  n'écrit que dans `poll_slot`.
- **Alternatives considered** : à l'ajout du premier horaire, recopier chaque
  vote de jour entier en un vote par horaire (les horaires ajoutés ensuite ne
  seraient plus attribués, contraire au scénario 4 ; et la conversion ne se
  défait pas si le créateur retire les horaires) ; refuser l'ajout sur un jour
  voté (écarté par le demandeur).

## R3 — Quand un vote hérité devient explicite

- **Decision** : une fonction pure `resolveVotes` décide, à chaque envoi d'une
  réponse, des votes à écrire. Pour un jour à horaires dont la réponse portait
  un vote de jour entier :
  - tous les horaires encore cochables du jour sont envoyés cochés : le vote de
    jour entier est **gardé** (la personne n'a rien changé sur ce jour) ;
  - sinon : il est remplacé par un vote explicite par horaire envoyé, plus un
    par horaire déjà passé de ce jour (ils lui étaient attribués, elle ne peut
    plus les décocher).
  Une réponse nouvelle sur un jour à horaires écrit toujours des votes
  explicites, même si tous sont cochés.
- **Rationale** : FR-025 dit « dès qu'il modifie sa réponse sur ce jour » ; un
  répondant qui change un autre jour et renvoie le formulaire ne doit pas
  perdre l'attribution automatique des horaires à venir. Décider côté serveur,
  sur l'état relu sous verrou, évite de faire confiance à un indicateur envoyé
  par le formulaire (constitution II).
- **Alternatives considered** : un champ caché « je n'ai pas touché à ce jour »
  (falsifiable, et faux dès qu'un horaire est ajouté pendant la saisie) ;
  toujours convertir à l'envoi (une simple correction de pseudo figerait la
  réponse sans que la personne le sache).

## R4 — Votes sur une proposition passée lors d'une mise à jour

- **Decision** : à la mise à jour d'une réponse, les votes existants sur une
  proposition **passée** sont conservés tels quels ; seuls les votes sur des
  propositions encore cochables sont remplacés par l'envoi. La règle vaut aussi
  pour les jours entiers passés.
- **Rationale** : la spec l'exige pour les horaires (« son vote reste compté et
  affiché »). Aujourd'hui, modifier sa réponse efface ses votes sur les jours
  passés, que le formulaire ne renvoie pas : un horaire passant en cours de
  journée, ce comportement deviendrait visible (voter à 9 h pour 10 h et 20 h,
  corriger à 15 h, perdre 10 h). L'aligner pour les jours est le même code.
- **Alternatives considered** : garder l'effacement (contredit le cas limite de
  la spec) ; laisser le formulaire renvoyer les propositions passées (le
  serveur devrait accepter un horaire passé d'une requête fabriquée, contraire
  à FR-014).

## R5 — Clés de la table `vote` et de `retained_day`

- **Decision** : les deux tables reçoivent un identifiant propre (`id`), clé
  primaire, à la place de leur clé composée ; l'unicité est tenue par deux
  index partiels écrits à la main dans la migration :
  `(response_id, poll_day_id) WHERE poll_slot_id IS NULL` et
  `(response_id, poll_slot_id) WHERE poll_slot_id IS NOT NULL` (de même pour
  `retained_day` avec `poll_id`). La clé vers l'horaire est composée
  `(poll_day_id, poll_slot_id) → poll_slot(poll_day_id, id)`, `NO ACTION`,
  différée.
- **Rationale** : une réponse peut désormais porter plusieurs votes le même
  jour, et un sondage retenir deux horaires du même jour : la clé
  `(response_id, poll_day_id)` ne tient plus. La clé composée garantit qu'un
  vote ne désigne qu'un horaire **de son jour**. Différée comme les clés
  existantes (décision 027) : un horaire coché ou retenu ne se retire pas
  seul, mais la cascade d'un sondage ou d'un compte supprimé passe. Les
  contraintes écrites à la main sont déjà la pratique du dépôt
  (`prisma/migrations/0001_init`, `0003_retained_days`).
- **Alternatives considered** : une clé primaire `(response_id, poll_day_id,
  poll_slot_id)` (une colonne `NULL` n'entre pas dans une clé primaire) ; un
  horaire « sentinelle » par jour entier pour éviter le `NULL` (une ligne
  fictive par jour de chaque sondage existant, donc une migration de données
  que FR-031 demande d'éviter).

## R6 — Désigner une proposition entre le navigateur et le serveur

- **Decision** : une **clé de proposition** textuelle : `AAAA-MM-JJ` pour un
  jour entier, `AAAA-MM-JJTHH:MM` pour un horaire. À la création et à
  l'édition, un horaire s'envoie avec sa durée : `AAAA-MM-JJTHH:MM/minutes`.
  Les formulaires envoient un champ répété (`choices`, `slots`, `retained`).
- **Rationale** : l'heure de début étant unique dans le jour, la clé désigne
  l'horaire sans exposer d'identifiant interne ; elle se trie comme du texte
  dans l'ordre chronologique (jour, puis heure), ce que demandent
  « Meilleures dates » et les dates retenues ; elle prolonge le champ `days`
  existant, donc `readForm`, les schémas Zod et l'envoi sans JavaScript
  continuent de fonctionner. Un horaire retiré puis recréé à la même heure
  garde la même clé : une page restée ouverte ne vote jamais pour un autre
  horaire que celui qu'elle affiche.
- **Alternatives considered** : envoyer les `id` de `poll_slot` (inexistants à
  la création, et un identifiant périmé ne dit rien d'utile à l'utilisateur) ;
  un JSON dans un champ unique (une autre lecture de formulaire à écrire et à
  tester, sans gain).

## R7 — « Passé » pour un horaire, et heure de Paris

- **Decision** : un module pur `src/lib/slots.ts` porte l'heure murale :
  `parisClock(now) → { day, minute }`, puis `isSlotPast(day, minute, clock)` :
  jour antérieur, ou jour même et heure de début atteinte. Un jour entier reste
  jugé par `isPast` (fin du jour). Le serveur calcule l'horloge ; la page la
  reçoit au rendu.
- **Rationale** : même principe que la décision 017 pour les jours : on compare
  des heures murales de Paris, pas des instants, donc pas d'arithmétique de
  fuseau à la comparaison. Une page ouverte depuis longtemps peut montrer
  cochable un horaire qui vient de passer : le serveur refuse (FR-014) et le
  formulaire relu le montre passé.
- **Alternatives considered** : stocker un instant UTC par horaire (le
  changement d'heure déplacerait l'heure affichée d'un sondage créé des mois à
  l'avance) ; rafraîchir la page à chaque minute (coût sans rapport avec le
  cas).

## R8 — Heure de fin, minuit et changement d'heure

- **Decision** : la fin est calculée en heure murale : `début + durée`, modulo
  24 h, suffixée « le lendemain » quand elle dépasse minuit ; jamais stockée.
  Une heure de début qui n'existe pas à Paris ce jour-là (2 h à 2 h 59 le jour
  du passage à l'heure d'été) est refusée par `isRealParisTime`, construite
  sur le calcul d'avance déjà présent dans `paris-day.ts`.
- **Rationale** : la fin est informative (FR-033) : la calculer à l'affichage
  la garde juste quand la durée change, sans donnée dérivée à tenir. La durée
  maximale de 24 h (FR-034) borne le suffixe à « le lendemain ». Un jour de
  changement d'heure, la fin murale peut différer d'une heure de la durée
  réelle : écart accepté, une nuit par an, pour une information.
- **Alternatives considered** : stocker l'heure de fin (deux vérités pour une
  information) ; calculer la fin en temps écoulé réel (une soirée « 22 h, 4 h »
  afficherait « 3 h le lendemain » une nuit par an, plus surprenant que
  l'écart inverse).

## R9 — Saisie d'un horaire (FR-035)

- **Decision** : deux fonctions pures, `parseClock` et `parseDuration`.
  `parseClock` comprend « 19 », « 19h », « 19 h », « 19:30 », « 19h30 »,
  « 19.30 », « 1930 », « 930 » ; elle rend la minute ou le nom de l'erreur.
  Le champ « Début » est un champ texte au clavier numérique sur téléphone
  (les chiffres seuls suffisent). « Durée (facultatif) » est une rangée de
  boutons (30 min, 1 h, 1 h 30, 2 h, 3 h, 4 h) suivie d'« Autre », qui ouvre
  un champ libre (« 2h30 », « 150 », « 45 min »). Une ligne « Fin : … » sous
  les champs, en région polie, se recalcule à chaque frappe.
- **Rationale** : le sélecteur d'heure natif (`<input type="time">`) impose
  heures puis minutes, s'affiche sur 12 heures selon le réglage du système et
  refuse « 19 » : il contredit « en quelques frappes » et l'affichage sur
  24 heures. Un champ texte tolérant, validé par une fonction pure partagée
  avec le serveur, tient les deux, se teste sans navigateur, et garde la
  saisie fautive visible avec son explication. Les boutons de durée couvrent
  l'essentiel en un geste (SC-003).
- **Alternatives considered** : `<input type="time">` (ci-dessus) ; deux listes
  déroulantes heures et minutes (quatre gestes par horaire) ; une bibliothèque
  de sélecteur d'heure (dépendance nouvelle, contraire au principe VI).

## R10 — Éditeur d'horaires du créateur

- **Decision** : un composant `SlotEditor`, placé sous le calendrier des jours,
  dans un bloc repliable « Préciser des horaires (facultatif) », fermé par
  défaut. Ouvert, il liste les jours choisis ; chaque ligne montre ses
  horaires en étiquettes (retrait d'une touche, clic pour changer la durée),
  « Ajouter un horaire », et, dès qu'elle a un horaire et qu'il y a d'autres
  jours, « Appliquer à tous les jours ». Son état est tenu par un module pur
  `src/lib/slots-draft.ts`. Le même composant sert à la création
  (`/nouveau`) et dans le panneau du créateur.
- **Rationale** : fermé par défaut, il n'ajoute ni étape ni geste à qui n'en
  veut pas (FR-002, SC-001) et reste trouvable sans mode ni option. Le repli
  est un `<details>` natif, comme « Meilleures dates » (décision 049) :
  clavier et lecteur d'écran sans code. Retirer un jour du calendrier retire
  sa ligne ; le brouillon pur ne garde que les horaires de jours encore
  choisis.
- **Alternatives considered** : saisir l'heure dans le calendrier même, au clic
  sur un jour (le clic sert déjà à choisir et retirer le jour ; le détourner
  alourdirait le geste de tous) ; une seconde étape « horaires » après les
  jours (contraire à FR-002).

## R11 — Modifier les horaires après le partage

- **Decision** : une action distincte `changePollSlots` : horaires à ajouter, à
  retirer, durées à changer, d'un seul envoi, tout ou rien, sous le verrou du
  créateur (`lockOwnedPoll`, `FOR UPDATE`). Le retrait est conditionnel dans
  l'ordre même (`NOT EXISTS` un vote explicite sur cet horaire), rattrapé par
  la clé différée. Elle porte sur les jours **enregistrés** du sondage ; un
  jour tout juste ajouté au calendrier reçoit ses horaires après
  l'enregistrement des jours.
- **Rationale** : même forme que `changePollDays`, dont les garanties sont
  déjà éprouvées ; séparée, elle laisse intact le brouillon des jours
  (`days-draft.ts`) et ses tests. Le verrou exclusif du créateur et le verrou
  partagé des réponses font qu'un vote et un retrait ne se croisent pas
  (story 5, scénario 8).
- **Alternatives considered** : étendre `changePollDays` (un seul envoi pour
  jours et horaires, mais un brouillon à deux niveaux et des refus plus
  difficiles à expliquer) ; une action par horaire (dix allers-retours pour
  « appliquer à tous les jours », et pas de tout ou rien).

## R12 — Répondre : où se cochent les horaires

- **Decision** : deux accès au même état, rendus par un même composant
  `SlotChoices` (les horaires d'un jour en cases à cocher, « Tout cocher » dès
  qu'il y en a deux) :
  1. **sous le calendrier**, une liste « Horaires proposés » : une ligne par
     jour à horaires encore à venir, toujours visible ; au-delà de sept
     jours, les suivants sont repliés ;
  2. **dans le calendrier**, le jour à horaire unique bascule au clic comme un
     jour entier ; le jour à plusieurs horaires ouvre ses `SlotChoices` dans
     une bulle ancrée au jour, placée comme la bulle des votants.
  La case du calendrier porte une courte mention (« 19 h », ou « 3 hor. »),
  est pleine quand tous ses horaires sont cochés, partielle sinon. Les gestes
  de groupe (glissé, colonne, semaine) cochent ou décochent tous les horaires
  des jours touchés.
- **Rationale** : la liste rend les horaires lisibles sans interaction
  (FR-009) et donne au clavier, au doigt et au lecteur d'écran un chemin
  complet sans bulle (FR-029) ; pour l'exemple de la spec, elle montre les
  trois propositions d'un regard, un geste chacune. La bulle répond à FR-011
  (« sur place ») et reste praticable quand un sondage propose soixante jours,
  où la liste est repliée. Un seul composant, un seul état : les deux ne
  peuvent pas se contredire. `DatePicker` reste générique : il reçoit des
  mentions de case, des jours partiels et un rappel « ce jour a été activé »,
  sans rien savoir des horaires.
- **Alternatives considered** : la liste seule, le clic sur un jour cochant
  tout (ne « présente » pas les horaires à l'endroit touché, FR-011) ; la
  bulle seule (horaires invisibles sans interaction, FR-009, et au doigt la
  bulle des votants est déjà sur l'appui long, décision 036) ; écrire les
  heures dans la case (illisible à 320 px dès deux horaires).

## R13 — Synthèse : votes par proposition

- **Decision** : `buildAvailability` reçoit les votes et les horaires de chaque
  jour, et rend :
  - par **proposition** : clé, nombre de votes, votants - un vote de jour
    entier sur un jour à horaires est compté dans chacun de ses horaires ;
  - par **jour** (pour le calendrier) : le nombre de votes de sa proposition
    la plus choisie, et ses votants groupés par horaire.
  `byPopularity`, `bestDays` et `mostVotedDays` trient et comparent des clés
  de proposition : à égalité, la clé la plus petite est la plus proche (jour,
  puis heure).
- **Rationale** : une seule construction pour la pastille, la bulle et
  « Meilleures dates », comme aujourd'hui : elles ne peuvent pas se
  contredire. La pastille « meilleur horaire du jour » est l'hypothèse de la
  spec (FR-018). Un jour entier est une proposition dont la clé est le jour :
  pour un sondage sans horaire, le résultat est identique à celui
  d'aujourd'hui (FR-016, story 3 scénario 7), ce qu'un test fige.
- **Alternatives considered** : compter les personnes distinctes du jour
  (écarté par la spec) ; deux fonctions séparées jour et horaire (deux
  comptages à tenir d'accord).

## R14 — Tenir SC-009 à charge triplée

- **Decision** : la synthèse reste une seule requête sur `vote`, à laquelle
  s'ajoute l'heure de l'horaire. Les votants envoyés au navigateur sont
  bornés côté serveur : par horaire, les `votersShown` premiers et le nombre
  des autres. Le test de performance (`tests/integration/performance.test.ts`,
  `e2e/performance.spec.ts`, décision 040) gagne le cas 60 jours × 3 horaires
  × 100 répondants.
- **Rationale** : ce cas fait jusqu'à 18 000 votes (6 000 aujourd'hui) ; la
  requête reste indexée (`vote_poll_day_id_idx`), mais le rendu enverrait
  18 000 noms au calendrier quand la bulle n'en montre que vingt par groupe.
  Borner au serveur garde la page légère sans changer ce qui s'affiche.
- **Alternatives considered** : agréger en SQL (`GROUP BY`) et charger les noms
  à la demande (un aller-retour par bulle, contraire au rendu serveur complet
  et au direct par relecture) ; ne rien borner (charge utile triplée pour des
  noms jamais montrés).

## R15 — Dates retenues et annonce

- **Decision** : `poll-state.ts` raisonne sur des clés de proposition :
  `PollFrame.propositions` remplace `days`. Un jour à horaires n'est pas une
  proposition : le retenir sans heure est refusé par la règle existante
  (`NOT_A_POLL_DAY`, renommée `NOT_A_PROPOSITION`). `retained_day` porte
  l'horaire retenu. Le sélecteur du créateur garde son calendrier ; un jour à
  plusieurs horaires choisi y fait apparaître ses horaires en boutons radio
  (ou cases, avec « Plusieurs dates retenues »), le plus voté présélectionné.
  L'annonce par email porte les clés ; le composeur relit l'horaire et sa
  durée au départ, et comprend encore les annonces déjà en file (`{ days }`,
  `{ day }`).
- **Rationale** : la machine à états, ses tests et sa transaction sous verrou
  restent tels quels ; seul le vocabulaire s'élargit. Composer au départ est
  déjà la règle (décision 024) : une durée corrigée entre la clôture et
  l'envoi part juste. Ajouter un horaire à un jour retenu « entier » est
  refusé tant qu'il est retenu, pour qu'aucune date retenue ne devienne
  ambiguë.
- **Alternatives considered** : une liste déroulante de toutes les propositions
  (abandonnée pour les jours par la décision 038, pour la même raison de
  longueur) ; retenir le jour et laisser l'heure à la description (perd
  l'information que le sondage a recueillie, story 4).

## R16 — Direct, « du nouveau », limites

- **Decision** : aucun mécanisme nouveau. `changePollSlots` publie `poll` et
  fait avancer la version du sondage (`recordActivity`) comme
  `changePollDays` ; le flux ne transporte toujours que `{ kind, at }`. Les
  bornes vont dans `POLL_LIMITS` : `maxSlotsPerDay: 8`, `slotDurationMin: 5`,
  `slotDurationMax: 1440`, `durationPresets`, `slotDaysShown: 7`. Les seaux
  anti-abus existants s'appliquent tels quels.
- **Rationale** : la page se relit entière avec ses propres contrôles d'accès
  (constitution II) ; les horaires et leurs votes suivent sans donnée ajoutée
  au flux, résultats masqués compris (FR-020).
- **Alternatives considered** : un événement `slots` dédié (aucun abonné n'en
  ferait autre chose qu'une relecture).

## R17 — Next.js 16

- **Decision** : aucun écart. Les guides de la version installée
  (`node_modules/next/dist/docs/01-app/01-getting-started/07-mutating-data.md`,
  `02-guides/forms.md`) décrivent l'usage déjà en place dans
  `src/app/s/[publicId]/actions.ts` : action serveur recevant l'état précédent
  et le `FormData`, `useActionState` côté client, `revalidatePath` après la
  mutation, `redirect` hors de tout `try`.
- **Rationale** : `changePollSlotsAction` et les champs nouveaux (`slots`,
  `choices`, `retained`) suivent ce même schéma ; rien à adapter.
- **Alternatives considered** : `refresh()` de `next/cache` à la place de
  `revalidatePath` (ne revalide pas « Mes sondages », que les actions du
  créateur doivent relire).

## R18 — Écarts constatés à l'implémentation

- **Decision** : sept écarts avec ce plan, tous assumés.
  1. **Les champs de formulaire gardent leur nom** : `days` pour une réponse,
     `retainedDays` pour les dates retenues, `{ days }` pour la charge de
     l'annonce. Ils portent désormais des clés de proposition, dont la clé d'un
     jour entier n'a pas changé. `slots` (création) et `add`, `remove`,
     `durations` (`changePollSlots`) sont nouveaux.
  2. **Le volet d'un jour à plusieurs horaires se déplie sous la grille**, dans
     le calendrier, à sa largeur, au lieu d'une bulle ancrée à la case.
  3. **Les dates retenues des listes restent en forme longue**, heure comprise.
  4. **Ce que l'éditeur vient de faire se lit à l'écran** (« 19 h - 21 h ajouté
     à 4 jours. »), pas seulement par un lecteur d'écran.
  5. **La synthèse est une requête SQL à plat**, plus une lecture par relations.
  6. **`validateResponseDays` et `acceptsResponses` restent**, à côté de
     `validateChoices` et `acceptsChoices` qui les remplacent dans le code.
  7. **Les parcours de bout en bout des horaires ont leur fichier**,
     `e2e/time-slots.spec.ts`, au lieu d'être répartis.
- **Rationale** :
  1. Quarante appels de tests et les pages restées ouvertes pendant un
     déploiement envoient ces champs : les renommer n'apportait rien à
     l'utilisateur et cassait les deux. Un jour entier s'y écrit comme avant
     (FR-031).
  2. Une bulle large de quinze rems ancrée à une case de trente-six pixels
     déborde d'un écran de 320 px dès la troisième colonne ; sous la grille,
     rien ne déborde, quelle que soit la colonne. Le jour ouvert porte un
     anneau et `aria-expanded` : le lien entre les deux reste lisible.
  3. C'est la forme que ces listes avaient : un jour entier retenu s'y lit
     exactement comme avant (SC-010).
  4. « Appliquer à tous les jours » touche des lignes qui peuvent être hors de
     vue : le dire à tous vaut mieux que le dire à quelques-uns.
  5. Mesuré : à 9 000 votes, la lecture par relations de Prisma prenait de 230
     à 280 ms en médiane, au-dessus des 200 ms du test de SC-009 ; la requête à
     plat le tient. Elle ne lit toujours que le jour, l'horaire et le nom.
  6. Leurs tests unitaires documentent la règle des jours entiers ; les retirer
     ferait disparaître cette preuve sans gain.
  7. Chaque parcours des horaires prépare le même sondage d'exemple : un
     fichier, une fabrique.
- **Alternatives considered** : renommer les champs en acceptant l'ancien nom
  pendant une version (deux noms à valider et à tester, pour un champ caché) ;
  positionner la bulle par mesure de l'écran (du code de mise en page à tester
  dans un navigateur, pour le même résultat sur téléphone).

## R19 — Tenir SC-009 dans un navigateur

- **Decision** : trois allègements de la page d'un grand sondage à horaires,
  après mesure sur un build de production (`npm run e2e:perf`) :
  1. « Meilleures dates » n'écrit pas plus de soixante lignes, repli compris
     (`POLL_LIMITS.bestDaysListed`) ; au-delà, une ligne dit combien il en
     reste, « leurs votes se lisent au calendrier » ;
  2. dans « Horaires proposés », les jours repliés ne sont rendus qu'une fois
     dépliés ;
  3. la bulle d'un jour à horaires nomme une vingtaine de personnes en tout,
     partagées entre ses horaires (trois au moins par horaire), au lieu de
     vingt par horaire.
- **Rationale** : à 60 jours × 3 horaires × 100 répondants, la page pesait
  940 Ko décompressée contre 464 Ko pour le même sondage en jours entiers, et
  s'affichait en 2,0 à 2,3 s pour un budget de 2 s. Le réseau n'y était pour
  rien (28 Ko compressés) : c'est l'analyse du document et le montage des
  composants qui coûtaient. « Meilleures dates » passait de 56 à 171 Ko de
  balisage, doublés par la charge de rendu. Après ces trois mesures, le
  sondage à horaires s'affiche en 1,0 à 1,6 s sur ce poste, à 100-300 ms de sa
  version en jours entiers.
- **Alternatives considered** : charger le repli de « Meilleures dates » à la
  demande (un composant client et un aller-retour, pour une liste que la
  décision 049 voulait lisible sans script) ; relever le budget à 3 s (le
  critère de la spec ne se négocie pas par la mesure).
- **Effet sur l'existant** : un sondage de jours entiers de plus de soixante
  jours VOTÉS voit lui aussi sa liste s'arrêter à soixante lignes. Aucun autre
  sondage ne change.
