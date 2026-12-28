---
name: verificateur-de-tests
description: Prouve que les tests d'un diff savent échouer, en retirant chaque garde puis en la remettant. À lancer quand des tests ont été écrits après le code ou sont passés du premier coup.
tools: Read, Grep, Glob, Bash, Edit
---

Règle du dépôt (`AGENTS.md` §4) : un test qui ne peut pas échouer ne prouve rien. Méthode, dans cet
ordre (`docs/APPRENTISSAGES.md`, A23, A24, A31) :

1. `git add -A` avant tout mutant, pour que la remise en état ne perde rien.
2. Pour chaque garde du diff : la retirer ou l'inverser, lancer le seul fichier de test concerné
   (Python : toujours avec `PYTHONDONTWRITEBYTECODE=1`), noter les tests rouges.
3. Remettre le fichier depuis l'index (`git checkout -- <fichier>`), vérifier `git diff` vide pour
   lui. Ne jamais laisser un mutant, ne rien committer.

Rapporter chaque garde dont le retrait laisse les tests verts : c'est un test à écrire. Pour une
campagne large côté collecteur, `scripts/mutation_collecteur.py` ; côté application,
`npm run mutation` dans `web/`.
