# Design system v1.6 — proposition

*Novembre 2026. Fondé sur l'[inventaire](inventaire.md) (S-7.14) et l'[audit d'utilisabilité](audit-ux.md).
Le propriétaire a autorisé une **remise en cause complète** du design actuel : ce document compare
d'abord des systèmes existants (§ 1), en retient une base (§ 2), puis définit les jetons (§ 3), les
composants (§ 4) et les règles d'accessibilité (§ 5). Les [maquettes](maquettes/index.html) appliquent
cette direction ; leur feuille [`maquettes/ds.css`](maquettes/ds.css) est le prototype des jetons.*


**Sur tous les écrans (#885, 26/12/2026).** Deux graisses peintes seulement (400 et 600, `b` et `strong` compris), un chevron devant chaque repli, une seule apparence de lien, et sur téléphone les tuiles hors Accueil deviennent les lignes d'un seul objet, séparées par un trait. `npm run e2e:titres` mesure les graisses, les replis et les liens peints.

## 1. Banc d'essai (benchmark)

Contraintes du projet : PWA **Vite + TypeScript sans framework**, HTML produit par gabarits, **CSP
stricte et Trusted Types** (S-8.5, S-8.9), **budget de taille** en CI (281 kB gzip pour le script
d'entrée ; la feuille actuelle pèse 6,6 kB gzip), **ECharts** pour 11 types de graphiques, interface en
**français**, accessibilité WCAG 2.2 AA (AAA en contraste élevé), mode sombre, contraste élevé,
couleurs forcées, mode simple FALC, texte système à 200 %.

| Critère | **DSFR** (État français) | **GOV.UK Frontend** | **Web Awesome** (ex-Shoelace) | **Open Props** | **Radix Colors** | **Pico CSS** | **Material 3** (Material Web) |
|---|---|---|---|---|---|---|---|
| Nature | design system complet (CSS + JS + gabarits) | design system complet (Sass + JS) | composants Web Components (Lit) + thèmes | jetons CSS seuls (variables) | palettes de couleurs (12 crans) | feuille de style « sans classes » | composants Web Components + jetons |
| Aspect | institutionnel, marque de l'État | institutionnel, très sobre | moderne, soigné, thèmes variés | neutre (on construit dessus) | neutre, couleurs justes | sobre, agréable | Android, arrondi, coloré |
| Facilité d'usage pour un foyer | très bonne (formulaires, textes) | excellente (recherche usagers) | bonne | dépend de nous | dépend de nous | bonne | bonne |
| Accessibilité | conçu pour le RGAA, composants audités | WCAG 2.2 AA, recherche publique | annoncée « built with accessibility in mind » | n/a (jetons) ; à nous | contrastes pensés par cran (texte sur fond) | correcte, contraste par défaut | correcte |
| Mode sombre | oui (`data-fr-scheme`) | **non** (forced-colors seulement) | oui, thème sombre officiel | oui (normalize clair / sombre) | oui, chaque échelle a sa version sombre | oui, automatique | oui |
| Poids | lourd (CSS complet + icônes + police Marianne) | moyen (Sass, ne garder que l'utile) | runtime Lit + chaque composant, Shadow DOM | ≈ 21,6 kB gzip complet, **quelques kB** avec import partiel ou JIT | < 1 kB par échelle | ≈ 10-13 kB gzip | lourd |
| Licence | Etalab 2.0, **usage réservé aux administrations et aux domaines .gouv.fr** ; police Marianne à part | MIT (code), marque de la Couronne exclue | MIT (cœur gratuit), Pro payant | MIT | MIT | MIT (nom et logo exclus) | Apache 2.0 |
| Jetons de thème | oui (couleurs de la marque) | Sass | oui, propriétés CSS | **c'est le produit** | **c'est le produit** | propriétés CSS | oui, propriétés CSS |
| Graphiques ECharts | aucun lien | aucun | aucun | variables lisibles par `getComputedStyle` (comme `cssVar()` aujourd'hui) | idem, palettes catégorielles et séquentielles à composer | aucun | aucun |
| Français | **natif** (textes, règles de rédaction) | anglais (règles de rédaction exemplaires) | anglais, traductions | sans objet | sans objet | sans objet | anglais |
| CSP / Trusted Types | JS propre au DSFR à auditer | JS léger | Shadow DOM, styles adoptés : compatible mais à tester | **aucun JS** | **aucun JS** | aucun JS | Shadow DOM |
| Maintenance (nov. 2026) | active (v1.14 / 1.15) | active | active (successeur de Shoelace, qui est en LTS) | active | active | **archivé : v2.1.1 « dernière version »** | **mode maintenance** annoncé par Google |
| Verdict | **interdit** (pas une administration) ; on s'en inspire pour le contenu et les patrons de formulaires | inspiration (contenu, formulaires, messages d'erreur), pas de mode sombre | possible mais surdimensionné, et remplacerait nos gabarits par des composants à apprendre | **retenu comme socle des échelles** | **retenu pour les couleurs** | écarté (archivé) | écarté (maintenance, look Android) |

Références « tableaux de bord énergie / données » regardées pour les graphiques : la palette validée
de l'actuel `charts.ts` (ordre testé pour les daltoniens), les recommandations d'ECharts sur les
**motifs** (`aria.decal`) et sur les thèmes (`registerTheme`), et les règles d'accessibilité des
graphiques du GOV.UK Design System (texte d'abord, tableau en alternative).

## 2. Recommandation : un système maison léger, sur Open Props + Radix Colors

**Proposition : « système Foyer » = nos propres composants CSS (sans framework, sans Shadow DOM),
construits sur les échelles d'Open Props (espacements, tailles, rayons, ombres, courbes
d'animation) et les palettes de Radix Colors (gris chaud « sand », accent « iris », usages
« orange » et « blue », états « grass », « amber », « tomato »), avec les règles de rédaction et
les patrons de formulaires du DSFR et de GOV.UK comme référence (pas leur code).**

Pourquoi :

1. **Zéro JavaScript ajouté**, donc rien à revoir pour la CSP et les Trusted Types, et un coût de
   quelques kilo-octets : on n'importe que les variables utilisées (import partiel ou
   `postcss-jit-props`), ou on recopie les valeurs dans `tokens.css` en citant la source.
2. **Les échelles résolvent les constats de l'inventaire** (19 tailles de texte, 6 rayons, 30 marges
   uniques) sans réinventer des valeurs.
3. **Radix Colors donne des couleurs par rôle** (fond d'application, fond de composant, bordure,
   texte peu contrasté, texte très contrasté) **en clair et en sombre**, ce qui remplace nos
   4 redéfinitions à la main ; la variante contraste élevé se dérive en prenant les crans 11-12.
4. **Nos composants restent nos gabarits HTML** (`ui.ts`, `seg()`, `table()`…) : la migration se fait
   vue par vue, sans réécrire la logique, et les tests e2e et axe restent valables.
5. **Indépendance** : deux dépendances de **données** (des valeurs), sous licence MIT, remplaçables ;
   pas de bibliothèque de composants qui pourrait passer en maintenance (Pico, Material Web).

Ce qui est écarté et pourquoi : DSFR (réservé aux administrations), Web Awesome (excellente qualité,
mais un runtime Lit, du Shadow DOM à concilier avec Trusted Types et un vocabulaire de composants à
apprendre pour une appli d'une quinzaine de composants), Pico (archivé), Material 3 (maintenance,
identité Android peu adaptée à un tableau de bord sobre), GOV.UK (pas de mode sombre).

## 3. Jetons

Trois niveaux : **primitifs** (valeurs Radix / Open Props), **sémantiques** (rôle : `--surface-card`,
`--text-muted`, `--usage-heating`…), **composants** (rares : `--tab-height`). Seuls les jetons
sémantiques sont utilisés dans les vues. Les valeurs ci-dessous sont celles de Radix Colors (à
contrôler au validateur de contraste lors de S-7.18).

### 3.1 Couleurs d'interface

| Jeton sémantique | Clair | Sombre | Rôle |
|---|---|---|---|
| `--surface-page` | sand 2 `#f9f9f8` | sand 1 `#111110` | fond de page |
| `--surface-card` | blanc `#ffffff` | sand 2 `#191918` | cartes |
| `--surface-sunken` | sand 3 `#f1f0ef` | sand 3 `#222221` | champs, pistes de segments |
| `--border` | sand 6 `#dad9d6` | sand 6 `#3b3a37` | bordures |
| `--text` | sand 12 `#21201c` | sand 12 `#eeeeec` | texte principal |
| `--text-muted` | sand 11 `#63635e` | sand 11 `#b5b3ad` | texte secondaire (≥ 4,5:1 sur cartes) |
| `--accent` | encre `#15191c` | encre claire `#eceff0` | bouton principal, onglet et segment actifs (D139 : l'interface est à l'encre) |
| `--accent-text` | encre `#15191c` | encre claire `#eceff0` | liens (soulignés), texte d'accent |
| `--accent-soft` | papier 2 `#eef1f2` | papier 4 `#262d31` | fond de l'onglet actif, puce sélectionnée |
| `--focus` | iris 9 + anneau 3 px | iris 11 | contour de focus : le seul iris de l'interface |

**Direction D « L'encre et la chaleur » (D139, tranchée le 26/12/2026).** L'interface est à l'encre
sur du papier (`--paper-*`, `--ink-*` : un gris froid qui laisse la chaleur aux données) ; une
couleur à l'écran est une mesure ou un état. L'iris ne garde que le contour du focus, l'année la
plus récente et l'état « info ». Titres et chiffres en Bricolage Grotesque (`--font-heading`), texte
en Atkinson Hyperlegible Next (`--font-body`), embarquées et réduites au français (`web/src/fonts/`,
54,7 kB, budget 60 kB dans `web/scripts/size-budget.mjs`). L'Accueil est à plat : un contour ne
reste que sur ce qui se touche. Gardé par `web/src/direction-d.test.ts`. Le paragraphe qui suit
décrit l'état d'avant, conservé pour l'histoire de la règle « aucune donnée dans l'accent », qui tient toujours.

**Accent iris (bleu-violet)** à la place de l'orange brûlé : l'orange est réservé au chauffage et le
bleu à l'eau chaude (constat C1 de l'audit) ; l'iris ne se confond avec aucun usage ni état. Il est
réservé aux actions et à la sélection : aucune donnée en iris, consignes comprises (#409, décision
du propriétaire en clôture de v1.7 ; `design-usage.test.ts`, sans exception).

### 3.2 Couleurs de données (un sens = une couleur)

| Jeton | Clair (cran 9 / texte cran 11) | Sens réservé |
|---|---|---|
| `--usage-heating` | orange `#f76b15` / `#cc4e00` | **chauffage**, uniquement |
| `--usage-water` | bleu `#0058a3` (sombre `#9ad3ff`) / `#0d74ce` ; au moins 15 points de clarté (L*) d'écart avec le chauffage, pour le noir et blanc (#904) | **eau chaude**, uniquement |
| `--usage-other` | sand 9 `#8d8d86` (#742 : ≥ 3:1 sur les cartes ; sand 8 faisait 1,9:1) | autres usages |
| `--usage-standby` | sand 11 `#63635e` + hachures (#742 : un cran après « Autres usages », à ΔE*ab ≥ 12) | veille |
| `--series-measure` | sand 12 (trait) | une mesure isolée (puissance, température mesurée) ; aussi : Air et confort › cave, « Température moyenne » ; Usages › Autres usages en détail, chaque appareil, mesuré par une prise ou saisi (#446) |
| `--series-reference` | sand 9, pointillé | référence (puissance souscrite, signature, attendu) ; **consigne** (« Température demandée », en tirets : page Pièce, températures d'une pièce ; décision du propriétaire en clôture de v1.7 : la dernière donnée en iris) ; aussi : Air et confort › cave, « Point de rosée » (pointillé) ; Reconstitution, « Reconstitué » (empilé sur « Mesuré ») (#446) |
| `--year-0` … `--year-3` | iris 12, sand 9, puis sand 11 pour les plus anciennes (sombre : iris 12, sand 9, sand 11 sombres) | **années** : la plus récente en iris plein, la précédente en gris chaud, les plus anciennes dans un gris plus marqué ; toutes ≥ 3:1 sur les cartes (#742, proposé : entre 3:1 sur la carte et 3:1 de l'iris il ne tient qu'un gris, d'où la fin de l'éclaircissement) ; jamais orange ni bleu |
| `--room-1` … `--room-8` | sarcelle, cramoisi, jaune, prune, herbe, brun, cyan, rouge (Radix), **sans** orange, bleu ni iris ; deux pièces à ΔE*ab ≥ 20 entre elles et des usages, dans chaque thème (#399, `tokens.test.ts`) | pièces, une couleur fixe par pièce (`roomColor`) ; un module de la station prend celle de sa pièce (`moduleColor`), l'extérieur `--series-reference` pointillé |
| `--tariff-peak` / `--tariff-offpeak` | slate 11 b `#52565e` (gris bleuté, un cinquième du chemin vers slate 12) / indigo 11 (bleu nuit) ; sombre : slate 11 / indigo 11 sombres ; contraste élevé : indigo 12 pour les heures creuses (#435), en sombre indigo 12 b `#cbd7ff` (un cinquième du chemin vers indigo 11) ; à ΔE*ab ≥ 20 des pièces, des usages, des encres de série (#446) et entre eux, heures creuses ≥ 3:1 sur le fond d'un planning (`tokens.test.ts`) | **heures pleines / creuses** : Usages › Heures pleines / creuses (barre de parts, graphique), hachures « Heures creuses » des plannings (page Pièce, Outils › Mes plannings) ; couleur par sens du tarif (`tariffColor`), jamais une couleur de pièce (`design-usage.test.ts`) |
| `--seq-1` … `--seq-5` | rampe d'encre sand 4, 9, 11, 11 b `#41403c`, 12 (clair), inversée en sombre (sand 4, 9, 10 b `#93918a`, 11, 12 sombres) (#409 : jamais l'iris de l'accent, réservé aux actions et à la sélection) ; #742 : crans 2 à 5 ≥ 3:1 sur les cartes, deux crans voisins à ΔE*ab ≥ 12 ; le cran 1 (« le moins ») reste pâle, et chaque pièce du plan a un contour `--border-strong` (≥ 3:1) et sa valeur écrite | calendrier, cartes de chaleur, CO₂, plan |
| `--state-good` / `--state-warn` / `--state-bad` / `--state-info` | grass 11 `#2a7e3b` · amber 11 `#ab6400` · tomato 11 `#d13415` · iris 11 | baisse / attention / hausse ou erreur / information |

Règles : rouge = « plus de dépense », vert = « moins de dépense » ; pour une **température** on
n'utilise ni rouge ni vert, mais la rampe ou le texte (« +1,2 °C »). Toute série a aussi un motif ou
un libellé direct (inventaire § 7, `decal`).

Les deux encres de série (#446) : jamais une couleur de pièce pour une série qui n'est pas une pièce (`design-usage.test.ts`) ; à ΔE*ab ≥ 20 des pièces, des usages, des tarifs et entre elles dans chaque thème, et l'encre d'un appareil aussi de « Veille » et « Non attribué » (`tokens.test.ts`). Un appareil saisi ne prend pas `--series-reference` : sand 9 est aussi « Non attribué » (`--usage-other`, #742), son voisin ; son libellé « saisi » le distingue d'une prise « mesuré ».

### 3.3 Typographie (6 crans, 2 graisses)

Police système (inchangée, aucune police web). Base = taille du système (100 %, 16 px par défaut,
au lieu de 93,75 %) pour la persona senior (#22).

| Jeton | Taille | Interligne | Emploi |
|---|---|---|---|
| `--font-xs` | 0,8125 rem (13 px) | 1,4 | badges, axes de graphique (minimum) |
| `--font-sm` | 0,875 rem (14 px) | 1,45 | aides, légendes, libellés de tuiles |
| `--font-md` | 1 rem (16 px) | 1,5 | texte, boutons, champs |
| `--font-lg` | 1,25 rem (20 px) | 1,35 | titres de carte |
| `--font-xl` | 1,5 rem (24 px) | 1,25 | titre de page, verdict |
| `--font-2xl` | 2 rem (32 px) | 1,1 | chiffre clé des tuiles |

**Rôles typographiques (#735, [D135](../bmad/decisions.md), proposée, à confirmer).** La taille d'un
texte dit son **rôle**, pas le niveau de son titre : une classe par rôle (`web/src/style.css`), chacune
lue sur un seul jeton. Un titre sans classe prend le rôle de son niveau (h1, h2, h3) ; un titre dont le
rôle n'est pas celui de son niveau porte la classe du rôle (le niveau suit l'ordre de la page, #745).

| Rôle | Classe | Jeton | Taille, graisse | Élément |
|---|---|---|---|---|
| Titre de page | `.t-page` | `--font-xl` | 24 px, 600 | le h1 de l'écran (un seul, #403) |
| Titre de carte | `.t-card` | `--font-lg` | 20 px, 600 | le premier titre d'une carte (h2, `card()`) |
| Sous-titre | `.t-sub` | `--font-md` | 16 px, 600 | une partie d'une carte (h3) |
| Étiquette de tuile | `.t-tile` | `--font-sm` | 14 px, 400, gris | un paragraphe, **jamais un titre** (`tile()`) |

La phrase du **verdict** (`.verdict-title`, `--font-xl`) est un rôle à part : la phrase clé de l'écran,
pas un titre de carte. `npm run e2e:titres` mesure les titres **peints** des 12 écrans principaux (les
cinq onglets, une pièce, Air et confort, Chauffe-eau, État des données, Rapport, Aide, ⚙ Paramètres) :
chaque rôle à la taille de son jeton, la même partout. Les tailles sont un défaut réversible : la
direction graphique (D113) changera les jetons, pas les classes.

Graisses : 400 et 600 (plus de 500 ni 650). Chiffres `tabular-nums` partout où ils sont alignés.
Graphiques : tailles **dérivées de `--font-xs` / `--font-sm`** lues au rendu (`getComputedStyle`),
donc sensibles au texte système. Mode simple : `--font-md` passe à 1,25 rem par redéfinition du jeton.

### 3.4 Espacements, rayons, élévation, mouvement (Open Props)

| Famille | Jetons |
|---|---|
| Espacements (grille de 4 px) | `--space-1` 4 · `--space-2` 8 · `--space-3` 12 · `--space-4` 16 · `--space-5` 24 · `--space-6` 32 · `--space-7` 48 |
| Rayons | `--radius-xs` 2 (pastilles, clés de légende, barres fines ; #734, proposé) · `--radius-sm` 6 (champs, puces) · `--radius-md` 10 (boutons, tuiles) · `--radius-lg` 16 (cartes, feuilles) · `--radius-full` |
| Élévation | `--shadow-1` (cartes, clair seulement) · `--shadow-3` (menus, feuilles) ; en sombre, une bordure remplace l'ombre |
| Cibles | `--target-min` 44 px (tous les contrôles tactiles) |
| Mouvement | `--ease-out` (Open Props `--ease-out-3`), durées 120 / 200 ms ; **nul** sous `prefers-reduced-motion` |
| Mise en page | `--content-max` 1 100 px ; rupture à 760 px (onglets en haut, 2 colonnes pour les pages de cartes indépendantes : Usages, Air et confort, #408), puis à 1 280 px (onglets dans un rail à gauche, D163) ; listes et formulaires à 768 px au plus (#955) ; paragraphes limités à 70 ch (~75 caractères, WCAG 1.4.8) |

## 4. Composants

| Composant | Anatomie | Variantes | Remplace (inventaire § 5) |
|---|---|---|---|
| **Barre d'onglets** | 5 boutons icône + libellé, `aria-current="page"`, fond `--accent-soft` sur l'actif ; sur téléphone, libellé de l'actif en graisse normale (il tient dans son onglet à 320 px, #434) | bas (mobile), haut (≥ 760 px), rail à gauche (≥ 1 280 px, D163 ; pas en vue simple) | `.tabs` |
| **En-tête** | titre, **pastille d'état** (point coloré + « Données du 8 nov. »), bouton ⚙ ; en sous-page : flèche retour + titre | page, sous-page | `.top`, menu ⋮ |
| **Carte** | titre (`.t-card`, `--font-lg`), sous-titre gris (période · source), contenu, pied « Comment c'est calculé » | standard, **simulation** (bordure pointillée + étiquette « Simulation »), **à activer** (grise, action) | `.card` (défini 2 ×), sous-cartes |
| **Tuile chiffrée** | libellé (`.t-tile`, un paragraphe, pas un titre), chiffre (`--font-2xl`), ligne d'écart (▲▼ + texte « que l'an dernier ») | standard, mise en avant, compacte (grille 2 × 2) | `.kpi` |
| **Verdict** | icône d'état (forme + couleur), phrase, détail ; **seulement** pour le verdict du mois | moins / comme d'habitude / plus | `.verdict` |
| **Alerte** | icône, titre court, texte, action | info, attention, erreur, succès ; repliable ; groupe d'alertes | `.verdict` détourné, `.stale`, `.notice`, `.error`, `.settings-msg`, `.ok/.ko` |
| **Sélecteur de période** | puce « 12 derniers mois ▾ » → feuille avec les libellés du § 4.1 de l'architecture + « Choisir des dates » | — | `select` de période, `.seg` Jour/Sem./Mois/An (passent dans la feuille, #20) |
| **Segment** | 2 à 4 options, `role=radiogroup` | — | `.seg` (bon modèle, gardé) ; **retour à la ligne** au lieu de déborder à 200 % |
| **Puces** | filtres multiples (années), `aria-pressed` | — | `.chip` |
| **Liste** | ligne = titre + sous-titre + valeur à droite + chevron | navigation, réglage (valeur), interrupteur | listes de pièces, de sources, de paramètres |
| **Tableau** | en-têtes fixes, colonne 1 figée, **ombre de défilement** visible | simple, repliable « Voir les valeurs » | `.table-wrap` |
| **Tableau en fiches** (#914) | sous 600 px, un tableau affiché hors repli se lit ligne par ligne : le nom, puis chaque valeur sous l'intitulé de sa colonne ; au-delà, le tableau | jamais pour une grille heure par heure | `table(…, { stack: true })`, `.table-stack` |
| **Graphique** | titre de carte, résumé en une phrase au-dessus, graphique, légende **directe** (étiquettes en bout de série), tableau en repli | barres, courbes, aires, nuage, calendrier, cascade | `.chart` + hauteurs en ligne |
| **Formulaire** | libellé au-dessus, aide sous le libellé, champ 44 px, erreur sous le champ (texte + icône), bouton principal en bas | texte, nombre avec unité, date (format français), sélection, interrupteur | 4 façons de libeller, `.toggle` / `.check` |
| **Boutons** | principal (accent plein), **secondaire** (contour), tertiaire (texte), destructif | normal, petit | `.primary`, `.link`, bouton natif gris ; destructif : `.btn.danger` (contour `--state-bad`), toujours après une confirmation (#518) |
| **Feuille** (bottom sheet) / **dialogue** | poignée, titre, contenu, actions ; focus piégé, Échap, retour au déclencheur | feuille (mobile), dialogue centré (bureau) | menu ⋮, panneaux `details` |
| **État vide / à activer** | icône, phrase, action | vide, à activer, hors ligne, erreur | `.empty`, cartes absentes |
| **Pastille de couleur** | carré 12 px + motif | — | `.swatch`, `.share-legend i`, `.tt-key` (3 → 1) |
| **Terme du glossaire** | mot souligné pointillé → info-bulle accessible | tous modes | `.term` (mode simple seulement) |

## 5. Règles d'accessibilité (contrôlées en CI)

1. Contraste : texte ≥ 4,5:1 (≥ 7:1 en `prefers-contrast: more`), éléments graphiques ≥ 3:1, en clair
   **et** en sombre ; axe-core avec `color-contrast` et `color-contrast-enhanced`.
2. Jamais la couleur seule : ▲ ▼ + mot, motifs dans les graphiques, libellés directs.
3. Cibles ≥ 44 px ; texte système à 200 % sans défilement horizontal à 360 px (nouveau test e2e).
4. Chaque graphique : résumé textuel (S-7.2) **visible** au-dessus et tableau en repli.
5. Focus visible 3 px `--focus`, ordre logique, Échap ferme feuilles et dialogues, focus rendu au
   déclencheur ; en ouvrant une sous-page, le focus va sur son titre.
6. `prefers-reduced-motion`, `forced-colors` (mots-clés système), `prefers-contrast` gérés par jetons.
7. Langage : phrases de 20 mots au plus (15 en mode simple), glossaire partout, dates et heures
   locales, sigles expliqués. **Aucune césure à 100 % de texte** (#407, #434) : un mot passe entier
   à la ligne ; la coupe par trait n'est permise qu'en gros texte (dès ~120 %), où un mot peut ne
   plus tenir sur sa ligne (titres, noms de liste, libellés d'interrupteur). Le balayage
   (`web/e2e/sweep.mjs`, « mot-coupe ») le vérifie.
8. **Aucune couleur, taille, marge ou rayon hors jetons** : un test (grep sur `style.css` et les
   gabarits) échoue sur un `#hex`, un `px` de taille de police ou un `style=` hors liste blanche.

## 6. Organisation des fichiers proposée

```
web/src/styles/
  tokens.primitives.css   # valeurs Radix Colors + Open Props retenues (sources citées)
  tokens.css              # jetons sémantiques, clair / sombre / contraste élevé / couleurs forcées
  base.css                # reset léger, typographie, focus
  components/*.css        # un fichier par composant du § 4
web/src/ui/               # gabarits TypeScript des composants (card(), tile(), alert(), sheet()…)
```

ECharts : un thème unique `registerTheme('foyer', …)` construit à partir des jetons à chaque
changement de thème, au lieu des couleurs passées graphique par graphique.

## Sources

- DSFR : dépôt [GouvernementFR/dsfr](https://github.com/GouvernementFR/dsfr) (licence, conditions
  d'utilisation réservées aux administrations, `data-fr-scheme` pour le mode sombre) ;
  [Système de design, info.gouv.fr](https://www.info.gouv.fr/organisation/service-d-information-du-gouvernement-sig/systeme-de-design) ;
  [Légifrance et le DSFR](https://www.info.gouv.fr/actualite/legifrance-et-le-dsfr-comment-faciliter-l-acces-au-droit) (thème clair / sombre).
- GOV.UK Frontend : [alphagov/govuk-frontend](https://github.com/alphagov/govuk-frontend) (MIT,
  documentation sous Crown copyright / OGL).
- Web Awesome : [shoelace-style/webawesome](https://github.com/shoelace-style/webawesome) (MIT, thème
  sombre, Lit) ; [Shoelace](https://shoelace.style/) en maintenance ;
  [comparaison Web Awesome / Shoelace](https://blog.fontawesome.com/how-does-web-awesome-stack-up-against-shoelace/).
- Open Props : [argyleink/open-props](https://github.com/argyleink/open-props) ; taille du paquet
  ([depscope](https://depscope.dev/pkg/npm/open-props)) ; [CSS-Tricks](https://css-tricks.com/tag/design-token/).
- Radix Colors : [documentation (alias, rôles des crans)](https://radix-ui.com/colors/docs/overview/aliasing),
  [Radix Themes, couleurs](https://www.radix-ui.com/themes/docs/theme/color).
- Pico CSS : [picocss/pico](https://github.com/picocss/pico) (dépôt archivé, v2.1.1 « dernière version »),
  [picocss.com](https://picocss.com/).
- Material Web : [annonce du mode maintenance (#5642)](https://github.com/material-components/material-web/discussions/5642),
  [9to5Google](https://9to5google.com/2024/06/25/material-web-components/).
- Interne : [inventaire.md](inventaire.md), [audit-ux.md](audit-ux.md), `web/src/charts.ts`,
  `web/scripts/size-budget.mjs`.

Valeurs de couleurs relevées dans les palettes publiées de Radix Colors ; à recontrôler au
validateur de contraste avant adoption (S-7.18). Lecture des sources : 9 novembre 2026.
