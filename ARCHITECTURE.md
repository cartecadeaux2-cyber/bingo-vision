# Architecture

```text
Caméra du navigateur
  -> détection des cartons
  -> score de masquage par case
  -> état marqué / non marqué
  -> moteur de bingo
  -> événements
  -> file audio et interface
```

La vidéo ne quitte pas le navigateur. Le serveur Express sert l’interface et répond à `GET /api/health`.

## Modules

- `src/bingo` : objectif de la phase, lignes, « plus qu’un », victoire.
- `src/game` : joueurs, événements idempotents, historique d’annulation.
- `src/vision` : image, perspective, détection des feuilles, score de pièce, association des cartons.
- `src/ocr` : lecture unique des chiffres et jugement de confiance.
- `src/camera`, `src/audio`, `src/persistence`, `src/ui` : capture, voix, stockage, écrans.

Le moteur ne connaît pas la caméra. Il reçoit des cases marquées. Une même case, une même ligne et un même bingo ne sont annoncés qu’une fois par phase. « Plus qu’un » est émis au moment où l’état devient vrai, pas à chaque image.

## Partie

Phase 1 : une ligne complète. Phase 2 : deux lignes sur le même carton. Phase 3 : toutes les cases numérotées de ce carton. Si plusieurs joueurs gagnent sur la même mise à jour, chacun est annoncé et la phase n’avance qu’une fois.

## Persistance

IndexedDB garde les feuilles. `localStorage` garde les joueurs, les réglages et la partie. Un rafraîchissement propose de reprendre une partie non terminée.
