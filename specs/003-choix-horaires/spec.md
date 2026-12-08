# Feature Specification: Choix d'horaires

**Feature Branch**: `feat/choix-horaires`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "j'aimerai ajouter le choix d'horaires, imagine ce cas : je veux organiser un evènement vendredi à 19h, samedi 10h ou samedi 16h, les gens doivent choisir parmi les 3. comment ajouter cette fonctionnalité (optionnelle) sans alourdir le processus de création / réponse au sondage ?"

## Principe retenu

Aujourd'hui un sondage propose des jours entiers. Cette évolution permet au
créateur de préciser, **jour par jour**, un ou plusieurs horaires. Trois choix
tiennent la promesse « sans alourdir » :

- **Aucun mode à choisir.** Il n'y a pas deux sortes de sondages. Un jour sans
  horaire reste un jour entier, exactement comme aujourd'hui ; un sondage où
  personne n'ajoute d'horaire ne change en rien, ni à la création ni à la
  réponse.
- **L'horaire s'ajoute là où est déjà le jour.** Le créateur choisit ses jours
  au calendrier comme avant ; préciser une heure est un geste de plus sur un
  jour déjà choisi, jamais une étape ni un écran de plus.
- **Répondre garde le même geste.** Un jour qui n'a qu'un horaire se coche d'un
  seul geste, comme un jour entier. Seul un jour qui en propose plusieurs
  demande de dire lesquels, à l'endroit même où on l'a touché.

Dans la suite, une **proposition** désigne ce sur quoi on vote : un jour
entier, ou un horaire d'un jour. L'exemple « vendredi 19 h, samedi 10 h ou
samedi 16 h » fait trois propositions sur deux jours.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Préciser des horaires en créant un sondage (Priority: P1)

Le créateur choisit ses jours au calendrier, comme aujourd'hui. Les jours
choisis sont rappelés près du calendrier ; sur chacun, il peut ajouter une
heure de début, puis d'autres. Il choisit vendredi et samedi, ajoute 19 h au
vendredi, 10 h et 16 h au samedi, et valide : le sondage propose trois
propositions. S'il n'ajoute rien, il crée un sondage de jours entiers sans
avoir rien vu de plus qu'aujourd'hui, hormis la possibilité d'ajouter une
heure.

**Why this priority**: c'est le besoin exprimé, et sans proposition horaire
créée rien d'autre de cette évolution n'existe.

**Independent Test**: créer un sondage avec vendredi 19 h, samedi 10 h et
samedi 16 h, ouvrir son lien dans une fenêtre privée : les trois propositions
s'affichent avec leur heure. Créer un autre sondage sans toucher aux horaires :
le parcours et le résultat sont ceux d'aujourd'hui.

**Acceptance Scenarios**:

1. **Given** le formulaire de création avec vendredi et samedi choisis,
   **When** le créateur ajoute 19 h au vendredi, 10 h puis 16 h au samedi et
   valide, **Then** le sondage est créé avec trois propositions : vendredi
   19 h, samedi 10 h, samedi 16 h.
2. **Given** le formulaire de création, **When** le créateur choisit des jours
   et valide sans ajouter aucun horaire, **Then** le sondage est créé avec des
   jours entiers, sans question ni étape supplémentaire.
3. **Given** un sondage en création avec lundi (sans horaire) et mardi (18 h),
   **When** le créateur valide, **Then** le sondage propose « lundi » en jour
   entier et « mardi 18 h » : les deux formes cohabitent.
4. **Given** un jour portant 10 h, **When** le créateur y ajoute de nouveau
   10 h, **Then** l'horaire n'est pas dupliqué et le créateur en est informé.
5. **Given** un jour portant 16 h puis 10 h, saisis dans cet ordre, **When**
   le créateur consulte ce jour, **Then** ses horaires sont présentés dans
   l'ordre chronologique.
6. **Given** un jour portant des horaires, **When** le créateur retire ce jour
   du calendrier, **Then** ses horaires disparaissent avec lui ; **When** il
   retire tous les horaires d'un jour, **Then** le jour redevient un jour
   entier et reste proposé.
7. **Given** le formulaire de création ouvert aujourd'hui à 15 h (heure de
   Paris), **When** le créateur ajoute 10 h au jour même, **Then** l'horaire
   est refusé comme déjà passé.
