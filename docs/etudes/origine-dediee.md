# Étude : donner à l'appli une origine web qui ne soit qu'à elle

*Statut : terminée, novembre 2026, mise à jour le 12/11/2026 (v2.0), marche à suivre revue le
30/12/2026 (#1194). Issue #229 (reste ouverte
jusqu'au transfert). **Décision du propriétaire (9 et 10/11/2026)** : option B, l'organisation
GitHub **Netatmodepoche**, au moment de la v2.0 ; gestes exacts en fin de document. Coût : de 0 €
à une dizaine d'euros par an.*

## Situation

L'appli est servie sous `https://<compte>.github.io/<dépôt>/`. Pour le navigateur, l'**origine** est
`https://<compte>.github.io` : schéma + hôte + port, **sans le chemin**. Tout ce qui est rangé
« par site » l'est en fait par origine :

| Ce que garde le navigateur | Contenu pour cette appli |
|---|---|
| IndexedDB | la clé « Rester connecté » (CryptoKey non extractible, 30 jours au plus) |
| localStorage | notes chiffrées (factures, surfaces, travaux…), réglages en clair (prix saisis, budget, vue choisie, brouillon d'alerte froid), marque « clé gardée » |
| Cache API | fichiers chiffrés et tarifs publics, pour l'usage hors ligne |

Chaque **autre site GitHub Pages du même compte** (site perso `<compte>.github.io`, autre dépôt avec
Pages, fork d'un projet, démo) partage cette origine. Un script de ce site, ouvert dans le même
navigateur, peut donc :

1. **se servir de la clé mémorisée** : elle n'est pas copiable, mais `crypto.subtle.decrypt` l'accepte
   pour n'importe quel script de l'origine ; les fichiers `data/*.enc.json` étant publics, il peut
   déchiffrer l'historique et les notes ;
2. **lire et modifier** les réglages en clair et les notes (chiffrées, donc illisibles sans la clé,
   mais effaçables) ;
3. **ouvrir l'appli** dans une fenêtre (`window.open('/<dépôt>/')`) et, même origine oblige, lire sa
   page et ce qui y est tapé, **phrase de passe comprise**. Ce point vaut aussi sans « Rester
   connecté ».

4. **prendre la main sur l'appli, durablement**, par un service worker. *(Corrigé le 12/11/2026 :
   la version précédente de cette étude disait que cela ne passait pas.)* Un site de **dépôt**
   (`/<autre>/sw.js`) ne peut pas viser `/<dépôt>/` : sa portée s'arrête à son dossier et GitHub
   Pages n'envoie pas l'en-tête `Service-Worker-Allowed`. Mais le **site du compte lui-même** (dépôt
   `<compte>.github.io`, servi à la racine) peut enregistrer `/sw.js` avec la portée `/`, qui couvre
   `/<dépôt>/` ; et tout script de l'origine peut **désinscrire** le service worker de l'appli
   (`navigator.serviceWorker.getRegistration('/<dépôt>/')` puis `unregister()`). Le service worker
   racine sert alors les pages de l'appli comme il veut, **à chaque ouverture suivante**, même après
   la fermeture du site hostile, jusqu'à ce que le navigateur l'oublie.

Ce que l'appli peut encore refuser chez elle : la politique Trusted Types n'accepte qu'un `sw.js`
au chemin exact de l'appli (#229) ; elle ne protège pas d'un service worker enregistré par une
**autre page** de l'origine.

Le risque suppose qu'un autre site Pages **du même compte** devienne hostile (dépendance
compromise, page de test oubliée, contribution malveillante acceptée sur un autre dépôt). Il est
faible tant que le compte ne publie que cette appli, mais il n'est pas nul et il ne se voit pas.

## Ce qui est déjà fait sur l'origine actuelle (v1.5)

- Noms rangés sous le chemin : `intuis-history@<dépôt>:…` dans localStorage, base IndexedDB
  `intuis-history@<dépôt>`, caches `energy-data@<dépôt>` (`web/src/scope.ts`, `web/vite.config.ts`).
  Une autre copie de l'appli publiée sur le même compte n'ouvre plus la clé de celle-ci **par
  mégarde**. Ce n'est **pas** une isolation : un script hostile peut lister et ouvrir n'importe quel nom.
- Les anciennes valeurs sont reprises sous les nouveaux noms ; la clé mémorisée sous l'ancien nom est
  **oubliée** (la phrase de passe est redemandée une fois après la mise à jour).
- Service worker : seul `sw.js` **au chemin exact** de l'appli est accepté comme script.
- Avertissement dans Paramètres (« Ce qui est public ») et dans le README (Sécurité).
- **v2.0 : la règle se vérifie sur l'appareil** (`web/src/origin-traces.ts`). Sur `*.github.io`,
  l'écran de déverrouillage regarde ce que le navigateur garde pour l'origine (clés de
  localStorage, bases IndexedDB, caches, service workers) ; tout nom qui n'est pas celui de l'appli
  est la trace d'un autre site du compte ouvert dans ce navigateur, et un avertissement s'affiche à
  côté de « Rester connecté ». C'est une détection, pas une protection : un script hostile peut
  effacer ses traces, et un site jamais ouvert ici n'en laisse pas. Rien n'est effacé (ce peut être
  le site du propriétaire).

### Pistes écartées dans le code (elles n'atténuent rien de réel)

- **CSP limitée au chemin** (`script-src https://<compte>.github.io/<dépôt>/` au lieu de `'self'`) :
  elle ne s'applique qu'aux pages de l'appli. Le danger est un script d'une **autre** page de
  l'origine, que cette CSP ne voit pas ; et chez elle, l'appli n'injecte aucun script (Trusted Types
  refuse tout balisage exécutable). Elle forcerait en plus le nom du compte dans le build.
