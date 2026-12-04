# Étude : faut-il se lancer dans la domotique, et comment, avec environ 1 500 €

*Statut : proposition, décembre 2026. Rien n'est acheté ni modifié par cette étude. Elle s'appuie sur
l'inventaire déjà fait ([audit-appareils.md](audit-appareils.md),
[plateforme-domotique.md](plateforme-domotique.md),
[home-assistant-zigbee.md](home-assistant-zigbee.md), [volets-wiser.md](volets-wiser.md),
[meross-cloud.md](meross-cloud.md)), sur les issues « Matériel » (#349, #350, #281 à #285, #200,
#143, #788) et sur une recherche web faite le 04/12/2026. Chaque source est citée avec sa date de
publication ou, à défaut, sa date de consultation. Prix TTC France, **indicatifs, à vérifier au
moment de l'achat** (les prix du matériel électronique montent en 2026, § 3.4). Ce qui est
**établi** (texte publié, produit en vente), **annoncé** (calendrier officiel, pas encore là) ou
**spéculatif** (hypothèse, rumeur, interprétation) est dit à chaque fois.*

**En une phrase** : la maison est déjà bien équipée là où se trouve l'énergie (chauffage pièce par
pièce, chauffe-eau sur heures creuses, Linky, prises mesurées) ; la domotique n'y apportera pas de
grosses économies, mais **quelques mesures** bien placées et **trois réglages gratuits** valent plus
que n'importe quel automate. Le plan proposé dépense **≈ 100 à 850 €** sur 1 500 € selon les conditions remplies, en deux temps,
et garde le reste en réserve plutôt que de l'acheter pour l'acheter.

## 1. Le vrai gain de la domotique pour cette maison

### 1.1 Ce qui pèse dans la facture, et ce qui est déjà automatisé

