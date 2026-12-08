# Choix d'horaires

_Source : spécification 003, décembre 2026 (`specs/003-choix-horaires/`)._

## Décision

Un jour proposé peut porter des horaires, jusqu'à huit (`POLL_LIMITS.maxSlotsPerDay`), et l'on vote alors pour un horaire. Un jour sans horaire reste un jour entier : il n'y a pas deux sortes de sondages, et un sondage où personne n'en ajoute se crée, se remplit et s'affiche comme avant. Ce sur quoi on vote est une **proposition** - un jour entier, de clé `AAAA-MM-JJ`, ou un horaire, de clé `AAAA-MM-JJTHH:MM` -, et c'est aussi ce que l'on retient à la clôture.

Un horaire est une heure de **début**, en minutes depuis minuit à Paris, et une durée facultative de cinq minutes à vingt-quatre heures (`poll_slot`, migration `0006_poll_slots`). Le début fait son identité : pas deux fois la même heure le même jour, quelle que soit la durée. La durée n'est qu'une information : le créateur la saisit, l'heure de fin s'en déduit à l'affichage - « 19 h - 22 h », « 22 h - 2 h le lendemain » - et n'est jamais stockée ; elle se corrige même sur un horaire déjà voté. L'heure de début, elle, ne se modifie pas : on retire, puis on ajoute.

Un vote porte un horaire, ou n'en porte pas (`vote.poll_slot_id`). Sans horaire, c'est un vote de jour entier, et si son jour reçoit des horaires il **vaut pour chacun d'eux, à la lecture** (`buildAvailability`, `src/lib/availability.ts`) : ajouter un horaire n'écrit jamais dans les votes, et retirer tous les horaires d'un jour le rend entier avec ses votes intacts. Ce vote hérité devient un vote par horaire le jour où son auteur renvoie sa réponse en ayant décoché un horaire de ce jour (`resolveVotes`, `src/lib/poll-rules.ts`) ; tant qu'il les renvoie tous cochés, il reste entier, et un horaire ajouté plus tard lui est encore attribué.

Le créateur ajoute des horaires à tout moment, y compris à un jour entier déjà voté. Il ne retire qu'un horaire qu'aucun répondant n'a coché lui-même - un vote hérité ne l'en empêche pas - et qui n'est pas retenu (`changePollSlots`, `src/server/polls/edit.ts`) : le retrait est conditionnel dans l'ordre même, et une clé différée le rattrape, comme pour les jours (décision 027).

Sur le calendrier, la pastille d'un jour à horaires compte les votes de son horaire **le plus choisi**, et sa bulle détaille chaque horaire. « Meilleures dates » classe des propositions.

Un horaire cesse d'être cochable à son heure de début, à l'heure de Paris (`isSlotPast`, `src/lib/slots.ts`) ; un jour entier, à la fin de son jour, comme avant. À la mise à jour d'une réponse, un vote sur une proposition passée est **conservé**.

À la création, les horaires se saisissent dans un bloc replié, « Préciser des horaires (facultatif) », sous le calendrier (`SlotEditor`) : « Début » est un champ de texte qui comprend « 19 », « 19h30 », « 19:30 » ou « 1930 » ; la durée se choisit d'une touche parmi six, ou se tape ; « Fin : … » s'écrit à mesure. À la réponse, les horaires se lisent dans une liste « Horaires proposés », toujours visible sous le calendrier ; un jour à un seul horaire se coche d'un clic au calendrier, un jour à plusieurs y déplie ses horaires, sous la grille.

## Pourquoi

Proposer « vendredi 19 h, samedi 10 h ou samedi 16 h » demandait trois sondages, ou une description que personne ne lisait. Porter l'horaire par le jour, et non par un mode du sondage, tient la contrainte de départ : ne rien alourdir. Qui ne veut pas d'horaires ne voit qu'une ligne repliée de plus.

Qui s'est dit disponible un jour l'est à toute heure de ce jour : refuser d'ajouter des horaires à un jour déjà voté aurait obligé à recréer le sondage, et recopier ses votes dans chaque horaire aurait figé une liste que le créateur complète encore. Compter le vote à la lecture règle les deux, et tient par construction la règle « aucun vote n'est supprimé par une modification ».

Trois personnes à 10 h et trois autres à 16 h ne font pas six personnes réunies : la pastille dit le nombre utile pour décider.

Le sélecteur d'heure du navigateur impose heures puis minutes, s'affiche sur douze heures selon le système et refuse « 19 » seul. Un champ de texte lu par une fonction pure (`parseClock`) se tape plus vite, se teste sans navigateur et garde la saisie fautive à l'écran avec son explication.

Les heures sont des heures murales de Paris, comparées sans instant, comme les jours (décision 017) : un sondage créé en hiver pour l'été garde l'heure qu'on y a écrite.

## Limite connue

- Un jour de changement d'heure, l'heure de fin affichée suit l'horloge murale : elle peut différer d'une heure de la durée réelle.
- Dans le panneau du créateur, les horaires se posent sur les jours **enregistrés** : un jour tout juste ajouté au calendrier s'enregistre d'abord.
- Une réponse nouvelle qui coche tous les horaires d'un jour dit des heures : un horaire ajouté ensuite ne lui est pas attribué, à la différence d'un vote donné quand le jour était entier.
- Les répondants ne sont pas prévenus par email qu'un jour a reçu des horaires : « du nouveau » le signale dans « Mes sondages », aux seuls comptes.
- Une page restée ouverte peut montrer cochable un horaire qui vient de passer : le serveur le refuse.
- Les champs de formulaire `days` et `retainedDays` gardent leur nom, et portent désormais des propositions.
- « Meilleures dates » n'écrit pas plus de soixante lignes, repli compris (`POLL_LIMITS.bestDaysListed`) : au-delà, elle dit combien il en reste, et leurs votes se lisent au calendrier. Un sondage de soixante jours à trois horaires ne tenait sinon plus son délai d'affichage (SC-009). La règle vaut aussi pour un sondage de jours entiers de plus de soixante jours votés.