8. **Given** un vendredi choisi, **When** le créateur y ajoute 19 h et choisit
   une durée de 3 h, **Then** « Fin : 22 h » s'affiche aussitôt à côté des
   champs et la proposition est « vendredi 19 h - 22 h » ; **When** il ajoute
   19 h sans rien saisir d'autre, **Then** la proposition est
   « vendredi 19 h », sans qu'une durée lui soit réclamée.
9. **Given** un horaire commençant à 22 h, **When** le créateur choisit une
   durée de 4 h, **Then** la fin affichée est « 2 h le lendemain » et
   l'horaire est accepté, rattaché au jour de son début.
10. **Given** le champ de l'heure de début, **When** le créateur tape « 19 »,
   « 19h30 » ou « 19:30 », **Then** la saisie est comprise comme 19 h ou
   19 h 30 ; **When** il tape une valeur incompréhensible, **Then** le champ
   l'explique et montre la forme attendue.
11. **Given** une requête de création fabriquée hors de l'interface avec une
   heure invalide, une durée hors bornes, déjà passée, en double ou au-delà du nombre permis par
   jour, **When** le service la reçoit, **Then** la création est refusée en
   entier.

---

### User Story 2 - Répondre en choisissant ses horaires (Priority: P1)

Le répondant ouvre le lien. Les jours proposés portent leurs horaires, lisibles
sans interaction. Il touche le vendredi, qui n'a que 19 h : il est coché, comme
un jour entier l'aurait été. Il touche le samedi, qui en a deux : les deux
horaires lui sont présentés sur place, il coche 16 h. Il valide comme
aujourd'hui.

**Why this priority**: indissociable de la story 1 ; un horaire proposé auquel
on ne peut pas répondre n'a aucune valeur. Les deux forment le minimum
livrable.

**Independent Test**: sur le sondage de l'exemple, ouvrir le lien sans compte,
saisir un pseudo, cocher vendredi 19 h et samedi 16 h, valider : la réponse est
enregistrée avec ces deux propositions, et samedi 10 h n'en fait pas partie.

**Acceptance Scenarios**:

1. **Given** un sondage proposant vendredi 19 h seulement ce jour-là, **When**
   le répondant choisit le vendredi d'un geste, **Then** « vendredi 19 h » est
   coché sans autre question.
2. **Given** un sondage proposant samedi 10 h et samedi 16 h, **When** le
   répondant choisit le samedi, **Then** les deux horaires lui sont présentés
   sur place, il peut cocher l'un, l'autre ou les deux, et le jour montre
   ensuite lesquels sont cochés.
3. **Given** un jour à plusieurs horaires, **When** le répondant veut tous les
   accepter, **Then** un seul geste les coche tous.
4. **Given** un sondage sans aucun horaire, **When** le répondant y répond,
   **Then** le parcours est strictement celui d'aujourd'hui.
5. **Given** un répondant qui a coché vendredi 19 h et samedi 16 h, **When**
   il revient sur le lien, **Then** il retrouve exactement ces deux
   propositions cochées et peut les modifier ou retirer sa réponse.
6. **Given** une réponse fabriquée hors de l'interface contenant un horaire
   non proposé, un horaire passé, ou un jour entier là où le créateur a
   précisé des horaires, **When** le service la reçoit, **Then** elle est
   refusée en entier.
7. **Given** un répondant, **When** il valide sans aucune proposition cochée,
   **Then** la validation est refusée avec un message explicite.
8. **Given** un répondant au clavier seul ou au doigt, **When** il répond à un
   sondage à horaires, **Then** il peut cocher et décocher chaque horaire sans
   pointeur ni survol.
9. **Given** un sondage proposant aujourd'hui 10 h et aujourd'hui 20 h, ouvert
   à 15 h (heure de Paris), **When** le répondant consulte ce jour, **Then**
   10 h est visible mais ne peut plus être coché, et 20 h peut l'être.

---

### User Story 3 - Voir quel horaire rassemble le plus de monde (Priority: P2)

Toute personne autorisée à voir les résultats lit, pour chaque horaire, combien
de personnes l'ont coché et lesquelles. La liste « Meilleures dates » classe
des propositions : « samedi 16 h » et « samedi 10 h » y sont deux lignes
distinctes. Tout reste à jour en direct.