- **Portée du service worker** : elle est déjà le dossier de l'appli (`/<dépôt>/`), le plus juste
  possible ; une portée plus étroite laisserait des pages hors ligne sans rien protéger.
- **Contrôler le service worker qui sert la page** depuis le JavaScript de l'appli : si la page est
  servie par un service worker hostile, ce JavaScript est le sien ; le contrôle ne prouve rien.
- **Décocher « Rester connecté » d'office** quand une trace est vue : possible et sans risque, mais
  c'est un choix de produit (confort au quotidien) : proposé au propriétaire, pas fait.

Seule une origine propre supprime le partage. Trois façons d'y arriver.

## Option A : domaine (ou sous-domaine) personnel sur GitHub Pages

L'appli devient par exemple `https://energie.mondomaine.fr/`, origine qui n'appartient qu'à elle.

**Coût** : un domaine `.fr`, `.eu` ou `.net` coûte de l'ordre de **7 à 15 € par an** chez un
bureau d'enregistrement courant (OVHcloud, Gandi, Infomaniak…, prix à vérifier au moment de
l'achat). Gratuit si le foyer possède déjà un domaine : un sous-domaine suffit. GitHub Pages et le
certificat HTTPS (Let's Encrypt) restent gratuits.

**Étapes** (une demi-heure, plus l'attente DNS) :

1. Acheter le domaine. Dans la zone DNS, créer `energie  CNAME  <compte>.github.io.`
   (sous-domaine ; pour un domaine nu, les enregistrements `A`/`AAAA` de la documentation GitHub).
2. GitHub → *Settings* du **compte** → *Pages* → **Vérifier le domaine** (enregistrement `TXT`) :
   empêche un autre compte de s'en emparer si Pages est un jour désactivé.
3. Dépôt → *Settings* → *Pages* → *Custom domain* : `energie.mondomaine.fr`, puis **Enforce HTTPS**
   une fois le certificat émis. Avec un déploiement par Actions, le fichier `CNAME` n'est pas
   nécessaire.
4. Ouvrir la nouvelle adresse sur chaque appareil, réinstaller l'icône (une PWA est liée à son
   origine), retaper la phrase de passe. Les notes et réglages de l'ancienne origine **ne suivent
   pas**, et l'ancienne adresse redirigera vers la nouvelle : **avant** l'étape 3, Outils →
   Exporter mes données → « Emporter mes saisies » → **Télécharger mes saisies** sur chaque appareil ;
   **après**, reprendre ce fichier au même endroit, à la nouvelle adresse (#1194).
5. Mettre à jour l'invitation (QR code construit depuis l'adresse ouverte : rien à changer dans le
   code) et le lien du README.

**Points d'attention**

- `https://<compte>.github.io/<dépôt>/` **redirige** alors vers le domaine : l'ancienne adresse reste
  utilisable comme lien, pas comme origine.
- Si le **site utilisateur** `<compte>.github.io` a lui-même un domaine personnel, les sites de dépôt
  **sans** domaine propre sont servis sous ce domaine-là : c'est bien le domaine **du dépôt** qu'il
  faut régler.
- Renouveler le domaine chaque année (renouvellement automatique) : un domaine expiré peut être
  racheté par un tiers, qui hériterait de l'origine.
- Bonus : l'origine ne dépend plus de GitHub. Si l'hébergement change un jour, les clés et notes des
  appareils restent en place.

## Option B : compte ou organisation GitHub dédiés

Transférer le dépôt dans une **organisation** gratuite (ou un second compte) qui ne publie **que**
cette appli : origine `https://<organisation>.github.io`.

**Coût** : 0 €. **Étapes** : créer l'organisation, *Transfer ownership* du dépôt, vérifier que les
secrets, variables et l'environnement Pages ont suivi (à revérifier après transfert, les ressaisir
au besoin), réactiver Pages. Comme pour A, nouvelle origine : réinstaller, retaper la phrase.

