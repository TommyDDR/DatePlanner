# Contrat — pages (choix d'horaires)

Écarts par rapport à [001 pages](../../001-date-poll/contracts/pages.md). Aucune
adresse nouvelle. Un sondage sans aucun horaire rend exactement ce qu'il rend
aujourd'hui (FR-016, FR-031).

## Écriture d'une heure (FR-030)

| Donnée | Rendu |
|---|---|
| heure ronde | « 19 h » |
| heure et minutes | « 19 h 30 », « 9 h 05 » |
| horaire avec durée | « 19 h - 22 h » |
| fin après minuit | « 22 h - 2 h le lendemain » |
| proposition, forme longue | « samedi 12 décembre 2026 à 16 h », « … de 16 h à 18 h » |
| proposition, forme courte | « sam. 12 déc. · 16 h », « sam. 12 déc. · 16 h - 18 h » |

Partout où des horaires sont proposés, la mention « Heures de Paris » figure une
fois, près d'eux.

## `/nouveau` — éditeur d'horaires (FR-001 à FR-007, FR-035)

Sous le calendrier « Jours proposés », un bloc repliable **« Préciser des
horaires (facultatif) »**, fermé par défaut ; il porte en résumé le nombre
d'horaires saisis. Fermé et vide, la création se fait avec les gestes
d'aujourd'hui (SC-001).

Ouvert :

- sans jour choisi : « Choisissez d'abord vos jours dans le calendrier. » ;
- une ligne par jour choisi, dans l'ordre du calendrier : le jour
  (« sam. 12 déc. »), ses horaires en étiquettes triées, puis
  **« Ajouter un horaire »** ; un jour sans horaire dit « Journée entière » ;
- une étiquette d'horaire est un bouton : l'activer rouvre le formulaire,
  début figé, pour changer sa durée ; à côté, un bouton de retrait (« Retirer
  16 h du samedi 12 décembre » pour un lecteur d'écran) ;
- dès qu'un jour a un horaire et qu'il y a d'autres jours : **« Appliquer à
  tous les jours »** sur sa ligne ; le résultat est annoncé (« 19 h ajouté à
  4 jours ») ;
- retirer un jour du calendrier retire sa ligne et ses horaires.

**Formulaire d'un horaire**, ouvert dans la ligne du jour :

| Élément | Contrat |
|---|---|
| champ **« Début »** | libellé visible ; aide sous le champ : « Par exemple 19h ou 19h30 » ; clavier numérique sur téléphone ; accepte « 19 », « 19h », « 19 h », « 19:30 », « 19h30 », « 19.30 », « 1930 » |
| groupe **« Durée (facultatif) »** | boutons « 30 min », « 1 h », « 1 h 30 », « 2 h », « 3 h », « 4 h », « Autre » ; un seul actif, un second appui le désactive ; « Autre » ouvre un champ « Durée » (« 2h30 », « 150 », « 45 min ») |
| ligne **« Fin : … »** | région polie, sous les champs ; vide sans durée ; « Fin : 22 h », « Fin : 2 h le lendemain » ; recalculée à chaque changement |
| bouton **« Ajouter »** | la touche Entrée dans un champ fait de même ; après l'ajout, le formulaire reste ouvert, vide, focus sur « Début », pour enchaîner |
| bouton **« Fermer »** | Échap fait de même ; le focus revient sur « Ajouter un horaire » |

Erreurs, à côté du champ fautif, reliées par `aria-describedby`, saisie
conservée :

| Cas | Message |
|---|---|
| heure illisible | « Heure non comprise. Écrivez par exemple 19h ou 19h30. » |
| heure hors bornes | « Une heure va de 0 h à 23 h 59. » |
| heure inexistante ce jour-là | « Cette heure n'existe pas ce jour-là (changement d'heure). » |
| heure déjà passée aujourd'hui | « Cette heure est déjà passée. » |
| même début déjà présent | « Ce jour propose déjà 19 h. » |
| neuvième horaire | « Un jour propose au plus 8 horaires. » (le bouton « Ajouter un horaire » est alors désactivé, avec cette explication) |
| durée illisible ou hors bornes | « La durée va de 5 minutes à 24 heures. Écrivez par exemple 2h ou 1h30. » |

Chaque horaire part dans un champ caché `slots` (`SlotSpec`,
[server-actions](server-actions.md)).

## `/s/{publicId}` — pour tous

- **Calendrier** : un jour à horaires porte une courte mention sous son
  numéro : son heure s'il n'en a qu'une (« 19 h »), sinon leur nombre
  (« 3 hor. », lu « 3 horaires »). Sa pastille compte les votes de son horaire
  le plus choisi (FR-018). Sa bulle (survol, focus clavier, appui long) liste
  les votants **par horaire**, chacun avec son nombre ; au-delà de vingt noms
  par horaire, « et N autres ».
