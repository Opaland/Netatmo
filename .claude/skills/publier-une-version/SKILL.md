---
name: publier-une-version
description: Préparer une nouvelle version (numéro, CHANGELOG, notes affichées dans l'application) pour que le tag et la release GitHub partent à la fusion.
---

# Publier une version

La release est créée par `.github/workflows/release.yml` quand une version nouvelle arrive sur
`main` ; ses notes sont lues par `scripts/release.py`. Il n'y a rien à taguer à la main.

1. Le même numéro dans `web/package.json`, `web/package-lock.json` et `pyproject.toml`.
2. Dans `CHANGELOG.md`, un titre `## vX.Y.Z — …`, avec les parties « Moteur (collecteur) » et
   « Application », rangées par type (`web/src/changelog.test.ts` le vérifie).
3. Trois points courts pour le foyer dans `web/src/version.ts` (`WHATS_NEW`), sans numéro d'issue.
4. `node scripts/porte.mjs`, puis une PR ; fusionner quand toute la CI est verte sur son dernier
   commit, `main` à jour fusionné.
5. Après la fusion : vérifier que la release existe et que le site publié répond (`deploy.yml`,
   job `site-en-ligne`, `web/e2e/en-ligne.mjs`).
