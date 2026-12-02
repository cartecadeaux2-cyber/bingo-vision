# Moteur de bingo

Le moteur est dans `src/bingo/engine.ts` et `src/game/model.ts`. Il est testé sans caméra.

Une ligne est complète quand toutes ses cases numérotées sont masquées. Une ligne sans numéro ne compte pas. Un carton sans aucun numéro ne gagne pas.

Pour les phases 1 et 2, le reste à faire est la somme des cases manquantes sur les meilleures lignes encore incomplètes nécessaires à l’objectif. Exemple en phase 2 : une ligne déjà pleine, une autre à une case, la troisième loin : il reste 1. En phase 2, une seule ligne presque finie ne déclenche pas « plus qu’un », parce qu’il manque encore une deuxième ligne.

En phase 3, le reste est le nombre de cases numérotées non masquées.

`remaining = 1` annonce « plus qu’un ». `remaining = 0` annonce le bingo et fait avancer la phase. Les marques restent sur le même `cardId`.

Les événements `CASE_MARKED`, `LINE_COMPLETED`, `BINGO`, `FULL_CARD` et `PHASE_CHANGED` ont une clé stable. Les rejouer ne les réémet pas. Retirer une pièce émet `CASE_UNMARKED` sans revenir en arrière sur une phase déjà gagnée. « Annuler la dernière action » restaure l’état précédent, y compris la phase.

Les joueurs sont un tableau. Deux « plus qu’un » ou deux bingos simultanés produisent deux événements, puis une seule avance de phase.
