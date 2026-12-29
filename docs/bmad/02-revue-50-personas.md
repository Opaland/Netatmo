# 02 · Revue par 50 personas

*Application évaluée : v1.0 livrée + v1.1 en cours (coût HP/HC, météo/DJU, signature, calendrier,
cascade, verdict, projection, profils horaires, températures, rapport annuel, alerte, synthèse IA).*
Verdict : 👍 l'application répond déjà à son besoin principal, 👎 elle n'y répond pas encore.
La colonne « Besoin » renvoie aux codes de la synthèse (§ 9).

## 1. Foyer et famille

| # | Persona | Besoin principal | Verdict | Proposition concrète |
|---|---|---|---|---|
| 1 | **Cédric**, propriétaire à l'origine du projet | Comprendre pourquoi une année consomme plus (B2) | 👍 | Afficher sur la cascade N-1 → N la part « météo » (DJU) et la part « comportement » |
| 2 | Conjointe, gère le budget du foyer | Un chiffre en euros et un verdict (B1) | 👎 | Écran d'accueil = carte verdict en euros, le reste derrière un bouton « Détails » |
| 3 | Adolescent, chambre la plus chauffée | Savoir si « sa » pièce est en cause (B7) | 👎 | Classement des pièces en € sur le mois, avec l'écart à la moyenne de la pièce |
| 4 | Parent en télétravail, bureau chauffé en journée | Coût du télétravail (B7, B9) | 👎 | Profil horaire du bureau en semaine vs week-end, chiffré en € |
| 5 | Grand-parent hébergé l'hiver | Avoir chaud sans culpabiliser (B10) | 👎 | Afficher température mesurée vs consigne avant les kWh pour sa chambre |
| 6 | Parent qui gère vacances et absences | Vérifier que le mode absence a servi (B9, B11) | 👎 | Marquer les absences sur le calendrier thermique et signaler une conso anormale pendant l'absence |
| 7 | Membre frileux | Confort, pas économie (B10) | 👎 | Indicateur « jours sous 19 °C » par pièce, à côté de la conso |

## 2. Énergie et climat

| # | Persona | Besoin principal | Verdict | Proposition concrète |
|---|---|---|---|---|
| 8 | Analyste énergie | Normalisation DJU, signature (B2) | 👍 | Exposer pente (kWh/DJU) et température de non-chauffage par saison, avec intervalle de confiance |
| 9 | Thermicien / auditeur DPE | Isolation par pièce (B2, B12) | 👎 | Signature par pièce + kWh/m² (surface saisie) dans le rapport annuel |
| 10 | Conseiller France Rénov' | Avant / après travaux (B2, B12) | 👎 | Marqueur « travaux » daté et comparaison de signature avant / après |
| 11 | Militant sobriété | Impact CO₂ (B17) | 👎 | Facteur d'émission éditable (kgCO₂/kWh, valeur par défaut sourcée ADEME, à vérifier) |
| 12 | Ménage qui compare les offres | Choisir HP/HC, Base ou Tempo (B1, B9) | 👎 | Simulateur « même conso, autre tarif » sur les données horaires (Tempo : jours rouges à fournir, à vérifier) |
| 13 | Météorologue amateur, station Netatmo | Utiliser ses propres mesures (B2, B13) | 👍 | Choix de la source : station Netatmo ou Open-Meteo, et écart entre les deux affiché |

## 3. Technophiles et domotique

| # | Persona | Besoin principal | Verdict | Proposition concrète |
|---|---|---|---|---|
| 14 | Utilisateur Home Assistant | Ne pas dupliquer HA (B13) | 👍 | Rester une archive ; exporter un CSV / JSON importable dans les statistiques HA |
| 15 | Passionné Matter / Thread | Piloter volets et lumières (B14) | 👎 | Ne pas le faire ici : installer Home Assistant, garder l'appli en lecture |
| 16 | Propriétaire du Synology | Faire servir le NAS (B13) | 👎 | Conteneur « pont local » en lecture seule, chiffrant comme le collecteur |
| 17 | Utilisateur Hue (3 lampes) | Scènes et automatisations (B14) | 👎 | Hors sujet énergie : l'API locale du pont Hue et HA suffisent ; impact énergie négligeable à afficher |
| 18 | Utilisateur volets Wiser | Volets fermés la nuit = moins de pertes ? (B13) | 👎 | Corréler l'état des volets (lecture seule) avec la conso nocturne ; intégration Wiser **à vérifier** |
| 19 | Bricoleur Node-RED / MQTT | Brancher ses flux (B13) | 👎 | Format d'échange documenté (JSON chiffré) que tout outil local peut produire |
| 20 | Sceptique du cloud | Rien de lisible hors de chez lui (B6) | 👍 | Option « dépôt de données privé » et documentation de ce qui reste public |

