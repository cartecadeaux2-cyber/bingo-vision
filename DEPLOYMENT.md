# Déploiement

## Render

`render.yaml` décrit un service web Node gratuit.

- Build : `npm install && npm run build`
- Start : `npm start`
- Santé : `/api/health`
- Port : `process.env.PORT`

Render fournit le HTTPS. Sans HTTPS, le navigateur refuse la caméra hors de localhost.

Aucune variable secrète n’est nécessaire. Ne pas committer de fichier `.env`.

## Audio

Déposer `plus-qu-un.mp3` dans `public/assets/audio/` avant le build. Le fichier est servi tel quel à `/assets/audio/plus-qu-un.mp3`.

## Après la mise en ligne

Un push sur la branche suivie par Render relance le build. Les feuilles déjà enregistrées chez les joueurs restent dans leur navigateur : un nouveau déploiement ne les efface pas.

## Dépannage

- Caméra refusée : vérifier la permission et l’HTTPS.
- Carton mal découpé : écran de vérification, coins, « Appliquer le cadrage », puis relire les numéros.
- Pièce non vue : « Nouvelle référence » sans pièces, puis reposer la pièce. Le diagnostic affiche le score de chaque case.
- Faux masquage : augmenter un peu le seuil dans le code des réglages (`markAt`, 0,70 par défaut) ou tenir la caméra plus stable. La pause vision gèle l’analyse sans couper l’image.
- Page rechargée : « Reprendre la partie » si la partie n’était pas terminée.
