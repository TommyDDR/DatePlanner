# Phase 1 — Modèle de données : choix d'horaires

**Spec** : [spec.md](spec.md) · **Plan** : [plan.md](plan.md) ·
**Recherche** : [research.md](research.md)

Une table nouvelle, deux tables étendues, une migration (`0006_poll_slots`).
Le reste du modèle de la fonctionnalité 001
([data-model](../001-date-poll/data-model.md)) est inchangé. Aucune donnée
existante n'est réécrite (FR-031).

## Tables

### `poll_slot` (nouvelle) — un horaire d'un jour proposé

| Colonne | Type | Règle |
|---------|------|-------|
| `id` | UUID | clé primaire |
| `poll_day_id` | UUID | → `poll_day(id)`, `ON DELETE CASCADE` |
| `start_minute` | SMALLINT | heure de début, minutes depuis minuit à Paris ; `CHECK 0..1439` (FR-003) |
| `duration_minutes` | SMALLINT, nul | durée ; `CHECK` nul ou `5..1440` (FR-034) |

- `UNIQUE (poll_day_id, start_minute)` : pas deux horaires de même début le
  même jour (FR-004).
- `UNIQUE (poll_day_id, id)` : cible des clés composées de `vote` et
  `retained_day`.
- Au plus 8 lignes par jour (FR-004) : tenu par le serveur, sous le verrou du
  créateur.
- Un jour sans ligne est un **jour entier**. Le dernier horaire retiré, le
  jour le redevient (FR-032).

### `vote` (étendue)

| Colonne | Changement |
|---------|------------|
| `id` | **nouvelle**, UUID, clé primaire (remplace `(response_id, poll_day_id)`) |
| `poll_slot_id` | **nouvelle**, UUID, nulle |
| `response_id`, `poll_day_id` | inchangées |

- `poll_slot_id` nulle : **vote de jour entier**. Renseignée : **vote
  explicite** sur cet horaire.
- Unicité, par deux index partiels (migration écrite à la main) :
  `(response_id, poll_day_id) WHERE poll_slot_id IS NULL` et
  `(response_id, poll_slot_id) WHERE poll_slot_id IS NOT NULL`.
- Clé composée `(poll_day_id, poll_slot_id) → poll_slot(poll_day_id, id)`,
  `NO ACTION`, `DEFERRABLE INITIALLY DEFERRED` : l'horaire est un horaire de
  ce jour, et un horaire coché ne se retire pas seul (décision 027).
- Une réponse porte, pour un jour donné, **soit** un vote de jour entier,
  **soit** des votes explicites : tenu par l'écriture (`resolveVotes`), qui
  remplace les votes d'un jour en bloc dans la transaction.

### `retained_day` (étendue)

| Colonne | Changement |
|---------|------------|
| `id` | **nouvelle**, UUID, clé primaire (remplace `(poll_id, poll_day_id)`) |
| `poll_slot_id` | **nouvelle**, UUID, nulle |
| `poll_id`, `poll_day_id`, `poll_status` | inchangées |

- Mêmes index partiels (`poll_id` à la place de `response_id`) et même clé
  composée différée vers `poll_slot`.
- Sur un jour à horaires, `poll_slot_id` est toujours renseignée (FR-022) :
  tenu par `applyTransition`.
- La relation `PollDay.retained` devient une liste : un jour peut porter deux
  horaires retenus quand le sondage le permet (001 FR-045).

## Notions dérivées (modules purs)

### Clé de proposition

| Proposition | Clé | Exemple |
|-------------|-----|---------|
| jour entier | `AAAA-MM-JJ` | `2026-12-11` |
| horaire | `AAAA-MM-JJTHH:MM` | `2026-12-12T16:00` |

Triée comme du texte, une liste de clés est chronologique. Un jour à horaires
n'a **pas** de clé de jour : il n'est pas une proposition (FR-008, FR-022).

À la création et à l'édition, un horaire s'écrit avec sa durée :
`AAAA-MM-JJTHH:MM` (sans durée) ou `AAAA-MM-JJTHH:MM/minutes`.

### Vote effectif

Ce qu'une réponse vaut, tel que la synthèse et le formulaire le lisent :

| Vote stocké | Jour | Propositions qu'il vaut |
|-------------|------|-------------------------|
| jour entier | sans horaire | le jour |
| jour entier | à horaires | **chaque** horaire du jour, y compris ajouté plus tard (FR-025) |
| explicite | à horaires | cet horaire |

