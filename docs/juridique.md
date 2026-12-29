# Cadre juridique et conditions d'utilisation des services

> **Ceci n'est pas un avis juridique.** Cette page résume ce que le projet a lu des conditions
> d'utilisation des services qu'il appelle, et comment il les applique. Elle peut être incomplète ou
> dépassée : en cas de doute, lisez les textes eux-mêmes ou consultez un professionnel du droit.

Dernière revue : **10 novembre 2026** (S-8.14 ; PVGIS et localisation de la maison, #204, #356). Ligne Meross ajoutée le 9 décembre 2026 (#704), ses conditions **non lues** (à vérifier par le propriétaire). La même information est résumée dans l'application,
⚙ Paramètres → À propos et confidentialité → **Cadre juridique** (fichier source : `web/src/legal.ts`, à mettre
à jour en même temps que cette page).

**Règle de revue** : à chaque revue de version (`docs/bmad/revues/vX.Y.md`), on relit les conditions de
chaque service et on met à jour la date de lecture ci-dessous. Une date de plus d'un an est signalée
« à relire » dans l'application.

## 1. Le cadre : un usage domestique de ses propres données

- Le projet sert **un foyer** à archiver **ses propres données** : sa consommation, sa météo, son
  compteur. Il n'est ni vendu, ni proposé comme service à des tiers, ni financé par la publicité.
- Chaque foyer installe sa propre copie (son dépôt GitHub, ses secrets, sa phrase de passe). Le code
  ne contient aucun identifiant de service ; personne d'autre que le foyer n'a accès à ses données.
- Les données sont **chiffrées** (AES-256-GCM) avant d'être écrites dans le dépôt, même public, et ne
  sont déchiffrées que dans le navigateur du foyer.

## 2. Services appelés, conditions et risque d'arrêt

| Service | Cadre | Conditions lues | Lu le | Risque d'arrêt |
|---|---|---|---|---|
| Intuis / Muller Intuitiv (radiateurs, chauffe-eau) | **API non officielle** : le serveur de l'application mobile, avec ses identifiants OAuth | Les CGU de l'application Intuitiv ne sont pas publiées sur [intuis.fr](https://www.intuis.fr) (on y trouve CGV, mentions légales, [politique de confidentialité](https://www.intuis.fr/politique-de-confidentialite)) : elles sont acceptées dans l'application à la création du compte, **à relire dans l'application** | 9 nov. 2026 | **Élevé** |
| Netatmo Connect (station météo) | API officielle, application créée par le foyer sur dev.netatmo.com | [Guidelines](https://dev.netatmo.com/guideline) et [Legal](https://dev.netatmo.com/legal) de Netatmo Connect ; l'usage commercial demande un accord ([partnerships@netatmo.com](mailto:partnerships@netatmo.com)). Pages dynamiques : texte complet à relire en ligne | 9 nov. 2026 | Faible |
| Conso API ([conso.boris.sh](https://conso.boris.sh)) → Enedis (Linky) | Service gratuit et open source qui relaie l'API Enedis réservée aux entreprises ; accord donné par le titulaire du contrat sur son compte Enedis | Pas de CGU publiées ; la page d'accueil indique : quotas Enedis partagés (5 requêtes/s, 10 000/h), blocage possible sans préavis en cas d'abus, aucune base de données (rien n'est stocké), serveurs européens, arrêt des anciennes API Enedis prévu vers mi-octobre 2026 | 9 nov. 2026 | Moyen |
| [Open-Meteo](https://open-meteo.com/en/terms) (météo de la commune) | API gratuite, sans compte | Usage **non commercial** uniquement (la domotique personnelle est citée comme admise) ; moins de 10 000 appels par jour ; données sous licence **CC BY 4.0** (attribution) | 9 nov. 2026 | Faible |
| [PVGIS](https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/getting-started-pvgis/api-non-interactive-service_en) (production solaire, facultatif, #356) | Outil gratuit de la Commission européenne (JRC), API sans compte | Usage libre ; réutilisation des données autorisée avec mention de la source (« PVGIS © Union européenne ») ; un nombre limité d'appels par seconde. Appelé seulement quand la localisation saisie change, un appel par toit, **coordonnées arrondies à environ 1 km** | 10 nov. 2026 | Faible |
| CRE, via [data.gouv.fr](https://www.data.gouv.fr/datasets/historique-des-tarifs-reglementes-de-vente-delectricite-pour-les-consommateurs-residentiels) (tarifs réglementés) | Données publiques ouvertes | Licence indiquée sur la fiche du jeu de données (Licence Ouverte Etalab pour la plupart des jeux publics : **à confirmer sur la fiche**) | 9 nov. 2026 | Faible |
| [api-couleur-tempo.fr](https://www.api-couleur-tempo.fr) (couleurs Tempo) | API gratuite, sans compte | Pas de conditions trouvées ; à défaut, la couleur Tempo manque et seul le comparateur Tempo est touché | 9 nov. 2026 | Moyen |
| [Shelly Cloud](https://shelly-api-docs.shelly.cloud/cloud-control-api/) (prises, facultatif, S-1.17) | API officielle « Cloud Control », clé cloud du foyer (*Paramètres utilisateur* → *Clé d'autorisation cloud*) ; **deux points d'accès non documentés** pour lister les appareils (voir ci-dessous) | Documentation de l'API : ouverte à « tout utilisateur enregistré » pour **ses propres appareils**, 1 appel par seconde, clé à ne partager avec personne, serveur susceptible de changer. Pas de CGU propres à l'API ; conditions du compte Shelly acceptées dans l'application. Les conditions de l'[Integrator API](https://shelly-api-docs.shelly.cloud/integrator-api/terms-and-conditions) (offre réservée aux entreprises) **ne s'appliquent pas** ici | 9 nov. 2026 | Moyen |
| Meross (prises, facultatif, #701) | **API non officielle** : le cloud de l'application Meross, par la bibliothèque communautaire [`meross_iot`](https://github.com/albertogeniola/MerossIot) (licence **MIT**), avec l'e-mail et le mot de passe du compte du foyer | Meross ne publie aucune API pour ses comptes. Les conditions d'utilisation du compte Meross **n'ont pas été lues par le projet** (aucune requête vers Meross depuis une session de développement) : elles sont **à vérifier par le propriétaire**, qui seul peut dire si elles tolèrent un client non officiel pour ses propres appareils (geste G2, hypothèse H9 de l'[étude](etudes/meross-cloud.md)) | non lues | **Élevé** |
| Home Assistant (import manuel, facultatif, S-1.18) | Logiciel libre installé **chez le foyer** ; aucun service tiers : export local, import par le collecteur sur l'ordinateur du foyer | Licence Apache 2.0 du logiciel ; pas de conditions de service. Le [jeton longue durée](https://www.home-assistant.io/docs/authentication/) sert seulement à l'export, sur le réseau local ; il n'est ni dans le dépôt ni dans les secrets GitHub | 9 nov. 2026 | Faible |
| Anthropic (analyse IA, facultative) | API payante, clé du foyer | Conditions commerciales d'Anthropic, acceptées à la création de la clé sur platform.claude.com (anciennement console.anthropic.com) ; non relues en détail pour cette page | 9 nov. 2026 | Faible |
| Notifications du navigateur (Web Push, facultatif, #800) : service de push de Google (Chrome, Android), d'Apple (iOS, Safari), de Mozilla (Firefox) ou de Microsoft (Edge) | Service du navigateur de chaque appareil abonné, sans compte ni clé du projet ; la collecte lui remet un message **chiffré de bout en bout** (RFC 8291), signé par une clé propre à l'abonnement (RFC 8292) | **Conditions non lues par le projet** : ce sont celles du navigateur et du système de l'appareil, déjà acceptées par son utilisateur. Le service voit l'heure, une taille toujours la même, l'adresse du site ; jamais le texte | non lues | Faible : sans lui, les issues et leurs e-mails continuent |
| GitHub (dépôt, Actions, Pages) | Compte du foyer | Conditions de GitHub (non relues en détail pour cette page) ; un dépôt public expose le code et les fichiers **chiffrés**, jamais les secrets | 9 nov. 2026 | Faible |

### Intuis : ce qu'il faut savoir

- Intuis n'a pas d'API publique. Le collecteur utilise le même serveur et les mêmes identifiants
  d'application (`client_id`, `client_secret`) que l'application mobile, comme les intégrations
  Home Assistant existantes. Ces identifiants ne sont **pas** dans ce dépôt : chaque foyer les ajoute
  en secret. Détails techniques : [api-notes.md](api-notes.md).
- Ce n'est **ni autorisé ni interdit explicitement** à notre connaissance, faute de CGU publiques
  relues. Intuis peut changer ou couper l'accès à tout moment, et pourrait en théorie suspendre un
  compte dont l'usage lui paraît anormal.
- Ce que fait le projet pour limiter la charge et le risque : une collecte par nuit, un **plafond
  d'appels** par collecte (300 par défaut), une détection des changements de format qui arrête la
  collecte au lieu d'insister, aucune commande envoyée aux radiateurs (le collecteur ne fait que lire : inventaire, état, mesures).
- **Relevé horaire de l'état des pièces** (facultatif, S-13.2, variable `ROOM_STATE_HOURLY`) : il
  change le profil d'usage (24 lectures de `homestatus` par jour, 48 appels avec le jeton, en plus de
  la collecte nocturne). Il reste en lecture seule, plafonné à 4 appels par relevé et désactivé par
  défaut ; à couper si Intuis le demandait.
- **Si l'accès est coupé** : l'historique déjà collecté reste dans le dépôt, et la
  [sauvegarde chiffrée](../README.md#sauvegarde-chiffrée-hors-github) permet de le garder hors de
  GitHub. L'application continue d'afficher ce qui a été archivé.

### Shelly Cloud : ce qui est appelé, ce qui est gardé, où

- **Appelé** (une collecte par nuit, au plus `MAX_CALLS_SHELLY` = 30 appels, 2 pour 10 prises) :
  la liste des appareils, puis l'état de 10 appareils au plus par appel
  (`POST /v2/devices/api/get`, **documenté**, « v2.0-beta »). Seul l'hôte `*.shelly.cloud` donné
  dans `SHELLY_SERVER` reçoit la clé. Aucune commande n'est envoyée aux prises (lecture seule).
- **Points d'accès non documentés** : la liste des appareils passe par `/interface/device/list`,
  puis, en repli, par `/device/all_status` ; ni l'un ni l'autre n'est dans la documentation
  officielle (« utilisé par la communauté, à vérifier », [api-notes.md](api-notes.md#prises-shelly-shelly-cloud-control-api-s-117)).
  Ils peuvent disparaître sans préavis. **Conduite à tenir** : si les deux répondent une erreur ou
  un format inconnu, la source Shelly est marquée en échec dans l'état des sources (les autres
  sources continuent), sans nouvel essai ni contournement ; l'historique déjà gardé reste lisible.
  On relit alors la documentation officielle : si elle propose une liste des appareils, le
  collecteur passe dessus ; sinon on ajoute une variable listant les identifiants des prises (lus
  dans l'application Shelly), pour ne garder que le point d'accès documenté. `/statistics/relay/consumption`
  (historique, non documenté) n'est pas utilisé.
- **Gardé** : dans `data/shelly.enc.json`, **chiffré** : par prise, un pseudonyme (`p0`, `p1`…), son
  identifiant Shelly, son nom tel que saisi dans l'application, le modèle, le dernier relevé du
  compteur et des **Wh par jour**. Ni puissance instantanée, ni adresse IP, ni réseau Wi-Fi, ni
  localisation, ni courbe intra-journalière.
- **Secret** : `SHELLY_AUTH_KEY` et `SHELLY_SERVER` dans les secrets GitHub. La clé change si le mot
  de passe Shelly change (issue « 🔑 Jeton à renouveler »). Elle n'apparaît jamais dans les journaux
  (les URL qui la portent ne sont pas journalisées).
- **Minimisation** : une prise révèle l'usage d'un appareil (lave-linge, bouilloire…), donc des
  habitudes. Le pas journalier suffit à l'usage (« Autres usages en détail ») ; l'analyse IA du mois
  ne reçoit les prises que sous pseudonyme (« prise 1 », #717), jamais leur nom (section 3). Nommer
  les prises d'après l'appareil (« Réfrigérateur ») et non d'après une personne.
- **Consentement** : les prises mesurent un usage commun du foyer ; informer les membres du foyer
  avant d'en équiper une pièce privée (chambre, bureau d'un colocataire).

### Meross : ce qui est appelé, ce qui est gardé, où

- **Cadre** : Meross n'a pas d'API publique. Le collecteur utilise la bibliothèque communautaire
  `meross_iot` (licence MIT, 0.4.10.4, verrouillée par empreintes dans `requirements-meross.txt`), qui
  refait le protocole de l'application mobile, comme l'intégration Home Assistant « Meross Cloud ».
  Meross l'a déjà changé trois fois sans préavis et pourrait en théorie suspendre un compte dont
  l'usage lui paraît anormal. Détails techniques : [api-notes.md](api-notes.md#prises-meross-cloud-meross-701).
- **Conditions du compte** : non lues par le projet. Le propriétaire les lit dans l'application ou
  sur le site de Meross et dit si elles tolèrent un client non officiel pour ses propres appareils ;
  tant qu'il ne l'a pas dit par écrit, cette page et l'application disent « à vérifier ». La
  bibliothèque n'accepte aucune condition au nom du foyer (champ `agree` laissé à 0 à la connexion).
- **Appelé** (une collecte par nuit, au plus `MAX_CALLS_MEROSS` = 30 appels, 8 pour trois prises) :
  une connexion, la liste des appareils, puis, par prise en ligne, ses capacités et son historique
  par jour ; une déconnexion à la fin, même sur erreur (trop de connexions sans déconnexion peuvent
  suspendre le compte un temps, code 1301). Aucune commande n'est envoyée aux prises (lecture seule),
  rien dans le relevé horaire, pas de puissance instantanée (décision D109).
- **Envoyé à Meross** : l'e-mail, le mot de passe haché, un code de pays et le système de la machine
  de GitHub qui collecte ; aucune donnée du projet.
- **Gardé** : dans `data/meross.enc.json`, **chiffré** : par prise, un pseudonyme (`m0`, `m1`…), une
  empreinte salée de son identifiant (jamais l'identifiant), son nom tel que saisi dans l'application
  Meross et des **Wh par jour terminé**, jamais réécrits.
- **Secret** : `MEROSS_EMAIL` et `MEROSS_PASSWORD` dans les secrets GitHub ; un compte sans double
  authentification (décision D106), donc un mot de passe propre à Meross. Ni eux, ni le jeton, ni un
  nom ou un identifiant de prise n'apparaissent dans les journaux publics (journaux de la
  bibliothèque coupés, masquage `redact`).
- **Minimisation et consentement** : comme pour Shelly ci-dessus. L'analyse IA reçoit les prises
  sous pseudonyme et, une fois par mois, les chiffres de l'électroménager avec le seul type de
  l'appareil (« lave-linge »), jamais son nom (#721, section 3).

### Home Assistant : ce qui est importé, ce qui est gardé, où

- **Appelé** : rien par le collecteur. Le foyer exporte lui-même, sur son réseau local (API REST
  `/api/history/period`, panneau « Historique » en CSV, ou statistiques long terme du
  [recorder](https://www.home-assistant.io/integrations/recorder/)), puis lance
  `python -m collector import-ha` sur son ordinateur ([import-ha.md](import-ha.md)). GitHub n'atteint
  jamais Home Assistant (aucun port ouvert, aucun jeton HA dans les secrets).
- **Gardé** : dans `data/ha.enc.json`, **chiffré** : par capteur, un pseudonyme (`h0`…), l'identifiant
  d'entité, le nom affiché, le type reconnu, l'unité, et **un agrégat par jour local** (durée ouverte
  et nombre d'ouvertures ; kWh ; min / max / moyenne). Les horodatages des états, les attributs et
  les autres entités de l'export ne sont **pas** gardés ([schéma](import-ha.schema.json)).
- **Fichier d'export** : en clair, il contient l'historique détaillé. À **ne pas commiter** et à
  supprimer après l'import (rappelé par [import-ha.md](import-ha.md)). Le collecteur n'en affiche
  que des comptes et des positions, jamais un nom ni une valeur.
- **Minimisation** : capteurs d'ouverture des chambres soumis à la règle des chambres (détail
  masqué, S-13.5) ; comparaison avec le radiateur au jour, pas à l'heure ; rien n'est envoyé à l'IA.
  N'exporter que les entités utiles (`filter_entity_id`) : un capteur de présence ou une serrure n'a
  rien à faire dans l'import.
- **Consentement** : un capteur d'ouverture ou de présence décrit les allées et venues ; informer le
  foyer de ce qui est importé, comme pour le relevé horaire (section 3).

### Suites de l'audit des données (#214 à #219, #224)

L'audit ([audit-donnees.md](audit-donnees.md)) propose de garder des champs déjà reçus des mêmes
services ; aucun nouveau service n'est appelé. Chacune de ces issues, quand elle ajoute un champ,
**met à jour cette page** (ligne du service, ce qui est gardé) dans la même PR. État au 9 novembre 2026 :
toutes ouvertes.

| Issue | Service | Champ ajouté | Point d'attention (minimisation) |
|---|---|---|---|
| #214 (S-1.20) | Intuis | `reachable`, `connection_status`, `last_seen` | heures hors ligne par pièce, pas de suivi plus fin |
| #215 (S-1.21) | Netatmo | batterie et radio des modules | technique, sans lien avec les habitudes |
| #216 (S-1.22) | Intuis, Netatmo | firmware, `setup_date` | technique |
| #217 (S-1.23) | Intuis | température et consigne **horaires** des pièces | révèle les horaires de présence : chambres regroupées, chiffré |
| #218 (S-13.8) | Intuis | heures d'anticipation et d'abaissement | heures par pièce et par jour, comme S-13.5 |
| #219 (S-1.25) | Enedis (Conso API) | heure du pic de puissance | une heure par jour, chiffrée |
| #224 (S-1.26) | Intuis | énergie et température au pas 30 min, 4 ans | la plus révélatrice : relire l'analyse d'impact (S-13.5) avant de l'activer |

## 3. Vie privée des membres du foyer (RGPD)

- Le RGPD ne s'applique pas, en principe, aux traitements faits par une personne **pour un usage
  strictement personnel ou domestique** (article 2.2.c, « exemption domestique »). Ce projet s'inscrit
  dans ce cadre tant qu'il reste à l'usage du foyer. **À vérifier** si l'usage change (logement loué,
  données d'un tiers, diffusion des chiffres).
- Même sans obligation, la consommation et les mesures par pièce révèlent des habitudes : heures de
  coucher, présence, chambre occupée. Le projet en tient compte :
  - **vue foyer** (S-12.2) : les chambres sont regroupées en « Chambres » sur tous les écrans
    (consommation, profils horaires, températures, CO₂ de la station) ; le détail s'affiche seulement
    sur un geste volontaire (⚙ Affichage), jusqu'au verrouillage suivant ;
  - **verrouillage** après inactivité et clé mémorisée 30 jours au plus (S-8.11) ;
  - **fenêtres ouvertes, boost, modes de consigne** (S-13.5) : seulement des heures **par pièce et
    par jour**, chiffrées ; les relevés horaires, chiffrés eux aussi, expirent après 3 jours et ne
    sont jamais commités ; la **présence** n'est pas lue, sauf option `ROOM_STATE_PRESENCE`
    (heures par jour, avec l'accord du foyer) ; chambres regroupées comme ailleurs ; rien n'est
    envoyé à l'IA. Analyse d'impact courte (finalité, durée, qui voit quoi) :
    [api-notes.md](api-notes.md#données-doccupation--analyse-dimpact-courte-s-135) ;
  - **station : pression et bruit** (S-11.4, #220) : la pression du module principal est gardée par
    jour (moyenne, minimum, maximum, tendance), sans enjeu de vie privée ; le **bruit** du séjour
    révèle l'occupation (soirées, télévision) : il n'est lu qu'avec la variable de dépôt
    `STATION_NOISE` = `true` (accord du foyer), réduit aussitôt en **heures bruyantes par jour**
    (au-dessus de 55 dB en moyenne horaire), jamais l'heure ; chiffré ; rien n'est envoyé à l'IA ;
  - **IA** : seuls les totaux du mois et au plus cinq jours inhabituels partent chez Anthropic, et, la nuit qui suit un jour inhabituel, les faits de ce jour-là (au plus huit par mois), et
    une fois par mois, les chiffres de l'électroménager (jours de fonctionnement, kWh et coût du lave-linge et du sèche-linge, tendance du réfrigérateur), l'appareil désigné par son type (#721), et
    une fois par hiver (d’octobre à avril) et par année, les totaux du bilan (pièces, chauffe-eau, prises, compteur Linky, degrés-jours, comparaison à la même période un an avant, coût, pistes d'économie, #722), et
    une fois par mois, les faits des questions toutes faites (coût, froid, pièce, chauffe-eau, autres usages, premier geste, #727), une fois par semaine, les totaux des sept derniers jours et ce que « Le mot de la semaine » demande pour les comprendre (kWh par pièce, température de chaque jour, les jours d’absence du logement sur ces deux semaines, jours inhabituels, un jour en détail, prises et compteur, #793), une fois par mois de chauffe, les pistes de réglage (consigne, température et kWh de chaque pièce la nuit et en journée, nombre de jours d’absence, #792), à chaque changement de tarif, les totaux des douze derniers mois d’avant le changement, avec l’ancien et le nouveau tarif (jour du changement, offre, puissance souscrite et maximale relevée, coût, kWh en heures creuses, chauffe-eau, appareils à recaler ; jamais l’heure des plages) (#794), et,
    avec ces comparaisons, la date d'arrêt d'un radiateur arrêté volontairement, jamais le motif ni le texte saisi (#1030)
    (#720), les pièces, capteurs et prises sous
    pseudonyme (« Pièce A », « Capteur B », S-5.7, `collector/insights.py` `pseudonyms()` ; « prise 1 », #717), jamais
    leurs noms ; la correspondance reste dans les données chiffrées et l'application montre
    exactement ce qui a été envoyé (#365).
  - **notifications sur le téléphone** (#800, facultatif) : l'abonnement de chaque appareil (son
    adresse chez le service de push de son navigateur, ses clés, les alertes choisies, sa plage calme, la clé qui
    signe ses messages) est scellé dans le navigateur et gardé en secret du dépôt
    (`PUSH_SUBSCRIPTION_1` à `_6`), illisible ensuite ; le texte d'une notification ne porte **ni
    valeur ni nom** (un titre, une phrase fixe, l'écran à ouvrir ; la date pour un jour inhabituel) ;
    le service de push ne peut pas le lire et n'en voit que l'heure et la taille, la même pour toutes
    les alertes ; « Désactiver » résilie l'abonnement et retire le secret
    ([étude](etudes/web-push.md)) ;
- Informez les membres du foyer de ce qui est archivé et de qui peut le lire (toute personne qui
  connaît la phrase de passe).

## 4. Accord Enedis et données Linky

- L'accès aux données Linky passe par l'**accord du titulaire du contrat**, donné dans son espace
  Enedis au profit de Conso API. Il est **révocable** à tout moment depuis la page
  [partage des données avec des tiers](https://mon-compte-particulier.enedis.fr/partage-donnees-tiers)
  de l'espace Enedis.
- Le jeton remis par Conso API est un secret GitHub ; seule une empreinte courte (chiffrée) est gardée
  pour suivre son expiration.
- La courbe de charge (demi-heures) n'est disponible que si le titulaire l'a activée chez Enedis ; elle
  est la donnée la plus révélatrice des habitudes du foyer et reste chiffrée comme le reste.

### Localisation de la maison (#204, #356)

- **Donnée** : la localisation saisie par le propriétaire (commune ou coordonnées, à la précision qu'il
  choisit : environ 10 km, 1 km ou 100 m) et, pour chaque toit, l'orientation, la pente, la puissance
  posable et les pertes. C'est la donnée la plus identifiante du projet : elle désigne le foyer.
- **Où elle est gardée** : uniquement dans le **secret** GitHub `HOME_LOCATION_JSON` (chiffré dans le
  navigateur, illisible ensuite, même par l'appli) et dans `solar.enc.json`, chiffré avec la phrase de
  passe. Jamais dans une variable de dépôt en clair, une adresse, un journal de collecte, un export, le
  rapport anonymisé ni les faits envoyés à l'IA ; sur l'appareil, le brouillon reste en mémoire.
- **Minimisation** : PVGIS reçoit les coordonnées **arrondies à environ 1 km** (0,01°), quelle que
  soit la précision gardée, avec l'orientation et la pente ; la production change peu sur cette
  distance. Le collecteur enregistre les coordonnées auprès du masquage des journaux (`redact`) avant
  tout appel, et ses erreurs ne citent que le code HTTP (leçon de #261). Aucune carte ni tuile n'est
  chargée : la saisie se fait par les nombres.
- **Effacement** : supprimer le secret dans GitHub (Settings → Secrets) ; le profil chiffré reste
  jusqu'à la suppression de `solar.enc.json`.

## 5. Licences des données ouvertes et attribution

- **Open-Meteo** : données sous CC BY 4.0, qui demande de citer la source. Open-Meteo est cité (avec
  un lien) dans le README, comme source de la météo dans l'écran Paramètres, et avec sa licence dans
  la page « Cadre juridique » de l'application.
- **CRE / data.gouv.fr** : jeux de données publics ; la source est citée dans le README et l'écran
  Paramètres. Licence à confirmer sur la fiche du jeu à chaque revue.
- **api-couleur-tempo.fr** : service gratuit, source citée dans le README.
- **PVGIS** : source citée dans le simulateur « Panneaux solaires » (« PVGIS © Union européenne ») et
  dans la page « Cadre juridique » de l'application.
- Le code de ce dépôt ne déclare pas encore de licence : sans licence, la réutilisation du code par
  d'autres n'est pas autorisée par défaut.

## 6. Ce que le projet s'interdit

- Revendre, publier ou partager les données d'un foyer.
- Embarquer dans le dépôt des identifiants d'application ou de compte.
- Contourner une limite technique (quota, blocage) : un blocage arrête la collecte de la source,
  qui reprend la nuit suivante.
- Proposer le collecteur comme service hébergé pour d'autres foyers.

## Sources (lues le 9 novembre 2026)

- Shelly : [Cloud Control API](https://shelly-api-docs.shelly.cloud/cloud-control-api/),
  [communication v2](https://shelly-api-docs.shelly.cloud/cloud-control-api/communication-v2),
  [conditions de l'Integrator API](https://shelly-api-docs.shelly.cloud/integrator-api/terms-and-conditions)
  (offre distincte, pour comparaison), [EU Data Act chez Shelly](https://www.shelly.com/fr/blogs/documentation/eu-data-act).
- Home Assistant : [authentification et jetons longue durée](https://www.home-assistant.io/docs/authentication/),
  [recorder (durée de conservation, statistiques)](https://www.home-assistant.io/integrations/recorder/),
  [licence Apache 2.0](https://github.com/home-assistant/core/blob/dev/LICENSE.md).
- RGPD, exemption domestique : [règlement (UE) 2016/679, article 2.2.c](https://eur-lex.europa.eu/eli/reg/2016/679/oj).
