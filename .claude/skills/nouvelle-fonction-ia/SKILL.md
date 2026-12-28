---
name: nouvelle-fonction-ia
description: Ajouter une fonction IA ou un agent au collecteur (texte rédigé par Claude). À suivre dès qu'un nouvel appel à Claude est envisagé, avec ou sans outils.
---

# Ajouter une fonction IA

Tout appel passe par le harnais `collector/claude.py` ; l'audit et les choix sont dans
`docs/etudes/agentique.md`. Modèles à copier : `collector/daynote.py` (des faits, un texte) et
`collector/weekly.py` (un agent avec des outils).

1. **Faut-il un agent ?** Une requête suffit quand le code sait quels faits envoyer. Des outils
   seulement quand ce qu'il faut regarder dépend de ce qu'on a vu.
2. **Faits et outils** : calculés par le code, pseudonymes, jours nommés (jamais de date en chiffres
   ni d'heure). Un outil est en lecture seule, borné, et refuse un argument hors de sa liste.
3. **Déclarer** la fonction (`claude.declare`), son document, son plafond de tours.
4. **Tests d'abord**, client factice `tests/claude_factice.py`, aucun réseau : le scénario de
   `tests/test_claude.py` (obligatoire), la nuit la plus chère de `tests/test_bilan.py`, chaque
   garde vue rouge.
5. **Brancher** : `collector/insights.py` (`nightly`), le drapeau `meta` dans
   `collector/__main__.py`, le document dans `collector/storage.py`, l'exemple fictif dans
   `collector/demo.py`, la variable d'arrêt dans `.github/workflows/collect.yml`.
6. **Dire ce qui part** : chaque texte listé par `tests/test_promesses.py`, puis le `README.md`.
7. **Application** : chargée à la demande, étiquetée « rédigé par l'IA », les chiffres font foi.

Le vrai appel, payant, est `pytest -m claude`, à la main.
