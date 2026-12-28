# Dossier BMAD : Historique énergie Intuitiv

*Novembre 2026. Dossier de cadrage produit, rédigé après la mise en service sur une installation réelle
(7 pièces, radiateurs fil pilote, Aqua Manager, données depuis novembre 2022).*

## BMAD en cinq lignes

**BMAD** (*Breakthrough Method for Agile AI-Driven Development*) organise un projet développé avec des
agents IA autour de rôles successifs, chacun produisant un artefact qui sert d'entrée au suivant :
**Analyst** (brief) → **PM** (PRD) → **Architect** (architecture) → **PO / Scrum Master** (épopées et
récits) → **Dev** → **QA**. Les artefacts sont versionnés avec le code et restent la source de vérité :
un agent ou un humain qui reprend le projet part de ces fichiers, pas de l'historique d'une conversation.
Ce dossier ajoute une revue par 72 personas pour mesurer les besoins avant de construire.

## Fichiers

| # | Fichier | Rôle BMAD | Contenu |
|---|---|---|---|
| 01 | [01-project-brief.md](01-project-brief.md) | Analyst | Problème, utilisateurs, objectifs, KPI, contraintes, risques |
| 02 | [02-revue-50-personas.md](02-revue-50-personas.md) | Analyst / UX | 50 personas, verdicts, propositions, synthèse des 15 besoins, mesure du besoin domotique et IA ; § 12 : personas 51 à 62 ajoutés ; § 13 : personas 63 à 72 (fin de v1.6) |
| — | [revues/](revues/) | Analyst / PO | Revue de cadrage et de fin de chaque version (v1.2 à v3.1), puis [v3.2](revues/v3.2.md) pour les travaux d’après la v3.1 |
| 03 | [03-prd.md](03-prd.md) | PM | Vision, personas retenus, exigences FR / NFR, hors périmètre, plan de versions |
| 04 | [04-architecture.md](04-architecture.md) | Architect | Architecture actuelle, modèle de données chiffré, couche IA, pont local, ADR |
| 05 | [05-epics-stories.md](05-epics-stories.md) | PO / SM | Épopées, récits utilisateur, critères d'acceptation, taille, priorité, statut |
| 06 | [06-qa-strategy.md](06-qa-strategy.md) | QA | Stratégie de test, matrice de risques, définition de « terminé » |
| — | [decisions.md](decisions.md) | PO | Les décisions du propriétaire D1 à D190 en un seul tableau, par sujet, avec leur état, pour trancher en une fois (#680) : celles des revues de fin, des cadrages, des audits et des demandes en session |
| — | [feuille-de-route.md](feuille-de-route.md) | PM / PO | Versions v1.8 à v3.1, les travaux d’après la v3.1 (sans version ni jalon), ce qui pourrait suivre (à décider par le propriétaire), jalon « Matériel », règle de passage d'une version à la suivante (12/11/2026) |

Documents antérieurs, toujours valables : [README](../../README.md), [notes API](../api-notes.md),
[étude de marché](../etude-marche.md), [feuille de route et revue à 6 personas](../feuille-de-route.md).

## Statut

| Élément | Statut |
|---|---|
| v1.0 : collecte nocturne chiffrée, comparaison d'années, PWA, CSV | Livré |
| v1.1 : coût HP/HC, météo et DJU, signature énergétique, calendrier, cascade, verdict, projection, profils horaires, températures, rapport annuel, alerte d’échec (faite), synthèse IA mensuelle, part dans le Linky | En cours (développement parallèle) |
| Chat IA dans l'application (clé fournie par l'utilisateur) | En évaluation, voir ADR-5 |
| Pont local (Synology / Home Assistant) | Proposé, conditionné à une mesure du besoin (ADR-7 à ADR-9) |
| Pilotage domotique (volets, Hue) | Hors périmètre de l'application (ADR-6) |
| v1.2 : contrat, comparateur, station, Paramètres | Livré ([revue](revues/v1.2.md)) |
| v1.3 : justesse des euros, confort, IA pseudonymisée, accessibilité en CI | Livré ([revue de fin](revues/v1.3.md)) |
| v1.4 : fenêtres ouvertes et états des radiateurs, Shelly, Home Assistant, simulateurs, revues par agents | Livré ([cadrage](revues/v1.4-cadrage.md), [revue de fin](revues/v1.4.md)) ; relevé horaire à activer par le propriétaire |
| v1.5 : revue de code complète par agents, corrections, suites de l'audit des données | Livré ([cadrage](revues/v1.5-cadrage.md), [revue de fin](revues/v1.5.md)) ; anciens journaux de collecte à supprimer et origine (#229) à décider par le propriétaire |
| v1.6 : revue design et UI/UX, nouveau design system | Reconstruite (tous les écrans sur le nouveau design system), **pas encore close** : [revue de fin](revues/v1.6.md) ; restent #317 (fin de migration, captures, test « hors jetons »), #383, #384 et la revue design par agents (#385) |
| v1.7 : finitions et données de la maison (lisibilité, incidents, poêle à bois, photovoltaïque, heures creuses) | Livré et clos ([revue de fin](revues/v1.7.md), § 11 : décisions du propriétaire, PR #455 et #458) ; restent les preuves du propriétaire (localisation, bois, heures creuses) |
| v1.8 : le bois et les réglages (bois dans l'isolation, réglages du foyer en secrets, ⚙ Mon logement, degrés-jours, stock de bois et flambées, heures creuses datées, bilan qualité) | Livré et clos ([revue de fin](revues/v1.8.md), 53 👍 / 18 ➖ / 1 👎 ; revue de code § 12, PR #503) ; restent les décisions (§ 10) et les preuves du propriétaire (§ 9) |
| v1.9 : sécurité et méthode (Argon2id, paliers de taille, contrat et alerte froid en secrets, ensoleillement, repère kWh/m²/an face au DPE, défi à climat égal, rapport de compatibilité) | Livré et clos ([revue de fin](revues/v1.9.md), 53 👍 / 18 ➖ / 1 👎 ; revue de code § 12, PR #519) ; restent la migration Argon2id des vraies données (#139), les décisions (§ 10) et les preuves du propriétaire (§ 9) |
| v2.0 : ouverture (guide d'installation et « dépôt prêt », assistant de premier lancement, branche `data`, copie locale sur le NAS, origine partagée signalée, page HTTP dite) | Livré et clos ([revue de fin](revues/v2.0.md), 54 👍 / 17 ➖ / 1 👎 ; revue de code § 12, PR #534) ; restent les gestes et preuves du propriétaire (§ 9 : NAS, branche `data`, modèle, transfert), les décisions (§ 10) ; pont (#25) et clé IA (#14) attendent leur condition |
| v2.1 : maison connectée (plan de la maison : lecture dans Pièces, éditeur dans ⚙ Mon logement ; finitions de l'assistant et de la trace d'un autre site) | Livré et clos ([revue de fin](revues/v2.1.md), 54 👍 / 17 ➖ / 1 👎 ; revue de code § 12, PR #542) ; restent CO₂ et image de fond du plan (décisions D48, D49, § 10) ; Livebox, NAS, CPL et TIC au jalon « Matériel » (attendent le pont) |
| v2.2 : audit des données (dates, chevauchements, valeurs, trous et leur cause ; rapport chiffré lu dans État des données ; finitions du plan, préférence « tableaux ouverts ») | Livré et clos ([revue de fin](revues/v2.2.md), 55 👍 / 16 ➖ / 1 👎 ; revue de code § 12, PR #551) ; restent le premier rapport sur les vraies données et les seuils « hypothèse » (§ 9), les décisions (§ 10) |
| v2.3 : fiabilité et suites des revues (marge de l'Historique et de l'Accueil, premier écran à 45 % du budget, hauteurs mesurées dans le dépôt, un jour dans deux fichiers lu une fois partout, unités et faux positifs de l'audit) | Livrée et close ([cadrage](revues/v2.3-cadrage.md), [revue de fin](revues/v2.3.md), 55 👍 / 16 ➖ / 1 👎 ; revue de code § 12, PR #565) ; restent les décisions (§ 10) et les preuves du propriétaire (§ 9) |
| v2.4 : données manquantes ou mal affichées (pics impossibles du bilan réel, courbe Linky au format 2026, rattrapage sans écrasement, jamais 0 et « incomplet » face aux trous réels) | Livrée et close ([revue de fin](revues/v2.4.md), 55 👍 / 16 ➖ / 1 👎 ; revue de code § 12, PR #577) ; restent les gestes du propriétaire sur son compte (§ 9) et les décisions (§ 10) |
| v2.5 : ce que l'appli dit, exactement (attentes annoncées au lecteur d'écran, un compte de jours manquants dans Année par année, « redemandé » par pièce, lecture de la courbe marquée par jour, captures seulement dans la police de la CI) | Livrée et close ([cadrage](revues/v2.5-cadrage.md), [revue de fin](revues/v2.5.md), 55 👍 / 16 ➖ / 1 👎 ; revue de code § 12, PR #591) ; restent les gestes du propriétaire (revue v2.4 § 9, revue v2.5 § 9) et les décisions (§ 10) |
| v2.6 : accessibilité et gestes, en WebKit aussi (parcours au clavier seul gardé en CI, focus jamais caché, toute attente par la règle unique, balayage et parcours e2e dans WebKit, cinq défauts WebKit corrigés, noms du plan pendant un glisser) | Livrée et close ([cadrage](revues/v2.6-cadrage.md), [revue de fin](revues/v2.6.md), 55 👍 / 16 ➖ / 1 👎 ; revue de code § 12, PR #616 ; défaut bloquant #614 corrigé par #619) ; restent les preuves sur un vrai iPhone et au lecteur d'écran (§ 9) et les décisions (§ 10) |
| v2.7 : robustesse des tests, la mutation là où elle n'est jamais passée (estimation d'une pièce hors ligne, courbe Linky, verdicts et trous d'État des données, audit du collecteur sans dépendance, texte coupé dans un graphique en lignes HTML vu par le balayage) | Livrée et close ([cadrage](revues/v2.7-cadrage.md), [revue de fin](revues/v2.7.md), 55 👍 / 16 ➖ / 1 👎 ; revue de code § 12, PR #635 ; aucun défaut bloquant ; mesure complète de la mutation 87,7 %, `crypto.ts` à 77,6 % : #633) ; restent les preuves des revues v2.4 à v2.6 (§ 9) et les décisions D86 à D89 (§ 10) |
| v2.8 : dette de code, une règle à un endroit (code de chiffrement tenu par ses tests, « à climat égal » en une règle, « Recharger l'application » qui rend toujours la main, gardes qui comptent ce qu'elles écartent, `collector/__main__.py` découpé) | Livrée et close ([cadrage](revues/v2.8-cadrage.md), [revue de fin](revues/v2.8.md), 55 👍 / 16 ➖ / 1 👎, réserve du persona 28 levée ; revue de code § 12 ; aucun défaut bloquant ; mesure complète de la mutation 88,6 %, `crypto.ts` 98,0 % ; premier écran + 0,24 kB, D91) ; restent les preuves des revues v2.4 à v2.8 (§ 9) et les décisions D90 à D93 (§ 10) |
| v2.9 : documentation et reprise (les 20 scripts e2e de la CI dans CONTRIBUTING, la CI bornée et ses durées relevées par une commande, le balayage qui dit pourquoi une ouverture échoue, les outils du contributeur, un plan pour découper `audit.py` et `charts.ts`) | Livrée et close ([cadrage](revues/v2.9-cadrage.md), [revue de fin](revues/v2.9.md), 55 👍 / 16 ➖ / 1 👎, inchangés ; revue de code § 12 ; aucun défaut bloquant ; aucun écran changé, `dist/` identique ; `audit.py` 1 623 → 1 380 lignes  ; #671 fait par #672) ; restent les preuves des revues v2.4 à v2.9 (§ 9) et les décisions D94 à D97 (§ 10) |
| v3.0 : consolidation, aucune fonction nouvelle (un total incomplet d'Année par année accordé, « écart en % » par la seule règle, la mutation des quatre modules de calcul jamais mutés et de la couverture par source d'État des données, un seul tableau des décisions D1 à D97 ; revue de fin **complète** : tout le code, tous les écrans, mesures de fin comme référence) | Livrée et close ([cadrage](revues/v3.0-cadrage.md), [revue de fin](revues/v3.0.md), 55 👍 / 16 ➖ / 1 👎, inchangés ; #676 à #680 et #684 faits ; revue design de toutes les vues, dans les deux moteurs, sans défaut bloquant ; mesures de fin écrites comme référence, § 6.1 ; revue de code complète à part, [`v3.0-code.md`](revues/v3.0-code.md)) ; restent les preuves des revues v2.4 à v3.0 (§ 9) et les décisions du [tableau](decisions.md), D98 à D104 ajoutées |
| v3.1 : matériel, prises Meross lues par le cloud (diagnostic d'abord, source `meross` du collecteur, affichage selon D105, démo fictive, documentation ; [étude](../etudes/meross-cloud.md)) | Livrée ([cadrage](revues/v3.1-cadrage.md), #700 à #704, D105 à D109 tranchées ; [revue de fin](revues/v3.1.md), 54 👍 / 17 ➖ / 1 👎) ; comparaison avec l'application Meross et lecture de ses conditions à faire par le propriétaire |
| Après la v3.1 : travaux sans version ni jalon (conseiller, direction D, facture, jours sans relevé) | [Revue des 72 personas](revues/v3.2.md) du 27/12 ; donner un numéro de version reste au propriétaire ([feuille de route](feuille-de-route.md)) |

## Conventions

- Identifiants : `FR-x` exigences fonctionnelles, `NFR-x` non fonctionnelles, `E-x` épopées,
  `S-x.y` récits, `ADR-x` décisions d'architecture.
- « **à vérifier** » signale une affirmation technique non testée sur le matériel du propriétaire.
- Ces fichiers ne contiennent aucune donnée de consommation réelle : seuls les faits d'installation
  ci-dessus sont repris.
