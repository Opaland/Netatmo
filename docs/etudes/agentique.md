# L'agentique dans le projet — audit et mise en œuvre

Étude du 28/12/2026, demandée par le propriétaire (« ajouter de l'agentic dans le projet et peut-être
des agents/skills : un audit, puis l'implémenter »), qui a délégué les choix
([D192](../bmad/decisions.md)).

## 1. Ce qui existait

| Domaine | Constat |
|---|---|
| Fonctions IA du collecteur | cinq (analyse du mois, jour inhabituel, électroménager, bilan, questions du mois), toutes de la même forme : le code choisit les faits, Claude écrit autour. Aucun outil, aucune boucle |
| Harnais `collector/claude.py` | la bonne base : une fonction se déclare, pseudonymes, nombres vérifiés, refus, plafonds et disjoncteur |
| Outillage de développement | des crochets (porte avant commit, CI au démarrage) et des consignes de revue (`docs/revues-agents/`) ; aucun agent ni skill versionné |
| Application | aucune clé ni appel à Claude : tout texte est écrit la nuit par la collecte, puis chiffré |

## 2. Où un agent apporte quelque chose

Un agent se justifie quand **ce qu'il faut regarder dépend de ce qu'on a vu**. C'est le cas du
résumé de la semaine (#793) : une semaine froide, une pièce qui dérive ou un jour à part ne demandent
pas les mêmes chiffres. Les cinq textes existants n'ont pas ce besoin et **restent tels quels** : un
agent coûterait plus de requêtes pour le même résultat.

Écartés :

- **Un assistant de conversation dans l'application** : il faudrait la clé Anthropic dans le
  navigateur, ou un serveur. La clé reste un secret GitHub.
- **Les Managed Agents d'Anthropic** : la boucle et les données quitteraient la collecte, pour un
  texte de trois lignes par semaine.
- **Un agent qui agit** (consignes, appareils) : règle des fonctions IA, Claude explique, le
  propriétaire agit.
- **Claude dans la CI** au-delà de la revue par agents qui existe (`revue-agents.yml`).

## 3. Ce qui est fait

**Le harnais sait boucler** : une fonction déclare des outils (`claude.Tool`) et un nombre de tours.
À chaque tour, les mêmes garanties qu'une requête : le résultat d'un outil est contrôlé avant de
partir (nom ou identifiant réel : rien n'est envoyé), un appel à un outil inconnu ou hors bornes
reçoit une erreur, les nombres du texte sont cherchés dans les faits **et** les résultats, les tours
suivants ont leur propre nom dans le registre des dépenses (le disjoncteur compare ce qui est
comparable), et la réponse de Claude repart inchangée au tour suivant.

**Un agent ne démarre pas sans la place de finir** : plafond de la collecte, du jour, de l'heure
(la rafale qui coupe l'IA jusqu'à réarmement), du mois, et son budget propre.

**« Le mot de la semaine »** (`collector/weekly.py`) : la semaine du lundi au dimanche, trois lignes
dans la carte « Cette semaine », cinq outils en lecture seule. Jours nommés, jamais datés ; pièces et
prises sous pseudonyme.

**Pour le développement** : trois agents (`.claude/agents/`) et trois skills (`.claude/skills/`),
listés dans `CLAUDE.md`, dont les renvois sont vérifiés par `web/src/claude-config.test.ts`.

**La PWA**, demandée avec : nouvelles données détectées au retour sur l'application et lues sans
rechargement (`web/src/new-data.ts`), « Application mise à jour » après une nouvelle version,
captures d'écran dans le manifeste.

## 4. Ce qui reste à prouver

- **Aucun vrai appel** n'a été fait pour l'agent : les tests utilisent le client factice. La première
  note réelle, sa qualité et son coût se liront après la première collecte.
- L'installation et la mise à jour **sur un vrai téléphone** ne sont pas vérifiées.

## 5. Plus tard, si le mot de la semaine sert

Aucune idée ouverte n'attend cette boucle. « Un nouveau tarif expliqué » (#794) et « Réglages proposés » (#792),
envisagés ici comme des agents, sont restés des textes à faits fixes (`collector/tariff.py`, D195 ;
`collector/programmation.py`, D196) : le code sait d'avance quels chiffres envoyer, une requête suffit.
