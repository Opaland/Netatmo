# Apprentissages — les erreurs de méthode déjà commises ici

**À lire en premier**, avant `AGENTS.md`. Ce registre ne liste pas les bugs (ils ont leurs issues)
mais les erreurs de **méthode** : de procédure, d'outil, d'enchaînement, celles qui laissent un
défaut passer une suite verte. Chaque entrée est datée, dit ce qui s'est passé et la conduite à
tenir, en quelques lignes, avec ses références.

Règles du registre (reprises d'ÉtapeForge et de Mousse de Poche) : une erreur nouvelle s'ajoute
**dans la PR qui la corrige** ; on ne supprime pas une entrée, on la marque « absorbée par … »
quand un outil la rend impossible à refaire.

---

### A1 · 09/11/2026 — L'origine `github.io` est partagée par tous les sites du compte (#229, PR #326)

- **Ce qui s'est passé** : `localStorage`, IndexedDB et le cache du service worker sont par
  *origine*, pas par chemin ; une copie de l'appli (fork, démo) publiée sur le même compte
  pouvait lire ou écraser l'état, les notes ou la clé mémorisée de l'autre.
- **Conduite** : tout nom stocké passe par `lsKey` / `namespaceFor` (`web/src/scope.ts`) et tout
  cache porte le nom du dépôt (`vite.config.ts`). Ne jamais supposer qu'un chemin isole : seule
  une origine à soi le fait (`docs/etudes/origine-dediee.md`).

### A2 · 09/11/2026 — Des cartes différées disparaissaient en silence (#249, PR #324)

- **Ce qui s'est passé** : des `import()` terminés par `.catch(() => {})` faisaient disparaître
  une carte sans rien dire, hors ligne comme sur un vrai bug ; aucun test ne pouvait le voir.
- **Conduite** : toute carte ou action à la demande passe par `lazyCard` (`web/src/lazy.ts`) :
  hors ligne, la carte le dit ; sinon un état d'erreur visible et un `console.error`, sur lequel
  les e2e échouent. Jamais de `.catch` muet.

### A3 · 09/11/2026 — Les e2e attendaient un temps fixe au lieu d'un état (#260, PR #329)

- **Ce qui s'est passé** : des `waitForTimeout` et des absences vérifiées trop tôt rendaient des
  tests verts pour une raison qu'on n'avait pas voulue (la carte n'était pas encore là).
- **Conduite** : attendre `#view[data-ready]` (`ready(page)`), posé quand la vue et tout ce
  qu'elle a lancé en arrière-plan sont arrivés (`track`, `lazyCard`, `datasetDoc`) ; une absence
  se vérifie après `ready` (CONTRIBUTING.md §2).

### A4 · 09/11/2026 — Un onglet resté seul déconnectait les autres (#334, PR #340)

- **Ce qui s'est passé** : le verrouillage d'inactivité comptait les gestes de *son* onglet ;
  après 15 min, un onglet oublié effaçait la clé mémorisée — partagée — pendant qu'on travaillait
  dans un autre, qui redemandait la phrase de passe sans un mot. Les tests ne regardaient qu'un
  onglet.
- **Conduite** : ce qui est partagé entre onglets (clé, dernier geste) se teste **à deux
  onglets** (`web/e2e/pwa.mjs`, `features.mjs`) ; un écran de verrouillage dit pourquoi
  (`lockNotice`).

### A5 · 10/11/2026 (depuis le 09/11) — Le service worker forcé laissait des pages sans leurs morceaux (#334, #357, PR #368)

- **Ce qui s'est passé** : pour sortir d'une version restée « en attente » des jours, #334 a forcé
  `skipWaiting` ; la page ouverte exécutait alors son ancien JavaScript sous un nouveau service
  worker dont le précache n'avait plus les anciens morceaux : des cartes différées échouaient.
- **Conduite** : une version attend que l'on touche « Recharger » (décision du propriétaire du
  10/11, `registerType: 'prompt'`, `web/src/pwa.ts`). Tout changement du cycle de vie du service
  worker se teste avec une page restée ouverte pendant la mise à jour (`npm run e2e:pwa`).

### A6 · 10/11/2026 — Ça tenait en local, pas sur le runner : la police de la CI est plus large (#353, PR #367)

- **Ce qui s'est passé** : à 360 px et texte 200 %, le rapport débordait de 4 px sur le runner
  (DejaVu Sans, plus large que la police locale ou qu'Inter), pas en local : « 80 % / 20 % » ne
  pouvait pas passer à la ligne.
- **Conduite** : un test de mise en page à 200 % force la police la plus large (DejaVu Sans,
  `web/e2e/sweep.mjs`, `proche.mjs`) : le pire cas partout. Une marge de quelques pixels en local
  n'est pas une marge.

### A7 · 10/11/2026 — L'Accueil passait à 7 px de la limite sans que rien ne le signale

- **Ce qui s'est passé** (constat transmis par la session de coordination du 10/11, sans issue
  propre) : un écran restait vert tant que son débordement était sous le seuil, à quelques pixels
  près ; la marge n'était mesurée nulle part, et un changement de police ou de texte l'aurait
  franchie (voir A6).
- **Conduite** : quand une mesure frôle sa limite, l'écrire dans la PR avec le chiffre, et
  mesurer dans le pire cas (A6) plutôt que dans le cas courant.

### A8 · 10/11/2026 — Un « salon hors ligne » était un radiateur arrêté pour un poêle (#346, PR #354)

- **Ce qui s'est passé** : la détection « pièce sans relevé depuis 48 h » appelait « hors ligne »
  — avec alerte et estimation — un radiateur coupé volontairement parce que la pièce est chauffée
  par un poêle ; la baisse de consommation était alors présentée comme une panne.
- **Conduite** : avant d'afficher un diagnostic, se demander quelle cause *voulue* produit le même
  signal, et la rendre déclarable (« arrêté volontairement », ⚙ Mon logement). Une donnée de démo
  couvre les deux cas (Cuisine arrêtée pour un poêle, `web/e2e/expliquer.mjs`).

### A9 · 10/11/2026 — 582 tests verts, aucun ne cassait sur une préférence corrompue (#359, #358)

- **Ce qui s'est passé** : les tests d'exemples ne voyaient pas qu'une route
  `#parametres-constructor` était acceptée (`in` lit la chaîne des prototypes), qu'une facture
  du 30 février passait (lue comme le 2 mars), qu'une raison d'arrêt « __proto__ » était gardée,
  ni qu'un texte de facture disait « de plus » pour des kWh en moins. Le fuzz à graine fixe et la
  première vague de mutation les ont trouvés le même jour.
- **Conduite** : un lecteur d'entrée non sûre entre dans `web/src/fuzz.test.ts` avec ses
  invariants ; un calcul qui change un résultat affiché passe par une vague de mutation
  (`npm run mutation`) et ses survivants se lisent (`docs/bmad/06-qa-strategy.md`). Pour une clé
  venue de l'extérieur : `Object.hasOwn`, jamais `in`.

### A10 · 10/11/2026 — Des e2e pouvaient tourner sur un `dist/` périmé (#361)

- **Ce qui s'est passé** : les e2e servent `web/dist/` ; rien ne refusait un build plus ancien
  que les sources, et un `npm run build` oublié faisait tester la version d'avant (raté vécu
  trois fois sur le dépôt frère Sentiers, `CLAUDE.md` §6quater).