**Why this priority**: c'est ce qui permet de décider ; mais créer et répondre
(stories 1 et 2) sont le préalable.

**Independent Test**: sur le sondage de l'exemple, faire répondre trois
personnes (deux pour samedi 16 h, une pour samedi 10 h) : « Meilleures dates »
place samedi 16 h en tête avec 2 votes et ses deux noms, et le samedi du
calendrier porte la pastille « 2 ».

**Acceptance Scenarios**:

1. **Given** deux votes pour samedi 16 h et un pour samedi 10 h, **When** on
   consulte « Meilleures dates », **Then** « samedi 16 h » (2) précède
   « samedi 10 h » (1), chacun avec ses votants.
2. **Given** les mêmes votes, **When** on consulte le calendrier, **Then** le
   samedi porte la pastille « 2 » : le nombre de votes de son horaire le plus
   choisi, et non le total des personnes ayant coché ce jour.
3. **Given** un jour à plusieurs horaires votés, **When** on le survole, qu'on
   y place le focus ou qu'on utilise le geste tactile de consultation,
   **Then** les votants sont listés horaire par horaire.
4. **Given** deux propositions à égalité de votes, **When** on consulte
   « Meilleures dates », **Then** la plus proche dans le temps (jour, puis
   heure) est placée d'abord.
5. **Given** deux écrans ouverts sur le sondage, **When** une personne valide
   une réponse sur un horaire, **Then** l'autre écran voit compteurs et
   votants de cet horaire mis à jour sans rechargement.
6. **Given** un sondage dont les résultats sont masqués avant le vote,
   **When** un visiteur qui n'a pas répondu l'ouvre, **Then** il voit les
   horaires proposés mais aucun vote ni votant par horaire.
7. **Given** un sondage sans aucun horaire, **When** on consulte ses
   résultats, **Then** pastilles et « Meilleures dates » sont ceux
   d'aujourd'hui.

---

### User Story 4 - Retenir un horaire à la clôture (Priority: P3)

En clôturant, le créateur désigne la proposition retenue : « samedi 16 h », et
non « samedi » seul. Elle est mise en avant avec son heure pour tous les
porteurs du lien, dans « Mes sondages », et dans l'email envoyé aux répondants
connectés.

**Why this priority**: sans cela, la décision finale perd l'information que le
sondage a servi à recueillir ; mais le sondage rend déjà service sans clôture.

**Independent Test**: clore le sondage de l'exemple en retenant samedi 16 h :
la page annonce « samedi … à 16 h », et l'email aux répondants connectés porte
la même mention.

**Acceptance Scenarios**:

1. **Given** un sondage proposant samedi 10 h et 16 h, **When** le créateur le
   clôt et veut retenir le samedi, **Then** il doit désigner 10 h ou 16 h ; il
   ne peut pas retenir le jour sans heure.
2. **Given** une proposition horaire retenue, **When** un porteur du lien
   ouvre le sondage ou qu'un utilisateur ouvre « Mes sondages », **Then** la
   date retenue est affichée avec son heure.
3. **Given** des répondants connectés, **When** le créateur retient samedi
   16 h, **Then** l'email qu'ils reçoivent annonce le jour et l'heure.
4. **Given** un sondage sans l'option « Plusieurs dates retenues », **When**
   le créateur tente de retenir samedi 10 h et samedi 16 h, **Then** une seule
   proposition peut être retenue ; avec l'option, les deux le sont et sont
   annoncées ensemble.

---

### User Story 5 - Ajuster les horaires d'un sondage déjà partagé (Priority: P3)

Après le partage du lien, le créateur ajoute un horaire à un jour, ou en retire
un que personne n'a coché, avec les mêmes garanties que pour les jours : aucun
vote n'est jamais effacé par une modification.

**Why this priority**: confort de correction ; un sondage bien créé du premier
coup n'en a pas besoin.

**Independent Test**: sur un sondage où samedi 16 h a un vote et samedi 10 h
aucun, retirer 10 h réussit, retirer 16 h est refusé, ajouter 14 h réussit et
14 h devient cochable pour tous.

**Acceptance Scenarios**:

