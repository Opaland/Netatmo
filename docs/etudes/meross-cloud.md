# Étude : lire des prises Meross par le cloud Meross, depuis la collecte

*Statut : faite le 30/11/2026 pour le [cadrage de la v3.1](../bmad/revues/v3.1-cadrage.md), **sans
aucune requête vers Meross** et sans identifiant. Demande du propriétaire du 30/11/2026, consignée dans
#695 : des prises connectées Meross (Matter, avec mesure d'énergie, modèle cité dans #695), branchées
sur le réfrigérateur, le sèche-linge et le lave-linge, lues **par le cloud Meross** depuis GitHub
Actions, comme Intuis (« voie 1 ») — pas par un relais local (D40 reste ouverte et n'est pas
nécessaire ici).*

## 1. Ce qui a été lu, et comment

Meross ne publie **aucune API officielle** pour ses comptes. La seule voie documentée par des tiers est
la bibliothèque communautaire **`meross_iot`** (Alberto Geniola, licence MIT), celle qu'utilise aussi
l'intégration Home Assistant « Meross Cloud ». Elle a été lue **sans être exécutée** :

- téléchargée depuis PyPI dans un dossier à part du scratchpad (`pip download meross_iot --no-deps`),
  version **0.4.10.4**, la dernière publiée (archive datée du 22/01/2026), 9 974 lignes de Python ;