**Limites** : l'isolation tient **tant que personne ne publie d'autre site Pages** dans cette
organisation ; c'est une règle à se rappeler, pas une garantie technique. Le pire cas est un dépôt
`<organisation>.github.io` : servi à la racine, il peut prendre la main durablement par un service
worker (point 4). L'adresse change si le dépôt bouge à nouveau, et GitHub ne redirige pas les
adresses Pages après un transfert ([documentation](https://docs.github.com/en/repositories/creating-and-managing-repositories/transferring-a-repository), relue le 29/12/2026). La détection de l'appareil
(`origin-traces.ts`) continue de signaler une trace d'un autre site dans l'organisation.

## Option C : rester sur l'origine partagée, sans « Rester connecté »

**Coût** : 0 €, rien à faire. La clé n'est jamais gardée : un autre site ne peut plus s'en servir
**plus tard**, à froid. Restent : les réglages en clair lisibles, les notes effaçables, et le point 3
(une page hostile du même compte peut ouvrir l'appli et lire la phrase tapée). Inconfort : la phrase
à chaque ouverture, ce que « Rester connecté » (S-8.11) cherchait justement à éviter sur téléphone.

## Comparaison

| | A. Domaine dédié | B. Organisation dédiée | C. Sans « Rester connecté » |
|---|---|---|---|
| Origine propre | **oui** | oui, si rien d'autre n'y est publié | non |
| Clé mémorisée hors d'atteinte | **oui** | oui (même condition) | pas de clé gardée |
| Phrase tapée hors d'atteinte | **oui** | oui (même condition) | **non** |
| Coût | 7 à 15 €/an (0 € avec un domaine existant) | 0 € | 0 € |
| Travail | 30 min + DNS, renouvellement annuel | 30 min, vérifier secrets | aucun |
| Adresse stable si l'hébergement change | **oui** | non | non |
| Confort au quotidien | inchangé | inchangé | phrase à chaque ouverture |

## Recommandation de l'étude (9/11/2026), puis décision

**Option A, avec un sous-domaine** (`energie.<domaine du foyer>`) : c'est la seule qui donne une
origine propre **garantie par la technique** plutôt que par une règle, elle garde « Rester
connecté » et elle survit à un changement d'hébergeur. Si le foyer a déjà un domaine, elle est
gratuite ; sinon une dizaine d'euros par an.

En attendant la décision :

- ne publier **aucun autre site GitHub Pages** sur le compte (ni site perso, ni démo, ni fork avec
  Pages activé) ;
- sur un appareil partagé ou si un autre site Pages existe déjà sur le compte, **ne pas cocher**
  « Rester connecté ».

Si l'achat d'un domaine est écarté, **l'option B** donne le même résultat gratuitement, au prix d'une
discipline à tenir (rien d'autre publié dans l'organisation).

**Décision du propriétaire** (commentaires de #229, 9 et 10/11/2026) : **option B**, organisation
**Netatmodepoche** ; l'appli sera servie sous `https://netatmodepoche.github.io/Netatmo/`. Règles :
aucun autre site Pages dans cette organisation, et **pas de dépôt `netatmodepoche.github.io`**.
L'option A (sous-domaine) reste possible plus tard, par-dessus B, sans autre transfert.

## Le transfert vers Netatmodepoche : gestes exacts du propriétaire

Rien de ceci n'est fait par un agent : chaque geste touche le compte, l'organisation ou les
appareils. Compter une heure, un jour où la collecte de la nuit est verte et terminée (elle est
prévue à 04:17 UTC, GitHub la lance parfois des heures plus tard).

**Avant**

1. Sur chaque appareil, télécharger ce qui n'est gardé **que là** : la nouvelle origine ne le reprend
   pas. Outils → Exporter mes données → « Emporter mes saisies » → **Télécharger mes saisies** (#1194) :
   un fichier `saisies-energie-AAAA-MM-JJ.json`, chiffré avec la clé des données, donc illisible sans la
   phrase de passe **en cours ce jour-là** : si la clé ou la phrase change avant l'étape 11, l'appli la
   redemandera pour ouvrir le fichier. Un fichier par appareil :
   les nommer à part s'ils n'ont pas les mêmes saisies.
   - emporté : factures, surfaces et travaux, absences, « Mes gestes », soirs de feu, soirs « volets
     fermés », niveau inférieur, contrat et prix, budget, mensualités, mode locataire, heures creuses,
     offre de marché, simulateurs, profil PVGIS, et tout brouillon pas encore enregistré pour le foyer (ce que le foyer a déjà n'est
     pas repris : la nouvelle adresse le lit dans les données). La
     liste complète est sur la carte (« Ce que contient le fichier ») et dans `web/src/carried.ts` ;
   - pas emporté : la clé mémorisée (la phrase sera redemandée), le jeton GitHub, l'abonnement aux
     notifications (étape 2), l'affichage de l'appareil (thème, vue simple, verrouillage), le rapport
     d'audit (à rouvrir depuis son fichier).
   Télécharger aussi une fois la « sauvegarde chiffrée », juste au-dessus : elle contient l'historique,
   **pas** ces saisies. Noter les totaux de l'année, pour comparer après.
2. Sur chaque appareil abonné aux notifications : ⚙ Objectifs et alertes → « Notifications sur cet
   appareil » → **désactiver** et libérer son emplacement. L'abonnement est lié à l'ancienne adresse :
   sinon la collecte continue d'écrire à l'ancienne application.
3. Relever les **noms** des secrets et variables du dépôt (Settings → Secrets and variables →
   Actions). Noter la valeur des variables `APP_URL` et `DATA_BRANCH` si elles existent.
4. Dans **Netatmodepoche** : aucun autre dépôt avec Pages, pas de dépôt `netatmodepoche.github.io`.
   Settings → Actions → General : actions autorisées, et *Workflow permissions* qui laissent un
   workflow demander l'écriture (la collecte commite et ouvre des issues). Settings → Personal access
   tokens : jetons à accès fin autorisés.
5. Installer l'application GitHub **Claude** sur l'organisation, avec accès au dépôt une fois
   transféré : sans elle, les sessions et les routines ne peuvent plus ni lire ni pousser.

**Le transfert**

6. Dépôt → Settings → General → *Danger Zone* → **Transfer ownership** → Netatmodepoche, nom
   inchangé (`Netatmo`). GitHub garde les issues, les PR, les secrets et les abonnés, et redirige les
   adresses du **dépôt**, pas celle du site. Ne jamais recréer un dépôt `Opaland/Netatmo` : cela
   supprime ces redirections.
7. Dans le dépôt transféré : Settings → Pages → *Source* : **GitHub Actions** ; environnement
   `github-pages` présent ; secrets et variables comparés à la liste de l'étape 3 (la documentation de
   GitHub cite les secrets, pas les variables), ce qui manque est ressaisi.
8. Poser la variable **`ALERT_LOGIN`** = `Opaland`. Les issues d'alerte mentionnent sinon le compte du
   dépôt, donc l'organisation, et GitHub prévient une personne ou une équipe, pas une organisation.
   Si `APP_URL` portait l'ancienne adresse, la supprimer.
9. Refaire les jetons à accès fin, avec **Netatmodepoche comme propriétaire de la ressource** (un
   jeton ne vaut que pour le compte choisi à sa création) : `DEPENDABOT_FUSION_TOKEN` s'il existe,
   celui du NAS pour les volets, celui que l'on tape dans ⚙ Sources de données.
10. Lancer **Actions → Déploiement GitHub Pages**, puis **Actions → Collecte quotidienne** à la main.
    L'adresse est `https://netatmodepoche.github.io/Netatmo/`. Vérifier que « Relevé horaire des
    pièces » et « Veille de la collecte » sont activés et repartent à leur heure.

**Revenir en arrière** : transférer le dépôt dans l'autre sens devrait rendre l'ancienne adresse au
premier déploiement (non essayé) ; les jetons sont à refaire. Tant que les données de l'ancien site ne
sont pas effacées (étape 12), chaque appareil y garde ses saisies.

**Ce qui nomme l'ancien compte** (une PR après le transfert ; GitHub redirige les adresses de
dépôt, pas celles de Pages) :

- `scripts/nas/volets.sh` (`DEPOT='Opaland/Netatmo'`) et, sur le NAS, la variable `DEPOT` ; le jeton
  à accès fin du NAS (*Only select repositories*) est à recréer sur le dépôt transféré
  (`docs/etudes/volets-wiser.md`) ;
- les liens du README (`SITE=https://opaland.github.io/Netatmo`, `gh attestation verify -R …`),
  `SECURITY.md`, `.github/ISSUE_TEMPLATE/config.yml`, les `User-Agent` du collecteur
  (`collector/enedis.py`, `collector/shelly.py`, `scripts/tempo_jours.py`),
  `scripts/revue_issues.py` ;
- dans l'appli, une seule ligne : `ORIGIN_REPO` de `web/src/source-repo.ts` (#533). Les liens vers
  la documentation (écran de déverrouillage en HTTP, Cadre juridique) et le dépôt proposé par
  défaut dans ⚙ Sources de données suivent le dépôt de la construction (`GITHUB_REPOSITORY` dans
  GitHub Actions, ou `VITE_SOURCE_REPO`) et ne retombent sur `ORIGIN_REPO` que sans lui (copie
  locale sur le NAS sans la variable) ; un test le tient (`tests/test_origine_dediee.py`) ;
- ajoutés par la v2.0 : le dépôt d'origine de `scripts/depot_pret.py` (`MODEL`) et le dépôt copié par
  défaut sur le NAS (`scripts/nas/copie-locale/copie-locale.sh`, `DEPOT_URL`) ; un test tient cette
  liste d'accord avec le code (`tests/test_origine_dediee.py`) ;
- `ACCOUNT` dans `tests/test_origine_dediee.py`, et les `$id` de `docs/export-long.schema.json` et
  `docs/import-ha.schema.json` ;
- les adresses exigées par des tests, à changer avec leur document : `web/src/security-md.test.ts`
  (signaler une faille) et `web/src/decisions.test.ts` (liens des décisions) ;
- les autres tests qui citent l'adresse comme exemple peuvent rester (données fictives).

**Après, sur chaque appareil**

11. Ouvrir la nouvelle adresse, **réinstaller l'icône** (une PWA est liée à son origine), retaper la
    phrase de passe, puis Outils → Exporter mes données → **Reprendre un fichier de saisies…** avec le
    fichier de l'étape 1 : l'appli montre ce qui diffère avant de remplacer quoi que ce soit ; si la
    clé a changé depuis, elle demande d'abord la phrase de passe du jour de l'étape 1. Refaire les
    réglages d'affichage, réactiver les notifications. Vérifier les totaux.
12. Seulement quand tout est repris : **retirer l'ancienne icône** et effacer les données du site
    `opaland.github.io` dans le navigateur. L'ancienne adresse ne redirige pas, et l'ancienne icône peut
    continuer à s'ouvrir hors ligne sur des **données figées** au jour du transfert.
13. Une fois la PR des adresses fusionnée et une nuit de collecte passée, fermer #229.

## Sources (lues le 9 novembre 2026)

- MDN, [politique de même origine](https://developer.mozilla.org/fr/docs/Web/Security/Same-origin_policy)
  et [limites de stockage par origine](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria).
- GitHub Docs, [domaine personnalisé pour GitHub Pages](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site),
  [vérifier un domaine](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages),
  [types de sites Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages#types-of-github-pages-sites).
- W3C Service Workers, [portée et `Service-Worker-Allowed`](https://www.w3.org/TR/service-workers/#service-worker-script-response).