1. **Given** un sondage ouvert, **When** son créateur ajoute samedi 14 h à un
   samedi qui propose déjà 10 h et 16 h, **Then** 14 h devient cochable pour
   tous, sans toucher aux réponses existantes.
2. **Given** un horaire qu'au moins un répondant a coché lui-même, **When** le
   créateur tente de le retirer, **Then** le retrait est refusé ; un horaire
   que personne n'a coché lui-même peut être retiré.
3. **Given** un samedi proposé en jour entier et coché par Alice et Bob,
   **When** le créateur y ajoute 10 h et 16 h, **Then** l'ajout est accepté et
   Alice et Bob comptent parmi les votants de 10 h comme de 16 h : qui est
   disponible la journée l'est à chacun de ses horaires.
4. **Given** ce même samedi, **When** le créateur y ajoute plus tard 14 h,
   **Then** Alice et Bob comptent aussi pour 14 h, sans avoir rien à faire.
5. **Given** Alice, dont le vote « samedi entier » vaut désormais pour 10 h,
   14 h et 16 h, **When** elle revient sur le sondage, **Then** elle voit ces
   trois horaires cochés ; **When** elle décoche 10 h et valide, **Then** sa
   réponse ne vaut plus que pour 14 h et 16 h, et un horaire ajouté ensuite
   ne lui est plus attribué.
6. **Given** un jour entier sans aucun vote, **When** le créateur y ajoute un
   horaire, **Then** le jour devient un jour à horaires.
7. **Given** un samedi dont les horaires ne portent que des votes hérités du
   jour entier, **When** le créateur retire tous ses horaires, **Then** le
   samedi redevient un jour entier et garde les votes d'Alice et de Bob.
8. **Given** un vote qui arrive sur un horaire pendant que le créateur le
   retire, **When** les deux actions se croisent, **Then** le vote est
   conservé et le retrait refusé.
9. **Given** un sondage suivi dans « Mes sondages » par un répondant
   connecté, **When** le créateur change ses horaires, **Then** le sondage y
   est signalé « du nouveau », comme pour un changement de jours.

---

### User Story 6 - Reprendre les mêmes horaires sur plusieurs jours (Priority: P4)

Le créateur qui propose « tous les soirs de la semaine à 19 h » ne saisit pas
cinq fois 19 h : après avoir précisé les horaires d'un jour, il les applique
d'un geste à tous les autres jours proposés.

**Why this priority**: gain de temps sur les sondages à nombreux jours ; le cas
d'usage exprimé (trois propositions) s'en passe.

**Independent Test**: choisir cinq jours, ajouter 19 h au premier, l'appliquer
à tous : les cinq jours portent 19 h.

**Acceptance Scenarios**:

1. **Given** cinq jours choisis dont le premier porte 19 h, **When** le
   créateur applique ses horaires à tous les jours, **Then** les cinq jours
   portent 19 h.
2. **Given** un jour cible qui porte déjà 10 h, **When** les horaires 19 h
   d'un autre jour lui sont appliqués, **Then** il porte 10 h et 19 h : rien
   n'est écrasé, aucun doublon n'est créé. Un horaire appliqué emporte sa
   durée ; un horaire de même début déjà présent sur le jour cible garde la
   sienne.
3. **Given** un sondage déjà partagé, **When** le créateur applique des
   horaires à tous les jours, **Then** les jours entiers déjà votés les
   reçoivent aussi, et leurs votes valent pour chacun de ces horaires
   (story 5, scénario 3).

---

### Edge Cases

- Sélection de plusieurs jours d'un coup par le répondant (glissé, jour de la
  semaine, semaine entière) : tous les horaires des jours concernés sont
  cochés ; le même geste sur des jours déjà cochés les décoche tous.
- Jour dont tous les horaires sont passés : il se comporte comme un jour passé
  (visible, consultable, non cochable).
- Répondant qui avait coché un horaire devenu passé depuis : son vote reste
  compté et affiché ; il ne peut plus le recocher s'il le décoche.
- Sondage dont toutes les propositions sont passées : consultable, mais
  n'accepte plus de réponse, comme aujourd'hui avec les jours.
- Horaire à minuit (0 h) : il appartient au jour qui commence ; « vendredi
  0 h » est la nuit de jeudi à vendredi, et l'affichage ne laisse aucun doute.
