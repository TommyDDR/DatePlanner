# Résultats visibles avant d'avoir voté

_Source : évolution après la version 0.10.0, décembre 2026._

## Décision

Une option du sondage, « Résultats visibles avant d’avoir voté », activée par défaut, se choisit à la création et se change dans les options du panneau du créateur (`poll.results_before_vote`). Désactivée, qui n'a pas encore répondu ne voit rien des votes des autres : ni pastille sur le calendrier, ni infobulle des votants, ni liste « Qui est disponible ? », remplacée par une phrase qui dit que les réponses s'afficheront une fois la sienne enregistrée. Sa réponse donnée, il voit tout ; retirée, tout se masque de nouveau.

Voient toujours les résultats : le créateur, qui a répondu - sous son compte, ou sur cet appareil sans session -, et tout le monde dès que le sondage n'accepte plus de réponse, clos ou tous jours passés. La règle est une fonction pure, `seesResults` (`src/lib/poll-rules.ts`), appliquée au rendu serveur de la page (`src/app/s/[publicId]/page.tsx`) : masquée, la synthèse ne quitte pas le serveur.

Le compteur de participants (décision 047) et les dates retenues restent visibles de tous. Changer l'option relit les pages ouvertes (`poll`) sans signaler « du nouveau ».

## Pourquoi

Voir les votes des autres avant de répondre oriente la réponse : on se range au jour qui mène, ou on s'abstient parce qu'il semble joué. Certains créateurs veulent des disponibilités données sans cette influence. Activée par défaut, l'option laisse les sondages existants et le cas courant tels qu'ils étaient.

Un sondage qui n'accepte plus de réponse n'a plus de vote à influencer, et qui n'y a pas répondu ne pourrait plus jamais en voir le résultat, date retenue comprise : il se montre donc à tous. Le compteur ne dit pas quel jour mène ; le masquer aurait défait la spécification 002 sans rien protéger. Décider au rendu serveur, et non masquer dans le navigateur, tient la constitution II : le flux en direct ne porte toujours aucune donnée, et la page relue applique la même règle.

## Limite connue

Une réponse sans compte suffit à voir les résultats, et se retire ensuite : l'option écarte l'influence ordinaire, pas un visiteur décidé à regarder. Exiger un compte (FR-040) ne change pas cette limite, seulement son coût.
