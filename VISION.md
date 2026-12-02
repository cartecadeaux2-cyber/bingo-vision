# Vision

## Configuration

La photo est réduite, le papier clair est séparé du fond, puis redressé par homographie. Sur une feuille verticale, les lignes de grille régulières découpent les cartons. Si les cartons sont séparés par l’ombre, chacun est traité comme un carton paysage. L’encre des cases décide lesquelles sont occupées. Le nombre de cases remplies n’est pas imposé : un écart net dans les scores sépare les cases vides des cases numérotées.

Les feuilles très contrastées (traits noirs) sont les plus fiables. Deux cartons de la photo de référence `papel-1` sont retrouvés case pour case dans les tests. Les grilles grises pâles peuvent demander un recadrage : les coins se règlent sur l’écran de vérification, puis « Appliquer le cadrage ».

L’OCR (Tesseract, chiffres seulement) ne tourne pas pendant la partie. Une lecture hors de la plage habituelle de la colonne, ou peu confiante, reste à vérifier. La plage 90 boules est un indice, pas une contrainte.

## Partie

Au départ, quelques images stables deviennent la référence de chaque case numérotée. Ensuite, chaque case est comparée à cette référence :

- disparition des traits du chiffre ;
- différence de structure, après retrait du changement global de lumière ;
- proportion de pixels cuivrés, utile pour une pièce de 1 centime.

Le score va de 0 à 1. Sous 0,40 la case est probablement libre, au-dessus de 0,70 elle est probablement masquée. Entre les deux, l’image est ignorée. Il faut 3 images hautes pour marquer et 6 images basses pour retirer, afin qu’une ombre ou un reflet ne décide pas seul.

L’association live → joueur compare le motif des cases occupées, pas le numéro lu. Une pièce ne doit pas être posée avant la référence : le bouton « Nouvelle référence » la reprend.

Une image ou une vidéo peut remplacer la caméra pour rejouer une scène sans table.
