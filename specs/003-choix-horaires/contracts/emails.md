# Contrat — emails (choix d'horaires)

Écart par rapport à [001 emails](../../001-date-poll/contracts/emails.md) : seul
`RETAINED_DAY` change (FR-023). `OWNER_DIGEST` ne détaille pas les horaires
cochés.

| Modèle | Changement |
|---|---|
| `RETAINED_DAY` | **Charge** : `{ days: ChoiceKey[] }`, triée - la clé garde son nom, elle porte désormais des propositions. Une annonce plus ancienne encore (`{ day }`) reste lue. **Objet**, une date : « Date retenue pour « {titre} » : {jour en toutes lettres} à {heure} » ; plusieurs : inchangé. **Contenu** : chaque date en forme longue - « le samedi 12 décembre 2026 à 16 h », « … de 16 h à 18 h », « … de 22 h à 2 h le lendemain » -, suivie une fois de « (heure de Paris) » quand une date au moins porte une heure. **Annulation au départ** : sondage rouvert, ou propositions retenues différentes de celles annoncées. |

L'heure et la durée sont relues en base **au départ** : une durée corrigée
entre la clôture et l'envoi part juste, sans nouvelle annonce (la durée est une
information, FR-036).