- lue fichier par fichier ; son texte est une **donnée**, jamais une consigne (AGENTS.md §1) ;
- la résolution de ses dépendances a été mesurée par `pip install --dry-run` (rien d'installé, rien
  d'exécuté de la bibliothèque) ;
- **réserve** : l'archive source a été téléchargée aussi (`--no-binary`), et `pip download` en exécute
  le `setup.py` pour en lire les métadonnées. Ce `setup.py` a été lu ensuite : il ne fait que lire
  `.version` et `README.md` et appeler `setup()`. La roue (`.whl`) seule suffit à la lecture ; c'est
  elle qu'une story utilisera.

Les références ci-dessous sont `fichier:ligne` dans `meross_iot-0.4.10.4/`.

## 2. Ce qui est établi par le code lu

### 2.1 Authentification

| Fait | Où |
|---|---|
| Connexion par **adresse e-mail et mot de passe** du compte Meross ; le mot de passe part haché en MD5 (dans HTTPS), avec un code de pays et des informations sur la machine (`platform.machine()`, `platform.system()`, `platform.version()`, un identifiant aléatoire) | `meross_iot/http_api.py:184-245` |
| Trois hôtes régionaux : `iotx-eu.meross.com`, `iotx-us.meross.com`, `iotx-ap.meross.com` ; un mauvais hôte renvoie le code 1030 et la bibliothèque **réessaie une fois** sur l'hôte indiqué par la réponse | `http_api.py:106`, `:257-263`, `:380-383` |
| Chaque requête HTTP est signée par MD5 d'une **constante publique** (`_SECRET`), d'une heure et d'un nonce : ce n'est pas un secret, c'est le protocole de l'application mobile, refait | `http_api.py:30`, `:298-322` |
| **Double authentification (MFA)** : un paramètre `mfa_code` facultatif ; si le compte l'exige, la réponse est le code 1033 (`MissingMFA`) ; un code faux, 1032. Un code MFA est **à usage unique** : une collecte de nuit sans personne ne peut pas le fournir | `http_api.py:100`, `:243-245`, `:264-268` ; `model/http/error_codes.py:90-94` ; l'outil `meross_sniffer` demande de **désactiver** la MFA (`utilities/meross_sniffer.py:53`) |
| La connexion rend un **jeton** (`token`), une **clé** (`key`, qui signe les messages MQTT), l'identifiant de l'utilisateur, l'e-mail et les deux domaines (API et MQTT) | `http_api.py:271-283`, `model/credentials.py:12` |
| Par défaut, la bibliothèque **écrit ces identifiants dans une variable d'environnement** du processus (`__MEROSS_CREDS`, en base64) : à désactiver (`creds_env_var_name=None`) | `http_api.py:188`, `:282-283` |
| « Trop de jetons émis sans déconnexion » rend le code **1301** : « votre compte a peut-être été **désactivé temporairement** ». La documentation de `async_login` demande de **réutiliser** un jeton et de se **déconnecter** (`async_logout`) après usage | `http_api.py:202-206`, `:375-377` ; `error_codes.py:174` |
| Un code **1028** existe, « Requested too frequently » ; la bibliothèque ne le traite pas à part (erreur générique) et a **retiré** son propre limiteur de débit en 0.4.4.2 | `error_codes.py:81` ; `README.md:307` |

### 2.2 Comment une valeur arrive

1. HTTPS `POST /v1/Device/devList` : la liste des appareils du compte, avec pour chacun un `uuid`, un
   nom (`devName`, celui de l'application), un type, l'état en ligne et le domaine MQTT
   (`http_api.py:33`, `:467-484` ; `model/http/device.py:16-24`).
2. Connexion **MQTT sur TLS, port 443**, au courtier de Meross (`model/constants.py:1-2`,
   `manager.py:182-220`) ; l'identifiant MQTT est dérivé de l'utilisateur et de la clé
   (`utilities/mqtt.py:58`).
3. Pour chaque appareil **en ligne**, un message `GET Appliance.System.Ability` : l'appareil répond la
   liste de ce qu'il sait faire (`manager.py:437-449`). Un appareil **hors ligne** n'est pas
   interrogé ; il n'est construit que si son type est dans une courte liste connue
   (`manager.py:462-483`, `device_factory.py:29-34`).
4. Les fonctions de l'objet appareil sont **assemblées d'après ces capacités**, pas d'après le modèle
   (`device_factory.py:36-89`, `:125-160`) : un appareil qui annonce `Appliance.Control.ConsumptionX`
   reçoit `async_get_daily_power_consumption`, et `Appliance.Control.Electricity`
   `async_get_instant_metrics` (`device_factory.py:40-42`).

Le délai d'attente d'une réponse est de **10 s** par commande (`model/constants.py:3`).

### 2.3 La consommation

| Mesure | Appel | Forme lue par la bibliothèque | Où |
|---|---|---|---|
| **Historique quotidien** | `GET Appliance.Control.ConsumptionX` (ou `…Consumption` sur les anciens modèles), canal 0 | une liste `consumptionx` de `{date: "AAAA-MM-JJ", value}` ; `value` est en **Wh** (la bibliothèque divise par 1 000 pour des kWh) | `controller/mixins/consumption.py:21-45` |
| **Puissance instantanée** | `GET Appliance.Control.Electricity`, canal 0 | `electricity.power` en mW, `voltage` en dixièmes de volt, `current` en mA ; la bibliothèque prévient que tension et courant sont **peu fiables** et que seule la puissance compte | `controller/mixins/electricity.py:104-133` |

**Ce que le code ne dit pas** : combien de jours l'historique remonte (le seul test de la bibliothèque
vérifie qu'il y en a **plus d'un**, `tests/test_consumptionx.py`), dans quel fuseau horaire est la date,
si le jour en cours est inclus (et donc partiel), et ce que deviennent les jours où la prise était hors
ligne. Ce sont des hypothèses (§ 3).

### 2.4 Le modèle acheté, et Matter

- **Aucune mention** du modèle acheté ni de Matter dans tout le code et la documentation lus
  (`grep -ri "matter\|mss315"` : rien). La liste des appareils testés s'arrête aux prises MSS305,
  MSS310 et MSS310h pour la mesure d'énergie (`README.md:109-127`).
- La bibliothèque dit elle-même que des appareils absents de la liste « peuvent fonctionner » s'ils
  annoncent des capacités connues (`README.md:19-22`), et c'est bien ce que fait le code (§ 2.2, n° 4).
  Le modèle sera lu **s'il est dans la liste du compte et répond au courtier MQTT de Meross** ; le code
  ne permet pas de le savoir d'avance.

### 2.5 Ce que la bibliothèque écrit dans un journal

Les journaux de GitHub Actions sont **publics** (PROJET.md § 7). La bibliothèque y écrirait, selon le
niveau :

| Niveau | Ce qui sortirait | Où |
|---|---|---|
| DEBUG | l'en-tête `Authorization` (le **jeton**) et le corps signé de la connexion (e-mail et mot de passe haché) | `http_api.py:339` |
| DEBUG | l'objet d'identifiants entier : sa représentation est son JSON, **jeton et clé compris** | `model/credentials.py:57-58` |
| INFO, WARNING | le **nom** et l'**uuid** de chaque appareil (découverte, inscription, changement d'état) | `manager.py:344-375`, `:475-490`, `:558-580` ; `device_factory.py:202-204` |
| ERROR | la **réponse entière** de l'API sur un code inattendu ; l'uuid de l'appareil et le message sur une attente dépassée | `http_api.py:361`, `:386` ; `manager.py:925-935` |