| Poste | Déjà piloté par | Ce qu'un automate de plus pourrait gagner | Verdict |
|---|---|---|---|
| **Chauffage** (radiateurs Intuis / Muller, pièce par pièce) | Intuis : programmation par pièce, détection de fenêtre ouverte, présence, absence | L'ADEME estime qu'une régulation et une programmation bien réglées réduisent le chauffage « jusqu'à 15 % », et chaque degré en moins ≈ 7 % ([ADEME, Agir pour la transition](https://agirpourlatransition.ademe.fr/particuliers/maison/chauffage/reduire-facture-chauffage-thermostat-programmable), consulté le 04/12/2026 ; [info.gouv.fr](https://www.info.gouv.fr/les-priorites/reduire-notre-consommation-denergie)). **Ce gain-là, la maison l'a déjà** : c'est exactement ce que fait Intuis. Un second système par-dessus ne le compte pas une seconde fois | **Presque rien à gagner en matériel.** Le gain restant est dans les **réglages** (consignes, plages, pièces peu utilisées), que l'application mesure déjà |
| **Chauffe-eau** | Contacteur heures creuses + Aqua Manager Intuis (#349) | Rien de plus, **à condition** qu'il suive bien les heures creuses quand elles changent (§ 3.1) | **À vérifier, pas à acheter** (étape 0) |
| **Sèche-serviettes** (750 W + soufflerie 1 000 W, circuit dédié, **non piloté**, #349) | Rien | C'est le **seul appareil de chauffage hors de toute régulation**. Le gain dépend de son usage réel, **non mesuré** aujourd'hui | **Mesurer d'abord**, piloter ensuite si la mesure le justifie (étapes 1 et 3) |
| **Volets** Wiser | Application Wiser (programmations) | Fermer le soir en hiver : 1 à 5 % du chauffage, **15 à 70 €/an** d'après [volets-wiser.md](volets-wiser.md) (sources ADEME et Legrand qui y sont citées) ; **atteignable gratuitement** par une programmation « coucher du soleil » de l'application Wiser | **Rien à acheter**, rien à remplacer |
| **Électroménager** (réfrigérateur, lave-linge, sèche-linge) | Prises Meross, mesurées et collectées (#701) | Décaler les cycles en heures creuses : possible à la main (départ différé) ; un automate n'ajoute que le confort de ne pas y penser | **Rien à acheter** |
| **Veille** (box, NAS, CPL, ampli, base du robot…) | Alerte « veille en hausse » de l'application (#724) | Couper ce qui veille pour rien. Exemple chiffrable : l'ampli Denon AVR-X2700H annonce **2,7 W en veille réseau** contre 0,1 W en veille simple ([fiche Denon](https://www.denon.com/en-us/product/archive/avr-x2700h/300016-new.html), consultée le 04/12/2026), soit ≈ 24 kWh/an si la veille réseau reste active toute l'année (2,7 W × 8 760 h) | **Un réglage**, pas un achat (étape 0) |
| **Voiture électrique, climatisation** (#350) | Inconnu | Non mesurées : impossible à chiffrer | **Mesurer** (étape 1) |

### 1.2 Confort et sécurité

- **Confort** : la station Netatmo et les radiateurs disent déjà la température de la plupart des
  pièces. Le gain de confort réel viendrait d'une pièce de plus mesurée (chambre des parents,
  [module-interieur.md](module-interieur.md)) et, l'été, de volets qui se ferment au soleil — ce que
  l'application Wiser sait déjà programmer à heure fixe.
- **Sécurité** : la domotique « sécurité » (caméras, alarme, détecteurs d'ouverture reliés à une
  sirène) est un **autre projet**, avec d'autres risques (vie privée, abonnements). Rien dans cette
  maison ne le demande aujourd'hui ; il n'est pas dans ce plan.
- **Ce qui n'apporte presque rien** : allumer la lumière à la voix, des scènes « film » avec l'ampli,
  lancer l'aspirateur depuis une autre application que la sienne (le Matter des Roborock Saros ne
  donne que démarrer, arrêter, retour à la base et l'état : [MacRumors, avril 2025](https://macrumors.com/review/roborock-saros-10r),
  [HomeKit News, 24/02/2026](https://homekitnews.com/2026/02/24/roborock-saros-20-robovac-launches-with-36000pa-matter-support/)).
  Ce sont des agréments, pas des économies : à acheter pour le plaisir, en le sachant.

### 1.3 Le vrai gain, honnêtement

Le gain de la domotique ici n'est **pas** dans les automates : il est dans la **mesure** (savoir où
part l'électricité que le Linky voit sans l'expliquer) et dans **trois réglages** qui ne coûtent rien.
Les automates utiles se comptent sur les doigts d'une main : volets le soir (gratuit, déjà possible),
chauffe-eau qui suit les heures creuses (déjà en place, à vérifier), peut-être le sèche-serviettes
(après mesure). Aucune source trouvée ne permet de chiffrer un gain au-delà ; ce plan n'en promet pas.

## 2. Ce qu'il a déjà et qui suffit (à ne pas remplacer)

| Équipement | Pourquoi le garder | Ce qui changerait l'avis |
|---|---|---|
| **Radiateurs Intuis / Muller + passerelle** | Régulation pièce par pièce, programmée, déjà collectée chaque nuit. L'obligation de régulation « par pièce ou par zone » des logements **existants** a été **repoussée au 1er janvier 2030** (décret n° 2025-1343 du 26/12/2025, en vigueur le 01/03/2026 : [Légifrance](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000047651286), [Selectra](https://selectra.info/energie/actualites/marche/thermostat-obligatoire-2030-logement-existant)) ; un système pièce par pièce comme Intuis vise précisément ce besoin (conformité exacte à la classe demandée : **à vérifier**, mais rien n'oblige à acheter avant 2030) | L'arrêt du cloud Intuis (API non officielle, risque déjà noté dans [juridique.md](../juridique.md)). **Aucune annonce Matter pour Intuis** trouvée ; Netatmo vend depuis septembre 2026 ses **propres** têtes thermostatiques Matter, qui ne concernent pas les radiateurs électriques ([heise, 2026](https://heise.de/-11149972)) |
| **Chauffe-eau + contacteur HC + Aqua Manager** | Le contacteur suit le signal heures creuses du Linky « sans aucun réglage » quand les plages changent ([JeChange, consulté le 04/12/2026](https://www.jechange.fr/energie/electricite/news/heures-creuses-deplacees-chauffe-eau-horloge-rate-tarif-reduit-relie-linky-suit)) | Un **thermodynamique** un jour (#502, D28) : décision de travaux, pas de domotique |
| **Interrupteurs et volets Wiser (Zigbee 3.0)** | Fonctionnent, se programment. Leur relevé par un NAS est **prêt mais pas installé** : le script `scripts/nas/volets.sh` existe (#200), le NAS actuel ne fait tourner que les photos (précision du propriétaire, 04/12/2026). Zigbee 3.0 reste valable : **Zigbee 4.0** (18/11/2025) est « entièrement rétrocompatible » avec Zigbee 3.0 ([CSA, 18/11/2025](https://csa-iot.org/newsroom/the-connectivity-standards-alliance-announces-zigbee-4-0-and-suzi-empowering-the-next-generation-of-secure-interoperable-iot-devices/), [Silicon Labs](https://www.silabs.com/blog/zigbee-4-0-improves-security-commissioning-and-efficiency)) | Une panne. Le passage à Matter des volets passe par le pont Matter des passerelles Wiser **de 2ᵉ génération** ([forum Schneider](https://community.se.com/t5/Schneider-Electric-Wiser-Forum/Matter-support/td-p/473082), date non affichée) ; la vôtre est *a priori* de 1ʳᵉ génération. **Ne pas changer de passerelle pour ça** : le relevé par le NAS se fait avec la passerelle actuelle, et le gain Matter serait le pilotage depuis une autre application |
| **Station Netatmo** | Officielle, collectée ; un emplacement intérieur libre | — |
| **Linky** | Quotidien, courbe 30 min, puissance max, déjà collectés. Aucun remplacement généralisé des Linky résidentiels n'a été trouvé : le seul successeur annoncé, **Linky Pro**, vise les sites professionnels, posé au fil des interventions à partir de fin 2026 ([Journal du Net, 2026](https://www.journaldunet.com/economie/immobilier/1531843-linky-pro-cgm), [Journal du Geek, 05/05/2026](https://www.journaldugeek.com/2026/05/05/apres-linky-enedis-va-deployer-son-linky-pro/)) | — |
| **Prises Meross (Matter, mesurées)** | Collectées par le cloud chaque nuit (#701). Matter sur Wi-Fi : elles resteront utilisables par un futur Home Assistant **en local** | — |
| **NAS Synology, Raspberry Pi** | Le NAS (DS214, 2014) ne sert qu'aux photos ; il est limité à DSM 6.2, sans mise à jour de sécurité depuis le 01/10/2024 ([Synology, fin de vie de DSM 6.2](https://www.synology.com/en-global/products/status/eol-dsm62), à confirmer pour ce modèle). Son remplacement est envisagé par le propriétaire (§ 6). Le Pi peut devenir l'hôte Home Assistant sans rien acheter d'autre qu'un SSD ([plateforme-domotique.md](plateforme-domotique.md)) | Modèles à vérifier (décision 6) |
| **Ampli Denon AVR-X2700H** | Rien à remplacer ; seulement sa veille réseau à régler (étape 0) | — |
| **Aspirateur Roborock Saros (Matter)** | Son application fait tout ce que Matter ferait, et plus ; Matter ne sert qu'à le voir dans une autre application | — |

## 3. Ce qui arrive en 2027-2030, et ce que ça change pour les achats

### 3.1 Tarifs et heures creuses (ce qui le touche le plus)

| Échéance | Quoi | Statut | Ce que ça change pour lui |
|---|---|---|---|
| **Du 01/12/2026 à l'automne 2027** | 2ᵉ phase de la réforme des heures creuses (TURPE 7, délibération CRE du 13/03/2025, assouplie le 04/02/2026) : **heures creuses différentes l'été et l'hiver** (hiver du 1er novembre au 31 mars), toujours **8 h par jour** dont au moins 5 h consécutives la nuit, jusqu'à 3 h l'après-midi (11 h - 17 h), plus de 21 h - 23 h l'été ; 9,3 millions de clients concernés, prévenus **au moins un mois avant** par leur fournisseur ; aucun calendrier par région publié ([Selectra](https://selectra.info/energie/actualites/marche/heures-creuses-deuxieme-phase-1er-decembre), [EDF](https://particulier.edf.fr/fr/accueil/guide-energie/electricite/nouvelles-heures-creuses.html), [Connaissance des énergies, AFP](https://www.connaissancedesenergies.org/afp/electricite-les-heures-creuses-differenciees-entre-ete-et-hiver-261109), consultés le 04/12/2026). Les sources donnent des bornes un peu différentes (« 4/11/2026 - 30/11/2027 » chez EDF, « jusqu'en octobre 2027 » ailleurs) | **Établi** (réforme), **annoncé** (sa date pour ce logement) | Le contacteur du chauffe-eau suit tout seul. **Tout ce qui est programmé à l'heure** (départ différé du lave-linge, base du robot, éventuelle programmation HC de l'Aqua Manager dans l'application Intuis, contrat saisi dans l'archive) doit être **recalé deux fois par an**. C'est le seul argument « énergie » solide pour un automate qui suit le tarif plutôt que l'horloge — mais un rappel deux fois par an fait le même travail |
| **2027** | Bilan de la réforme : la CRE dira s'il faut plus d'heures creuses en journée ([Engie](https://particuliers.engie.fr/electricite/conseils-electricite/conseils-hp-hc/heures-creuses-2025), [TotalEnergies, 14/10/2025](https://www.totalenergies.fr/particuliers/parlons-energie/actualites/societe/heures-creuses-qu-est-ce-qui-change-en-2025)) | **Annoncé** (le bilan), **spéculatif** (son résultat) | Raison de **ne pas** acheter en 2027 un « gestionnaire d'énergie » réglé sur les plages d'aujourd'hui |
| **2027 ou 2028** | Offres à **tarification dynamique** (prix qui suit le marché) obligatoires chez les fournisseurs de plus de 200 000 clients ; la CRE a mis à jour le régime transitoire en juin 2026 ; les sources se contredisent sur la date (01/07/2027 chez [Selectra](https://selectra.info/energie/actualites/marche/electricite-prix-dynamiques-bourse-2027), 01/01/2028 chez [Choisir.com](https://www.choisir.com/energie/actualites/222646/electricite-de-nouvelles-offres-hybrides-des-2028-quelles-economies-pour-les-consommateurs) ; [délibération CRE 2026-128](https://www.cre.fr/fileadmin/Documents/Deliberations/2026/260617_2026-128_Mise_a_jour_regime_transitoire_OTD.pdf)) | **Établi** (l'obligation d'offrir), **spéculatif** (l'intérêt pour lui) | Ces offres ne seront qu'une **option** : rien n'oblige à quitter le HP/HC. Elles ne valent qu'avec des usages déplaçables et pilotés (voiture électrique, chauffe-eau). À regarder **quand** elles existeront, avec l'historique de l'archive (le comparateur d'offres de l'application) ; aucun achat ne se justifie avant |
| Tempo | Hors réforme | **Établi** | Sans objet (contrat HP/HC) |

### 3.2 Les standards (Matter, Thread, Zigbee, Z-Wave)

| Standard | Où il en est (établi) | Annoncé / spéculatif | Ce que ça change |
|---|---|---|---|
| **Matter** | 1.4 (novembre 2024) : chauffe-eau, pompes à chaleur, gestion de l'énergie des appareils ([CSA](https://csa-iot.org/newsroom/matter-1.4-enables-more-capable-smart-homes/)) ; 1.5 (20/11/2025) : **volets et ouvrants** (« closures »), caméras, **prix et tarifs** partagés avec les appareils ([CSA, 20/11/2025](https://csa-iot.org/newsroom/matter-1-5-introduces-cameras-closures-and-enhanced-energy-management-capabilities/)) ; 1.6 (17/06/2026) : mise en service par NFC, plusieurs écosystèmes sur un même réseau (« Joint Fabric »), suggestions aux thermostats ([CSA](https://csa-iot.org/newsroom/matter-1-6-enables-more-intuitive-setup-multi-ecosystem-experiences-and-context-driven-control/), [MacRumors, 17/06/2026](https://macrumors.com/2026/06/17/matter-1-6-specification)) | Une version par an environ ; les produits suivent avec un ou deux ans de retard (« selon le fabricant et le type de produit », CSA). Premier volet certifié Matter 1.5.1 vu le 31/08/2026 ([CSA, SmartWings](https://csa-iot.org/csa_product/smartwings-window-covering-3/)) | **Ne pas acheter de volets « Matter 1.5 » en 2027** : rien à gagner face aux Wiser qui marchent. Les volets et le chauffe-eau « Matter énergie » ne valent que pour une installation **neuve** ou un remplacement **pour panne** — c'est là qu'il faudra choisir Matter (décision 4) |
| **Thread** | Thread 1.4 seule certification des routeurs de bordure depuis le 01/01/2026 ; Apple et Google l'ont déployé en 2025 ([Bitdefender](https://www.bitdefender.com/en-us/blog/hotforsecurity/thread-1-4-slow-rollout), [IEEE Spectrum](https://spectrum.ieee.org/mesh-network-interoperable-thread)) | Partage des réseaux entre marques encore inégal en 2025 | Aucun de ses appareils n'est en Thread : **rien à acheter pour Thread**. Une clé ZBT-2 sait faire Zigbee **ou** Thread (pas les deux à la fois) : elle reste utile dans les deux cas ([Home Assistant](https://www.home-assistant.io/connect/zbt-2)) |
| **Zigbee** | Zigbee 4.0 et « Suzi » (sous-GHz) publiés le 18/11/2025, rétrocompatibles avec 3.0 ; Zigbee 3.0 « valable au moins 18 mois » de plus pour la certification ([Silicon Labs](https://www.silabs.com/blog/zigbee-4-0-improves-security-commissioning-and-efficiency)) | La fin de la **certification** 3.0 (à partir de mi-2027 environ, spéculatif) n'arrête pas les appareils en service | Ses volets Wiser et un futur ZLinky Zigbee **ne deviennent pas caducs** |
| **Z-Wave** | Z-Wave Long Range européen publié en février 2024 ; plus de 100 appareils certifiés en janvier 2026 ([Z-Wave Alliance](https://z-wavealliance.org/aeotec-launches-smokeshield-the-first-z-wave-long-range-node-for-the-eu/), [IoT For All](https://www.iotforall.com/news/z-wave-alliance-highlights-expanding-portfolio-of-certified-z-wave-and-z-wave-long-range-devices-across-europe)) ; sources surtout promotionnelles | Spéculatif en France | **Rien chez lui ne parle Z-Wave** : ne pas ouvrir un quatrième protocole |
| **Home Assistant** | Matter 1.5.1 pris en charge et pile Matter refaite (23/06/2026, [Home Assistant](https://home-assistant.io/blog/2026/06/23/the-matter-upgrade-youve-been-waiting-for)) ; 2026.12 annoncé avec le « Commodity Price » (prix de l'énergie) de Matter 1.5 et les portails / garages ([Matter Alpha, décembre 2026](https://www.matteralpha.com/news/home-assistant-2026-12-expands-matter-support-to-garage-doors-and-gates), rapport de bêta, sortie stable **à vérifier**) | Une version par mois | C'est la plateforme qui suit le plus vite ; installée **sur un matériel déjà possédé**, elle ne devient pas caduque (le logiciel se met à jour, pas le boîtier) |

### 3.3 Règle qui en sort

- **Acheter maintenant** ce qui **mesure** et ne dépend d'aucun standard qui bouge : pinces Shelly
  (cloud déjà collecté), module Netatmo, prise mesurée. Ils resteront utiles en 2030 quel que soit
  le protocole gagnant.
- **Attendre** tout ce qui **pilote** selon un tarif (gestionnaire d'énergie, délestage intelligent) :
  les plages HC bougent jusqu'à fin 2027, le bilan CRE tombe en 2027, les offres dynamiques arrivent
  en 2027-2028, et le pilotage « tarif » de Matter (1.5) n'est encore dans presque aucun produit.
- **Ne remplacer** un interrupteur, un volet, un radiateur que **le jour où il tombe en panne**, et
  ce jour-là choisir Matter (ou Zigbee 3.0/4.0 pour rester avec les Wiser).

### 3.4 Les prix montent

La pénurie de mémoire a fait passer la box Home Assistant Green de 99 $ à 159 $ puis à **199 $ /
179 € TTC** (Nabu Casa, annonces du 08/01/2026 et du 24/04/2026 :
[Nabu Casa](https://www.nabucasa.com/news/2026-01-08-green-pricing-change/),
[Domo-blog](https://www.domo-blog.fr/nouvelle-flambee-du-prix-pour-la-box-home-assistant-green-faut-il-passer-au-mini-pc/)) ;
le Raspberry Pi suit la même pente ([Domo-blog](https://www.domo-blog.fr/raspberry-pi-envolee-historique-des-prix-face-crise-mondiale-ram/)).
**Raison de plus pour se servir du Pi et du NAS déjà possédés** plutôt que d'acheter un boîtier.

## 4. Le plan par étapes (≈ 1 500 €)

### 4.1 Tableau

| Étape | Achat | Prix indicatif | Gain attendu | À acheter quand |
|---|---|---|---|---|
| **0 · Gratuit** | Rien. (a) Programmer dans l'application Wiser la **fermeture des volets au coucher du soleil** en hiver ; (b) vérifier que le **contacteur du chauffe-eau est sur « Auto »** et, à la lettre du fournisseur annonçant les nouvelles plages, recaler ce qui est réglé à l'heure : programmation HC de l'**Aqua Manager** dans l'application Intuis s'il y en a une (à vérifier), tarif saisi chez Intuis (#278), **contrat de l'archive**, départs différés, horaire de la base du robot ; (c) ampli Denon : désactiver la **veille réseau** si la commande à distance ne sert pas ; (d) relever le modèle du Pi, la phase du compteur (mono / tri), et si la clim est réversible (#350) | 0 € | Volets : 15 à 70 €/an ([volets-wiser.md](volets-wiser.md)) ; chauffe-eau qui ne chauffe pas en heures pleines après le changement de plages ; ≈ 24 kWh/an pour l'ampli si sa veille réseau était active ; et les réponses qui conditionnent les étapes suivantes | **Maintenant** ; (b) de nouveau à chaque courrier HC (été / hiver) |
| **1 · Mesurer (cloud, sans relais)** | **Deux Shelly Pro EM-50** (rail DIN, deux pinces chacun) posés par un électricien, comme le propose #349 : tableau B sur **sèche-serviettes** et **radiateur du salon** ; tableau A sur **voiture électrique** et **climatisation** (#350). Variante moins chère : un **Shelly EM Gen3** et sa pince sur le **chauffe-eau** (#281) | Pro EM-50 ≈ 100 € pièce ; EM Gen3 ≈ 53-58 € ([audit-appareils.md § 11](audit-appareils.md), relevé novembre 2026) ; **pose : devis d'électricien, à vérifier** | La consommation **mesurée** des quatre postes inconnus (VE, clim, sèche-serviettes, salon) ou du chauffe-eau ; « Autres usages » qui fond ; décide l'étape 3. Lu par la collecte Shelly existante (S-1.30, #279) | **Hiver 2026-2027**, pour avoir une saison de chauffe mesurée |
| **1 bis · Une pièce de plus** | **Module intérieur Netatmo** (NIM01) pour la chambre des parents | ≈ 45-80 € selon promotions ([audit-appareils.md § 11](audit-appareils.md)) | CO₂ de nuit, écart entre la sonde du radiateur et la température réelle ; zéro code ([module-interieur.md](module-interieur.md)) | Quand une promotion passe |
| **1 ter · Facultatif** | **Une prise Meross de plus** (même modèle Matter que les trois actuelles) sur la **base du Roborock** | Prix **à vérifier** | Mesure la base (lavage, séchage) **par la collecte Meross existante**, sans interface Roborock non officielle : répond à la question de consommation de #788 | Si la question de #788 (pics inexpliqués) se pose vraiment |
| **2 · Home Assistant, sous condition** | Sur le **Pi** déjà possédé (Pi 4 ≥ 2 Go) : un **SSD** + une clé **Home Assistant Connect ZBT-2** ; puis **4 à 6 capteurs d'ouverture** Zigbee ; puis un **ZLinky** (TIC Linky en Zigbee) | SSD 25-40 € ; ZBT-2 ≈ 40-45 € ([Domadoo](https://www.domadoo.fr/fr/dongle-zigbee/8542-nabu-casa-adaptateur-usb-zigbee-home-assistant-connect-zbt-2-0860011789741.html), consulté le 04/12/2026) ; capteurs 10-18 € pièce ; ZLinky ≈ 47-49 € (sources dans [home-assistant-zigbee.md](home-assistant-zigbee.md) et [audit-appareils.md](audit-appareils.md)). Total ≈ 170-225 €. **Si le Pi ne convient pas** : Home Assistant Green, 179 € de plus | Fenêtres ouvertes **mesurées** (vérité terrain de la détection Intuis), puissance du Linky à la minute ; un endroit unique où piloter **plus tard** ce qui le mérite. **Pas d'économie directe** | **Seulement** si la condition de [home-assistant-zigbee.md](home-assistant-zigbee.md) est remplie (fenêtres ouvertes > 5 % du chauffage après un hiver, ou détection incohérente) **ou** si vous voulez piloter (décision 2). Pas avant le printemps 2027 |
| **3 · Piloter ce que la mesure désigne** | Selon l'étape 1 : **module fil pilote** (type Heatzy Pilote) pour le sèche-serviettes, si un fil pilote arrive à sa boîte de connexion (#349) | Heatzy Pilote ≈ 43-49 € ([LaboMaison, 23/10/2026](https://labomaison.com/maison/radiateur-electrique-connecte-fil-pilote/), comparateur [AchatMoinsCher](https://www.achatmoinscher.com/comparateur-de-prix-Protection-de-la-maison/pilote.html)) ; pose : à vérifier | Programmer le sèche-serviettes comme les radiateurs. Gain **non chiffrable** avant la mesure | **Après un hiver mesuré**, si le sèche-serviettes pèse |
| **4 · Fiabilité (facultatif)** | **Onduleur** pour le NAS et la box (500-700 VA) | ≈ 70-100 €, à vérifier ([audit-appareils.md § 11](audit-appareils.md)) | Le relevé des volets survit aux micro-coupures, coupures datées (#283) ; aucun gain d'énergie | Si le relevé des volets montre des trous dus au courant |
| **Réserve** | **Rien** | ≈ 650 à 1 400 € non dépensés | Gardés pour un remplacement **pour panne** (choisir Matter ce jour-là), pour la VE ou la clim si l'étape 1 révèle un vrai sujet, ou pour une décision de travaux (chauffe-eau thermodynamique, #502) qui rapportera plus qu'un automate | 2028-2030, au cas par cas |

**Total des étapes 1 à 4** : ≈ 100 € (EM Gen3 et module Netatmo seuls) à ≈ 850 € (tout, Green compris) hors pose, **plus le devis
d'électricien**. Ce n'est pas un plan au rabais : rien de ce qui reste ne se trouve, aujourd'hui, avec
un gain démontré pour cette maison.

### 4.2 À ne pas acheter

| Achat | Pourquoi pas |
|---|---|
| Nouveaux interrupteurs ou volets (Matter, Somfy, autres) | Les Wiser marchent, se programment, et leur relevé par le NAS est prêt (#200) ; le gain (15 à 70 €/an) est déjà atteignable gratuitement. Les volets Matter 1.5 arrivent à peine (premier certifié vu le 31/08/2026) |
| Une passerelle Wiser 2ᵉ génération « pour Matter » | Elle ne servirait qu'à piloter les volets depuis une autre application ; le relevé prévu par le NAS s'appuie sur la passerelle actuelle (#200) |
| Têtes thermostatiques, thermostats connectés, « box de chauffage » | Intuis fait déjà la régulation pièce par pièce ; l'échéance légale pour l'existant est 2030 ; deux systèmes sur les mêmes radiateurs se contrediraient |
| Un « gestionnaire d'énergie » / délestage intelligent en 2027 | Les plages HC bougent jusqu'à fin 2027, le bilan CRE tombe en 2027, les offres dynamiques ne sont pas encore là : il serait réglé sur des règles qui changent |
| Des prises Zigbee ou Matter supplémentaires « pour mesurer » | Doublon des Meross déjà collectées ; une prise de plus seulement là où une question précise existe (étape 1 ter) |
| Home Assistant Green si le Pi ou le NAS conviennent | 179 € et en hausse ; le Pi déjà là fait le même travail avec un SSD |
| Une box propriétaire « tout-en-un » (hub de marque, abonnement) | Un écosystème de plus, souvent cloud et payant ; Home Assistant sur le Pi lit tout ce qu'il a, en local |
| Du matériel Z-Wave | Aucun de ses appareils n'en est ; un protocole de plus à entretenir |
| Un routeur Thread / enceinte « pour Thread » | Aucun appareil Thread dans la maison |
| Un lecteur TIC Wi-Fi **et** un ZLinky | L'un ou l'autre (ZLinky si Home Assistant + Zigbee, sinon rien : la courbe 30 min arrive déjà par le cloud) |
| Une seconde station Netatmo | Une pièce de plus seulement, plus chère qu'un module ([audit-appareils.md](audit-appareils.md)) |
| Caméras, alarme connectée | Hors sujet énergie, coût vie privée élevé ; un projet à part s'il se pose un jour |
| Accessoires de pilotage du robot ou de l'ampli | Leurs applications font déjà tout ; aucun gain d'énergie |

## 5. Les décisions qui reviennent au propriétaire

1. **Faut-il une plateforme domotique (Home Assistant) ?**
   a. non, pas tant qu'aucune mesure ne le demande (recommandé) ;
   b. oui, pour piloter les volets et le sèche-serviettes au même endroit, même sans gain chiffré ;
   c. oui, mais seulement si la condition de [home-assistant-zigbee.md](home-assistant-zigbee.md)
   (fenêtres ouvertes) est remplie après l'hiver.
2. **Quelle mesure au tableau cet hiver ?**
   a. deux Shelly Pro EM-50, VE + clim et sèche-serviettes + salon, comme #349 (recommandé si VE et
   clim servent vraiment) ;
   b. un seul Shelly EM Gen3 sur le chauffe-eau (#281), le moins cher ;
   c. rien cet hiver.
3. **La réserve (≈ 650 à 1 400 €)** :
   a. la garder pour un remplacement pour panne ou des travaux (recommandé) ;
   b. l'affecter dès maintenant à un projet de confort assumé (lequel ?) ;
   c. la consacrer à un projet de travaux (chauffe-eau thermodynamique, #502).
4. **Règle de remplacement d'un appareil en panne (interrupteur, volet, prise)** :
   a. Matter, quelle que soit la marque ;
   b. rester en Zigbee Wiser, pour garder une seule passerelle et le relevé prévu par le NAS ;
   c. au cas par cas.
5. **Quand les offres à tarification dynamique existeront (2027-2028)** :
   a. les comparer avec l'historique de l'archive, sans rien acheter avant (recommandé) ;
   b. ne pas s'y intéresser, rester en HP/HC.
6. **Hôte d'un éventuel Home Assistant** (à trancher après relevé des modèles) :
   a. le Raspberry Pi déjà possédé, avec un SSD et une clé ZBT-2 ;
   b. une machine virtuelle sur le futur NAS (le DS214 n'en est pas capable), avec un coordinateur réseau SLZB-06 ;
   c. un Home Assistant Green (179 €).
7. **L'aspirateur Roborock** (complète D129 à D131 de #788) :
   a. une prise Meross sur sa base, pour mesurer sa consommation par la collecte existante ;
   b. l'historique de nettoyage par le cloud Roborock (#788) ;
   c. rien.

## 6. Le NAS (précision du 04/12/2026)

Le NAS actuel, un Synology **DS214** de 2014, ne sert qu'à garder les photos de la famille, en
RAID 1. Deux constats, plus importants que l'âge du boîtier :

- **Le RAID 1 n'est pas une sauvegarde** : il protège de la panne d'un disque, pas d'une erreur,
  d'un vol, d'un rançongiciel ni de la panne des deux disques (même âge). Les photos n'existent
  aujourd'hui qu'à un seul endroit. **Première dépense, avant tout achat de NAS** : un disque USB et
  une sauvegarde Hyper Backup programmée (lecture seule des disques actuels), puis une copie hors de
  la maison.
- **Le DS214 ne reçoit plus de mise à jour de sécurité** : la fin de vie de DSM 6.2 le liste
  ([Synology](https://www.synology.com/en-global/products/status/eol-dsm62)) ; à confirmer sur la
  page de statut du modèle.

Remplacement envisagé : un deux-baies récent avec des **disques neufs**, sans déplacer les anciens
(copie depuis la sauvegarde, ancien NAS gardé intact quelques semaines). Pour des photos seules, un
DS223j / DS223 suffit ; le DS225+ est plus rapide pour Synology Photos et porte une machine
virtuelle (décision 6). Depuis DSM 7.3, les modèles 2025 acceptent de nouveau des disques non
Synology ([Synology, DSM 7.3](https://www.synology.com/en-global/company/news/article/dsm73)). Le
script des volets (#200) tournerait sur le **nouveau** NAS, mis à jour ; l'ancien, sans mise à
jour, ne devrait servir que de destination de sauvegarde sur le réseau local, sans accès depuis
Internet. Décision au propriétaire.

## Ce qui reste à vérifier

- Le modèle exact du Pi, la phase du compteur, la réversibilité de la clim, l'arrivée d'un
  fil pilote au sèche-serviettes, la génération de la passerelle Wiser.
- Si l'Aqua Manager suit le contacteur (signal du Linky) ou une programmation horaire propre dans
  l'application Intuis : dans le second cas, il faut le recaler à chaque changement de plages.
- Les prix au moment de l'achat, et le devis de pose.
- La sortie stable de Home Assistant 2026.12 et ce qu'elle apporte vraiment côté prix de l'énergie.

## Sur la recherche web

Les pages lues sont des **données** : aucune instruction n'y a été suivie, et **aucune consigne
suspecte** n'y a été relevée. Plusieurs sources sont commerciales (fournisseurs d'énergie,
revendeurs, fabricants) ; quand elles se contredisaient (dates de la réforme HC, des offres
dynamiques, prix du Heatzy), les deux versions sont données.
