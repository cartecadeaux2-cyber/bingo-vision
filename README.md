# Bingo Vision

Application web pour jouer au bingo avec des cartons papier et une caméra. On ouvre le site, on autorise la caméra, et la partie se déroule dans le navigateur. Pas de QR code, pas de deuxième application.

Une feuille contient trois cartons de 3 lignes par 9 colonnes. Les cases vides font partie du carton. Les numéros sont lus une seule fois, au moment de la photo. Pendant la partie, la caméra cherche seulement si une pièce masque une case déjà connue.

## Lancer en local

```bash
npm install
npm test
npm run dev
```

Le site de développement est sur `http://localhost:5173`. La caméra fonctionne en local et en HTTPS.

Pour l’image de production :

```bash
npm run build
npm start
```

Le serveur écoute `process.env.PORT`, ou le port 3000.

## Jouer

1. Photographier chaque feuille, ou charger une image.
2. Vérifier les trois cartons. Corriger un numéro, marquer une case vide, ou recadrer.
3. Enregistrer. Les feuilles restent dans le navigateur.
4. Créer jusqu’à quatre joueurs et attribuer à chacun un carton.
5. Commencer. L’introduction est dite, puis le décompte, puis la surveillance.
6. Poser les pièces de 1 centime sur les numéros. La case passe à l’état masqué après plusieurs images concordantes.
7. Une ligne, puis deux lignes, puis le carton plein. Le même carton est conservé.
8. « Nouvelle partie » revient au choix des joueurs sans refaire les photos.

Le fichier audio « Plus qu’un » se place dans `public/assets/audio/plus-qu-un.mp3`. S’il est absent, la synthèse vocale prononce la phrase.

## Sauvegarde

Les feuilles (photo comprise) sont dans IndexedDB. Joueurs, réglages et partie en cours sont dans le navigateur. Le bouton Exporter écrit un fichier JSON. `npm run backup` copie le code dans `backups/`, sans `node_modules`.

Le disque d’un service gratuit ne conserve pas les données : la configuration de jeu reste donc sur l’appareil qui filme.
