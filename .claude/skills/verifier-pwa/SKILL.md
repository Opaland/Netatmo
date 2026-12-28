---
name: verifier-pwa
description: Vérifier l'installation et la mise à jour de la PWA (manifeste, service worker, hors ligne, bandeaux de nouvelle version et de nouvelles données). Après tout changement de ces sujets ou un doute sur le site publié.
---

# Vérifier la PWA

Code : `web/src/pwa.ts` (nouvelle version), `web/src/new-data.ts` (nouvelles données),
`web/src/version-notice.ts` (après la mise à jour), `web/src/manifest.ts`, `web/vite.config.ts`
(précache). Aucun rechargement sans un geste de la personne.

1. Dans `web/` : `npm run build`, puis `npm run e2e:pwa` (service worker réel, deux onglets, hors
   ligne) — scénarios dans `web/e2e/pwa.mjs`.
2. Site publié : `SITE_URL=… EXPECTED_COMMIT=… npm run e2e:en-ligne` (`web/e2e/en-ligne.mjs`), ou au
   moins `build.json`, `sw.js` et `manifest.webmanifest` en 200.
3. Captures du manifeste (`web/public/screenshots/`, données de démonstration seulement) : à
   refaire quand l'Accueil change nettement ; leurs tailles sont vérifiées par
   `web/src/pwa.test.ts`.
4. Sur un téléphone réel (installation, mise à jour) : seul le propriétaire peut le constater ; le
   dire dans la PR au lieu de le supposer.