## 4. UX et accessibilité

| # | Persona | Besoin principal | Verdict | Proposition concrète |
|---|---|---|---|---|
| 21 | Designer UX mobile | Moins de contrôles empilés (B4) | 👎 | Feuille « Réglages du graphique », glisser entre périodes, squelette de chargement |
| 22 | Senior de 78 ans | Lire sans effort (B4, B1) | 👎 | Respect du zoom système, police ≥ 16 px, mode « simple » = verdict + 3 chiffres |
| 23 | Personne malvoyante, lecteur d'écran | Graphiques accessibles (B4) | 👎 | `aria-label` résumant chaque graphique + tableau de données alternatif (ECharts `aria`) |
| 24 | Personne daltonienne | Distinguer HP / HC, pièces, années (B4) | 👎 | Palette sûre (testée deutéranopie / protanopie), motifs ou libellés directs, jamais la couleur seule |
| 25 | Possesseur d'un Android d'entrée de gamme | Fluidité (B5) | 👎 | Déchiffrement PBKDF2 une fois puis clé gardée ; données horaires chargées à la demande |
| 26 | Utilisateur iPhone (PWA Safari) | Que ça marche comme une appli (B5) | 👍 | Tester l'éviction du stockage par iOS et la reprise après 7 jours sans ouverture (à vérifier) |
| 27 | Résidence secondaire, réseau faible | Consulter hors ligne (B5) | 👍 | Indiquer la date de la dernière mise à jour en clair sur l'accueil |

## 5. Sécurité, vie privée, juridique

