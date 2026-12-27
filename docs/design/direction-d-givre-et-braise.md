# Audit design et UX du 26/12/2026, et proposition d'une direction D « Givre et braise »

*Statut au 26/12/2026 : **variante non retenue.** La direction D appliquée à l'appli est « L'encre et la chaleur » (D139, #893, PR #895, [`audit-2026-12.md`](audit-2026-12.md)) : le propriétaire a dit « Passer à D » dans une session et « Applique la direction D, l'Accueil d'abord » dans une autre, et c'est la seconde qui est arrivée la première dans `main`. La palette « givre » et Barlow Semi Condensed ont été retirées avant la fusion ; restent de ce document le fil des jours, la ligne des gains, les trois défauts de #885 et la liste de #896. Le texte ci-dessous est l'audit tel qu'il a été proposé.*

*Deux audits design ont été faits le même jour par deux sessions, sans se lire. L'autre est [`audit-2026-12.md`](audit-2026-12.md) (#891) ; sa direction D, « L'encre et la chaleur », arrive à la même idée (une interface à l'encre, la couleur réservée aux données, des lignes à la place des cartes, le conseil sur l'Accueil) avec d'autres polices (Bricolage Grotesque et Atkinson Hyperlegible Next, 55,6 ko à deux) et des gris neutres. Ce qui est dans l'appli est la variante de ce document : Barlow Semi Condensed seule (22 kB), gris bleutés. Les apports propres à l'autre audit (verdict à 40 px, barre latérale au bureau, fiches à la place des tableaux sous 600 px, huit tâches de parcours) restent à faire.*

*Demandé par le propriétaire le 26/12/2026 : « fais aussi un audit design et UI/UX, tu peux proposer
un meilleur design system et une DA meilleure ». Ce document **ne tranche rien** (AGENTS.md §1) : la
direction A « Foyer chaleureux » reste la décision en vigueur (D113, 02/12/2026). Il mesure
l'existant, propose une direction D et la montre sur une maquette de l'Accueil,
[`maquettes/accueil-d-givre.html`](maquettes/accueil-d-givre.html). Rien ne change dans l'appli.*

## 1. Méthode

- Dix écrans de la démo (données fictives) à 390 × 844, Chromium, lus dans la page rendue : textes
  visibles (hors graphiques et tableaux), taille et graisse de chaque mot, cartes, liens, replis.
  Script jetable, non versionné ; les nombres ci-dessous sont ceux de la branche
  `claude/quirky-gates-nbzfm8` au 26/12/2026.
- Lecture à l'œil des captures téléphone et bureau, et des maquettes existantes (v1.6, direction A).
- Les règles de graphique viennent de l'audit précédent ([audit-graphiques.md](audit-graphiques.md))
  et d'une règle supplémentaire : un seul axe de valeurs par graphique.
- Limites : la démo seulement, un seul navigateur, aucun test avec une personne, aucun téléphone réel.

## 2. Constats

Le système actuel est **solide et sans identité**. Les jetons, les contrastes et l'accessibilité
sont tenus par des tests ; ce qui manque est une hiérarchie et un visage.

| # | Constat | Mesure |
|---|---|---|
| 1 | **Le texte secondaire est devenu le texte principal.** Le corps de 16 px est minoritaire partout. | Sur les dix écrans, le style le plus fréquent est 14 px en graisse 400. Accueil : 460 mots sur 677 (68 %). |
| 2 | **L'Accueil se lit, il ne se regarde pas.** | 677 mots visibles, dont 254 dans le premier écran ; 22 montants en euros ; 12 styles de texte (taille × graisse). |
| 3 | **La phrase du verdict porte ses réserves avant son message.** | « 26 € d'électricité + bois (154 kWh) hors Chambre enfant, hors ligne depuis le 5 nov. (que faire ?), en novembre (au 8), pour 27 € attendus à météo comparable (−5 %). Pourquoi ? (poêle) » : une phrase, trois parenthèses, deux liens. |
| 4 | **Le même chiffre est dit plusieurs fois.** | « 26 € » figure dans le verdict, sous la jauge et dans la première tuile. |
| 5 | **L'échelle typographique réelle dépasse l'échelle écrite.** | Écrit ([design-system.md](design-system.md) § 3.3) : 6 crans, 2 graisses. Peint : 7 tailles (13, 14, 16, 18, 20, 22, 32 px) et 3 graisses ; le 700 est présent sur 8 écrans sur 10. |
| 6 | **Tout est une carte blanche arrondie**, quel que soit le rôle (verdict, tuile, alerte, graphique, liste). | Un seul rayon de carte (16 px), une seule surface ; la hiérarchie ne vient que de l'ordre. |
| 7 | **Des replis ne ressemblent pas à des commandes.** | État des données : 12 `summary` sur 16 sans marqueur, sans icône et sans soulignement. |
| 8 | **Trois apparences de lien sur l'Accueil.** | Souligné encre, souligné iris, gris sans soulignement (« Comment c'est calculé »). |
| 9 | **« Consommation et froid » a deux axes** (kWh à gauche, °C à droite). | La courbe de température croise les barres : le croisement n'a pas de sens, il dépend des deux échelles. |
| 10 | **L'accent iris ne porte presque rien.** | Il reste aux liens et à l'onglet actif ; aucun aplat, aucun bouton principal sur l'Accueil. |
| 11 | **Les métadonnées s'enchaînent par des points médians.** | 5 « · » sur l'Accueil, dont la ligne de portée sous le sélecteur de période. |
| 12 | **Sur bureau, la grille de l'Accueil laisse un trou** sous la tuile « Depuis le 1er janvier ». | Capture `web/e2e/screenshots/bureau-accueil.png`. |
| 13 | **Des écrans restent très longs.** | Air et confort : 9,7 écrans de 844 px, 1 496 mots (déjà suivi, #498). |

Ce qui est bon et reste : une couleur par sens (orange = chauffage, bleu = eau chaude), les
contrastes testés, le mode sombre, le contraste élevé, les cibles de 44 px, le verdict en euros en
tête, le résumé en phrase au-dessus de chaque graphique.

## 3. Proposition : direction D « Givre et braise »

**L'idée.** L'appli parle d'un logement en hiver : dehors il fait froid, dedans on paie pour avoir
chaud. L'interface est donc **froide et calme** (gris bleutés, encre nuit), et **la seule couleur
chaude de l'écran est la chaleur qu'on paie**. L'orange du chauffage n'a plus de concurrent : ni
fond crème, ni accent violet.

| | Direction A (décidée) | Direction D (proposée) |
|---|---|---|
| Neutres | sand (gris chaud) | gris bleuté « givre » : page `#eef2f5`, carte blanche, trait `#cfd8e0` |
| Texte et actions | sand 12, accent iris | une seule encre « nuit » `#14233b` pour le texte, les boutons, l'onglet actif |
| Couleurs de données | inchangées | **inchangées** : chauffage `#ef5f00`, eau chaude `#0090ff` (depuis #904 : `#0058a3`), états, pièces, tarifs |
| Police | Atkinson Hyperlegible Next pour les titres | **Barlow Semi Condensed 600** pour les chiffres et les titres (SIL OFL 1.1, 22 kB en woff2 latin) ; texte courant dans la police du système |
| Cartes | toutes à bordure | la carte est réservée à un **objet** (un graphique, une alerte) ; les listes sont des lignes séparées par un trait |
| Élément signature | aucun | **le fil des jours** : sept jours mesurés, sept jours attendus, la température dehors écrite sous chaque jour |

**Pourquoi une police de chiffres.** Les héros de l'appli sont des nombres (€, kWh, °C). Une police
étroite à chiffres alignés tient « ≈ 1 171 € » sur 390 px sans retour à la ligne, et donne aux
montants une voix distincte du texte. Six polices libres ont été comparées sur les mêmes chiffres ;
Barlow Semi Condensed est retenue pour ses chiffres ouverts (6, 8, 9) et sa largeur.

**Le fil des jours** remplace le graphique à deux axes en haut de l'Accueil : des barres de chauffage
sur un seul axe, pleines pour le mesuré, hachurées pour l'attendu (jamais la couleur seule), et la
température en chiffres sous chaque jour. Il relie les deux fonctions livrées ce jour (« Cette
semaine » et « Les jours qui viennent », #799) en une seule image.

**Règles d'écriture montrées par la maquette.**
1. La phrase du verdict dit une chose ; une réserve qui demande une action devient une alerte à part.
2. Un chiffre n'est écrit qu'une fois par écran.
3. Un pourcentage est une phrase (« 30 % de moins qu'en 2025 à la même date »), pas « −30 % vs ».
   *Non retenu le 26/12/2026 (par délégation) : la forme « vs » avec sa référence écrite est une règle
   de revue déjà posée (#310), fabriquée en un seul endroit (`glossary.vsLabel`).*
4. Pas de point médian entre des métadonnées : une phrase, ou deux lignes.

### La maquette

[`maquettes/accueil-d-givre.html`](maquettes/accueil-d-givre.html), un fichier sans aucune requête (police
embarquée), données de la démo. Captures :
[390 clair](maquettes/captures/accueil-d-givre-390-clair.png),
[390 sombre](maquettes/captures/accueil-d-givre-390-sombre.png),
[1 280 clair](maquettes/captures/accueil-d-givre-1280-clair.png),
[1 280 sombre](maquettes/captures/accueil-d-givre-1280-sombre.png).

Rendu et mesure (depuis la racine) :
`FONTCONFIG_FILE=$PWD/web/e2e/polices-ci.conf node docs/design/maquettes/rendre-accueil-a.mjs accueil-d-givre "Barlow Semi Condensed"`.
Mesure du 26/12/2026 : 90 textes par capture, aucun non mesuré ; contraste le plus bas 5,11:1 en
clair (les lignes vertes de « L'année ») et 7,87:1 en sombre ; police chargée ; aucun débordement ;
aucune requête.

Comparée à la maquette A dans les mêmes conditions (390 px, police du poste, note de bas de page
retirée) : 291 mots contre 362, 2 008 px de haut contre 2 469.

**Ce que la maquette ne prouve pas.** Elle recompose aussi l'Accueil (gains classés et fil des jours
en première page, analyse du mois et sélecteur de période absents) : c'est un choix de produit,
séparé du choix graphique. Les barres du fil des jours sont dessinées à la main à partir des totaux
de la démo (117 et 174 kWh). Les couleurs de pièces, de tarifs et d'années n'ont pas été remesurées
sur le fond givre (écarts ΔE, `tokens.test.ts`) : les cartes restant blanches, l'écart attendu est
faible, mais il n'est pas vérifié. Le contraste élevé et les couleurs forcées ne sont pas maquettés.

## 4. Ce que cela change dans le design system

| Sujet | Aujourd'hui | Proposé |
|---|---|---|
| Jetons de surface et de texte | primitifs sand | primitifs slate (Radix) ou les six valeurs de la maquette ; les jetons sémantiques gardent leur nom |
| Accent | `--accent` iris | `--accent` = l'encre ; l'iris disparaît de l'interface (`--state-info` à redéfinir) |
| Typographie | 7 tailles et 3 graisses peintes | 5 tailles (14, 16, 22, 28, 40 px) ; graisses 400 et 600 ; rôle « chiffre » (`.num`) dans la police de chiffres |
| Texte courant | 14 px majoritaire | 16 px par défaut ; 14 px réservé aux légendes |
| Composants | carte partout | **ligne** (titre, raison, chiffre à droite), **carte-objet**, **alerte**, **fil des jours**, bouton plein encre |
| Graphiques | deux axes possibles | un axe ; la seconde mesure en chiffres ou dans un second graphique |
| Garde | `e2e:titres` mesure les titres | étendre la mesure : part du texte en 14 px par écran, graisses peintes |

**État au 26/12/2026.** Appliqué : le fil des jours et la ligne des gains sur l'Accueil, les replis, les liens
et les graisses sur tous les écrans, les tuiles en lignes sur téléphone ; la palette et la police sont celles de
« L'encre et la chaleur ». Reste, écran par écran (contenu et mise en
page) : #896.

## 5. Coût et ordre proposé

1. **Sans attendre la décision** (défauts mesurables, indépendants de la direction) : les replis sans
   affordance d'État des données (constat 7), les trois apparences de lien (8), la graisse 700 (5).
2. **Si D est retenue** : jetons de surface et d'encre (un fichier, `tokens.test.ts` relancé), puis la
   police de chiffres (22 kB, à compter dans le budget de chargement), puis l'Accueil, puis les
   écrans un par un, captures de référence régénérées à chaque écran.
3. **Si A est confirmée** : les règles d'écriture du § 3, le composant ligne et le fil des jours
   s'appliquent tels quels dans la palette sand ; seule la palette et la police diffèrent.

## 6. Choix qui reviennent au propriétaire

- **Direction** : garder A, passer à D, ou A avec les apports de D (lignes, fil des jours, police de
  chiffres). Recommandation de cet audit : D.
- **Accueil** : recomposé comme sur la maquette (conseil d'abord), ou contenu actuel dans la nouvelle
  direction.
- **Police** : Barlow Semi Condensed, ou garder Atkinson Hyperlegible Next (A) pour les titres.
- **Iris** : le retirer de l'interface, ou le garder pour les liens.
