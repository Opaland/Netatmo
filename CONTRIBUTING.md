# Contribuer

Merci de votre intérêt ! Ce guide vise une première pull request **en moins d'une heure**. Le projet
est personnel mais ouvert : corrections, compatibilité avec d'autres installations Intuis et
améliorations de l'application sont les bienvenues.

Les règles complètes (rôles BMAD, étiquettes, jalons, revues multi-personas) sont dans
[`docs/PROJET.md`](docs/PROJET.md). Ce guide en est le raccourci pratique.

## 1. Démarrer en 5 minutes

### Avec le devcontainer (recommandé)

Ouvrez le dépôt dans **VS Code → « Reopen in Container »** ou dans **GitHub Codespaces**.
Le conteneur ([`.devcontainer/devcontainer.json`](.devcontainer/devcontainer.json)) installe les mêmes
versions que la CI (Python 3.12, Node 22), les dépendances Python et web, et Chromium pour les tests
de bout en bout. L'application démarre seule sur le port **5173** : touchez « Essayer avec des données
de démonstration ». Aucun compte ni secret n'est nécessaire.

### Sans conteneur

Python 3.12 et Node 22 :

```bash
pip install -e ".[dev]"
cd web && npm ci && npm run dev     # puis « Essayer avec des données de démonstration »
```

## 2. Vérifications (les mêmes qu'en CI)

**Une seule commande les enchaîne** : `node scripts/porte.mjs` (ou `npm run porte` dans `web/`) lance
les étapes de `.github/workflows/ci.yml` dans leur ordre (hors WebKit) et s'arrête à la première rouge
en la nommant ; une étape qu'elle ne sait pas lire (un `run: |` sur plusieurs lignes, par exemple) la
fait échouer avant la première, nommée, plutôt que d'être sautée (#841). `--rapide` (lint, types,
tests) suffit avant un commit. Les étapes qui ne partagent rien (lint, types et tests, puis les parcours
e2e, chacun sur son port) tournent ensemble, autant à la fois que la moitié des processeurs : ce qu'une
étape écrit s'affiche en bloc quand elle finit. `PORTE_PARALLELE=1` les remet l'une après l'autre, pour
relire un échec sans rien d'autre à côté. Le détail :

| Où | Commande | Rôle |
|---|---|---|
| racine | `ruff check . && ruff format --check .` | lint et format Python |
| racine | `pytest -q` | tests du collecteur (API simulée, **aucun appel réseau**) |
| `web/` | `npx tsc --noEmit` | types TypeScript |
| `web/` | `npm test` | tests Vitest |
| `web/` | `npm run build && npm run size` | build, puis budget de taille du premier écran (entrée + chunks préchargés) |
| `web/` | `npm run e2e` | parcours de la démo dans Chromium (après `npm run build`), captures dans `web/e2e/screenshots/` (police de la CI seulement, ci-dessous) |