- Jour de changement d'heure : une heure qui n'existe pas ce jour-là (2 h 30
  au passage à l'heure d'été) est refusée ; une heure qui existe deux fois
  est acceptée sans distinction.
- Nombre maximal d'horaires atteint sur un jour : l'ajout suivant est refusé
  avec la limite annoncée.
- Répondant qui consulte depuis un autre fuseau : les heures sont celles de
  Paris, sans conversion ; c'est indiqué là où des horaires sont affichés.
- Jour à nombreux horaires sur téléphone : ils restent lisibles et cochables
  sans défilement horizontal.
- Réponse envoyée alors que le créateur vient de retirer un horaire qu'elle
  contient : refusée en entier, avec un message invitant à revoir ses choix.
- Sondage existant, créé avant cette évolution : il ne contient que des jours
  entiers et se comporte exactement comme avant ; son créateur peut y ajouter
  des horaires dans les conditions de la story 5.
- Horaire saisi avec du texte ou une valeur hors bornes (25 h, 19 h 75) :
  refusé, sans perte de ce qui est déjà saisi.

## Requirements *(mandatory)*

### Functional Requirements

Les exigences de `specs/001-date-poll/spec.md` sont citées « 001 FR-xxx ».

**Proposer des horaires**

- **FR-001**: Le créateur DOIT pouvoir, à la création, préciser pour chaque
  jour proposé zéro, un ou plusieurs horaires. Un jour sans horaire est un
  jour entier.
- **FR-002**: Préciser des horaires DOIT rester facultatif et ne DOIT ajouter
  ni étape, ni écran, ni choix préalable au parcours de création : un créateur
  qui n'en précise aucun valide son sondage avec les mêmes gestes
  qu'aujourd'hui.
- **FR-003**: Un horaire DOIT comporter une heure de début, à la minute,
  exprimée sur 24 heures à l'heure de Paris, et PEUT comporter une durée. La
  durée est facultative : elle n'est jamais demandée pour valider un horaire,
  et un horaire sans durée s'affiche avec son seul début.
- **FR-033**: Le créateur saisit la durée, jamais l'heure de fin. L'heure de
  fin DOIT être calculée (début + durée) et affichée à titre d'information
  partout où l'horaire apparaît, sous la forme « 19 h - 22 h » (page,
  « Meilleures dates », date retenue, email d'annonce). Elle PEUT dépasser
  minuit ; elle est alors signalée comme tombant le lendemain
  (« 22 h - 2 h le lendemain »). L'horaire reste rattaché au jour de son
  début.
- **FR-034**: Une durée DOIT être comprise entre 5 minutes et 24 heures, à la
  minute ; hors bornes, l'horaire est refusé, à la saisie comme côté service.
- **FR-035**: Les champs d'un horaire DOIVENT être explicites et pratiques :
  - chacun porte un libellé visible qui dit ce qu'on y saisit (« Début »,
    « Durée (facultatif) »), sans dépendre d'un texte d'exemple qui disparaît
    à la saisie ;
  - l'heure de début se saisit au clavier en quelques frappes, sous les
    formes usuelles (« 19 », « 19h », « 19:30 », « 19h30 ») ;
  - la durée se choisit d'un geste parmi les durées courantes (30 min, 1 h,
    1 h 30, 2 h, 3 h, 4 h) ou se saisit librement en heures et minutes ;
  - l'heure de fin calculée s'affiche à côté dès que la durée est renseignée,
    et se met à jour à chaque changement (« Fin : 22 h », « Fin : 2 h le
    lendemain ») ;
  - une saisie refusée est expliquée à côté du champ fautif, avec la forme
    attendue, sans rien effacer de ce qui est déjà saisi.
- **FR-004**: Un même jour NE DOIT PAS porter deux horaires de même heure de
  début, quelle que soit leur durée, ni plus de 8 horaires. Des horaires qui
  se chevauchent sont permis. Les horaires d'un jour sont toujours présentés
  par heure de début.
