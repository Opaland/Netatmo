# Maquettes

Deux générations de maquettes statiques vivent ici : celles de la **v1.6** (`index.html` et ses
écrans, feuille commune `ds.css`, captures `captures/*-clair.png` et `*-sombre.png` sans préfixe), et
la maquette de l'**Accueil dans la direction A « Foyer chaleureux »** de la refonte graphique (#730),
décrite ci-dessous. Aucune n'est dans l'appli.

## Accueil, direction A « Foyer chaleureux » (#730)

Le propriétaire a choisi la direction A (D113, `docs/bmad/decisions.md`), avec les chiffres
tabulaires de la direction B. Avant d'appliquer la refonte écran par écran, il voit l'Accueil ainsi.

- **La maquette** : [`accueil-a.html`](accueil-a.html), un seul fichier (CSS en ligne, icônes en SVG
  dans la page, police embarquée) qui ne fait **aucune requête**. Données de la démo seulement
  (« Maison démo »), aucun nom ni valeur réels. Un bouton en bas de page bascule clair / sombre ; le
  thème du système est suivi par défaut. Le graphique « Consommation et froid » est redessiné à la
  main (barres et courbe approchées de celles de la démo) : il montre l'allure, pas des chiffres
  calculés.
- **Les captures**, rendues par Chromium dans la police de la CI (DejaVu Sans pour le texte courant) :
  - [`captures/accueil-a-390-clair.png`](captures/accueil-a-390-clair.png)
  - [`captures/accueil-a-390-sombre.png`](captures/accueil-a-390-sombre.png)
  - [`captures/accueil-a-1280-clair.png`](captures/accueil-a-1280-clair.png)
  - [`captures/accueil-a-1280-sombre.png`](captures/accueil-a-1280-sombre.png)
- **Pour les refaire et mesurer le contraste** (depuis la racine du dépôt, après `npm ci` dans `web/`) :
  `FONTCONFIG_FILE=$PWD/web/e2e/polices-ci.conf node docs/design/maquettes/rendre-accueil-a.mjs`
  (`PW_CHROMIUM_PATH` choisit un Chromium, comme pour les e2e). Le script écrit les quatre captures,
  mesure **chaque texte peint** contre la surface qui est sous lui et échoue sous 4,5:1, sur tout texte
  qu'il ne sait pas mesurer (posé sur une `background-image`, dégradé ou hachures, ou sous une
  `opacity` inférieure à 1 : compté « non mesuré » et nommé, #860), si la police
  de titres ne s'est pas chargée, si la page défile en largeur ou si elle demande quoi que ce soit
  hors du fichier. Mesure du 17/12/2026, refaite le 21/12/2026 : 91 textes par capture, aucun non mesuré ; le plus bas est 5,07:1 en clair
  (les pourcentages verts « −15 % », `--state-good` sur blanc) et 7,22:1 en sombre (« démo »,
  « Comparer les offres » sur le fond iris) ; aucune requête, aucun débordement.

### Ce que la maquette montre