- **« Meilleures dates »** : une ligne par proposition votée, en forme courte ;
  ordre, cinq premières montrées, repli des autres, pastilles dorée et jade,
  « le plus choisi », « date retenue » : inchangés (FR-019). Le repli dit
  « Voir les N autres propositions » dès que le sondage a un horaire.
- **Bandeau « Sondage clos »** : chaque date retenue en forme longue, heure
  comprise (FR-023).
- **Résultats masqués avant le vote** : jours, horaires et durées restent
  affichés ; aucun vote ni votant par horaire ne quitte le serveur (FR-020).

## `/s/{publicId}` — formulaire de réponse (FR-008 à FR-016)

| Élément | Contrat |
|---|---|
| jour entier | inchangé |
| jour à **un** horaire | se coche et se décoche du même geste qu'un jour entier, au calendrier comme dans la liste |
| jour à **plusieurs** horaires, au calendrier | l'activer (clic, tape, Entrée ou Espace) déplie un volet DANS le calendrier, sous la grille, à sa largeur : son nom, une case par horaire, « Tout cocher » / « Tout décocher », « Fermer ». Échap le referme et rend le focus au jour ; activer le jour de nouveau aussi. Le jour ouvert porte un anneau. Sa mention dit combien de ses horaires sont cochés (« 1/2 », lu « 1 horaire sur 2 choisi ») |
| gestes de groupe (glissé, jour de la semaine, semaine) | cochent tous les horaires des jours touchés, ou les décochent tous si le premier jour était coché |
| liste **« Horaires proposés »**, sous le calendrier | toujours visible dès qu'un jour à venir a un horaire ; une ligne par jour : le jour, puis une case par horaire (heure, durée, et son nombre de votes si les résultats sont visibles), et « Tout cocher » à partir de deux ; les sept premiers jours montrés, les suivants repliés (« Voir les N autres jours ») ; même état que le calendrier |
| horaire passé | montré, barré, non cochable, avec ses votes ; s'il était coché par ce répondant, il le reste et le dit (« choisi, passé ») |
| texte d'aide | « Cochez les jours et les horaires qui vous conviennent. » |
| à la validation | chaque proposition cochée part dans un champ caché `days` (le nom d'avant, pour un jour entier comme pour un horaire) |
| retour sur le sondage | les propositions de la réponse sont cochées ; un vote de jour entier sur un jour devenu à horaires les montre tous cochés (FR-025) |

Refus affichés sous le calendrier, saisie conservée : « Choisissez au moins un
jour ou un horaire. », « Un des jours ou horaires choisis ne fait plus partie
du sondage. », « Un horaire déjà passé ne peut pas être choisi. »

En consultation (sondage clos, tout passé, compte exigé) : même calendrier et
même liste, sans case à cocher.

## `/s/{publicId}` — panneau du créateur

- **Horaires** (nouvelle section, sous « Jours proposés ») : le même éditeur
  que `/nouveau`, sur les jours **enregistrés** et à venir du sondage, envoyé
  d'un bloc par « Enregistrer les horaires » (`changePollSlots`). Un horaire
  coché par un répondant ou retenu est verrouillé : gris, sans retrait, durée
  modifiable, avec la raison (« choisi par 2 répondants », « date retenue »).
  Un jour entier déjà voté accepte des horaires ; une note le précise :
  « Les 3 personnes disponibles ce jour-là compteront pour chaque horaire. »
  Un jour ajouté au calendrier et pas encore enregistré n'y figure pas :
  « Enregistrez les jours pour leur donner des horaires. »
- **Refus `SLOT_HAS_VOTES`** : message nommant l'horaire, page relue, l'horaire
  passe au gris.
- **Clore / dates retenues** : le calendrier de choix est inchangé pour les
  jours entiers et les jours à un horaire. Un jour à plusieurs horaires choisi
  fait apparaître, sous le calendrier, ses horaires avec leurs votes : boutons
  radio en choix simple, cases avec « Plusieurs dates retenues » ; le plus
  voté est présélectionné. « Les plus choisis » propose des propositions, en
  forme courte. Chaque proposition retenue part dans un champ caché `retainedDays`.

## `/mes-sondages`, `/admin/sondages`

Les dates retenues s'écrivent comme avant en forme longue, heure comprise
(« samedi 12 décembre 2026 de 16 h à 18 h », FR-023). Rien d'autre ne change :
les horaires proposés n'y sont pas détaillés.

## Accessibilité (FR-029)

- Chaque case d'horaire est une vraie case à cocher, nommée par son jour et son
  heure (« samedi 12 décembre, 16 h à 18 h, 2 votes »).
- Le volet d'un jour est un groupe nommé, non modal ; le clavier y entre à
  l'ouverture et en sort par Échap ou Tab.
- Les états « partiel », « passé », « verrouillé » sont dits, pas seulement
  peints ; contrastes des jetons existants, contrôle axe dans les deux thèmes.
- À 320 px de large : cases d'horaire sur plusieurs lignes, cibles d'au moins
  44 px, aucun défilement horizontal.