### Écriture d'une réponse — `resolveVotes` (FR-012 à FR-015, FR-025)

Entrées : les votes existants de la réponse, les clés envoyées, la structure
du sondage (jours, horaires), l'horloge de Paris. Par jour :

| Jour | Vote existant | Envoi | Votes écrits |
|------|---------------|-------|--------------|
| entier, à venir | — ou entier | clé du jour présente / absente | entier / aucun |
| entier, passé | entier | (non renvoyable) | entier, conservé |
| à horaires | aucun ou explicites | horaires cochés | explicites : cochés + ceux déjà passés que la réponse portait |
| à horaires | entier (hérité) | **tous** les horaires encore cochables | entier, conservé |
| à horaires | entier (hérité) | une partie seulement | explicites : cochés + horaires passés du jour |
| à horaires, tous passés | entier ou explicites | (non renvoyable) | conservés |

Refus de toute la réponse : clé mal formée, proposition absente du sondage,
clé de jour sur un jour à horaires, proposition passée, aucune clé envoyée.

### Passé

| Proposition | Passée quand |
|-------------|--------------|
| jour entier | son jour est strictement antérieur à aujourd'hui (inchangé) |
| horaire | son jour est antérieur, ou c'est aujourd'hui et son heure de début est atteinte (FR-013) |

Un sondage accepte des réponses s'il est ouvert et qu'une proposition au moins
n'est pas passée.

### Heure de fin (FR-033)

`fin = (début + durée) mod 1440`, suffixe « le lendemain » si
`début + durée ≥ 1440`. Jamais stockée.

| Début | Durée | Affichage |
|-------|-------|-----------|
| 19 h | — | 19 h |
| 19 h | 3 h | 19 h - 22 h |
| 19 h 30 | 1 h 30 | 19 h 30 - 21 h |
| 22 h | 4 h | 22 h - 2 h le lendemain |
| 0 h | 24 h | 0 h - 0 h le lendemain |

### Synthèse (FR-017 à FR-019)

- **Par proposition** : nombre de votes effectifs, votants triés par nom.
- **Par jour** (pastille du calendrier) : le nombre de votes de sa proposition
  la plus choisie ; votants groupés par horaire. Jour entier : inchangé.
- **« Meilleures dates »** : propositions du plus au moins voté ; à égalité,
  clé croissante.

## Règles du créateur

| Geste | Condition | Refus |
|-------|-----------|-------|
| ajouter un horaire | jour du sondage ; heure valide, réelle à Paris, non passée ; pas de doublon de début ; ≤ 8 par jour ; jour non retenu « entier » | `VALIDATION` |
| ajouter un horaire à un jour entier voté | toujours permis (FR-024) | — |
| changer ou retirer une durée | toujours permis, même voté ou retenu (FR-036) | `VALIDATION` si hors bornes |
| retirer un horaire | aucun vote **explicite** dessus, non retenu (FR-032) | `SLOT_HAS_VOTES`, `VALIDATION` |
| retirer un jour | aucun vote sur le jour, entier ou explicite ; non retenu (FR-026, règle existante) | `DAY_HAS_VOTES` |
| retenir une proposition | sondage clos ; clé de proposition du sondage ; une seule sans l'option | `VALIDATION` |

## Transitions d'état

Celles de 001 (`OPEN` ⇄ `CLOSED`), inchangées. `PollState.retainedDays`
devient `retained` : des clés de proposition. Rouvrir efface toujours les
dates retenues.

## Migration `0006_poll_slots`

1. créer `poll_slot`, ses contraintes et index ;
2. `vote` : ajouter `id` (valeur générée pour les lignes existantes) et
   `poll_slot_id` ; remplacer la clé primaire ; créer les deux index partiels
   et la clé composée différée ;
3. `retained_day` : de même.

Aucune ligne existante n'est modifiée au-delà de l'`id` généré : chaque vote
et chaque date retenue existants gardent `poll_slot_id` nulle, donc leur sens
de jour entier. Retour arrière : possible tant qu'aucun horaire n'a été créé.

## Conservation et données personnelles

Un horaire n'est pas une donnée personnelle. Il disparaît avec son jour, donc
avec son sondage (cascade) ; les durées de conservation ne changent pas, ni
la politique de confidentialité.