`npm run e2e` lance `vite preview` sur le port 4179 ; s'il est pris, choisissez-en un autre :
`E2E_PORT=4200 npm run e2e`. Les e2e refusent de démarrer sur un `dist/` plus ancien que les sources
(`web/e2e/dist-a-jour.mjs`), ou à une source supprimée depuis le build (la date du dossier compte,
#841 ; une source de premier niveau absente est refusée aussi, #865) : lancer `npm run build` d'abord.

Les **captures de référence** (`web/e2e/screenshots/`) sont celles d'un runner de la CI, rendues en
DejaVu Sans. **Elles ne sont plus versionnées** (D149, 27/12/2026 : elles faisaient les deux tiers de
la croissance du dépôt, et aucun contrôle ne les comparait) : chaque run de la CI les publie comme
artefacts (`captures-demo`, `captures-webkit`, `captures-webkit-parcours`, gardés 30 jours), et une PR
qui change un écran le montre par les captures de son run. `tests/test_captures_hors_git.py` refuse
une capture commitée. Le dossier des captures est écrit une fois, dans `web/e2e/captures.mjs` : sur un
poste où `fc-match sans-serif` ou `fc-match system-ui` ne donne pas DejaVu Sans (ou sans `fc-match`), les
e2e écrivent leurs captures dans `web/e2e/screenshots-poste/` (ignoré par git lui aussi) et le disent (#583,
`docs/APPRENTISSAGES.md` A15, A19). Pour produire les références sur un poste Linux :
`FONTCONFIG_FILE="$PWD/e2e/polices-ci.conf"` (dans `web/`, chemin absolu), qui inclut la
configuration du système et écarte Inter ; y écarter aussi la police que préfère le poste. Ce fichier
ne fait que **préférer** DejaVu Sans : si elle n'est pas installée (`fc-list` ne la connaît pas),
l'installer d'abord (paquet `fonts-dejavu-core`). Sans `fc-match` (Windows), et toujours sur macOS
(Chromium y dessine avec CoreText, non avec fontconfig), les captures vont dans
`screenshots-poste/` et les références se lisent dans la CI (artefact `captures-demo`) ou se produisent sous
Linux ; le message du script dit lequel de ces cas est le vôtre (#655). `E2E_OUT` choisit un autre
dossier.

**WebKit** (moteur de Safari, l'iPhone) n'est pas dans la porte locale : le job `e2e-webkit` de la CI
le lance. Sur un poste, `npx playwright install webkit` une fois (Linux : `--with-deps`), puis
`E2E_BROWSER=webkit npm run e2e:<script>`. Le **balayage** (`npm run e2e:sweep`, après les fixtures)
garde dans WebKit les mêmes invariants que dans Chromium (#595, A18), dans la portée réduite de la
CI (`SWEEP_SCOPE=webkit`, écrite dans `web/e2e/sweep.mjs` : la démo à 360 px et à 200 %, `trous-reels`
à 360 px, et l'explorateur de contrôles sur la démo à 360 px, #599, #600) ; `SWEEP_EXPLORE=0` en
retire l'explorateur, `SWEEP_SCOPE=ci` donne la portée Chromium entière. Tout e2e qui lit
`E2E_BROWSER` (ou le `BROWSER` de `web/e2e/captures.mjs`) est lancé par un job WebKit (`e2e-webkit`,
ou `e2e-webkit-parcours` en parallèle pour que WebKit ne dure pas plus que le job `e2e`) :
`web/src/e2e-webkit.test.ts` le refuse sinon (#596). Ce que le WebKit de Playwright ne permet pas est dit en tête du script avec sa raison
mesurée, et un échec propre à WebKit encore ouvert s'y compte comme **connu**, avec son issue
(`knownFailures`, `web/e2e/lib.mjs`) : écrit, sans faire échouer, et signalé quand il disparaît. En
WebKit, les captures s'écrivent `webkit-<nom>.png` ; `e2e:hauteurs` y mesure sans juger les limites.

**Durées de la CI** (#653) : `node scripts/durees-ci.mjs <run>` imprime la durée de chaque job d'un
run (chaque tentative) et de ses étapes longues (≥ 60 s, `--seuil`), installations des navigateurs
toujours comprises ; `--main 5` prend les cinq derniers runs verts de `ci.yml` sur `main` et résume,
par job, la plus courte et la plus longue durée et l'étape la plus longue (le tableau des revues,
§ « Durées de la CI ») ; `--pr 5` fait de même sur les runs des PR. `--rouges` y ajoute les runs rouges, et
compte chaque tentative : c'est là que se voit une étape coupée par sa borne (#673). Lecture seule de l'API publique des runs par `gh api` (la connexion de `gh`,
aucun secret du dépôt) ; rien n'est lancé. Les installations des navigateurs et les jobs e2e de
`ci.yml` sont bornés (`timeout-minutes`, raison et chiffres écrits au-dessus ; tenu par
`web/src/durees-ci.test.ts`). Les deux jobs WebKit gardent les archives `.deb` des dépendances de
WebKit dans le cache d'Actions (#671, `scripts/apt-archives.mjs` ; clé : image du runner et version
de Playwright) : leur téléchargement depuis le miroir Ubuntu variait de quelques secondes à plus de
dix minutes. apt vérifie chaque archive contre son index comme avant ; l'ordre des étapes est tenu
par `web/src/apt-archives.test.ts`. La porte locale ne lance pas ces jobs.

`npm run e2e:trous` (après `python -m collector fixtures -o web/dist/demo-fixtures`, dans la porte)
ouvre la démo sur `trous-reels`, la forme des trous d'un vrai compte (#570) : jamais 0 pour un trou,
« incomplet », comparaisons sans l'appareil non mesuré.

`npm run e2e:clavier` (#594, lancé à la suite du balayage par `npm run e2e:sweep`, donc dans la porte)
parcourt **au clavier seul** chaque route du registre et chaque pièce, à 360 × 800, sur la démo et
sur `compte-charge` (replis ouverts), puis au **texte à 200 %** les écrans qui ont un tableau de
champs (#614 : Air et confort, ⚙ Sources) : à chaque arrêt de Tab, un anneau de focus (WCAG 2.4.7) et
l'élément **peint** (`document.elementFromPoint` au centre de la partie à l'écran d'une de ses lignes,
WCAG 2.4.11) ; dans un tableau qui défile, le champ entier à droite de la colonne collante, et jamais
peint sur elle (WebKit). Un auto-contrôle (élément glissé sous un autre, sans anneau, à moitié sous
une colonne collante, peint sur elle) le fait échouer d'abord. `E2E_BROWSER=webkit` le lance dans
WebKit ; `CLAVIER_ROUTES=<regex>` en restreint les routes, `CLAVIER_TEXTE=100` ou `200` les tailles ;
`CLAVIER_200=tout` parcourt toutes les routes à 200 % (passe de revue, hors CI).

Les **limites de hauteur** des pages (l'Accueil en 3 écrans d'iPhone 13, l'Historique en 4…) sont
écrites une fois, dans `web/e2e/hauteurs-limites.mjs`, que lisent la garde (`e2e/features.mjs`) et
`npm run e2e:hauteurs` (#556) : ce dernier imprime, en DejaVu Sans, la hauteur de chaque écran du
tableau des revues à 360 px et à 200 %, et pour chaque limite la hauteur, la limite et la marge en
px ; il échoue sur une limite dépassée. Il tourne dans la CI (job e2e, une quinzaine de secondes).
Ajouter ou relever une limite est une décision du propriétaire : à proposer dans la PR.

**Les scripts e2e** (dans `web/`, un par ligne de `package.json`), ce qu'ils vérifient et les jobs de
`ci.yml` qui les lancent : `e2e` et `e2e-balayage` (le balayage et le clavier, dans leur propre job,
D95) en Chromium (et la porte locale), `e2e-webkit` et
`e2e-webkit-parcours` en WebKit (`E2E_BROWSER=webkit`). Pour en relancer un seul : `npm run build`,
puis `npm run e2e:<nom>` (et les fixtures d'abord quand la colonne le dit). « Autres workflows » :
les autres fichiers de `.github/workflows/` qui le lancent, par `npm run` ou par `node e2e/<fichier>.mjs`
(ce dernier lance le fichier seul : `deploy.yml` et `smoke-reel.yml` balaient sans le clavier). Ce
tableau est tenu d'accord avec les workflows et `package.json` par `web/src/contributing-e2e.test.ts`
(#652, #673).

| Script | Ce qu'il vérifie | Jobs de `ci.yml` | Autres workflows | Avant |
|---|---|---|---|---|
| `e2e` | parcours de la démo (`e2e/demo.mjs`) : les vues, la grille de 12 colonnes à 1 280 px et une colonne à 390 px (boîtes peintes, segments de 200 px au plus, #737), les captures de référence, le hors-ligne par le service worker (Chromium seulement, en-tête du script) | `e2e`, `e2e-webkit-parcours` | `revue-agents.yml` | build |
| `e2e:features` | facture, travaux, export recherche, clé effacée (v1.4), et la garde des limites de hauteur | `e2e`, `e2e-webkit` | — | build |
| `e2e:hauteurs` | hauteur de chaque écran des revues (360 px, 200 %, DejaVu Sans), limites et marges ; en WebKit, mesure sans juger | `e2e`, `e2e-webkit-parcours` | — | build |
| `e2e:titres` | rôles typographiques (#735) : graisses peintes (600 au plus), un marqueur à chaque repli, une seule apparence de lien par écran (#885), tableaux hors repli en fiches à 360 px et en tableau à 1 280 px (#914) ; titres de page, de carte et étiquettes de tuile peints à la taille de leur jeton sur les 12 écrans principaux (360 px, DejaVu Sans), étiquette de tuile jamais un titre | `e2e` | — | build |
| `e2e:composants` | page de démonstration des composants (axe, 200 %, cibles de 44 px), servie par `vite` lui-même | `e2e`, `e2e-webkit-parcours` | — | — |
| `e2e:usages` | onglet Usages, ex-Compteur (période, « Compté : », 360 px à 200 %, axe en clair, sombre et contraste élevé) ; #754 : son libellé peint dans la barre (360 px, texte 200 %, sombre), les anciennes adresses (`#compteur…`, `#outils-absences`, `#outils-volets`) qui mènent au bon écran, aucun lien de « Ce qui a compté » vers un réglage (`#parametres-…`) | `e2e`, `e2e-webkit-parcours` | — | build |
| `e2e:proche` | premier lancement et vue Proche | `e2e`, `e2e-webkit-parcours` | — | build |
| `e2e:piece` | liste Pièces et page Pièce (axe, 200 %, vue foyer) | `e2e`, `e2e-webkit` | — | build |
| `e2e:expliquer` | « Expliquer un mois », pièce hors ligne (axe, 360 px à 200 %) | `e2e`, `e2e-webkit-parcours` | — | build |
| `e2e:retours` | module « Cave » liable à une chambre, télétravail de 0 à 5 jours | `e2e`, `e2e-webkit-parcours` | — | build |
| `e2e:plannings` | plannings et heures creuses, absences reconstituées (axe, 200 %) | `e2e`, `e2e-webkit-parcours` | — | build |
| `e2e:pwa` | nouvelle version en attente et son bandeau, deux onglets, « Recharger l'application », Installer, hors ligne | `e2e`, `e2e-webkit-parcours` | — | build |
| `e2e:reglages` | feuille « Réglages du graphique » (axe, 360 px à 200 %, focus, réglages gardés) | `e2e`, `e2e-webkit` | — | build |
| `e2e:logement` | saisies gardées dans ⚙ Mon logement (localisation, bois, surfaces) ; saisie refusée ou interrompue ailleurs : dates du bail, absences, retour du réseau, double touche sur la sauvegarde | `e2e`, `e2e-webkit` | — | build |
| `e2e:jeton` | erreur du jeton nommée, effacée à chaque essai, « Réessayer » | `e2e`, `e2e-webkit` | — | build |
| `e2e:assistant` | assistant de premier lancement (GitHub simulé, démo, écran sans données) | `e2e`, `e2e-webkit` | — | build |
| `e2e:http` | ouverte en HTTP hors `localhost`, l'écran de déverrouillage le dit | `e2e`, `e2e-webkit` | — | build |
| `e2e:plan` | plan de la maison (lecture, tableau, vue foyer, 200 %, axe) | `e2e`, `e2e-webkit` | — | build |
| `e2e:gestes` | #808, « Mes gestes » sur la démo : ouverte depuis Outils ; les gestes fictifs de la démo et leur résultat en mots ; un geste noté quatorze jours avant la fin des données (résultat sur 14 jours, bruit du logement dit, date du prochain calcul), un geste du jour (« Résultat le », une seule ligne sur l’Accueil), une offre changée (non mesurée, raison et lien) ; modifier, retirer et annuler sans perdre le focus ; gestes gardés à la réouverture ; « C’est fait » depuis « Où sont les économies ? » ; cibles de 44 px, axe, 360 px à 200 % (Chromium seulement) | `e2e` | — | build |
| `e2e:plan-edition` | éditeur du plan (glisser au doigt, champs, brouillon scellé, 200 %, axe) | `e2e`, `e2e-webkit` | — | build |
| `e2e:trous` | la démo sur `trous-reels`, la forme des trous d'un vrai compte : jamais 0, « incomplet », comparaisons sans le trou | `e2e`, `e2e-webkit` | — | build, fixtures |
| `e2e:electromenager` | la démo publiée (prises Meross fictives écrites par la collecte, #703) : chaque prise peinte avec ses jours mesurés, la semaine perdue dite manquante et jamais comptée 0, la prise sans historique nommée ; `prises-meross` : usage « Électroménager », jours absents jamais 0, « incomplet », nom gardé sur l'appareil ; `shelly-seul` (sans prise Meross) n'en montre rien ; #721, « Électroménager commenté » sur `electromenager-commente` (Meross seules, lave-linge, sèche-linge, réfrigérateur) : la carte, son étiquette « rédigée par l'IA », « Les chiffres font foi », ce qu'est un jour de fonctionnement et les chiffres calculés sous les noms des appareils peints à 360 px, texte 200 %, axe ; rien sans le drapeau (Chromium seulement) | `e2e` | — | build, fixtures |
| `e2e:prises` | `shelly-seul` (Shelly seules), la démo (Shelly et Meross, #703), `meross-seul` (le cas du foyer : prises Meross seules) et `sans-prise` : chaque foyer voit la ligne de chaque marque qu'il a dans « État des sources » et au premier lancement, jamais celle d'une marque absente ; sans prise, une seule ligne « Prises connectées » qui mène au champ Meross de ⚙ Sources de données (groupe d'identifiants Meross, mot de passe masqué) ; axe, 360 px à 200 % (Chromium seulement) | `e2e` | — | build, fixtures |
| `e2e:sources` | `sans-prise` ouverte comme des données réelles, à 390 × 844 : sur ⚙ Sources de données, le bouton de l'assistant de premier lancement, « 2. Vos identifiants » et la ligne du groupe Intuis peints dans le premier écran ; aucun diagnostic (État des sources, piles, anticipation, pic Linky), un lien vers État des données ; la démo : l'heure du pic Linky peinte dans l'onglet Usages, le nom donné à une pince Shelly appliqué aux autres usages sans recharger ; axe (Chromium seulement) | `e2e` | — | build, fixtures |
| `e2e:aide` | ⚙ « Aide et lexique » à deux gestes de l'Accueil, en vue complète et en vue simple (chaque terme du lexique et sa définition, lien vers `docs/INSTALLER.md`, axe, 360 px à 200 %), un terme touché dont la définition est peinte, un nombre et son unité touchable sur une ligne ; #1198, « Fiche de reprise » depuis Paramètres : imprimée en PDF, police la plus large, elle tient sur deux pages A4, la phrase de passe est une ligne vide et rien ne la demande (Chromium seulement) | `e2e` | — | build |
| `e2e:renouveler` | `compte-charge` ouverte comme des données réelles (clé IA refusée, accord Linky qui expire sous 30 jours) : pastille orange « à renouveler », alerte sur l'Accueil, du lien au champ à remplir en 3 gestes au plus ; la pastille et État des données disent la même chose (démo, `piece-hors-ligne`, `trous-reels`) | `e2e`, `e2e-webkit` | — | build, fixtures |
| `e2e:budget-ia` | la démo sur `ia-bloquee` (disjoncteur de l'IA coupé par une rafale fictive) : dépense du mois face au plafond, disjoncteur, marche à suivre pour réarmer, peints dans État des données ; axe, 360 px à 200 % ; la démo sans grand livre n'en montre rien (Chromium seulement) | `e2e` | — | build, fixtures |
| `e2e:jour-inhabituel` | la démo, « Jours inhabituels » : chaque jour listé mène à son adresse (`#historique-jours-<date>`, celle de l'issue « ⚠️ Jour inhabituel ») ; le jour, la pièce la plus écartée sous son vrai nom (jamais un identifiant) et l'écart sont peints, aussi par le lien ouvert directement ; un jour ordinaire le dit ; #720, « Pourquoi ce jour-là ? » : sur le jour expliqué de la démo, la carte, son étiquette « rédigée par l'IA » et « Les chiffres font foi » sont peints, les pièces sous leur nom ; rien sur un jour sans texte ; sur `jour-explique-hier`, la carte de l'Accueil et son lien vers le jour ; #726, « Cette semaine » sur l'Accueil : repliée d'emblée, ouverte ses kWh, son coût et son écart à climat égal sont peints, le jour inhabituel d'hier listé avec son lien sur `jour-explique-hier` ; axe, 360 px à 200 % (Chromium seulement) | `e2e` | — | build, fixtures |
| `e2e:veille-en-hausse` | la démo sur `veille-en-hausse` (+80 W fictifs sur les sept dernières nuits de la courbe) : sur Usages › Veille (`#usages-veille`, le lien de l'issue « 📈 Consommation de veille en hausse »), « Veille en hausse », les nuits, les watts au-dessus des nuits d'avant et les euros par an sont peints ; axe, 360 px à 200 % ; la démo sans dérive n'en montre rien (Chromium seulement) | `e2e` | — | build, fixtures |
| `e2e:journee` | #771, « Ma journée » sur `prises-meross` : ouverte depuis « Une journée » et par son adresse (`#journee-<date>`) ; la répartition du jour (compteur, chaque radiateur sous son nom et leur sous-total, chauffe-eau, chaque prise, reste) peinte, aucune ligne cachée dans un cadre qui défile, lignes + reste = compteur à l’arrondi près ; une prise sans relevé dit « non mesuré », jamais 0 ; la courbe par demi-heure et ses 48 valeurs ; jour précédent, jour suivant, sélecteur ; liens depuis le jour signalé et le calendrier ; une date impossible n’ouvre rien ; axe, 360 px à 200 % (Chromium seulement) | `e2e` | — | build, fixtures |
| `e2e:bilan` | #722, le bilan de la saison de chauffe et de l'année rédigé par l'IA, dans le Rapport annuel, sur `bilan-redige` : la saison dans le rapport de sa dernière année, l'année dans le sien ; la carte, son étiquette « rédigée par l'IA », le texte, les chiffres calculés, les trois pistes classées par euros et leur hypothèse, « Les chiffres font foi » peints à 360 px, texte 200 % ; « à climat égal » du bilan égal à celui du rapport ; les pièces sous leur nom ; axe ; rien sur la démo, sans le drapeau (Chromium seulement) | `e2e` | — | build, fixtures |
| `e2e:questions-ia` | #727, les questions du mois répondues par l'IA, sous l'analyse (Outils → Analyse IA du mois), sur `questions-repondues` : les questions listées, aucune réponse avant un toucher ; au toucher, la question et sa réponse en deux bulles (la question à droite), l'étiquette « rédigée par l'IA », le texte et « Les chiffres font foi » peints dans la carte, à 1 280 px et à 360 px, texte 200 % ; la question touchée marquée et gardant le focus ; les pièces sous leur nom ; axe ; rien sur la démo, sans le drapeau (Chromium seulement) | `e2e` | — | build, fixtures |
| `e2e:reglages-ia` | #792, les réglages de programmation proposés dans Outils → Mes plannings, sur `reglages-proposes` : trois lignes avec la pièce sous son nom, la consigne, le moment et le gain, l'étiquette « rédigés par l'IA », la condition « si la pièce est vide » et la lecture seule dites, peints à 1 280 px et à 360 px, texte 200 % ; axe ; rien sur la démo, sans le drapeau (Chromium seulement) | `e2e` | — | build, fixtures |
| `e2e:facture` | #802, #801, la facture entière du logement, sur la démo : l'Accueil (iPhone 13) a UNE tuile « Facture du logement, <période>, abonnement compris » à la place de « Fin d'année estimée », peinte, avec le mois en cours et la régularisation attendue, sans carte Budget, et tient dans ses trois écrans ; la tuile mène à Outils → « Ma facture », qui dit le même total et la même régularisation et dont les lignes s'additionnent (énergie + abonnement = facturé ; facturé + reste = facture prévue) ; dans ⚙ Objectifs et alertes, une mensualité saisie change la régularisation aussitôt (à payer, puis remboursés), le même montant sur les trois écrans, une mensualité effacée ramène la facture à l'année civile, une mensualité saisie avant son mois reste dans le champ ; un budget sous la projection met UNE ligne « Budget … dépassé en projection » dans « À faire », qui mène à la page ; la ligne reste tant que la projection dépasse le budget (hystérésis), n'apparaît pas sous la marge sur un appareil jamais alerté, part quand le budget repasse au-dessus ; sur `quelques-jours`, une raison en toutes lettres, jamais 0 € ; axe sur les trois écrans ; rien ne dépasse à 360 px, texte 200 % (Chromium seulement) | `e2e` | — | build, fixtures |
| `e2e:refroidissement` | #804, la démo, « Vitesse de refroidissement des pièces » dans Historique › Le logement face au froid : la carte vient à la demande (son fichier n'est pas chargé avant) ; les pièces classées de celle qui perd le plus vite à celle qui perd le moins vite, chaque chiffre à 10 % de la constante de temps fictive de la démo (`COOLING_TAU`, `collector/demo.py`) ; la cuisine (radiateur arrêté) dit « pas assez de nuits », sans chiffre ; chaque pièce liée à sa fiche ; la constante de temps dans son pli ; les trois pièges écrits dans « Comment c'est calculé » ; peint, axe, 360 px à 200 % en fiches, cibles (Chromium seulement) | `e2e` | — | build |
| `e2e:ete` | #1197, la démo et ses deux épisodes de chaleur fictifs (`HEAT_SPELLS`, `collector/demo.py`), « Pièces trop chaudes l'été » dans Pièces › Air et confort : la carte vient à la demande ; « Hors été » dit puis le dernier été montré ; heures le jour et la nuit, température la plus haute, écart avec dehors en fin de nuit et jours relevés de chaque pièce ; les pièces sans relevé nommées, jamais à 0 h ; l'été précédent sur les mêmes jours ; les valeurs du graphique égales au tableau ; vue foyer sans nom de chambre, vue simple ; peint, axe en clair et en sombre, 360 px à 200 % en fiches, cibles, repli au clavier (Chromium seulement) | `e2e` | — | build |
| `e2e:notifications` | #800, ⚙ Objectifs et alertes → « Notifications sur cet appareil », GitHub simulé : rien demandé avant le jeton ; « Activer » demande la permission, abonne l'appareil avec une paire de clés faite dans la page et scelle l'abonnement, sa clé VAPID, les alertes choisies et la plage calme (#1199) dans le premier emplacement libre (la boîte scellée est ouverte par le test : la clé privée est celle de la clé publique donnée au navigateur, et le collecteur relit ce même JSON, d'où Python et le collecteur installés) ; l'appareil ne garde que son numéro et son choix ; l'essai lance le workflow pour cet emplacement ; un autre appareil retiré ; « Désactiver » résilie et libère l'emplacement ; permission non donnée, abonnement perdu par le navigateur (« à réactiver ») ; la démo n'écrit rien ; un iPhone hors de l'appli installée lit qu'il faut l'installer d'abord ; le service worker construit reçoit un push (protocole DevTools) et affiche la notification, silencieuse dans la plage calme, un message illisible aussi, et une notification touchée ouvre son écran ; axe, 360 px à 200 % (Chromium seulement : `pushManager.subscribe()` y est simulé, et le WebKit de Playwright n'accorde pas la permission ni ne remet de push, raisons mesurées en tête du script) | `e2e` | — | build |
| `e2e:sweep` | le balayage (chaque route, fixtures, affichages, invariants), l'explorateur de contrôles, puis `e2e:clavier` ; portée réduite en WebKit | `e2e-balayage`, `e2e-webkit` | `deploy.yml`, `e2e-complet.yml`, `smoke-reel.yml` | build, fixtures |
| `e2e:clavier` | le parcours au clavier seul (anneau de focus, élément peint), à 100 % et à 200 % ; lancé par `e2e:sweep` | `e2e-balayage`, `e2e-webkit` | `e2e-complet.yml` | build, fixtures |
| `e2e:en-ligne` | le site publié, dans la démo : `build.json` au commit attendu, puis chaque fichier publié que la page charge (précache de `sw.js`, `demo/*`, tarifs, icônes ; jamais `data/`) en 200 dans les 5 min (#648 : une attente avant de vérifier, pas un nouvel essai ; au-delà, chaque fichier non servi est nommé avec son statut), manifeste, `sw.js`, aucune erreur ni fichier en 4xx ; lancé par `deploy.yml` (job `site-en-ligne`, `SITE_URL`, `EXPECTED_COMMIT`) après chaque publication | — | `deploy.yml` | un site publié |

Un test du collecteur n'est jamais ignoré faute de module (#759) : le module s'importe en tête du
fichier, sans `pytest.importorskip` (`tests/test_dependances_de_test.py` le refuse). S'il ne sert qu'aux
tests, il s'ajoute à `requirements-test.in` et à l'extra `dev` de `pyproject.toml`, puis le verrou
`requirements-test.txt` se régénère (commande en tête du `.in`) ; `ci.yml` l'installe avec ses
empreintes, aucune collecte ne l'installe. Un clone déjà installé relance `pip install -e ".[dev]"`.

« Fixtures » : `python -m collector fixtures -o web/dist/demo-fixtures` (depuis la racine, après le
build).

Hors de la porte, à lancer à la main : `npm run mutation` (dans `web/`, tests de mutation des calculs,
quelques minutes, rapport dans `web/reports/mutation/`), `python scripts/mutation_collecteur.py
collector/audit.py` (la même chose pour un module du collecteur, bibliothèque standard seulement, toute
la suite par défaut ou `[tests…]` pour aller plus vite, `--fonction` pour une fonction ; une vingtaine
de minutes sur `audit.py`, sur une copie du dépôt sans `data/`), `pytest -m reseau` (les sources
publiques réelles : Open-Meteo, CRE, Tempo) et `pytest -m claude` (un vrai appel à Claude, **payant**,
ignoré sans `ANTHROPIC_API_KEY`). Lecture des résultats : `docs/bmad/06-qa-strategy.md`.

Dans les tests e2e, pas d'attente fixe (`waitForTimeout`) : attendre `#view[data-ready]` (helper
`ready(page)`), posé par l'appli (`web/src/ready.ts`) quand la vue et ses cartes différées,
documents et graphiques sont arrivés. Une absence (« cette carte ne doit pas s'afficher ») se
vérifie toujours après `ready(page)`. Tout nouveau chargement en arrière-plan d'une vue passe par
`lazyCard`, `datasetDoc` ou `track()` pour être compté.

Le **budget de taille** (`web/scripts/size-budget.mjs`, 281 kB gzip) compte le chunk d'entrée **et**
tous les chunks que `index.html` précharge (`modulepreload`) ; il échoue au-delà de 80 % du budget
(#227). ECharts est dans son propre chunk, chargé au premier graphique (`charts.ts` → `echarts-lib.ts`) :
n'importez jamais `echarts` ailleurs (`web/src/echarts-import.test.ts` échoue sinon ; un `import type`, effacé à la compilation, reste permis). Un nouvel écran ou une nouvelle carte se charge à la demande
(`import()` différé), comme `views/linky.ts` ou `legal.ts`. Les vues de l'Historique, d'Usages et
des outils (`views/analyse.ts`, `views/compare.ts`) passent par `views/lazy-views.ts` : chargées à la
première page qui les montre, ou plus tôt quand le navigateur est inoccupé après le premier écran ; le
script de taille échoue si l'une d'elles revient dans le premier écran (#555). Une carte qui redessine
sa propre zone, graphique compris, l'écrit par `replaceHtml` (`charts.ts`), qui libère d'abord les
graphiques qu'elle contenait : ECharts garde une instance en mémoire jusqu'à `dispose()`, quoi que
devienne son élément (#840, nombre d'instances vivantes vérifié par `e2e/features.mjs`).

Les données de démonstration se régénèrent avec `python -m collector demo --today 2026-11-09` (phrase de passe « demo » ; la date que les tests de l'application attendent).

### Ajouter une fonction IA

Tout appel à Claude passe par le harnais `collector/claude.py` (#728) : un test refuse `import
anthropic`, la construction d'un client ou une requête du SDK ailleurs, et une fonction non déclarée.
Pour en ajouter une : la **déclarer** (`claude.declare(claude.IAFunction(…))`), écrire ses **faits**
(nombres calculés, pseudonymes, jamais un nom ni un identifiant), l'appeler par `claude.ask` puis
`claude.store_answer`, et la **tester avec le client factice** (`tests/claude_factice.py`) en ajoutant
son scénario à `SCENARIOS` dans `tests/test_claude.py`. Le contrat (aucun nom réel envoyé, chaque nombre
du texte dans les faits, texte chiffré, coût rangé) est vérifié par le harnais. Le détail :
[`docs/bmad/06-qa-strategy.md`](docs/bmad/06-qa-strategy.md) §10.

## 3. Cycle d'une contribution

1. **Une issue** d'abord, avec le gabarit adapté (*Récit utilisateur*, *Bug*, *Étude*) : « En tant
   que…, je veux…, afin de… » et des critères Given / When / Then.
2. **Une branche** par sujet : `<prénom>/<sujet>` pour un humain, `claude/<sujet>` pour un agent IA.
   Jamais de commit direct sur `main` (seule la collecte automatique y écrit les données, ou dans
   la branche `data` quand la variable `DATA_BRANCH` est posée).
3. **Une pull request** qui suit le [gabarit](.github/pull_request_template.md) : `Closes #n`, ce qui a
   été vérifié, captures mobile et bureau (clair et sombre) si l'interface change, README / docs /
   `CHANGELOG.md` à jour. Une PR = un sujet.
4. **CI verte** obligatoire (collecteur, application, e2e, balayage).
5. **Fusion en squash** par le mainteneur ; l'issue se ferme.

**PR de Dependabot** (D191) : le workflow « Fusion Dependabot » les met à jour avec `main`, relance la
CI et fusionne les vertes, une à la fois. Il laisse une PR rouge, ou qui porte un commit d'une autre
main. Celles qui modifient `.github/workflows/` demandent le secret `DEPENDABOT_FUSION_TOKEN` (jeton
à portée fine sur ce dépôt : contents, pull requests et workflows en écriture) ; sans lui, elles se
fusionnent à la main.

**Numéro de version** : écrit dans `web/package.json`, repris par `package-lock.json`, `pyproject.toml`,
le premier titre `## vX.Y.Z` du `CHANGELOG.md` (`web/src/version.test.ts` les tient d'accord) ; à chaque
version, les trois points de `web/src/version.ts` sont réécrits.

**Plan du `CHANGELOG.md`** (à partir de la v3.1 ; les versions précédentes gardent leur forme). Chaque
version a deux parties, `### Moteur (collecteur)` puis `### Application`, et dans chacune, sans les
rubriques vides et dans cet ordre : `#### Nouveautés : fonctionnalités`, `#### Nouveautés : enablers`,
`#### Bugs corrigés`, `#### Enablers techniques`. Un test le vérifie (`web/src/changelog.test.ts`).

Les textes de l'application et de la documentation sont **en français** ; le code et ses commentaires
sont en anglais.

## 4. Règles de sécurité et de confidentialité

Non négociables (détails dans [`docs/PROJET.md`](docs/PROJET.md#7-règles-de-sécurité-et-de-confidentialité)) :

- **Aucun identifiant, jeton ou clé** dans le code, les tests, les issues ou les PR : uniquement en
  secrets GitHub. Les identifiants OAuth de l'application Intuis ne doivent jamais entrer dans le dépôt.
- **Aucune donnée personnelle en clair** : les données de consommation sont toujours chiffrées avant
  commit (`data/*.enc.json`). Les tests utilisent des données fictives ; les captures, la démo.
- **Journaux publics** (GitHub Actions) : uniquement des comptes et des codes, jamais de noms de pièces,
  de valeurs ni d'identifiants.
- **Tests sans réseau** : toute API est simulée (voir `tests/`). Seul `tests/test_sources_reelles.py`
  appelle les sources publiques sans clé, marqué `reseau` et exclu par défaut (`pytest -m reseau`) ;
  Claude est simulé par `tests/claude_factice.py`, et un test qui construirait un vrai client échoue
  (le seul appel réel : `pytest -m claude`, à la main).
- **IA** : seuls les totaux du mois et au plus cinq jours inhabituels sont envoyés, et, la nuit qui suit un jour inhabituel, les faits de ce jour-là (au plus huit par mois), et
  une fois par mois, les chiffres de l'électroménager (jours de fonctionnement, kWh et coût du lave-linge et du sèche-linge, tendance du réfrigérateur), l'appareil désigné par son type, et
  une fois par hiver (d’octobre à avril) et par année, les totaux du bilan (pièces, chauffe-eau, prises, coût, trois pistes d'économie), et
  une fois par mois, les faits des questions toutes faites (coût, froid, pièce, chauffe-eau, autres usages, premier geste), une fois par semaine, les totaux des sept derniers jours et ce que « Le mot de la semaine » demande pour les comprendre (kWh par pièce, température de chaque jour, les jours d’absence du logement sur ces deux semaines, jours inhabituels, un jour en détail, prises et compteur, #793), une fois par mois de chauffe, les pistes de réglage (consigne, température et kWh de chaque pièce la nuit et en journée, nombre de jours d’absence, #792), à chaque changement de tarif, les totaux des douze derniers mois d’avant le changement, avec l’ancien et le nouveau tarif (jour du changement, offre, puissance souscrite et maximale relevée, coût, kWh en heures creuses, chauffe-eau, appareils à recaler ; jamais l’heure des plages) (#794),
  pièces, capteurs et
  prises sous pseudonyme, et l'application montre exactement quoi (`tests/test_promesses.py`).
- Une faille de sécurité se signale en privé au mainteneur, jamais dans une issue publique : comment,
  et ce qui est déjà vérifié, dans [`SECURITY.md`](SECURITY.md).

## 5. Cadre juridique

Le projet appelle une API **non officielle** (Intuis). Avant de proposer une nouvelle source de
données, lisez [`docs/juridique.md`](docs/juridique.md) et ajoutez-y le service : conditions lues, date
de lecture, risque d'arrêt (et la même entrée dans `web/src/legal.ts`).

## 6. Où trouver quoi

- [`README.md`](README.md) : installation et fonctionnement pour un foyer.
- [`docs/api-notes.md`](docs/api-notes.md) : formats des API, schémas de référence.
- [`docs/bmad/`](docs/bmad/00-index.md) : vision, exigences, architecture, épopées et récits, stratégie de test.
- [Issues](https://github.com/Opaland/Netatmo/issues) rangées par jalon : le travail à faire.
