# Étude : l'appli doit-elle prendre un virage ?

*Une seconde étude de la même demande, faite le même jour par d'autres relecteurs, est dans
[`virage-2026-12.md`](virage-2026-12.md) (#879). Les deux arrivent séparément à la même réponse : garder
le socle, passer de l'explication au conseil. Celle-ci ajoute la mesure du stockage et la veille des
tarifs ; l'autre, la largeur du produit et l'absence de preuve sur les vraies données. Elles n'ont pas
été réconciliées ligne à ligne.*

*Statut : faite le 26/12/2026, à la demande du propriétaire (« fais avancer l'appli, regarde si elle
doit prendre un virage, si elle doit tout changer, s'il manque des choses évidentes »). Trois audits
menés en parallèle par des agents, chacun sans lire les conclusions des autres : un regard neuf sur la
démo (50 écrans ouverts sur iPhone 13, sans lire `docs/`), une lecture de l'architecture et du dépôt,
une veille des tarifs et des applications comparables. **Tout ce qui touche l'appli a été vu sur la
démo** (données fictives) : rien n'a été vérifié sur les vraies données ni sur un téléphone. Les choix
ci-dessous sont des **propositions** : le propriétaire tranche (AGENTS.md §1).*

## 1. Verdict

- **Ne pas tout changer.** Zéro serveur, chiffrement dans le navigateur, collecte nocturne : le socle
  convient à un foyer et le chargement tient dix ans (≈ 1,5 Mo au démarrage à dix ans, estimé).
- **Trois virages**, par ordre d'urgence :
  1. **le stockage** : le dépôt pèse 897 Mo après 47 jours (§ 3) ;
  2. **le produit** : de l'archive qui constate au conseiller qui dit quoi faire et ce qui vient (§ 2) ;
  3. **la méthode** : elle produit des questions plus vite qu'elles ne sont lues (§ 4).

### Où en sont les trois virages (27/12/2026)

Choix faits par délégation du propriétaire, chacun « à confirmer » dans
[`decisions.md`](../bmad/decisions.md). Tout est vérifié sur la démo seulement.

| Virage | Fait | Reste |
|---|---|---|
| **Produit** | heures creuses été / hiver (#797, D142) ; facture entière, mensualités et budget (#801, #802, D150 à D153) ; « Mes gestes », effet mesuré de chaque geste (#808, D145 à D147) ; notifications sur le téléphone (#800, D159 à D162) ; refroidissement de chaque pièce (#804, D154 à D156) ; Air et confort en sous-pages (#498, D29) ; jours proches de la puissance souscrite (#806, D164) | couleur Tempo du lendemain (#723) ; une seule explication du mois au lieu de trois ; ce que valent ces écrans sur les vraies données |
| **Stockage** | les captures ne sont plus commitées (#951) | les données : 6,1 Mo réécrits chaque nuit, ≈ 1,3 Go par an (#988) : **accord du propriétaire nécessaire**, l'historique serait réécrit |
| **Méthode** | la CI annule les exécutions des commits remplacés (#972) | la règle des 30 jours et la revue allégée du § 4, non appliquées |

La suite conseillée n'est pas une fonction de plus : regarder ces écrans sur les vraies données, puis
retirer ce qui ne sert pas.

## 2. Le produit : de l'archive au conseiller

### Ce qui a été vu

| Constat | Mesure | Source |
|---|---|---|
| L'appli est un cabinet d'analyste | ≈ 50 écrans ; Air et confort ≈ 8 200 px, Mon logement ≈ 5 800 px | audit d'usage, démo |
| L'Accueil répond « rien à signaler » | titre « 1 € de moins que d'habitude », suivi de cinq réserves | audit d'usage, démo |
| L'Accueil ne montre pas la facture entière | « fin d'année ≈ 1 171 € » = chauffage + eau chaude ; le logement entier ≈ 2 600 €/an est dans Outils et le Rapport ; les autres usages pèsent 42 % du compteur | audit d'usage, démo |
| Les gains étaient dispersés | offre (Outils), veille 403 €/an (Usages), puissance (Usages), consigne (Outils) : aucun classement | audit d'usage, démo |
| Rien sur ce qui vient | aucune prévision, aucune alerte poussée hors d'une issue GitHub | audit d'usage ; #799, #800 |
| L'Accueil est plein | 2 510 px pour 2 532 autorisés : **22 px** de marge | `npm run e2e:hauteurs`, 26/12 |
| Un jour inhabituel ne dit pas quoi faire | 12 jours listés, écarts de 3 à 6 kWh, aucune action | audit d'usage, démo |

### Ce que dit le contexte (veille du 26/12/2026, sources dans les issues citées)

- **Heures creuses saisonnières** : EDF bascule ses clients du 04/11/2026 au 30/11/2027 ; premier
  passage à l'horaire d'été le **1er avril 2027**. Les coûts jour par jour et le comparateur deviennent
  faux à la bascule (#797, déjà « must »).
- **Tarif réglementé** : proposition de la CRE attendue mi-janvier 2027 pour le 1er février.
- **Applications comparables** : notifications et suivi à la demi-heure sont devenus courants ; la
  prévision **du foyer** reste rare (#799).
- **Couleur Tempo du lendemain** : trois points d'accès ouverts répondent sans clé (#723).

### Livré ce jour (deux premiers pas, sans décision bloquante)

- **Outils → « Où sont les économies ? »** : les gains déjà calculés (offre sur 12 mois glissants,
  puissance souscrite, 1 °C de moins), classés par euros par an ; veille et autres usages listés à
  part. Aucune règle de calcul nouvelle. Sur la démo : Tempo et 1 °C de moins (≈ 108 €/an).
- **Accueil → « Cette semaine » → « Les jours qui viennent »** (#799) : chauffage attendu des sept
  jours suivants, en kWh et en euros, fourchette à 95 % mesurée sur le passé du logement. La collecte
  prend la prévision dans l'appel Open-Meteo qu'elle faisait déjà.

### Proposé ensuite, par valeur

1. **Heures creuses été / hiver** (#797) : à faire avant la bascule du foyer, au plus tard avant le
   1er avril 2027. Défauts recommandés par l'issue : deux jeux de plages par période, dates fixes.
2. **Recomposer l'Accueil** : la facture entière projetée, les trois gains classés, ce qui demande
   une intervention ; le reste derrière « Analyser ». Demande une décision : l'Accueil n'a plus de
   place (22 px), et la refonte graphique attend déjà (#730).
3. **Notification sur le téléphone** (#800) : Web Push envoyé par la collecte nocturne, sans serveur ;
   c'est la fonction qui manque le plus à l'évidence et elle tient dans l'architecture.
4. **Budget tout compris et mensualités** (#802, #801) : aujourd'hui annuel, chauffage et eau chaude
   seulement, gardé sur un seul téléphone. *Livré le 26/12/2026 (D150 à D153, par délégation) : la
   tuile « Facture du logement » de l'Accueil, la page Outils → « Facture du logement et
   mensualités », la régularisation attendue et l'alerte de budget dans « À faire » ; le budget et la
   mensualité restent gardés sur un seul téléphone.*
5. **Couleur Tempo du lendemain** (#723) : utile si « Où sont les économies ? » conclut pour Tempo sur
   les vraies données.
6. **Alléger** : Air et confort éclaté (#498), les sept simulateurs relégués derrière « Par où
   commencer », une seule explication du mois au lieu de trois (« Pourquoi ? », Expliquer un mois,
   Analyse IA).

## 3. Le stockage : le dépôt grossit de ≈ 19 Mo par jour

| Mesure | Valeur | Commande |
|---|---|---|
| Taille du dépôt chez GitHub | 896 773 ko, créé le 09/11/2026 | `gh api repos/<dépôt>` (champ `size`), 26/12 |
| Captures de référence dans l'arbre | 53 Mo, 202 fichiers ; 9 commits les touchent depuis le 09/12 | `du -sh web/e2e/screenshots`, `git log` |
| Données dans l'arbre | 9,6 Mo ; 13 fichiers réécrits **en entier** chaque nuit | `du -sh data`, `git show --stat` |
| Part du pack récent (50 derniers commits, 246 Mo) | captures 170 Mo, données 78 Mo, tout le reste 10 Mo | audit d'architecture |

- **Cause 1** : un fichier chiffré avec un vecteur neuf ne se compresse pas en delta ; l'année en cours
  est réécrite chaque nuit (≈ 4,5 Mo par nuit, soit 0,8 à 1 Go par an, estimé).
- **Cause 2** : chaque régénération des captures ajoute des dizaines de Mo.
- **Proposé**, du moins coûteux au plus coûteux :
  1. poser la variable `DATA_BRANCH` (D37, ouverte depuis la v2.0) : les données quittent `main` ;
     cela ne réduit pas la croissance, mais sépare le code des données et débloque le dépôt modèle ;
  2. sortir les captures de git (artefacts de CI comparés à ceux de `main`) : environ les deux tiers
     de la croissance récente ; on y perd le diff visuel dans la PR ;
  3. découper les documents lourds **par mois** : un mois clos ne se réécrit plus, croissance divisée
     par dix environ ; c'est un changement de format, avec migration et rattrapage ;
  4. récupérer les 897 Mo demande une réécriture d'historique : à décider à part, jamais sans accord.

## 4. La méthode : un procédé sans lecteur

| Mesure | Valeur | Commande |
|---|---|---|
| Décisions ouvertes | 31 lignes « ouverte » | `grep -c "| ouverte |" docs/bmad/decisions.md` |
| Décisions « en place, à confirmer » | 83 lignes | `grep -c "en place, à confirmer |"` |
| Tranchées par le propriétaire | 7, toutes le 02/12/2026 | bilan de `decisions.md` |
| Code produit / tests / documentation | 61 400 / 49 400 / 20 900 lignes | audit d'architecture |
| Tests qui gardent la méthode, pas le produit | 46 fichiers sur 158 côté appli | audit d'architecture |

- Ce n'est pas un goulot de débit (rien n'attend, règle de passage), c'est un goulot de **sens** :
  83 choix par défaut passent pour des décisions, et les preuves humaines restent dues.
- **Proposé** : une décision « en place, à confirmer » devient « adoptée » après 30 jours sans
  objection ; le tableau ne garde que les vraies ouvertes (dix au plus) ; la revue par personas sur une
  douzaine de personas, les 72 une fois par version majeure. On y perd de la traçabilité fine.
- **Preuves humaines dues d'abord** : un total comparé à l'appli Intuis et à une facture, la prise
  Meross (geste G4), la démonstration sur téléphone, l'origine dédiée (D39, décidée, non faite).

## 5. Ce qui reste hors de portée de l'architecture

- **Temps réel** : impossible (collecte à 4 h 17) ; le « présent » réaliste est hier, la prévision et
  la couleur Tempo.
- **Pilotage** : refusé par l'architecture (ADR-6) ; le plus petit pas serait un workflow lancé
  depuis l'appli. Non proposé.
- **API Intuis non officielle** : aucun repli si l'accès est coupé ; l'archive resterait lisible.

## 6. Choix laissés au propriétaire

1. Garder « Où sont les économies ? » dans Outils, ou la monter sur l'Accueil (demande de la place).
2. Prévision : horizon (7 jours), périmètre (chauffage seul), emplacement (pli de « Cette semaine »).
3. Stockage : lesquels des pas 1 à 3 du § 3, et dans quel ordre.
4. Méthode : la règle des 30 jours et la revue allégée du § 4.
5. Ordre de la suite au § 2 (proposé : #797, puis l'Accueil, puis #800).

## 7. Limites de cette étude

- Vu sur la démo seulement ; les montants cités sont fictifs.
- L'audit d'usage suppose, sans l'avoir vérifié, que le propriétaire ouvre surtout l'Accueil.
- La croissance annuelle du dépôt est extrapolée de trois nuits de décembre.
- La veille n'a pas pu confirmer le format des plages saisonnières chez Enedis, ni l'arrêté final du
  tarif d'août 2026.