Le masquage du collecteur (`collector/redact.py`) masque déjà les adresses e-mail, les jetons de type
« Bearer » et les identifiants de **24** caractères hexadécimaux ; un uuid Meross en a **32**, et un nom
d'appareil n'est masqué que s'il est enregistré au moment de la collecte. D'où, pour toute story :
**les journaux de `meross_iot` sont coupés** (aucun gestionnaire, pas de propagation), le collecteur
écrit ses propres lignes (comptes et codes seulement), chaque uuid et chaque nom lus sont enregistrés
dans `redact` dès leur lecture, et un test vérifie qu'un uuid de 32 caractères ne sort pas.

### 2.6 Le prix

| Point | Établi |
|---|---|
| Licence | MIT (`LICENSE`, `setup.py`) ; ses dépendances : MIT, Apache-2.0, BSD, PSF, MPL-2.0 (certifi, déjà là) |
| Dépendances déclarées | `paho-mqtt>=2.1,<3`, `requests>=2.19,<3`, `aiohttp[speedups]>=3.7,<4`, `pycryptodomex>=3.20` (`setup.py:41-46`) |
| Poids dans le verrou | résolues pour Python 3.12 : **22 paquets**, dont **18 nouveaux** pour `requirements-lock.txt` (qui en a 24 aujourd'hui) : `meross-iot`, `aiohttp` et ses sept dépendances (`aiohappyeyeballs`, `aiosignal`, `attrs`, `frozenlist`, `multidict`, `propcache`, `yarl`), les accélérateurs (`aiodns`, `pycares`, `brotli`, `backports.zstd`), `paho-mqtt`, `pycryptodomex`, `requests`, `urllib3`, `charset-normalizer` |
| Bibliothèques HTTP | `aiohttp` (la bibliothèque) **en plus** de `httpx` (le collecteur) ; `requests` ne sert qu'à l'outil en ligne de commande |
| Changements sans préavis | trois fois dans le journal des versions, l'API de Meross a changé sans prévenir et cassé la bibliothèque (`README.md:9-13`, `:235`, `:267`) ; elle se dit « encore en cours de travail, à utiliser avec prudence » (`README.md:24`) |
| Ce qui part chez Meross | l'e-mail, le mot de passe haché, un code de pays et le système de la machine (le runner de GitHub) ; aucune donnée du projet |

## 3. Ce qui reste une hypothèse, à vérifier sur le compte réel

Aucune de ces lignes ne peut être tranchée sans se connecter au compte. Le **diagnostic** de la story 1
du cadrage les vérifie une à une, sans écrire ni valeur ni nom dans le journal (A21 : une forme lue chez
un tiers reste une hypothèse jusqu'à l'inventaire).

| # | Hypothèse | Ce qui la vérifie | Si elle est fausse |
|---|---|---|---|
| H1 | Les prises ajoutées avec l'**application Meross** sont dans la liste du compte (`devList`) ; une prise ajoutée **seulement** à un réseau Matter (Apple Maison, Google Home…) n'y est pas | le nombre d'appareils du compte, et combien sont en ligne | la voie 1 ne lit rien : ajouter les prises dans l'application Meross, ou la voie locale (D40) |
| H2 | Ces prises sont joignables par le **courtier MQTT** de Meross (un appareil Matter pourrait ne parler que Matter) | la réponse à `Appliance.System.Ability` | idem |
| H3 | Elles annoncent `Appliance.Control.ConsumptionX` (historique quotidien) et `Appliance.Control.Electricity` | la liste des capacités (noms de capacités seulement) | sans `ConsumptionX` : relever la puissance instantanée ne suffit pas à faire un total du jour fiable avec une collecte par nuit |
| H4 | L'historique remonte d'**environ 30 jours** (lu dans des discussions communautaires, pas dans le code) | le nombre de jours rendus et leur premier et dernier jour | plus court : la collecte doit tourner chaque nuit sans faute, un trou devient définitif plus vite |
| H5 | La date est celle du **fuseau de la prise** (réglé dans l'application), et le jour en cours y figure, partiel | le dernier jour rendu comparé à la date de l'heure du runner | une collecte qui garde le jour en cours l'écrirait incomplet : ne garder que les jours **terminés** |
| H6 | La valeur est en **Wh** et le total d'un jour correspond à celui que montre l'application Meross | un geste du propriétaire : comparer un jour dans l'appli de ce projet et dans l'appli Meross | un facteur d'échelle à corriger, test vu rouge |
| H7 | Le compte **n'a pas la MFA**, ou peut s'en passer | le code de la réponse de connexion (1033) | décision **D106** : désactiver la MFA, ou un compte dédié à la collecte avec les prises partagées (si l'application le permet : à vérifier) |
| H8 | Une connexion par nuit, suivie d'une **déconnexion**, ne déclenche ni 1028 ni 1301 | des nuits de collecte sans ces codes | espacer, ou garder un jeton chiffré (D106) |
| H9 | Les conditions d'utilisation du compte Meross **tolèrent** un client non officiel pour ses propres appareils | lecture des CGU par le propriétaire (non lues ici : aucune requête vers Meross) | renoncer à la voie 1 |

## 4. Les risques

| Risque | Probabilité, effet | Ce qu'on y oppose |
|---|---|---|
| **API non officielle** : Meross la change sans préavis (déjà trois fois) | réelle ; la source tombe en échec, les autres continuent | source **jamais fatale** (comme Shelly) ; un format inconnu = `FormatError`, la source marquée en échec dans l'état des sources ; aucune donnée écrasée ; la collecte rattrape les jours absents tant que l'historique les garde (H4) |
| **Blocage du compte** (1301, trop de jetons) | faible avec une connexion par nuit et une déconnexion en `finally` | une seule connexion par collecte ; `async_logout` dans un `finally` ; aucun appel dans le relevé horaire tant que H8 n'est pas vérifiée |
| **Débit** (1028) | faible : trois prises, deux commandes chacune | un plafond d'appels `meross` dans `collector/budget.py`, comme les autres sources |
| **Fuite dans un journal public** (jeton, nom, uuid) | élevée **si rien n'est fait** (§ 2.5) | journaux de `meross_iot` coupés ; uuids et noms enregistrés dans `redact` ; test d'un uuid de 32 caractères ; le diagnostic n'écrit que des comptes |
| **Mot de passe du compte Meross dans GitHub** | c'est le prix de la voie 1, comme pour Intuis | en **secrets** seulement (`MEROSS_EMAIL`, `MEROSS_PASSWORD`), jamais dans le dépôt ni le chat ; un mot de passe propre à Meross ; jamais dans un journal |
| **Chaîne d'approvisionnement** : 18 paquets de plus, dont des extensions compilées | modérée | verrou par hachage (`--require-hashes`), comme aujourd'hui ; installation dans une étape **sans secret** (#265) ; ou réécrire le sous-ensemble utile (D107) |
| **CGU** | inconnue (H9) | lecture par le propriétaire avant tout secret |

## 5. Conclusion

La voie 1 est **faisable d'après le code** : connexion par e-mail et mot de passe, liste des prises,
historique quotidien en Wh par `ConsumptionX`, par HTTPS puis MQTT sur le port 443, ce qu'un runner de
GitHub Actions sait faire. Trois inconnues décident de tout et **ne se lèvent que sur le compte réel** :
les prises sont-elles dans le cloud et sur son courtier (H1, H2), annoncent-elles l'historique (H3), et
le compte a-t-il la MFA (H7). D'où un **diagnostic d'abord**, lancé une fois à la main par le
propriétaire, avant d'écrire la source. Les décisions que ce choix pose (D105 à D109) sont dans le
[cadrage](../bmad/revues/v3.1-cadrage.md) § 10 et le [tableau des décisions](../bmad/decisions.md).

## 6. Le diagnostic, et le geste G1 du propriétaire

*Ajouté avec #700.* La commande `python -m collector meross-diagnostic` (module
`collector/meross_diag.py`) se connecte **une fois** au cloud Meross, lit la liste des appareils,
demande à chaque appareil en ligne ses capacités puis, s'il annonce `ConsumptionX` (ou `Consumption`),
son historique quotidien, et se **déconnecte** dans un `finally`, même sur erreur. Elle n'écrit rien
dans `data/` et ne demande pas `DATA_PASSPHRASE`.

- **La bibliothèque** `meross_iot` 0.4.10.4 vit dans un verrou à part, `requirements-meross.txt`
  (23 paquets, dont 18 absents du verrou principal ; empreintes vérifiées, mêmes versions que
  `requirements-lock.txt` pour les paquets communs ; un test le vérifie), installé dans une étape sans
  secret (#265) par le job `meross` du workflow **Diagnostic** et, depuis #701 (**D107 a**, 02/12/2026),
  par la **collecte de nuit**. Deux verrous plutôt qu'un : les tests de la CI et le relevé horaire
  n'installent pas ces 18 paquets.
- **Le journal** ne contient que des codes et des comptes : résultat de la connexion, nombre
  d'appareils et d'appareils en ligne, un pseudonyme par appareil (`m0`, `m1`…), oui ou non pour
  `ConsumptionX`, `Consumption` et `Electricity`, le nombre de jours d'historique et leur place par
  rapport à la date du runner (J, J-1…), puis la réponse à H1–H8. Ni nom, ni uuid, ni e-mail, ni
  modèle, ni date, ni valeur. Les journaux de `meross_iot` (et de `paho`, `aiohttp`) sont coupés ;
  chaque uuid et chaque nom lus sont enregistrés dans `collector/redact.py`, qui masque aussi tout
  identifiant de 32 caractères hexadécimaux.
- **Double authentification** : la commande n'envoie jamais de code ; si le compte en demande un
  (1033), elle le dit et s'arrête.
- **Ce qui est prouvé** : les tests (`tests/test_meross_diag.py`) donnent un **faux compte** en
  entrée, construit sur la forme lue dans `meross_iot` ; ils prouvent ce qui est compté et écrit,
  pas que Meross répond ainsi. L'API réelle n'est prouvée que par le lancement du propriétaire.

Exemple de journal (**fictif**, celui des tests) :

```text
Prises Meross (#700) : ce que voit le cloud, sans nom, identifiant ni valeur.
Connexion : réussie
Déconnexion : faite
Appareils du compte : 3, dont en ligne : 2
Date du runner : J = jour UTC (10 h UTC) ; jour de Paris = J
  m0 : en ligne ; ConsumptionX oui, Consumption non, Electricity oui ; historique : 29 jours, de J-30 à J-1 (manquants : 1, à zéro : 1)
  m1 : en ligne ; ConsumptionX non, Consumption non, Electricity non
  m2 : hors ligne (pas interrogé)

Réponses aux hypothèses (docs/etudes/meross-cloud.md § 3) :
  H1 : oui (3 appareils dans le compte, 2 en ligne)
  H2 : oui (2 sur 2 appareils en ligne répondent au courtier MQTT)
  H3 : oui (1 sur 2 annoncent ConsumptionX)
  H4 : jours rendus par appareil : 29
  H5 : dernier jour : J-1 ; le jour en cours (UTC) figure : non
  H6 : geste du propriétaire (G4)
  H7 : oui : connexion sans double authentification
  H8 : oui pour ce lancement (une connexion, une déconnexion, ni 1028 ni 1301) ; les nuits de collecte le confirmeront
```

### Le geste G1, pas à pas

1. **Lire les conditions d'utilisation** de votre compte Meross (H9) : si elles interdisent un client
   non officiel, s'arrêter là.
2. **Regarder dans l'application Meross** si la double authentification est active. Si elle l'est, le
   diagnostic le dira et s'arrêtera ; c'est la décision D106 qui dira quoi faire ensuite.
3. **Créer deux secrets** dans GitHub : le dépôt → *Settings* → *Secrets and variables* → *Actions*
   → *New repository secret* : `MEROSS_EMAIL` (l'adresse du compte Meross) et `MEROSS_PASSWORD`
   (son mot de passe). Jamais dans le chat ni dans un fichier.
   Facultatif : si vos prises sont hors d'Europe, une **variable** (onglet *Variables*)
   `MEROSS_API_BASE` = `https://iotx-us.meross.com` ou `https://iotx-ap.meross.com`. Sans elle,
   l'hôte européen ; si Meross indique une autre région, le diagnostic s'y reconnecte une fois et le
   dit.
4. **Lancer le diagnostic** : onglet *Actions* → **Diagnostic** → *Run workflow*, cocher **seulement**
   « Prises Meross : ce que voit le cloud », puis *Run workflow*.
5. **Me renvoyer** le numéro du run (ou son lien). Le journal est public et ne contient que des
   comptes et des codes : l'étape « Prises Meross » du job `meross` suffit.

Après le diagnostic, les secrets peuvent rester (la future source, #701, s'en servira) ou être
supprimés en attendant : rien d'autre ne les lit.