| # | Persona | Besoin principal | Verdict | Proposition concrète |
|---|---|---|---|---|
| 28 | Cryptographe / RSSI | Robustesse face à une attaque hors ligne (B6) | 👍 | Indicateur de robustesse, `rekey`, à terme Argon2id si WebCrypto le permet (non natif aujourd'hui) |
| 29 | DPO (RGPD) | Minimisation, données envoyées à l'IA (B6, B15) | 👎 | Registre : quelles données vont à Anthropic, Open-Meteo, Netatmo ; agrégats seulement, pas de nom de pièce si possible |
| 30 | Juriste (CGU Intuis) | Légitimité de l'accès (B3) | 👎 | Lire et citer les CGU (à vérifier), usage personnel, ne jamais publier les identifiants, demande d'accès officiel |
| 31 | Attaquant hypothétique (cambrioleur) | Déduire les absences (B6) | 👍 | Taille de fichier et heure de commit ne trahissent pas l'absence : commit à heure fixe, pas de fichier « présence » |
| 32 | Auditeur chaîne d'approvisionnement | Dépendances sûres (B3) | 👎 | Dependabot, versions figées, pas de CDN tiers au runtime, SRI si besoin |
| 33 | Membre du foyer attaché à sa vie privée | Ne pas être surveillé (B6) | 👎 | Pas de données horaires par chambre visibles par défaut ; principe affiché dans l'appli |

## 6. Développement, maintenance, exploitation

| # | Persona | Besoin principal | Verdict | Proposition concrète |
|---|---|---|---|---|
| 34 | Mainteneur | Être prévenu des pannes (B3) | 👍 | Alerte par issue livrée ; ajouter un contrôle « données de plus de 3 jours » côté appli |
| 35 | Contributeur open source | Démarrer vite (B8) | 👎 | `CONTRIBUTING`, données de démo à jour avec les nouveaux documents (hourly, weather) |
| 36 | Testeur QA | Non-régression visuelle (B3) | 👎 | Playwright sur les données de démo, captures de référence |
| 37 | SRE | Observabilité du job nocturne (B3, B11) | 👎 | Résumé du job (jours collectés, méthode retenue) dans le `GITHUB_STEP_SUMMARY` |
| 38 | Dev front, performance | Bundle et rendu (B5) | 👎 | ECharts importé à la carte, budget de taille en CI |
| 39 | Repreneur futur (bus factor) | Comprendre sans l'auteur (B8, B3) | 👎 | Ce dossier BMAD + ADR à jour ; scripts de vérification documentés |

## 7. Business et diffusion

| # | Persona | Besoin principal | Verdict | Proposition concrète |
|---|---|---|---|---|
| 40 | Installateur chauffagiste | Montrer l'effet d'un réglage (B12, B8) | 👎 | Rapport annuel PDF partageable ; pas de multi-clients avant v2 |
| 41 | Bailleur | Suivre un logement loué (B16, B1) | 👎 | Le consentement du locataire est requis (à vérifier juridiquement) : ne pas viser ce cas |
| 42 | Syndic de copropriété | Agréger plusieurs logements (B16) | 👎 | Hors cible : radiateurs individuels, données personnelles ; ne pas viser |
| 43 | Association de consommateurs / ALEC | Outil reproductible (B8, B12) | 👎 | Dépôt modèle + guide pas à pas, sans support promis |
| 44 | Fournisseur d'énergie | Conseils personnalisés (B1) | 👎 | Aucun partage ; l'outil reste côté consommateur |
| 45 | Chef de produit Intuis / Netatmo | Usage raisonnable de son backend (B3) | 👎 | Débit minimal documenté, User-Agent identifiable, ouverture d'un dialogue pour un accès officiel |

## 8. IA et données

| # | Persona | Besoin principal | Verdict | Proposition concrète |
|---|---|---|---|---|
| 46 | Data scientist | Détecter les anomalies (B11, B2) | 👎 | Règles déterministes d'abord (écart à la signature > 2σ), l'IA n'explique qu'après |
| 47 | Ingénieur LLM | Synthèse fiable (B15) | 👍 | Chiffres pré-calculés en entrée JSON, sortie structurée, vérification automatique des nombres cités |
| 48 | Sceptique de l'IA (coût, utilité) | Ne pas payer pour du texte creux (B15) | 👎 | IA optionnelle, désactivée sans secret ; mesurer si la synthèse est lue avant d'aller plus loin |
| 49 | Utilisateur qui veut « parler à ses données » | Poser des questions libres (B15) | 👎 | Chat avec sa propre clé seulement si la synthèse mensuelle a prouvé son utilité |
| 50 | Éthicien des données | Transparence de l'envoi à un tiers (B6, B15) | 👎 | Bouton « voir exactement ce qui a été envoyé » dans l'appli, à côté de la synthèse |

## 9. Synthèse : les 15 besoins principaux

Score = fréquence (nombre de personas citant le besoin dans la colonne « Besoin », comptée sur les
tableaux ci-dessus) × impact sur le cœur de mission, « comprendre et décider » (1 faible, 3 fort).
Égalité départagée par l'impact.

| Rang | Code | Besoin | Fréq. | Impact | Score | Couverture |
|---|---|---|---|---|---|---|
| 1 | B3 | Fiabilité et légitimité de la collecte (alerte, observabilité, dépendances, CGU) | 7 | 3 | 21 | v1.1 alerte faite ; v1.2 CI, Dependabot |
| 2 | B2 | Normalisation météo, DJU, signature énergétique | 6 | 3 | 18 | v1.1 en cours |
| 3 | B1 | Verdict et coût réel en euros (HP/HC, abonnement) | 5 | 3 | 15 | v1.1 en cours |
| 4 | B4 | Accessibilité et lisibilité (senior, lecteur d'écran, daltonisme, mobile) | 4 | 3 | 12 | v1.2 (E7) |
| 5 | B6 | Confidentialité : phrase de passe, `rekey`, métadonnées, transparence | 6 | 2 | 12 | v1.2 (E8) |
| 6 | B13 | Corrélation domotique **en lecture seule** (station, volets, capteurs) | 5 | 2 | 10 | Station en cours ; reste v1.3 conditionnel (E9) |
| 7 | B15 | Synthèse IA fiable et transparente | 5 | 2 | 10 | v1.1 en cours (mensuelle) |
| 8 | B5 | Performance et hors ligne sur téléphone modeste | 4 | 2 | 8 | v1.2 |
| 9 | B12 | Rapport annuel partageable, avant / après travaux | 4 | 2 | 8 | v1.1 en cours ; marqueur travaux v1.3 |
| 10 | B7 | Identifier la pièce responsable (cascade, classement en €) | 2 | 3 | 6 | v1.1 en cours |
| 11 | B9 | Profils horaires (télétravail, chauffe-eau en HC, simulateur de tarif) | 3 | 2 | 6 | v1.1 en cours ; simulateur v1.3 |
| 12 | B11 | Alertes d'anomalie proactives | 3 | 2 | 6 | v1.2 (règles déterministes) |
| 13 | B10 | Confort : température mesurée vs consigne | 2 | 2 | 4 | v1.1 en cours |
| 14 | B8 | Installation simple, reprise par un tiers | 4 | 1 | 4 | v2 |
| 15 | B16 | Plusieurs logements (bailleur, syndic) | 2 | 1 | 2 | Hors cible |

Non classés : B14 pilotage domotique (2 personas, impact 1), B17 CO₂ (1 persona).

**Biais du panel** : la famille « domotique » compte 7 personas sur 50, ce qui gonfle B13 ; la famille
« foyer » cite surtout des besoins à fort impact (B1, B7, B10) mais dispersés. À fréquence égale,
c'est la famille qui vit avec l'application tous les jours qui doit trancher.

## 10. Besoin mesuré : domotique

| Option | Personas pour | Personas contre / réservés | Lecture |
|---|---|---|---|
| **Pilotage** (volets Wiser, Hue) depuis l'application | 15, 17 (2) | 14, 20 ; réserves d'analyse : 28 (surface d'attaque), 34 (maintenance) | Besoin faible et déjà couvert par Home Assistant, l'appli Hue et l'appli Wiser. Piloter exige un agent local permanent et une surface d'attaque en écriture : **ne pas construire**. |
| **Corrélation en lecture seule** (état des volets, température intérieure, station) | 13, 14, 16, 18, 19 (5) | 20 (sous réserve de chiffrement) | Besoin réel mais secondaire. Seule la question « fermer les volets la nuit réduit-il la conso ? » relie directement la domotique à l'énergie. |
| Hue, CPL, box | 17 | — | Consommation négligeable face au chauffage ; aucune valeur d'analyse. Exclure. |

**Recommandation** : (1) pas de pilotage dans l'application ; (2) si le propriétaire veut piloter,
installer **Home Assistant** (open source) sur le Synology via Container Manager (compatibilité du
modèle **à vérifier**), qui sait parler **Matter** (le standard ouvert, sur Wi-Fi/Ethernet ou
**Thread**), **Zigbee** (via une clé USB, passage USB sous DSM **à vérifier**), l'API locale du pont
**Hue**, et peut-être **Wiser** (intégrations communautaires selon la gamme : **à vérifier**) ;
(3) avant tout pont, **mesurer** : relever à la main l'heure de fermeture des volets pendant 4 semaines
d'hiver et comparer la conso nocturne. Si l'écart dépasse le bruit (signature ± 2σ), construire le pont
en lecture seule (E9). Sinon, s'arrêter là.

## 11. Besoin mesuré : IA

| Fonction IA | Pour | Contre | Valeur réelle | Décision |
|---|---|---|---|---|
| Synthèse mensuelle rédigée (chiffres pré-calculés, texte par l'IA) | 1, 2, 47 | 48, 50 (sous conditions) | Moyenne : traduit les graphiques en phrases pour la famille. Utile si courte et exacte. | **Garder** (v1.1), en mesurer la lecture sur 3 mois |
| Détection d'anomalies par LLM | — | 46, 48 | Faible : des règles statistiques font mieux, moins cher, de façon testable | **Non** : règles déterministes, l'IA peut seulement les commenter |
| Chat libre dans l'appli avec la clé de l'utilisateur | 49 | 29, 48, 50 | Faible à moyenne : séduisant, peu utilisé, risques (clé dans le navigateur, données envoyées) | **Reporter** : conditionné au succès de la synthèse |
| Prévisions par LLM | — | 8, 46 | Nulle : la régression sur la signature + météo prévue suffit | **Non** |

**Ce qui vaut vraiment la peine** : l'IA comme rédactrice d'un résumé dont tous les nombres viennent
du code, avec affichage de ce qui a été envoyé. Le reste (anomalies, prévisions) relève de statistiques
simples, déjà en cours.

## 12. Personas ajoutés

Le panel s'agrandit sans retirer personne (`docs/PROJET.md` § 5). Les personas 51 et 52 ont été
ajoutés par la [revue v1.2](revues/v1.2.md) pour l'écran Paramètres ; les personas 53 à 62 par le
[cadrage v1.4](revues/v1.4-cadrage.md), pour couvrir des regards absents : domotique locale, location,
aidant, électricité, pompe à chaleur, recherche, langage clair, voiture électrique, droit du
numérique, design system. Le verdict porte sur l'application v1.3.

| # | Persona | Famille | Besoin principal | Verdict | Proposition concrète |
|---|---|---|---|---|---|
| 51 | Propriétaire qui reconfigure depuis son téléphone | IA et données | Renouveler un secret sans le site GitHub | 👍 | Liste des secrets avec date, jamais les valeurs (livré, S-8.4) |
| 52 | Attaquant XSS / extension malveillante | IA et données | Une surface d'injection pour voler le jeton | 👍 | CSP stricte puis Trusted Types (livrés, S-8.5, S-8.9) |
| 53 | Intégrateur Home Assistant et Zigbee | Technophiles et domotique | Faire entrer des capteurs locaux (ouverture, prises, sondes) dans l'archive | 👎 | Étude HA + Zigbee (hôte, clé, capteurs utiles), puis import chiffré des statistiques HA |
| 54 | Locataire équipé de radiateurs Intuitiv | Business et diffusion | Suivre son chauffage sans être titulaire du Linky ni du contrat | 👎 | Mode locataire : prix moyen saisi, cartes Linky masquées avec explication, rapport limité à la période du bail |
| 55 | Aidant à distance d'un parent âgé vivant seul | Foyer et famille | Être prévenu si le logement d'un proche reste froid, sans le surveiller | 👎 | Alerte « froid prolongé » par issue GitHub, sur consentement, sans valeur ni nom de pièce |
| 56 | Électricien | Énergie et climat | Relier puissance, délestage et contacteurs pour conseiller le bon calibre | ➖ | Compter les délestages par pièce et les rapprocher du pic Linky ; afficher le mode du contacteur |
| 57 | Candidat à la pompe à chaleur | Énergie et climat | Savoir ce que coûterait le même confort avec une PAC air-air | 👎 | Estimation PAC à partir de la signature et d'un COP saisi, hypothèses affichées |
| 58 | Chercheur en thermique du bâtiment | IA et données | Des séries horaires propres (énergie, températures, ouvertures) pour caler un modèle | ➖ | Relevé horaire des fenêtres ; export de recherche anonymisé |
| 59 | Personne dyslexique ou avec des troubles cognitifs | UX et accessibilité | Comprendre sans décoder du jargon | 👎 | Mode simple écrit en langage clair (FALC) avec glossaire au toucher |
| 60 | Conducteur de voiture électrique | Énergie et climat | Savoir ce que la recharge coûterait selon l'offre et si le compteur tient | 👎 | Simulateur de recharge : kWh par semaine, plage horaire, effet sur l'offre et le pic |
| 61 | Avocate en droit du numérique | Sécurité, vie privée, juridique | Que les données d'occupation soient traitées comme sensibles | 👎 | Minimisation (présence non conservée), regroupement des chambres, analyse d'impact courte |
| 62 | Responsable de design system | UX et accessibilité | Des jetons et des composants communs plutôt que des styles vue par vue | 👎 | Inventaire des composants et jetons en v1.4, base du design system v1.6 |

## 13. Personas ajoutés en fin de v1.6

Ajoutés par la [revue de fin de v1.6](revues/v1.6.md) pour couvrir ce que la refonte et les retours du
propriétaire ont fait apparaître : coût total avec un poêle, nouveaux usages électriques (photovoltaïque,
climatisation, voiture électrique mesurée, tableaux), contrat de la PWA, lecture à 200 %, pièce hors
ligne, exigence de test et installation pour un proche. Le panel passe à **72 personas**. Le verdict
porte sur l'application v1.6 ; chaque persona a son issue (« Persona #N · … », jalon v1.6).

| # | Persona | Famille | Besoin principal | Verdict v1.6 | Proposition concrète | Issue |
|---|---|---|---|---|---|---|
| 63 | Propriétaire d'un poêle à bois | Énergie et climat | Connaître le vrai coût du chauffage, bois compris, et ne pas lire une « économie » qui n'est qu'un transfert vers le poêle | 👎 | Stères achetés et prix saisis, coût total chauffage + bois sur l'Accueil | #373 |
| 64 | Candidat au photovoltaïque sur abris de jardin | Énergie et climat | Savoir quelle puissance poser sur les abris, quelle part serait autoconsommée et si une batterie vaut la peine | ➖ | Simulateur « Et avec des panneaux ? » dans Outils, sur la courbe 30 min et l'ensoleillement du lieu | #374 |
| 65 | Propriétaire d'une climatisation réversible non connectée | Énergie et climat | Voir ce que la clim coûte en été et en mi-saison, alors qu'aucune API ne la lit | ➖ | Une pince sur son circuit, rôle « climatisation » dans ⚙ Sources | #375 |
| 66 | Électricien qui lit les tableaux électriques | Énergie et climat | Relier chaque circuit du tableau à ce qui est mesuré, et voir ce qui ne l'est pas | ➖ | Inventaire des tableaux et carte de couverture (mesuré, estimé, inconnu) | #376 |
| 67 | Utilisateur qui ne veut aucun rechargement surprise (PWA) | UX et accessibilité | Que l'appli installée ne se recharge jamais d'elle-même, et pouvoir la remettre d'aplomb sans perdre sa clé | 👍 | Garder ce contrat : un test le tient (bandeau vu rouge avec skipWaiting) | #377 |
| 68 | Personne qui lit à 200 % en contraste élevé sur un vieux téléphone | UX et accessibilité | Tout lire à 200 % de texte et en contraste élevé sur un écran de 360 px, sans mot coupé ni texte recouvert | 👎 | Pièces lisible à 200 %, et un invariant « textes qui se chevauchent » dans le balayage | #378 |
| 69 | Propriétaire qui découvre une pièce « hors ligne » | Foyer et famille | Comprendre ce que la pièce muette change aux chiffres, et quoi faire | 👎 | Un seul périmètre écrit dans le verdict, la jauge et les tuiles | #379 |
| 70 | Testeur QA exigeant (balayage e2e) | Développement, maintenance, exploitation | Que la CI attrape ce qu'un humain voit en ligne, sur toutes les pages et tous les cas limites | 👍 | Invariant de chevauchement, signal « prête » qui attend toutes les cartes, captures de référence régénérées | #380 |
| 71 | Propriétaire d'une voiture électrique qui recharge en heures creuses | Énergie et climat | Voir la recharge réelle, son coût et si elle tombe bien en heures creuses, pas seulement une simulation | ➖ | Pince sur le circuit de la borne, recharge comptée par nuit et part en heures creuses | #381 |
| 72 | Aidant qui installe la vue Proche à un parent | Foyer et famille | Installer en cinq minutes, sur le téléphone du parent, une vue simple qui ne se perd pas | 👍 | Journal des incidents lisible depuis la vue Proche | #382 |

**Fiches.**

- **63 · Propriétaire d'un poêle à bois** — Chauffe le séjour au bois l'hiver et a arrêté le radiateur de la cuisine ; achète ses stères à l'automne. Il lit l'Accueil et veut que « moins d'électricité » ne soit pas pris pour « moins cher ».
- **64 · Candidat au photovoltaïque sur abris de jardin** — Deux abris de jardin orientés plein sud, une toiture libre ; il hésite entre 3 et 6 kWc et se demande si une batterie se rembourse avec un profil de consommation surtout hivernal.
- **65 · Propriétaire d'une climatisation réversible non connectée** — Une clim réversible posée il y a deux ans, sans module connecté ; il sait qu'elle tourne l'été et en mi-saison, mais ne la voit nulle part dans l'appli.
- **66 · Électricien qui lit les tableaux électriques** — Ouvre le tableau avant de conseiller : quel circuit porte quoi, lequel est mesuré par une pince, lequel ne l'est par rien. Lit les puissances en kVA et les délestages sans traduction.
- **67 · Utilisateur qui ne veut aucun rechargement surprise (PWA)** — A installé l'appli sur l'écran d'accueil ; un rechargement au milieu d'une lecture, ou une page « rechargez » après une mise à jour, lui fait perdre confiance.
- **68 · Personne qui lit à 200 % en contraste élevé sur un vieux téléphone** — Téléphone de cinq ans, texte du système à 200 %, contraste élevé. Ne fait pas défiler à l'horizontale et repère tout de suite un mot coupé ou un chiffre recouvert.
- **69 · Propriétaire qui découvre une pièce « hors ligne »** — Ouvre l'appli un matin et lit « hors ligne depuis le 5 nov. » sur une chambre. Veut savoir si les chiffres de l'Accueil sont encore justes et ce qu'il doit faire.
- **70 · Testeur QA exigeant (balayage e2e)** — Ne croit un test que s'il l'a vu rouge ; lance le balayage sur tous les jeux de données, compare la démo et le site publié, et lit chaque échec attendu.
- **71 · Propriétaire d'une voiture électrique qui recharge en heures creuses** — Recharge sa voiture la nuit en heures creuses sur une prise renforcée ; veut le coût réel par mois et la preuve que la recharge ne déborde pas en heures pleines.
- **72 · Aidant qui installe la vue Proche à un parent** — Installe l'appli sur le téléphone de sa mère : premier lancement, vue simple, invitation par QR ; veut que sa mère ne se perde jamais et qu'il sache si le logement reste froid.

## 14. Personas ajoutés le 29/12/2026

Ajoutés à la demande du propriétaire, après une relecture des 72 personas face à la v3.5.3 : la liste
couvrait bien la technique et l'énergie, peu la santé, l'été, les petits budgets et ce qui se passe hors de
l'application (la nuit, sur un autre appareil, si le propriétaire n'est plus là). Le panel passe à
**81 personas**. Verdicts rendus sur le code et la démonstration, sans vraies données ni vrai téléphone ;
➖ = répond en partie. La dernière colonne est la fiche du persona ; le récit est après la proposition.

| # | Persona | Famille | Besoin principal | Verdict v3.5.3 | Proposition concrète | Issue |
|---|---|---|---|---|---|---|
| 73 | Foyer au budget serré qui baisse le chauffage | Foyer et famille | Payer moins sans vivre dans le froid, et savoir quand l'économie est une privation | 👎 | Dire sous le verdict quand la baisse vient de pièces restées froides (#1195) | #1204 |
| 74 | Personne asthmatique ou allergique | Foyer et famille | Savoir quelles pièces restent humides avant que des moisissures s'installent | 👎 | Même verdict sur 90 jours pour les pièces de vie qui ont un module (#1196) | #1205 |
| 75 | Occupant d'une chambre sous les toits l'été | Foyer et famille | Savoir quelles pièces surchauffent, combien de temps, et si la nuit les rafraîchit | 👎 | Heures trop chaudes par pièce, jour et nuit, comparées à l'été précédent (#1197) | #1206 |
| 76 | Membre du foyer qui passe d'un appareil à l'autre | Foyer et famille | Retrouver sur l'ordinateur ce qui a été saisi sur le téléphone | 👎 | Un export chiffré des saisies, relu sur l'autre appareil (#1194) | #1207 |
| 77 | Proche qui reprend la maison sans connaître GitHub | Foyer et famille | Savoir ce qui tourne, où, ce que cela coûte et comment l'arrêter ou le garder | 👎 | Une fiche de deux pages à imprimer, sans aucun secret (#1198) | #1208 |
| 78 | Personne réveillée par une notification | UX et accessibilité | Recevoir les alertes utiles sans être dérangée la nuit | ➖ | Une plage calme par appareil (#1199) | #1209 |
| 79 | Personne qui lance les lessives | Énergie et climat | Savoir si c'est le bon moment pour lancer une machine, et ce que l'attente rapporte | ➖ | La plage en cours ou la prochaine, et le gain en euros (#1200) | #1210 |
| 80 | Foyer équipé d'un Linky, sans radiateurs Intuis | Business et diffusion | Suivre sa facture et sa veille avec son seul compteur | 👎 | Une étude avant de construire : quels écrans tiennent avec le seul Linky (#1202) | #1211 |
| 81 | Personne qui commande son téléphone à la voix ou au contacteur | UX et accessibilité | Atteindre chaque commande sans toucher l'écran, en disant le mot affiché | 👍 | Activer la règle dans le balayage (#1201) | #1212 |

**Fiches.**

- **73 · Foyer au budget serré qui baisse le chauffage** — Baisse les radiateurs dès que la mensualité monte. Lit « moins que d'habitude » comme une bonne note, alors que le salon est resté à 16 °C. Constat : le verdict félicite une baisse sans regarder la température des pièces.
- **74 · Personne asthmatique ou allergique** — Respire mal dans une pièce qui condense. Veut savoir où aérer et si cela a suffi, pas recevoir un avis médical. Constat : l'humidité n'est suivie que dans une cave ; une pièce de vie n'a qu'une moyenne.
- **75 · Occupant d'une chambre sous les toits l'été** — Dort mal pendant les vagues de chaleur. Hésite entre fermer les volets, aérer la nuit et isoler les combles. Constat : aucun écran ne compte les heures trop chaudes : le confort n'est jugé que l'hiver.
- **76 · Membre du foyer qui passe d'un appareil à l'autre** — Saisit une facture sur le téléphone, veut la comparer le soir sur grand écran et trouve une page vide. Constat : factures, travaux, gestes, budget et mensualités restent sur l'appareil ; la sauvegarde chiffrée ne les contient pas.
- **77 · Proche qui reprend la maison sans connaître GitHub** — N'a jamais ouvert GitHub. Doit reprendre la maison du jour au lendemain et ne sait pas que l'appli existe, ni que l'historique dépend d'une phrase. Constat : la reprise n'est écrite que pour un développeur ; rien n'aide à transmettre la phrase de passe.
- **78 · Personne réveillée par une notification** — Dort avec le téléphone à côté du lit. Au deuxième réveil avant l'aube, elle coupera toutes les notifications, y compris celle du froid. Constat : on choisit quelles alertes recevoir, pas à quelle heure ; la collecte part avant l'aube.
- **79 · Personne qui lance les lessives** — Lance trois ou quatre cycles par semaine entre deux occupations. Veut une réponse en une ligne, et savoir quand le gain ne vaut pas l'attente. Constat : les prises donnent les kWh par jour et le contrat ses plages, mais rien ne dit « maintenant » ni « à partir de ».
- **80 · Foyer équipé d'un Linky, sans radiateurs Intuis** — A vu l'appli chez un proche. Chauffage au gaz ou radiateurs ordinaires, un Linky, parfois deux prises connectées. Constat : la collecte s'arrête sans identifiants Intuis.
- **81 · Personne qui commande son téléphone à la voix ou au contacteur** — Mains qui tremblent ou bras immobilisé. Dit « Toucher Pièces » et attend que l'onglet s'ouvre ; un glisser sans autre moyen l'arrête. Constat : 63 pages mesurées sans écart entre le mot affiché et le nom lu, mais aucun test ne le garde ; aucun essai sur un vrai téléphone.

**Les 72 autres, relus sur la v3.5.3.** Un seul verdict change depuis la
[revue de la v3.2](revues/v3.2.md) : l'électricien qui lit les tableaux (66) passe de ➖ à 👍, l'inventaire des tableaux et la
couverture de mesure étant livrés (#1054, #1066). Le total est de 56 👍, 18 ➖ et 7 👎 sur 81. Ce n'est pas une
revue de fin de version : le besoin restant de chacun est écrit en tête de sa fiche GitHub.

**Personas proches, gardés.** 56 et 66 (électriciens), 60 et 71 (voiture électrique), 36 et 70 (testeurs),
55 et 72 (aidants) se recouvrent en partie : les juger ensemble évite de compter deux fois le même besoin.
Aucune voiture électrique n'est prévue dans ce foyer (#350) : 60 et 71 ne pèsent que pour d'autres foyers.

**Envisagés, non retenus.** Lecteur non francophone et acheteur ou vendeur du logement (aucun besoin constaté) ;
enfant (couvert par 3 et 59) ; responsable du budget de l'IA (couvert par 48) ; foyer dont les heures creuses
changent (couvert par 12 et 56).