- **FR-036**: Le créateur DOIT pouvoir ajouter, changer ou retirer la durée
  d'un horaire à tout moment, même s'il porte des votes : la durée est une
  information, l'heure de début reste ce sur quoi on vote. Ce changement est
  répercuté en direct et signalé « du nouveau » (FR-027). L'heure de début
  d'un horaire, elle, ne se modifie pas.
- **FR-005**: Un sondage DOIT pouvoir mêler jours entiers et jours à horaires.
- **FR-006**: Le système DOIT refuser, côté service, tout horaire invalide,
  en double, en surnombre ou déjà passé au moment de l'ajout, quelle que soit
  la provenance de la requête.
- **FR-007**: Le créateur DOIT pouvoir appliquer d'un geste les horaires d'un
  jour à tous les autres jours proposés ; les horaires déjà présents sur ces
  jours sont conservés, sans doublon.

**Répondre**

- **FR-008**: Un répondant DOIT cocher des propositions : un jour entier, ou
  un ou plusieurs horaires d'un jour à horaires. Sur un jour à horaires, il
  NE PEUT PAS cocher le jour sans horaire.
- **FR-009**: Les horaires proposés DOIVENT être lisibles sur la page du
  sondage sans interaction préalable (ni survol, ni clic).
- **FR-010**: Un jour qui ne porte qu'un horaire DOIT se cocher et se décocher
  du même geste unique qu'un jour entier.
- **FR-011**: Un jour qui porte plusieurs horaires DOIT, quand le répondant le
  choisit, lui présenter ses horaires sur place, lui permettre de les cocher
  un à un ou tous d'un geste, puis montrer lesquels sont cochés.
- **FR-012**: Une réponse DOIT contenir au moins une proposition (remplace
  « au moins un jour », 001 FR-017).
- **FR-013**: Un horaire DOIT cesser d'être cochable dès que son heure est
  passée, à l'heure de Paris ; il reste visible avec ses votes. Un jour
  entier reste cochable jusqu'à la fin de son jour, comme aujourd'hui.
- **FR-014**: Le système DOIT refuser en entier, côté service, toute réponse
  contenant une proposition qui n'existe pas dans le sondage ou qui est
  passée (étend 001 FR-016).
- **FR-015**: Modifier ou retirer sa réponse (001 FR-019) DOIT porter sur les
  propositions : le répondant retrouve exactement les horaires qu'il avait
  cochés.
- **FR-016**: Un sondage sans aucun horaire DOIT offrir au répondant un
  parcours identique à celui d'avant cette évolution.

**Résultats**

- **FR-017**: Les votes DOIVENT être comptés par proposition : chaque horaire
  a son nombre de votes et sa liste de votants.
- **FR-018**: Sur le calendrier, la pastille d'un jour à horaires DOIT
  afficher le nombre de votes de son horaire le plus choisi ; sans vote, pas
  de pastille. La consultation d'un jour (survol, focus, geste tactile) liste
  les votants horaire par horaire.
- **FR-019**: « Meilleures dates » DOIT classer des propositions, du plus au
  moins voté, la plus proche dans le temps d'abord à égalité, chaque ligne
  portant son jour et, le cas échéant, son heure. Le nombre de lignes
  montrées d'emblée et le repli des autres ne changent pas.
- **FR-020**: Compteurs et votants par horaire DOIVENT suivre la mise à jour
  en direct (001 FR-023) et l'option « résultats visibles avant d'avoir
  voté » (001 FR-049) exactement comme les votes par jour.
- **FR-021**: Le compteur de participants (fonctionnalité 002) NE DOIT PAS
  changer : une réponse compte pour un participant, quel que soit le nombre
  d'horaires cochés.

**Clôture et annonces**

- **FR-022**: Une date retenue (001 FR-026) DOIT être une proposition : sur un
  jour à horaires, le créateur désigne un horaire précis. La limite « une
  seule, sauf option Plusieurs dates retenues » (001 FR-045) se compte en
  propositions.
- **FR-023**: Une proposition horaire retenue DOIT être affichée avec son
  heure partout où une date retenue apparaît : page du sondage, « Mes
  sondages », administration, email d'annonce (001 FR-042).

**Modifier après le partage**

- **FR-024**: Le créateur DOIT pouvoir ajouter des horaires à tout moment à un
  jour proposé, y compris à un jour entier déjà voté. Aucun vote n'est jamais
  supprimé par une modification d'horaires (étend 001 FR-027).
