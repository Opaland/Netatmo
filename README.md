# Historique énergie — Intuitiv with Netatmo

Archive **sur plusieurs années** la consommation de vos radiateurs **Muller Intuitiv / Intuis**
(Airelec, Noirot, Applimo, Campa) et de votre **chauffe-eau** (Aqua Manager), et l'affiche dans une
application web installable sur **Android et iPhone**.

Ce que l'application mobile ne fait pas, et que celle-ci fait :

- garder **tout l'historique** (depuis 2022 sur l'installation de référence), sans limite de durée ;
- **comparer les années** : mois par mois, cumul, saison de chauffe, et **à climat égal**
  (degrés-jours) ;
- un **verdict** du mois en euros (« conforme / plus élevé / plus économe que d'habitude ») et une
  **projection** de fin d'année ;
- le **coût réel** au tarif EDF en vigueur chaque jour, selon **votre contrat période par période**
  (offre, puissance souscrite), et un **comparateur Base / heures creuses / Tempo**,
  plus une offre de marché dont on recopie les prix ;
- une **prévision des sept jours qui viennent** : le chauffage attendu en kWh et en euros, avec sa
  fourchette, d'après la température annoncée et la signature du logement (Accueil, « Cette semaine ») ;
- **où sont les économies** : les gains déjà calculés (offre la moins chère, puissance souscrite trop
  haute, 1 °C de moins) classés par euros par an, dans l'onglet Outils ;
- la **facture entière du logement** (compteur Linky, abonnement compris) projetée sur la période de
  facturation, la **régularisation attendue** d'après votre mensualité et un **budget annuel** qui
  prévient, sur l'Accueil, quand l'année part au-dessus (Outils → Ma facture) ;
- la **puissance maximale appelée** (Linky) face à la puissance souscrite ;
- l'historique complet de la **station météo Netatmo** (tous les modules : température, humidité, CO₂) ;
- la **signature énergétique** du logement (kWh par jour selon la température extérieure), et selon
  l'**écart intérieur − extérieur** mesuré par la station, avec intervalles de confiance à 95 % ;
- un **calendrier** de consommation, des **profils horaires**, les **températures** des pièces ;
- la **part du chauffage et du chauffe-eau** dans la consommation totale (compteur **Linky**) ;
- **par pièce** : classement, évolution N-1 → N en cascade, détail mensuel, et un **défi** à climat
  égal (−5, −10 ou −15 % de kWh par degré-jour face à l'hiver dernier), gardé sur l'appareil ;
- un **rapport annuel** imprimable (PDF), avec le comparateur d'offres et la puissance maximale, et sa
  version **anonymisée** à remettre à un tiers (pièces en pseudonymes, ni nom, ni identifiant, ni
  donnée horaire, ni station) ;
- l'**export CSV** pour Excel et un **export long** JSON / CSV au format documenté
  ([docs/export-long.md](docs/export-long.md), schéma JSON publié) pour Home Assistant ou Node-RED,
  préparés dans le navigateur, sans rien envoyer ;
- un **export recherche** horaire anonymisé (pièces en pseudonymes, dates décalées, licence au choix,
  zone climatique facultative), vérifié par le détecteur du rapport anonymisé
  ([docs/export-recherche.md](docs/export-recherche.md)) ;
- le **recoupement avec une facture** : la période et le montant TTC d'une facture, comparés au coût
  calculé (compteur Linky × tarif du contrat + abonnement au prorata), écart expliqué (relevé estimé,
  jours manquants, abonnement, taxes) et part du chauffage et de l'eau chaude ;
- les **surfaces** des pièces et des **marqueurs « travaux »** datés (isolation, fenêtres,
  radiateur…) : signature avant / après (deux droites), kWh/m² et kWh par degré-jour, et dans le
  rapport annuel un **repère en kWh/m²/an** (chauffage + eau chaude, en énergie primaire) face aux
  seuils de l'étiquette énergie du DPE, à titre indicatif et **sans être un DPE** ; ces saisies et
  les factures restent **chiffrées sur l'appareil** ;
- une **analyse du mois rédigée par l'IA** (Claude), facultative.

Tout tourne sur GitHub, gratuitement, sans serveur à maintenir :

```
GitHub Actions (chaque nuit)                       GitHub Pages
  collecteur Python ── API Intuis ──► data/*.enc.json ──► application (PWA)
  (chiffre les données avant commit)   (illisibles)        déchiffre sur votre téléphone
```

Les données sont **chiffrées** (AES-256-GCM) avant d'être enregistrées dans le dépôt, qui peut donc
rester public. Seule votre phrase de passe permet de les lire, et le déchiffrement se fait
uniquement dans votre navigateur.

> **Avertissement** : l'application Intuis n'a pas d'API publique. Ce projet utilise le même serveur
> que l'application mobile, comme les intégrations Home Assistant existantes. Ce n'est ni officiel ni
> garanti : l'accès peut changer ou être coupé. Les données déjà collectées restent dans votre dépôt.
> Détails dans [docs/api-notes.md](docs/api-notes.md) et [docs/etude-marche.md](docs/etude-marche.md) ;
> conditions d'utilisation de chaque service, date de lecture et risque d'arrêt dans
> [docs/juridique.md](docs/juridique.md) (aussi dans l'appli : Paramètres → **Cadre juridique**).

## Essayer sans compte

L'application contient des **données de démonstration** : ouvrez-la et touchez
« Essayer avec des données de démonstration ». Elles montrent toutes les vues : station météo
(avec relevés horaires), Linky et sa courbe de charge, contrat en deux périodes (Base puis heures
creuses), comparateur Tempo, et des trous de données comme sur un vrai compte (jours perdus chez
Intuis en février-mars et novembre 2024, jours estimés en décembre 2023, deux jours « suspects » en
janvier 2025).

## Installation

Le guide pas à pas pour un nouveau foyer est **[docs/INSTALLER.md](docs/INSTALLER.md)** : créer sa
copie du dépôt, vider ce qui appartient au foyer d'origine, la phrase de passe, les secrets, Pages,
la première collecte et l'installation sur le téléphone, puis un script facultatif qui vérifie que
le dépôt est prêt (`scripts/depot_pret.py`). Les options ci-dessous s'ajoutent après coup.

**Assistant de premier lancement** (#40) : sur l'écran d'ouverture d'un site sans données, ou dans
⚙ Paramètres → Sources de données → **Premier lancement**. Avec le jeton décrit dans le guide
([guide, « l'écran Paramètres »](docs/INSTALLER.md#autre-voie--lécran-paramètres-de-lapplication)), il vérifie chaque étape du guide (secrets
présents, collecte activée, dernière collecte et publication du site), enregistre lui-même les
secrets Intuis (chiffrés dans le navigateur), réactive la collecte quotidienne si GitHub l'a arrêtée
et lance la première collecte. Il ne fait **pas** le reste, et donne le lien de la page GitHub : la
phrase de passe (`DATA_PASSPHRASE`, jamais écrite par l'application) et l'activation de GitHub Pages
(le jeton n'a pas la permission « Pages » ; une publication réussie, ou la page servie par le site
du dépôt, le confirme).

### Sur le téléphone

**Version** : ⚙ Paramètres → À propos affiche le numéro ; le toucher montre trois
nouveautés. Le numéro est celui de `web/package.json`.

**Mises à jour** (#357) : une nouvelle version attend qu'on la demande ; un bandeau « Nouvelle version
disponible » propose **Recharger** (rien ne se recharge tout seul). Une appli qui semble bloquée sur une
ancienne version : ⚙ Paramètres → À propos → **Recharger l'application** retélécharge le code sans
toucher à la clé mémorisée, aux notes chiffrées ni aux données gardées hors connexion.

**Inviter un membre du foyer** : Paramètres → **Inviter** affiche un QR code de l'adresse de l'appli
et ces étapes ; le proche le scanne, installe l'appli, et vous lui **dites la phrase de passe de vive
voix**. Voir [Inviter un membre du foyer](#inviter-un-membre-du-foyer-s-123) pour ce que contient le
QR code (et ce qu'il ne contient jamais).

Entrez votre phrase de passe une fois ; « Rester connecté sur cet appareil » garde une clé
non exportable dans le navigateur, **30 jours au plus** (⚙ Paramètres → Verrouiller maintenant l'efface).
Sans activité (toucher, clavier) pendant **15 minutes**, l'application se verrouille d'elle-même :
les données déchiffrées, la clé mémorisée et le jeton GitHub sont oubliés, la phrase est redemandée.
Le délai se règle dans ⚙ Paramètres → Sécurité (5 min, 15 min, 1 h, ou jamais sur cet appareil) ; il compte aussi
quand l'onglet est fermé, si bien qu'un téléphone volé ne livre pas l'historique.

Sur iPhone, iOS peut **effacer la clé mémorisée** (quelques jours sans ouvrir l'appli dans Safari, ou
manque de place) : l'appli le détecte et l'écrit (« iOS a effacé la clé, vos données sont intactes »),
puis redemande la phrase. Les données ne sont pas touchées : elles restent chiffrées dans le dépôt.
L'appli demande au navigateur de conserver son stockage (`navigator.storage.persist()`) ; l'installer
sur l'écran d'accueil le protège mieux. Les notes privées de l'appareil (absences, factures, travaux)
sont, elles, perdues avec le stockage. Chaque version est testée sur WebKit (moteur de Safari) en CI.

### Changer de phrase de passe

1. Ajoutez le secret `NEW_DATA_PASSPHRASE` (la nouvelle phrase, 5 mots ou plus).
2. Lancez **Actions → Changer la phrase de passe** : tout est rechiffré, la robustesse vérifiée et le site republié.
3. Remplacez la valeur de `DATA_PASSPHRASE` par la nouvelle phrase, puis supprimez `NEW_DATA_PASSPHRASE`.

En local : `python -m collector strength` estime la robustesse de la phrase actuelle.

### Passer la clé à Argon2id (#139)

Les données sont chiffrées avec une clé dérivée par PBKDF2 ; Argon2id résiste mieux à une attaque
hors ligne (elle demande 64 Mio de mémoire par essai). L'application lit les deux. **Rien ne migre
tout seul** : c'est un geste du propriétaire, une fois.

0. **Avant**, ouvrez une fois l'application (version qui contient #139) sur chaque appareil où vous
   avez saisi des notes (factures, travaux, absences, appareils, réglages gardés sur l'appareil) :
   elle retient les paramètres publics de la clé avec lesquels ces notes sont chiffrées.
1. Lancez **Actions → Changer la phrase de passe** avec « derivation » = **argon2id**, sans
   `NEW_DATA_PASSPHRASE` : même phrase, aucun secret à changer. Le workflow attend une collecte ou
   un relevé des volets en cours, et ceux-ci l'attendent.
2. Avant de remplacer quoi que ce soit, `rekey` déchiffre chaque fichier, le rechiffre à côté, le
   relit et compare les totaux de `verify` (sans les écrire dans le journal public) ; au moindre écart,
   rien n'est remplacé. Les fichiers d'avant sont gardés dans l'artefact **avant-rekey** (30 jours).
3. Contrôle : ouvrez l'application (même phrase ; une clé mémorisée est redemandée une fois) et, en
   local, `python -m collector verify` donne les mêmes totaux qu'avant.

**Les notes de l'appareil.** Elles sont chiffrées avec la clé des données ; le rekey tire un
nouveau sel, la clé change même avec la même phrase. Au premier déverrouillage avec la phrase,
l'application rouvre ces notes avec l'ancienne clé (même phrase, paramètres retenus à l'étape 0) et
les rechiffre avec la nouvelle : rien ne se perd. Une note qu'aucune des deux clés n'ouvre (phrase
changée, ou appareil pas ouvert à l'étape 0) n'est **jamais écrasée** : un bandeau le dit, une
nouvelle saisie du même genre ne dure alors que jusqu'au verrouillage, et le bouton « Effacer ces
notes… » les supprime seulement si vous le demandez, après une confirmation (« Effacer
définitivement »). Pour la retrouver : remettre
l'ancienne version (retour arrière ci-dessous) puis déverrouiller sur cet appareil.

En local, même chose : `DATA_PASSPHRASE=… python -m collector rekey --kdf argon2id`. La copie d'avant
va dans `data-avant-rekey/`, à côté de `data/` (ignorée par Git, jamais commitée), ou dans
`--sauvegarde DOSSIER`. Si le remplacement échoue ou est interrompu (Ctrl-C), la copie est remise
toute seule. Un arrêt brutal pendant le remplacement (coupure, `kill -9`) laisse un dossier à moitié
migré, que la collecte lit encore (chaque fichier dit sa dérivation) mais pas l'application (elle
dérive la clé depuis `keyinfo.json`) : remettez la copie avec `cp data-avant-rekey/* data/`, puis
relancez.

**Retour arrière** : `git revert` du commit « data: rechiffrement (dérivation : argon2id) » remet les
fichiers PBKDF2, que la même phrase ouvre (si la phrase a changé, remettez aussi l'ancienne dans
`DATA_PASSPHRASE`) : seulement si rien n'a été collecté depuis. Sinon, remettez la copie d'avant
(`data-avant-rekey/`, ou l'artefact **avant-rekey** décompressé sous ce nom) en gardant d'abord une copie de tout
et en retirant les fichiers créés depuis, comme un nouveau mois (#1180) : chiffrés avec la clé d'après, ils
resteraient illisibles dans l'application.

```bash
test -f data-avant-rekey/keyinfo.json && mkdir data-depuis-rekey && cp data/* data-depuis-rekey/ &&   # rien ne bouge sans la copie
for f in data/*.enc.json; do
  [ -e "data-avant-rekey/${f##*/}" ] || rm "$f"
done &&
cp data-avant-rekey/* data/
```

`data-depuis-rekey/` (jamais commité) garde tout ce qui a été collecté depuis, lisible avec la phrase d'après ;
dans `data/`, ce qui a été ajouté depuis est remplacé par la copie. Station Netatmo : son jeton change à chaque
connexion, celui de la copie a probablement expiré ; si la collecte le refuse, autorisez de nouveau la station.

Les deux dérivations restent lisibles par l'application et la collecte. Les notes déjà rechiffrées sur
un appareil sont reprises de la même façon dans l'autre sens.

### Sauvegarde chiffrée (hors GitHub)

Tout l'historique tient dans le dépôt. Pour ne pas dépendre d'un seul compte, Outils → Exporter mes données (ou ⚙ Sécurité) →
**Télécharger une sauvegarde chiffrée** : un seul fichier `sauvegarde-energie-AAAA-MM-JJ.json`
contient `keyinfo.json` et tous les fichiers `*.enc.json` connus (années, horaires, station,
courbe Linky, météo, analyse…), **toujours chiffrés**, tels que le site les sert.
Le jeton Netatmo (`netatmo-token.enc.json`) n'y est pas : il change à chaque collecte. Gardez ce
fichier où vous voulez (clé USB, NAS) ; sans la phrase de passe il est illisible.
Chaque fichier est essayé avec la phrase de passe en cours avant l'enregistrement : s'il ne s'ouvre
pas, la sauvegarde est refusée. Hors ligne, elle se fait avec les copies de l'appareil, qui peuvent
être d'âges différents : le bouton le dit, et nomme ce qui n'a pas de copie (#1190).

**Emporter ses saisies** (#1194) : factures, travaux, gestes, budget, contrat, réglages des simulateurs… ne
sont gardés que dans le navigateur où ils sont saisis ; la sauvegarde ci-dessus ne les contient **pas**.
Juste en dessous, **Télécharger mes saisies** en fait un fichier `saisies-energie-AAAA-MM-JJ.json` chiffré
avec la clé des données ; sur l'autre appareil (même phrase de passe), **Reprendre un fichier de saisies…**
montre ce qui diffère, saisie par saisie, et ne remplace que ce que vous activez. N'y sont jamais : la clé
mémorisée, la phrase de passe, le jeton GitHub, l'abonnement aux notifications. Un réglage déjà enregistré
pour le foyer (plan, tableau électrique, bois, contrat…) n'y est pas repris : l'autre appareil l'a déjà ; et s'il en
a une version, celle du fichier n'est jamais activée d'office. Le fichier porte en clair les réglages **publics** de
la clé (sel et dérivation, ceux de `data/keyinfo.json`) : après un changement de phrase ou de clé (`rekey`), l'appli
demande la phrase de passe **du jour où il a été fait**, et l'ouvre. L'envers : un ancien fichier reste lisible par
qui connaît l'ancienne phrase ; si elle a fuité, **supprimez-le** partout où il est gardé, puis refaites-en un.

**Copie locale sur un NAS** (#143, facultatif) : un conteneur reprend le dépôt chaque nuit et sert
l'application et les données chiffrées sur le réseau de la maison, lisibles même si GitHub ne répond
plus ; sortant seulement, sans jeton : [docs/nas-copie-locale.md](docs/nas-copie-locale.md).

Pour restaurer (nouveau dépôt, autre machine) :

```bash
export DATA_PASSPHRASE="la phrase de passe"
python -m collector restore-backup sauvegarde-energie-2026-11-09.json --dry-run   # vérifie sans écrire
python -m collector restore-backup sauvegarde-energie-2026-11-09.json             # écrit dans data/
python -m collector verify                                                        # mêmes totaux que l'appli
```

Chaque fichier est déchiffré en mémoire avec `DATA_PASSPHRASE` avant d'écrire quoi que ce soit :
une mauvaise phrase ou un fichier abîmé arrête la restauration. Les fichiers sont ensuite écrits
tels quels (toujours chiffrés) dans `data/` (ou `DATA_DIR`), en remplaçant ceux du même nom ;
commitez-les pour que le site les serve (dans la branche `data` si la variable `DATA_BRANCH` est
posée, voir ci-dessous).

Chaque enveloppe doit avoir le sel et la dérivation du `keyinfo` de la sauvegarde (l'appli n'en
connaît pas d'autre), sinon la restauration est refusée. Un document de `data/` absent de la
sauvegarde est nommé ; s'il n'est plus lisible avec cette clé (un `rekey` depuis), il est déplacé
dans `data-avant-restauration/` (jamais commité), à vider avant une autre restauration (#841). Il en va de même d'un
fichier mensuel (`AAAA-MM.<sorte>`) absent de la sauvegarde alors qu'elle contient son année ou un autre
de ses mois : resté en place, il serait relu par-dessus ce qui est restauré (#988). Si la sauvegarde
annonce un mois qu'elle ne contient pas, la commande le dit.

**Ce que compte `verify` (#550).** L'énergie par année et par catégorie, comptée comme l'appli :
chaque jour une fois, dans l'année du jour. Un jour présent dans deux fichiers d'année (l'audit le
nomme `deux-fichiers`) garde la valeur du fichier de son année, jamais la somme des deux ; un jour
rangé dans le fichier d'une autre année (`mauvais-fichier`) compte dans l'année du jour. Avant la
v2.3, `verify` additionnait fichier par fichier : sur une archive qui a l'un de ces défauts, il
écrit donc **en plus** les totaux fichier par fichier, ceux qu'il écrivait avant, pour qu'un relevé
noté avec l'ancienne version se compare toujours ; sans ces défauts, il écrit exactement ce qu'il
écrivait. `rekey` et `comparer` contrôlent les deux comptes (une copie fidèle les garde tous les
deux). L'export CSV suit la même règle : une ligne par pièce et par jour.

### Branche des données (facultatif, #23)

Par défaut, la collecte commite chaque nuit les fichiers chiffrés dans `data/` sur `main`. Pour
garder `main` au code seul, les données peuvent vivre dans une branche à part, `data`, qui ne
contient que le dossier `data/`. L'adresse des données dans l'application ne change pas
(`…/data/…` sur le site) : le déploiement copie les fichiers de la branche choisie à côté de
l'appli. **Rien ne bascule tout seul** : tant que la variable `DATA_BRANCH` n'est pas posée, tout
reste sur `main`.

Passer à la branche `data` (une fois, de jour, loin de la collecte de 04:17 UTC) :

1. **Sauvegarde** : Outils → Exporter mes données → *Télécharger une sauvegarde chiffrée*
   (section précédente), et notez les totaux de l'année affichés par l'application.
2. Lancez **Actions → Branche des données**, sens **main → data**. Le workflow crée la branche
   `data` avec exactement le dossier `data/` de `main` (le même arbre Git, fichier par fichier),
   déchiffre chaque fichier des deux côtés et compare les totaux de `verify` **avant** d'envoyer quoi
   que ce soit ; le journal ne montre que des comptes. `main` n'est pas touché : rien n'y est
   supprimé. Il attend une collecte, un rechiffrement ou un relevé des volets en cours, et ceux-ci
   l'attendent. **Ne le lancez pas pendant qu'une collecte est en attente** (Actions : « Queued ») :
   GitHub ne garde qu'un run en attente par groupe, et ce workflow annule la collecte en attente.
3. Tout de suite après : **Settings → Secrets and variables → Actions → Variables → New repository
   variable**, nom `DATA_BRANCH`, valeur `data`. Dès lors la collecte, les volets, le changement de
   phrase de passe, le relevé horaire, le diagnostic et le déploiement lisent et écrivent la branche
   `data` (le code vient toujours de `main`). Si une collecte a eu lieu sur `main` entre les étapes
   2 et 3 (son jeton Netatmo est le seul valable), relancez l'étape 2, variable posée ou non, avant
   la collecte suivante : la branche `data` n'ayant pas bougé depuis la copie, elle est mise à jour
   en avance rapide. Si la variable a été posée **avant** l'étape 2, la collecte échoue en le disant :
   retirez la variable, faites l'étape 2, reposez-la. Une **copie locale sur le NAS** (#143) lit
   alors ses données dans la branche `data` : posez aussi `BRANCHE_DONNEES: data` dans son
   `docker-compose.yml` ([docs/nas-copie-locale.md](docs/nas-copie-locale.md), étape 2), sinon elle
   resterait figée au jour du passage.
4. **Contrôle** : lancez **Actions → Déploiement GitHub Pages** ; son résumé dit « Données servies
   depuis la branche data ». Ouvrez l'application : mêmes totaux qu'à l'étape 1. Le lendemain, le
   commit `data: collecte du …` est dans la branche `data`, plus sur `main`.
5. **Plus tard, séparément** (quand tout tourne depuis quelques nuits) : retirer `data/` de `main` par
   une pull request (`git rm -r --cached data && git commit`), pour que `main` ne porte plus que le
   code. L'historique de `main` garde les anciens fichiers chiffrés ; les réécrire n'est pas prévu.

**Retour arrière** : lancez **Actions → Branche des données**, sens **data → main** (avant de retirer
la variable : `main` reçoit un commit dont `data/` est celui de la branche `data`, mêmes
vérifications, jamais forcé), puis supprimez la variable `DATA_BRANCH`. Le workflow ne copie jamais
en arrière : si la destination contient des nuits que la source n'a pas (collectées sur elle depuis
la dernière copie), il refuse et n'envoie rien ; il vérifie aussi qu'aucun fichier de la destination
d'avant ne manque à la copie. Pour le savoir, il relit **tout** l'historique de la source (et d'elle
seule), si vieille que soit la dernière copie : un refus dit combien de commits ont été parcourus.
Si la phrase de passe a été changée (**Actions → Changer la phrase de passe**) entre deux copies,
l'ancien `data/` de la destination ne s'ouvre plus avec la phrase actuelle : la copie est refusée
en le disant, rien n'est envoyé. Ne forcez rien : gardez la sauvegarde de l'étape 1 ; la suite est
à décider (#529).

**Après une restauration** (`restore-backup`, plus haut) de la source : les mois absents de la sauvegarde ont été
mis de côté dans `data-avant-restauration/`, la destination les a encore, et la copie est refusée (« La copie
perdrait des fichiers de la destination », suivi de leurs noms) ; rien n'est envoyé (#1188). Elle l'est aussi
(« perdrait des jours de la destination ») quand un mois est revenu incomplet : restauré d'une sauvegarde plus
ancienne, ou recréé par la collecte suivante avec les seuls jours qu'elle a relus. Deux façons d'en sortir :

- **garder ces mois**, de préférence **avant la collecte suivante** : remettez les fichiers nommés de
  `data-avant-restauration/` dans `data/` de la source, lancez `python -m collector verify`, commitez, puis
  relancez la copie. Ils sont relus par-dessus ce qui a été restauré : pour ces mois-là, vous revenez aux valeurs
  d'avant la restauration, et ce qu'une collecte a ajouté depuis à un mois remis est remplacé. Un fichier que
  `restore-backup` a dit « illisible avec sa clé » ne se remet pas. `data-avant-restauration/` n'existe que sur
  l'ordinateur de la restauration, et un mois restauré plus court n'y est pas : les mêmes fichiers se reprennent
  dans la branche de destination (`data` ou `main`), par `git fetch origin <destination>` puis
  `git show origin/<destination>:data/<fichier> > data/<fichier>` ;
- **s'en tenir à la sauvegarde**, dans le sens **main → data** seulement, et si `DATA_BRANCH` n'est pas `data` :
  supprimez la branche `data` sur GitHub, puis relancez la copie, qui la recrée. Rien n'est perdu quand le refus
  est l'un de ces deux-ci : le workflow vient de vérifier que ce `data/` est dans l'historique de `main`. Ne supprimez
  jamais `main` ; dans l'autre sens, seule la première façon convient.

En local, avec `DATA_BRANCH=data` : `git fetch origin data && git worktree add ../donnees origin/data`,
puis `DATA_DIR=../donnees/data python -m collector verify`. `python -m collector comparer A B` dit si
deux dossiers chiffrés ont les mêmes fichiers et les mêmes totaux, sans afficher de valeur.

### Options (facultatives)

Chaque option s'active en ajoutant des secrets. Sans eux, l'application fonctionne normalement.

**Météo.** Rien à faire : les températures de votre commune viennent d'[Open-Meteo](https://open-meteo.com)
(gratuit, sans compte), à partir des coordonnées de la maison connues de l'application Intuis.

**Station météo Netatmo** (température réelle chez vous, plus précise) :
1. Sur [dev.netatmo.com](https://dev.netatmo.com) → *My apps* → *Create*, créez une application
   (nom libre).
2. Dans la page de l'application, section *Token generator* : cochez le scope `read_station`,
   cliquez *Generate token*, puis copiez le **refresh token**.
3. Ajoutez les secrets `NETATMO_CLIENT_ID`, `NETATMO_CLIENT_SECRET` et `NETATMO_REFRESH_TOKEN`.

Tous les modules sont archivés (module principal, modules intérieurs additionnels, module extérieur) :
température min / max / moyenne, humidité et CO₂ par jour. Le module extérieur remplace Open-Meteo
pour les degrés-jours.

Les relevés **horaires** (température, humidité, CO₂ des modules intérieurs) sont aussi gardés,
un fichier par mois (`data/AAAA-MM.station_h.enc.json`) : un an au premier passage, puis les derniers
jours à chaque collecte. Le collecteur en tire, par module et par jour, le CO₂ de la nuit (22 h → 7 h :
maximum, heures au-dessus de 1 000 / 1 400 / 1 500 ppm), les heures d'humidité au-dessus de 65 % et
les heures sous 19 °C. Formats détaillés dans [docs/api-notes.md](docs/api-notes.md#station-météo-netatmo-api-publique).

**Pièces au pas de 30 minutes** : énergie heures pleines / creuses, température et consigne de chaque
pièce, toutes les 30 minutes, dans `data/AAAA-MM.room30.enc.json` (un fichier par mois, chargé à la
demande). Intuis garde environ quatre ans : le collecteur les rattrape en quelques nuits (3 pour une
maison de 7 pièces), pièce par pièce, sans dépasser son plafond d'appels. L'Analyse s'en sert pour le
profil horaire (journée type au pas de 30 minutes) et les explications des pièces froides (chute
rapide de température). Détails dans [docs/api-notes.md](docs/api-notes.md#pièces-au-pas-de-30-minutes-s-126).

Netatmo renouvelle le jeton à chaque utilisation : le collecteur garde le nouveau, chiffré, dans
`data/netatmo-token.enc.json`. Vous n'avez rien à refaire, sauf si vous révoquez l'accès.

**Compteur Linky** (part du chauffage et du chauffe-eau dans le total du logement) :
1. Sur [conso.boris.sh](https://conso.boris.sh), donnez votre accord sur votre compte Enedis : vous
   obtenez un **jeton personnel**. Ce service gratuit relaie l'API d'Enedis, réservée aux entreprises.
   C'est celui qu'utilise l'intégration Linky de Home Assistant.
2. Ajoutez les secrets `ENEDIS_TOKEN` et `ENEDIS_PRM` (numéro de point de livraison à 14 chiffres,
   visible sur votre facture ou dans l'espace Enedis).
3. Facultatif : pour la **courbe de charge** (consommation par demi-heure, utile pour la vraie
   répartition heures pleines / heures creuses et le talon de nuit), activez la « collecte de la
   courbe de charge » dans votre espace client Enedis (intitulé à vérifier). Enedis ne la garde
   qu'à partir de cette activation. Le collecteur récupère au plus les 12 derniers mois, par
   tranches de 7 jours, puis seulement les jours manquants (les 3 derniers jours chaque nuit et, si une
   courbe existe déjà, les jours vides ou incomplets des 10 derniers) ;
   elle est rangée chiffrée dans `data/AAAA-MM.linky30.enc.json`. Sans cette activation, rien
   n'échoue : l'état de la source `linky-30min` l'indique.

   Dès qu'elle existe, Usages → **Journée type** montre la courbe de charge
   (chargée à la demande) : la journée type des 30 derniers jours (semaine ou week-end), avec le
   chauffage et le chauffe-eau mesurés en aplats et les autres usages en différence ; dans Usages → **Veille**, le **talon de
   veille** (10ᵉ centile des demi-heures entre 1 h et 5 h, radiateurs et chauffe-eau déduits quand
   les données horaires existent) en W, kWh/an et €/an au prix du moment ; la demi-heure la plus
   chargée des 12 derniers mois face à la puissance souscrite ; et la courbe d'un jour au choix.

**Prises connectées Meross** (#701, décisions D106 à D109 du 02/12/2026 ; réfrigérateur,
lave-linge, sèche-linge…). Meross ne publie **aucune API officielle** : la collecte passe par la
bibliothèque communautaire `meross_iot` (licence MIT), comme l'intégration Home Assistant « Meross
Cloud ». Meross peut la casser sans préavis ; la source Meross tombe alors en échec, les autres
continuent.
1. **Les conditions de votre compte Meross** : lisez-les vous-même avant de donner vos identifiants
   (le projet ne les a pas lues, [docs/juridique.md](docs/juridique.md)).
2. **Le compte** : celui de l'application Meross qui voit les prises, **sans double
   authentification** (une collecte de nuit ne peut pas saisir de code à usage unique : le compte
   qui en demande un est refusé, et l'issue « 🔑 Jeton à renouveler » s'ouvre), de préférence avec un
   mot de passe propre à Meross.
3. **Les secrets** `MEROSS_EMAIL` et `MEROSS_PASSWORD` (⚙ Paramètres → Sources de données, groupe
   « Prises connectées Meross », ou à la main ; marche à suivre dans
   [docs/INSTALLER.md](docs/INSTALLER.md#ajouter-des-prises-connectées-facultatif), #752). Hors
   d'Europe seulement, une **variable** (onglet *Variables*) `MEROSS_API_BASE` =
   `https://iotx-us.meross.com` ou `https://iotx-ap.meross.com` ; sans elle, l'hôte européen, et si
   Meross indique l'une des deux autres régions, la connexion s'y refait une fois.
4. **Le diagnostic d'abord** (conseillé) : workflow **Diagnostic**, case « Prises Meross » seule. Il
   se connecte une fois et dit, sans nom, identifiant ni valeur, combien d'appareils le compte voit,
   lesquels annoncent l'historique par jour, et si la connexion passe sans double authentification
   (commande `meross-diagnostic` ci-dessous ; il n'écrit rien dans `data/`).

Chaque nuit, la collecte se connecte **une fois** au cloud Meross (déconnexion à la fin, même sur
erreur) et garde, chiffrés dans `data/meross.enc.json` avec le nom de chaque prise (l'identifiant de
la prise n'y est jamais en clair : une empreinte salée), l'énergie de chaque **jour terminé** que le
cloud rend (le jour en cours n'est jamais écrit, un jour gardé n'est jamais réécrit, une prise hors
ligne laisse ses jours absents, jamais 0). Ni puissance instantanée, ni courbe dans la journée. Au
plus `MAX_CALLS_MEROSS` appels par collecte (30 par défaut ; une nuit à trois prises en fait 8). Le
journal public ne dit que des nombres (« 3 prises, 3 en ligne… ») ; un échec Meross ne fait pas
échouer la collecte. « État des sources » montre la ligne **Prises Meross** (dernier succès ou échec,
nombre de prises) ; un foyer sans aucune prise n'y voit qu'une ligne « Prises connectées » (#770).
L'usage **Électroménager** de l'onglet Usages (ex-Compteur) additionne les prises (#702), et l'analyse IA, si elle est
activée, commente l'électroménager une fois par mois (#721, ci-dessous). Détails dans
[docs/api-notes.md](docs/api-notes.md#prises-meross-cloud-meross-701).

**Prises connectées Shelly** (consommation des gros appareils : réfrigérateur, congélateur,
lave-linge…) :
1. Dans l'application Shelly : *Paramètres utilisateur* → *Clé d'autorisation cloud* → *Obtenir la
   clé*. Copiez la **clé** et le **serveur** affiché (par exemple `shelly-103-eu.shelly.cloud`).
2. Ajoutez les secrets `SHELLY_AUTH_KEY` et `SHELLY_SERVER` (ou dans l'écran Paramètres de l'appli).

Chaque nuit, le collecteur lit le **compteur d'énergie cumulé** de chaque prise (Plus Plug S, Plug S
et toute prise ou relais Shelly qui mesure l'énergie) et en déduit les kWh par jour, chiffrés dans
`data/shelly.enc.json` avec le nom de la prise. L'API officielle ne donne pas d'historique : les
kWh sont comptés à partir de la première collecte, et une prise débranchée ou redémarrée est
rattrapée (jours « estimés »). Une prise qui n'affiche que la puissance instantanée est signalée
« non exploitable sans hub » dans Paramètres. Détails dans
[docs/api-notes.md](docs/api-notes.md#prises-shelly-shelly-cloud-control-api-s-117). Usages →
**Autres usages en détail** montre alors le reste du Linky
(total − chauffage − chauffe-eau, 30 derniers jours) découpé en prises mesurées, **postes saisis à la
main** (nom, puissance, heures par jour, gardés chiffrés sur l'appareil), **talon de veille** non
attribué (courbe de charge, appareils permanents déduits) et reste non attribué, en kWh, W moyens,
part du reste et coût par an. La carte s'affiche dès qu'il y a un Linky, même sans prise.

**Home Assistant** (capteurs d'ouverture, prises, sondes Zigbee) : export local puis
`python -m collector import-ha FICHIER`, qui verse des agrégats quotidiens par capteur, chiffrés,
dans `data/ha.enc.json`. Formats et procédure : [docs/import-ha.md](docs/import-ha.md). La vue
**Confort** affiche alors la carte **Capteurs Home Assistant** (ce qui a été importé, 30 derniers
jours) et, pour chaque capteur d'ouverture rattaché à une pièce, le **taux d'accord par jour** avec la
fenêtre ouverte détectée par le radiateur (relevé horaire ci-dessous).

**Expiration des accès.** Le résumé de chaque collecte affiche la date d'expiration des jetons
quand elle est connue (lue dans le jeton Conso API s'il la contient, sinon estimée à 3 ans après
sa première utilisation, durée à vérifier). 30 jours avant, ou dès qu'un jeton Linky ou Netatmo
(ou la clé Anthropic) est refusé, un avertissement « Renouveler le jeton … » apparaît dans le run GitHub Actions, avec
la marche à suivre, et **une issue « 🔑 Jeton à renouveler »** s'ouvre (GitHub vous l'envoie par
e-mail), avec le lien vers ⚙ Paramètres → Sources de données ; elle se ferme seule quand plus rien
n'est à renouveler. Dans l'application, la pastille de l'en-tête passe à l'orange (« à renouveler »)
et une alerte s'affiche sur l'Accueil ; « Aller au champ », dans Sources de données, mène au champ à
remplir (la même règle que l'issue). L'écran Paramètres affiche pour
chaque source la date d'expiration (« estimée » le cas échéant), ou « expiration inconnue ». Seule une empreinte courte du jeton est gardée (chiffrée), jamais le jeton.

**Analyse du mois par l'IA (Claude)** :
1. Créez une clé sur [platform.claude.com](https://platform.claude.com) → *Settings* → *API keys*
   (service payant ; une analyse mensuelle coûte quelques centimes).
2. Ajoutez le secret `ANTHROPIC_API_KEY`.

Les autres nuits, la collecte vérifie la clé sans rien générer ni payer (lecture de la fiche du
modèle) : le résumé du run affiche « IA : clé valide » ou « clé refusée ». Une clé refusée (révoquée,
sans droit ou sans crédit) ouvre l'issue « 🔑 Jeton à renouveler » dès la nuit suivante ; une panne
passagère d'Anthropic (surcharge, réseau) ne l'ouvre pas.
Quand une étape échoue après qu'une autre a abouti la même nuit, la ligne « IA » dit d'abord ce qui
a été fait (« clé valide, analyse du mois rédigée ; puis erreur … ») : le texte écrit est gardé.
Si Claude refuse de rédiger un texte, ou répond sans aucun texte lisible (compté comme un refus,
#1178), le résumé du run le dit (« analyse du mois : refus du modèle ») et la demande payante n'est
pas refaite les nuits suivantes pour le même mois (le même jour, pour un jour inhabituel) : elle
repart avec le mois suivant, ou à la main pour l'analyse (`python -m collector insights --force`).
Si seule la réécriture demandée revient sans texte ou est refusée, le premier texte est gardé, marqué non vérifié (#1190).
Règle proposée, à confirmer (#821, `REFUSAL_HOLDS_PERIOD` dans `collector/claude.py`).

**Protections budgétaires (#729)**, en plus de la limite de dépense que vous posez dans la Console
Anthropic (*Settings* → *Limits*). Chaque appel à Claude est vérifié **avant** de partir ; un plafond
atteint empêche l'appel sans faire échouer la collecte (la source « IA » dit « budget atteint »).
Valeurs proposées, à confirmer (D112), réglables par variable de dépôt (onglet *Variables*) :

| Garde | Par défaut | Variable |
|---|---|---|
| Appels par collecte | 8 | `MAX_CALLS_IA` |
| Appels par jour (UTC) | 20 | `IA_MAX_APPELS_JOUR` |
| Dépense estimée par mois | 2 $ | `IA_BUDGET_MOIS_USD` |
| Disjoncteur | plus de 10 appels en une heure, plus de 4 collectes appelant Claude le même jour, ou un appel qui coûte plus de 5 fois la médiane des appels connus de la même fonction (pour un agent : du même genre, appel d’outil ou texte) | — |

Le disjoncteur coupe l'IA **jusqu'à ce que vous la réarmiez** : posez la variable de dépôt
`IA_REARMER` à la date du jour (`AAAA-MM-JJ`, une date nouvelle à chaque réarmement), puis relancez la
collecte. Tant que l'IA est bloquée, une issue **« 🛑 IA bloquée : budget ou rafale »** dit quel garde
a coupé, depuis quand et comment réarmer, sans aucun montant ; elle se ferme seule quand l'IA repart,
ou quand la clé Claude est retirée.
État des données → État des sources montre la dépense estimée du mois face au plafond, les appels du
jour et l'état du disjoncteur. La revue par agents (`revue-agents.yml`) refuse de partir au-delà de
6 démarrages de l’agent dans le mois (variable `IA_MAX_REVUES_MOIS` ; un lancement refusé avant lui ne compte pas), compte lu dans l'API Actions sans secret ; deux
collectes, ou deux revues, ne tournent jamais en même temps (`concurrency`).

Une fois par mois, l'application calcule elle-même tous les chiffres du mois écoulé, et Claude
rédige le commentaire. Chaque nombre du texte est comparé aux chiffres calculés : s'il en invente un,
le texte est réécrit. **Ce qui est envoyé à Anthropic** : des totaux mensuels (kWh, coût estimé en €
si un contrat est partagé, °C, degrés-jours, pourcentages), au plus cinq jours inhabituels, le talon
et la puissance maximale Linky, des compteurs de confort de la station (CO₂, humidité, heures sous
19 °C), le total du mois et les jours mesurés de chaque prise connectée, et la couverture des
données ; et, la nuit qui suit un jour inhabituel, les faits de ce jour-là (au plus huit par mois) : écart du chauffage, degrés-jours, pièces les plus écartées, heures de fenêtre
ouverte et de boost, absence, prises et Linky face à leur médiane (#720). Et, une fois par mois, les chiffres de l'électroménager (#721), et une fois par hiver (d’octobre à avril) et par année, les totaux du bilan (#722), et une fois par mois, les faits des questions toutes faites (#727). Et, une fois par semaine, les totaux des sept derniers jours et ce que « Le mot de la semaine » demande pour les comprendre (kWh par pièce, température de chaque jour, les jours d’absence du logement sur ces deux semaines, jours inhabituels, un jour en détail, prises et compteur, #793), et une fois par mois de chauffe, les pistes de réglage (consigne, température et kWh de chaque pièce la nuit et en journée, nombre de jours d’absence, #792), et à chaque changement de tarif, les totaux des douze derniers mois d’avant le changement, avec l’ancien et le nouveau tarif (jour du changement, offre, puissance souscrite et maximale relevée, coût, kWh en heures creuses, chauffe-eau, appareils à recaler ; jamais l’heure des plages) (#794). Avec ces comparaisons part la date d'arrêt d'un radiateur arrêté volontairement, jamais le motif (#1030). Les pièces, capteurs et prises partent sous un **pseudonyme** (« Pièce A », « Capteur B »,
« prise 1 ») : leurs vrais noms sont remis dans le texte localement, avant
l'enregistrement chiffré. Pour l'électroménager, les jours de fonctionnement, les kWh et le coût du
lave-linge et du sèche-linge et la tendance du réfrigérateur, chaque appareil sous son pseudonyme et son
type (« lave-linge » plutôt que son nom). Pour le bilan de la saison de chauffe (d'octobre à avril, rédigé à partir du 1er mai)
et de l'année (à partir du 1er janvier), les totaux et leur évolution à climat égal, chaque pièce sous son
pseudonyme avec sa consigne moyenne, le chauffe-eau, les prises et le Linky s'ils sont là, le coût et trois
pistes d'économie chiffrées par l'application ; le bilan s'affiche dans le Rapport annuel. Pour les
questions toutes faites (« Pourquoi ce mois coûte plus (ou moins) que l'an dernier ? », « Quelle pièce a le plus
dérivé ? », « Le chauffe-eau est-il normal ? »…), la nuit qui suit l'analyse du mois, les faits de chaque
question calculés par l'application, en une seule requête ; une question sans assez de faits n'est pas posée.
Les réponses s'affichent sous l'analyse (Outils → Analyse IA du mois), une bulle par question touchée. Ni nom du logement, ni adresse, ni coordonnées, ni identifiants, ni autre donnée
journalière que celles-là, ni date en chiffres, ni heure (`tests/test_promesses.py` le vérifie sur la démonstration). La clé reste un secret GitHub : elle n'est jamais dans le site.

Dans Outils → Analyse IA du mois, la carte affiche le modèle, les jetons consommés et le **coût estimé** de
l'analyse ; un bouton « Utile / Pas utile » garde votre avis sur l'appareil, et Paramètres montre la
part des analyses des 3 derniers mois jugées utiles (règle ADR-5). Le rapport annuel propose des
**questions types** (« ce mois est-il normal ? », « quelle pièce a le plus augmenté ? »…) répondues
par le code, sans IA ni réseau.

**Prix et contrat.** Dans ⚙ Paramètres → Contrat et prix, décrivez votre contrat période par période (date de début, offre,
puissance souscrite, par exemple 9 kVA puis 12 kVA). Pour que **tous les appareils du foyer**
utilisent le même contrat, ouvrez Paramètres → **Contrat partagé** → *Partager ce contrat* : il est
scellé dans le navigateur et enregistré dans le **secret** du dépôt `CONTRACT_JSON` (#497 : dates, offre et
puissance, par exemple `[{"from":"2022-01-01","offer":"edf-trv-hphc","kva":12},{"from":"2025-10-14","offer":"edf-trv-hphc","kva":9}]`),
que la collecte vérifie puis recopie dans les données chiffrées ; le journal public n'indique que
« Contrat partagé : oui (N périodes) ». Le contrat partagé s'applique alors partout (badge
« partagé ») ; une modification faite dans le menu reste propre à l'appareil (« modifié sur cet
appareil, non partagé ») jusqu'à ce que vous la partagiez. Chaque jour est compté avec le prix et
l'abonnement en vigueur ce jour-là (historique officiel publié par la
CRE en [open data](https://www.data.gouv.fr/datasets/historique-des-tarifs-reglementes-de-vente-delectricite-pour-les-consommateurs-residentiels),
mis à jour à chaque déploiement). Pour ajouter un autre fournisseur, il suffit d'un fichier de tarifs
au même format dans `web/public/tarifs/` et d'une ligne dans `web/src/offers.ts`. Le comparateur
(Outils → Quelle offre coûte le moins ?) recalcule Base, heures creuses et Tempo sur les mêmes jours, avec la couleur Tempo
réelle de chaque jour ([api-couleur-tempo.fr](https://www.api-couleur-tempo.fr)). Au-dessus de 15 kVA,
où le tarif Base n'est pas proposé, seules les heures creuses et Tempo sont comparées. Avant
l'activation des tarifs dans l'application Intuis (2025), la répartition heures pleines / creuses
n'existe pas : elle est estimée pour chaque pièce à partir de sa répartition mesurée depuis. Vous
pouvez aussi saisir vos propres prix. Ces réglages restent sur votre appareil.

**Poêle à bois.** Le bois ne passe pas par le compteur : dans ⚙ Paramètres → Mon logement → *Poêle à
bois*, notez chaque achat (date, stères, essence, humidité, prix). L'appli le convertit en chaleur avec
des hypothèses affichées et modifiables (kWh par stère selon l'essence à 20 % d'humidité, correction
d'humidité, rendement du poêle), le répartit sur la saison de chauffe qui suit l'achat, sur les soirs de
flambée que la collecte a trouvés (ci-dessous), sinon au prorata des degrés-jours (aussi quand trop peu de
soirs ont été trouvés pour le bois de la saison : plus de 150 kWh pour l'un d'eux), et compte électricité **et** bois dans le coût du chauffage (Accueil, hiver contre hiver,
« Expliquer un mois »). Sans relevé, une saison est supposée brûler tout le bois qu'elle a ; sous
*Bois réellement brûlé* (facultatif), notez les stères brûlés d'une saison ou le stock restant au
printemps : le relevé remplace l'hypothèse et le reste passe à la saison suivante (le plus ancien
brûle d'abord). Un relevé que les achats notés ne peuvent pas expliquer (plus de stères brûlés, ou plus de
stock restant, que le stock noté ; une saison avant le premier achat) n'est pas compté, et l'écran le dit.
Enregistré pour le foyer dans le **secret** du dépôt `WOOD_JSON`, scellé dans
le navigateur comme la localisation, recopié chiffré par la collecte ; le journal public n'en dit rien.

**Plan de la maison** (#202). Dans *⚙ Mon logement → Plan de la maison*, dessinez les pièces en
rectangles sur une grille de 50 cm, niveau par niveau (rez-de-chaussée et étage ; la cave s'ajoute),
liez chacune à sa pièce Intuis et à son module de la station, et placez les appareils (radiateurs,
chauffe-eau, modules, prises mesurées, compteur, volets) : en les faisant glisser au doigt, ou par
leurs champs (clavier). *Pièces → Plan* montre alors le plan coloré par la consommation, la température
moyenne, les jours sous le seuil de confort ou les heures de fenêtre ouverte, sur la période de
Pièces ; « Voir les valeurs » le dit en tableau. Appliqué aussitôt sur cet appareil (brouillon
chiffré), enregistré pour le foyer dans le **secret** `FLOOR_PLAN_JSON`, scellé dans le navigateur et
recopié chiffré par la collecte ; aucune adresse, rien dans le journal public.

**Flambées du poêle.** Chaque nuit, la collecte cherche les soirs où le poêle a chauffé dans les
relevés à la demi-heure : après le coucher du soleil, au moins deux pièces voisines se réchauffent alors
que leur radiateur ne consomme rien, sans redoux dehors (`collector/stove.py`). Les seuils sont réglés
sur la démo, d'après ce que vous avez observé (+1 à +2 °C dans deux chambres entre 19 h et 23 h), et
dits dans le code ; *Historique → Flambées du poêle* montre le calendrier (heure de début, durée
estimée, pièces témoins, netteté) et pose la question « poêle allumé ce soir ? » : vos réponses restent
chiffrées sur l'appareil et disent combien de soirs la détection a vus juste. Le bois du poêle est alors
réparti sur ces soirs plutôt que sur les degrés-jours (les jours où la détection ne peut pas juger gardent les degrés-jours).
Rien de tout cela n'entre dans le journal public.

**Vitesse de refroidissement des pièces.** *Historique → Le logement face au froid* classe les pièces
de celle qui perd sa chaleur le plus vite à celle qui la perd le moins vite : les degrés perdus par
heure, radiateur arrêté, ramenés à 10 °C d'écart avec dehors (`web/src/cooling.ts`). L'appli lit les
relevés à la demi-heure des douze derniers mois, les nuits où le radiateur ne consomme rien au moins
quatre heures ; elle écarte les fenêtres ouvertes, les soirs de poêle et les nuits trop douces, prend
la médiane des nuits et dit « pas assez de nuits » sous dix nuits. C'est un classement des pièces
entre elles, pas un diagnostic : la chaleur des pièces voisines, une pièce non chauffée à côté et le
soleil de l'après-midi le déplacent, et « Comment c'est calculé » l'écrit. Seuils réglés sur la démo.

**Pièces trop chaudes l'été.** *Pièces → Air et confort → Pièces trop chaudes l'été* compte, par pièce,
les heures au-dessus de 28 °C le jour (6 h à 22 h) et de 26 °C la nuit, du 1er juin au 15 septembre, et
les compare à l'été précédent sur les seules dates relevées les deux années (`web/src/summer.ts`) ; elle
donne aussi la température la plus haute et ce que la pièce garde de plus que dehors entre 4 h et 6 h.
Un jour de moins de 18 heures relevées n'est jamais compté comme frais : le nombre de jours relevés est
affiché. « Chambres » regroupées : une chambre relevée moins de la moitié des jours de la plus relevée est
laissée de côté, et la page le dit sans la nommer. Hors été, la page le dit et montre le dernier été relevé. Le module de la station lié à la pièce
sert d'abord, sinon la sonde du radiateur (celui des deux qui a relevé le plus de jours, sans les mélanger).
Sources, lues le 30/12/2026 : la RE2020 fixe la gêne à 26 °C la nuit et, le jour, à une limite de 26 à
28 °C selon les jours d'avant ([ministère](https://rt-re-batiment.developpement-durable.gouv.fr/IMG/pdf/seq5-thematique_confort_dete.pdf)),
le jour allant par convention de 6 h à 22 h ([Cerema et DREAL Pays de la Loire](https://www.pays-de-la-loire.developpement-durable.gouv.fr/IMG/pdf/210917_presentation_re2020_webinaire-pdl-confort-ete-cerema.pdf)) ;
l'appli garde 28 °C, le haut de la fourchette, sans suivre les jours d'avant, et compte des
heures, alors que la règle additionne des degrés-heures sur un été de référence : seuls les seuils sont
repris. Les dates sont celles, en 2023, de la [surveillance nationale des vagues de chaleur](https://sante.gouv.fr/loccasion-du-demarrage-de-la-surveillance-sanitaire-de-la-saison-estivale-partir-du-1er-juin-les-autorites-rappellent-les-gestes-adopter-par-tous).
Ce sont des repères de confort, pas un seuil de danger pour la santé.

**Tableau électrique.** ⚙ Paramètres → Mon logement → *Tableau électrique* : vos tableaux, leurs
rangées (interrupteur différentiel de type AC ou A) et leurs disjoncteurs (nom, calibre, usage, pièce
alimentée, « coupé habituellement »). Une pièce dont tous les circuits de radiateur (ou celui du
chauffe-eau) sont notés coupés, et qui n'envoie plus rien, est dite **« coupée au tableau »** et non
« hors ligne » : pas d'alerte à l'écran ni dans l'issue de la nuit, et ses jours restent sans relevé
(jamais 0 kWh). L'analyse par l'IA, le rattrapage et l'audit des données ne lisent pas encore le
tableau. Appliqué aussitôt sur cet appareil (brouillon chiffré), enregistré pour le foyer dans le
**secret** `ELECTRIC_PANEL_JSON`, scellé dans le navigateur et recopié chiffré par la collecte.
Sous la saisie, **« Couverture de mesure »** liste les circuits mesurés par Intuis, les autres par calibre,
et la part du compteur que font les pièces mesurées (jours tous relevés seulement, les jours comptés dits).

**Radiateur arrêté ou retiré.** Une pièce chauffée autrement dont les radiateurs sont coupés ou
démontés se déclare dans ⚙ Paramètres → Mon logement → *Radiateurs arrêtés volontairement*, avec une
date et un motif (poêle, radiateurs retirés, autre chauffage, pièce inoccupée, autre). À partir de cette
date, ses modules ne déclenchent plus d'alerte (« ne répond plus », firmware, heures hors ligne, issue
de la collecte), la pièce n'est pas « hors ligne », et une comparaison avec l'an dernier qui couvre la
date parle d'un changement de mode de chauffage, pas d'une économie. Son historique d'avant reste
visible : si ses modules, ou la pièce, disparaissent de l'application Intuis, la collecte garde la pièce
et ses jours (**secret** du dépôt `STOPPED_ROOMS_JSON`, scellé dans le navigateur).

Ces deux réglages du foyer étaient avant la v1.8 des variables du dépôt, lisibles en clair par les
collaborateurs et les workflows (#459), comme le contrat partagé (`CONTRACT_JSON`) et l'alerte froid
prolongé (`COLD_ALERT_JSON`) avant la v1.9 (#497). Si l'une existe encore, sa carte (⚙ Mon logement,
⚙ Contrat et prix, ⚙ Objectifs et alertes) propose « Migrer en secret » :
l'appli écrit le secret avec le même contenu, puis supprime la variable, et le dit. D'ici là, la
collecte lit le secret d'abord, la variable ensuite, et signale dans son journal, par son nom seul,
la variable en clair qui reste à migrer.

**Fenêtres ouvertes, boost et état des radiateurs** (relevé horaire, facultatif) : l'API Intuis ne
donne l'état des pièces qu'en instantané. Pour en garder l'historique :
1. D'abord, **Actions → Diagnostic → Run workflow**, case « Chercher un historique des fenêtres /
   boost » : si un type de mesure répond, le relevé horaire est inutile (voir
   [docs/api-notes.md](docs/api-notes.md#un-historique-déjà-servi--s-131-172)).
2. Sinon, ajoutez la **variable** (onglet *Variables*) `ROOM_STATE_HOURLY` = `true`. Le workflow
   « Relevé horaire des pièces » fait alors une requête par heure (48 appels Intuis par jour, jeton
   compris), chiffre le relevé avec votre phrase de passe et le garde 3 jours hors du dépôt (artefact
   GitHub), **sans aucun commit**. Chaque nuit, la collecte en tire les heures par pièce et par jour
   de fenêtre ouverte, boost, chauffe, délestage et mode de consigne (absence, hors-gel, manuel).
   Un relevé manqué est compensé au prorata et la couverture est affichée.
3. La page « Fenêtres ouvertes et radiateurs » (Pièces → Air et confort) montre alors : heures par pièce
   (30 jours et par mois), « pourquoi cette pièce était froide ? », la signature énergétique sans
   les jours d'aération, l'énergie estimée pendant les boosts, les absences confirmées par le mode
   de consigne et les délestages face au pic Linky. Les chambres y sont regroupées par défaut.
4. Ailleurs dans l'appli : « Pourquoi cette pièce était froide ? » dans les **Questions types**
   (rapport), une colonne « Explication possible » (fenêtre ouverte N h, mode absence ; et, pour un
   jour sous l'attendu, une journée ensoleillée d'après le rayonnement Open-Meteo, en hypothèse) dans
   les **Jours inhabituels** (Historique), les **absences confirmées par le mode de consigne** dans « Absences
   probables » (la détection par la consommation reste le repli), le **délestage par pièce** sous la
   puissance maximale (Usages), le **mode du contacteur** dans « Heures du chauffe-eau ». Si
   l'analyse IA est activée, elle reçoit les heures de fenêtre ouverte et de boost **du mois**, par
   pseudonyme, chambres regroupées en une ligne (S-5.10).

La **présence** détectée par les radiateurs n'est jamais lue, sauf si vous ajoutez la variable
`ROOM_STATE_PRESENCE` = `true` (avec l'accord du foyer) : seules des heures par jour sont alors
gardées. Analyse d'impact courte dans [docs/api-notes.md](docs/api-notes.md#données-doccupation--analyse-dimpact-courte-s-135).

De même, le **bruit** du séjour mesuré par la station Netatmo (S-11.4) n'est lu que si vous ajoutez la
variable `STATION_NOISE` = `true` (avec l'accord du foyer) : la collecte n'en garde que le nombre
d'heures bruyantes par jour (moyenne horaire au-dessus de 55 dB), jamais l'heure. La **pression** est
gardée par jour sans réglage ; le **vent** et la **pluie** du jour viennent d'Open-Meteo (S-3.12) et
s'ajoutent à la signature énergétique.
### Vue foyer : chambres regroupées

Les consommations, profils horaires, températures et le CO₂ par chambre disent beaucoup des
habitudes de chacun. La case **« Vue foyer »** de ⚙ Paramètres → Affichage (désactivée par défaut depuis la v1.5, sur
cet appareil seulement) regroupe sur tous les écrans les pièces dont le nom contient « chambre »,
« bedroom », « dortoir » ou « suite parentale » en une seule pièce **« Chambres »** : totaux
additionnés, températures et CO₂ moyennés, modules de la station compris ; dans l'analyse IA, leurs
noms sont remplacés par « Chambres ». Le détail s'affiche alors par un geste volontaire, ⚙ Affichage →
**Afficher le détail des chambres**, et seulement jusqu'au verrouillage suivant. C'est une
protection d'affichage : toute personne qui connaît la phrase de passe peut voir le détail.

Le regroupement ne change **aucun calcul** : coûts, partage heures pleines / creuses, jours perdus
ou estimés, signature, jours inhabituels, reconstitution, pièce froide, alerte froid prolongé et
surfaces sont calculés pièce par pièce, puis seulement additionnés pour l'affichage (un jour de
« Chambres » est perdu ou estimé si une chambre l'est ; une journée froide est comptée si une
chambre l'est). Les totaux sont identiques avec ou sans la vue foyer.

### Soirs « volets fermés »

Historique › **Volets fermés le soir** (un journal : il était dans Outils jusqu'à #754) : cochez « volets fermés ce soir » (ou notez un autre
soir). Les dates restent sur l'appareil ; exportez-les en CSV pour les garder ou les reprendre sur un
autre appareil (bouton Importer). Dès 7 soirs notés en période de chauffe (environ 4
semaines en alternant), la carte compare le chauffage de nuit (22 h → 7 h, données horaires) des
soirs volets fermés aux autres, chacun ramené à la température extérieure (signature de nuit), avec
l'intervalle d'incertitude à 95 %. C'est la mesure prévue par l'étude
[volets Wiser](docs/etudes/volets-wiser.md) (S-9.0).

**Relevé automatique** (facultatif, #200) : un NAS allumé chez vous lit la passerelle Wiser toutes les
10 minutes (lecture seule, `scripts/nas/volets.sh`) et envoie chaque nuit le journal du jour, chiffré
avec une clé publique, au workflow **Volets**, qui le vérifie et le range chiffré dans
`data/volets.enc.json` (secret `VOLETS_PRIVATE_KEY`). Les soirs relevés à 22 h remplacent alors les
notes ; un soir sans relevé ni note est laissé de côté. Installation pas à pas :
[docs/etudes/volets-wiser.md](docs/etudes/volets-wiser.md#relevé-automatique-par-le-nas-200).

### Alertes

Si la collecte nocturne échoue (mot de passe changé, serveur indisponible…), une *issue* GitHub
s'ouvre et GitHub vous prévient par e-mail. Elle se ferme toute seule à la prochaine collecte réussie.

**Sur le téléphone aussi (#800, facultatif).** Chaque appareil peut recevoir ces alertes en
**notification**, avec une pastille sur l'icône de l'appli : ⚙ Paramètres → Objectifs et alertes →
« Notifications sur cet appareil » → *Activer* (jeton GitHub connecté dans ⚙ Sources de données, comme
pour les autres réglages partagés), puis « Envoyer une notification d'essai ». Les issues et leurs
e-mails continuent. Sept alertes, chacune désactivable par appareil : collecte en échec, jeton à
renouveler, IA bloquée, froid prolongé, jour inhabituel, veille en hausse, appareil injoignable ou pile
faible. Le texte ne donne **ni valeur ni nom** : il mène à l'écran qui les montre.

- **iPhone et iPad** : seulement dans l'appli installée sur l'écran d'accueil (iOS 16.4 ou plus).
- **Plage calme (#1199, facultatif)** : par appareil, deux heures (22 h à 8 h, par exemple) entre
  lesquelles une alerte s'affiche sans son ni vibration, à l'heure de l'appareil. Aucune par défaut.
- L'abonnement de chaque appareil est scellé dans son navigateur et gardé dans un **secret** du dépôt
  (`PUSH_SUBSCRIPTION_1` à `PUSH_SUBSCRIPTION_6`, six appareils au plus), avec la clé qui signe ses
  messages, faite sur l'appareil et gardée nulle part ailleurs. Rien à créer à la main.
- Le message part de la collecte vers le service de notification du navigateur (Google, Apple, Mozilla
  ou Microsoft), **chiffré pour l'appareil** : ce service en voit l'heure et la taille, la même pour
  toutes les alertes, jamais le texte.
- Pour un proche sans jeton : le propriétaire saisit le sien sur ce téléphone le temps d'activer (il
  n'y est pas gardé). Un téléphone perdu se retire depuis le même écran.
- Après « Recharger l'application » (⚙ Aide), l'écran affiche « à réactiver » : activer de nouveau.
- Sans appareil abonné, rien ne change. Une notification arrive avec la collecte de la nuit, donc
  jusqu'à 24 h après les faits : ce n'est pas un dispositif de sécurité. Architecture, limites et ce qui
  reste à vérifier sur de vrais appareils : [docs/etudes/web-push.md](docs/etudes/web-push.md).

### Alerte jour inhabituel (#725)

Le lendemain d'un **jour de consommation inhabituel** (le chauffage s'écarte nettement de ce
qu'annonçait la météo : plus de 2 fois l'écart habituel et plus de 3 kWh, la règle de « Jours
inhabituels »), la collecte de la nuit ouvre une *issue* « ⚠️ Jour inhabituel », ou la commente si
elle est déjà ouverte : fenêtre oubliée, radiateur bloqué… L'issue étant publique, elle ne donne que
**la date** et un lien vers l'application (`#historique-jours-<date>`), qui dit quelle pièce s'est
écartée, sous son vrai nom, et de combien. Un jour n'est signalé qu'une fois ; rien n'est signalé un
jour d'absence du logement (mode absence ou hors-gel au moins 6 h sur tous les radiateurs, D119), ni
un jour perdu, estimé ou de coupure ; l'issue se ferme seule après 7 jours sans nouveau jour
inhabituel (D120). La **variable** facultative `APP_URL` donne l'adresse de l'application quand elle
n'est pas celle de GitHub Pages (pour les liens de toutes les alertes, « jeton à renouveler »
comprise). La **variable** facultative `ALERT_LOGIN` nomme la personne que les issues d'alerte
mentionnent (un identifiant GitHub, sans `@`) ; sans elle, c'est le compte du dépôt. À poser quand le
dépôt appartient à une organisation (#229) : mentionner une organisation ne prévient personne.

**Pourquoi ce jour-là ? (#720)** Avec la clé `ANTHROPIC_API_KEY`, la même nuit, Claude explique ce
jour en deux ou trois phrases. Le **code** calcule les faits du jour (écart du chauffage à l'attendu,
degrés-jours face aux sept jours d'avant, pièces les plus écartées de leur habitude, heures de fenêtre
ouverte et de boost avec les chambres regroupées, absence, prises et compteur Linky face à la médiane
des 28 jours d'avant) et les envoie sous pseudonymes ; chaque nombre du texte est vérifié contre eux.
Le texte, chiffré (`daynotes.enc.json`), s'affiche sur le jour signalé (`#historique-jours-<date>`) et
sur l'Accueil le lendemain, carte « Pourquoi ce jour-là ? » étiquetée « rédigée par l'IA ». Aucun
appel un jour ordinaire, un seul par jour, et au plus **8 par mois** (variable `MAX_DAY_NOTES`, 0 pour
n'en faire aucune ; valeur proposée, à confirmer, D121), dans les plafonds de dépense ci-dessus.

### Le mot de la semaine (#793)

Avec la clé `ANTHROPIC_API_KEY`, la nuit du dimanche au lundi (ou la suivante), un **agent** écrit
trois lignes sur la semaine du lundi au dimanche, affichées dans la carte « Cette semaine » de l'Accueil, étiquetées « rédigé par
l'IA ». Les autres textes reçoivent des faits que le code a choisis ; ici Claude reçoit les totaux
de la semaine, puis regarde ce qu'il veut comprendre avec des outils **en lecture seule** (les
pièces, la météo, les jours inhabituels, un jour en détail, les appareils), en quatre tours au plus.
Les garanties sont les mêmes à chaque tour : pseudonymes seulement, chaque nombre du texte retrouvé
dans les données ou dans un résultat d'outil, refus écarté, coût compté. L'agent ne démarre que si
les plafonds de dépense laissent la place de toute son enquête (sinon il attend la nuit suivante) ;
il passe après les autres textes et a son propre
budget, 0,30 $ par mois. Variable `MOT_DE_LA_SEMAINE=0` pour l'arrêter. Coût estimé :
quelques centimes par semaine, dans les plafonds ci-dessus. Le texte est chiffré
(`semaine.enc.json`).

### Réglages proposés (#792)

Avec la clé `ANTHROPIC_API_KEY`, la nuit qui suit l'analyse du mois, la collecte cherche dans les relevés à la
demi-heure les pièces dont la programmation **ne baisse pas** la nuit (de 22 h à 7 h) ou en journée du lundi au
vendredi (de 9 h à 17 h) : elle y reste à la consigne la plus haute de la pièce. Pour chacune elle calcule ce qu'un degré de
moins ferait gagner à ce moment-là (environ 7 % de sa consommation, au prix du contrat). Claude en choisit **trois au
plus** et les explique ; les chiffres affichés sont ceux du code. Rien n'est proposé sous 17 °C, ni pour une pièce
déjà plus froide que la consigne proposée, ni pour un radiateur arrêté exprès ; les jours d'absence sont écartés.

L'occupation des pièces n'est pas mesurée : une proposition de journée dit « si la pièce est vide ». Le gain est un
ordre de grandeur, qui ne déduit pas la remontée en température. **L'application ne modifie jamais la
programmation** : à vous de la changer dans l'application Intuis. Les propositions s'affichent dans
Outils → Mes plannings jusqu'à la fin du mois suivant. Sans piste, aucun appel. Budget propre : 0,30 $ par mois, dans les
plafonds ci-dessus ; variable `PROPOSITIONS_REGLAGE=0` pour l'arrêter. Texte chiffré (`reglages-ia.enc.json`).

### Un nouveau tarif expliqué (#794)

Quand le contrat partagé change (offre ou puissance) ou que de nouvelles heures creuses sont saisies « à compter du »
un jour, la collecte compte vos **12 derniers mois d'avant le changement** deux fois, avec l'ancien tarif puis avec le
nouveau, aux mêmes prix officiels (une fois le changement passé, l'année comptée s'arrête à la veille). Le **code**
calcule l'écart de coût, les kWh qui changent de plage et ce que coûte un chauffe-eau resté à ses anciennes heures ;
avec la clé `ANTHROPIC_API_KEY`, Claude l'explique en deux courts paragraphes. La carte « Votre nouveau tarif »
s'affiche dans Paramètres → Contrat et prix.

Pour les heures creuses, le bouton « Faire expliquer ce changement » (même écran) scelle les plages saisies dans le
secret `OFFPEAK_JSON` : elles peuvent être annoncées pour plus tard. Un texte par changement, au plus deux mois
après son entrée en vigueur ; rien n'est écrit avec moins de 300 jours de relevés avant le changement ou si les heures creuses d'avant
sont inconnues. « Effacer les plages saisies » n'efface que cet appareil : pour retirer aussi la copie remise à la
collecte, supprimez le secret `OFFPEAK_JSON` du dépôt (GitHub → Settings → Secrets and variables → Actions). Le
journal public dit seulement si un changement a été expliqué ou non, sans date ni valeur. Budget propre de 0,30 $ par mois ; variable `EXPLICATION_TARIF=0` pour l'arrêter. Le texte est
chiffré (`tarif.enc.json`). Les offres à prix dynamique ne sont pas couvertes : l'application n'en connaît pas les prix.

### Alerte veille en hausse (#724)

Avec le compteur Linky et sa courbe de charge, la collecte de la nuit compare la **consommation de
veille** du logement (le niveau bas des nuits, de 1 h à 5 h, radiateurs et chauffe-eau déduits quand
leurs relevés horaires existent : le chiffre de la page Veille) des **5 dernières nuits** à celle des
**30 jours** d'avant. Quand chacune de ces nuits la dépasse d'au moins **40 W** (valeurs proposées, à
confirmer, D111), elle ouvre une *issue* « 📈 Consommation de veille en hausse » : un appareil resté
allumé, un réfrigérateur qui force… Une seule nuit plus haute ne suffit pas. L'issue, publique, ne donne
**aucune valeur** : seulement un lien vers l'application (`#usages-veille` ; l'ancienne adresse `#compteur-veille`, celle des issues ouvertes avant #754, y mène aussi), qui dit depuis quand,
combien de watts en plus et ce qu'ils coûtent par an au prix du contrat. Elle se ferme seule quand la
veille revient sous le seuil : redescendue, ou restée haute environ un mois et devenue la référence (le
texte de fermeture le dit). Rien n'est jugé sans courbe Linky, quand une nuit manque, ou quand un
radiateur mesuré se tait (hors de portée, il chauffe encore : ses watts passeraient pour de la veille).

### Alerte froid prolongé (facultative, désactivée par défaut)

Pour un proche âgé vivant seul ou une résidence secondaire : quand une pièce choisie reste **sous un
seuil sur une journée entière** (moyenne journalière de la sonde du radiateur ou d'un module intérieur
de la station), la collecte de la nuit ouvre une *issue* « 🥶 Alerte froid prolongé » (GitHub vous
prévient par e-mail) ; elle se ferme seule au retour au-dessus du seuil.

Réglage : Paramètres → **Alerte froid prolongé** (pièces, seuil, durée de 1 à 3 jours), scellé dans le
navigateur et enregistré dans le **secret** du dépôt `COLD_ALERT_JSON` (#497), par exemple `{"threshold": 14, "days": 1, "rooms": ["1234567890"]}`
(identifiants Intuis ou de modules de la station, dans l'ordre des pseudonymes). L'issue étant
publique, elle ne donne **ni température ni nom de pièce** : seulement « Pièce A », « Pièce B »… dans
l'ordre de la liste, et la date du premier jour froid de chacune ; la correspondance n'est affichée que dans l'application. Le journal public
n'indique que des nombres (pièces suivies, sous le seuil, sans mesure récente). Sur une durée de 2 ou
3 jours, un jour sans mesure ne compte pas et ne coupe pas la série ; trois de suite la coupent. La vue Confort
affiche aussi l'alerte, avec les vrais noms. Une pièce suivie sans mesure récente n'est pas jugée :
l'issue ouverte le reste jusqu'à une nouvelle mesure. Si la sonde ou le radiateur est retiré pour de
bon, déclarez la pièce arrêtée (⚙ Mon logement) ou retirez-la des pièces suivies.

Alerte « appareil injoignable » (facultative, v1.5) : avec la **variable** du dépôt
`DEVICE_ALERT=true`, la collecte ouvre une issue tant qu'un radiateur, un relais, le chauffe-eau ou la
passerelle ne répond plus, ou qu'une pile de la station passe sous 15 % (types de module et dates
seulement, jamais un nom). Une nuit où l'état des appareils n'a pas pu être lu ne ferme pas l'issue.
Le détail est dans Paramètres → État des appareils.

> **Ce n'est pas un dispositif de sécurité.** Avec une collecte par nuit, le délai peut atteindre
> **24 h** après la journée froide (davantage si la collecte échoue ou si une sonde ne remonte plus).
> Pour une personne fragile, gardez un autre moyen de contact.

### Mode locataire

Paramètres → **Mode locataire** (réglage propre à l'appareil) : sans le Linky ni le contrat du
titulaire, les coûts utilisent **votre prix moyen au kWh** (⚙ Paramètres → Contrat et prix) ; les cartes Linky, le
comparateur d'offres, la simulation de recharge et le contrat partagé sont masqués avec une phrase
d'explication. Avec la date de début (et de fin) du bail, le **rapport anonymisé** couvre la seule
période du bail, sans comparaison avec l'année d'avant.

### Simulations : voiture électrique, pompe à chaleur, panneaux solaires, eau chaude

- **Voiture électrique** (Outils → Une voiture électrique) : énergie rechargée par semaine, heure de début et puissance
  de charge ; coût par offre (Base, heures creuses, Tempo) avec et sans voiture sur 12 mois, et, avec
  la courbe de charge Linky, le nombre de demi-heures où la puissance souscrite serait dépassée.
- **Pompe à chaleur air-air** (Outils → Une pompe à chaleur) : à partir de la signature énergétique de la dernière
  saison et de la température extérieure de chaque jour, l'électricité qu'aurait consommée une PAC
  (fourchette de COP saisonnier saisie, ou COP selon la température, valeurs indicatives à vérifier) et
  l'économie en kWh et en euros. C'est une estimation, pas une étude thermique : un conseiller
  [France Rénov'](https://france-renov.gouv.fr/) peut vérifier le projet.

- **Panneaux solaires** (Outils › Simulateurs, #356) : la vraie courbe Linky à la demi-heure,
  confrontée à un profil de production heure par heure (PVGIS, demandé par la collecte à partir de
  la localisation et des toits saisis dans ⚙ Mon logement, ou fichier PVGIS importé) ; pour 3, 4,5
  et 6 kWc : production, part autoconsommée, surplus, économie et retour, sans puis avec pilotage du
  chauffe-eau et de la recharge, puis avec une batterie de 5 ou 10 kWh (le pilotage d'abord). Prix,
  tarif de rachat, coûts et rendement sont saisis par vous et rappelés sous le résultat ; mention de
  l'amiante des toits en fibro-ciment.
- **Chauffe-eau thermodynamique** (Outils › Simulateurs, #453) : l'énergie réelle du chauffe-eau sur ses
  365 derniers jours, au prix en vigueur chaque jour, face à trois pistes pour préparer son
  remplacement : baisser la consigne, tout chauffer en heures creuses (celles en vigueur chaque jour,
  dans la limite de la puissance saisie), ou un chauffe-eau thermodynamique d'un COP saisi (2,5 est
  proposé comme hypothèse) ; kWh et euros économisés par an, retour sur le surcoût face à un chauffe-eau
  électrique neuf. Toutes les hypothèses sont saisies et rappelées sous le résultat. Les jours relevés à
  0 kWh (chauffe-eau coupé, absence) comptent comme des jours de l'année ; le résultat le dit, avec
  leur nombre (#502).
- **Localisation de la maison** (⚙ Mon logement, #204) : commune ou coordonnées, à la précision
  choisie, et chaque toit (orientation, pente, puissance, pertes). Gardée **seulement chiffrée** (secret
  `HOME_LOCATION_JSON`, puis `solar.enc.json`) ; PVGIS la reçoit arrondie à environ 1 km ; jamais dans
  un journal, une adresse ni un export ([`docs/juridique.md`](docs/juridique.md)).

Chaque carte détaille sa méthode et ses hypothèses (« Comment c'est calculé »).

### Format des API et nombre d'appels

Chaque réponse d'Intuis, de la station Netatmo, de Conso API (Linky) et d'Open-Meteo est comparée à
un **schéma de référence**. Si un champ attendu disparaît ou change de nom, la collecte le dit
clairement (« format de réponse inattendu », avec la source et le nom du champ, jamais une valeur)
au lieu d'enregistrer des jours vides. Une réponse sans mesure reste un simple « pas de données ».
Pour Intuis, la collecte échoue (et l'issue d'alerte s'ouvre) ; pour les sources facultatives,
l'erreur est notée dans l'état des sources et le résumé de la collecte.

Le résumé de chaque collecte donne aussi le **nombre d'appels et leur durée par source**. Chaque
source a un plafond par collecte : Intuis 300 (3 000 pour la récupération de tout l'historique),
station Netatmo 400, Linky 200, Open-Meteo 20, Shelly 30, Meross 30, PVGIS 8, IA (Anthropic) 8. Plafond atteint : la collecte s'arrête proprement
pour cette source, garde ce qui a été récupéré et reprend la nuit suivante (une récupération
d'historique interrompue continue d'elle-même). Pour changer un plafond, ajoutez une **variable**
(onglet *Variables*, pas *Secrets*) `MAX_CALLS_INTUIS`, `MAX_CALLS_NETATMO`, `MAX_CALLS_LINKY` ou
`MAX_CALLS_OPEN_METEO`, `MAX_CALLS_SHELLY`, `MAX_CALLS_MEROSS` ou `MAX_CALLS_IA` (un nombre entier). Les pièces au pas de 30 minutes ont leur
propre budget dans celui d'Intuis (`MAX_CALLS_INTUIS_30MIN`, 50 par défaut).

### Jours « estimés »

Pour certaines périodes, le serveur Intuis a perdu le détail jour par jour mais garde le total du mois.
Le collecteur répartit alors l'écart sur les jours manquants : le total du mois est juste, la
répartition entre ces jours est une estimation. L'application signale ces jours.

### Pièce mal classée ?

Le collecteur classe chaque pièce en **chauffage** ou **chauffe-eau** d'après son nom (« chauffe-eau »,
« ballon », « cumulus », « eau chaude ») et ses modules (`NMW`). Pour corriger, ajoutez une
**variable** (onglet *Variables*, pas *Secrets*) `INTUIS_ROOM_CATEGORIES` :

```json
{"1234567890": "water_heater", "9876543210": "ignore"}
```

Les identifiants de pièces s'obtiennent avec `python -m collector discover` (voir plus bas).

### Serveur Intuis

Par défaut, la collecte s'adresse à `https://app.muller-intuitiv.net` et, s'il est injoignable à la
connexion, au serveur de secours d'Intuis `https://app-prod.intuis-sas.com`. La variable d'environnement
facultative `INTUIS_API_BASE` (lue aussi dans le `.env` local ; les workflows ne la transmettent pas)
désigne un autre serveur : il est alors le **seul** contacté, et vos identifiants ne partent jamais
ailleurs, même s'il ne répond pas.

## Jours estimés

Le serveur Intuis perd parfois le détail journalier (constaté sur février et mars 2024, également visible dans l'application officielle). La collecte distingue trois cas, pièce par pièce et jour par jour :

- **réel** : la valeur du jour vient du serveur ;
- **estimé** : le jour manque mais le total du mois est connu ; l'écart entre ce total et la somme des jours présents est réparti sur les jours manquants, qui sont marqués « estimés » (`estimated` dans le fichier de l'année) ;
- **perdu chez Intuis** : ni le jour ni le total du mois ne sont disponibles ; rien n'est reconstitué et la consommation de ces jours manque dans les totaux.

À chaque enregistrement, le collecteur recalcule pour chaque pièce et chaque mois le nombre de jours réels, estimés et perdus (`coverage` dans le fichier de l'année, y compris pour les années déjà stockées). Dans l'application, l'onglet Historique affiche le nombre de jours estimés ou manquants de la période, avec un lien vers **État des données**, qui liste les trous source par source, et les barres des graphiques par jour et par semaine qui contiennent de tels jours sont dessinées plus pâles. Les comparaisons d'une année touchée (2024) avec les autres sont donc à lire avec prudence.

Dans cette carte, la case **Reconstituer les jours perdus** (mémorisée sur l'appareil) estime à part
la consommation des pièces perdues, jour par jour : par le **compteur Linky** du jour, moins les autres
usages du logement (médiane « Linky − Intuis » des jours complets à ± 3 semaines) et moins ce que les
autres pièces ont mesuré ; sans Linky, par la **signature** de la saison × la température du jour, au
prorata de la part habituelle des pièces. Ces valeurs forment une **série « reconstitué » distincte**
(graphique mensuel, totaux par année « mesuré », « reconstitué », « mesuré + reconstitué ») et ne sont
jamais mêlées aux données mesurées. La carte liste aussi les **jours suspects** : des jours mesurés où le
chauffage est très en dessous de la signature par temps froid (moins de 35 %) alors que Linky indique
davantage. Les jours perdus ou estimés sont exclus des **Jours inhabituels** (et de la droite qui sert
à les repérer) ; un jour très en dessous de la signature y porte la mention « suspect ».

L'écran **État des données** dit, pour chaque trou de 3 jours ou plus, sa **cause probable**, s'il est
**récupérable** et ce qu'en fait l'appli (un jour manquant reste vide : rien n'est ajouté aux totaux).
L'**audit des données** (v2.2, #532) va plus loin : le workflow **Diagnostic** (case « Bilan qualité et
audit des données ») contrôle toutes les séries datées (dates impossibles, heure du changement d'heure,
jour rangé dans deux fichiers d'année, heures qui ne font pas le jour, valeurs impossibles, figées ou
mille fois trop petites, pics au-delà du compteur, même énergie comptée par deux sources) ; le journal
public n'en montre que des nombres par mois, le détail est un artefact **chiffré avec la clé des
données**, à ouvrir dans État des données → Année par année → Audit détaillé. Mode d'emploi et seuils :
[`docs/audit-donnees.md`](docs/audit-donnees.md) § 8 et § 9. L'audit ne réécrit rien.

## Utilisation en local (facultatif)

```bash
pip install -e ".[dev]"
```

```bash
cp .env.example .env
```

Remplissez `.env`, puis :

```bash
python -m collector discover
```

| Commande | Rôle |
|---|---|
| `python -m collector discover` | Connexion et inventaire : pièces, modules, catégorie retenue |
| `python -m collector sync` | Récupère les 35 derniers jours (ou tout l'historique au premier lancement) |
| `python -m collector backfill` | Force la récupération de tout l'historique (réécrit les jours que la source renvoie ; un jour qu'elle ne sert plus est gardé) |
| `RATTRAPAGE=true python -m collector sync` | Après la collecte, **rattrapage** des jours manquants que les sources gardent encore (Intuis, station, courbe Linky sur 24 mois) : ajoute seulement, ne réécrit jamais un jour présent (#569). Workflow **Collecte quotidienne**, case « rattrapage » ; journal : jours ajoutés / demandés par série et par mois ; mode d'emploi : [`docs/audit-donnees.md`](docs/audit-donnees.md) § 10 |
| `python -m collector verify` | Déchiffre les données locales et affiche les totaux par année, comptés comme l'appli (voir « Ce que compte `verify` ») |
| `python -m collector comparer SOURCE COPIE` | Vérifie que deux dossiers chiffrés ont les mêmes fichiers, le même contenu déchiffré et les mêmes totaux, sans afficher de valeur (#23) |
| `python -m collector export-csv -o conso.csv` | Export CSV (séparateur `;`, décimales `,`, pour Excel) |
| `python -m collector insights [--force]` | Analyse du dernier mois par Claude (`ANTHROPIC_API_KEY`) |
| `python -m collector diagnose [--history]` | Diagnostic anonyme de l'API (modules, types de mesure, profondeur, noms des champs de `homestatus`) |
| `python -m collector diagnose --status` | Seulement les noms des champs des pièces et modules de `homestatus` (fenêtre ouverte ?) |
| `python -m collector diagnose --report` | **Rapport de compatibilité** anonyme (S-10.4) : types de module et de pièce, familles de mesure qui répondent, profondeur d'historique ; ni identifiant, ni nom, ni valeur. Avant d'installer, un foyer le colle dans une issue avec le gabarit « Compatibilité » |
| `python -m collector diagnose --probe-history` | Types de mesure candidats pour un historique des fenêtres / du boost : accepté ou refusé, nombre de points (S-13.1) |
| `python -m collector diagnose --qualite` | Bilan qualité de l'archive chiffrée (`DATA_PASSPHRASE`), par année et par mois : jours réels / estimés / manquants / suspects / arrêtés volontairement (chauffage en pièces-jours, chauffe-eau ; même règle que l'écran État des données), Linky jour, couverture des demi-heures (Linky, pièces) et du relevé horaire, jours de station par module, recoupement Linky / Intuis, plus long trou de l'année (toutes les pièces chauffées, au moins une, chauffe-eau) ; puis l'**audit des données** (#532 : dates, changements d'heure, jours rangés deux fois, heures qui ne font pas le jour, valeurs impossibles ou figées, unités, pics, deux sources pour la même énergie), en nombre de cas par contrôle et par mois. Nombres seulement, aucune valeur ni nom (S-1.32). Avec `--rapport DOSSIER`, le détail (jours, valeurs) est écrit chiffré avec la clé des données (`audit-donnees.enc.json`), à ouvrir dans État des données. Workflow **Diagnostic**, case « Bilan qualité et audit des données » (le détail en artefact `audit-donnees`, 7 jours) ; mode d'emploi : [`docs/audit-donnees.md`](docs/audit-donnees.md) § 8 |
| `python -m collector meross-diagnostic` | Prises Meross (#700) : ce que voit le cloud Meross (connexion, nombre d'appareils, capacités oui / non, jours d'historique en J-n), sous des pseudonymes `m0`, `m1`… ; ni nom, ni identifiant, ni valeur. `MEROSS_EMAIL`, `MEROSS_PASSWORD` ; bibliothèque facultative `requirements-meross.txt`. Workflow **Diagnostic**, case « Prises Meross » ; mode d'emploi : [`docs/etudes/meross-cloud.md`](docs/etudes/meross-cloud.md) § 6 |
| `python -m collector snapshot --out DOSSIER` | Un relevé chiffré de l'état des pièces (utilisé par le workflow « Relevé horaire ») |
| `python -m collector restore-backup FICHIER [--dry-run]` | Restaure dans `data/` une sauvegarde chiffrée téléchargée depuis l'appli |
| `python -m collector demo` | Régénère les données de démonstration |
| `python -m collector fixtures` | Jeux de démo nommés (cas limites : année incomplète, trou de 41 jours, sans chauffe-eau, sans prix… ; `trous-reels` : la forme des trous d'un vrai compte, jours déplacés et sans valeur, #570) dans `web/dist/demo-fixtures`, pour `npm run e2e:sweep` (balayage de toutes les pages, `?fixture=<nom>` en démo seulement) et `npm run e2e:trous` (jamais 0, « incomplet », comparaisons sans l'appareil non mesuré) ; jamais publiés |

Application web :

```bash
cd web && npm install && npm run dev
```

## Structure

```
collector/          collecteur Python (API, chiffrement, stockage par année)
tests/              tests du collecteur (API simulée, aucun appel réseau)
data/               données chiffrées, écrites par la collecte (créé au premier lancement ;
                    dans la branche `data` si la variable DATA_BRANCH est posée)
web/                application PWA (Vite + TypeScript + ECharts)
  public/demo/      données de démonstration chiffrées (phrase « demo »)
docs/               notes sur l'API, étude de l'existant, feuille de route, règles du projet (PROJET.md)
  etudes/           études « faut-il le faire ? » (volets Wiser, plateforme domotique, Home Assistant
                    et Zigbee, module intérieur de la station, audit de tous les appareils et achats, origine dédiée,
                    découpage des deux plus gros fichiers, plan domotique 2027-2030 à 1 500 €,
                    virage de l'archive au conseiller)
  design/           inventaire de l'interface (couleurs, typographie, composants), base du design system
  revues-agents/    consignes des revues de code, design et promesses par agents (à chaque version)
  bmad/             cadrage BMAD : brief, revue des 81 personas, PRD, architecture, epics, QA
.github/workflows/  CI, collecte quotidienne et sa veille (relance si elle ne démarre pas), déploiement
                    GitHub Pages, revue par agents (à la demande)
scripts/            outils ponctuels (jours Tempo, constats de revue → issues), commit et branche
                    des données (commit-data.sh, donnees.sh)
```

## Sécurité

Une faille se signale **en privé** : voir [`SECURITY.md`](SECURITY.md) (comment, périmètre, ce qui
est déjà vérifié).

- Identifiants et phrase de passe : uniquement dans les **secrets GitHub**, jamais dans le dépôt.
- Données : AES-256-GCM, clé dérivée par PBKDF2-SHA256 (600 000 itérations) ou, après la migration
  par `rekey --kdf argon2id` (#139, voir plus haut), par Argon2id (64 Mio, 2 passes, 1 voie ;
  `keyinfo.json` en version 2). Le sel est public (`data/keyinfo.json`), c'est normal. L'application
  refuse un `keyinfo.json` ou un fichier chiffré annonçant moins de 600 000 itérations, moins de
  64 Mio ou de 2 passes Argon2id, une autre version de format ou une autre dérivation, avec un
  message clair (un `keyinfo.json` modifié ne peut pas affaiblir la clé en silence). Le code
  Argon2id (hash-wasm, WebAssembly, 11 Ko compressés) n'est chargé qu'à l'ouverture d'un dossier
  migré. Limite connue : le
  nom du fichier n'est pas lié au chiffré (pas de données associées GCM) ; quelqu'un qui peut écrire
  dans le dépôt pourrait intervertir deux fichiers chiffrés. Le lier demande un nouveau format et un rekey
  complet (tant que les fichiers d'avant restent lisibles, un ancien fichier pourrait remplacer un nouveau) :
  reporté à la prochaine évolution du format.
- Taille des fichiers chiffrés (#138) : avant chiffrement, chaque document est complété par des espaces
  jusqu'à un palier (4 Ko jusqu'à 32 Ko, puis un huitième de la puissance de deux inférieure : 16 Ko
  vers 150 Ko, 128 Ko vers 1 Mo ; `padded_length` dans `collector/crypto.py`). La taille publiée ne
  suit donc plus l'activité du foyer jour après jour : un jour d'absence n'écrit pas un fichier plus
  petit. Le remplissage est dans le chiffré (invisible en clair) ; les fichiers d'avant se lisent
  comme avant. Coût : environ 5 % de plus par collecte commitée. Dans un fichier compressé avant d'être
  chiffré (#988, version 2 de l'enveloppe), le remplissage est fait de zéros après le contenu compressé.
- Exports CSV (application et `export-csv`) : une cellule texte (nom de pièce, de module) qui commence
  par `=`, `+`, `-`, `@`, une tabulation ou un retour chariot est préfixée d'une apostrophe, pour qu'un
  tableur ne l'exécute pas comme une formule. Les colonnes numériques (températures négatives) sont
  écrites telles quelles.
- Affichage dans un cadre (clickjacking) : GitHub Pages n'envoie ni `X-Frame-Options` ni CSP en en-tête,
  et `frame-ancestors` est ignoré dans une CSP en `<meta>`. L'application vérifie donc elle-même qu'elle
  n'est pas affichée dans la page d'un autre site : dans un cadre, elle n'affiche ni l'écran de
  déverrouillage ni aucune donnée, seulement un lien pour l'ouvrir directement. Ce contrôle en JavaScript
  ne remplace pas un vrai en-tête HTTP (impossible sur GitHub Pages).
- Le site ne contacte aucun service tiers et n'envoie rien : il lit les fichiers chiffrés du dépôt.
- Verrouiller (ou quitter la démo) oublie les données déchiffrées : jeu de données, fichiers chargés à
  la demande (horaire, courbe Linky, état des pièces…), notes déchiffrées (travaux, factures) et calculs
  mis en cache dans les vues. Un résultat qui arrive après le verrouillage ou l'ouverture d'un autre jeu
  est ignoré.
- Politique de sécurité du contenu (CSP) stricte, dans `web/index.html`, avec **Trusted Types** :
  le navigateur refuse toute chaîne brute affectée à `innerHTML`. Tout le HTML de l'application passe
  par une seule politique nommée (`web/src/trusted.ts`), qui refuse en plus le balisage exécutable
  (`<script>`, `<iframe>`, gestionnaires `on…=` même après une barre oblique, URL `javascript:` même
  écrite avec des entités). Elle analyse les balises comme le navigateur (petit analyseur, pas une
  expression régulière) : un texte échappé contenant « javascript: » ne bloque jamais l'affichage, et
  ce que l'analyseur ne sait pas trancher (commentaires, `<title>` contenant `<`…) est refusé. La politique `default` n'accepte que la chaîne vide
  (ECharts vide ses infobulles) et le service worker de l'appli, à son chemin exact. Le test de bout
  en bout échoue à la moindre violation de la CSP.
- **Origine partagée de GitHub Pages (risque résiduel, #229).** Sous `https://<compte>.github.io/<dépôt>/`,
  l'origine du navigateur est `https://<compte>.github.io`, commune à **tous** les sites Pages du
  compte. La clé « Rester connecté » (IndexedDB), les notes et réglages (localStorage) et le cache hors
  ligne sont donc à la portée de tout script d'un autre site Pages de ce compte ouvert dans le même
  navigateur : la clé n'est pas copiable, mais un tel script peut s'en servir pour déchiffrer
  l'historique (public) et les notes ; il pourrait aussi ouvrir l'appli et lire la phrase tapée. Ce
  que fait l'appli : noms rangés sous le chemin du dépôt (`intuis-history@<dépôt>`, caches
  `energy-data@<dépôt>`, pour qu'une autre copie de l'appli sur le compte ne réutilise pas la clé par
  mégarde ; ce n'est pas une isolation), service worker accepté à son chemin exact seulement,
  avertissement dans Paramètres. Pire encore, le site **du compte lui-même** (dépôt
  `<compte>.github.io`, servi à la racine) peut, avec un service worker de portée `/`, servir les
  pages de l'appli à sa façon à chaque ouverture suivante, une fois celui de l'appli désinscrit (ce
  que tout script de l'origine peut faire). Sur `*.github.io`, l'écran de déverrouillage **signale**
  ce que le navigateur garde d'un autre site de la même origine (stockage, base, cache, service
  worker) à côté de « Rester connecté » : une détection, pas une protection. **Ce qu'il faut faire** :
  ne publier aucun autre site GitHub Pages sur ce compte (surtout pas `<compte>.github.io`), ou ne
  pas cocher « Rester connecté » ; la vraie parade est une origine à l'appli seule : décision du
  propriétaire, une organisation GitHub dédiée en v2.0 (ou un domaine personnel), gestes dans
  [docs/etudes/origine-dediee.md](docs/etudes/origine-dediee.md).

### Inviter un membre du foyer (S-12.3)

Le QR code de Paramètres → **Inviter** ne contient que **l'adresse publique** de l'appli (celle de
GitHub Pages, sans paramètre), suivie de `#installer`, qui ouvre l'aide d'installation sur l'écran de
déverrouillage. Pas de phrase de passe, pas de jeton, pas de clé : sans la phrase, le proche ne voit
que l'écran de déverrouillage, comme n'importe qui.

| Menace | Réponse |
|---|---|
| Phrase de passe dans une URL : historique du navigateur, journaux du serveur GitHub Pages, aperçu de lien d'une messagerie, sauvegarde du téléphone | Jamais dans l'URL ni le QR code. `#installer` est un fragment (jamais envoyé au serveur) et ne contient rien de secret ; il est retiré de la barre d'adresse après le déverrouillage. |
| QR code photographié ou transféré | Il ne livre que l'adresse du site, déjà publique (dépôt public). |
| Phrase envoyée avec le lien (SMS, courriel) | L'appli demande de la **dire de vive voix** et de ne pas l'envoyer dans le même message. |
| Lien piégé vers un faux site qui demande la phrase | Le lien est construit à partir de l'adresse de la page ouverte (https seulement), le proche voit l'adresse sous le QR code. |

Écarté : une invitation qui contiendrait la clé chiffrée par un code court (dit à l'oral). Un code
court se casse hors ligne en quelques secondes dès que le QR code est copié ; la sécurité réelle
reposerait sur la phrase de toute façon. La phrase dite une fois, puis « Rester connecté », est plus
simple et plus sûre.

### Vérifier le site publié

Chaque déploiement publie, avec le site :

- `SHA256SUMS` : l'empreinte SHA-256 de chaque fichier servi (code et données chiffrées) ;
- `build.json` : le commit déployé, la date, le numéro du déploiement et l'empreinte de `SHA256SUMS`,
  affichés dans **Paramètres → Version déployée** ;
- une **attestation de provenance GitHub** (SLSA, signée via Sigstore) pour `SHA256SUMS`,
  `build.json`, chacun des fichiers listés et l'artefact Pages (`artifact.tar`).

Pour vérifier, avec [`gh`](https://cli.github.com/) (remplacer l'adresse par celle de votre site) :

```bash
SITE=https://opaland.github.io/Netatmo
mkdir verif && cd verif
curl -fsSO "$SITE/SHA256SUMS"
sha256sum SHA256SUMS                       # = l'empreinte affichée dans Paramètres
gh attestation verify SHA256SUMS -R Opaland/Netatmo   # construit par le workflow de ce dépôt
# Télécharger chaque fichier servi et comparer à son empreinte :
while read -r _ f; do mkdir -p "$(dirname "$f")"; curl -fsS "$SITE/$f" -o "$f"; done < SHA256SUMS
sha256sum -c SHA256SUMS                    # chaque ligne doit finir par « OK »
```

`gh attestation verify` indique aussi le commit et le workflow (`deploy.yml`) qui ont produit le
fichier ; il fonctionne sur n'importe quel fichier téléchargé du site (par exemple
`gh attestation verify index.html -R Opaland/Netatmo`). L'artefact Pages lui-même se télécharge depuis
le déploiement (onglet Actions, conservé un jour) : décompresser le zip puis
`gh attestation verify artifact.tar -R Opaland/Netatmo`. Le déploiement ne crée pas de release GitHub.

## Contribuer

Voir [`CONTRIBUTING.md`](CONTRIBUTING.md) : devcontainer prêt à l'emploi (démo, tests Python et
Vitest sans configuration), commandes de vérification, cycle des PR et règles de sécurité.

## Gestion du projet

Le projet suit la méthode BMAD : voir [`docs/PROJET.md`](docs/PROJET.md) (cycle issue → branche → PR →
CI → fusion, étiquettes, jalons, revue multi-personas et revues de code et design par agents à chaque
version, définition de « fini »). Le travail
à venir est dans les [issues](https://github.com/Opaland/Netatmo/issues), rangées par jalon ; l'historique
des versions dans [`CHANGELOG.md`](CHANGELOG.md).
