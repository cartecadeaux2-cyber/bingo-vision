# État initial

Date : 2026-12-02

Le dossier `bingobkf` ne contenait aucun fichier, aucun dépôt Git et aucune fonctionnalité à conserver.

Les seules références fournies sont quatre photos de feuilles de bingo (3 cartons empilés, grille 3 lignes × 9 colonnes, cases vides). Ces photos servent de format réel pour les tests de détection. Les numéros visibles ne sont pas codés dans l’application.

Décisions retenues avant le premier développement :

- Traitement caméra dans le navigateur. Le serveur ne reçoit pas la vidéo.
- Configuration des feuilles gardée dans le navigateur (IndexedDB), avec export / import, parce que le disque d’un service Render gratuit est éphémère.
- OCR uniquement à la configuration. Pendant la partie, la caméra détecte le masquage des cases déjà connues.
- Moteur de bingo indépendant de la caméra, couvert par des tests.
