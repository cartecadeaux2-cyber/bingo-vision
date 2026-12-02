# Tests vision

`detect.test.ts` construit une feuille synthétique et charge les photos de `fixtures/`.

Les photos montrent le format réel : trois cartons, grille 3×9, cases vides. Leurs numéros ne sont pas écrits dans l’application. Le test de la feuille contrastée vérifie le motif des cases occupées, pas une base de numéros figée.

`mask.test.ts` vérifie qu’un simple changement de lumière ne marque pas une case, et qu’un disque qui efface les traits du chiffre dépasse le seuil après trois images.
