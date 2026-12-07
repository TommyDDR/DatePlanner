# « Meilleures dates » : cinq jours, le reste replié

_Source : évolution après la version 0.10.0, décembre 2026._

## Décision

La liste « Qui est disponible ? » (décisions 009 et 031) devient « Meilleures dates ». Elle ne montre d'emblée que les cinq jours les plus votés (`POLL_LIMITS.bestDaysShown`, `bestDays` dans `src/lib/availability.ts`), dans l'ordre inchangé : du plus voté au moins voté, le plus proche d'abord à égalité. Les autres jours votés se déplient sous un « Voir les N autres dates », fermé par défaut, au même format. Jusqu'à cinq jours votés, rien n'est replié.

Chaque ligne se resserre : la date s'écrit en abrégé (« sam. 12 déc. »), la forme longue restant lue par les lecteurs d'écran, et les votants se nomment jusqu'à huit (`POLL_LIMITS.listVotersShown`), puis « et N autres ». Pastilles dorée et jade, « le plus choisi », « date retenue » et la phrase des résultats masqués (décision 048) ne changent pas.

## Pourquoi

Une ligne par jour voté répétait le calendrier sur toute la hauteur de la page : un sondage de quarante jours déroulait quarante lignes, et plus personne ne les lisait. La question à laquelle la liste répond est « quel jour ? » ; les cinq premiers y suffisent, et les pastilles du calendrier portent le reste.

La liste n'est pas supprimée : au doigt, les votants d'un jour ne se liraient plus que par un appui long que rien n'annonce (décision 036), et un lecteur d'écran n'aurait plus d'endroit où tout lire d'un trait. Le repli est un `<details>` natif : sans JavaScript, il se manœuvre au clavier, et une relecture en direct de la page le laisse dans l'état où le visiteur l'a mis.

## Limite connue

Au-delà de huit votants, la ligne d'un jour ne les nomme plus tous ; l'infobulle du calendrier en montre jusqu'à vingt.
