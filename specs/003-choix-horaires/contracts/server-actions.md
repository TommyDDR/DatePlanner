# Contrat — actions serveur (choix d'horaires)

Écarts par rapport à [001 server-actions](../../001-date-poll/contracts/server-actions.md).
Tout ce qui n'est pas cité ici est inchangé : forme des résultats, vérification
du droit dans la requête d'écriture, événement publié **après** la transaction,
emails mis en file **dans** la transaction, version du sondage avancée pour ce
que voit un participant.

## Types communs

```ts
type Day = string;            // AAAA-MM-JJ
type SlotKey = string;        // AAAA-MM-JJTHH:MM          un horaire
type ChoiceKey = Day | SlotKey; //                          une proposition
type SlotSpec = string;       // AAAA-MM-JJTHH:MM          horaire sans durée
                              // AAAA-MM-JJTHH:MM/minutes  horaire avec durée (5 à 1440)
```

`HH` de `00` à `23`, `MM` de `00` à `59`, toujours sur deux chiffres. Un jour à
horaires n'a pas de `ChoiceKey` de jour : l'envoyer est une erreur.

## Erreur ajoutée

```ts
| { code: 'SLOT_HAS_VOTES'; slot: SlotKey }  // retrait d'un horaire coché par un répondant
```

## Sondages (créateur)

| Action | Entrée | Succès | Erreurs | FR |
|---|---|---|---|---|
| `createPoll` | entrée de 001, plus `slots: SlotSpec[]` (facultatif, vide par défaut) : chaque horaire sur un jour de `days`, heure réelle à Paris et non passée, pas deux débuts identiques le même jour, ≤ 8 par jour | `{ publicId }` ; jours et horaires créés ensemble | `VALIDATION` (champ `slots` ; le moindre horaire invalide refuse toute la création), `RATE_LIMITED` | FR-001 à FR-006 |
| `changePollSlots` (**nouvelle**) | `publicId`, `add: SlotSpec[]`, `remove: SlotKey[]`, `durations: SlotSpec[]` (horaires existants dont la durée change ; sans `/minutes` : durée retirée) | tout ou rien : horaires ajoutés, retirés, durées changées ; publie `poll`, avance la version | `VALIDATION` (heure invalide, inexistante ou passée ; doublon ; plus de 8 ; durée hors bornes ; jour retenu « entier » ; horaire retenu à retirer), `SLOT_HAS_VOTES` (la page est relue), `NOT_FOUND` (sondage absent ou refusé, jour ou horaire étranger au sondage) | FR-024, FR-025, FR-027, FR-028, FR-032, FR-036 |
| `changePollDays` | inchangée | inchangée ; un jour retiré emporte ses horaires. Un jour portant un vote, de jour entier ou sur un de ses horaires, reste irretirable | inchangées | FR-026 |
| `closePoll` | `publicId`, `retainedDays: ChoiceKey[]` (le champ garde son nom, il porte désormais des propositions ; propositions du sondage ; une au plus sans `multipleRetainedDays` ; aucune : clos sans date) | `CLOSED` ; annonce mise en file s'il y a des dates | `VALIDATION` (champ `retainedDays` : clé étrangère au sondage, jour à horaires sans heure, plusieurs sans l'option), `NOT_FOUND` | FR-022, FR-023 |
| `setRetainedDays` | `publicId`, `retainedDays: ChoiceKey[]` (mêmes règles) | dates changées ; annonce si elles changent et qu'il en reste | idem | FR-022, FR-023 |

`changePollSlots` — garanties :

- s'exécute sous le verrou exclusif du sondage (`lockOwnedPoll`) : un vote ne
  se glisse pas entre la vérification et le retrait ;
- chaque retrait est conditionnel dans l'ordre même (`NOT EXISTS` un vote
  **explicite** sur l'horaire) ; la clé différée de `vote` le rattrape à la
  validation ;
- un vote de jour entier n'empêche ni l'ajout (FR-024) ni le retrait (FR-032)
  d'un horaire de son jour, et n'est jamais écrit ni supprimé par cette action ;
- une durée se change même sur un horaire coché ou retenu (FR-036) ; l'heure de
  début ne se change pas : retirer, puis ajouter.

## Réponses (répondant)

| Action | Entrée | Succès | Erreurs | FR |
|---|---|---|---|---|
| `submitResponse` | `publicId`, `days: ChoiceKey[]` (le champ garde son nom, il porte désormais des propositions ; ≥ 1), `pseudonym?` | réponse créée ou mise à jour selon `resolveVotes` ([data-model](../data-model.md)) : votes sur propositions passées conservés, vote de jour entier gardé si tous les horaires cochables du jour sont envoyés | `VALIDATION` (champ `days` : clé mal formée, proposition absente, clé de jour sur un jour à horaires, proposition passée, aucune ⇒ refus total), `POLL_CLOSED`, `ACCOUNT_REQUIRED`, `RATE_LIMITED`, `NOT_FOUND` | FR-008, FR-012 à FR-015, FR-025 |
| `withdrawResponse` | inchangée | inchangée | inchangées | |

Garanties ajoutées : la revérification de chaque proposition, heure comprise, a
lieu dans la transaction qui écrit les votes, sur l'horloge de Paris lue par le
serveur ; un horaire retiré par le créateur pendant la saisie refuse la réponse
en entier (« Un des horaires choisis ne fait plus partie du sondage. »).

## Messages de validation ajoutés

| Erreur | Message |
|---|---|
| `invalid_slot` | « Un des horaires est invalide. » |
| `unreal_time` | « Cette heure n'existe pas ce jour-là (changement d'heure). » |
| `past_slot` | « Un horaire déjà passé ne peut pas être choisi. » |
| `duplicate_slot` | « Ce jour propose déjà cet horaire. » |
| `too_many_slots` | « Un jour propose au plus 8 horaires. » |
| `invalid_duration` | « La durée va de 5 minutes à 24 heures. » |
| `no_choice` (à la réponse, sur un sondage qui a des horaires ; un sondage de jours entiers garde `no_day`, « Choisissez au moins un jour. ») | « Choisissez au moins un jour ou un horaire. » |
| `not_proposed` | « Un des jours ou horaires choisis ne fait plus partie du sondage. » |
| `SLOT_HAS_VOTES` | « {jour} à {heure} vient d'être choisi par un répondant : cet horaire ne peut plus être retiré. » |
