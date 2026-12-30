# Notes sur l'API Intuis / Muller Intuitiv

Ce que le collecteur sait de l'API, et d'où vient chaque information. **L'API n'est pas
documentée publiquement** : elle sert à l'application mobile et peut changer.

## Serveur et authentification

| Élément | Valeur |
|---|---|
| URL principale | `https://app.muller-intuitiv.net` |
| URL de secours | `https://app-prod.intuis-sas.com` (utilisée automatiquement si la première est injoignable à la connexion, sauf si `INTUIS_API_BASE` désigne un autre serveur) |
| Jeton | `POST /oauth2/token` (formulaire), `grant_type=password`, `user_prefix=muller`, `scope=read_muller write_muller` |
| Identifiants d'application | `client_id` / `client_secret` de l'application mobile, à fournir en secret (jamais dans le dépôt) |
| Durée du jeton | 1 h à 3 h selon les sources, rafraîchi automatiquement |

Le backend est exploité par Netatmo, mais il est **séparé** de l'API publique
dev.netatmo.com : les radiateurs Intuitiv n'apparaissent pas avec une application
créée sur dev.netatmo.com, ce qui explique aussi pourquoi l'intégration Netatmo
officielle de Home Assistant ne les voit pas.

## Points d'accès utilisés

| Point d'accès | Usage |
|---|---|
| `GET /api/homesdata` | Maison, pièces, modules (`NMG` = passerelle, `NMH` = radiateur, `NMW` = Aqua Manager / chauffe-eau) |
| `POST /api/gethomemeasure` (JSON) | Mesures de toutes les pièces en un appel. Corps : `home.id`, `home.rooms[] = {id, bridge, type}`, `scale`, `date_begin`, `date_end`, `app_identifier=app_muller` |
| `POST /api/getroommeasure` (formulaire) | Une pièce par appel. Repli si `gethomemeasure` renvoie des mesures vides (constaté avec certains identifiants d'application) |
| `POST /syncapi/v1/homestatus` | État courant des pièces et modules. Relevé chaque heure si le relevé horaire est activé (voir « Fenêtre ouverte ») ; `diagnose --status` en liste les noms de champs |

## Types de mesure

- `sum_energy_elec$0`, `$1`, `$2` : énergie en Wh par tarif (base / heures pleines / heures creuses ; la
  correspondance exacte de `$1`/`$2` varie selon les sources). **Le suffixe dépend du tarif saisi dans
  l'application**, et un type qui fonctionnait peut cesser de répondre après un changement de tarif.
  Le collecteur demande donc les trois en même temps et les additionne.
- `sum_energy_elec` (sans suffixe) : total, selon les comptes.
- `sum_energy_elec_heating` : **seul type qui répond pour les données les plus anciennes** (2022-2023 sur une installation réelle). `sum_energy_elec` sans suffixe couvre la période sans tarif (2024), les suffixes `$1`/`$2` la période avec tarifs (2025+). Le collecteur demande les trois familles et garde, par pièce et par jour, la plus grande valeur (jamais la somme).
- `sum_energy_elec_hot_water` existe aussi (vu dans l.application).
  Le collecteur ne les utilise pas pour l'instant : le chauffe-eau est rattaché à **sa propre pièce**
  dans l'application, et c'est la pièce qui porte la catégorie.
- Échelles : `30min`, `1hour`, `3hours`, `1day`, `1week`, `1month`. Au plus **1024 points par appel**.

Au premier lancement, le collecteur essaie plusieurs combinaisons (point d'accès × type) sur les
60 derniers jours et retient la première qui renvoie des valeurs (`python -m collector -v sync`
affiche la méthode retenue).

## Format des réponses

Mesures « optimisées » : `[{"beg_time": t0, "step_time": 86400, "value": [[v1, v2, v3], ...]}]`,
une colonne par type demandé ; ou forme simple `{"<timestamp>": [v, ...]}`. Les deux sont gérées
(`collector/model.py`).

## Comportements à connaître

- **Chauffe-eau (module `NMW`, Aqua Manager)** : la pièce qui le contient ne renvoie **aucune**
  consommation ; il faut l'interroger **au niveau du module** (liste `home.modules` de
  `gethomemeasure`). Constaté sur une installation réelle avec `python -m collector diagnose` :
  pièce = 0 jour de données, module = données en `$1` et `$2`. Les types `sum_energy_elec_heating`
  et `sum_energy_elec_hot_water` ne renvoient rien, ni par pièce ni par module.
- Les radiateurs `NMH` en fil pilote (`muller_type` FPN) remontent bien leur consommation au niveau
  de la pièce. Les modules `NMR` ne renvoient rien.

- **Les données arrivent en retard** (jusqu'à un jour). Chaque collecte re-télécharge les 35 derniers
  jours et remplace les valeurs. Un 0 remplace aussi une valeur archivée (#1150), sauf sur un jour estimé et
  sauf une nuit où une seule famille de types a été lue, une autre étant refusée : l'énergie peut être rangée
  sous une autre famille, la valeur archivée reste. Une valeur `null` n'est pas un 0 : elle est ignorée.
- **La consommation est mesurée par pièce**, pas par radiateur : plusieurs radiateurs d'une même pièce
  sont additionnés par le serveur.
- Les radiateurs **fil pilote** (`muller_type` FPN) peuvent ne remonter aucune consommation.
- **Profondeur d'historique** : aucune limite documentée. Le `backfill` remonte année par année jusqu'à
  deux années vides de suite (ou 2015).
- **Débit** : aucune limite publiée par Intuis (Netatmo documente 50 requêtes / 10 s et 500 / h pour son
  API publique). Le collecteur fait au plus un appel par seconde, respecte `Retry-After` (plafonné à
  120 s) et ralentit sur les réponses 429, 5xx et les erreurs réseau (délai d'attente, connexion
  coupée) : 5 tentatives par appel au plus, toutes comptées dans le plafond d'appels. Une collecte
  quotidienne coûte une poignée d'appels.

## Fenêtre ouverte (`open_window`, #162)

L'API Netatmo Energy expose `open_window` par pièce dans `homestatus` pour ses thermostats. Les
radiateurs Intuitiv détectent aussi une fenêtre ouverte (chute anormale de température), mais **rien
ne dit encore que le serveur Intuis renvoie ce champ**. **À vérifier sur un vrai compte** :
lancer **Actions → Diagnostic** (ou `python -m collector diagnose --status` en local). La sortie
liste seulement les **noms** des champs des objets `rooms` et `modules` de
`/syncapi/v1/homestatus` (triés, sans doublon, identifiants uniquement), jamais les valeurs, ids ni
noms de pièces, et indique si `open_window` (ou `window_open`, `open_window_detected`) est présent.

| Vérification | Résultat |
|---|---|
| Champs `rooms` de `homestatus` | `open_window`, `presence`, `anticipating`, `boost_status`, `therm_setpoint_mode`, `therm_setpoint_temperature`, `therm_setpoint_end_time`, `therm_measured_temperature`… (diagnostic réel, v1.4) |
| Champs `modules` de `homestatus` | `radiator_state`, `presence_sensor`, `offload`, `contactor_mode`… |
| `open_window` présent ? | **oui**, en instantané seulement |

### Un historique déjà servi ? (S-13.1, #172)

`python -m collector diagnose --probe-history` (ou **Actions → Diagnostic**, case « Chercher un
historique des fenêtres / boost ») essaie une vingtaine de types de mesure candidats sur les
7 derniers jours, échelle `1hour`, avec `gethomemeasure` (toutes les pièces) et `getroommeasure`
(première pièce) : `open_window`, `sum_open_window`, `window_open`, `boost`, `sum_boost`,
`boost_status`, `sum_boost_duration`, `presence`, `sum_presence`, `therm_setpoint_mode`,
`heating_power_request`, `sum_heating_power_request`, `sum_boiler_on`, `boileron`,
`radiator_state`, `sum_radiator_state`, `offload`, `sum_offload`, `anticipating`, et `temperature`
comme témoin (il répond). Les noms viennent des champs de `homestatus` et des types de l'API
Netatmo Energy publique (`heating_power_request`, `sum_boiler_on`, `boileron`) ; aucun n'est
documenté pour Intuis. La sortie ne donne, par type et par point d'accès, que « accepté, N points »
(points non nuls) ou « refusé (HTTP 400) » : ni valeur, ni identifiant, ni texte de l'erreur
(il peut recopier la requête). Une quarantaine d'appels.

| Type | `gethomemeasure` | `getroommeasure` |
|---|---|---|
| les 20 types candidats | acceptés, **0 point** sur 7 jours | acceptés, **0 point** sur 7 jours |
| `temperature` (témoin) | des points | des points |

Résultat du diagnostic réel du 9 novembre 2026 (#172, #162).

**Décision** (notée dans #162) : aucun historique n'est servi, donc le relevé horaire ci-dessous
(S-13.2) est la seule source ; il s'active avec la variable `ROOM_STATE_HOURLY`.

### Relevé horaire de `homestatus` (S-13.2 à S-13.6)

Sans historique servi par l'API, le workflow **« Relevé horaire des pièces »**
(`.github/workflows/releve-horaire.yml`, minute 23 de chaque heure) fait `python -m collector
snapshot` : jeton + **une** requête `homestatus` (l'identifiant de la maison est lu dans
`data/meta.enc.json`, donc pas de `homesdata`), soit 2 appels par heure, 48 par jour, plafonnés à
4 par relevé (`MAX_CALLS_INTUIS_HOURLY`). Il est **désactivé** tant que la variable de dépôt
`ROOM_STATE_HOURLY` ne vaut pas `true`.

- **Ce qui est gardé du relevé** : par pièce `open_window`, `boost_status`, `therm_setpoint_mode`,
  `heating_power_request` (s'il existe) ; par module `radiator_state`, `offload`, `contactor_mode`.
  Textes réduits à un identifiant court (sinon « autre »). Températures, noms, horaires de fin de
  consigne : jetés. `presence` : jamais lu sans l'option `ROOM_STATE_PRESENCE=true`.
- **Où** : le relevé est chiffré (AES-GCM, clé de `DATA_PASSPHRASE` et sel de `data/keyinfo.json`,
  comme `data/`) puis gardé **3 jours** comme artefact Actions `etat-pieces-<run>`. Aucun commit,
  permissions `contents: read`. Le cache Actions a été écarté : ses entrées sont immuables, ne se
  listent pas depuis un autre workflow et sont évincées sans préavis.
- **Agrégation** : la collecte nocturne (`actions: read`) télécharge les artefacts non expirés et
  ajoute à `roomstate.enc.json` les **jours locaux terminés** (le jour en cours attend la nuit
  suivante). Chaque heure locale n'est comptée qu'une fois (`seen`) : relire un artefact, deux
  relevés dans la même heure ou un relevé arrivé en retard ne faussent rien.
- **Prorata** : heures = relevés « oui » × heures du jour (23, 24 ou 25) ÷ relevés reçus `n`.
  La couverture (relevés reçus sur 7 jours) est dans l'état de la source `releve-horaire` et le
  résumé de la collecte ; les appels des relevés y figurent sous `intuis-horaire`.
- **Interprétation** (valeurs exactes à vérifier, gardées chiffrées dans `values` pour contrôle) :
  vrai, nombre > 0 ou texte autre que `off`, `disabled`, `idle`, `standby`, `stand_by`, `none`,
  `0`, `false`… = « oui ». Boost = `boost_status` actif ou mode `max` / `boost`. Les modes autres
  que `schedule` / `program` / `home` / `auto` vont dans `mode_h` (`away`, `hg`, `manual`, `off`).
  Chauffe = `radiator_state` actif d'un module de la pièce (ou `heating_power_request` > 0).

```jsonc
// roomstate.enc.json (chiffré, chargé à la demande par la vue Confort)
{"seen":  {"2025-01-15": 16777211},   // heures locales relevées (bit h = heure h)
 "rooms": {"<pièce>": {"2025-01-15": {"n": 22, "open_window_h": 2.2, "boost_h": 1.1,
                                      "heating_h": 7.6, "offload_h": 0.0,
                                      "mode_h": {"away": 12.0},          // hors programme
                                      "contactor_h": {"auto": 24.0},     // chauffe-eau
                                      "presence_h": 9.8}}},              // option seulement
 "values": {"radiator_state": ["heating", "idle"], "therm_setpoint_mode": ["away", "schedule"]}}
```

### Données d'occupation : analyse d'impact courte (S-13.5)

| Question | Réponse |
|---|---|
| Finalité | Expliquer la consommation et le confort (aération, boost, absences, délestage). Pas de surveillance des personnes. |
| Données | Heures par pièce et par jour de fenêtre ouverte, boost, chauffe, délestage, mode de consigne. **Présence** : non lue par défaut ; avec `ROOM_STATE_PRESENCE=true`, seulement des heures par jour. Jamais d'horodatage heure par heure dans le dépôt. |
| Durée | Relevés horaires : 3 jours (expiration des artefacts). Agrégats quotidiens : comme le reste de l'archive, jusqu'à suppression par le propriétaire. |
| Qui voit quoi | Dépôt public : fichiers chiffrés seulement ; artefacts chiffrés (téléchargeables par un compte GitHub connecté, illisibles sans la phrase de passe) ; journaux : des comptes, jamais une valeur ni un nom. Appli : les membres du foyer qui ont la phrase ; les chambres sont **regroupées** tant que personne ne demande leur détail (même geste que pour le CO₂ de la nuit). |
| IA | Seulement les **totaux du mois** d'heures de fenêtre ouverte et de boost, par pseudonyme (« Pièce A »), les chambres **regroupées en une ligne** « Chambres (regroupées) », et la couverture du relevé (S-5.10). Ni jour, ni heure, ni présence, ni mode de consigne. Ces nombres sont vérifiés dans le texte comme les autres. |
| Risque résiduel | Un agrégat « fenêtre ouverte / absence par jour » révèle des habitudes : il reste chiffré comme le reste, et l'option présence est à n'activer qu'avec l'accord du foyer. |

### Mode absent automatique et périodes d'absence (S-13.7, #210)

Les radiateurs Muller / Intuis passent d'eux-mêmes en **mode absent** quand leur détecteur ne voit
plus personne pendant un certain temps. Ce que l'appli en fait (`web/src/away.ts`) :

- **Valeurs retenues** : `therm_setpoint_mode` vaut `away` (absent) ou `hg` / `frost_guard`
  (hors-gel) ; les deux comptent comme absence (`ABSENCE_MODES`). `presence` n'est pas utilisé (il
  suppose l'accord du foyer, `ROOM_STATE_PRESENCE`). **À vérifier sur le compte réel** : les noms
  exacts observés sont gardés chiffrés dans `values.therm_setpoint_mode` de `roomstate.enc.json`
  (diagnostic `--qualite`) ; une autre valeur pour l'absence automatique s'ajoute à `ABSENCE_MODES`.
- **Délai de déclenchement** : environ **12 h** sans présence détectée d'après le propriétaire
  (`AUTO_AWAY_DELAY_H`), **non encore mesuré** : le relevé ne garde que des heures par jour, il ne
  peut pas le dater. L'appli le signale (« l'absence a sans doute commencé vers … ») et propose
  d'avancer le début d'autant ; la correction est chiffrée sur l'appareil, comme les autres.
- **Reconstitution à l'heure près** : heures d'absence du logement d'un jour = le minimum, sur les
  pièces à radiateur, des heures en mode absent / hors-gel. Des jours consécutifs forment une
  période (le premier jour est absent jusqu'à minuit, le dernier depuis minuit) : début = 24 − heures
  du premier jour, fin = heures du dernier. Une période de moins de 6 h n'est pas une absence ; une
  pièce seule en mode absent est une absence **de pièce**, listée à part (chambres regroupées).
- **Usage** : ces périodes sont la source prioritaire des absences (#119), la détection par la
  consommation reste le repli ; économie estimée = chauffage attendu par la signature à la même météo
  − chauffage mesuré, au prorata des heures d'absence. Les jours d'absence sont mis de côté dans
  « Mes plannings » et rappelés à côté des comparaisons d'hiver à hiver (Historique).
- **Minimisation (S-13.5)** : rien de plus n'est stocké (des heures par jour, déjà là) ; le calcul a
  lieu dans le navigateur ; jamais dans les journaux, les issues ni les faits envoyés à l'IA.

## Schémas de référence et changements de format (S-1.13)

`collector/schema.py` décrit, pour chaque réponse utilisée, les champs attendus et leur type :

| Source | Réponse | Champs vérifiés |
|---|---|---|
| Intuis | `/oauth2/token` | `access_token` |
| Intuis | `/api/homesdata` | `body.homes[].id`, `rooms[].id`, `modules[].id` (et `type`, `module_ids` s'ils sont là) |
| Intuis | `/api/gethomemeasure` | `body.home`, `rooms[].id`, `modules[].id`, `measures` (blocs `beg_time` + `value`, ou objet horodaté) |
| Intuis | `/api/getroommeasure` | `body` (blocs ou objet horodaté) |
| Intuis | `/syncapi/v1/homestatus` | `body.home` |
| Netatmo | `/oauth2/token` | `access_token`, `refresh_token` |
| Netatmo | `/api/getstationsdata` | `body.devices[]._id`, `modules[]._id` |
| Netatmo | `/api/getmeasure` | `body` (blocs ou objet horodaté) |
| Open-Meteo | `archive`, `forecast` | `daily.time`, `daily.temperature_2m_min/max/mean` |
| Shelly Cloud | `interface/device/list`, `device/all_status` | `isok` (et `data`, `errors` s'ils sont là) |
| Shelly Cloud | `v2/devices/api/get` | liste de `{id, online?, status?, settings?}` |
| Conso API | les trois points d'accès | voir ci-dessous |

Un champ absent ou d'un autre type lève `FormatError` : « *source* : format de réponse inattendu
(*point d'accès*), champ « *chemin* » absent ». Le message ne cite **jamais une valeur** (journal
public). Une liste vide reste « pas de données », pas un changement de format.

Conso API change de forme sans prévenir (2026) et le collecteur reconnaît plusieurs noms de champs
(`d`/`date`…, `v`/`value`/`valeur`…). Le contrôle y est donc différent : si la réponse contient des
objets « à plat » portant une date (des relevés) mais qu'aucun n'est reconnu, c'est un changement de
format, et le message liste les **noms** des champs vus (ex. `champs vus : jour, wh`). Aucun relevé :
pas de données.

**Reprise (#1132, #1133).** La consommation quotidienne reçue est enregistrée avant que la puissance
maximale soit demandée. Celle-ci reprend au plus ancien jour (3 ans au plus) qui a une consommation
mais pas de maximum, sinon comme la consommation (les 10 derniers jours) ; un jour pour lequel Enedis
ne donne jamais de maximum coûte au plus une requête par année d'historique à chaque collecte.

**Unité des relevés (#266).** Le contrat de Conso API est le Wh pour la consommation quotidienne et
le VA pour la puissance maximale. L'unité est lue dans la réponse (`unite` au format 2026, `unit` de
`reading_type` dans l'ancien) ; sinon on garde celle retenue précédemment ; à défaut, la première
fois seulement, une valeur décimale signale des kWh / kVA (Enedis donne des Wh / VA entiers), sinon
Wh / VA. Elle est conservée dans `linky.unit` et `linky.pmax_unit` : la taille des valeurs n'est
jamais utilisée, si bien qu'une semaine de logement vide (300 Wh par jour) n'est plus lue en kWh.

**Courbe de charge au format 2026 (#568) — forme à confirmer.** D'après le client de référence
`bokub/linky` 3.0.0 (type `APIResponse`, seule source à ce jour), la réponse donnerait le pas **une
seule fois**, en tête (`pas`), des points `{d, v}` sans pas, et pourrait porter plusieurs grandeurs
dans `grandeur[]` (`grandeurMetier`, `grandeurPhysique`, `unite`). **Que la réponse réelle ait cette
forme n'est pas encore vérifié** : l'inventaire du compte réel (Diagnostic, 9/11/2026) a seulement
compté **672 points pour 7 jours**, soit 96 par jour pour 48 demi-heures (un pas de 15 min, ou deux
grandeurs : à trancher). La collecte se garde des deux cas : elle lit le pas de la tête quand le point
n'en porte pas, ne garde **qu'une** grandeur (la consommation `CONS`, puis la puissance active `PA`,
puis une unité de puissance ou d'énergie, puis la première ; jamais une somme), convertit les kW et
lit des Wh comme une énergie par pas (`enedis.curve_choice`, `_curve_parts`), et dit dans le journal
les codes des grandeurs laissées. Si la réponse réelle avait l'une de ces formes, les demi-heures
déjà rangées seraient fausses (un pas de 15 min compté 30 min, ou deux grandeurs additionnées) :
la case « Inventaire » le dira (grandeurs, unités, pas, points par jour, grandeur gardée ;
`diagnose.curve_shape`, codes seulement).

Conséquences : Intuis en échec arrête la collecte (issue d'alerte, résumé « Collecte interrompue ») ;
une source facultative en échec est notée dans `meta.sources.<source>.format` (point d'accès et champ)
et dans la section « Format de réponse changé » du résumé de la collecte. Limite connue : `measures`
reste facultatif dans `gethomemeasure` (une pièce sans mesure peut l'omettre) ; un renommage de ce
seul champ ressemblerait donc à « pas de données ».

## Nombre d'appels par collecte (S-1.14)

Chaque requête HTTP passe par un compteur par source (`collector/budget.py`) : nombre d'appels et
durée cumulée des appels, affichés en fin de collecte et dans le résumé du job (« Appels API »).
Plafonds par collecte, réglables par variable de dépôt (transmise par `collect.yml`) :

| Source | Plafond | Variable |
|---|---|---|
| Intuis | 300 (3 000 lors d'une récupération de l'historique) | `MAX_CALLS_INTUIS` |
| Intuis, pièces au pas de 30 min (dans le plafond Intuis) | 50 (200 lors d'une récupération) | `MAX_CALLS_INTUIS_30MIN` |
| Netatmo | 400 (l'API publique autorise 500 / h) | `MAX_CALLS_NETATMO` |
| Linky (Conso API) | 200 | `MAX_CALLS_LINKY` |
| Open-Meteo | 20 | `MAX_CALLS_OPEN_METEO` |
| Shelly Cloud | 30 | `MAX_CALLS_SHELLY` |
| Meross (cloud) | 30 (une nuit à trois prises : 8) | `MAX_CALLS_MEROSS` |
| Anthropic (IA) | 8 (analyse du mois : 2 au plus ; explication du jour inhabituel de la veille, #720 : 2 au plus ; électroménager du mois, #721 : 2 au plus ; bilan de la saison ou de l'année, #722 : 2 au plus, un seul bilan par nuit ; questions du mois, #727 : 2 au plus, la nuit qui suit l'analyse, jamais la même ; vérification gratuite de la clé les nuits sans autre requête : 1, #716) | `MAX_CALLS_IA` |

Les nouvelles tentatives (429, 5xx) comptent. Plafond atteint : la source s'arrête proprement, ce qui
a été récupéré est enregistré, et la collecte se termine sans erreur (avertissement dans le journal).
Si c'était une récupération d'historique Intuis, `meta.backfill_pending` la relance la nuit suivante.

**Anthropic : plafonds au-delà de la collecte (#729, `collector/claude_budget.py`, dans le harnais
`collector/claude.py`).** Vérifiés avant chaque requête, après `MAX_CALLS_IA` : `IA_MAX_APPELS_JOUR`
(20 requêtes par jour UTC, essais en échec compris), `IA_BUDGET_MOIS_USD` (2 $ estimés par mois, d'après
les jetons et `PRICES_USD`), et un disjoncteur (plus de 10 requêtes en une heure, plus de 4 collectes
appelant Claude le même jour, une requête qui coûte plus de 5 fois la médiane des 50 dernières requêtes
payantes de la même fonction IA, à partir de 3 connues). Valeurs proposées, à confirmer (D112). Plafond atteint : la requête ne
part pas (`IABlocked`), la source `ia` passe en « budget atteint » ou « IA coupée », la collecte continue.
Le disjoncteur ne se réarme que par la variable `IA_REARMER` (une date au moins égale au jour de la
coupure, jamais deux fois la même). Le grand livre (`meta.ia_budget`, chiffré : requêtes, jetons et coût
par jour, par mois et par fonction ; 62 jours et 24 mois gardés) n'apparaît dans le journal public et
dans l'issue « 🛑 IA bloquée : budget ou rafale » que par des comptes, jamais par un montant.
Il est aussi écrit, chiffré comme `data/`, à chaque appel (`IA_LEDGER_FILE`) : si la nuit n'est pas enregistrée
(écriture ou envoi raté), `collect.yml` garde ce fichier dans un cache Actions et la collecte suivante repart de
la plus avancée des deux dépenses (#1185). « Changer la phrase de passe » reprend ce fichier dans les données avant de
les rechiffrer ; un fichier que la phrase n'ouvre plus est ignoré, avec un avertissement, une seule fois (#1190). Le texte, lui, est perdu et redemandé, dans les mêmes plafonds. La revue
par agents compte ses runs du mois (API Actions, `actions: read`, sans secret) et refuse au-delà de
`IA_MAX_REVUES_MOIS` (6).
Le rattrapage des jours manquants (case « rattrapage », #569, `docs/audit-donnees.md` § 10) passe après
la collecte, dans les mêmes plafonds : il s'arrête seul au plafond, garde ce qu'il a ajouté, et se relance
à la main.

Lors d'une récupération de l'historique, une période dont les températures sont refusées est notée
(`meta.temps_pending`) et redemandée seule à chaque collecte suivante, une requête par période,
jusqu'à une réponse (#1137). La collecte de nuit y note aussi les jours refusés d'une panne, une période
par panne : au-delà de 35 jours, ils ne seraient plus redemandés (#1150). Rien n'est redemandé tant que
les températures récentes sont refusées ; une période refusée 30 nuits alors que les récentes répondent
est abandonnée.

Une nuit redemande les 35 derniers jours (4 pour l'énergie horaire). Quand la collecte s'est arrêtée plus
longtemps, elle repart de la veille du dernier jour gardé, et d'un an au plus pour l'horaire : l'arrêt ne
laisse pas de trou. Pour l'horaire, les 4 derniers jours passent d'abord ; le retard est noté par périodes de
30 jours (`meta.hourly_pending`) et demandé à part, avec la même règle : refusée 30 nuits, une période est abandonnée.
La première collecte et la récupération complète font de même pour l'année entière (#1190) : 13 périodes, une
cinquantaine d'appels, et une seule refusée ne bloque plus les autres. Après deux refus dans la nuit, le reste attend
la suivante (un refus prend jusqu'à 5 appels et deux minutes et demie) ; la période refusée passe derrière les autres.

`meta.partial_means` (#1157) : `{"<pièce ou module de la station>": ["YYYY-MM-DD", …]}`, les jours dont la
moyenne de température a été lue avant la fin du jour et jamais relue depuis. Ce ne sont pas des moyennes
de 24 h : l'alerte froid les écarte, dans le collecteur comme dans l'application.

## Pièces au pas de 30 minutes (S-1.26)

Intuis sert `sum_energy_elec$1/$2`, `temperature` et `sp_temperature` par pièce au pas `30min`, avec au
moins 1 460 jours d'historique (inventaire du 9 novembre 2026, `docs/audit-donnees.md` § 6). Le
collecteur (`collector/room30.py`) les range dans le document `YYYY.room30` (chargé à la demande ; années
listées dans `meta.room30_years` ; [un fichier par mois](#un-fichier-par-mois-pour-les-relevés-fins-988)) :

```json
{"rooms": {"<pièce>": {"YYYY-MM-DD": [hp, hc, temp, consigne]}}}
```

- Chaque colonne couvre les 48 demi-heures du **jour local** (indice = 2 × heure + minute / 30, début de
  la demi-heure, comme `linky30`) : `null` (rien ce jour-là), un nombre (même valeur toute la journée :
  0 sans chauffe, consigne constante) ou une liste de 48 valeurs (`null` si absente).
- Énergie en Wh entiers (`$0`, base, comptée avec HP ; sur les périodes anciennes sans tarif, la plus
  grande des familles `sum_energy_elec`, `_heating`, `_hot_water`, en HP), températures en °C à 0,1.
  Une demi-heure mesurée dans un tarif vaut 0 dans l'autre.
- Heure d'été : le jour du printemps, 02:00 et 02:30 restent `null` ; à l'automne, les deux 02:00 (et
  02:30) sont fusionnés : énergie additionnée, températures moyennées.
- Fenêtres de 21 jours locaux entiers (1 008 points, sous les 1 024 d'un appel) : 2 appels par fenêtre
  (énergie, températures), 3 quand l'énergie est vide (essai des familles anciennes). Chaque nuit, les
  2 derniers jours (et les nuits manquées), puis l'historique du plus récent au plus ancien, avec un
  budget propre : 50 appels (200 lors d'une récupération complète), variable `MAX_CALLS_INTUIS_30MIN`,
  toujours 10 appels sous le plafond Intuis de la collecte. Pour une maison de 7 pièces, 4 ans ≈ 72
  fenêtres ≈ 150 appels, soit **3 nuits** (une seule avec `backfill`).
- Reprise par pièce dans `room30.enc.json` : `{"newest": "YYYY-MM-DD", "progress": {"<pièce>": {"to":
  plus ancien jour demandé, "empty": fenêtres vides consécutives, "done": bool}}}`. Une pièce est
  complète après 2 fenêtres vides de suite ou à 1 830 jours ; une nouvelle pièce est rattrapée seule.
  Une requête en échec n'est pas une fenêtre vide (#1131) : ce qui est reçu est enregistré, la
  progression ne bouge pas et la collecte des 30 min s'arrête jusqu'à la nuit suivante (pour les
  températures, seulement si l'archive en contient déjà : tous les comptes ne les servent pas).
- Taille : ≈ 1,5 à 1,8 Mo chiffrés par année pour 7 pièces ; au-delà de 4 Mo, avertissement dans le
  journal (compteurs seulement). Le journal et le résumé ne contiennent que des compteurs
  (« Pièces au pas 30 min : historique complet 5/7 pièces, depuis 2023-01 »).
- Application : profil horaire de l'Analyse (heures reconstituées depuis les demi-heures quand elles
  existent, journée type au pas de 30 min dès 28 jours mesurés), explications des pièces froides
  (chute rapide de température ≥ 1,5 °C en une heure sans baisse de consigne). Inclus dans la
  sauvegarde, avec `room30.enc.json`.

## Un fichier par mois pour les relevés fins (#988)

Les quatre documents fins (`YYYY.hourly`, `YYYY.room30`, `YYYY.linky30`, `YYYY.station_h`) étaient réécrits
en entier chaque nuit : un fichier chiffré à vecteur neuf ne se compresse pas dans Git. Ils s'écrivent
désormais mois par mois, et rien de ce qui existait n'est réécrit.

- **Lecture** : le fichier annuel `YYYY.<sorte>.enc.json` (gelé, s'il existe), puis les fichiers
  `YYYY-MM.<sorte>.enc.json` dans l'ordre ; à chaque clé datée, le mois l'emporte. Une règle par langage
  (`collector/storage.py`, `web/src/month-files.ts`), tenue par le vecteur
  `web/src/__fixtures__/month-files.json`.
- **Écriture** : un fichier mensuel a la forme du fichier annuel et ne contient que les entrées de son mois ;
  il n'est écrit que si elles diffèrent du fichier annuel, et plus tant qu'elles ne changent pas. Le fichier
  annuel n'est réécrit que pour ce qu'un mois ne peut pas dire : une clé retirée (`delete_room`) ou une
  valeur sans date de son année.
- **`meta`** : `month_files` (`{"hourly": ["2026-12", …], …}`) et `month_only_years` (`{"hourly": [2027]}` :
  années sans fichier annuel, que l'appli ne demande pas : hors ligne, un fichier absent ferait échouer le
  chargement). Les deux clés sont absentes tant qu'aucun fichier mensuel n'existe.
- La démonstration et les jeux d'essai restent en fichiers annuels (`Store(monthly=False)`).
- Une application d'avant cette version ne lit que les fichiers annuels : mesures fines arrêtées à l'écran,
  et fichiers mensuels absents de sa sauvegarde, tant qu'elle n'est pas rechargée.

## Station météo Netatmo (API publique)

Indépendante d'Intuis : `api.netatmo.com`, application créée sur dev.netatmo.com, scope
`read_station`, jeton de rafraîchissement renouvelé à chaque usage (`collector/station.py`). Le
nouveau jeton est écrit, chiffré, dans `data/netatmo-token.enc.json` dès la connexion, et l'étape
« Sauvegarde du jeton Netatmo renouvelé » de `collect.yml` le versionne même si la collecte échoue
ensuite (#262).

- `getstationsdata` : le module principal (`NAMain`, intérieur) puis ses modules radio, dans
  l'ordre renvoyé. Chacun reçoit une clé `m0`, `m1`, … **stable** (`m0` = module principal) : elle ne
  dépend pas de la place du module dans la liste (voir « Clés des modules » plus bas). Seuls
  `NAMain` et `NAModule4` (intérieurs) mesurent le CO₂ ; `NAModule1` est l'extérieur ; `NAModule2`
  (vent) et `NAModule3` (pluie) n'ont pas de température.
- `getmeasure` : au plus **1024 points par appel**. Débit documenté : 50 requêtes / 10 s et
  500 / h par utilisateur ; le collecteur espace ses appels d'au moins 0,5 s.
  - Échelle `1day`, types `min_temp,max_temp,temperature,humidity[,co2]` : séries quotidiennes.
  - Échelle `1hour`, types `temperature,humidity,co2` (`NAMain`, `NAModule4`) ou
    `temperature,humidity` (`NAModule1`), par tranches de 40 jours (960 points). Premier passage :
    les 365 derniers jours ; ensuite depuis la dernière heure gardée, au moins les 3 derniers jours.
    L'horodatage d'un point horaire (début ou milieu de l'heure, à vérifier) est rangé dans l'heure
    locale qui le contient.

### Documents produits

Tous chiffrés comme les autres (`data/*.enc.json`). Heures et jours en **heure locale de la
maison** (`meta.home.timezone`).

`station.enc.json` (chargé au démarrage de l'appli) :

```jsonc
{
  // Modules présents au dernier passage. Un module retiré n'y est plus, mais son historique
  // (daily, nightly, hours, health, station_h) reste sous sa clé.
  "modules": {"m0": {"name": "Salon", "type": "NAMain", "indoor": true}, ...},
  // Identifiant du module → clé. Jamais l'identifiant (adresse MAC) en clair : une empreinte
  // SHA-256 tronquée (16 hex) de "<salt>:<_id>", sel aléatoire tiré une fois.
  "module_keys": {"salt": "9f3c…", "keys": {"5d41402abc4b2a76": "m0", ...}},
  "daily":   {"m0": {"YYYY-MM-DD": [min °C, max °C, moyenne °C, humidité %, CO₂ ppm | null]}},
  // Nuit du jour D = D 22:00 → D+1 07:00 (7 h exclue), rangée sous D. Modules intérieurs seulement.
  "nightly": {"m2": {"YYYY-MM-DD": {"n": 9,             // heures de la nuit avec un CO₂ (9 = complète)
                                    "co2_max": 1640,    // ppm, maximum horaire de la nuit
                                    "h_co2_1000": 7,    // heures > 1000 ppm
                                    "h_co2_1400": 4,    // heures > 1400 ppm (seuil du récit S-11.1)
                                    "h_co2_1500": 3}}}, // heures > 1500 ppm
  // Heures du jour D (0 h → 23 h). « cold » seulement pour les modules intérieurs.
  "hours":   {"m0": {"YYYY-MM-DD": {"n": 24,      // heures avec un relevé
                                    "humid": 2,   // heures avec humidité > 65 %
                                    "cold": 5}}}  // heures avec température < 19 °C
}
```

#### Clés des modules

Les clés sont des chaînes opaques : l'appli, les exports et les pseudonymes (« Capteur A… ») ne
s'appuient que sur elles, et la correspondance pièce ↔ module enregistrée sur l'appareil
(`roomModuleMap`) les garde telles quelles. Même mécanisme (`KeyMap`, `collector/storage.py`) pour
les modules Intuis de `devices.enc.json` (`i0`…) et les prises Shelly (`p0`…).

- **Premier passage** (ou document sans `module_keys`) : les clés suivent l'ordre actuel de l'API,
  comme avant (`m0` = module principal). La table `ids` de la v1.5 (identifiant en clair → clé) est
  convertie en empreintes **une fois** puis supprimée : les clés ne changent pas.
- **Module ajouté** : il prend la première clé libre (`m4` après `m0`…`m3`), quelle que soit sa
  place dans la liste. Il est relevé depuis le premier jour connu du logement.
- **Module retiré** : les autres gardent leur clé ; la sienne n'est jamais réattribuée. S'il revient,
  il retrouve sa clé et son historique.
- Chaque module reprend ses relevés quotidiens depuis **son** dernier jour (moins 10 jours) : un
  module retiré ne ramène pas les autres en arrière.

Pression et bruit du module principal (S-11.4, #220), dans `station.enc.json` :

```jsonc
  // getmeasure 1day « pressure,min_pressure,max_pressure » du NAMain (pression ramenée au niveau de
  // la mer) ; tendance = moyenne du jour − moyenne de la veille (null sans la veille).
  "pressure": {"m0": {"YYYY-MM-DD": [moyenne hPa, min, max, tendance]}},
  // Seulement avec la variable de dépôt STATION_NOISE=true : getmeasure 1hour « noise » relu depuis
  // minuit (heure locale), un jour n'étant jamais remplacé par moins d'heures lues (#1134), réduit
  // aussitôt en heures dont la moyenne dépasse 55 dB (NOISY_ABOVE). Jamais l'heure.
  "noise":    {"m0": {"YYYY-MM-DD": {"n": 24, "loud": 3}}}
```

L'anémomètre (`NAModule2`) et le pluviomètre (`NAModule3`) ne reçoivent plus aucune demande de
température (trou G4 de l'audit) : une erreur sur ces modules n'arrête plus la station. Le vent de
la signature vient d'Open-Meteo (`weather.enc.json` : `"wind": {"YYYY-MM-DD": [moyenne km/h, rafale
max km/h]}`, `"rain": {"YYYY-MM-DD": mm}`, `"wind_source": "open-meteo"`), dans les mêmes appels que
les températures quand Open-Meteo les fournit, sinon dans deux appels à part (archive des jours
manquants une fois, puis les 10 derniers jours). Un refus HTTP 400 des variables de vent redemande
les températures seules.

**Module extérieur muet.** Un jour que le module extérieur de la station n'a pas envoyé (hors de portée,
pile vide) prend les températures d'Open-Meteo, dans les mêmes appels, et s'inscrit dans
`"outdoor_filled"` ; quand la station rend ce jour plus tard, sa mesure reprend la place.

**Prévision des jours à venir (#799).** L'appel `forecast` qui comble les derniers jours demande
`forecast_days: 8` au lieu de 1 : les températures annoncées pour les sept jours après celui de la
collecte sont rangées dans `weather.enc.json` (`"forecast": {"YYYY-MM-DD": [min, max, moyenne]}`,
`"forecast_made": "YYYY-MM-DD"`), remplacées en entier chaque nuit et jamais mêlées à `outdoor`
(degrés-jours, signature). Aucun appel de plus, mêmes coordonnées arrondies ; quand la station
Netatmo donne les températures passées, la prévision voyage avec l'appel du vent, et une température
passée qu'il renvoie n'est jamais écrite.

Document `YYYY.station_h` (chargé à la demande ; années listées dans `meta.station_hourly_years` ;
[un fichier par mois](#un-fichier-par-mois-pour-les-relevés-fins-988)) :

```jsonc
{"hourly": {"m0": {"YYYY-MM-DDTHH": [température °C (0,1), humidité % (entier), CO₂ ppm (entier) | null]}}}
```

Règles utiles à l'affichage :

- Les seuils sont **stricts** (`>` 1000 ppm, `>` 65 %, `<` 19 °C). Pour un autre seuil (S-11.3,
  « seuil réglable »), recalculer à partir des documents `station_h`.
- `n` dit si le jour ou la nuit est complet : la nuit en cours ou une panne donnent `n` < 9 (nuit)
  ou < 24 (jour). Une journée ou une nuit sans relevé est absente, pas à zéro.
- Changement d'heure : au printemps l'heure `02` n'existe pas (23 heures) ; à l'automne les deux
  relevés de `02` sont moyennés (24 clés au lieu de 25 heures).
- Le module extérieur a `null` en CO₂, ni `nightly` ni `cold`.
- Une cave est un module intérieur : elle a `cold` (presque toujours 24) ; c'est à l'appli de ne pas
  la compter comme pièce chauffée. Le point de rosée (S-11.2) se calcule à partir de la température
  et de l'humidité (horaires ou moyennes quotidiennes de `daily`).
- Les jours sont recalculés à chaque collecte sur la fenêtre téléchargée (plus la veille, pour la
  nuit à cheval) : une nuit incomplète le matin est complétée le lendemain.

### Piles et signal (S-1.21, #215)

Lus dans la réponse de `getstationsdata` déjà reçue chaque nuit (aucun appel en plus) :
`station.enc.json` gagne `"health": {"m1": {"YYYY-MM-DD": [batterie %, signal, répond 0/1]}}`, une
valeur par nuit. Batterie : `battery_percent` (modules radio ; `null` pour le module principal, sur
secteur). Signal : `rf_status` (modules radio, 90 = faible, 60 = excellent) ou `wifi_status` (module
principal, 86 = faible, 56 = bon) : plus bas = meilleur. « Répond » : 0 si `reachable` est faux ou si
`last_seen` (`last_status_store` pour le module principal) date de plus de **6 h**.
Seuil « pile faible » : **< 15 %**. Le journal public et l'état des sources disent « pile faible :
N module(s) », jamais le nom. Les versions `firmware` vont dans `devices.enc.json` (ci-dessous).

## État des appareils Intuis (v1.5 : #214, #216, #276, #278)

La collecte nocturne lit **une fois** `homestatus` (1 appel Intuis) après le relevé horaire ; le
relevé horaire (S-13.2) garde en plus, par liste blanche : `reachable`, `connection_status`
(modules), `anticipating`, `lowering` (pièces) et, pour la passerelle `NMG` (sans son id),
`uptime`, `wifi_strength`, `therm_setpoint_day_color_type`.

- `roomstate.enc.json` gagne par pièce et par jour `offline_h` (un module de la pièce injoignable),
  `anticipating_h`, `lowering_h` (même calcul au prorata que les autres heures).
- **Module injoignable** : `reachable` faux, `connection_status` parmi `disconnected`, `offline`,
  `unreachable`… (valeurs **à confirmer**), ou `last_seen` de plus de 6 h. Journal : « N module(s)
  injoignable(s) » ; issue facultative (variable `DEVICE_ALERT=true`) : types et dates seulement, une ligne
  par type et par premier jour.
- **Redémarrage de la passerelle** (coupure de courant probable) : l'heure de démarrage déduite
  (relevé − `uptime`) avance de plus de **15 min** entre deux relevés. La première observation
  enregistre le dernier démarrage connu (antérieur au suivi). Wi-Fi : `[min, moyenne, max, n]` par jour
  (échelle de la passerelle, à confirmer).
- **Couleur Tempo de la passerelle** : rangée par jour Tempo (6 h → 6 h). L'appli la compare à
  api-couleur-tempo.fr (vue Qualité) et ne comble un jour absent que si les deux sources concordent
  sur au moins 90 % d'au moins 7 jours (la correspondance des valeurs reste **à confirmer**).
- **Contrat vu par Intuis** (`homesdata`, sans appel en plus) : `tariff`, `tariff_option`,
  `price_type` des zones du planning sélectionné, `contract_power_unit` (et une puissance si un champ
  numérique la donne), dans la méta chiffrée `intuis_contract`. Paramètres → Contrat l'affiche et
  avertit s'il diffère du contrat partagé.

`devices.enc.json` (petit, chargé au démarrage) :

```jsonc
{
  // Empreintes salées des ids API (adresses MAC), jamais les ids : voir « Clés des modules ».
  // La table "ids" de la v1.5 (id en clair → clé) est convertie une fois puis supprimée.
  "module_keys": {"salt": "<hex>", "keys": {"<sha256(sel:id)[:16]>": "i0"}},
  "modules":  {"i0": {"type": "NMH", "room": "<id pièce>", "setup": "YYYY-MM-DD", "fw": "105"},
               "m1": {"type": "NAModule1", "fw": "50"}},      // modules de la station : clés de station.enc.json
  "reach":    {"i0": {"YYYY-MM-DD": 1}},                      // 1 répond, 0 injoignable (lecture nocturne)
  "firmware": {"i0": [["YYYY-MM-DD", "104", "105"]]},         // changements seulement, date de la collecte
  "gateway":  {"last": {"t": 1731130000, "boot": 1730000000},
               "boots": ["YYYY-MM-DDTHH:MM"],                 // démarrages, heure locale
               "wifi": {"YYYY-MM-DD": [min, moyenne, max, n]},
               "offline": ["YYYY-MM-DDTHH"]},                 // #280 : heures où TOUS les modules étaient injoignables
  "failures": {"YYYY-MM-DD": ["linky", "netatmo"]},           // #280 : sources en échec cette nuit-là (noms seulement)
  "tempo":    {"YYYY-MM-DD": "blue"}                          // couleur connue de la passerelle
}
```

**Journal des incidents (#280).** Une heure est « hors ligne » quand un relevé horaire (ou la lecture
de nuit) voit au moins un module avec son état de liaison et que **tous** sont injoignables : la maison
ne parle plus au nuage Intuis. L'appli (`web/src/incidents.ts`) recoupe : heures hors ligne suivies
d'un redémarrage de la passerelle (au plus une heure après) = **coupure de courant** ; sans redémarrage
= **coupure Internet** ; redémarrage seul = coupure de moins d'une heure. Durées à l'heure près
(un relevé par heure). S'y ajoutent les modules injoignables (`reach`, sauf les radiateurs arrêtés
volontairement, #346), les modules de la station muets et les piles faibles (`station.health`), et
les collectes en échec (`failures`). Au plus 2 000 heures et 400 nuits gardées.

## Linky : heure du pic et index par cadran (#219, #277)

- `linky.enc.json` gagne `pmax_at` : `{"YYYY-MM-DD": "HH:MM"}` (heure locale du maximum), quand
  l'horodatage de `puissance_conso_max_quotidienne` porte une heure (format **à confirmer** : le
  diagnostic « inventaire » compte les points datés à l'heure). `pmax` est inchangé.
- `index_consommation` (API Enedis v2 via Conso API) : un appel par nuit (les 10 derniers jours ;
  12 mois au premier passage). Format non documenté : chaque relevé daté est rangé sous les libellés
  rencontrés (calendrier, classe temporelle), par exemple `distributeur.hph`, ou `total`.
  `linky.index = {série: {"YYYY-MM-DD": Wh}}`, `index_status` = dernier statut HTTP (400 : série non
  servie, sans erreur de collecte). La vue Qualité compare chaque jour la somme des écarts d'index
  d'un calendrier à la consommation quotidienne (écart signalé au-delà de 2 %), un index daté D
  étant lu au début de D. Dates mal écrites archivées avant la 3.8.7 : `AAAA/MM/JJ` est réécrite en
  `AAAA-MM-JJ` (sans remplacer un jour déjà là), sans nouvelle demande. Toute autre écriture reste, ignorée,
  tant que chaque jour qu'elle peut désigner n'est pas dans la même série ; les 12 mois sont alors redemandés
  jusqu'à une réponse 200 ou 400, une seule fois (`index_year_asked`). Un jour plus ancien, ou absent de
  la réponse, n'est donc pas retrouvé.

## Prises Shelly (Shelly Cloud Control API, S-1.17)

Source facultative (`collector/shelly.py`). Secrets : `SHELLY_AUTH_KEY` (clé) et `SHELLY_SERVER`
(« server uri »), tous deux affichés dans l'application Shelly → *Paramètres utilisateur* →
*Clé d'autorisation cloud*. La clé change si le mot de passe Shelly change. Le collecteur
n'envoie la clé qu'à un hôte `*.shelly.cloud` (vérifié, comme dans l'écran Paramètres).

Vérifié le 9 novembre 2026 sur la [documentation officielle](https://shelly-api-docs.shelly.cloud/cloud-control-api/) :

| Point d'accès | Statut | Usage |
|---|---|---|
| `POST https://<serveur>/v2/devices/api/get?auth_key=<clé>` (JSON `{"ids": [1 à 10 ids], "select": ["status", "settings"]}`) | officiel (« v2.0-beta ») | État de 10 appareils au plus : liste de `{id, type, code, gen, online (0/1), status, settings}` |
| `POST https://<serveur>/interface/device/list` (formulaire `auth_key`) | **non documenté** (utilisé par la communauté, à vérifier) | Liste des appareils : `{"isok": true, "data": {"devices": {id: {name, type, gen, …}}}}` |
| `POST https://<serveur>/device/all_status` (formulaire `auth_key`) | **non documenté** (repli) | `{"isok": true, "data": {"devices_status": {id: {…}}}}` : sert seulement à connaître les ids |

- **Débit** : 1 requête par seconde (documenté) ; le collecteur espace ses appels de 1,1 s.
  Une collecte coûte 2 appels pour 10 prises au plus (plafond `MAX_CALLS_SHELLY`, 30 par défaut).
- **Pas d'historique** dans l'API officielle : `/statistics/relay/consumption`, cité sur le forum,
  n'est pas documenté et n'est pas utilisé. Le collecteur lit donc le **compteur cumulé** :
  Gen2+ `switch:N.aenergy.total` (Wh), Gen1 `meters[].total` (**watt-minutes**, divisé par 60) ou
  `emeters[].total` (Wh). L'horloge de l'appareil (`sys.unixtime`, Gen1 `unixtime`) date le relevé.
- **Énergie par jour** : différence entre deux relevés, répartie sur les jours locaux couverts au
  prorata du temps (une collecte nocturne : chaque jour reçoit une part de deux intervalles ; exact
  pour un réfrigérateur, approché pour un lave-linge). Compteur en baisse (redémarrage, coupure) :
  seule la nouvelle valeur compte, jours marqués estimés. Intervalle de plus de 30 h (prise hors
  ligne, collecte manquée) : jours marqués estimés ; au-delà de 45 jours, l'intervalle est ignoré.
- **Compteurs à pinces** (S-1.30, #279) : Shelly EM Gen3 / Pro EM rangent l'énergie dans
  `em1data:N.total_act_energy` (Wh, [doc EM1Data](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/EM1Data)),
  le Pro 3EM dans `emdata:N.total_act` ; l'énergie renvoyée au réseau (`*_ret_*`) est ignorée. Un
  appareil à **plusieurs canaux** donne **une série par canal** (`p2c0`, `p2c1`, nommées « Appareil ·
  canal N ») au lieu de leur somme ; un appareil à un canal garde sa clé `pN` (les prises existantes
  gardent leur historique). Paramètres → État des appareils permet de renommer un canal et de le
  marquer « arrivée générale » (contrôle) ou « chauffe-eau » (déjà compté par Intuis) : ces deux rôles
  restent hors de la décomposition des autres usages. Noms et rôles restent sur l'appareil.
- **Prise sans compteur** (puissance instantanée seulement) : gardée avec `usable: false` et signalée
  « non exploitable sans hub » dans l'état des sources. Les appareils sans mesure (capteurs) sont ignorés.
- Erreurs : HTTP 401/403 ou `isok: false` avec une erreur de clé → jeton refusé (issue « 🔑 Jeton à
  renouveler »). Les messages ne citent ni la clé, ni un id, ni un nom ; les URL (qui portent la clé
  pour `v2`) ne sont jamais journalisées (le journal `httpx` est coupé au niveau INFO).

Document `data/shelly.enc.json` (chiffré, chargé au démarrage de l'appli, petit) :

```jsonc
{
  // Empreintes salées des ids Shelly (tirés de l'adresse MAC), jamais les ids ; le champ "id"
  // de chaque prise écrit par la v1.5 est converti une fois puis supprimé (v1.6).
  "plug_keys": {"salt": "<hex>", "keys": {"<sha256(sel:id)[:16]>": "p0"}},
  "plugs":     {"p0": {"name": "Réfrigérateur", "model": "SNPL-00112EU", "gen": "G2", "usable": true},
                "p2": {"name": "Tableau", "channels": 2, ...},       // compteur à pinces
                "p2c0": {"parent": "p2", "channel": "em1data:0", "name": "Tableau · canal 1", ...}},
  "last":      {"p0": {"ts": 1731130000, "total": 123456.7}},  // dernier relevé (s, Wh)
  "daily":     {"p0": {"YYYY-MM-DD": 1012.4}},                // Wh par jour local
  "estimated": {"p0": {"YYYY-MM-DD": 1}},
  "until":     {"p0": "YYYY-MM-DD"}                           // jours antérieurs complets
}
```

## Prises Meross (cloud Meross, #701)

Source facultative (`collector/meross.py`), lancée par `sync` seulement si les secrets `MEROSS_EMAIL`
et `MEROSS_PASSWORD` existent (variable facultative `MEROSS_API_BASE` hors d'Europe). Décisions du
propriétaire du 02/12/2026 ([tableau](bmad/decisions.md)) : D106 a (compte principal sans double
authentification, nouvelle connexion chaque nuit, aucun jeton gardé), D107 a (`meross_iot`), D108 a
(document à part, rien ne bouge pour Shelly), D109 a (l'historique par jour seulement, rien dans le
relevé horaire).

**API non officielle** : Meross ne publie aucune API pour ses comptes. Le collecteur passe par la
bibliothèque communautaire `meross_iot` 0.4.10.4 (licence MIT), qui refait le protocole de
l'application mobile ; Meross l'a déjà cassée trois fois sans préavis
([étude](etudes/meross-cloud.md) § 2.6). Seul `collector/meross_cloud.py` (`MerossCloud`) l'importe ;
ses appels réels ne sont prouvés que par les lancements du propriétaire (le diagnostic, puis la
collecte de nuit), jamais par les tests, qui donnent au code un faux compte en entrée.

- **Une nuit** (ordre des appels, `collector/meross.py` `collect_async`) :

  | Appel | Transport | Rôle |
  |---|---|---|
  | `POST /v1/Auth/signIn` | HTTPS, hôte régional `iotx-eu` (ou `iotx-us`, `iotx-ap`) `.meross.com` | connexion : e-mail, mot de passe haché (MD5), le code de pays par défaut de la bibliothèque (`us`), le système de la machine (celui du runner) et un identifiant tiré au hasard ; aucune condition acceptée au nom du foyer (`agree` à 0) ; rend un jeton |
  | `POST /v1/Device/devList` | HTTPS | la liste des appareils : uuid, nom, état en ligne, domaine MQTT |
  | `GET Appliance.System.Ability` | MQTT sur TLS, port 443, par prise **en ligne** | ses capacités (une prise hors ligne n'est pas interrogée) |
  | `GET Appliance.Control.ConsumptionX` (sinon `…Consumption`), `{"channel": 0}` | MQTT, par prise qui l'annonce | l'historique par jour |
  | `POST /v1/Profile/logout` | HTTPS | la déconnexion, dans un `finally`, même sur erreur ou plafond atteint |

  Le relevé de statistiques que la bibliothèque enverrait après la connexion (`/v1/log/user`) n'est
  pas appelé, ni la découverte automatique des appareils, ni `Appliance.Control.Electricity`
  (puissance instantanée, D109). Appels comptés dans `MAX_CALLS_MEROSS` : connexion, liste et deux par
  prise en ligne qui annonce l'historique (8 pour trois prises ; la déconnexion n'est pas comptée,
  pour qu'un plafond ne la saute jamais ; `tests/test_meross.py` tient ce nombre d'accord avec cette
  page).
- **Codes traités** (`collector/meross_cloud.py` `classify`, d'après le type de l'erreur de la
  bibliothèque et son `error_code`, jamais son message, qui peut contenir la réponse entière) :

  | Code | Sens | Ce que fait le collecteur |
  |---|---|---|
  | 1033 | double authentification demandée | arrêt, aucun code n'est envoyé ; identifiants à changer (« 🔑 Jeton à renouveler ») |
  | 1032 | code de double authentification refusé | idem |
  | 1004, 1002 | identifiants refusés, compte inconnu | idem |
  | 1030 | autre région | une seule nouvelle connexion, sur l'hôte que Meross indique s'il est l'un des trois connus ; sinon l'échec |
  | 1028 | requêtes trop fréquentes | à la connexion ou à la liste, la source en échec cette nuit (les autres continuent), reprise la nuit suivante |
  | 1301 | trop de jetons émis sans déconnexion : compte peut-être suspendu un temps | idem ; une connexion et une déconnexion par nuit pour ne pas y arriver |
  | délai | aucune réponse en 40 s par appel (10 s par commande MQTT dans la bibliothèque) | à la connexion ou à la liste, la source en échec ; pour une prise, comptée « sans réponse », ses jours redemandés la nuit suivante |
- **Formes relevées par le diagnostic** du 02/12/2026 (#700, run 46862479343, journal public : des
  comptes seulement, résultats rapportés dans #701) : 3 appareils dans le compte, 3 en ligne, les 3
  joignables par MQTT ; `ConsumptionX` et `Electricity` annoncés par les trois ; 4 jours d'historique
  par prise, de J-3 à J (prises branchées depuis 4 jours : la profondeur réelle, environ 30 jours
  d'après la communauté, reste à voir, H4) ; le jour en cours dans la réponse (H5 : d'où les jours
  terminés seulement) ; connexion sans double authentification (H7) ; ni 1028 ni 1301 pour ce
  lancement (H8). Le total d'un jour comparé à l'application Meross (H6) reste un geste du
  propriétaire (G4).
- **Réponse** (`meross_iot/controller/mixins/consumption.py:21-45`) :
  `{"consumptionx": [{"date": "AAAA-MM-JJ", "time": s, "value": Wh}, …]}`. Lecteur pur
  `meross.read_history` (fuzz à graine fixe) ; une autre forme lève `FormatError` (chemin du champ,
  jamais une valeur) une fois toutes les prises lues : la source est en échec, les jours lus des autres
  prises sont gardés, les autres sources continuent.
- **Jours gardés** : seulement ceux **avant le jour en cours du foyer** (fuseau d'Intuis). Un jour déjà
  gardé n'est **jamais réécrit** : si le cloud en rend plus tard une autre valeur, elle est comptée
  (« dont la valeur a changé dans le cloud ») et laissée. Un jour rendu à 0 Wh n'est pas gardé (le cloud
  rend 0 pour une prise débranchée ou hors ligne tout le jour, qu'un vrai 0 ne permet pas de distinguer) ;
  une date rendue deux fois avec deux valeurs non plus. Une prise hors ligne, sans historique ou qui ne
  répond pas laisse ses jours absents (jamais 0) : ils sont redemandés la nuit suivante, tant que le
  cloud les garde (environ 30 jours d'après la communauté, H4, à vérifier).
- **Journal public** : des nombres seulement ; journaux de `meross_iot`, `paho` et `aiohttp` coupés,
  chaque uuid et nom enregistré dans `redact` dès sa lecture (`collector/meross_cloud.py`, partagé avec
  le diagnostic). Connexion refusée ou double authentification : jeton refusé (issue « 🔑 Jeton à
  renouveler »).
- **Dépendance** : `meross_iot` reste dans son propre verrou, `requirements-meross.txt` (empreintes,
  contraint par `requirements-lock.txt`), installé sans secret par la collecte et le diagnostic
  seulement ; ni les tests de la CI ni le relevé horaire ne l'installent.

Document `data/meross.enc.json` (chiffré) :

```jsonc
{
  // Empreintes salées des uuid Meross, jamais les uuid ; pseudonymes m0, m1… (p0… est à Shelly)
  "plug_keys": {"salt": "<hex>", "keys": {"<sha256(sel:uuid)[:16]>": "m0"}},
  "plugs":     {"m0": {"name": "<nom dans l'application Meross>"}},
  "daily":     {"m0": {"YYYY-MM-DD": 1012.0}}   // Wh des jours terminés, jamais réécrits
}
```

## Sources

- [Shelly Cloud Control API](https://shelly-api-docs.shelly.cloud/cloud-control-api/) et sa
  [communication v2](https://shelly-api-docs.shelly.cloud/cloud-control-api/communication-v2)
- [antoine-pyre/intuis-connect](https://github.com/antoine-pyre/intuis-connect) : intégration Home Assistant la plus complète (docs `02-api-reference.md`, `06-energy-consumption.md`)
- [tramsdale/muller_intuis](https://github.com/tramsdale/muller_intuis) : chauffe-eau (`NMW`), énergie chauffage / eau chaude
- [Flow Node-RED « Intuis connect »](https://flows.nodered.org/flow/3d7f77cef8a7c6aa4fc33e2dbf26f15e) : `gethomemeasure` en JSON
- [Forum Netatmo : changement de getmeasure](https://helpcenter.netatmo.com/hc/en-us/community/posts/19559698051474-API-getmeasure-change)