- **FR-025**: Un vote donné pour un jour entier DOIT, si ce jour reçoit
  ensuite des horaires, valoir pour chacun d'eux, y compris ceux ajoutés plus
  tard : son auteur est compté et nommé parmi les votants de chaque horaire,
  et les retrouve tous cochés à son retour. Dès qu'il modifie sa réponse sur
  ce jour, elle ne vaut plus que pour les horaires qu'il a laissés cochés.
- **FR-032**: Le créateur NE DOIT pouvoir retirer qu'un horaire qu'aucun
  répondant n'a coché lui-même au moment du retrait ; les votes hérités d'un
  jour entier (FR-025) ne l'empêchent pas, puisqu'ils restent acquis au jour.
  Un jour dont le dernier horaire est retiré redevient un jour entier et
  garde ses votes de jour entier.
- **FR-026**: Retirer un jour proposé DOIT obéir à la règle actuelle étendue à
  ses horaires : possible seulement si aucune de ses propositions ne porte de
  vote.
- **FR-027**: Un ajout ou un retrait d'horaire DOIT être répercuté en direct
  sur les écrans ouverts et signalé « du nouveau » dans « Mes sondages », au
  même titre qu'un changement de jours (001 FR-044).
- **FR-028**: Seul le créateur DOIT pouvoir modifier les horaires de son
  sondage ; pour tout autre, l'action répond comme si le sondage n'existait
  pas (001 FR-028).

**Transversal**

- **FR-029**: Tout le parcours des horaires (ajout, retrait, choix,
  consultation des votants) DOIT être réalisable au clavier seul et au doigt,
  annoncé aux lecteurs d'écran, lisible dans les deux thèmes et sans
  défilement horizontal sur téléphone.
- **FR-030**: Les heures DOIVENT être affichées à la française sur 24 heures
  (« 19 h », « 19 h 30 »), et la page DOIT indiquer qu'elles sont à l'heure
  de Paris là où des horaires sont proposés.
- **FR-031**: Les sondages créés avant cette évolution DOIVENT rester
  inchangés : mêmes jours, mêmes votes, mêmes dates retenues, même
  comportement.

### Key Entities *(include if feature involves data)*

- **Jour proposé** (existant) : une date calendaire proposée par le créateur.
  Il porte désormais zéro à huit horaires ; sans horaire, il est un jour
  entier.
- **Horaire** (nouveau) : une heure de début (heure et minute, heure de
  Paris) et une durée facultative (5 minutes à 24 heures), rattachées à un
  Jour proposé. L'heure de début est unique pour ce jour. L'heure de fin
  n'est pas une donnée saisie : elle se déduit du début et de la durée.
- **Proposition** (notion) : ce sur quoi on vote et ce qu'on retient. Soit un
  jour entier, soit un horaire d'un jour. Un jour à horaires n'est pas
  lui-même une proposition.
- **Vote** (existant, étendu) : le lien entre une Réponse et une Proposition.
  Le nombre de votes d'une proposition est le nombre de Réponses qui l'ont
  cochée. Un vote de jour entier donné avant que le jour ne reçoive des
  horaires vaut pour tous les horaires de ce jour, tant que son auteur ne
  l'a pas modifié.
- **Date retenue** (existante, étendue) : une Proposition désignée par le
  créateur à la clôture.
- **Réponse** (existante) : inchangée ; elle regroupe les votes d'une
  personne et compte pour un participant.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Un créateur qui ne veut pas d'horaires crée son sondage avec
  exactement le même nombre de gestes qu'avant cette évolution.
- **SC-002**: Un créateur connecté crée le sondage de l'exemple (vendredi
  19 h, samedi 10 h, samedi 16 h) et copie son lien en moins d'une minute.
- **SC-003**: Chaque horaire supplémentaire coûte au créateur au plus trois
  gestes (ouvrir l'ajout, saisir l'heure, confirmer) ; choisir une durée
  courante en ajoute un seul, et ne pas en préciser n'en ajoute aucun.
- **SC-011**: 9 créateurs sur 10 ajoutent sans aide un horaire avec durée du
  premier coup, sans message d'erreur, et savent dire à quelle heure il se
  termine avant de valider.