Les contenus de l'Accueil de la démo d'aujourd'hui, dans leur ordre : en-tête (« Maison démo »,
pastille d'état des données, roue des paramètres), choix de la période, verdict (« 1 € de moins que
d'habitude », la jauge du mois), les trois tuiles et « Cette semaine », l'alerte du nouveau tarif,
« Ce qui a compté », « Consommation et froid », « Analyse du mois », puis la barre de cinq onglets
avec **« Usages »** à la place de « Compteur » (D117). Sur téléphone la barre est en bas ; à partir
de 760 px elle passe sous l'en-tête et les cartes suivent la grille de 12 colonnes déjà en place
(D136, #852).

### Ce qui change par rapport à l'appli actuelle

Références actuelles : `web/e2e/screenshots/mobile-clair-accueil.png`,
`web/e2e/screenshots/mobile-sombre-accueil.png` et `web/e2e/screenshots/bureau-accueil.png`
(non versionnées depuis D149 : artefact `captures-demo` de la CI, ou `npm run e2e`).

| | Aujourd'hui | Maquette A |
|---|---|---|
| Titres (page, cartes, verdict) et chiffres clés des tuiles | police du système | **Atkinson Hyperlegible Next**, graisse 600 |
| Chiffres | tabulaires dans les tuiles seulement | **tabulaires partout** (`font-variant-numeric: tabular-nums` sur la page), les colonnes de nombres s'alignent |
| Cartes et tuiles | bordure et ombre légère (`--shadow-1`) en clair | **bordure seule, sans ombre**, dans les deux thèmes |
| Accent iris | onglet actif et liens | aussi : une icône au trait devant chaque titre de carte, l'onglet actif en pastille, les liens en iris (`--accent-text`) |
| Pastille du verdict | gris neutre | **fond vert pâle et flèche verte** (`--state-good-soft`, `--state-good`) : la baisse est une bonne nouvelle |
| Onglets | « Compteur » | **« Usages »** (D117) |
| Couleurs | jetons de `web/src/styles/` | **les mêmes jetons**, copiés tels quels (aucune couleur nouvelle) |

Les icônes sont celles du jeu unique déjà en place (`web/src/icons.ts`, D137, #850) ; la grille est
celle de D136 (#852). Rien d'autre ne bouge : textes, ordre, tailles de texte (D135).

### Choix proposés, à confirmer

- **La police de titres : Atkinson Hyperlegible Next** plutôt qu'Inter Tight. Les deux sont libres
  (SIL OFL 1.1) et ont des chiffres tabulaires (fonction `tnum`, vérifiée dans les fichiers) ;
  Atkinson est faite pour la lisibilité (0 et O, 1 et l distincts), plus ronde, donc plus « foyer »,
  et pèse **12,7 kB** en woff2 (latin, graisse 600) contre 22,7 kB pour Inter Tight. Elle est
  embarquée dans la maquette (fichier woff2 de `@fontsource/atkinson-hyperlegible-next` 5.3.1, en
  `data:` URL, licence citée en tête du fichier). Il lui manque « ≈ » et l'espace fine insécable :
  ces signes prennent la police du système, sans trou visible.
- **Une seule graisse (600)**, pour les titres et les chiffres clés ; le texte courant reste dans la
  police du système (rien à charger, la taille choisie par le téléphone respectée).
- **Les rayons inchangés** : 16 px pour les cartes (`--radius-lg`), 10 px pour les tuiles et les
  commandes (`--radius-md`).
- **L'accent** : iris, plus présent (icônes de titres de carte, onglet actif), jamais pour une
  donnée (D114 : la couleur dit la pièce).
- **La pastille verte du verdict** quand il baisse (elle resterait neutre sur « comme d'habitude »).

### Coût de la police dans le budget du premier écran

Le budget (CONTRIBUTING.md §2, `web/scripts/size-budget.mjs`) compte les scripts du premier écran,
pas les polices. Une police de titres y ajouterait **12,7 kB** (un woff2 est déjà compressé : gzip
n'y gagne rien, 12,7 kB mesurés), chargée avec `font-display: swap` : les titres s'affichent tout de
suite dans la police du système, puis changent de police. Proposé, à confirmer : compter la police
dans le script de taille, à côté des scripts (le premier écran mesuré au moment de cette maquette est
donné dans la PR).

### Ce qui viendrait ensuite, après la réponse du propriétaire

1. **Les jetons** : `--font-heading` et la police auto-hébergée (`web/public/`, `font-display: swap`,
   préchargée), les chiffres tabulaires sur `body`, `--shadow-1` retiré des cartes ; le script de
   taille compte la police. Les captures de référence de tous les écrans changent alors une fois.
2. **Les écrans un par un**, l'Accueil d'abord, chacun dans sa PR avec ses captures (clair, sombre,
   390 px et 1 280 px) et ses mesures (`e2e:titres`, balayage à 200 %, contraste).

## Direction D « L'encre et la chaleur » (proposition du 26/12/2026)

Proposée par l'audit du 26/12 ([`../audit-2026-12.md`](../audit-2026-12.md)), **retenue par le
propriétaire le 26/12/2026** (D139, #893), l'Accueil d'abord : elle remplace la direction A (D113). Deux pages statiques d'un seul fichier chacune,
données de la démonstration, graphiques dessinés à la main :

- [`systeme-d.html`](systeme-d.html) : les trois règles, les couleurs, la typographie, dix
  composants, ce qui change ;
- [`accueil-d.html`](accueil-d.html) : l'Accueil, téléphone et bureau, clair et sombre (bouton en
  bas de page) ; captures en clair dans `captures/accueil-d-390.png` et `accueil-d-1280.png`.

Les sources sont dans `direction-d/` (gabarits, `base.css`, les deux polices réduites au français,
sous licence SIL OFL 1.1). Les pages se reconstruisent et se contrôlent par :

```bash
FONTCONFIG_FILE=$PWD/web/e2e/polices-ci.conf node docs/design/maquettes/rendre-direction-d.mjs
```

Le script échoue sur une requête hors du fichier, une police non chargée ou un défilement
horizontal, à 390 et 1 280 px, en clair et en sombre.

## Accueil, direction D, variante « Givre et braise » (non retenue)

Une variante proposée le même jour et non retenue, décrite dans [`../direction-d-givre-et-braise.md`](../direction-d-givre-et-braise.md) (l'autre maquette de la direction D,
« L'encre et la chaleur », est décrite juste au-dessus). La maquette est [`accueil-d-givre.html`](accueil-d-givre.html)
(un fichier, aucune requête, Barlow Semi Condensed 600 embarquée, licence SIL OFL 1.1 ; données de la
démo). Ses captures sont `captures/accueil-d-givre-*.png`. Le même script les rend et mesure le contraste :
`FONTCONFIG_FILE=$PWD/web/e2e/polices-ci.conf node docs/design/maquettes/rendre-accueil-a.mjs accueil-d-givre "Barlow Semi Condensed"`.
Sans argument, le script rend la maquette A comme avant.