- **Conduite** : absorbée par `web/e2e/dist-a-jour.mjs`, chargé **dans** le processus des e2e
  (`node --import`, `startPreview`) — pas dans un crochet lancé avant (AGENTS.md §6).

### A11 · 10/11/2026 — Une fausse horloge dans PATH n'était pas vue par `busybox sh` en CI (#200, PR #417)

- **Ce qui s'est passé** : le test du script NAS des volets remplaçait `date` par un faux placé en
  tête de PATH ; vert en local sous dash et busybox, rouge sur le runner sous busybox, dont le
  shell y exécutait son propre applet `date` : le journal était daté du vrai jour.
- **Conduite** : une dépendance de temps (ou de tout outil) d'un script shell s'injecte par une
  variable que le script lit lui-même (`VOLETS_MAINTENANT`), pas par PATH ; un test qui tourne sous
  plusieurs shells se lit d'abord sur le runner avant d'être cru.

### A12 · 10/11/2026 — Un « Accueil trop long » en WebKit était un bandeau de service worker (PR #438)

- **Ce qui s'est passé** : sur la CI, `e2e-webkit` a vu l'Accueil à 2 676 px et État à 2 727 px
  (+232 px), deux fois de suite, puis vert à la relance ; l'hypothèse « une hauteur qui dépend de
  l'heure » ne tenait pas (mêmes hauteurs à 14 h, 22 h 15 et 23 h 30, en UTC et heure de Paris). La
  capture de l'artefact `captures-webkit` montrait le bandeau « Nouvelle version disponible » à la
  première visite : l'événement « installed » du premier service worker arrivait après
  `clients.claim()`, et la page le prenait pour une nouvelle version.
- **Conduite** : un e2e qui échoue sur la CI seulement se lit d'abord sur sa **capture** (artefact),
  avant toute hypothèse ; l'ordre des événements du service worker ne se suppose pas d'un moteur à
  l'autre (`createUpdater` retient le premier worker, test « claim avant installed » vu rouge).

### A13 · 11/11/2026 — Une erreur intermittente ne se reproduit pas en répétant, mais en tenant sa cause (#439)

- **Ce qui s'est passé** : « Cannot read properties of null (reading 'layerStack') » est apparu une
  fois au balayage de la CI ; 4 balayages, 240 navigations et des changements de thème en local
  n'ont rien donné. La lecture de zrender a montré la seule fenêtre : une tranche de peinture de
  15 ms qui déborde (calque « incrémental », toutes les cases d'une carte de chaleur en ECharts 6.1)
  reprend au `requestAnimationFrame` suivant, que `dispose()` n'annule pas. Une horloge qui avance
  de 20 ms à chaque lecture rend le débordement certain : l'erreur sort à chaque fois.
- **Conduite** : devant une erreur intermittente, lire la bibliothèque jusqu'à la condition de
  temps ou d'ordre qui l'ouvre, puis **forcer cette condition** dans le test (horloge, ordre des
  événements) plutôt que répéter sous charge ; le test doit vérifier sa propre précondition (ici,
  le calque incrémental existe).

### A14 · 11/11/2026 — Le balayage ne voyait ni la vue Proche à 200 %, ni le texte des canvas (#451)

- **Ce qui s'est passé** : la CI balayait la vue Proche à 360 px seulement ; à 200 %, où son texte
  courant passe à 40 px, le Rapport débordait de 33 px et un titre passait sous le plancher de
  `--font-xs`, vus par hasard par un balayage complet lancé à la main. Et aucune vue, à 200 %, ne
  pouvait signaler une légende de graphique coupée : le canvas n'a pas de texte à lire (cinq
  graphiques d'Air et confort, la signature de l'Historique).