- **SC-004**: Un répondant sans compte répond au sondage de l'exemple en
  moins d'une minute après ouverture du lien (objectif inchangé de
  001 SC-002).
- **SC-005**: Cocher une proposition demande un geste sur un jour à horaire
  unique, deux au plus sur un jour à plusieurs horaires.
- **SC-006**: 100 % des réponses contenant un horaire non proposé ou passé
  sont refusées, y compris celles envoyées hors de l'interface.
- **SC-007**: 9 testeurs sur 10 désignent sans aide, sur ordinateur comme sur
  téléphone, l'horaire qui rassemble le plus de monde et ceux qui l'ont
  choisi.
- **SC-008**: Un vote sur un horaire apparaît sur les autres écrans ouverts en
  moins de 5 secondes, sans action de leur part.
- **SC-009**: Un sondage de 60 jours portant chacun 3 horaires, avec
  100 répondants, s'affiche complet en moins de 2 secondes sur une connexion
  4G (objectif de 001 SC-005 tenu à charge triplée).
- **SC-010**: Aucun sondage existant ne change d'aspect, de votes ni de
  parcours après la mise en service.

## Assumptions

- **Durée facultative, fin informative** : le créateur choisit une durée,
  jamais exigée ; l'heure de fin en est déduite et sert seulement à
  l'affichage. Elle peut tomber le lendemain. Un horaire cesse d'être
  cochable à son heure de début, qu'il ait une durée ou non.
- **Le vote porte sur l'heure de début** : la durée étant une information,
  deux horaires d'un même jour ne peuvent pas partager la même heure de
  début, et le créateur peut corriger une durée après le partage sans toucher
  aux votes. Pour changer une heure de début, il retire l'horaire (si
  personne ne l'a coché lui-même) et en ajoute un autre.
- **Durées proposées** : la liste des durées courantes (30 min à 4 h) est un
  point de départ, ajustable au plan sans changer l'exigence.
- **Pas d'option de sondage** : « optionnelle » est compris comme « on peut ne
  pas s'en servir », pas comme un réglage à activer. La possibilité d'ajouter
  un horaire est toujours offerte, discrètement, sur chaque jour choisi.
- **Pastille du calendrier = meilleur horaire du jour** : trois personnes à
  10 h et trois autres à 16 h font « 3 », pas « 6 », parce qu'aucun moment de
  ce jour ne réunit six personnes. C'est le nombre utile pour décider.
- **Jour entier déjà voté, convertible** (FR-025) : qui s'est dit disponible
  la journée l'est à tout horaire de cette journée ; son vote vaut donc pour
  chaque horaire ajouté, maintenant ou plus tard, sans action de sa part. Il
  n'est pas prévenu par un email dédié : le signalement « du nouveau » de
  « Mes sondages » suffit, et il peut corriger sa réponse.
- **Fuseau unique** : toutes les heures sont à l'heure de Paris, comme
  « aujourd'hui » dans le reste du service ; aucune conversion vers le fuseau
  du visiteur.
- **Vote binaire conservé** : on coche ou non un horaire ; pas de « peut-être »
  ni de préférence graduée.
- **Bornes** : 8 horaires au plus par jour ; la limite de 366 jours proposés
  ne change pas. Les limites anti-abus existantes (créations, réponses par
  heure) s'appliquent telles quelles.
- **Conservation inchangée** : un sondage reste supprimé 12 mois après son
  dernier jour proposé ; un horaire n'est pas une donnée personnelle et
  n'appelle aucune mention nouvelle dans la politique de confidentialité.
- **Emails** : seul l'email d'annonce des dates retenues change (il porte
  l'heure). Le résumé des nouvelles réponses au créateur ne détaille pas les
  horaires cochés.
- **Page d'accueil** : la démonstration animée reste sur des jours entiers ;
  mettre en avant les horaires sur l'accueil est hors périmètre.
- **Hors périmètre** : export vers un agenda, rappel avant l'heure retenue,
  horaires récurrents enregistrés d'un sondage à l'autre, saisie directe
  d'une heure de fin, évènement de plus de 24 heures, conversion de fuseau.
- **Briques réutilisées** : calendrier, mise à jour en direct, règles de
  clôture et de modification des jours existants sont étendus, non remplacés.
