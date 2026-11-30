[![100% AI Generated](https://img.shields.io/badge/100%25-AI_Generated-blueviolet?style=for-the-badge&logo=openai&logoColor=white)](https://github.com)

> **Note :** Ce projet a été intégralement conçu, développé et rédigé par une Intelligence Artificielle.

# 汉字 HSK 1 — application d'entraînement (phase 1)

Application Android perso pour maîtriser les 506 mots du **HSK 3.0 niveau 1**.

## Phase 1 (ce dépôt)
- **Accueil** : niveau de maîtrise HSK 1 et 4 entrées (Vocabulaire, Traduction, Compréhension *(bientôt)*, Questions *(bientôt)*).
- **Vocabulaire** : les 506 mots, recherche (français / pinyin / 汉字), filtres, niveau par mot (Fiches, QCM, Écrit), fiche avec animation de l'ordre des traits.
- **Traduction (français → chinois)**
  - *Travailler la traduction* : fiches recto/verso, auto-évaluation « j'avais juste / faux ».
  - *Chinois écrit* → **QCM** (4 propositions) ou **Écriture libre** au doigt : chaque trait est vérifié (forme, sens, ordre), avec des messages comme « Ordre : tu as tracé le trait 3, il faut d'abord le trait 2 ».
  - *Chinois oral* : bouton grisé, pour la phase 2.
- **Révision espacée** (boîtes de Leitner) : les mots ratés reviennent vite, les mots sus s'espacent.
- Tout fonctionne **hors ligne**. La progression reste sur le téléphone (export / import dans « Sauvegarde »).

## Compiler l'APK avec GitHub Actions
1. Crée un dépôt GitHub et pousse tout le contenu de ce dossier.
2. Chaque push sur `main` lance **Actions → Build APK**. L'APK se trouve dans les *Artifacts* du run (`hanzi-hsk1-apk`).
3. Pour une release téléchargeable directement depuis le téléphone : `git tag v0.1.0 && git push --tags` (l'APK est joint à la release).

L'APK est signé avec une clé fixe (`android/app/hanzi-debug.keystore`), donc les mises à jour s'installent par-dessus l'ancienne version **sans perdre la progression**. Cette clé ne sert qu'à cette app perso. Ne la réutilise pas pour une app publiée sur le Play Store.

## Développement local (facultatif)
```bash
npm install
npm run data     # régénère src/data/hsk1.json + public/strokes/ depuis scripts/hsk1_fr.tsv
npm run dev      # aperçu dans le navigateur
npm run android  # build web + copie dans le projet Android
```

## Données
- Liste HSK 3.0 niveau 1 : [complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary) (MIT). Pinyin et traductions françaises revus à la main dans `scripts/hsk1_fr.tsv` (le fichier à modifier pour corriger une traduction).
- Tracés et ordre des traits : [Hanzi Writer](https://hanziwriter.org) / Make Me a Hanzi (licence Arphic Public License).