- **Conduite** : un mode d'affichage qui change la taille du texte (vue Proche, 200 %) est balayé
  dans ce mode-là en CI (`SWEEP_SCOPE=ci`, `e2e/sweep.mjs`) ; ce qu'un graphique dessine se
  mesure sur ce que zrender a posé et se note sur l'élément (`data-legend-cut`, comme
  `data-axis-overlap-y`), pour que le balayage le lise.

### A15 · 12/11/2026 — Des captures de référence « régénérées » dans la police du poste, pas celle de la CI (revue v1.8)

- **Ce qui s'est passé** : les captures de `web/e2e/screenshots/` étaient rendues avec la police
  `sans-serif` du poste de travail (Inter), alors que la CI rend en DejaVu Sans ; les e2e ne
  forcent DejaVu Sans que pour certaines mesures (A6). La revue v1.7 (#438) et #475 (120 captures)
  ont ainsi commité des références qu'aucun runner ne produit. Rien ne pouvait le voir : les
  captures sont des artefacts, pas des comparaisons.
- **Conduite** : une porte qui régénère les références tourne avec la police de la CI imposée au
  système (fichier `FONTCONFIG_FILE` qui écarte les autres polices et met DejaVu Sans pour
  `system-ui` et `sans-serif`), et `fc-match sans-serif` se vérifie avant de committer des captures.
  Depuis #583, la machine le garde là où les captures s'écrivent (`web/e2e/captures.mjs`) : hors
  de DejaVu Sans, elles vont dans `web/e2e/screenshots-poste/`, jamais commité.

### A16 · 12/11/2026 — Un invariant borné laissait passer le cas le plus exposé (revue v1.8)

- **Ce qui s'est passé** : l'invariant « mot-coupe » du balayage ne regardait que les mots de 2 à
  12 lettres. « thermodynamique » (15), coupé au milieu dans le titre du simulateur (#496), et
  « autoconsommation » (16) à 200 % passaient : les mots longs sont justement ceux qui ne tiennent
  pas. Vus sur une capture, pas par la suite verte.
- **Conduite** : la borne d'un invariant se justifie par le cas qu'elle écarte, et ce cas se
  cherche dans l'appli avant de la poser ; ici, plus de borne (`e2e/sweep.mjs`).

### A17 · 12/11/2026 — Un tri par date de modification rangeait au hasard des copies du même instant (#143, PR #527)

- **Ce qui s'est passé** : le script de copie locale du NAS gardait les `GARDER` dernières
  constructions avec `ls -t` ; vert en local, rouge sur le runner sous busybox : la construction
  qui venait d'être faite, de même date que les précédentes à la résolution de l'horloge (et un
  renommage garde la date d'origine), a été rangée parmi les anciennes et supprimée, puis
  « publication impossible ».
- **Conduite** : un élagage par date ne propose jamais l'élément qu'on vient de faire ; le test
  rend le cas certain (anciennes entrées datées dans le futur) au lieu d'attendre une égalité
  d'horloge (`elaguer`, `tests/test_copie_locale.py`).

### A18 · 13/11/2026 — Un débordement propre à WebKit passait un balayage qui ne tourne qu'en Chromium (#540, revue v2.1)

- **Ce qui s'est passé** : à 360 px et texte 200 %, ⚙ Mon logement défilait en largeur de 225 px
  en WebKit : la boîte de la liste « Motif » tenait dans sa colonne, mais WebKit laissait déborder
  le **texte** de l'option la plus longue hors de la boîte. Le balayage (`e2e/sweep.mjs`) ne passe
  qu'en Chromium, et l'e2e qui l'a vu en passant ne mesurait que sa propre carte.
- **Conduite** : une revue de version sonde aussi les routes en WebKit à 200 % (largeur du
  document) ; un e2e qui tourne en WebKit en CI mesure la page entière, pas seulement sa carte ;
  une boîte qui tient ne prouve pas que son contenu tient (`select` : `overflow: hidden` dans la
  règle unique).

### A19 · 13/11/2026 — Une configuration de polices réduite à DejaVu changeait aussi le rendu (revue v2.1)

- **Ce qui s'est passé** : pour régénérer les captures (A15), un `FONTCONFIG_FILE` ne listant que le
  dossier DejaVu donnait bien `fc-match sans-serif` → DejaVu Sans, mais perdait les réglages de
  rendu du système (lissage, hinting) : 140 captures changeaient de pixels sans changer de mise en
  page. Vu en comparant une capture à la référence avant de committer.
- **Conduite** : le fichier inclut la configuration du système (`/etc/fonts/fonts.conf`) et
  **écarte** les polices absentes du runner (`<rejectfont>`, ici Inter) ; une régénération qui
  change presque toutes les captures se compare à une référence avant d'être crue.

### A20 · 13/11/2026 — Un champ lu sur son nom, testé sur une forme que le collecteur n'écrit jamais (#567)

- **Ce qui s'est passé** : `linky.pmax_unit` garde l'unité **brute** de la réponse (VA, celle du
  contrat de Conso API) alors que les valeurs de `pmax` sont rangées converties en kVA
  (`enedis._collect_pmax`, `storage.py`). L'audit (#560) l'a lu comme l'unité des valeurs : limite de
  quelques watts, 59 648 « pics impossibles » au premier bilan réel. Ses tests et la démo posaient
  `pmax` à la main sans `pmax_unit` : la forme réelle n'a jamais été éprouvée.
- **Conduite** : un contrôle qui lit une donnée du collecteur se teste sur un jeu **écrit par le
  collecteur lui-même** (sa fonction de collecte, réponse fictive), pas posé à la main ; un champ
  se lit sur ce que dit sa définition (`collector/storage.py`), pas sur son nom.

### A21 · 13/11/2026 — Un lecteur testé sur la réponse qu'on imaginait, pas sur celle de l'API (#568)

- **Ce qui s'est passé** : les tests de la courbe Linky donnaient à chaque point son pas (`"p"`) et
  une seule grandeur, une forme qu'aucune réponse réelle n'a jamais montrée. Le client de référence
  (`bokub/linky` 3.0.0) décrit une autre forme : le pas une seule fois, en tête, et plusieurs
  grandeurs possibles ; lue par notre collecteur, elle aurait compté 15 min pour 30 et additionné
  les grandeurs, sans qu'aucun test puisse le voir. Que la réponse réelle ait cette forme reste
  **à confirmer** par l'inventaire (672 points pour 7 jours). Et le bilan public disait « 77 jours »
  sans dire quelle série : la cause ne pouvait pas être établie sans la phrase de passe.
- **Conduite** : un lecteur d'API se teste sur la forme d'un client de référence ou d'une réponse
  réelle figée (noms et volumes seulement), jamais sur une forme inventée, et une forme lue chez un
  tiers s'écrit comme une hypothèse jusqu'à l'inventaire ; un contrôle public dit au moins **quel
  genre de série** porte ses cas (étiquette fixe, sans nom ni valeur).

### A22 · 13/11/2026 — Les jeux de démo n'avaient que des trous courts ; le vrai compte en a d'une année (#570)

- **Ce qui s'est passé** : la démo et les fixtures ne perdaient que quelques jours ou une pièce
  quelques semaines ; le premier bilan réel (journal du Diagnostic) a montré un chauffe-eau sans
  relevé 16 mois, dont toute l'année 2024. Avec cette forme, « Année par année » écrivait 0 et
  « +41 % », le rapport « −100 % », le verdict de l'Accueil « +28 % » (des Novembres sans
  chauffe-eau en référence) et « Expliquer un mois » une part « Eau chaude » inventée : 1 100
  tests verts, aucun ne pouvait le voir.
- **Conduite** : la forme des trous réels (dates seules, d'après les nombres par mois du journal
  public) devient une fixture (`trous-reels`, `collector/fixtures.py`) que les e2e ouvrent
  (`npm run e2e:trous`, et le balayage) ; une comparaison de deux périodes passe par la règle
  unique `unmeasuredRooms` (`room-offline.ts`) : un appareil sans aucun relevé d'un côté est
  laissé hors de la comparaison et nommé, jamais compté 0.

### A23 · 16/11/2026 — Un mutant remis à la main dans la même seconde restait dans le cache Python (#624)

- **Ce qui s'est passé** : pour voir un test rouge sur un mutant, `audit.py` a été modifié par
  `sed` (`day=28` → `day=29`, même longueur), les tests lancés, puis le fichier remis par
  `git checkout`, le tout dans la même seconde. Python valide son `.pyc` sur la date du source **à
  la seconde** et sur sa taille : identiques, il a gardé le bytecode du mutant. La porte suivante
  était rouge sur un code pourtant remis (`ValueError` de février dans un fichier sain).
- **Conduite** : après avoir remis à la main un fichier Python modifié pour un essai, effacer les
  `__pycache__` (ou lancer avec `PYTHONDONTWRITEBYTECODE=1`) avant de croire un résultat ;
  `scripts/mutation_collecteur.py` le fait de lui-même (copie sans cache, bytecode jamais écrit).

### A24 · 23/11/2026 — Le même `.pyc` périmé, une seconde fois : la conduite d'A23 venait après coup (#662, PR #666)

- **Ce qui s'est passé** : pour voir rouge le test du seuil `part_decalee`, `audit_catalogue.py` a
  été modifié (`/ 100` → `/ 101`, même taille), les tests lancés, puis le fichier remis par
  `git checkout` dans la même seconde. Le `__pycache__` gardait la version mutée (date à la seconde
  et taille identiques, A23) : la porte suivante a vu le test **rouge sur un arbre propre**, et la
  preuve « vu rouge » a d'abord paru fausse. A23 disait d'effacer le cache **après** avoir remis un
  fichier : une conduite qu'il faut penser à tenir au moment où l'on croit avoir fini.
- **Conduite** : toute preuve « vu rouge » du collecteur se lance **dès le départ** avec
  `PYTHONDONTWRITEBYTECODE=1` (ou `python -B`) : aucun bytecode du mutant n'est jamais écrit, il n'y
  a rien à effacer ensuite. Si l'essai a déjà été lancé sans, vider les `__pycache__` avant de
  croire la porte suivante. `scripts/mutation_collecteur.py` le fait de lui-même (A23).

### A25 · 23/11/2026 — Une garde qui lit les sources a cassé la mesure de mutation entière (PR #686, revue de fin de v3.0)

- **Ce qui s'est passé** : #677 (PR #686) a élargi la garde de `climat-egal.test.ts`, qui lit le
  **texte** des sources et vérifie que `pctChange` est écrite dans `aggregate.ts`. Dans le bac à
  sable de `npm run mutation`, Stryker réécrit `aggregate.ts` avec ses marques (`stryMutAct_…`) : la
  garde ne trouvait plus la règle et faisait échouer la passe initiale. **Toute la mesure** de
  l'application s'arrêtait avant son premier mutant, et personne ne l'a vu : la mutation ne se lance
  qu'à la main, et les PR suivantes l'ont lancée sur d'autres fichiers seulement (`--mutate
  src/data-quality.ts`, `src/offpeak.ts` : `aggregate.ts` n'y est pas réécrit) ou mesurée avant
  d'avoir fusionné `main` (#685). La revue de fin l'a trouvé en lançant la mesure
  complète.
- **Conduite** : une garde qui lit le texte d'un module muté (`stryker.config.json`, `mutate`) se
  saute quand les sources portent les marques de Stryker (`it.skipIf`, comme `climat-egal.test.ts`) ;
  une PR qui ajoute une telle garde lance la passe initiale de `npm run mutation` (une minute : la
  ligne « Initial test run succeeded » suffit).

### A26 · 03/12/2026 — Le balayage passait l'écran de démarrage sans jamais le mesurer (#740)

- **Ce qui s'est passé** : chaque tâche du balayage (`web/e2e/sweep.mjs`) ouvre la démo ou les
  données, donc franchit l'écran de verrouillage avant sa première mesure. Le premier écran de
  chaque lancement défilait de 154 px de côté à 360 px / texte 200 % (titre et « Déverrouiller »
  coupés), et de 16 px à 320 px à 100 % : l'audit du 02/12 l'a trouvé à la main. Cause : une
  grille à piste `auto` s'élargit à la largeur minimale de son contenu (le champ de la phrase de
  passe, 20 caractères).
- **Conduite** : un écran qu'on franchit pour arriver aux autres est un état du balayage comme les
  autres (passe « démarrage », servie avec un dossier de données pour avoir le formulaire). Une
  grille qui doit tenir dans sa largeur pose `grid-template-columns: minmax(0, 1fr)`.

### A27 · 03/12/2026 — Une exemption posée sur un nom de classe laissait passer un ✕ de 13 px (#744)

- **Ce qui s'est passé** : le plancher des cibles (#405) ne mesurait que la hauteur et exemptait
  toute `.link` « comme un mot dans une phrase » (l'exception en ligne de WCAG 2.5.8). Le ✕
  « Supprimer cette période », une action destructive seule sur sa ligne, portait `.link` : 13 ×
  24 px, jamais mesuré. Le même relevé, écrit deux fois (balayage et page des composants), avait
  le même trou des deux côtés.
- **Conduite** : une exemption se décide sur ce qui est mesuré (le lien a-t-il du texte avant ou
  après lui dans son bloc ?), jamais sur un nom de classe qui la présume ; une taille se mesure
  dans ses deux dimensions. Le relevé est une seule fonction (`web/e2e/cibles.mjs`).

### A28 · 03/12/2026 — `innerText` rend le texte d'un élément non affiché : le test de #747 était vert sur `main`

- **Ce qui s'est passé** : la première écriture du test « les cinq libellés de la barre d'onglets
  sont peints » (`web/e2e/demo.mjs`) refusait un libellé dont `innerText` était vide. Lancé sur
  `main`, où quatre libellés sur cinq sont en `display: none`, il est passé au vert : pour un
  élément qui n'est pas rendu, `innerText` rend son `textContent`. L'issue elle-même disait
  « `innerText` vide », mesuré autrement.
- **Conduite** : « est-ce affiché ? » se demande aux boîtes peintes (`getClientRects()` d'un
  `Range` sur le texte, puis `document.elementFromPoint` en leur centre), jamais à `innerText` ni
  à `textContent`. Et le test se lance sur `main` avant le correctif : vert là, il ne prouve rien.

### A29 · 07/12/2026 — Deux portes lancées en même temps partageaient un port et un journal

- **Ce qui s'est passé** : pendant le passage de la routine du 07/12, la porte de la session
  principale et celles de trois agents tournaient en parallèle dans le même conteneur. La
  première porte est tombée à l'étape 26 : le port des e2e (4199 par défaut) était déjà pris par
  le serveur d'un agent. Un agent a vu, lui, son journal `porte.log` réécrit par une autre
  session qui écrivait au même chemin du dossier de travail. Aucun des deux échecs ne venait du
  code.
- **Conduite** : chaque porte lancée à côté d'une autre reçoit son propre `E2E_PORT` et son
  propre fichier de journal, écrits dans le brief de l'agent ; une porte rouge sur un port pris
  ou un journal mêlé se relance isolée avant d'être lue comme un défaut.

### A30 · 09/12/2026 — Une boucle de fusion à liste d'exclusion a fusionné une PR de Dependabot

- **Ce qui s'est passé** : pendant le passage du 07/12, la boucle qui met à jour et fusionne les PR
  vertes de la routine recevait la liste des PR **à écarter**. Une PR de Dependabot ouverte
  pendant qu'elle tournait (#820) n'y figurait pas : verte, elle a été fusionnée, alors que la
  routine laisse ces PR au propriétaire. Le propriétaire l'a gardée ; la CI de `main` est restée
  verte.
- **Conduite** : une boucle qui fusionne reçoit la liste des PR **qu'elle a le droit** de
  fusionner (liste d'inclusion), jamais celle des PR à éviter : ce qui arrive après son lancement
  doit être exclu par défaut. Une PR de Dependabot, ou de qui que ce soit d'autre que la routine,
  ne se fusionne pas sans geste du propriétaire.
- **Depuis le 28/12** (D191, demande du propriétaire) : les PR de Dependabot sont fusionnées seules
  par le workflow « Fusion Dependabot ». La liste d'inclusion reste la règle pour toute boucle.

### A31 · 11/12/2026 — Remettre un essai « rouge » par `git checkout` a effacé le test qu'il éprouvait

- **Ce qui s'est passé** : pour voir rouge le test du pire soir (revue de code du 11/12, PR #833),
  une ligne du test a été retirée par `sed`, le test lancé, puis le fichier remis par
  `git checkout tests/test_bilan.py`. Le test réécrit n'était pas encore commité : `git checkout`
  a remis le fichier à `main` et effacé la réécriture avec la mutation. Vu aussitôt (`git diff`
  vide), le test a été réécrit ; rien n'a été poussé à moitié.
- **Conduite** : commiter (sur la branche, `--no-verify` au besoin) **avant** de muter un fichier
  pour voir un test rouge, puis remettre la mutation par `git checkout HEAD -- <fichier>` ou en
  inversant l'édition. Pour un fichier Python, A23 vaut toujours (cache à effacer).

### A32 · 15/12/2026 — Une dépendance ajoutée à un script n'a pas été cherchée dans les checkouts partiels

- **Ce qui s'est passé** : la PR #842 (jeton de poussée, revue complète du 12/12) a fait charger
  `scripts/git-jeton.sh` par `scripts/donnees.sh`. Le relevé horaire (`releve-horaire.yml`) ne
  tire du dépôt qu'une liste de fichiers (`sparse-checkout`) où `donnees.sh` figurait seul : ses
  passages des 13 et 14/12 se sont arrêtés à « No such file or directory ». La porte ne lance pas
  ce workflow ; la revue a lu chaque étape qui pousse, pas chaque étape qui lance le script.
- **Conduite** : un fichier dont un script dépend désormais se cherche dans tous les workflows qui
  lancent ce script, checkouts partiels compris. Le test
  `test_a_sparse_checkout_holds_the_scripts_its_scripts_load` (`tests/test_jeton_git.py`) refuse
  maintenant un checkout partiel qui liste un script sans les scripts qu'il charge.

### A33 · 15/12/2026 — Un texte qui n'existe qu'à l'adresse publiée échappe à la porte

- **Ce qui s'est passé** : #850 a élargi l'icône des alertes (un SVG au lieu d'un glyphe). Sa porte
  locale et sa CI étaient vertes. C'est le balayage du site en ligne, après le déploiement de
  6177754, qui a trouvé le défaut : « github » coupé au milieu, à 360 px et texte à 200 %, dans
  l'avertissement « Rester connecté ».
  - Cet avertissement n'apparaît que sur une adresse `*.github.io`. Sur 127.0.0.1, aucune porte ne
    pouvait le voir.
  - Pour reproduire, une sonde Chromium avec `--host-resolver-rules` passait en fait par le proxy du
    conteneur et atteignait le vrai site. Son rouge venait de la version publiée, pas du correctif.
    C'est en lisant `build.json` et le `innerHTML` servis qu'on l'a vu.
- **Conduite** :
  - Un changement de largeur d'un composant partagé (alerte, icône, colonne) se vérifie aussi sur
    les textes qui dépendent de l'adresse.
  - Pour les voir avant le déploiement : servir `dist` en HTTPS local sous le nom publié
    (`--host-resolver-rules`, `--ignore-certificate-errors`), et lancer la sonde **sans** les
    variables de proxy (`env -u HTTPS_PROXY -u HTTP_PROXY …`).
  - Ne croire une sonde qu'après avoir vérifié qu'elle sert bien la version construite (un fichier
    ou une chaîne que seule celle-ci contient).

### A34 · 23/12/2026 — Des tests ignorés sur le runner, verts en local (#759)

- **Ce qui s'est passé** : huit tests relisaient les workflows derrière `pytest.importorskip("yaml")`,
  un neuvième le schéma publié derrière `jsonschema`. Ni l'un ni l'autre n'était installé par
  `ci.yml` : ils étaient ignorés à chaque passage, et la CI restait verte. Un poste où ces modules
  traînaient les exécutait, ce qui laissait croire qu'ils gardaient quelque chose.
- **Conduite** : un module dont un test a besoin s'importe en tête du fichier (absent = rouge) et se
  verrouille dans `requirements-test.txt` ; `tests/test_dependances_de_test.py` refuse les formes
  usuelles d'un test ignoré faute de module (`importorskip`, `skip` sous `except ImportError`, `skipif`
  ou `if` suivi de `skip`, clause de garde comprise, décidé par `find_spec` ou par une variable qu'il, ou ce `except`, a posée) ; ni
  `except Exception`, ni `xfail`, ni `collect_ignore`, ni une détection passée par une fonction ou par une
  seconde variable. Le nombre de tests ignorés d'un run se lit (`pytest -rs`), surtout quand il
  diffère du local : se comparer à un environnement neuf, installé comme la CI.

### A35 · 26/12/2026 — Un correctif change une grandeur sans revoir ceux qui la lisent (après #870)

- **Ce qui s'est passé** : #870 a fait compter à une prise Meross ses seuls jours mesurés. Deux
  calculs supposaient encore des jours complets : la régularité (un cycle hebdomadaire passait pour
  « permanent », 438 kWh par an au lieu de 63) et la veille, diminuée de la puissance en marche sur
  toute la période (426 kWh passaient en « Non attribué »). Les tests de #870 lisaient la ligne de la
  prise, pas les autres.
- **Conduite** : quand un correctif change la façon de compter un poste, chercher chaque lecture de ce
  poste, et tester le total (poste + veille + non attribué) sur une prise mesurée peu de jours et sur
  une prise à cycles (`breakdown.test.ts`).

### A36 · 26/12/2026 — Un cadre privé de sa boîte, poussé après deux parcours sur trente-huit étapes (PR #931)

- **Ce qui s'est passé** : pour qu'un tableau en fiches ne prenne plus le focus sous 600 px, son cadre
  `.table-wrap` est passé en `display: contents`. Le commit est parti après `e2e:titres` et
  `e2e:clavier` seulement. Un troisième parcours, `e2e:piece`, mesurait les noms de pièce par rapport
  à ce cadre, qui n'avait plus de rectangle : six échecs en CI, sur les deux moteurs. La porte complète,
  lancée avant de pousser, l'aurait dit en vingt minutes ; la CI l'a dit en trente, et à tout le monde.
- **Conduite** : la conduite d'A35 vaut pour le CSS : avant de changer la boîte d'un élément partagé
  (`display`, `position`, `overflow`), chercher qui le mesure (`grep` de sa classe dans `web/e2e/` et
  `web/src/`). Et la correction d'une CI rouge ne se pousse pas plus vite qu'un autre commit : la porte
  complète d'abord, les parcours choisis à la main ne la remplacent pas.

### A37 · 26/12/2026 — Une erreur intermittente relancée deux fois, sur une hypothèse que personne n'avait mesurée (#937)

- **Ce qui s'est passé** : « ResizeObserver loop completed with undelivered notifications » a rougi le
  parcours WebKit de `main` deux fois ; chaque fois le job a été relancé, et l'issue portait une piste
  plausible (« un observateur qui change la mise en page dans son propre appel : le reporter à l'image
  suivante »). Elle était fausse : aucun rappel ne changeait rien. WebKit exécute les microtâches en
  attente au retour d'un rappel, dans la boucle de livraison ; un chargement tout juste terminé y
  redessinait la page, et la nouvelle barre d'onglets, observée là, était sautée. Reporter le travail
  des rappels n'aurait rien corrigé, et le rejeu en Chromium « sans boucle » ne disait rien : Chromium
  n'a pas de microtâche en attente à cet endroit.
- **Conduite** : devant une erreur qui nomme une API du navigateur, **envelopper cette API dans la
  page** (`addInitScript`) et noter l'ordre des appels avec leur pile, puis rejouer la seule étape
  suspecte en boucle sous charge (six parcours à la fois : 12 échecs sur 240, la pile du rendu fautif
  dans chacun). La même enveloppe **tient** ensuite le moment dans le test (A13) : du code lancé au
  retour d'un rappel, dans les deux moteurs (`e2e/demo.mjs`, « observateurs », vu rouge sans le
  correctif). Une piste écrite dans une issue reste une hypothèse tant qu'une trace ne la montre pas,
  et un job relancé au vert n'apprend rien : la seconde occurrence appelle la trace, pas la relance.

### A38 · 27/12/2026 — Neuf PR empilées ont coûté plus de CI que de travail (#987)

- **Ce qui s'est passé** : neuf PR prêtes le même jour, chacune contenant la précédente. À chaque
  fusion dans `main` par une autre session, les neuf branches étaient remises à jour et leurs CI
  relancées : six jobs chacune, dans une file partagée. Aucune n'a pu finir avant la fusion suivante.
- **Conduite** : au-delà de trois PR prêtes ensemble, **une seule CI sur la tête**, qui contient tout
  et `main` à jour, puis un **commit de fusion** (GitHub marque les autres comme fusionnées, leur
  historique reste). Prévenir les autres sessions avant, pas après. Et ne pas ouvrir une dixième
  branche tant que les premières ne sont pas fusionnées.

### A39 · 27/12/2026 — Un test qui, en regardant trop souvent, effaçait ce qu'il attendait

- **Ce qui s'est passé** : la porte jouée en parallèle est tombée sur « notifications » (« pas de
  notification n° 2 affichée »). Tout accusait le parallélisme : le port, la charge. Rejoué seul, le parcours
  passait ; sous forte charge, il tombait 2 fois sur 7. La trace a montré que le worker avait bien reçu
  le message et affiché la notification. Le test interrogeait `getNotifications()` à chaque image, et
  l'interrogation semble retirer de la liste une notification que Chromium n'a pas fini d'afficher.
- **Conduite** : attendre **l'événement** que le navigateur émet (ici `BackgroundService`,
  « Notification displayed »), puis lire une fois ; une lecture répétée n'est pas neutre par principe.
  Un correctif d'erreur intermittente se prouve sous la charge qui la provoquait (0 sur 25 ensuite), pas
  par un rejeu à vide. Voir aussi A37.

### A40 · 27/12/2026 — « Jumelle » écrit en commentaire, quatre écarts trouvés en les comparant au hasard

- **Ce qui s'est passé** : la règle des jours perdus est écrite en TypeScript et en Python, chacune avec ses
  tests, verts. Un commentaire de chaque côté disait suivre l'autre. Lancées sur 600 archives tirées au
  hasard, elles étaient en désaccord 57 fois ; les tests de chacune ne connaissaient que ses propres cas.
- **Conduite** : une règle écrite deux fois se compare **sur les mêmes entrées, tirées au hasard**, avant de
  figer les cas partagés ; chaque désaccord se lit (lequel a raison ?) au lieu d'aligner l'un sur l'autre
  d'office. Ici, les deux avaient tort, chacune à son tour.

### A41 · 27/12/2026 — Un fichier de test sauté en silence par une option de la ligne de commande

- **Ce qui s'est passé** : `npx vitest run --disable-console-intercept src/a.test.ts src/b.test.ts` rend vert
  sans avoir lancé `a` : l'option prend l'argument suivant pour sa valeur. `a` était rouge. Avec un seul
  fichier, le filtre disparaît et toute la suite est lancée. La porte (`vitest run`) n'est pas touchée.
- **Conduite** : les fichiers d'abord, les options ensuite ; et lire **le nombre de fichiers** lancés (« Test
  Files 3 passed » pour quatre demandés), pas seulement la couleur.

### A42 · 28/12/2026 — Une branche « fusionnée dans le train » qui ne l'était pas

- **Ce qui s'est passé** : `claude/restes-de-revue` portait un durcissement de l'agent de revue (#841). Les
  trains suivants sont partis de branches voisines, pas d'elle ; une autre PR a repris une partie de ses
  restes, pas celui-là, et l'issue #841 a été fermée. `main` gardait la faille sans que rien ne le dise.
- **Conduite** : avant de fermer une issue ou de supprimer une branche, vérifier que sa **tête** est contenue
  dans une PR fusionnée (`git for-each-ref --contains <tête> refs/remotes/pr`, après avoir récupéré
  `refs/pull/*/head`) ; sinon relire ce qu'elle porte contre `main`, ligne à ligne.

### A43 · 28/12/2026 — Un fichier de tests neuf a écrasé un fichier existant du même nom

- **Ce qui s'est passé** : pour un nouveau module « freshness », `cat > src/freshness.test.ts` a remplacé
  les tests de la pastille « Données du … » (`freshness.ts` existait déjà). Vu parce que l'erreur
  attendue (« module introuvable ») n'était pas celle obtenue ; remis par `git checkout`.
- **Conduite** : avant de créer un fichier par redirection, vérifier que le nom est libre (`ls`, ou
  l'outil d'écriture qui refuse d'écraser un fichier non lu) ; un premier « rouge » qui n'est pas celui
  attendu se lit avant de continuer.

### A44 · 28/12/2026 — Une démonstration régénérée « à aujourd'hui » a déplacé tous les chiffres verrouillés

- **Ce qui s'est passé** : `python -m collector demo` sans date a régénéré la démo versionnée au jour
  de la session ; dix tests de l'application ont rougi sur des chiffres sans rapport avec le changement.
- **Conduite** : la démo versionnée se termine le 8 novembre 2026 : la régénérer avec
  `python -m collector demo --today 2026-11-09`.

### A45 · 28/12/2026 — Une chaîne de workflows supposée, jamais essayée

- **Ce qui s'est passé** : « Fusion Dependabot » relance la CI d'une branche avec `GITHUB_TOKEN` et comptait
  sur la fin de cette CI (`workflow_run`) pour se réveiller. Elle ne l'a pas réveillé : la CI de la PR 997
  était verte et rien ne bougeait. Les tests du script, sans GitHub, ne pouvaient pas le voir.
- **Conduite** : ce qui dépend du déclenchement d'un workflow par un autre s'observe sur GitHub avant d'être
  affirmé ; un passage programmé assez fréquent ne dépend d'aucune chaîne.

### A46 · 28/12/2026 — Une question posée à l'écran, contournée par les autres champs (#1052, PR #1065, #1106)

- **Ce qui s'est passé** : le correctif demandait « correction ou changement ? » avant d'enregistrer une
  mensualité, mais modifier un autre champ pendant la question enregistrait la nouvelle valeur quand même.
  Les tests ne jouaient que le champ interrogé ; la fusion s'est faite sur une suite verte.
- **Conduite** : une saisie en attente d'une réponse se teste aussi par tous les autres chemins
  d'enregistrement du même formulaire (autre champ, « Fermer », changement d'écran).

### A47 · 01/01/2027 — Des tests et des démos d'essai qui lisaient la date réelle (#1248, #1249, PR #1250)

- **Ce qui s'est passé** : au 1er janvier, la CI de `main` aurait refusé toute PR : un test de la nuit IA et le
  parcours « bilan » dépendaient de l'année en cours ; trois démos d'essai auraient rougi au printemps, en été
  ou en novembre. Rien ne rejouait la suite à une autre date que celle du jour.
- **Conduite** : un test ou une démo qui dépend du jour le fixe (paramètre `today`, `PINNED` de
  `collector/fixtures.py`) ; avant de le dire sûr, on le rejoue avec une date simulée (hiver, avril, été,
  novembre). Un script shell lancé par un test garde la vraie date : ne pas prendre ses rouges pour des défauts.

### A48 · 02/01/2027 — Des contrôles écrits dans un `catch`, jamais exécutés (routine du 02/01)

- **Ce qui s'est passé** : dans `web/e2e/trous.mjs`, les contrôles de #1000 et #1001 étaient dans le `catch` du
  parcours : verts tant que rien d'autre n'échouait. Remis à leur place, l'un d'eux était faux (espace ordinaire
  là où la page met une espace insécable). Le même jour, deux démos relatives à la date rougissaient le
  2 janvier, faute d'avoir joué les parcours à une date simulée (leçon A47).
- **Conduite** : un contrôle nouveau se voit rouge une fois, y compris dans un parcours navigateur ; dans un
  texte de page, chercher `\s` et non une espace.
