# Historique des versions

## v3.10.4 — 2 janvier 2027 : ce qui n'est pas mesuré le dit

### Application

#### Bugs corrigés

- **Rapport anonymisé d'une première année** : un chauffe-eau sans relevé sur la période s'écrit « non mesuré »
  dans le tableau, et non 0 (#1241).
- **En-tête** : sur un écran de 360 px, une longue étiquette d'état (« Données du 1er janv. · à renouveler »)
  passe à la ligne au lieu de déborder.
- **Journée type** : les dates affichées sont celles des heures relevées, non celles de la période demandée
  (#1241).
- **Alerte froid** : quand un autre onglet a déjà rempli la limite de pièces, la case refusée le dit (#1241).
- **Emporter mes saisies** : un tableau électrique dont seul l'ancien nom d'un disjoncteur diffère n'est plus
  dit différent (#1241).

## v3.10.3 — 1er janvier 2027 : la CI passe la nouvelle année

### Moteur (collecteur)

#### Bugs corrigés

- **Nuit de l'IA** : un test lisait la date réelle et rougissait en janvier (#1248).
- **Démos d'essai** : trois d'entre elles dépendaient de la saison et auraient fait rougir la CI au printemps,
  en été ou en novembre ; elles gardent une date d'hiver, et leurs parcours la lisent (#1249).

#### Enablers techniques

- **Durées de la CI** : l'étape la plus longue n'a plus son minimum tiré d'un run annulé (#1241).

### Application

#### Bugs corrigés

- **Pièces trop chaudes l'été** : un écart de fin de nuit qui repose sur une seule nuit le dit (#1241).
- **Heures creuses** : « Faire expliquer ce changement » dit que rien n'a été envoyé quand les plages ont été
  effacées dans un autre onglet (#1241).

## v3.10.2 — 31 décembre 2026 : six petits défauts

### Moteur (collecteur)

#### Bugs corrigés

- **Index Linky** : une date qui ne désigne qu'un jour (« 25/12/2024 ») est remise en forme, et une réponse
  illisible ne compte plus comme l'année déjà demandée (#1241).

#### Enablers techniques

- **Durées de la CI** : un run annulé n'entre plus dans le minimum (#1241).

### Application

#### Bugs corrigés

- **Pièces trop chaudes l'été** : la comparaison avec l'an dernier prend le capteur qui a le plus de jours communs
  (#1241).
- **Voiture électrique** : la puissance souscrite est datée du dernier jour de la courbe, et non dite
  d'aujourd'hui (#1241).
- **Quelle offre ?** : sans contrat saisi, le choix dit que 9 kVA sont supposés (#1241).

## v3.10.1 — 30 décembre 2026 : le froid et le bois comptés juste

### Moteur (collecteur)

#### Bugs corrigés

- **Module extérieur de la station muet** : ses jours restaient sans température, et manquaient aux degrés-jours et à
  « Le logement face au froid ». Open-Meteo les comble, y compris les jours passés ; la mesure de la station reprend
  la place si elle arrive plus tard.

### Application

#### Bugs corrigés

- **Bois du poêle** : quand trop peu de soirs de feu sont trouvés pour le bois de la saison, il est réparti selon les
  degrés-jours, au lieu d’aller tout entier à ces quelques soirs. « Flambées du poêle » le dit (D214).
- **Isolation, à titre indicatif** : aucun W/°C ni avis quand le chauffage ne suit pas nettement le froid.

## v3.10.0 — 30 décembre 2026 : les pièces trop chaudes l'été

### Moteur (collecteur)

#### Nouveautés : enablers

- La démonstration contient deux épisodes de chaleur fictifs, en août 2025 et juillet 2026 (#1197).

### Application

#### Nouveautés : fonctionnalités

- **Pièces trop chaudes l'été** (Pièces, puis Air et confort) : par pièce, les heures au-dessus de 28 °C le jour et de
  26 °C la nuit, comparées à l'été précédent sur les mêmes jours relevés, la température la plus haute et l'écart avec
  dehors en fin de nuit. Un jour sans relevé n'est jamais compté comme frais (#1197, D213).

## v3.9.5 — 30 décembre 2026 : recharger et restaurer sans risque

### Moteur (collecteur)

#### Bugs corrigés

- **Branche des données après une restauration** : la copie refusée dit pourquoi (un mois mis de côté par la
  restauration) et comment en sortir ; le README aussi. Elle est refusée aussi quand un mois est revenu sans tous ses
  jours (#1188, D212).

### Application

#### Bugs corrigés

- **Recharger l'application** : si le réseau tombe en plein rechargement, l'appli se répare seule à son retour, et ne
  parle plus à tort d'une version « activée dans un autre onglet » (#649).
- **Lecteur d'écran** : les graphiques par jour disent « du 1er nov. au 8 nov. » au lieu de « de 1 nov. à 8 nov. »
  (#865).

## v3.9.4 — 30 décembre 2026 : un jour sans relevé n'est pas un jour à zéro

### Application

#### Bugs corrigés

- **Historique et Pièces** : une période ou une pièce sans aucun relevé affiche « non mesuré », plus « 0 kWh ».
- **Rapport annuel** : le froid de l'année est celui de toute l'année, et son évolution ne porte que sur les jours
  connus les deux années.
- **Rapport anonymisé** : il donne les mêmes chiffres que le rapport complet ; une première année n'est plus comparée
  à rien.
- **Journée type** : la courbe est la moyenne des jours relevés ; elle était trop basse en début de mois.
- **Absences** : un jour sans relevé n'est plus compté comme une économie, ni un jour compté deux fois.
- **Lecteur d'écran** : le résumé d'un graphique nomme les séries qu'il ne détaille pas.
- **Export recherche** : une heure du compteur à moitié relevée n'est plus écrite.

## v3.9.3 — 30 décembre 2026 : le bon prix, le bon rythme

### Application

#### Bugs corrigés

- **Facture prévue** : chaque année passée est ramenée à votre rythme actuel avant d'en faire la moyenne. Un foyer qui
  a beaucoup baissé sa consommation n'est plus prévu trop haut (#1184, D209).
- **Facture prévue** : un prix annoncé pour l'hiver compte pour les kWh de l'hiver, pas comme un jour moyen.
- **Quelle offre ?** : avec un contrat Base, l'écart est compté depuis Base, et non depuis les heures pleines /
  creuses.
- **Chauffe-eau** : le surcoût des heures pleines et l'eau chauffée pendant une absence sont comptés au prix de chaque
  jour, même si le contrat a changé depuis (#1190).
- **Panneaux solaires, plannings, nouveau tarif** : le jour d'un changement de contrat, les montants suivent le
  nouveau (#1190).
- **Mes propres prix** : sans « prix unique », les jours sans détail suivent votre part d'heures creuses, et non le
  premier des deux prix.

## v3.9.2 — 30 décembre 2026 : deux onglets, aucune saisie perdue

### Application

#### Bugs corrigés

- **Tableau électrique, deux onglets** : renommer un disjoncteur dans l'un et changer son calibre dans l'autre ne crée
  plus deux lignes (#1190).
- **« Enregistrer pour le foyer »** envoie aussi ce qu'un autre onglet vient d'ajouter : tableau, plan, bois,
  localisation, heures creuses (#1190).
- **Localisation et toits** : ce que vous tapez pendant l'envoi n'est plus effacé.
- **Heures creuses** : une plage refusée reste dans le formulaire, même après un changement de page (#1190).
- **Radiateurs arrêtés et alerte froid** : un onglet n'efface plus le choix fait dans un autre.
- **Emporter mes saisies** : le message nomme un changement qui n'a pas pu être gardé, donc absent du fichier ;
  l'ouverture d'un fichier fait avec une autre clé prévient qu'elle peut prendre quelques secondes (#1190).

## v3.9.1 — 30 décembre 2026 : alertes sans répétition, relevés gardés

### Moteur (collecteur)

#### Bugs corrigés

- **Alerte « Appareil injoignable »** : quand un appareil sur deux répond de nouveau, ou après une nuit où tout n'a
  pas pu être lu, le téléphone n'est plus prévenu une seconde fois. L'issue a une ligne par type d'appareil et par
  premier jour (#1190).
- **Alerte froid** : si le réglage est illisible une nuit, l'issue dit quand même ensuite qu'une lettre désigne une
  autre pièce (#1190).
- **Index Linky** : une date écrite avec des barres (2026/09/02), gardée avant la 3.8.7, est remise en forme et son
  relevé est conservé (#1190).
- **Consommation Intuis** : une nuit où Intuis ne répond qu'en partie, un 0 ne remplace plus une valeur déjà
  enregistrée (#1150).
- **Station Netatmo** : une réponse illisible pour un module n'arrête plus les relevés à l'heure des autres.

### Application

#### Bugs corrigés

- **Qualité des appareils** : une date d'index mal écrite n'empêche plus l'écran de s'afficher (#1190).

## v3.9.0 — 30 décembre 2026 : emporter ses saisies

### Application

#### Nouveautés : fonctionnalités

- **Emporter mes saisies** : factures, travaux, gestes, absences, budget, contrat… dans un fichier chiffré, à reprendre sur
  un autre appareil ou à une nouvelle adresse du site. L'appli montre ce qui diffère et ne remplace que ce que vous activez.
  Le jeton GitHub, la phrase de passe et l'abonnement aux notifications n'y sont jamais (#1194, D206).

## v3.8.8 — 30 décembre 2026 : la bonne ligne, la bonne raison

### Application

#### Bugs corrigés

- **Deux onglets ouverts** : le plan, le tableau électrique, les heures creuses et la localisation gardent ce qui est saisi
  dans chacun. Si la limite d'un écran est dépassée, l'appli dit que ce n'est pas enregistré et garde la saisie (#1190).
- **Accueil** : une pièce écartée du verdict l'est pour sa vraie raison, « hors ligne l'an dernier » et « trop de jours sans
  relevé » compris (#1190).
- **Le jour d'un changement de contrat**, « Économies possibles », « Je pars quelques jours » et la ligne « Intuis indique »
  suivent le nouveau contrat sans attendre le relevé du lendemain (#1190).
- **Consommation en détail** : une chambre arrêtée exprès ne fait plus compter 0 pour tout le groupe « Chambres » (#1190).
- **Impression** : « Le logement face au froid » ne finit plus par une feuille blanche (#1190).
- **Vue simple** : un seul jour manquant en début de mois ne fait plus dire le thermomètre muet (#1190).
- **Mes gestes** : si l'autre onglet vient de remplir la liste, l'écran dit que le geste n'est pas noté (#1190).

## v3.8.7 — 30 décembre 2026 : première collecte et alertes plus sûres

### Moteur (collecteur)

#### Bugs corrigés

- **Première récupération de l'historique à l'heure** : une période refusée par Intuis ne bloque plus l'année ; elle est
  redemandée les nuits suivantes (#1190, D205). Une installation déjà bloquée doit relancer « Récupérer tout l'historique ».
- **Alertes « Jeton à renouveler », « IA bloquée » et « Appareil injoignable »** : un problème réglé sur deux est dit dans
  l'issue, et son retour prévient de nouveau (#1190).
- **« IA bloquée »** se ferme quand la clé Claude est retirée, en disant que l'IA n'est plus configurée (#1190).
- **Alerte froid** : une pièce muette puis revenue n'est plus annoncée deux fois ; l'issue dit quand une lettre passe à une
  autre pièce (#1190).
- **Index Linky** : une date mal écrite est ignorée ; elle arrêtait la lecture des index (#1190).

## v3.8.6 — 30 décembre 2026 : impression, retour et clavier

### Application

#### Bugs corrigés

- **Impression** : les barres de parts, « D'où vient l'écart » et les repères d'incidents gardent leur couleur ; un tableau
  large tient dans la feuille sans perdre sa dernière colonne ; une longue carte ne laisse plus une première feuille
  presque vide.
- **Bouton Retour** : la page revient là où on l'avait laissée, et une fenêtre ouverte se ferme avec sa page.
- **Clavier et lecteur d'écran** : un bouton qui disparaît après l'appui laisse le focus au titre de sa carte ou de la page ;
  le résultat de la sauvegarde chiffrée, échec compris, est annoncé.
- **Tableaux de valeurs** : toutes les colonnes ont un nom.

## v3.8.5 — 30 décembre 2026 : deux onglets, hors ligne : plus de saisie perdue

### Application

#### Bugs corrigés

- **Deux onglets ouverts** ne s'effacent plus leurs saisies : contrat, prix, factures, bois, absences, gestes, travaux. Le
  délai de verrouillage, le thème et le profil locataire valent aussitôt dans tous les onglets.
- **Sauvegarde chiffrée** : elle se fait aussi hors ligne, en disant ce qui manque et que les copies peuvent être d'âges
  différents ; elle est refusée si un fichier annoncé manque ou ne s'ouvre pas avec la phrase en cours (#1190, D204).
- **Site en panne** : il n'est plus pris pour un site sans données, et une coupure au déverrouillage est expliquée.
- **Paramètres** : quand GitHub ne répond pas, c'est dit, sans accuser le jeton ; un réglage que le navigateur n'a pas pu
  enregistrer est signalé et retenté.
- **Soirs volets fermés** : le fichier se réimporte après un passage par un tableur français ; un fichier au mois d'abord est
  refusé, et les lignes écartées sont comptées.

## v3.8.4 — 30 décembre 2026 : la bonne raison, la bonne année

### Application

#### Bugs corrigés

- **« Cette semaine »** nomme les bonnes années au passage du nouvel an (« 2025–2026 »), comme les jours manquants d'une
  période à cheval sur deux années.
- **Sur « 12 mois »**, la station, les volets et le refroidissement écrivent les mêmes dates que les autres cartes quand un
  29 février tombe dedans.
- **Vue simple** : une pièce écartée l'est pour sa vraie raison, y compris une chambre du groupe « Chambres » ; la
  température du jour et la moyenne du mois viennent du même thermomètre, et un radiateur muet n'est plus dit « Il fait
  bon ».
- **« Expliquer un mois »** ne dit plus « plus mesurée » d'une pièce qui était hors ligne un an plus tôt et répond
  aujourd'hui.
- **« Ma journée »** compte le même nombre de radiateurs mesurés dans la vue par pièce et dans la vue « Chambres », même
  quand une chambre est arrêtée exprès (#1190).

## v3.8.3 — 30 décembre 2026 : des prix et un budget justes au passage de l'année

### Application

#### Bugs corrigés

- **Budget** : l'alerte de décembre ne passe plus dans la nouvelle année ; la première année, la fin d'année est estimée au
  rythme des jours relevés.
- **Contrat et prix** : le prix « aujourd'hui » et le contrat en vigueur sont ceux du jour, sur tout l'écran ; hors ligne,
  l'écran dit que les tarifs officiels n'ont pas été lus, sans changer le contrat enregistré (#1190).
- **Simulateurs solaire et chauffe-eau** : une valeur seulement proposée n'est plus enregistrée comme saisie. Un prix déjà
  gardé à tort s'efface en vidant le champ.
- **Chauffe-eau** : un seul jour ne fait plus un mois sous le seuil.
- **Recouper avec une facture** : « Comment c'est calculé » dit le calcul fait et nomme les prix qui servent vraiment.

## v3.8.2 — 30 décembre 2026 : des alertes et des textes plus justes

### Moteur (collecteur)

#### Bugs corrigés

- **Alerte froid prolongé** : un même froid n'est annoncé qu'une fois, avec la date de son premier jour ; l'issue dit quand
  une pièce s'est réchauffée ou quand une autre a pris sa place.
- **Notification** : un document mis de côté n'est plus annoncé comme une nuit perdue.
- **Veille en hausse** : l'alerte ne dit plus, en se fermant, que la veille est redescendue quand elle a seulement duré.
- **Analyse du mois** : les kWh en heures creuses et en heures pleines sont nommés, et seulement quand on peut les
  distinguer ; l'IA ne peut plus les intervertir.
- **Textes de l'IA** : un texte impossible à écrire n'empêche plus les autres, et une prise nommée « chauffe-eau » ne bloque
  plus l'analyse.
- **Changer la phrase de passe** ne fait plus oublier ce que l'IA a dépensé lors d'une nuit non enregistrée (#1190).

### Application

#### Bugs corrigés

- **Alerte froid** : les réglages précisent que la date du premier jour froid est publique.

## v3.8.1 — 30 décembre 2026 : une collecte qui rattrape son retard

### Moteur (collecteur)

#### Bugs corrigés

- **Après un arrêt de plusieurs jours**, la collecte repart du dernier jour gardé : ni les jours ni les heures ne restent
  vides. Une vieille période refusée par Intuis n'empêche pas de recevoir les heures récentes (D203).
- **Courbe Linky** : une courbe publiée avec plus de 3 jours de retard est encore lue, jusqu'à 10 jours, sans qu'un vieux
  jour refusé par Enedis bloque les autres ; ce jour est redemandé seul, 30 nuits au plus.
- **Une année sans aucun relevé** n'est plus annoncée à l'application, qui refusait alors de s'ouvrir.
- **Un secret absent une seule nuit** ne repousse plus l'échéance estimée de son jeton ; l'empreinte d'un secret retiré est
  oubliée au bout de 30 jours (#1190).

#### Enablers techniques

- **Tests** : ils ne dépendent plus de l'ordre des fichiers (#1190) ni du passage au 1er janvier.

## v3.8.0 — 29 décembre 2026 : l'humidité des pièces et une fiche de reprise

### Application

#### Nouveautés : fonctionnalités

- **La page Humidité** suit aussi les pièces où l'on vit, avec le même verdict sur 90 jours que la cave (seuils
  indicatifs) ; les chambres restent regroupées et masquées tant qu'on ne demande pas le détail (#1196).
- **Paramètres › Fiche de reprise** : deux pages à imprimer pour un proche qui reprendrait la maison (ce qui tourne, les
  comptes, les coûts, les expirations, que faire en cas d'arrêt, comment tout arrêter), sans aucun secret ; la phrase de
  passe s'écrit à la main (#1198).

#### Bugs corrigés

- **Vue « Chambres »** : un capteur au nom neutre lié à une chambre rejoint le groupe, son humidité et son CO₂ sont
  masqués par défaut (#1196).
- **Trop peu de jours relevés** : la page Humidité le dit, au lieu de conclure à l'absence d'humidité (#1196).

## v3.7.0 — 29 décembre 2026 : quand lancer une machine, et le froid derrière une baisse

### Application

#### Nouveautés : fonctionnalités

- **Usages › Électroménager** dit si les heures creuses sont en cours ou quand elles reprennent, et ce que rapporte, par
  appareil, un jour d'utilisation décalé (#1200).
- **Mois annoncé en baisse alors qu'une pièce a passé nettement plus de temps sous 19 °C que l'an dernier** : l'Accueil
  et la vue simple le disent sous le verdict, avec un lien vers la pièce (#1195, D202).

#### Bugs corrigés

- **Facture** : après un logement vide l'an dernier, les jours sans relevé Linky ne sont plus comptés à un rythme
  démesuré (#1219).
- **Simulateur solaire** : avec des heures creuses l'après-midi, l'énergie déplacée n'est plus retirée deux fois (#1220).
- **Offre sans tarif officiel à cette puissance** (Base 18 kVA) : « prix inconnu » et des kWh, jamais 0 € ; hors ligne,
  l'application dit que les tarifs n'ont pas pu être lus (#1221).
- **Rapport anonymisé** : l'abonnement est compté à partir du premier jour de données, comme dans le rapport complet
  (#1222).
- **Contrat** : un changement à venir n'est plus présenté comme en vigueur, et « + Ajouter un changement » part du
  contrat du moment (#1223).

## v3.6.0 — 29 décembre 2026 : une plage calme pour les notifications

### Moteur (collecteur)

#### Bugs corrigés

- **« Votre nouveau tarif »** compte les douze mois d'avant le changement : les jours d'après ne faussent plus l'écart
  (#1214). La carte disparaît quand le changement expliqué est annulé ou corrigé (#1216).
- **Une consigne déjà baissée en fin de mois** n'est plus proposée à la baisse (#1215).
- **Une heure coupée par une plage à la demie** est comptée selon les demi-heures relevées (#1217).

### Application

#### Nouveautés : fonctionnalités

- **Notifications** : une plage calme facultative par appareil (22 h à 8 h, par exemple) ; les alertes s'y affichent
  sans son ni vibration, à l'heure de l'appareil. Aucune plage par défaut (#1199).

#### Bugs corrigés

- **« Faire expliquer ce changement »** ne s'affiche plus pour un changement de plus de 60 jours ou sans assez de jours
  relevés avant lui, et les mêmes plages saisies dans un autre ordre ne sont plus expliquées deux fois (#1218).

## v3.5.6 — 29 décembre 2026 : sauvegarde et saisies sur un réseau faible

### Application

#### Bugs corrigés

- **Sauvegarde chiffrée** : sur un réseau trop lent, elle ne mêle plus des fichiers relus sur le réseau et des copies
  plus anciennes de l'appareil ; elle le dit et propose de réessayer (#1190).
- **Au retour du réseau**, un formulaire rempli mais pas encore enregistré garde tous ses champs (#1190).

#### Enablers techniques

- **Contrôle d'accessibilité** : il vérifie explicitement que chaque bouton répond au mot qu'on y lit, pour la commande
  vocale (#1201).
- **« Cette semaine » et jours inhabituels** : les commentaires du code disent la décision prise (#871).

## v3.5.5 — 29 décembre 2026 : la vue « Chambres » dit qui manque

### Application

#### Bugs corrigés

- **« Expliquer un mois », vue « Chambres »** : la hausse des autres chambres n'est plus mise sur le compte d'une seule
  chambre arrêtée ou hors ligne (#1183).
- **« Ma journée », vue « Chambres »** : quand une chambre n'a pas de relevé, la ligne dit « Chambres (en partie) » et
  combien de chambres manquent (#1183).
- **« Expliquer un mois » sans compteur Linky** nomme la pièce écartée de la comparaison, et pourquoi (#1190).
- **Toutes les chambres sorties d'une comparaison** : l'application dit « Chambres », et non « Chambres (en partie) »
  (#1190).

#### Enablers techniques

- **« Ma journée »** : l'arrêt volontaire d'une pièce, dit comme dans Pièces, est tenu par un test (#1203).

## v3.5.4 — 29 décembre 2026 : une nuit perdue n'efface plus rien

### Moteur (collecteur)

#### Bugs corrigés

- **Les plafonds de dépense de l'IA** tiennent même quand une nuit de collecte n'a pas pu être enregistrée (#1185,
  D201).
- **Une source dont vous supprimez les secrets après un refus** ne réclame plus son jeton et n'est plus signalée en
  échec (#1186).
- **Volets** : après une coupure, le NAS envoie deux jours au plus par nuit ; aucun jour n'est perdu ni marqué envoyé
  à tort (#1187).
- **Une alerte ouverte depuis longtemps** (plus de 30 commentaires) n'est plus répétée chaque nuit (#1190).
- **Réécriture vide ou refusée par Claude** : le premier texte, déjà payé, est gardé et marqué non vérifié, au lieu
  d'être perdu pour le mois (#1190).

### Application

#### Bugs corrigés

- **Alerte froid sur 2 ou 3 jours** : un ou deux jours sans relevé au milieu d'un froid n'interrompent plus l'alerte ;
  elle compte les jours relevés (#1190, D200).

## v3.5.3 — 29 décembre 2026 : une seule médiane

### Application

#### Enablers techniques

- **La médiane n'est plus écrite qu'à un endroit** (refonte mensuelle) : cinq copies remplacées, aucun calcul
  ne change.

## v3.5.2 — 29 décembre 2026 : des alertes qui ne se taisent plus à tort

### Moteur (collecteur)

#### Bugs corrigés

- **Les alertes « froid prolongé » et « appareil injoignable »** ne se ferment plus quand rien n'a été mesuré ; une
  pièce suivie sans relevé garde l'alerte ouverte, et un nouveau froid est annoncé (#1174, D199).
- **« Jeton à renouveler »** ne prévient plus chaque nuit et donne la date du premier refus, dans l'issue comme dans
  l'application (#1175).
- **« Injoignable depuis le … »** ne repart plus de zéro après une nuit sans lecture (#1176).
- **Une collecte, un envoi des volets ou un rechiffrement qui a attendu son tour** part des données à jour et ne
  finit plus en conflit (#1177).
- **Une réponse vide de Claude** n'est plus rangée comme un texte réussi : elle compte comme un refus, payée une
  seule fois pour sa période (#1178).
- **La veille** ne relance plus une collecte réussie dont seul le déploiement a été annulé (#1179).
- **Volets** : une passerelle en panne plusieurs jours est notée chaque jour, au lieu d'être annoncée « aucun
  relevé » (#1181).
- **Revenir en arrière après un changement de clé** garde une copie de tout ce qui a été collecté depuis et retire
  de `data/` les fichiers créés entre-temps ; le jeton de la station est à renouveler s'il est refusé (#1180).

### Application

#### Bugs corrigés

- **Vue « Chambres »** : une chambre sans relevé sur l'une des périodes comparées est écartée seule, comme en vue par
  pièce, sous le nom « Chambres (en partie) » ; même pourcentage dans les deux vues (#1182).

## v3.5.1 — 29 décembre 2026 : ce qui est saisi reste, ce qui manque se dit

### Application

#### Bugs corrigés

- **Démonstration** : ce qu'on y change (contrat, profil locataire, vue simple, pièce épinglée, filtres,
  simulateurs…) ne touche plus aux réglages du vrai logement, et ne les montre plus ; thème, délai de verrouillage
  et affichage des graphiques et tableaux restent communs à l'appareil (#1163, D198).
- **Sur un réseau lent**, des données neuves mêlées à d'anciennes copies de l'appareil ne passent plus pour
  complètes : « Actualiser » est proposé (#1164).
- **En ligne, un échec passager** sur un fichier du mois est retenté, puis dit, au lieu de donner des données
  tronquées en silence ; l'export recherche signale une série lue hors ligne incomplète (#1165).
- **Fin d'année estimée et budget** : quelques jours froids de janvier ne font plus exploser la projection ni
  l'alerte ; le rythme compte dès 30 jours relevés, entre la moitié et le double, et sans année précédente rien
  n'est projeté avant 7 jours (#1166, D197).
- **Mode locataire** : une date de bail tapée au clavier n'est enregistrée que complète, une année impossible déjà
  enregistrée est écartée, et une fin avant le début est dite au lieu d'être perdue (#1167).
- **Le retour du réseau** ne redessine plus l'écran pendant une saisie (#1168).
- **Poêle à bois** : un achat sans prix est refusé (0 € reste permis), et une saisie refusée reste dans les
  champs (#1169).
- **Alerte froid** : le seuil et les pièces essayés dans la démonstration ne s'affichent plus dans le formulaire du
  vrai logement (#1170).
- **Absences** : des dates inversées, manquantes ou hors de l'historique donnent un message et rien n'est noté
  (#1171).
- **Sauvegarde chiffrée** : un second appui pendant la sauvegarde est ignoré (#1172).
- **À climat égal** : le mois en cours n'entre dans le mois moyen qu'une fois fini (#1173).

## v3.5.0 — 29 décembre 2026 : des réglages proposés, un tarif expliqué

### Moteur (collecteur)

#### Nouveautés : fonctionnalités

- **Réglages de chauffage proposés** (#792, D196) : la nuit qui suit l'analyse du mois, la collecte cherche les
  pièces dont la programmation ne baisse pas la nuit ou en journée de semaine et calcule ce qu'un degré de moins
  ferait gagner ; Claude en choisit trois au plus et les explique. Budget propre de 0,30 $ par mois ;
  `PROPOSITIONS_REGLAGE=0` l'arrête. Aucun vrai appel n'a encore été fait : essayé avec un client factice.
- **Un nouveau tarif expliqué** (#794, D195) : quand un changement de plages ou d'offre est partagé, la collecte
  compte les 12 derniers mois avec l'ancien et le nouveau tarif et Claude explique l'écart. Budget propre de
  0,30 $ par mois ; `EXPLICATION_TARIF=0` l'arrête. Aucun vrai appel n'a encore été fait.

#### Bugs corrigés

- **L'alerte froid** ne prend plus pour une journée entière la moyenne partielle d'un jour que les collectes
  suivantes n'ont pas relu (#1157).
- **Une panne des températures de plus de 35 jours** ne laisse plus de trou : les jours refusés sont redemandés
  au retour de la source, et une période que la source refuse toujours est abandonnée après 30 nuits (#1150).

### Application

#### Nouveautés : fonctionnalités

- **« Réglages proposés » dans Mes plannings** (#792) : la pièce, la consigne, le moment et le gain estimé.
  L'application ne modifie jamais la programmation Intuis.
- **Faire expliquer un nouveau tarif** (#794) : les nouvelles plages partagées par un geste, puis ce qu'elles
  changent pour ce foyer, en euros sur l'année.

#### Bugs corrigés

- **L'alerte froid** écarte les mêmes jours que le collecteur, et un import ou une analyse lancés à la main ne
  changent plus le jour qu'elle croit en cours (#1157).

## v3.4.0 — 29 décembre 2026 : un fichier par mois

### Moteur (collecteur)

#### Enablers techniques

- **Les relevés fins sont rangés par mois** (#988) : énergie à l'heure, pièces à la demi-heure, courbe Linky et
  relevés horaires de la station ne sont plus réécrits en entier chaque nuit. Les fichiers annuels déjà écrits
  restent tels quels. Mettez l'application à jour (« Recharger ») : une version plus ancienne ne lit pas les
  fichiers mensuels, ni à l'écran ni dans sa sauvegarde.

### Application

#### Enablers techniques

- **L'application lit les fichiers mensuels** (écran, hors ligne, sauvegarde) et la restauration d'une
  sauvegarde met de côté les mois qu'elle ne contient pas, sans rien supprimer (#988).

## v3.3.3 — 29 décembre 2026 : restes de revue

### Moteur (collecteur)

#### Bugs corrigés

- **L'alerte froid ne prend plus la moyenne partielle du jour de la collecte pour une journée entière** (#1150).
- **Le mot de la semaine** reçoit sur un jour précis les mêmes faits que sa liste des jours inhabituels (#1129).
- **La fusion Dependabot** ne s'arrête plus sur une PR en conflit et ne relance plus une PR rouge (#1129).

### Application

#### Bugs corrigés

- **L'alerte froid** suit la même règle que le collecteur (#1150).
- **Décocher « Rester connecté »** efface la clé mémorisée auparavant (#1150).
- **Rapport anonymisé** : ni le nom du logement ni la sélection gardée au-dessus, le message qui cite un nom
  ne s'imprime pas, et il ne se dessine plus sur une autre page (#1150).

## v3.3.2 — 28 décembre 2026 : l'écran verrouillé et le rapport anonymisé

### Application

#### Bugs corrigés

- **« Rester connecté » reste décoché** après une phrase de passe fausse (#1138).
- **Au verrouillage, les fenêtres ouvertes sont fermées** et ne masquent plus la saisie (#1144).
- **Après une phrase de passe fausse, le curseur revient dans le champ** (#1145).
- **Le rapport anonymisé dit « à climat égal » comme le rapport complet**, sans nom de pièce (#1139).
- **Le rapport anonymisé reste affiché** après un changement de thème ou de réglage, au lieu de redevenir
  nominatif (#1140).
- Son PDF garde ses marges (#1141), son graphique mensuel signale les mois incomplets et donne le tableau
  des valeurs (#1142), et « Rapport complet » en sort bien (#1143).
- Le focus va sur son titre à l'ouverture (#1146), il écrit les kWh comme le rapport complet (#1149) et ne
  cite plus le compteur Linky en mode locataire (#1148).
- « Dernière moyenne » sur la page d'une pièce (#1147).
- Le premier jour d'un mois s'écrit « le 1er » (#1064).

## v3.3.1 — 28 décembre 2026 : l'archive protégée

### Moteur (collecteur)

#### Bugs corrigés

- **Une récupération de l'historique n'efface plus les jours du chauffe-eau** que la source ne sert plus (#1130).
- **Une panne d'Intuis ne fait plus sauter des périodes** de l'historique à la demi-heure ni le déclarer complet
  (#1131).
- **Une erreur sur la puissance maximale Linky ne fait plus perdre la consommation du jour** (#1132).
- **Les jours de puissance maximale Linky manquants sont redemandés** (#1133).
- **Le bruit d'une journée complète n'est plus remplacé par celui d'une demi-journée** (#1134).
- **Un import Home Assistant ou une analyse ne retire plus** le plan, le tableau électrique ni les réglages
  affichés (#1135).
- **Ré-importer un CSV Home Assistant ne transforme plus un compteur d'énergie en simple mesure** (#1136).
- **Les températures refusées pendant une récupération de l'historique sont redemandées** les nuits suivantes
  (#1137).

Les trous créés avant cette version ne sont pas réparés.

## v3.3.0 — 28 décembre 2026 : le mot de la semaine, et des chiffres justes

### Moteur (collecteur)

#### Nouveautés : fonctionnalités

- **Le mot de la semaine** (#793, D192) : trois lignes sur la semaine du lundi au dimanche, écrites par un
  **agent** qui choisit lui-même ce qu'il regarde (pièces, météo, jours inhabituels, un jour en détail,
  appareils), pseudonymes et nombres vérifiés à chaque tour. Budget propre de 0,30 $ par mois ;
  `MOT_DE_LA_SEMAINE=0` l'arrête. Aucun vrai appel n'a encore été fait : essayé avec un client factice.

#### Nouveautés : enablers

- **Le harnais IA sait utiliser des outils** (`collector/claude.py`) : boucle bornée, résultat d'outil
  contrôlé avant de partir, dépense comptée à chaque tour, jamais commencée sans la place de finir.
  L'audit : [`docs/etudes/agentique.md`](docs/etudes/agentique.md).

#### Bugs corrigés

- **Une note hebdomadaire ordinaire ne coupe plus l'IA** (#1121) : le disjoncteur compare les appels d'outils
  entre eux et les textes entre eux. Si l'IA est déjà coupée, `IA_REARMER` la relance.
- **Le mot de la semaine connaît les jours d'absence** (#1122) et ne prend plus une semaine vide pour une
  économie ; les textes de confidentialité le disent.
- **Changer la phrase de passe republie le site** (#1126), sans attendre la collecte suivante.
- **Une collecte bloquée échoue au bout de 25 minutes et ouvre son issue** (#1128), au lieu d'être annulée
  en silence.

#### Enablers techniques

- **La fusion Dependabot lit l'état du seul `main` du dépôt** (#1127), ni d'un fork ni d'une pull request.

### Application

#### Nouveautés : fonctionnalités

- **Le mot de la semaine** s'affiche dans la carte « Cette semaine », étiqueté « rédigé par l'IA » (#793).
- **Les nouvelles données sont signalées** : au retour sur l'application, un bandeau « De nouvelles données
  sont arrivées » et « Actualiser », qui relit sans recharger la page.
- **Après une mise à jour**, « Application mise à jour » mène aux nouveautés (à partir de la version suivante).
- **La fiche d'installation montre des captures** (démonstration, données fictives).

#### Bugs corrigés

- **Avec 10 ou 11 mensualités, « Ma facture » ne compte plus des mensualités qui n'existent pas** (#1116). Les
  mois sans prélèvement sont supposés être les derniers de la période (D193, à confirmer).
  **Si vous aviez changé de mensualité avant cette version, vérifiez « Déjà versé »** : l'ancien calcul pouvait
  y avoir compté une mensualité de moins (deux avec 10 par an).
- **Un budget enregistré reste affiché** (#1117), avec la raison quand il ne peut pas encore être suivi.
- **La démonstration ne lit ni n'écrase les réglages de l'appareil** (#1118) : mensualité, budget, facteur
  CO₂, soirs « volets fermés », pièces arrêtées exprès.
- **« Mes gestes » n'affiche plus « NaN € »** (#1119) quand la consommation tombe à zéro.
- **Une mensualité de 10 000 € ou plus est refusée avec un message** (#1120) au lieu d'effacer le plan.
- **Le mot de la semaine montre ce qui a été envoyé à l'IA** (#1123), réponses des outils comprises.
- **Il reste affiché jusqu'au dimanche suivant inclus** (#1124).
- **Un contrôle raté hors ligne ne retarde plus celui du retour en ligne** (#1125).

#### Enablers techniques

- **Des agents et des skills Claude Code** versionnés (`.claude/`), dont un test vérifie les renvois.

## v3.2.1 — 28 décembre 2026 : ménage des branches et mises à jour

### Moteur (collecteur)

#### Enablers techniques

- **Le SDK `anthropic` passe en 2.20.0** (#1107, fusionnée juste avant), verrou avec empreintes.

### Application

#### Bugs corrigés

- **L'agent de revue n'a plus de terminal et n'écrit que ses constats** (#841) : le correctif était resté sur
  une branche jamais fusionnée, retrouvée au ménage. Avec `Write` et `git log --output=`, il pouvait écrire
  un crochet dans le job qui tient la clé d'API. Le diff à relire est écrit avant son démarrage. Le workflow
  n'a pas tourné sur GitHub depuis ce changement (appel payant, à la main).

#### Enablers techniques

- **`hash-wasm` passe en 4.13.0** (#997) : la dérivation PBKDF2 et les hachages utilisés par l'appli gardent
  leur interface ; la correction de `bcrypt` ne la concerne pas.
- **`terser` passe en 5.51.4** (#1112), l'outil qui réduit le code publié.
- **Le tag et la release GitHub se créent seuls** quand une version arrive sur `main` (workflow « Release »,
  `scripts/release.py`) : même numéro que l'application, et ses 3 points.
- **Les mises à jour de dépendances vertes se fusionnent seules** (Dependabot, #1110), et les actions des
  workflows passent à leurs dernières versions majeures (#710, #711, #712).
- **La page d'une release se lit** : les 3 points, puis l'application et le moteur séparés, chacun rangé par
  type (nouveautés, corrections, technique repliée), un titre et son ticket par ligne.

## v3.2.0 — 28 décembre 2026 : de l'archive au conseiller (premiers pas)

Demandé par le propriétaire le 26/12/2026 (« fais avancer l'appli, regarde si elle doit prendre un
virage »). L'audit et la proposition sont dans
[`docs/etudes/virage-conseiller.md`](docs/etudes/virage-conseiller.md) ; les choix qu'il contient sont des
propositions, à confirmer. **Vérifié sur la démo seulement** (données fictives), pas sur les vraies données.

### Moteur (collecteur)

#### Nouveautés : enablers

- **L'IA sait qu'un radiateur a été arrêté exprès** (#1030, D182) : la pièce sous pseudonyme et la date partent
  avec l'analyse du mois, le bilan et les questions « coût », « froid » et « pièce » ; jamais le motif. Le bilan
  d'exemple de la démonstration dit les jours écartés et cette cause, comme les vrais (#1032).
- **Un bilan écrit avant la règle des jours perdus le dit** (#1031), quand sa période a de tels jours : « son
  évolution peut différer de celle du Rapport, qui fait foi ». Aucun texte n'est réécrit, donc aucun appel payant.
- **Jours perdus : la même question a la même réponse sur chaque écran** (#1036). Une relecture indépendante a
  trouvé huit écrans qui comptaient encore un trou comme une hausse ou une économie : la projection de
  l'année et le budget (un février sans relevé l'an dernier : +34 %), « Pièce par pièce », « Quelle pièce a
  le plus augmenté ? », « Mois le plus cher », le verdict d'une pièce ajoutée puis arrêtée exprès, celui du
  bois seul, le 29 février perdu. L'Accueil et les questions n'ont plus qu'une règle pour écarter une pièce
  muette (`longLosses`) ; un mois trop incomplet est nommé, hors classement ; un verdict demande que la
  moitié au moins des kWh ait une année précédente (D183). Trois autres trouvés en balayant le reste :
  la fiche d'une pièce (dix jours de panne lus comme −33 %), « Pourquoi ? » (un jour isolé compté 0) et
  l'objectif d'une pièce (trois semaines hors ligne : « Objectif atteint »). Une question sur un
  mois sans aucun relevé répondait « −100 % » : elle dit maintenant qu'aucun jour n'a été relevé. Un
  test tire 120 logements égaux, à +20 % et à −20 %, avec des trous au hasard : chaque écran doit dire
  exactement cet écart.
- **L'Accueil s'affiche presque deux fois plus vite** : les règles des jours perdus relisaient quatre ans de
  jours à chaque carte. Mesuré sur la démonstration, processeur ralenti six fois : 717 ms la veille,
  1 150 ms avec ces règles, 610 ms maintenant. Le calcul est fait une fois pour toutes les cartes.
- **Jours perdus : l'application et le collecteur écartent la même chose, et un test le tient** (#1027, #1024).
  La règle est écrite deux fois ; un commentaire disait « jumelle ». Quinze mille archives tirées au hasard,
  comparées des deux côtés, ont montré quatre écarts, tous autour d'une pièce **arrêtée exprès** : ajoutée
  depuis un an, elle comptait 0 l'année d'avant ; muette quelques jours avant son arrêt, elle comptait 0 ces
  jours-là ; côté collecteur, une année sans aucun relevé écartait tous les jours au lieu de la pièce ; et la
  première année d'une archive écartait des jours alors que rien n'était comparé. Corrigés ; les cas sont dans
  `web/src/__fixtures__/jours-perdus.json`, lus par les deux suites de tests.
- **La porte locale joue plusieurs étapes à la fois** (`scripts/porte.mjs`) : les tests ensemble, puis les
  parcours e2e, chacun sur son port. La première étape rouge arrête les autres et reste nommée.
  `PORTE_PARALLELE=1` revient à une étape après l'autre. Une étape `run:` sous condition dans la CI est
  refusée, au lieu d'être jouée sans la condition (#865). Le parcours « notifications » ne perd plus une
  notification sur une machine chargée.
- **Des fichiers plusieurs fois plus petits** (#988, D170). Un fichier chiffré ne se compresse plus :
  le dépôt grossissait d'environ 1,3 Go par an, et chaque fichier changé se téléchargeait à sa taille entière. L'appli et le
  collecteur savent maintenant lire des données compressées avant d'être chiffrées ; la démonstration l'est
  déjà (5,5 Mo → 1,1 Mo). Les vraies données le sont à leur prochaine écriture, sans réécrire l'historique. Une
  application restée ouverte depuis avant le 27/12/2026 demande à être mise à jour.
- **Aucun job ne peut plus tourner six heures pour rien** (#673) : chaque job et chaque installation de
  navigateur a une limite de temps, dans tous les workflows, et un test le vérifie.
- **Une PR repoussée n'occupe plus la CI avec ses anciens commits** : `ci.yml` annule les exécutions
  des commits remplacés d'une même PR (`concurrency`), jamais celles de `main` ; un test tient la règle
  (`tests/test_ci_concurrence.py`). La file du 27/12 comptait seize exécutions, dont plusieurs périmées.
- **La prévision d'Open-Meteo est gardée chaque nuit** (#799), dans l'appel que la collecte faisait déjà
  (aucun appel de plus, rien de plus envoyé), à part des mesures et remplacée chaque nuit : elle nourrit
  « Les jours qui viennent » de l'application.
- **Une veille relance la collecte quand elle ne démarre pas** (workflow « Veille de la collecte »,
  `scripts/veille_collecte.py`). Les tâches planifiées de GitHub partaient avec 6 à 20 heures de retard
  (du 15 au 25/12/2026), et l'alerte d'échec est ouverte par la collecte elle-même : une collecte jamais
  partie ne prévenait personne. Trois fois par jour, à d'autres heures, la veille lit les derniers
  lancements : aucun depuis 32 heures, elle relance la collecte ; aucun depuis 56 heures, elle ouvre
  une issue, fermée toute seule à la collecte suivante. Elle ne lit que des états et des dates, sans
  aucun secret. Planifiée par le même GitHub, elle réduit le risque sans le supprimer.

- **Les alertes de la nuit partent aussi en notification** vers les appareils abonnés (#800, D159 à
  D162), en plus des issues : chaque étape d'alerte de la collecte dit à la dernière étape ce qu'elle
  vient d'écrire dans son issue, et `python -m collector notifier` chiffre le message pour chaque
  appareil (RFC 8291) et le signe (RFC 8292) avec la clé de son abonnement. Le texte ne porte ni
  valeur ni nom ; tous les messages ont la même taille ; les envois ne partent que vers les services de
  notification des navigateurs. Un abonnement expiré est dit dans le journal par son numéro
  d'emplacement. Sans appareil abonné, la collecte ne change en rien. Aucune dépendance nouvelle.
  Workflow « Notification d'essai », lancé par l'application.

- **Les captures de référence ne sont plus dans git** (D149). Elles faisaient les deux tiers de la
  croissance du dépôt (170 des 246 Mo des 50 derniers commits) sans qu'aucun contrôle les compare. La CI
  les publie toujours en artefacts, gardés 30 jours au lieu de 7 ; `tests/test_captures_hors_git.py`
  refuse une capture commitée. Le poids déjà pris par l'historique reste : le récupérer demande une
  réécriture, non faite.

#### Bugs corrigés

- **Un trou dans un export Home Assistant n'efface plus de consommation** (#1069) : au-delà de 45 jours entre
  deux relevés d'un compteur, ses jours étaient écrits à 0 kWh, par-dessus les valeurs déjà enregistrées. Ils
  restent maintenant absents. Des zéros déjà écrits ne disparaissent qu'en ré-important un export complet.
- **Meross : une prise « sans réponse » dit le type d’erreur** (#1071), dans le journal et l’état des sources ;
  le nom du type seulement, jamais son message, un nom ni un identifiant.
- **Volets : les jours de changement d'heure ne sont plus décalés** (#1067) : ouverture, fermeture et position à
  22 h se lisent à l'heure de la pendule (elles étaient fausses d'une heure). Les jours déjà enregistrés ne sont pas
  recalculés (le journal n'est pas conservé).
- **Bilan de l’IA : « hiver, d’octobre à avril »** (#1064, D167), comme à l’écran ; et la démonstration se
  construit aussi à une date sans relevé par tarif.
- **Les alertes de la nuit n'agissent que sur leurs propres issues** (#1082) : chaque recherche d'une alerte ouverte ne retient que les issues des workflows, et un test le vérifie. Une issue d'un tiers au même titre n'est plus prise pour l'alerte.
- **La démonstration n'a plus qu'une part d'heures creuses** (#1041) : « Mes plannings », qui lit les
  demi-heures, et « Usages », qui lit les relevés par tarif, ne disaient pas la même chose (environ 4 % du
  chauffage contre 32 %). Les relevés par tarif de la démonstration se calculent maintenant sur ses demi-heures ;
  les données ont été régénérées, et les montants qui en dépendent changent. Aucune vraie donnée n'est touchée.
- **Un interrupteur Meross sans compteur ne masque plus des prises muettes** (V3) : seule une prise qui
  rend son historique remet le décompte des nuits à zéro.
- **Les « 3 nuits » sans prise Meross se suivent vraiment** (#871) : une nuit sans relevé des prises (connexion
  à Meross en échec, collecte non partie) remet le décompte à zéro ; il additionnait jusqu'ici des nuits muettes
  séparées par ces trous.
- **Deux textes internes remis d'accord avec le code** (#871) : le seuil d'un mois « à climat égal » (20 degrés-jours
  depuis D102, encore dit 5 à côté du seuil de la semaine et dans les décisions D90 et D126) et un renvoi du
  collecteur vers une fonction de l'application qui n'existe plus. Aucun calcul ne change.
- **Une prise Meross muette plusieurs mois n'est plus comptée deux fois** (#871) : l'appareil permanent qu'elle
  mesure restait dans la veille en plus de sa ligne. Le coût annuel d'une prise ajoutée récemment part de son
  premier jour, et non du début de la période.
- **Un hiver troué n'est plus un hiver économe** (#1027) : le rapport annuel, le rapport anonymisé, « Totaux par
  année » et la comparaison de deux saisons ne comparent que les jours relevés les deux années, et le disent. Avec
  vingt-six jours perdus en février 2024, le rapport annonçait « +6 % à climat égal » là où la réponse est −10 %.
- **L'IA ne reçoit plus de fausse évolution quand des jours manquent** (#1024) : l'analyse, le bilan et les
  réponses aux questions comparent les deux années sur les mêmes jours relevés, et disent combien sont écartés.
  Dix-sept jours perdus à consommation égale donnaient « −61 % à climat égal ».
- **Un mois se compare « à climat égal » au même seuil des deux côtés** (#690, D102) : au-dessus de
  20 degrés-jours, dans « Pourquoi ? » des « Questions types » (5 jusqu'ici) comme dans les faits envoyés à
  l'analyse IA, qui ne divisent plus par des degrés-jours arrondis. « Est-ce normal ? » et l'Accueil
  gardent leur seuil de 5 degrés-jours.
- **Aucun paquet ne s'installe plus à côté de la clé d'API** (#841) : dans la revue par agents, les captures
  de la revue design (`npm ci`) sont prises par un job à part, sans la clé. Les outils de test (pytest,
  ruff) ont une version et une empreinte, comme le reste.
- **Une valeur illisible ne fait plus perdre la nuit** (#855). Une seule valeur infinie ou « pas un
  nombre » arrêtait l'enregistrement au milieu : les documents suivants et le résumé des données étaient
  perdus avec elle. Le document fautif garde sa dernière version lisible, les autres sont écrits, et
  l'issue « La collecte quotidienne échoue » nomme le document (jamais la valeur) tant que cela dure. Dans
  les demi-heures des radiateurs, une telle valeur compte comme une demi-heure non mesurée.
- **Jour du passage à l'heure d'hiver** (#882) : une courbe Linky dont les heures n'ont pas de fuseau n'a plus
  de faux pic à 1 h 30 ni de creux à 2 h 30. Vérifié sur un format supposé, pas sur une vraie réponse.
- **Un seul écart pour un jour inhabituel** (#865) : dans les faits envoyés à l'analyse IA, le choix
  des cinq jours suit l'écart affiché (attendu jamais sous 0) ; « n fois l'écart habituel » n'est plus
  envoyé quand l'attendu brut est négatif, car il contredisait cet écart.
- **Le coût envoyé à l'analyse IA est celui de l'application** (#689, D101). Pour un jour sans détail
  tarifaire, le collecteur prenait la part d'heures creuses de la pièce sur la seule année civile du
  mois ; il la prend désormais sur toutes les années chargées, comme l'application, et la colonne des
  heures creuses sur tous les chauffe-eau du logement. Des cas communs, fictifs, tiennent l'accord des
  deux côtés (pytest et vitest). Les analyses déjà écrites ne sont pas refaites.
- **Un serveur Intuis choisi avec `INTUIS_API_BASE` est le seul contacté** (#649 point 1, D93) : s'il ne
  répondait pas à la connexion, les identifiants partaient vers le serveur de secours d'Intuis. Le repli
  ne part plus que depuis le serveur par défaut ; une variable vide vaut le serveur par défaut.

- **Des prises Meross qui ne répondent plus se voient** (V3) : après trois nuits de suite sans aucune
  prise qui réponde, la source est dite en échec (jusqu'ici, réussie). Une nuit avec une réponse remet le
  compte à zéro.
- **Des statistiques journalières de Home Assistant se ré-importent autour d'un changement d'heure** (#1070) :
  le jour de 23 h ou de 25 h faisait juger des jours « partiels », et leurs anciennes valeurs restaient.
- **Plus de « repli sur Open-Meteo » annoncé sans qu'il ait lieu** (#1068) : quand les températures viennent de
  la station Netatmo et qu'elle échoue, le journal dit qu'il n'y a pas de repli et la source Open-Meteo n'est plus
  notée réussie. Les jours manquants ne sont toujours pas complétés.

### Application

#### Nouveautés : fonctionnalités

- **Le numéro de version se lit dans ⚙ À propos** : « Version 3.2.0 » ; le toucher montre trois nouveautés en clair.
- **Couverture de mesure de votre tableau** (deuxième tranche de #349, D190) : dans la carte *Tableau
  électrique*, repliée : les circuits mesurés par Intuis (pièce ou chauffe-eau), les autres du plus gros
  calibre au plus petit, et la part de la consommation du compteur que font les pièces mesurées, sur les
  seuls jours des 12 derniers mois où tout a été relevé. Les prises connectées ne sont rattachées à aucun
  circuit. Vérifié sur la démo (données fictives) seulement.
- **Votre tableau électrique, et « coupée au tableau »** (#1054, première tranche de #349, D189) : ⚙ Mon
  logement → *Tableau électrique* note les disjoncteurs, la pièce que chacun alimente et ceux qui restent
  coupés ; chiffré et partagé comme les autres réglages du foyer. Une pièce coupée exprès n'est plus dite
  « hors ligne » et ne déclenche plus d'alerte. Vérifié sur la démo (données fictives) seulement.
- **« Je pars quelques jours »** (Outils, et sous les absences passées). Deux dates et la température laissée :
  l'appli estime ce que rapportent le chauffage baissé et le chauffe-eau coupé, sur la météo des mêmes dates les
  années passées, puis dit quoi faire avant de fermer la porte, radiateurs hors ligne compris. Les dates ne sont
  ni enregistrées ni envoyées.
- **Pompe à chaleur : ce qu'un installateur demande d'abord.** En bas de l'estimation, un bloc à lui montrer :
  consommation et jour le plus gourmand (mesurés), pertes et chaleur du poêle (estimées), puissance moyenne à
  −7 °C (hypothèse, dite comme telle). Le poêle à bois n'est plus oublié : gardé, ou remplacé et à quel prix.
  La part de chaque pièce est celle mesurée, au lieu de « la moitié (pièces de vie) ».
- **Une panne du compteur ne fausse plus la facture prévue** (#1046, D184) : un jour sans relevé Linky compte comme les
  mêmes jours d'une année passée, au rythme des jours relevés, et non plus à la moyenne de l'année. Sur un logement
  fictif identique d'une année à l'autre, 45 jours perdus en hiver annonçaient 1 551 € au lieu de 1 958 €, et un
  rythme de −23 % inexistant ; l'écart est maintenant de 3 €.
- **Une panne en hiver n'améliore plus la note du logement** (#1047, D185) : les repères en kWh/m² par an (rapport,
  isolation, travaux) comptent chaque jour perdu d'après ses voisins et le disent ; au-delà d'un tiers des kWh
  estimés, plus de note.
- **Le simulateur solaire ne gagne plus de soleil quand le compteur a une panne** (#1048) : un jour perdu est
  rebâti d'après ses voisins et dit. Six semaines d'hiver perdues annonçaient 8,5 % de production en trop.
- **Avant / après travaux et niveau inférieur** (#1049) : un jour où une pièce n'a pas de relevé est écarté, et
  l'écran le dit ; il passait pour une économie des travaux.
- **Cette semaine** (#1051, D188) : sous 25 %, l'écart « à climat égal » d'une seule semaine n'est plus coloré en gain ni
  en hausse ; sans que rien ne change, il atteint souvent 10 %.
- **Prévision à sept jours : une fourchette qui tient parole** (#1050, D187) : dite « à 95 % », elle ne contenait le
  chauffage réel que 4 à 9 fois sur 10 ; plus large, elle le contient neuf fois sur dix, et un test mesure ce taux.
- **« Mes gestes » dit son risque d'erreur** : sur 400 logements fictifs où rien n'a changé, un effet est annoncé à tort
  dans 8 % des cas ; une baisse de 15 % est vue dans 94 % des logements réguliers, 40 % des irréguliers. Un test le tient.
- **Un seul écran pour la facture** (#1023, D174) : « Ma facture » réunit la prévision, les mensualités, le budget et la
  vérification d'une facture reçue. L'ancienne adresse y mène.
- **La facture entière du mois est prévue** (#1019) : la tuile « Facture du logement » de l'Accueil dit ce qui est
  déjà facturé et ce qui est attendu à la fin du mois, abonnement compris, avec la règle de la facture annuelle.
- **Une ligne ne commence plus par « ? », « : » ou « % »** (#692, D99) : les espaces de la typographie
  française ne se coupent plus, dans tous les textes de l'application et en un seul endroit
  (`web/src/typography.ts`). À 360 px, 25 lignes étaient mal coupées sur 46 pages, 67 à texte 200 % ;
  il n'en reste aucune (`e2e:titres` les compte). « 1 000 ppm » et « 22 h 30 » restent entiers aussi.
- **Usages → « Où va l'électricité »** (#807, D168) : une seule image, du compteur Linky à chaque pièce
  chauffée, à l'eau chaude, aux appareils suivis, à la veille et à ce que rien n'explique. L'épaisseur
  d'un ruban est la part du compteur, chaque ligne mène à son écran, et les kWh sont ceux de
  « Autres usages en détail ».
- **Une offre de marché dans « Quelle offre ? »** (#798, D169) : recopiez les prix d'une offre « week-end »
  (semaine, week-end et jours fériés, heures pleines et creuses, abonnement) ; l'appli dit ce qu'elle aurait
  coûté sur vos 12 derniers mois, à côté de Base, Heures creuses et Tempo, sur les mêmes jours. Les prix
  restent chiffrés sur l'appareil. Les offres à jours très chers (sobriété, pointe) ne sont pas simulées.
- **L'onglet du navigateur dit la vue ouverte** (#692, D100) : « Air et confort · Historique énergie ». Un
  lecteur d'écran, l'historique du navigateur et le sélecteur d'onglets savent où l'on est. Le nom d'une pièce
  n'y est jamais écrit, et le titre redevient neutre dès que l'appli est verrouillée.
- **Usages → « Puissance maximale » compte les jours proches de la puissance souscrite** (#806, D164,
  choix fait par délégation, à confirmer) : « 12 jours sur 365 à 90 % ou plus de la puissance
  souscrite, dont 1 au-dessus », chaque jour face à la puissance de son contrat, sur la période de
  l'onglet. La règle est celle du Rapport annuel, désormais écrite une seule fois. Pas d'alerte.
- **Historique → Le logement face au froid → « Vitesse de refroidissement des pièces »** (#804) : ce
  que chaque pièce perd par heure quand son radiateur s'arrête, ramené à 10 °C d'écart avec dehors
  (« la chambre perd 0,46 °C par heure, 2,7 fois plus vite que le salon »), les pièces classées de
  celle qui perd le plus vite à celle qui perd le moins vite, chacune liée à sa fiche ; la constante
  de temps dans un pli. Mesuré sur les relevés à la demi-heure des douze derniers mois : les nuits
  (21 h → 7 h) où le radiateur ne consomme rien au moins quatre heures, la première heure écartée ;
  fenêtres ouvertes, poêle, nuits trop douces et trous écartés, changement d'heure compté en heures
  réelles ; médiane des nuits, fourchette de la moitié des nuits, « pas assez de nuits » sous dix
  nuits plutôt qu'un chiffre fragile. « Comment c'est calculé » écrit ce que le chiffre ne sait pas :
  chaleur des pièces voisines, pièce non chauffée à côté, soleil, sonde du radiateur, température de
  dehors du jour et non de l'heure. La carte et ses relevés se chargent à la demande. Choix faits par
  délégation, à confirmer (D154 à D156). **Vérifié sur la démo seulement**, dont les pièces
  refroidissent désormais à des vitesses fictives connues (`COOLING_TAU`, `collector/demo.py`) ; les
  seuils restent à confronter aux vraies données.
- **Outils → « Mes gestes »** (#808, D145 à D147) : le foyer note ce qu'il change, avec sa date (consigne
  baissée, chauffe-eau reprogrammé, offre ou puissance changée, radiateur rebranché, autre), librement ou
  par « C'est fait » depuis une ligne de « Où sont les économies ? ». À partir de sept jours relevés,
  l'appli compare l'après à l'avant (7 à 28 jours) : pour le chauffage **à climat égal**, les kWh rapportés
  à ce que la signature du logement attend par la même température ; pour le chauffe-eau, son coût par
  jour. **Un effet n'est annoncé qu'au-delà du plus grand écart que le logement a montré de lui-même sur
  l'année d'avant** ; en dessous, l'écran écrit « pas d'effet mesurable pour l'instant », jamais un gain.
  Avant sept jours : « Résultat le … ». Jours sans relevé, pièces hors ligne : écartés et comptés.
  Une offre, une puissance ou un radiateur rebranché se notent mais ne se mesurent pas, et l'écran dit
  pourquoi. Sur l'Accueil, une ligne au plus, à la place de « À gagner par an », tant qu'un résultat est
  attendu ou pas encore vu. Les gestes restent sur l'appareil, chiffrés, jamais envoyés à l'IA ;
  modifiables, et retirables avec « Annuler ». La démo en contient deux, fictifs.
- **Air et confort : une synthèse, et une page par sujet** (#498, D29, choix fait par délégation du
  propriétaire, à confirmer) :
  - **Air et confort répond d'abord à sa question.** La page la plus longue de l'application (10,1 écrans
    à 360 px, 21,7 avec le texte à 200 %) tient en 2,2 écrans (6,3 à 200 %). « En bref » donne un verdict
    par sujet — humidité de la cave, CO₂ de la nuit, froid de l'hiver en cours — le plus pressant d'abord,
    chacun avec le lien vers son détail. Le CO₂ d'une chambre reste masqué tant que le geste n'est pas
    fait : la synthèse dit seulement qu'il l'est.
  - **« Pour aller plus loin » : huit sous-pages**, comme l'Historique : CO₂ de la nuit, Humidité de la
    cave, Heures sous le seuil, Fenêtres ouvertes et radiateurs, Niveau inférieur, Radiateur et station,
    Capteurs Home Assistant, Pression et bruit (`#confort-co2`… ; la flèche retour ramène à la synthèse).
    Rien n'est retiré : chaque carte de l'ancienne page a la sienne, et une sous-page sans donnée (pas de
    station, pas de cave) le dit au lieu de rester vide. Les relevés des fenêtres et de Home Assistant ne
    se chargent plus qu'à l'ouverture de leur page.
  - Les liens qui menaient à « Air et confort » pour y changer le module lié à une pièce (page d'une
    pièce, ⚙ Mon logement, ⚙ Sources) ouvrent « Radiateur et station » ou « Capteurs Home Assistant ».
  - **Limite de hauteur abaissée de 11 à 4 écrans** à 360 × 800 (`web/e2e/hauteurs-limites.mjs`), choix
    fait par délégation du propriétaire (D29, à confirmer).
  - Finitions (#926) : les pièces du niveau inférieur n'ont plus le cadre par défaut du navigateur,
    « Méthode » (fenêtres) a le repli des autres explications, « Afficher le détail des chambres » n'est
    plus collé au tableau des fenêtres.
- **⚙ Objectifs et alertes → « Notifications sur cet appareil »** (#800) : activer, choisir parmi
  les sept alertes, envoyer une notification d'essai, désactiver, retirer un autre appareil. La
  notification arrive avec une pastille sur l'icône, effacée à l'ouverture, et mène à l'écran
  concerné. Sur iPhone et iPad, l'écran dit qu'il faut d'abord installer l'appli sur l'écran d'accueil
  (iOS 16.4 ou plus). Le code de cet écran se charge à la demande. **Non vérifié sur un vrai
  téléphone** : les gestes à faire sont dans [`docs/etudes/web-push.md`](docs/etudes/web-push.md) § 7.
- **Outils → « Où sont les économies ? »** : les gains que l'appli calculait déjà sur trois écrans
  séparés (comparaison des offres sur les 12 derniers mois, puissance souscrite face au pic le plus haut,
  1 °C de moins par la simulation de consigne), réunis et classés par euros par an ; la veille et les
  autres usages, dont le coût est mesuré mais pas le gain, sont listés à part. Aucune règle de calcul
  nouvelle : chaque montant vient de la fonction de son écran, lié depuis sa ligne.
- **La facture entière du logement, les mensualités et l'alerte de budget** (#802, #801 ; D150 à D153,
  décidées par délégation du propriétaire le 26/12/2026). L'Accueil jugeait le chauffage et l'eau chaude,
  hors abonnement ; la facture du logement n'apparaissait que dans Outils et le Rapport.
  - **Accueil** : la troisième tuile devient « Facture du logement, <période>, abonnement compris » :
    la facture prévue, le mois en cours et la régularisation attendue ; elle mène à la nouvelle page
    **Outils → « Facture du logement et mensualités »** (à ce jour, reste attendu, fourchette, détail
    du calcul, budget). Sans compteur Linky ou sans année passée au compteur, la tuile reste « Fin
    d'année estimée ». La carte « Budget » quitte l'Accueil pour cette page.
  - **Mensualités** (⚙ Objectifs et alertes, gardées sur l'appareil) : montant, mois de la facture de
    régularisation, 10, 11 ou 12 mensualités ; l'appli dit « ≈ N € à payer en mars » ou « remboursés »,
    la fourchette, et la mensualité qui tomberait juste.
  - **Budget** : il peut porter sur toute la facture, abonnement compris ; quand la projection le
    dépasse de plus de 5 %, une ligne « Budget … dépassé en projection » entre dans « À faire » et y
    reste jusqu'au retour sous le budget (pas de ligne qui clignote d'un jour à l'autre).
  - **Aucune règle de calcul nouvelle** : la facture d'une période est le calcul de « Une facture »
    (compteur Linky au prix de chaque jour du contrat, abonnement au prorata, jour sans relevé à la
    moyenne des autres, jamais 0) ; les jours à venir sont la règle de « fin de période » de l'Accueil
    (les mêmes jours des années passées, au rythme de la période). Sans compteur, sans prix, sous 7
    jours relevés ou sans année de référence, l'appli le dit et n'estime rien.
  - Limites : vu sur la démo seulement (mensualité et budget fictifs) ; la part en heures creuses du
    logement est supposée égale à celle du chauffage et du chauffe-eau ; la fourchette ne couvre ni un
    hiver hors norme ni un changement de prix non annoncé ; pas d'issue ni de notification (le budget
    n'est connu que de l'appareil).
- **Accueil → « Cette semaine » → « Les jours qui viennent »** (#799) : le chauffage attendu des sept
  jours suivants, en kWh et en euros au prix actuel, avec sa fourchette à 95 %, d'après la signature du
  logement et la température annoncée ; comparé aux sept jours écoulés quand ils sont tous relevés.
  La collecte garde la prévision d'Open-Meteo **dans l'appel qu'elle faisait déjà** (aucun appel de
  plus, rien de plus envoyé), à part des mesures et remplacée chaque nuit. La fourchette est mesurée
  sur les suites de jours passées du logement à température connue ; l'erreur de la météo annoncée s'y
  ajoute et l'écran le dit. Choix proposés, à confirmer (#799) : horizon de 7 jours, chauffage seul,
  dans le pli de « Cette semaine » (l'Accueil est à 22 px de sa limite de trois écrans).
- **⚙ Contrat et prix → « Heures creuses » : des plages différentes l'été et l'hiver** (#797, D142).
  La seconde phase de la réforme des heures creuses place d'autres plages l'été (du 1er avril au
  31 octobre, dont l'après-midi) que l'hiver (du 1er novembre au 31 mars). Chaque plage saisie peut
  porter une saison (« Toute l'année », « Été seulement », « Hiver seulement ») ; les plages saisies
  avec une saison passent avant celles lues dans les relevés, que les radiateurs éteints ne montrent
  pas l'été, et les relevés restent affichés à côté « pour contrôle ». Chaque jour est compté avec les
  plages de sa saison : simulateur solaire, eau chaude, recharge d'une voiture, plannings et bande du
  planning d'une pièce. Sans saison saisie, rien ne change. Choix faits par délégation du propriétaire
  le 26/12/2026 (dates fixes, saisie à la main), à confirmer. **Vérifié sur la démo et des plages
  fictives seulement** : les coûts des radiateurs et du chauffe-eau viennent toujours des colonnes
  heures pleines / heures creuses relevées, que ce changement ne touche pas.
- **Accueil recomposé** (#884) : « Le chauffage, jour après jour » (sept jours mesurés, puis les jours attendus d'après la météo annoncée, hachurés ; la température dehors écrite sous chaque jour, un seul axe) remplace « Consommation et froid », dont les douze mois restent dans Historique. Une ligne « À gagner par an » donne le plus grand gain connu et mène à « Où sont les économies ? ». Accueil mesuré à 2 464 px pour 2 532.
- **Direction D sur tous les écrans** (#885, sur le socle « L'encre et la chaleur » de #895) : chaque repli montre son chevron (« Voir les valeurs » se lisait comme un texte), les liens ont une seule apparence, le gras est partout en graisse 600, et sur téléphone les tuiles hors Accueil sont les lignes d'un seul objet au lieu de trois cartes empilées.

- **Sur téléphone, quatre tableaux se lisent en fiches** (#914). « Par pièce », « Totaux par année », la signature thermique et « Le vent et la pluie » défilaient de 637 à 1 156 px de côté ; chaque ligne est maintenant une fiche, chaque valeur sous l'intitulé de sa colonne. Sur un écran large, rien ne change.

#### Nouveautés : enablers

- `e2e:titres` mesure aussi les graisses, les replis et les liens peints sur les 12 écrans principaux (#885).
- **Second audit design du 26/12/2026** (`docs/design/direction-d-givre-et-braise.md`) : treize constats mesurés sur dix écrans de la démo et une variante « Givre et braise » de la direction D, avec sa maquette. **Variante non retenue** : la direction appliquée est « L'encre et la chaleur » (D139, #893, #895) ; de celle-ci restent dans l'appli le fil des jours et la ligne des gains.

#### Bugs corrigés

- **Le 1er janvier, le rapport annuel s'ouvre sur l'année qui vient de se terminer** (#1076) quand ses données vont jusqu'au 31 décembre ; sinon sur la précédente, comme avant. Une année déjà choisie sur l'appareil reste.
- **Mensualité en attente de réponse** : changer le mois, le nombre ou « Déjà versé » n'enregistre plus le
  nouveau montant sans avoir répondu à « correction ou changement ? » (l'autre champ est enregistré avec
  l'ancien). Au clavier, Tab atteint la question, et la réponse garde le focus sur la carte.
- **Tableau électrique au clavier** : retirer ou ajouter un disjoncteur, une rangée ou un tableau, ou
  revenir au tableau du foyer, ne fait plus perdre le focus.
- **Heures creuses** : la phrase renvoie à « Paramètres → Contrat et prix », le nom de la page (et non plus
  « Mon contrat »).
- **Une ligne illisible des tarifs de la CRE est écartée** (#1084) : une date qui n'existe pas ou un prix qui n'est pas un nombre ne peut plus donner un coût « NaN € ». Sur les trois fichiers publiés, les lignes lues sont les mêmes en nombre qu'avant.
- **Ce qui part à l’IA dit « une fois par hiver (d’octobre à avril) »** pour le bilan (#1074, D167), et non
  « par saison de chauffe », que les écrans comptent du 1er septembre au 31 août.
- **Mensualité mal tapée** (#1052) : l’appli demande « correction ou changement ? » avant d’enregistrer une
  nouvelle mensualité ; une erreur corrigée n’annonce plus un faux remboursement.
- **« Coupée au tableau » reste à sa place** (#1054, revue) : une coupure notée après coup ne renomme plus une
  panne ancienne dans « Expliquer un mois », et le journal des incidents n’annonce plus « injoignable » un
  radiateur noté coupé.
- **« Où va l'électricité » en très gros texte : la liste seule** (revue v3.2, m-4) : à 200 % sur
  téléphone, les rubans serrés dans 40 px ne se lisaient plus ; la liste prend toute la largeur.
- **Pompe à chaleur sur téléphone : la colonne « Économie » n'est plus coupée** (revue v3.2, m-3) : sous
  600 px, le tableau se lit en fiches, comme les autres.
- **« Comment c’est calculé » s'écrit partout de la même façon**, avec l'apostrophe typographique (revue
  v3.2, m-7 ; revue design, #692).
- **« Je pars », une nuit : plus de conseil de couper le chauffe-eau quand il n'y a rien à gagner** (revue
  v3.2, m-2), et un montant nul a son unité (« ≈ 0 kWh »).
- **La ligne « Veille » ne dit plus « par an » pour quelques nuits** (revue v3.2, m-1) : « ≈ 667 € sur une
  année à ce niveau », comme la page Veille.
- **Au-dessus de 15 kVA, les offres sont de nouveau comparées** (#1035) : le tarif réglementé Base n'existe pas
  à ces puissances, et la comparaison, faite sur les seuls jours que les trois offres savent chiffrer, restait
  vide. Heures creuses et Tempo sont comparées entre elles, et l'appli dit que Base n'est pas proposée
  (comparateur, voiture électrique, offre de marché, rapport). Jusqu'à 15 kVA, rien ne change.
- **Une appli qui ne reçoit plus rien ne rassure plus.** Dans la vue Proche, collecte arrêtée depuis des
  semaines, l'Accueil affichait encore « vous consommez comme d'habitude » et « Il fait bon ». Il dit maintenant le
  dernier jour reçu, qu'il ne sait rien d'aujourd'hui, et qui appeler ; une pièce muette dit aussi qui prévenir.
- **Douze jours de relevés ne font plus une conclusion.** Après une installation récente, l'appli dit « relevé
  du 15 au 26 (12 jours sur 31) » et non « du 1er au 26 » ; ne compare plus les pièces à une année jamais relevée ;
  n'estime plus de simulation (consigne, pompe à chaleur) avec moins de 30 jours de chauffage dans une saison.
- **« Aucun jour inhabituel » ne parle que des jours jugés** : la semaine dit combien le sont, sur sept.
- **Pièces : une seule température par pièce.** Le tableau lisait la sonde du radiateur quand la liste au-dessus
  lisait la station.
- **Le nouveau tarif dit ce qu'il compte** : le chauffage et l'eau chaude, pas toute la consommation du logement.
- **La mensualité conseillée était fausse en cours de période.** L'appli disait « 194 € tomberait juste » alors
  que huit mensualités à 180 € étaient déjà parties : il aurait manqué de l'argent à la régularisation. Elle dit
  maintenant combien verser pour solder cette période sur les mensualités qui restent, et combien pour la
  suivante. Changer la mensualité en route ne recompte plus les mois passés au nouveau montant : le
  « Déjà versé » est retenu, affiché, et se corrige dans Objectifs et alertes.
- **Régularisation : d'où elle vient.** Une phrase compare la facture prévue à la période précédente : hausse, ou
  mensualités trop basses.
- **Le chauffe-eau d'une absence n'est plus « presque gratuit ».** Il était comparé à un « talon » tiré de jours où
  le logement était occupé ; toute sa consommation d'une absence est maintenant comptée, ou il est dit coupé.
- **Vérifier une facture : le solde saisi à la place du total.** Un montant sous la moitié du calcul fait poser la
  question, au lieu d'une explication par le prix ; « un relevé décalé d'un jour ou deux » ne justifie plus
  un écart d'un mois.
- **Une température demandée plus basse de 2 °C** n'accuse plus à tort la signature : la tolérance suit les
  degrés demandés, et la signature n'est mise en cause que si elle est vraiment peu fiable.
- **Page d'une pièce** : « −15 % » précise qu'il s'agit d'euros quand les kWh sont écrits juste à côté.
- **Démonstration** : l'exemple d'analyse IA ne contredit plus « Expliquer un mois » ; un test l'en empêche.
- **La facture du mois reste prévue malgré un trou du compteur** (#1025) : un seul jour Linky manquant l'an
  dernier, ou un trou en janvier, la faisait disparaître sans un mot. « Ma facture » la donne même quand
  l'année ne peut pas être prévue.
- **Fermer l'application en pleine frappe d'une date de contrat** ne garde plus une date à moitié tapée (#1011).
- **« Quelle offre ? » dit pourquoi elle ne compare pas** (#1026) quand aucun jour relevé n'a de tarif connu, au lieu
  de promettre la prochaine collecte.
- **« Part des usages » se lit sans les couleurs** (#1009) : un filet sépare les trois parts, comme sur le graphique dessous.
- **Finitions d'« Air et confort » et de « Historique »** (#926) : une carte qui n'a pas pu se charger a son
  filet, et la liste « Année » dit « Choisir » au lieu d'être vide quand la période n'est pas une année.
- **Une date de contrat laissée incomplète ne change plus rien** (#990) : « 05/12/02 » gardait le jour et
  le mois tapés avec l'ancienne année, sans un mot. La période reprend sa date d'avant, et c'est dit. La
  frappe n'est plus coupée non plus quand le téléphone passe en thème sombre.
- **« Froid » dit ses mois** (#993) : « de novembre à mars », dernier écran où « hiver » n'écrivait pas
  sa période.
- **L'eau chaude et le chauffage se distinguent en noir et blanc** (#904, D172) : les deux couleurs avaient
  la même clarté. L'eau chaude passe à un bleu d'encre (bleu pâle en thème sombre) ; un test tient
  l'écart dans chaque thème.
- **L'objectif d'une pièce et les mois « à climat égal » suivent la règle des jours sans relevé** (#998, D171) : un mois
  perdu annonçait « Objectif atteint ». Quand le radiateur est arrêté volontairement, l'objectif le dit au lieu
  de féliciter ; « Chauffage par degré-jour » ne compte plus le froid des jours sans relevé.
- **Les alertes se lisent comme du texte** : écrites à 14 px, la taille d'une légende, elles passent à 16 px. La ligne sous
  la période est faite de phrases, et « Liste / Plan » ne touche plus la liste des pièces.
- **Le rapport imprimé ou en PDF a ses douze mois** : le tableau de la puissance maximale s'arrêtait à octobre, sans
  rien dire. Ses tuiles disent ce qu'elles comptent (chauffage et eau chaude), et le tableau « Par pièce » montre les
  kWh des jours comparés : une hausse visible n'y porte plus « −5 % ».
- **Baisser sa puissance souscrite se juge sur douze mois** : l'écran Usages le suggérait après huit jours doux.
- **Un seul appareil qui perd des jours ne fait plus baisser son mois « à climat égal »** (#1033) : ses jours sans
  relevé sont estimés d'après ses autres jours du mois et le froid de chacun. À moins de sept jours relevés, rien
  n'est estimé, et la note de la carte le dit.
- **La facture, le budget et la comparaison des offres comptent les heures creuses de la même façon** (#1020,
  D173) : 27 € les séparaient sur les douze mêmes mois.
- **Le bois d'une saison se répartit sur toute la saison** (#1005), et non sur les seuls jours dont la météo est connue.
- **« Où va l'électricité » nomme le chauffage sur chaque ligne du flux** (#1015).
- **La hausse du prix du kWh est enfin nommée** (#999). « Pourquoi ce mois a-t-il coûté plus ? » et « Expliquer
  un mois » disent ce que le prix seul a changé, pour les mêmes kWh, au contrat en vigueur chaque jour ; rien
  n'est dit quand un jour n'a pas de prix connu, ou sous 1 € ou 1 %.
- **Un jour sans relevé n'est plus ni une économie ni une hausse** (#998, #1000, #1001, D171). Sur l'Accueil et
  dans la vue simple, l'attendu ne compte que les jours relevés, et l'écran dit combien manquent : sur les
  données d'essai, 41 jours de panne affichaient −38 %, ils affichent −3 %. Deux semaines hors ligne ne
  retirent plus la pièce de « 12 mois », qui contredisait « Année ». « Pourquoi ce mois a-t-il coûté plus ? »
  compare les mêmes jours des deux années, ou dit qu'il y en a trop peu. « Pourquoi ? » n'apparaît que sous
  « Mois », le seul qu'il explique.
- **Les estimations de fin de mois et d'année comptent les jours sans relevé** (#1001) : consommés eux aussi, ils
  valaient zéro, et une panne de six semaines annonçait une année 19 % moins chère. La ligne « attendu par
  jour » de la bande du mois, « Ce qui a compté » et « Expliquer un mois » suivent la même règle. Une pièce
  longtemps muette sort des réponses aux questions types, nommée, sans emporter les autres.
- **Des chiffres qui disent leur base** : le rapport donne la pente du chauffage en électricité seule et avec le
  bois (#1021) ; l'export
  CSV annonce la sélection qu'il suit, et permet de tout afficher (#1017).
- **Comparateur d'offres et voiture électrique au-delà de 15 kVA** (#946) : l'écran dit que l'offre Base n'existe
  pas à cette puissance, au lieu de rester vide ou d'invoquer des jours manquants ; la voiture électrique rappelle la
  puissance simulée dans « Quelle offre ? », qui la concerne aussi.
- **Vue simple** : l'évolution d'une pièce est celle des euros écrits au-dessus, comme sur sa page (#1012), et une
  pièce hors ligne n'est plus comparée (« 67 % de moins » pour un radiateur muet). La température demandée est
  écrite (#1018).
- **L'analyse de l'IA dit le mois qu'elle commente** (#1013) ; la page Veille dit que son coût est
  celui d'une année au même niveau, et non celui des nuits mesurées (#1022).
- **Tempo : un seul gain partout**, sur les 12 derniers mois (#1002) ; la carte du comparateur le donnait sur
  toute la période, la ligne d'Outils sur une année civile. Le détail par année reste dans le graphique.
- **Le rapport annuel nomme le poêle** (#1006) : l'évolution à climat égal est aussi donnée avec le bois brûlé,
  pour que la baisse de l'électricité ne passe pas pour un effort du foyer.
- **« Pourquoi cette pièce était froide ? »** donne d'abord la température demandée quand elle est tenue (#1007),
  avant la fenêtre ouverte.
- **Offre de marché** : un abonnement annuel saisi comme mensuel, ou des heures creuses plus chères que les
  heures pleines, sont signalés à côté du résultat, sans bloquer (#1014).
- **Avec quelques jours de données, plus de chiffre annuel inventé** : pas de « +7 € par an » (#1003),
  l'abonnement compté depuis le premier jour relevé et non depuis janvier (347 € dans un écran, 76 € dans
  l'autre, #1004), pas de « 0 kWh » pour une année non collectée ni d'« hivers 2026–2027 à 2026–2027 » (#1016).
  « Hiver contre hiver » ne compte plus de bois brûlé avant le premier relevé d'électricité (#1005).
- **L'abonnement saisi à la main suit la vraie longueur de l'année** (#690, D103), 365 ou 366 jours,
  comme les abonnements réglementés (365,25 jusqu'ici) : quelques centimes changent.
- **Une coupure qui traverse un changement d'heure n'est plus comptée deux fois** (#690, D104), et sa durée
  est en heures réelles.
- **« Cette semaine » ne compare plus ce qui n'est pas comparable** (#782). Un radiateur ajouté depuis un an
  faisait une hausse, un radiateur hors ligne une économie : ces pièces sortent des deux côtés et sont nommées.
  Une semaine dont un jour manque n'est plus comparée, et la carte dit pourquoi.
- **« L'entrée d'air » n'est plus un lien vers la pièce Entrée** dans l'analyse de l'IA (#855).
- **Simulateur de chauffe-eau : un jour relevé à 0 kWh compte dans l'année** (#502, D28). Écarté, il était
  remplacé par un jour moyen : un mois d'absence gonflait de 9 % l'année et l'économie de chaque piste.
- **Un jour sans relevé d'une prise n'est plus jamais estimé** (V1), Shelly comme Meross : « Autres usages
  en détail » ne compte que les jours mesurés et la ligne dit « N jours sur M, incomplet ». Jusqu'ici, une
  prise Shelly comptait sa moyenne les jours manquants : ses kWh baissent quand des jours manquent, et le
  reste passe en « Veille » ou « Non attribué ».
- **La page Électroménager dit pourquoi un jour à 0 Wh manque** (V2) : Meross rend aussi 0 pour une prise
  débranchée ou hors ligne, la collecte ne le garde pas.
- **Le bandeau hors ligne ne clignote plus** (#664, D97) : il reste le même d'une vue à l'autre, et n'est
  réécrit (et annoncé aux lecteurs d'écran) que si son texte change.
- **« Mes gestes » : une hausse de tarif ne passe plus pour un effet du geste.** Le chauffe-eau se
  mesurait en euros au prix de chaque jour : un geste noté fin janvier aurait paru coûteux dès la
  hausse du 1er février. Les jours d'avant et d'après sont maintenant comptés au prix du jour du
  geste ; ce qui passe en heures creuses compte toujours.
- **Le même mois ne reçoit plus deux verdicts** (#879, D148). À −5 %, l'Accueil titrait « 1 € de moins
  que d'habitude » et la vue Proche « vous consommez comme d'habitude ». Un seul seuil, celui du verdict
  (±10 %) : dans ce seuil le titre dit « Comme d'habitude », la phrase dessous garde les deux montants et
  le pourcentage, et la vue Proche n'ajoute plus « cela fait environ 1 € de moins ».
- **Volets : le point manquant après « 4 soirs notés »** (#957).
- **Un seul marqueur pour « ça s'ouvre »** (#926, #932, en partie). Les mois du journal des incidents et « Méthode » (fenêtres ouvertes) prennent le chevron des autres replis au lieu du triangle natif ; le groupe « Pièces chauffées du niveau inférieur » perd le bord natif ; le bouton « Afficher le détail des chambres » n'est plus collé au tableau qui le précède.
- **Au clavier, l'anneau de focus d'une ligne de liste est entier** (#919). Le cadre de la liste en rognait trois côtés sur quatre (liste de Pièces, « Pour aller plus loin ») : l'anneau est dessiné dans la ligne.
- **Impression** (#942, #903). Les en-têtes et la première colonne d'un tableau ne gardent plus le gris de l'écran sur le papier blanc ; les clés de légende et les pastilles de couleur s'impriment avec leur couleur ; le mois en bandes n'est plus coupé entre deux feuilles.
- **Finitions du mois en bandes** (#900, #901, #902, #905). Un jour sans relevé a un repère sous sa colonne et il est dit en toutes lettres, au lieu de passer pour un jour à zéro ; « Comment c'est calculé » dit que la ligne en tirets est une moyenne par jour ; la clé de légende d'une ligne en tirets montre deux tirets ; une eau chaude minuscule ne dessine plus un trait mordant sur le chauffage.
- **Finitions de « À faire » et du nouveau tarif** (#908, #910, #911, #912). Avec plusieurs jetons à renouveler, la ligne ne dit plus que leurs noms (« Analyse IA et Linky ») au lieu de trois phrases sur quatre lignes, et un seul jeton ne finit plus par deux points ; après « Masquer jusqu'au prochain tarif », le focus va au titre de l'écran ; la zone du nouveau tarif est remplie au lieu d'être remplacée ; le code resté de l'ancienne alerte de l'Accueil est retiré.
- **Finitions des formulaires d'Outils** (#938, #939, #940, #943, #944, #945). Le curseur de la consigne prend la couleur du système ; le groupe des jours de télétravail perd le bord natif du navigateur ; une question type sur plusieurs lignes n'a plus l'arrondi d'une pilule, et son contour est à 3:1 ; les champs d'un simulateur ont tous 44 px de haut ; le libellé « Puissance » des offres et le message d'erreur d'une facture ne touchent plus leur voisin.
- **Une seule page s'appelle « Chauffe-eau »** (#887, D141). La page des heures creuses et la fiche de la pièce portaient le même titre, et la ligne de Pièces, qui affiche un coût, menait à la page sans coût. La première s'appelle « Heures du chauffe-eau » ; la ligne de Pièces ouvre la fiche (coût, période) ; chacune renvoie à l'autre sous « Pour aller plus loin ».
- **État des données dit quoi faire** (#888). La pastille « à vérifier » de l'en-tête menait à une page sans consigne ; son alerte nomme maintenant la pièce hors ligne, dit de vérifier l'alimentation du radiateur et renvoie à la fiche de la pièce.
- **Écran de verrou : « Déchiffrement… » n'est plus en rouge** (#890). L'attente s'affichait dans la couleur d'une erreur ; elle est maintenant en texte discret, et seul un échec garde la couleur d'erreur.
- **Contrat et prix : un prix saisi le dit** (#889). Changer un prix recalculait tous les coûts sans un mot ; le formulaire affiche maintenant « Enregistré : les coûts sont recalculés. », l'annonce aux lecteurs d'écran et propose « Annuler », qui remet le prix d'avant et rend le focus au champ.
- **Accueil, période « Année » : un seul total à l'écran** (#886). Le verdict disait 838 € depuis le 1er janvier et ≈ 1 106 € en fin d'année, les tuiles 891 € et ≈ 1 171 € ; les tuiles de l'année prennent le périmètre du verdict (bois compris, pièces hors ligne écartées), dit dans leur libellé, comme celle du mois (#749).
- **Vue foyer : les montants de l'Accueil ne changent plus** (#892). Une chambre hors ligne écartait tout le groupe « Chambres » du mois (22 € au lieu de 26 € sur la démo) ; le groupe garde maintenant ses autres chambres et le verdict dit « hors Chambres (en partie) ».
- **WebKit (Safari) : plus d'erreur « ResizeObserver loop » quand un chargement se termine pendant un
  redimensionnement** (#937). WebKit exécute les suites de chargement en attente au retour d'un
  observateur de taille, à l'intérieur de sa boucle de livraison : la page s'y redessinait, et la
  nouvelle barre d'onglets, observée là, était sautée (deux fois en CI ; une fois sur vingt en local,
  sous charge). Les trois observateurs de l'appli (graphiques, barre d'onglets, plan) passent par un
  seul (`web/src/resize-watch.ts`), qui n'observe que depuis une image d'animation et n'observe plus
  rien pendant que la page change. Sans effet visible ; le parcours « cycle de vie » de WebKit ne
  rougit plus `main` à tort.
- **Au clavier, un long tableau ne reste plus caché sous la barre d'onglets** (#914, WCAG 2.4.11).
  Sur téléphone, un tableau lu en fiches, plus haut que l'écran, pouvait recevoir le focus alors
  qu'il commençait sous la barre : la page remonte maintenant jusqu'à son début.
- **Une heure hors ligne la nuit du changement d'heure d'automne n'est plus dite « environ 2 h »**
  (revue de code du 23/12, #871 L17).
- **« Expliquer un mois » : un jour perdu par une pièce à côté d'une coupure générale ne compte plus 0** (#871
  L20) : les deux jours sortent des deux mois.
- **« Ma journée » dit qu'un radiateur est arrêté, et depuis quand** (revue v3.2, m-6), comme Pièces, au lieu
  de « aucun relevé ce jour-là » ; il n'est plus compté dans le reste du compteur.
- **Le bilan écrit par l'IA nomme sa période** : « hiver 2025-2026, d'octobre à avril », et non « saison de
  chauffe », qui va de septembre à août partout ailleurs (D167, à confirmer ; #828).
- **L'import des soirs « volets fermés » ne garde que des jours qui existent** (#1085), à l'import comme à la relecture.

#### Enablers techniques

- **Deux parcours n'attendent plus un temps fixe** (#871) : « fonctions » et « Ma journée » attendent que
  l'application ait fait ce qu'un geste déclenche, puis que l'écran soit prêt ; un test refuse le retour d'un
  `waitForTimeout` dans ces deux fichiers. D'autres parcours en gardent encore.
- **Outils de l'application à jour** (remplace #874) : Playwright 1.66 (WebKit 27.2), Vite 8.4,
  TypeScript 7.1, Vitest 5.1.2, axe 4.14.1, et le correctif de `cross-spawn` (outil de développement,
  faille propre à Windows). `hash-wasm` et `libsodium-wrappers`, qui voient la phrase de passe et
  scellent les secrets, restent à leur version : la première sort après deux ans avec un second
  mainteneur, la seconde a cinq jours. Dependabot les propose désormais à part, et attend quatorze
  jours avant de proposer une version npm.
- **Un libellé de formulaire ne perd plus sa dernière lettre** dans WebKit 27.2 avec le texte à 200 %
  (Mon logement, « Nature », « Précision ») : ces libellés passent à la ligne en entier.
- **Un champ de date garde son anneau de focus au clavier** dans WebKit 27.2, qui place le focus dans le
  jour, le mois ou l'année et non plus sur le champ.
- **Le balayage et le clavier dans un sixième job de la CI** (`e2e-balayage`, D95) : ils tournent en
  parallèle du job `e2e` au lieu d'en allonger la durée ; la porte locale les joue toujours.
- **« d’octobre », « d’avr. »** (#1077) : le lien « Pourquoi ? » de l'Accueil (lecteur d'écran) l'écran « Expliquer un mois » et la liste des flambées (lecteur d'écran) élident « de » devant avril, août et octobre.
- **Dependabot attend quatorze jours avant de proposer une version pip ou une action toute juste publiée** (#1083), comme pour npm ; les correctifs de sécurité ne sont pas retardés. Un test le vérifie.

## v3.1 — décembre 2026 : prises Meross

Demandée par le propriétaire le 30/11/2026 (jalon « Matériel », par le cloud Meross,
[cadrage](docs/bmad/revues/v3.1-cadrage.md), D105 à D109 tranchées le 02/12). Revue de fin de version par
les **72 personas** et revue design des écrans touchés (mobile et bureau, clair et sombre, texte à 200 %,
Chromium) : [`docs/bmad/revues/v3.1.md`](docs/bmad/revues/v3.1.md). **Pas encore vérifié sur les vraies
données** : aucun total n'a été comparé à l'application Meross, et les conditions du compte Meross restent
à vérifier.

### Moteur (collecteur)

#### Nouveautés : fonctionnalités

- **Les prises Meross sont collectées chaque nuit** (#700, #701) : un diagnostic à la main d'abord, puis
  les jours terminés de chaque prise, chiffrés ; un jour gardé n'est jamais réécrit.
- **Analyse du mois et « Électroménager commenté » par l'IA**, sous pseudonyme (#717, #721).

#### Bugs corrigés

- La restauration compare le sel et la dérivation au `keyinfo` et nomme les documents absents (#841).
- L'audit ne prend plus l'heure répétée d'octobre pour un « pic impossible » (#841).
- Une réécriture par l'IA retenue par un plafond garde le premier texte, dit non vérifié (#841).

#### Enablers techniques

- Actions des workflows épinglées par SHA ; attestation du déploiement signée par un job à part (#841).
- Les tests qui relisent les workflows s'exécutent en CI, et une garde refuse un test ignoré faute de
  module (#759, #871).

### Application

#### Nouveautés : fonctionnalités

- **Usage « Électroménager »** (#702, D105) : les appareils additionnés, avec le détail ; un jour sans
  relevé n'est ni zéro ni estimé, le total est dit « incomplet ».

#### Nouveautés : enablers

- Prises Meross dans « État des sources » et ⚙ Sources (#770, #752).
- Démo avec des prises Meross fictives (#703).

#### Bugs corrigés

- « Autres usages en détail » n'estime plus les jours sans relevé d'une prise Meross (un jeu fictif y
  donnait 189 kWh pour 65 mesurés).
- Le bloc « ce qui a été envoyé à l'IA » se défile au clavier.
- Une prise Meross mesurée un jour sur deux ou moins n'est plus prise pour un appareil permanent (un
  cycle d'exactement un jour sur deux passe encore) ; la veille n'est diminuée que de l'énergie portée
  par les lignes d'appareils.
- Facture : les jours sans prix comptent au prix moyen, et « autres usages » n'absorbe plus leur
  chauffage ni leur eau chaude (#841).
- « À climat égal » : seuls les jours avec température sont divisés par les degrés-jours (#841).
- « Mois par mois, à climat égal » ne divise plus le mois en cours par les degrés-jours des jours pas
  encore relevés (au 1er du mois, le mois corrigé tombait de moitié) (audit du 26/12).
- « Expliquer un mois » garde la météo d'un février de 29 jours (audit du 26/12).
- « Cette semaine » compare 7 jours à 7 autour d’un 29 février (#881).
- « Ce qui a compté » ne compare plus une période entière à un an dernier que la collecte ne couvre
  qu'en partie (audit du 26/12).
- « Autres usages en détail » ne dit plus « aucun appareil permanent à déduire » sous une ligne
  permanente mesurée quelques jours (#871).

#### Enablers techniques

- Documentation des prises Meross (#704).
- Audit design et UX du 26/12 (`docs/design/audit-2026-12.md`) et proposition de direction D « L'encre
  et la chaleur » en maquettes statiques (`docs/design/maquettes/`) : rien ne change dans l'appli ;
  cinq défauts ouverts en issues (#886 à #890).


- **Direction D « L'encre et la chaleur »** (D139, tranchée le 26/12, #893), premier lot : l'interface
  passe à l'encre sur du papier dans toute l'appli (l'iris ne garde que le contour du focus), titres et
  chiffres en Bricolage Grotesque, texte en Atkinson Hyperlegible Next, embarquées (54,7 kB, hors
  ligne compris) ; l'Accueil est à plat, le verdict en grand, un contour seulement sur ce qui se
  touche. Les couleurs de données et d'état ne changent pas. Puis **le mois en bandes** : sur « Mois », le verdict
  montre une colonne par jour (chauffage sous eau chaude), l'attendu moyen d'un jour en tirets et les
  jours à venir en hachures, à la place de la jauge ; les colonnes s'additionnent au montant du
  verdict. Puis **« À faire »** (D140, #906) : une liste de lignes touchables, la plus urgente
  d'abord (froid prolongé, radiateur hors ligne, jeton à renouveler, nouveau tarif), à la place des
  alertes empilées ; l'alerte complète du nouveau tarif est sur l'écran des offres. Puis **Pièces et
  la page d'une pièce à plat** (#896, point 3) : les sections sont séparées par un filet, plus de cartes ;
  un contour reste à ce qui se touche. Puis **Historique, Usages et Air et confort**, de la même
  façon : les tuiles des deux hivers et les verdicts d'Air et confort perdent aussi leur boîte.
  Puis **État des données** (bilan, sources, journal des incidents). Puis **les quatorze
  écrans d'Outils** (simulations, facture, plannings, explication d'un mois, exports) : une liste
  qui ouvre quelque chose garde son contour, une liste de résultats devient des lignes de la page.
  Puis les sous-écrans
  d'Historique et d'Usages, Chauffe-eau, Ma journée et Aide, puis les neuf écrans de Paramètres et
  le rapport annuel : tous les écrans du téléphone sont à plat.
- **Au bureau, les onglets passent dans un rail à gauche** dès 1 280 px, toujours visible en bas d'une
  longue page ; les listes et les formulaires s'arrêtent à 768 px, pour que l'œil retrouve la valeur au
  bout de sa ligne (D163, #955). La vue simple ne change pas.
- **Contrat et prix : chaque période a un titre et ses champs une étiquette** (« Depuis le »,
  « Puissance », « Offre »), la croix est à côté du nom de la période qu'elle retire (#964) ; sur un
  téléphone, le contrat partagé se lit en fiches au lieu de défiler de côté (#965).
- **« À faire » dit aussi le plus grand gain** (D166, #913), dernière ligne de la liste.
- **Accueil : le montant du mois est écrit une fois**, dans le verdict ; la tuile dit l'écart avec l'an
  dernier (D165).
- **Une date tapée chiffre à chiffre est la date enregistrée** : la page se redessinait à chaque chiffre
  et ramenait au mois (15/11/2023 devenait 01/03/2023) ; la période déplacée garde le focus (#981).
- **« Aller au contenu »**, premier arrêt du clavier (#983).
- **Voiture électrique : la puissance souscrite simulée est dite.** Choisie dans « Quelle offre coûte le
  moins ? », elle changeait les montants sans un mot, et à 18 kVA l'écran accusait les relevés (#946).
- **Impression** : un graphique tient dans la feuille au lieu d'être coupé (#984) ; en thème sombre, la
  page s'imprime en clair, par le bouton ou par le menu du navigateur (#966) ; les commandes d'écran ne
  sortent plus (#967), les pastilles de légende et le nom de la pièce sortent.
- **Ma journée** : une date tapée ouvre son jour une fois finie, pas à chaque chiffre.
- Finitions des écrans à plat : tableaux alignés sur le texte (#954), titre de verdict (#941), calendrier
  des flambées à lire et non à toucher (#953), faits et ligne à toucher séparés (#920), espacements
  (#921, #970), tuiles du rapport deux par deux (#968), pièces suivies sans cadre (#969), un jour sans
  relevé le dit (#958), ponctuation (#957).

`main` a reçu depuis la v3.0 d'autres travaux (fonctions IA, refonte graphique, onglet Usages, outillage),
hors de ce cadrage : la revue v3.1 ne les juge pas.

## v3.0 — novembre 2026 : consolidation

Lancée par le propriétaire le 13/11/2026 (« 2.4 2.5 2.6 2.7 2.8 2.9 3.0 »), la dernière version demandée,
cadrée sur des constats mesurés et sans aucune fonction nouvelle ([cadrage](docs/bmad/revues/v3.0-cadrage.md)).
Revue de fin de version par les **72 personas**, revue design de **toutes les vues** (mobile et bureau,
clair, sombre, contraste élevé, couleurs forcées, texte à 200 %, Chromium et WebKit), mesures de fin
écrites comme référence : [`docs/bmad/revues/v3.0.md`](docs/bmad/revues/v3.0.md) ; revue de code
complète à part. Aucune donnée réelle lue ni réécrite ; aucune décision tranchée (revue, § 10 : D98 à
D104, dans le [tableau des décisions](docs/bmad/decisions.md)).

- **Année par année dit juste quand deux usages manquent** (#676, #682) : « sans le chauffage ni le
  chauffe-eau (non mesurés) », et plus de « pour le » suivi de rien ; la phrase réelle d'aujourd'hui ne
  change pas.
- **« Écart en % » par une seule règle** (#677, #686) : six écritures à la main passent par `pctChange` ;
  la garde voit les deux formes ; aucun chiffre affiché ne change (texte de toutes les routes comparé).
- **Les calculs tenus par la mutation** (#678, #685 ; #679, #687) : `analysis.ts` 58,2 % → 98,5 %,
  `aggregate.ts` 71,7 % → 97,0 %, `offpeak.ts` 80,9 % → 95,1 %, `wood.ts` 83,8 % → 94,5 %, dans la mesure
  complète désormais ; les lecteurs par source d'État des données (`data-quality.ts` 80,7 % → 91,0 %).
- **Heures creuses datées** (#684, #688, trouvé par la mutation) : une demi-heure à 80 % tout juste
  d'heures pleines est « clairement pleine », comme 80 % d'heures creuses est « clairement creuse » ;
  aucun chiffre de la démo ne bouge (D98).
- **Un seul tableau des décisions du propriétaire** (#680, #683) : D1 à D104, par sujet, avec leur état
  et ce que chacune débloque, tenu d'accord avec les revues par un test.
- **Revue de fin de version** (revue, § 5 et § 6) : aucun défaut bloquant ; aucune violation d'axe sur
  424 pages en Chromium, en AAA en contraste élevé ; une ponctuation ou un nombre seul en début de ligne
  sur 37 pages (D99) et un titre d'onglet qui ne suit pas la vue (D100), tracés ; premier écran
  128,84 kB (+ 0,19 kB pour la version, revue de code comprise) ; installations de WebKit de 20 à 44 s depuis le cache de #672 ;
  captures de référence régénérées dans la police de la CI, acceptées par la garde.

## v2.9 — novembre 2026 : documentation et reprise

Lancée par le propriétaire le 13/11/2026 (« 2.4 2.5 2.6 2.7 2.8 2.9 3.0 »), cadrée sur ce qu'un repreneur
ne pouvait pas faire depuis le dépôt seul ([cadrage](docs/bmad/revues/v2.9-cadrage.md)). Revue de fin de
version par les **72 personas**, revue design (aucun écran changé, `dist/` identique, vérifié) et revue de
code par agent : [`docs/bmad/revues/v2.9.md`](docs/bmad/revues/v2.9.md). Aucune donnée réelle lue ni
réécrite ; les formes retenues par les PR restent des propositions (revue, § 10 : D94 à D97).

- **CONTRIBUTING cite chaque script e2e** (#652, #658) : les 22 scripts de `web/package.json`, avec les
  jobs de `ci.yml` qui les lancent, tenus d'accord par un test.
- **La CI bornée et ses durées relevées par une commande** (#653, #663) : chaque installation de
  navigateur à 10 min, chaque job e2e à 40 min ; `node scripts/durees-ci.mjs` relève les durées d'un run
  ou des derniers runs de `main`. Le contrôle de la page publiée aussi (#669, #670) : chaque lecture
  réseau, l'attente du service worker et le job `site-en-ligne` (20 min) ; plus de collecte tenue 6 h.
- **Le balayage dit pourquoi une ouverture échoue** (#654, #660, #648) : statut du document, fichiers non
  servis (chemin seul ; rien de `data/` sur les vraies données) et erreurs de console, avec un
  auto-contrôle ; aucun nouvel essai.
- **Les outils du contributeur disent ce qui est vrai sur son poste** (#655, #659) : le conseil des
  captures selon le cas (macOS, `fc-match` absent, DejaVu Sans absente) ; l'outil de mutation du
  collecteur ne copie que les fichiers suivis (et, depuis la revue, aucun chemin en `../`).
- **`collector/audit.py` commence à se découper** (#656, #661) : un plan pour `audit.py` et `charts.ts`
  ([étude](docs/etudes/decoupage-audit-charts.md)) ; le catalogue des contrôles et des seuils dans
  `audit_catalogue.py`, déplacé sans un caractère changé (1 623 → 1 380 lignes) ; le seuil
  `part_decalee` tenu des deux côtés par un test (#662, #666 ; mutation du catalogue 94,7 %).
- **e2e** (#665) : le bandeau hors ligne se lit une fois rempli ; le clignotement de l'application reste
  à décider (#664).
- **Revue de fin de version** (revue, § 6 et § 12) : aucun défaut bloquant ; premier écran 128,65 kB,
  inchangé ; constats mineurs regroupés dans #673 ; captures de référence régénérées dans la police
  de la CI, acceptées par la garde. L'installation de WebKit lente (#671) : les archives apt de WebKit gardées dans le cache d'Actions (#672).

## v2.8 — novembre 2026 : dette de code, une règle à un endroit

Lancée par le propriétaire le 13/11/2026 (« 2.4 2.5 2.6 2.7 2.8 2.9 3.0 »), cadrée sur la taille des
fichiers, les règles écrites en double et la mesure complète de la mutation de la v2.7
([cadrage](docs/bmad/revues/v2.8-cadrage.md)). Revue de fin de version par les **72 personas**, revue
design (un écran, le rapport annuel, dans des cas limites ; rien ne bouge sur la démo) et revue de code
par agent : [`docs/bmad/revues/v2.8.md`](docs/bmad/revues/v2.8.md). Aucune donnée réelle lue ni réécrite ;
les formes retenues par les PR restent des propositions (revue, § 10 : D90 à D93).

- **Chiffrement tenu par ses tests** (#637, #644) : `crypto.ts` 77,6 % → 98,0 % (plafonds d'itérations,
  bornes d'Argon2id, `keyinfo.json`, clé non exportable et effacée) ; la cause du recul était un fichier
  de tests sorti en entier de la mutation parce qu'il lisait `collector/kdf.json`. `missingText` testé
  (`periods.ts` 94,4 %).
- **« À climat égal », une seule règle** (#638, #646) : `perDjuChange` et `ratioChange` (`aggregate.ts`)
  pour sept écrans, `markerWindow` pour les travaux et le niveau du bas ; le rapport annuel n'écrit plus
  « +∞ % », « NaN % » ni un pourcentage sur une année trop douce (même règle que la carte annuelle) ;
  `windowDays` mort de `breakdown.ts` retiré.
- **« Recharger l'application » rend toujours la main** (#639, #647) : après un échec, le worker est
  réinscrit et le bandeau de mise à jour revient ; une version en attente ne fait plus attendre 15 s
  (Chromium). Données chiffrées, notes et clé gardées.
- **Gardes qui comptent ce qu'elles écartent** (#640, #643) : une requête relayée non servie rend le
  script e2e rouge ; la garde du relais voit toute écriture ; l'outil de mutation du collecteur ne compte
  plus une erreur de pytest comme un mutant tué ; le message de la garde de taille nomme la vraie cause.
- **`collector/__main__.py` découpé** (#641, #645) : 1 234 → 898 lignes ; les réglages du foyer dans
  `reglages.py`, le résumé du job dans `resume.py`, déplacés sans changement.
- **Revue de fin de version** (revue, § 6 et § 12) : mesure complète de la mutation (88,6 %, aucun recul) ;
  premier écran 128,65 kB (+ 0,24 kB, D91) ; aucun défaut bloquant ; constats mineurs dans #649 ;
  captures de référence régénérées dans la police de la CI, acceptées par la garde.

## v2.7 — novembre 2026 : robustesse des tests, la mutation là où elle n'est jamais passée

Lancée par le propriétaire le 13/11/2026 (« 2.4 2.5 2.6 2.7 2.8 2.9 3.0 »), cadrée sur une mesure de la
mutation fichier par fichier ([cadrage](docs/bmad/revues/v2.7-cadrage.md)). Revue de fin de version par
les **72 personas**, revue design (aucun écran changé, vérifié) et revue de code par agent :
[`docs/bmad/revues/v2.7.md`](docs/bmad/revues/v2.7.md). Aucun écran, aucun calcul, aucune donnée réelle
ne change ; les formes retenues par les PR restent des propositions (revue, § 10 : D86 à D89).

- **Calculs tenus par leurs tests** (#621 à #623, #627, #628, #630) : l'estimation d'une pièce hors ligne
  (`room-offline.ts`, 77,6 % → 95,8 %, dont le partage de l'écart Linky entre deux pièces hors ligne le
  même jour), la journée type, le talon et la pointe de la courbe Linky (`curve.ts`, 76,0 % → 93,5 %),
  le verdict de chaque année et les trous d'État des données (`data-quality.ts`, 66,1 % → 80,7 %) ;
  chaque test vu rouge sur ses mutants, les survivants restants écrits avec leur raison. Le code mort
  `windowDays` de `curve.ts` est retiré.
- **Mutation du collecteur sans dépendance** (#624, #632) : `scripts/mutation_collecteur.py`
  (bibliothèque standard, à la main, jamais en CI, sur une copie sans `data/`) ; les contrôles de
  l'audit (`audit.py`, 62,9 % → 70,1 %), dont la corrélation du décalage de fuseau qui survivait à toute
  la suite. Le choix de l'outil reste au propriétaire (D86).
- **Balayage** (#625, #629) : un texte coupé dans un graphique en lignes HTML est vu (`texte-coupe`),
  avec son auto-contrôle.
- **e2e** (#631) : une requête relayée à la prévisualisation résiste à une connexion coupée
  (`ECONNRESET`), par une seule fonction tenue par un test.
- **Revue de fin de version** (revue, § 6 et § 12) : mesure complète de la mutation (neuf fichiers,
  87,7 %) ; elle trouve `crypto.ts` redescendu à 77,6 % depuis Argon2id (#633) ; aucun défaut bloquant ;
  constats mineurs dans #634 ; captures de référence régénérées dans la police de la CI, acceptées par
  la garde.

## v2.6 — novembre 2026 : accessibilité et gestes, en WebKit aussi

Lancée par le propriétaire le 13/11/2026 (« 2.4 2.5 2.6 2.7 2.8 2.9 3.0 »), cadrée sur deux sondes
(WebKit sur les 46 routes, clavier seul sur 426 arrêts) et sur les réserves écrites des personas
([cadrage](docs/bmad/revues/v2.6-cadrage.md)). Revue de fin de version par les **72 personas**, revue
design des écrans changés et revue de code par agent :
[`docs/bmad/revues/v2.6.md`](docs/bmad/revues/v2.6.md). Les formes retenues par les PR restent des
propositions (revue, § 10 : D81 à D85) ; aucune donnée réelle lue ni réécrite.

- **Au clavier seul** (#594, #607) : chaque route et chaque pièce sont parcourues au clavier en CI
  (`npm run e2e:clavier`, Chromium et WebKit) : un anneau de focus à chaque arrêt, l'élément focalisé
  jamais peint sous un autre. Un champ d'un tableau qui défile n'est plus caché sous sa colonne collante
  (⚙ Sources → État des appareils), ni, dans WebKit, sous la barre d'onglets ; « Pièces affichées » se
  ferme quand le focus le quitte.
- **Toute attente par la règle unique** (#593, #601) : « chargement… » et « calcul… » passent par la
  même ligne annoncée que « Chargement… » ; le résumé replié de l'audit détaillé est annoncé ; une zone
  dessinée deux fois reste occupée jusqu'au dernier dessin.
- **WebKit en CI** (#595, #596, #602, #608, #613) : le balayage et son explorateur de contrôles, les trous
  d'un vrai compte et neuf parcours tournent aussi dans WebKit (moteur de Safari), dans un second job en
  parallèle ; la liste de ce qui y tourne est écrite une fois et tenue par un test ; les hauteurs y sont
  mesurées sans être jugées.
- **Cinq défauts propres à WebKit**, trouvés par ces gardes et corrigés : une liste d'« Alerte froid
  prolongé » renvoyait la page 900 px plus haut (#599) ; la bulle d'un graphique laissait un défilement en
  largeur (#600) ; « Recharger l'application » vidait le cache des données chiffrées (#604) ; une carte
  ouverte hors ligne ne revenait pas par « Réessayer » (#605) ; après « Recharger » du bandeau, la page
  rechargée gardait une version « en activation » (#606). À revoir sur un vrai iPhone (revue, § 9).
- **Plan de la maison** (#597, #603) : pendant un glisser, les noms s'écartent de la marque et suivent
  leur pièce, par la même règle que le dessin posé, une fois par image.
- **Revue de fin de version** (revue, § 6 et § 12) : un défaut bloquant ouvert au jalon, #614 : à 200 %, au
  clavier, les listes d'un tableau de champs (Air et confort) restent sous la colonne collante (Chromium)
  ou se peignent sur les noms (WebKit), sa forme attend la décision D81 ; un contrôle intermittent de la
  démo (Trusted Types) corrigé, cause tenue ; captures de référence régénérées dans la police de la CI,
  acceptées par la garde ; constats mineurs dans #615.

## v2.5 — novembre 2026 : ce que l'appli dit, exactement

Lancée par le propriétaire le 13/11/2026 (« Lance une 2.4 2.5 2.6 2.7 2.8 2.9 3.0 »), cadrée sur les
constats mesurés encore ouverts des revues v2.3 et v2.4 ([cadrage](docs/bmad/revues/v2.5-cadrage.md)) :
que chaque phrase de l'appli soit vraie et dite à qui doit l'entendre. Revue de fin de version par les
**72 personas**, revue design des écrans changés et revue de code par agent :
[`docs/bmad/revues/v2.5.md`](docs/bmad/revues/v2.5.md). Les formes retenues par les PR restent des
propositions (revue, § 10 : D78 à D80) ; aucune donnée réelle lue ni réécrite.

- **Attentes annoncées** (#579, #585) : « Chargement… » est écrit une fois et dit dans une ligne
  `role="status"` ; une vue chargée à la demande est `aria-busy` jusqu'à son dessin ou son échec ; les
  quatre recopies du chargement à la demande de `pages.ts` passent par `lazyView`. Par la revue : le
  bilan d'État des données et les simulateurs solaire et thermodynamique ne restent plus « occupés »
  une fois dessinés, et le balayage le vérifie sur toutes les routes.
- **Année par année** (#580, #589) : un seul compte de jours manquants par année ; l'usage déjà « non
  mesuré » dans sa colonne est nommé, pas recompté (« sans le chauffe-eau (non mesuré), et 45 jours
  manquants pour le chauffage ») ; la note d'Hiver contre hiver commence par une majuscule.
- **« Récupérable ? »** (#581, #587) : la méta chiffrée du rattrapage dit quelles pièces ont été
  redemandées ; une pièce qu'Intuis ne liste plus n'hérite plus du « redemandé » d'une autre. Le
  journal public reste par série et par mois.
- **Courbe Linky** (#582, #586) : la collecte et le rattrapage marquent les jours lus en entier avec la
  lecture 2026 (section `read` du fichier chiffré de la courbe, rien d'autre n'est réécrit) ; Journée
  type ne dit plus « rangé avec l'ancienne lecture » qu'au conditionnel, pour un jour sans marque.
- **Captures de référence** (#583, #588) : écrites dans `web/e2e/screenshots/` seulement dans la police
  de la CI (DejaVu Sans), sinon dans `screenshots-poste/` (jamais commité), garde dans le processus qui
  les écrit ; CONTRIBUTING dit comment régénérer et cite `e2e:trous`.
- **Revue de fin de version** (revue, § 6 et § 12) : la correction `aria-busy` ci-dessus, avec un
  invariant du balayage vu rouge ; captures de référence régénérées dans la police de la CI, acceptées
  par la garde ; #576 fermée (ses six constats repris par le lot).

## v2.4 — novembre 2026 : données manquantes ou mal affichées

Demande du propriétaire du 13/11/2026 (« traiter le problème de data manquantes ou mal affichées,
vérification complète »), sans document de cadrage : le contenu vient du **premier bilan réel**, le
journal public du run Diagnostic `43418619021` (nombres par contrôle et par mois seulement ; aucune
donnée réelle lue). Revue de fin de version par les **72 personas**, revue design des écrans changés et
revue de code par agent : [`docs/bmad/revues/v2.4.md`](docs/bmad/revues/v2.4.md). Les gestes sur le
compte réel sont au propriétaire, dans l'ordre de la revue (§ 9) ; les choix de données et de mise en
page restent des propositions (§ 10).

- **« Pics impossibles »** (#567, #571) : 59 648 cas au premier bilan, dus au contrôle, pas aux
  données : le maximum Linky est rangé en kVA quelle que soit l'unité brute de la réponse (VA). Le
  test part d'un jeu écrit par le collecteur lui-même. Rien n'est réécrit.
- **Heures qui ne font pas le jour** (#568, #573) : la courbe Linky au format 2026 est lue avec le pas
  donné une fois en tête et **une seule** grandeur (la puissance active), plus jamais la somme de
  plusieurs ; le bilan public dit quel genre de série porte les cas ; Compteur → Journée type → « Une
  journée » écrit le total du jour du compteur, qui fait foi, et dit quand la courbe ne le retrouve
  pas. La cause des 77 jours reste à confirmer par le prochain bilan et l'inventaire ; la courbe déjà
  rangée n'est pas reprise.
- **Rattrapage sans écrasement** (#569, #572) : case « Rattrapage des jours manquants » de Collecte
  quotidienne : Intuis, station et courbe Linky (24 mois chez Enedis) ; ajoute seulement, jamais un
  jour présent, idempotent, sous les plafonds, jamais fatal ; journal par série et par mois, sans
  valeur ni nom. État des données dit, trou par trou, si c'est récupérable et, après un rattrapage
  resté vain, pourquoi.
- **Trous réels à l'écran** (#570, #574) : un appareil sans relevé n'est jamais compté 0 (« non
  mesuré ») ; un total qui contient des jours manquants porte « incomplet » ; une comparaison laisse
  hors des deux côtés, en le nommant, un appareil sans relevé d'un côté ou ajouté depuis (Accueil, vue
  Proche, Année par année, rapport, Hiver contre hiver, Expliquer un mois, Questions types) ; le bilan
  sépare les trous des pièces chauffées et du chauffe-eau. La fixture `trous-reels` reproduit la forme
  des trous du vrai compte (jours déplacés, aucune valeur) ; `npm run e2e:trous` dans la CI.
- **e2e** (#575) : « carte hors ligne » ne dépend plus du préchargement des vues.
- **Revue de fin de version** (revue, § 6 et § 12) : la case du rattrapage porte dans GitHub le nom que
  l'appli dit de cocher (un test les tient d'accord) ; SECURITY.md dit que les réglages du foyer gardés
  en variables d'Actions sont visibles dans les journaux publics, à migrer en secrets ; README à jour ;
  captures de référence régénérées dans la police de la CI.

## v2.3 — novembre 2026 : fiabilité et suites des revues

Les dettes mesurées par les revues de fin de v2.0 à v2.2 et les suites de la revue v2.2
([cadrage](docs/bmad/revues/v2.3-cadrage.md), version lancée par le propriétaire le 13/11/2026) :
de la marge sous les limites de hauteur de l'Historique et de l'Accueil sans retirer d'information,
le premier écran sous la moitié du budget de taille, la mesure des hauteurs dans le dépôt, et un jour
rangé dans deux fichiers d'année lu une fois partout. Revue de fin de version par les **72 personas**,
revue design des écrans changés et revue de code par agent :
[`docs/bmad/revues/v2.3.md`](docs/bmad/revues/v2.3.md). Les choix de mise en page des PR restent des
propositions que le propriétaire peut refuser (revue, § 10).

- **Historique** (#553, #559) : le choix « Comparer » de « Hiver contre hiver » devient une liste,
  comme « Période » à côté (trois lignes, 142 px, sur une seule) : 3 181 → 3 083 px à 360 × 800, la
  marge sous les 4 écrans passe de 19 à 117 px.
- **Accueil** (#554, #563) : « Comparer les offres » finit la phrase du nouveau tarif ; le lien vers
  l'Historique tient sur une ligne ; « Lire l'analyse complète » devient un lien de pied de carte :
  2 507 → 2 432 px sur iPhone 13, marge de 25 à 100 px. Mêmes montants, mêmes liens.
- **Premier écran** (#555, #562) : les vues de l'Historique, du Compteur et des outils (`analyse`,
  `compare`) se chargent à la demande, puis en arrière-plan une fois le premier écran affiché (pas sur
  un réseau lent ou mesuré) : 151,3 → 126,0 kB gzip, **45 %** du budget (54 % avant) ; le script de
  taille échoue si l'une revient dans le premier écran.
- **Hauteurs des écrans** (#556) : les cinq limites écrites une fois (`web/e2e/hauteurs-limites.mjs`),
  lues par la garde et par `npm run e2e:hauteurs`, qui imprime le tableau des revues et chaque marge
  (dans la CI).
- **Suites de la revue v2.2** (#550, #558, #560) : un jour rangé dans deux fichiers d'année est lu une
  fois partout (`verify`, l'export CSV, les alertes, le rapport mensuel ; dans l'appli les heures, les
  demi-heures, la courbe et la station), avec un vecteur de test partagé par Python et TypeScript ;
  `verify` écrit les totaux comme l'appli, et ceux d'avant quand un tel jour existe ; le rapport
  d'audit dit l'unité de chaque valeur ; `valeur-figee` ne signale plus une prise en veille ni une
  pièce dont la température bouge dans la journée ; Linky et station : « collecte en échec » avec la
  règle d'Intuis ; un audit en échec arrête Diagnostic en disant pourquoi ; à 200 %, aucune marque
  d'appareil n'est peinte sur un mot du plan.
- **Revue de fin de version** (revue, § 6 et § 12) : `verify` ne dit plus « un jour dans deux fichiers »
  sur une archive qui n'en a pas (les dixièmes de Wh additionnés dans un autre ordre) ; l'architecture et PROJET.md à jour ; captures de référence régénérées dans la police de la CI.

## v2.2 — novembre 2026 : audit des données

Toutes les données reprises et vérifiées : bonnes dates, bonnes valeurs, trous et chevauchements
([feuille de route](docs/bmad/feuille-de-route.md), #532, demande du propriétaire du 12/11/2026), plus
les finitions de la revue de fin de v2.1 (#541) et la préférence « tableaux ouverts » (#546). Revue de
fin de version par les **72 personas**, revue design des écrans nouveaux ou changés et revue de code
par agent : [`docs/bmad/revues/v2.2.md`](docs/bmad/revues/v2.2.md). Le premier rapport sur les vraies
données est un geste du propriétaire ; les seuils marqués « hypothèse » s'y confirment (revue, § 9 et
§ 10).

- **Audit des données** (#532)
  - Dates et chevauchements (#545) : `collector/audit.py`, lancé par le workflow **Diagnostic** (case
    « Bilan qualité et audit des données »), lit toutes les séries datées sans aucun appel d'API ni
    aucune écriture : dates impossibles, même instant écrit deux fois, jour rangé dans le fichier d'une
    autre année ou dans deux fichiers, heure sautée au passage à l'heure d'été, heures décalées, Intuis
    et Linky décalés, jour estimé qui a des heures mesurées, tarifs additionnés, même énergie mesurée
    par deux sources. Le journal public ne montre que des nombres par contrôle et par mois ; le détail
    est un artefact chiffré avec la clé des données (7 jours), ouvert dans État des données → Année par
    année → « Audit détaillé des données », vérifié champ par champ et gardé scellé sur l'appareil.
  - Un jour présent dans deux fichiers d'année n'est plus additionné par l'appli : une seule valeur,
    celle du fichier de son année, pour l'énergie, les tarifs et les températures, comme le bilan
    qualité (#545).
  - Les valeurs (#547) : heures qui ne font pas le jour, radiateurs au-dessus du compteur, énergie
    impossible, unité (mille fois trop petite ou trop grande), valeur figée, pic au-delà du maximum du
    Linky, index du compteur qui recule ; chaque seuil nommé une fois, avec sa raison, « hypothèse »
    quand il reste à confirmer.
  - Les trous (#548) : deux causes de plus (collecte Intuis en échec, collecte arrêtée), qui rendent le
    trou récupérable chez Intuis ; sous chaque trou, « Dans l'appli : … » dit ce qu'en fait l'appli ;
    une propriété à graine fixe prouve qu'un jour reconstitué ne s'ajoute jamais à un jour mesuré.
- **Finitions du plan de la maison** (#541, #544) : une seule règle pour couper un nom (entre
  graphèmes, avec « … ») ; un plan trop grand pour un secret refusé avant tout envoi ; libellés de
  taille à jour ; une pièce non liée nommée « Chambre … » dite « Chambres » en vue foyer ; les mots du
  dessin au moins à la taille du plus petit texte et suivant le 200 % (les lettres des appareils
  deviennent des points quand elles couvriraient les cases voisines), mesurés par le balayage ; la
  liste des appareils repliée dans ⚙ Mon logement (8,4 → 7,8 écrans) ; une phrase quand des pièces ne
  sont liées à aucune pièce Intuis.
- **Préférence « tableaux ouverts »** (#546, #549) : seuls les replis « Voir les valeurs » la suivent ;
  ouvrir « Comment c'est calculé » n'ouvre plus les tableaux des autres écrans. Le repli de délestage du
  Compteur la suit désormais (décision du propriétaire à confirmer, revue § 10, D59).
- **Revue de fin de version** (revue, § 6 et § 12) : un trou n'est plus dit « collecte Intuis en échec,
  récupérable » quand une nuit réussie a redemandé ses jours ; la démo est cohérente avec l'audit (les
  heures font le jour, plus d'heure sautée au printemps : 107 cas → 1) ; l'audit détaillé dit qu'il
  vérifie aussi les valeurs ; README, SECURITY.md, PROJET.md et l'architecture à jour ; captures de
  référence régénérées dans la police de la CI (DejaVu Sans).

## v2.1 — novembre 2026 : maison connectée

Plan de la maison ([feuille de route](docs/bmad/feuille-de-route.md)), plus les finitions de la revue
de fin de v2.0 (#533). Livebox, NAS, CPL et TIC du Linky (#282 à #285) sont rangées au jalon
« Matériel (attend le propriétaire) » : elles dépendent du pont (#25), qui attend le go de S-9.0.
Revue de fin de version par les **72 personas**, revue design des écrans nouveaux ou changés et
revue de code par agent : [`docs/bmad/revues/v2.1.md`](docs/bmad/revues/v2.1.md). Le CO₂ sur le plan
et l'image de fond attendent les décisions du propriétaire (revue, § 10) ; elles ne bloquent pas
l'enchaînement vers la v2.2.

- **Plan de la maison** (#202)
  - Modèle et confidentialité (#537) : pièces en rectangles sur une grille de 50 cm, un plan par
    niveau (rez-de-chaussée et étage, cave facultative), appareils placés et dits (radiateur,
    chauffe-eau, module de la station, prise mesurée, compteur, volet) ; un seul lecteur
    (`parsePlan`, fuzz) ; secret `FLOOR_PLAN_JSON` scellé dans le navigateur, recopié par la collecte
    dans la méta chiffrée, jamais cité dans un journal ; brouillon de l'appareil scellé ; aucune
    adresse.
  - Pièces → « Liste | Plan » (#537) : chaque pièce colorée sur la période par la consommation, la
    température moyenne, les jours sous le seuil de confort ou les heures de fenêtre ouverte ; une
    pièce se touche pour ouvrir sa page ; « Voir les valeurs » donne le plan en tableau ; en vue
    foyer, une chambre dit « Chambres ».
  - Éditeur dans ⚙ Mon logement (#539) : niveaux, pièces, appareils ; glisser au doigt par cases,
    et chaque position et taille aussi dans un champ ; appliqué aussitôt sur l'appareil,
    « Enregistrer pour le foyer » pour tous.
- **Finitions de la revue v2.0** (#533, #536, #538)
  - Assistant : le dépôt reconnu sans tenir compte de la casse, le jeton gardé quand le dépôt est mal
    formé, GitHub relu après un échec, un état inconnu dit « à vérifier », « Aucune étape faite
    sur 6 », le texte du jeton dit une fois.
  - `scripts/depot_pret.py` : seul un 404 dit que Pages n'est pas activé ; une copie de l'appli
    renvoie vers son propre guide (`source-repo.ts`) ; l'avertissement de trace d'un autre site en
    une phrase de tous les jours.
- **Revue de fin de version** : en WebKit à 200 %, ⚙ Mon logement ne défile plus en largeur (#540,
  règle unique des listes) ; un nom saisi dans le plan reste du texte partout, tenu par un test ;
  le plan ajouté à SECURITY.md et au modèle de données de l'architecture ; captures de référence
  régénérées dans la police de la CI (DejaVu Sans) (revue, § 6).

## v2.0 — novembre 2026 : ouverture

Dépôt modèle et guide, assistant de premier lancement, origine dédiée, branche `data` et copie sur
le NAS ([feuille de route](docs/bmad/feuille-de-route.md)), plus les issues ouvertes par la revue de
fin de v1.9. Revue de fin de version par les **72 personas**, revue design des écrans nouveaux ou
changés et revue de code par agent : [`docs/bmad/revues/v2.0.md`](docs/bmad/revues/v2.0.md). Le pont
(#25) attend le go de S-9.0 et la clé IA (#14) la condition de l'ADR-5 ; les gestes et décisions du
propriétaire (revue, § 9 et § 10) ne bloquent pas l'enchaînement vers la v2.1. Close
après sa revue (PR #534, défauts bloquants corrigés).

- **Installer chez un nouveau foyer**
  - Guide pas à pas `docs/INSTALLER.md` (partie de #29, #522) : créer sa copie, vider `data/` du
    foyer d'origine, phrase de passe, les cinq secrets obligatoires, Pages, première collecte,
    téléphone ; `scripts/depot_pret.py` dit en lecture seule ce qui reste à faire (données, dépôt
    distant, secrets et Pages avec `--github`). Cocher « Template repository » reste au propriétaire.
  - Assistant de premier lancement (partie de #40, #528) : ⚙ Sources de données → Premier
    lancement, et l'écran d'un site sans données ; il vérifie avec le jeton ce qui est fait, scelle
    lui-même les secrets Intuis manquants, réactive et lance la première collecte avec tout
    l'historique, et donne le lien GitHub pour la phrase de passe et Pages ; démo fictive sans appel.
    Un dépôt mal tapé ou un jeton sans les bons droits se corrige sans recharger (« Changer de dépôt
    ou de jeton », revue de fin de version).
- **Où vivent les données**
  - Branche `data`, au choix du propriétaire (#23, #523) : variable `DATA_BRANCH`, workflow manuel
    « Branche des données » (même arbre Git, totaux déchiffrés comparés avant l'envoi, jamais forcé,
    jamais en arrière), `python -m collector comparer` ; l'adresse des données dans l'appli ne
    change pas. La garde anti-recul relit tout l'historique de la source (#529, #530). Rien ne
    bascule tout seul.
  - Copie locale sur un NAS Synology (partie de #143, #527) : un conteneur reprend le dépôt public
    chaque nuit, sans jeton ni port entrant, et sert l'appli et les données chiffrées à la maison,
    lisibles si GitHub ne répond plus ; HTTPS par le proxy inversé de DSM. Avec la branche `data`,
    réglage `BRANCHE_DONNEES` (revue de fin de version).
- **Sécurité**
  - Origine `github.io` partagée (partie de #229, #525) : modèle de menace corrigé (le site du compte
    peut prendre la main par un service worker) ; la trace d'un autre site du compte ouvert dans ce
    navigateur est signalée à côté de « Rester connecté » (une détection, pas une protection) ;
    gestes du transfert vers l'organisation écrits dans l'étude.
  - Ouverte en HTTP hors `localhost` (#524, #531) : l'écran de déverrouillage le dit avant toute
    saisie et grise la phrase et la démo, au lieu d'une erreur JavaScript ou d'une « phrase de passe
    incorrecte ».
  - Notes de l'appareil : paramètres lus avant l'ouverture des données (#517, #521).
- **Lisibilité** (constats de la revue v1.9, #518, #526)
  - Effacer une note illisible demande confirmation, avec la variante destructive du design system ;
    repère kWh/m²/an : grille et coefficients sous « Comment c'est calculé » ; phrase du soleil dite
    une fois.
  - « Mon défi » juste en année bissextile (#517, #521).
- **Revue de fin de version** : captures de référence régénérées dans la police de la CI (DejaVu
  Sans) ; la liste des fichiers à renommer au transfert tenue par un test ; textes périmés corrigés
  (SECURITY.md, architecture : ADR-23) (revue, § 6 et § 12).

## v1.9 — novembre 2026 : sécurité et méthode

Argon2id, paliers de taille, ensoleillement, repère kWh/m²/an, objectif à climat égal et rapport
anonyme ([feuille de route](docs/bmad/feuille-de-route.md)), plus les issues ouvertes par la revue de
fin de v1.8. Revue de fin de version par les **72 personas**, revue design des écrans nouveaux ou
changés et revue de code par agent : [`docs/bmad/revues/v1.9.md`](docs/bmad/revues/v1.9.md). Close
après sa revue (PR #519, aucun défaut bloquant) ; les décisions du propriétaire (revue, § 10) ne bloquent pas
l'enchaînement vers la v2.0 (règle de passage, feuille de route).

- **Chiffrement et réglages**
  - Clé dérivée par Argon2id (partie de #139, #509) : `rekey --kdf argon2id` (workflow « Changer la
    phrase de passe », entrée « derivation ») rechiffre à côté, relit chaque fichier, compare les
    totaux de `verify`, garde une copie d'avant (artefact **avant-rekey**) et remet tout en place au
    moindre écart ; Argon2id 64 Mio, 2 passes, 1 voie, mesuré sur un processeur ralenti six fois ;
    bornes communes à la collecte et à l'appli (`collector/kdf.json`) ; Argon2id chargé à la demande
    dans l'appli (hash-wasm, 11 Ko compressés), argon2-cffi dans la collecte, même clé des deux côtés
    (vecteur partagé). Rien ne migre tout seul : la migration des vraies données est un geste du
    propriétaire. Les notes gardées sur l'appareil (factures, travaux, absences…) sont reprises avec
    la nouvelle clé au déverrouillage suivant ; une note illisible n'est jamais écrasée, un bandeau
    le dit et propose de l'effacer.
  - Fichiers chiffrés remplis par paliers de taille (#138, #505) : la taille publiée ne suit plus
    l'activité du foyer (un jour d'absence n'écrit plus un fichier plus petit) ; format inchangé, lu
    avant et après par l'appli et la collecte (vecteur partagé) ; +4,4 % sur `data/`.
  - Contrat partagé et alerte froid prolongé scellés en secrets (#497, #506), comme les réglages du
    foyer de la v1.8 : l'appli n'écrit plus aucune variable du dépôt ; « Migrer en secret » sur les
    cartes Contrat partagé et Alerte froid prolongé ; la collecte lit le secret d'abord et nomme une
    ancienne variable restante sans sa valeur.
  - Diagnostic : l'ancienne variable des radiateurs arrêtés n'est passée qu'au bilan qualité, comme
    le secret (partie de #502, #508).
- **Mesures et méthode**
  - Rapport annuel : « Repère en kWh/m²/an, pas un DPE » (#127, #510) : chauffage (électricité + bois)
    et eau chaude des 12 mois du rapport sur les surfaces saisies, en énergie finale puis en énergie
    primaire (coefficient de l'électricité en vigueur le jour de l'affichage, daté), face aux seuils
    de l'étiquette énergie, « classe X à titre indicatif » seulement quand toutes les pièces
    chauffées ont leur surface ; ce qui sépare ce repère d'un DPE est dit.
  - Page d'une pièce : « Mon défi » (#152, #512) : −5, −10 ou −15 % de kWh par degré-jour face aux
    mêmes jours de l'hiver dernier, une jauge et une phrase d'encouragement ; l'objectif reste sur
    l'appareil, relu par un validateur passé au fuzz.
  - Jours inhabituels : « journée ensoleillée » comme explication possible d'un jour sous l'attendu
    (#117, #507), avec la même médiane du rayonnement que le niveau inférieur (`sun.ts`) ; nom de la
    variable d'Open-Meteo vérifié sur la source réelle (`pytest -m reseau`).
  - Chauffe-eau thermodynamique : les jours relevés à 0 kWh écartés sont dits sous le verdict et dans
    les hypothèses (partie de #502, #508) ; la règle à garder reste une décision.
  - Bois : la règle de répartition (soirs de flambée trouvés, sinon degrés-jours) dite par une seule
    phrase sur tous les écrans ; un stock relevé plus grand que les achats et un relevé antérieur au
    premier achat sont dits ignorés (#501, #511).
- **Lisibilité** (constats de la revue v1.8)
  - Finitions (#499, #513) : colonne des pistes du chauffe-eau en coûts par an, l'économie dite en
    mots ; aide du niveau inférieur avant les pièces ; espacement de « Services tiers contactés… » ;
    « sans compter les heures en hors-gel » ; isolation dite par la grille avant l'unité
    (« Logement bien isolé, à titre indicatif ») ; flambées « où la détection peut juger ».
  - Air et confort : explications de méthode repliées sous « Comment … » (partie de #498, #514) :
    12,8 → 10,9 écrans à 360 px, 33,4 → 25,4 à 200 % ; limite de hauteur tenue par un e2e ; le
    découpage de la page reste une décision.
- **Qualité et contribution**
  - Rapport de compatibilité anonyme (#144, #516) : `python -m collector diagnose --report` (types de
    pièces et de modules, familles de mesure, profondeur d'historique, jamais un identifiant, un nom
    ni une valeur, tenu par le détecteur de fuites) et gabarit d'issue « Compatibilité ».
  - Mutation de `periods.ts` : 86,3 % → 94,2 %, survivants lus ; la configuration de mutation
    exclut d'elle-même les tests qui lisent hors de `web/` (#495, #515).
- **Revue de fin de version** : captures de référence régénérées dans la police de la CI (DejaVu
  Sans) ; textes périmés par la v1.9 corrigés (README, architecture, PRD) (revue, § 6 et § 12).

## v1.8 — novembre 2026 : le bois et les réglages

Le bois partout où l'on juge l'isolation, les réglages du foyer chiffrés, l'ergonomie de ⚙ Mon
logement, les degrés-jours, le stock de bois, les heures creuses datées et le bilan qualité
([feuille de route](docs/bmad/feuille-de-route.md)). Revue de fin de version par les **72 personas**
et revue design des écrans nouveaux ou changés : [`docs/bmad/revues/v1.8.md`](docs/bmad/revues/v1.8.md).
Close après la revue de code par agent (revue, § 12, PR #503) ; les décisions du propriétaire
(revue, § 10) ne bloquent pas l'enchaînement vers la v1.9 (règle de passage, feuille de route).

- **Le bois partout où l'on juge le chauffage**
  - Isolation jugée électricité + bois (#460, #471) : avec un poêle et du bois acheté, « Chauffage
    selon le froid » compte le bois par défaut (bascule « Électricité seule »), « Année par année »
    ajoute le chauffage électricité + bois en kWh, par degré-jour et en euros, et le kWh/m² du
    logement (⚙ Mon logement › Surfaces) compte le bois ; la pièce du poêle dit « chauffée au bois »,
    jamais 0. Verdict « Isolation, à titre indicatif » sous « Chauffage selon le froid » : W/°C et
    kWh/m² par an, grilles indicatives affichées (`web/src/isolation.ts`), jours estimés signalés.
    Une seule règle qui ajoute le bois à l'électricité (`withWood`), suivie par le verdict de
    l'Accueil (#433).
  - Travaux avant / après en électricité + bois (#476, #485), et leur graphique « Chauffage par
    mois » aussi (#488, #491) : un poêle allumé entre les deux périodes ne passe plus pour une
    isolation (démo : −16 % en électricité seule, 0 % électricité + bois).
  - Bois : stock et bois réellement brûlé (#465, #480) : sous ⚙ Mon logement › Poêle à bois,
    « Bois réellement brûlé (facultatif) » note, par saison, les stères brûlés ou le stock restant
    au printemps ; ce qui reste passe à la saison suivante (le plus ancien d'abord). Une seule règle
    de stock (`woodSeasons`), que suit la seule répartition des jours (`woodDaily`). `WOOD_JSON` :
    `burnt` facultatif, mêmes limites dans la collecte et dans l'appli (test d'accord, fuzz).
  - Flambées du poêle (#469, #487) : la collecte lit chaque nuit les soirs où au moins deux pièces
    voisines du poêle se réchauffent radiateur à 0 W, après le coucher du soleil et sans redoux
    (`collector/stove.py`, `meta.stove_fires` chiffré, rien dans le journal) ; Historique ›
    « Flambées du poêle » (calendrier, durée, pièces témoins, « poêle allumé ce soir ? ») ; le bois
    est réparti sur les soirs de flambée dans les jours lisibles. Seuils calibrés sur la démo,
    écrits dans le code avec la façon de les ajuster.
  - Pièce du poêle au-dessus de 22 °C (#468, #493) : sa page dit le bois qu'une baisse à 22 °C
    économiserait sur la saison (7 % par degré, règle de l'ADEME déjà employée par l'appli).
  - Radiateurs retirés (#440, #443) : nouveau motif d'arrêt volontaire ; pour tout motif, plus
    d'alerte de module à partir de la date déclarée (une seule règle, appli et collecte) ; une pièce
    disparue de l'application Intuis garde son historique. « Arrêtée depuis » dit la date déclarée,
    pas le premier jour muet (#461, #474).
- **Réglages du foyer chiffrés et ⚙ Mon logement**
  - Radiateurs arrêtés et bois du poêle scellés en secrets (#459, #472), comme la localisation :
    plus de variable en clair, migration proposée à l'écran, la collecte lit le secret d'abord et
    nomme une ancienne variable restante sans sa valeur. Règle écrite dans PROJET.md § 7.
  - Saisies gardées (#462, #473) : brouillon chiffré de la localisation et des toits qui survit à
    un changement d'onglet, à ⚙ Sources et à un rechargement ; volets du poêle qui restent ouverts,
    rendement appliqué à la sortie du champ ; surfaces sans grille reconstruite ni focus perdu
    (`npm run e2e:logement`, Chromium et WebKit).
  - Erreur du jeton GitHub (#463, #477) : l'appel refusé et la permission qu'il demande sont nommés,
    jamais une valeur ni le dépôt ; le message s'efface à chaque essai, dit l'heure et le numéro de
    l'essai, et propose « Réessayer » (`npm run e2e:jeton`).
  - Lier un module de la station qui suit une pièce (#467, #478) : un module intérieur non lié dont
    la moyenne du jour suit la sonde d'un radiateur est proposé sur la page de la pièce ; « Ne pas
    lier » ne le repropose plus sur cet appareil.
- **Mesures et méthode**
  - Degrés-jours (#464, #475) : base 18 °C, méthode de Météo-France et source (Open-Meteo ou station
    Netatmo) dites sous « Totaux par année », dans le Rapport et le glossaire ; une année incomplète
    est marquée « au moins » et le chauffage par degré-jour ne compte que les jours mesurés ; une
    seule formule dans la collecte ; test réel à Lyon-Bron (`pytest -m reseau`).
  - Heures creuses datées (#441, #444) : chaque jour prend les plages en vigueur ce jour-là, lues dans
    les relevés (un changement compte après 5 jours de chauffe d'accord) ou saisies avec « à compter
    du » ; simulateur solaire, recharge, plannings et bandeau d'horaires suivent.
  - Totaux qui disent ce qu'ils comptent (#466, #482 ; #488, #491) : la tuile du mois de l'Accueil,
    « Hiver contre hiver » et la carte du mois de la vue Proche disent « chauffage et eau chaude »
    (`countedWhat`, une seule source des mots).
  - Niveau inférieur (#452, #479) : carte d'Air et confort qui suit l'énergie des radiateurs des
    pièces choisies à froid égal, les nuits et jours peu ensoleillés (rayonnement collecté chez
    Open-Meteo), avec un repère avant / après daté (joints, rideau…).
  - Simulateur « Un chauffe-eau thermodynamique » (#453, #496) : l'eau chaude réelle des 365 derniers
    jours face à trois pistes (baisser la consigne, tout chauffer en heures creuses datées, un
    thermodynamique), en kWh et en euros, avec le retour sur le surcoût ; toutes les hypothèses
    saisies, seul le COP est proposé (2,5). Champs de simulateur partagés avec le solaire
    (`sim-inputs.ts`).
  - Bilan qualité (avance #336, #456) : une seule règle de classement des jours (réel, estimé,
    suspect, arrêté, manquant) dans l'appli et la collecte, tenue par un vecteur partagé ; pièces
    arrêtées volontairement comptées à part ; causes connues des trous dans État des données.
- **Lisibilité et design system** (constats de la revue v1.7 et suites)
  - Plus de césure à 100 % de texte : onglet actif sans gras sur téléphone, césure des titres et
    des noms de liste seulement en gros texte (#434, #445), vue Proche comprise (#442, #450) ; le
    balayage compte une césure par trait comme un mot coupé.
  - Heures pleines / creuses en deux jetons de tarif (#435, #447) ; plus aucune série hors pièces
    aux couleurs d'une pièce, encres de série du design system (#446, #449).
  - Vue Proche à 200 % balayée en CI : Rapport sans débordement, titre au plancher, légendes de
    graphique qui passent à la ligne, invariant « légende coupée » (#451, #454) ; nom d'axe de la
    signature lisible à 200 %, invariant « titre d'axe coupé » (#457, #490) ; « Ce qui part chez des
    tiers » en cartes, lu sans défilement, invariant « colonne cachée » (#484, #489).
- **Promesses, sécurité, qualité**
  - Ce qui part chez l'IA (#365, #481) : les totaux du mois **et au plus cinq jours inhabituels**,
    pièces sous pseudonyme, dit pareil sur toutes les surfaces et tenu par `tests/test_promesses.py` ;
    troisième angle des revues de fin de version (`docs/revues-agents/revue-promesses.md`).
  - `SECURITY.md` : aucun délai promis, repli sans détail tant que le signalement privé n'est pas
    activé (partie de #364, #492).
  - Plus d'erreur « layerStack » en quittant un graphique en cours de rendu (#439, #448, A13) ;
    test de l'export de recherche sous 5 s sans relever le délai (#483, #486) ; deuxième vague de
    mutation sur `reconstitute.ts`, 76,5 % → 98,0 % (#392, #494).
- **Revue de fin de version** : captures de référence régénérées dans la police de la CI (DejaVu
  Sans) ; titre du simulateur du chauffe-eau thermodynamique qui ne coupe plus « thermodynamique » au
  milieu à 360 px ; sous-titres des listes coupés par un trait en gros texte (« autoconsommation »
  dans Outils à 200 %) ; le balayage regarde aussi les mots de plus de 12 lettres (revue, § 6).

## v1.7 — novembre 2026 : finitions et données de la maison

Version de finitions de la refonte v1.6 et de données de la maison, sans nouvel onglet (cadrage :
recommandation de [`docs/bmad/revues/v1.6.md`](docs/bmad/revues/v1.6.md) § 9, validée par le
propriétaire). Revue de fin de version par les **72 personas** et revue design des écrans nouveaux ou
changés ; détail dans [`docs/bmad/revues/v1.7.md`](docs/bmad/revues/v1.7.md). Close après les quatre décisions
du propriétaire qui ont suivi la revue (#438) et les PR de clôture #455 et #458 (revue, § 11).

- **Lisibilité, suite de la v1.6**
  - Historique en deux questions (« Hiver contre hiver », « Consommation en détail ») et six
    sous-pages avec adresse (`#historique-annees`, `-changements`, `-froid`, `-jours`, `-calendrier`,
    `-station`) ; plus de « DJU », « pente », « signature » ni « suspect » visibles (#386, #420) ;
    une période et « Compté : » sous chaque carte, dates locales, couleurs de l'année dans la
    légende, « An » seulement sur des années entières (#299, #300, #301, #306, #420). L'onglet tient
    en 4 écrans à 360 px, mesuré à 360 × 800 en DejaVu Sans ; la ligne « électricité + bois »
    d'« Hiver contre hiver » est repliée sous son écart, écrit en couleur de texte normale
    (#426, #432, #458 ; décision du propriétaire).
  - Lignes de consigne (« Température demandée ») en `--series-reference`, en tirets, et non plus en
    iris : l'iris est réservé aux actions, sans exception dans `design-usage.test.ts` (#458, décision
    du propriétaire ; la rampe d'encre des cartes de chaleur ne change pas).
  - État des données : une ligne par source en tête (« complet depuis 2022 », « muet depuis
    4 jours »), le détail replié, plus de formulaire dans la page, un seul bilan (13 → 3,3 écrans à
    360 px) (#387, #419).
  - Texte à 200 % : au-delà d'environ 120 %, la barre d'onglets montre les icônes et le libellé de
    l'onglet actif en taille pleine ; espaces insécables entre un nombre et son unité (#389, #419).
  - Pièces et page Pièce : un sélecteur de période partagé (Mois · Saison · 12 mois · Année),
    « Compté : » sur chaque carte, le coût de la pièce sur sa page (#388, #425).
- **Design system et langage** (constats de la revue design v1.6)
  - Petits textes à 13 px au moins, segments et replis à 44 px, un seul style de sélecteur et de
    bouton secondaire, un seul titre de page par écran, pas de césure dans la vue Proche, lignes de
    70 caractères au plus et deux colonnes sur ordinateur, l'iris réservé aux actions (rampe d'encre
    pour les cartes de chaleur) ; chaque règle tenue par le balayage ou un test (#402 à #405, #407 à
    #409, #422).
  - Avertissements de ⚙ Sources en alertes ambre avec un titre court ; « Eau chaude » pour l'usage
    et « Chauffe-eau » pour l'appareil ; pluriels accordés par une seule fonction (appli et
    collecteur) ; moins de termes techniques ; « Compté : » écrit par une seule fonction (#401, #406,
    #427, #429).
- **Incidents et poêle à bois**
  - Coupures de courant et d'Internet marquées ⚡ / 🌐 dans « Consommation en détail », jamais
    jugées « économes » (signature, jours inhabituels, absences), retirées des deux mois d'« Expliquer
    un mois » (#394, #418).
  - Poêle à bois : achats en stères (essence, humidité, prix) dans ⚙ Mon logement, chaleur par des
    hypothèses affichées et modifiables (kWh par stère, rendement), répartie selon le froid ;
    chauffage électricité + bois dans « Ce qui a compté » de l'Accueil, « Hiver contre hiver » et
    « Expliquer un mois » (#366, #421) ; le bois sans les jours de coupure, comme l'électricité
    (#423, #430).
- **Photovoltaïque et heures creuses**
  - Simulateur « Panneaux solaires » (Outils › Simulateurs) : courbe Linky à la demi-heure contre
    un profil PVGIS, 3 / 4,5 / 6 kWc, pilotage du chauffe-eau et de la recharge, batterie 5 et
    10 kWh, hypothèses saisies par le propriétaire (#356, #424).
  - Localisation de la maison et de ses toits, gardée seulement chiffrée, envoyée à PVGIS arrondie
    à environ 1 km (#204, #424).
  - Heures creuses : une seule source pour le simulateur solaire, la recharge du véhicule, les
    plannings et le bandeau d'horaires : lues dans les relevés à la demi-heure, sinon saisies dans
    ⚙ Mon contrat (plusieurs plages, à la minute, chiffrées sur l'appareil), sinon 22 h → 6 h dit
    supposé ; une borne au milieu d'une demi-heure la compte au prorata des minutes (#428, #431).
- **Volets Wiser** (avance #200, en attente des vraies données du NAS) : relevé par un script du
  NAS, journal chiffré envoyé par un workflow, soirs relevés dans l'appli à la place des notes
  (#417).
- **Revue de fin de version** : captures de référence régénérées ; radiateur arrêté à la couleur de
  sa pièce (#436) ; « règle ADR-5 » retirée de ⚙ Sources (#437) ; plus de
  bandeau « Nouvelle version disponible » à la première visite quand le premier service worker prend
  la page avant son événement « installé » (vu en WebKit sur la CI).
- **Verdict de l'Accueil en électricité + bois** (#433, #455, décision du propriétaire, option A) : avec un
  poêle déclaré et des achats de bois, le verdict, sa jauge, la tuile du mois et la vue Proche comparent le chauffage
  électricité + bois à celui attendu (« 27 € d’électricité + bois (160 kWh) … pour 27 € attendus »
  sur la démo, au lieu de « 5 € de moins » en électricité seule) ; le bois de chaque jour vient de la
  même répartition par degrés-jours qu'« Hiver contre hiver » et « Expliquer un mois », compté
  aussi dans les années de référence. Une pièce aux radiateurs retirés compte comme chauffée par le
  poêle quand des achats de bois existent (#440, #455, `stoveHeated`).
- **Reporté** (raison dans chaque issue) : césure à 360 px (#434) et couleurs des heures pleines /
  creuses (#435), en v1.8 ; issues non commencées, sur décision du propriétaire : volets et pince
  (#200, #24, #26, #281) au jalon « Matériel (attend le propriétaire) », plan de la maison (#202) en
  v2.1. Suite : [feuille de route](docs/bmad/feuille-de-route.md).

## v1.6 — novembre 2026 : refonte UX/UI, nouveau design system, écrans reconstruits

Version de refonte : nouvelle navigation, nouveau design system et **tous les écrans reconstruits**
d'après les maquettes validées (`docs/design/maquettes/`), plus les fonctions demandées pendant la
version. Revue de fin de version par **72 personas** (10 nouveaux, #63 à #72) et revue design par
agents ; détail dans [`docs/bmad/revues/v1.6.md`](docs/bmad/revues/v1.6.md).

- **Navigation et design system**
  - Design system maison sur les échelles Open Props et les couleurs Radix : jetons, composants,
    thème des graphiques, contraste élevé, texte à 200 % (#330) ; migration terminée, un test interdit
    toute couleur ou taille hors jetons et les anciennes classes (#317, #411).
  - Cinq onglets (Accueil, Pièces, Historique, Compteur, Outils), centre de paramètres en 8 pages,
    menu ⋮ supprimé (#308, #309, #339) ; une seule période par écran et une ligne « Compté : »
    (#299, #301) ; comparaisons nommées (« −16 % vs nov. 2025 au 8 », #302).
- **Écrans reconstruits**
  - Accueil : verdict en euros sur un seul périmètre, jauge du mois, ce qui a compté, consommation
    et froid (#311, #341, #383, #412). Pièces et page Pièce qui commence par « maintenant » (#313,
    #342, #384). Historique hiver contre hiver, à climat égal (#345). Compteur (#347). Outils et
    État des données avec bilan qualité par source et par année (#314, #318, #344). Premier lancement
    et vue Proche sur le même calcul que l'Accueil (#312, #316, #343, #400).
  - Graphiques lisibles : échelles, points, trous, légendes, résumés textuels, axes sans graduation
    en double, une couleur par pièce partout, barres horizontales lisibles à 200 % (#299–#306, #398,
    #399, #410, #413) ; feuille « Réglages du graphique » (#20, #396).
- **Nouvelles fonctions**
  - « Expliquer un mois » : écart décomposé (météo, consignes, pièces, poêle, autres usages), pièce
    hors ligne ou arrêtée volontairement (poêle) (#337, #346, #354, #369).
  - Mes plannings et les heures creuses ; absences reconstituées par le mode absent (#210, #211, #352).
  - Station : pression et bruit ; vent et pluie dans la signature ; journal des incidents (#220,
    #221, #280, #393).
  - Vraie PWA : nouvelle version en attente avec bandeau « Recharger », Installer, « Recharger
    l'application » sans toucher aux données (#357, #368) ; `SECURITY.md` (#364).
- **Corrections remontées par le propriétaire** : déconnexion au rafraîchissement (verrouillage
  partagé entre onglets, #334) et bouton « Afficher la phrase » (#335, #340) ; module « Cave » liable
  à une chambre, télétravail 5 jours, défilement conservé (#355, #370, #396).
- **Qualité**
  - Tests E2E robustes : fixtures de démo, balayage systématique de chaque page × 4 affichages,
    explorateur de contrôles, invariants (débordement, textes recouverts, mots coupés, focus, saut de
    défilement), smoke test sur les vraies données en assertions seules (0 échec), sonde du site
    publié (#353, #367, #371, #372).
  - Fuzz à graine fixe, mutation (66,8 % → 89,2 %), porte unique `npm run porte`, `AGENTS.md`
    source unique, `docs/APPRENTISSAGES.md`, chiffres de la doc tenus par un test, sources publiques
    réelles (#358 à #363, #395).
- **Reporté** (raison dans chaque issue) : plan de la maison (#202), volets Wiser (#24, #26, #200),
  localisation exacte (#204), pince (#281), coupures dans les graphiques (#394), mutants de la
  reconstitution (#392), constats mineurs de la revue design (#401 à #409), origine dédiée (#229, v2).

## v1.5 — novembre 2026 : revue de code complète et corrections

Version de qualité : **tout le code** relu par quatre agents de revue (collecteur et workflows ; PWA
sécurité et données ; PWA calculs ; PWA vues et performance), 46 constats ouverts en issues
`revue-code` (1 critique, 17 majeurs, 25 mineurs, 3 suggestions), **43 corrigés**, 3 reportés en v1.6
avec leur raison (#229, #257, #258). Aucune nouvelle vue ; seules exceptions, les suites de l'audit des
données côté collecte. Détail dans [`docs/bmad/revues/v1.5.md`](docs/bmad/revues/v1.5.md).

- **Sécurité et vie privée**
  - **Fuite des coordonnées corrigée (critique, #261)** : une erreur HTTP d'Open-Meteo écrivait
    l'URL, donc la latitude et la longitude du logement, dans le journal public de la collecte. Les
    erreurs de toutes les sources passent par une couche d'erreurs sûres (source, chemin, statut,
    catégorie, code validé ; jamais la requête, le corps, un id ni une valeur), et chaque ligne de
    journal, stdout et stderr compris, est expurgée (`collector/redact.py`) ; corps d'erreur des API
    et nom de la maison retirés aussi (#263, #264). Un test de fuite fait échouer toutes les sources
    avec des réponses piégées (#321).
  - Dépendances Python verrouillées avec empreintes (`requirements-lock.txt`, `--require-hashes`),
    secrets donnés à la seule étape qui lance le collecteur, `timeout-minutes` sur la collecte (#265) ;
    artefacts du relevé horaire acceptés seulement de ce dépôt et de ses runs planifiés, enveloppes
    chiffrées refusées si version, KDF ou itérations sortent de l'attendu (#236, #271) ; clés Tempo
    validées avant publication (#274).
  - PWA : garde Trusted Types réécrite en petit analyseur (une quarantaine de contournements refusés,
    texte échappé jamais bloqué, #230, #231) ; exports CSV neutralisés contre les formules (#235) ;
    champs de jeton et de mots de passe non mémorisables par le navigateur (#233) ; appli refusée dans
    un cadre (#237) ; données déchiffrées oubliées au verrouillage (#232) ; stockage local, base et
    caches nommés d'après le dépôt sur l'origine `github.io` partagée, avec le risque restant expliqué
    dans Paramètres et une étude des options (`docs/etudes/origine-dediee.md`, #229 en partie).
  - Cadre juridique complété : Shelly Cloud, import Home Assistant et nouvelles collectes (#228).
- **Exactitude des chiffres**
  - **Vue foyer** (chambres regroupées) devenue un simple regroupement d'affichage, désactivée par
    défaut : tous les calculs tournent sur les pièces brutes, donc kWh, euros, HP/HC, jours perdus,
    jours froids, consigne et alerte froid sont identiques avec ou sans regroupement (#234, #238,
    #239, #241, #242, #243, #248).
  - **Périodes partielles** signalées partout : barres hachurées avec le nombre de jours, jours
    estimés ou perdus pâlis, évolutions N-1 sur la même période, projection et verdict sans première
    année partielle, moyenne mensuelle sur les mois couverts, saison de chauffe en cours affichable
    (#240, #244, #246, #297, #298) ; cumul annuel aligné sur un axe bissextile commun (#245).
  - **Euros qualifiés** : une seule règle de prix pour toute l'appli (#252) ; « hors abonnement » ou
    « abonnement inclus, tout le logement » écrit à côté de chaque coût ; les mêmes 12 mois partout
    sur la Synthèse ; projection au prix moyen de la sélection (#290, #291, #292). Une seule définition
    des jours sous 19 °C (#294) ; résumés pour lecteur d'écran sans totaux absurdes (#295).
- **Robustesse du collecteur** : jeton Netatmo renouvelé enregistré dès la connexion et versionné
  même si la collecte échoue, commit avec reprise sans force (#262) ; unité Linky lue dans la réponse,
  plus d'heuristique Wh / kWh (#266) ; heure répétée du passage à l'heure d'hiver additionnée (#267) ;
  vraie valeur qui remplace une estimation (#269) ; `Retry-After` plafonné et erreurs réseau Intuis
  réessayées sous le plafond d'appels (#270) ; import Home Assistant sans écrasement par un jour
  partiel (#272) ; un seul assistant de cadence pour toutes les sources (#275).
- **Performance et cycle de vie de la PWA** : premier écran mesuré honnêtement (entrée et chunks
  préchargés) et passé de **269 kB à environ 70 kB** gzip (26 % du budget), ECharts chargé à part
  (#227) ; seules les années horaires utiles téléchargées, séries et coûts mémorisés (#251, #256) ;
  chargeur à la demande lié au jeu de données affiché (#247, #255) ; cartes différées jamais
  supprimées en silence, messages clairs au démarrage, un seul déverrouillage à la fois, saisie des
  identifiants conservée en cas d'erreur (#249, #250, #254, #259).
- **Nouvelles données** (collecte seulement, chiffrées, en agrégats ; au plus une ligne dans une carte
  existante) :
  - **pièces au pas de 30 minutes** (énergie HP/HC, température, consigne) avec **4 ans
    d'historique** rattrapés en quelques nuits sous un budget d'appels propre ; profil horaire au pas
    de 30 min et heure de la chute de température dans « Pourquoi cette pièce était froide ? »
    (S-1.26, #224 ; recouvre #217) ;
  - **état des appareils** : radiateur, relais ou chauffe-eau injoignable (`offline_h`, compte dans le
    résumé du job, issue facultative), heures d'anticipation et d'abaissement par pièce, coupures de
    courant et Wi-Fi de la passerelle (#214, #218, #276) ;
  - **piles et signal radio** des modules de la station, journal des **mises à jour de firmware**
    (#215, #216) ;
  - Linky : **heure du pic** de puissance et **index par cadran** recoupés avec la consommation
    (#219, #277) ; contrat et couleur Tempo connus d'Intuis recoupés (#278) ;
  - **pinces Shelly** (EM Gen3, Pro EM) lues canal par canal, avec les rôles « arrivée générale » et
    « chauffe-eau » exclus de la décomposition des autres usages (#279).
- **Tests** : 107 → 228 tests Python, 252 → 389 tests TypeScript ; tests du client Intuis (429, 5xx,
  401, refresh refusé, plafond, #273) ; tests de `app.ts` et `ui.ts` (#253) ; e2e sans aucune attente
  fixe, sur un signal « vue prête », absences vérifiées après le rendu des cartes différées (#260).
- **Préparation de la v1.6** (documents seulement) : audit UX, architecture cible, banc d'essai et
  choix du design system, maquettes revues deux fois, audit des graphiques (`docs/design/`) ; étude
  de tous les appareils de la maison (`docs/etudes/audit-appareils.md`).

**À faire par le propriétaire** :

- **supprimer les journaux des anciennes collectes** où les coordonnées ont pu apparaître (Actions →
  « Collecte quotidienne » → chaque exécution antérieure au correctif → « Delete all logs ») : le
  correctif protège les journaux futurs, pas ceux déjà publiés ;
- variable de dépôt `DEVICE_ALERT` = `true` si une issue doit s'ouvrir quand un module ne répond plus
  (types et dates seulement) ;
- **ressaisir la phrase de passe une fois** sur chaque appareil après la mise à jour : la clé
  « Rester connecté » est rangée sous un nouveau nom propre au dépôt et l'ancienne est oubliée ;
- **décider de l'origine** de l'application (#229) : sous-domaine dédié recommandé ; d'ici là, aucun
  autre site GitHub Pages sur ce compte ;
- lancer le diagnostic « Inventaire » pour vérifier sur le vrai compte les champs nouvellement lus
  (état de connexion, Wi-Fi, contrat Intuis, heure du pic, index Linky), et laisser trois nuits au
  rattrapage des demi-heures (ou une collecte manuelle en `backfill`).

## v1.4 — novembre 2026 : expliquer par pièce, nouvelles sources, simulateurs

- **Fenêtres ouvertes, boost et état des radiateurs (E13)** : l'API Intuis ne garde aucun historique
  de ces états (sonde S-13.1, #162) ; un **relevé horaire** facultatif (`releve-horaire.yml`, une
  requête `homestatus` par heure, chiffrée, gardée 3 jours en artefact, **aucun commit horaire**) est
  agrégé chaque nuit par pièce et par jour (fenêtre ouverte, boost, chauffe, délestage, mode, contacteur)
  au prorata des relevés reçus, avec la couverture affichée. Carte Confort « Fenêtres ouvertes et
  radiateurs », question « Pourquoi cette pièce était froide ? », explication possible des jours
  inhabituels, signature sans les jours d'aération, kWh pendant le boost, absences confirmées par le
  mode de consigne, délestage par pièce face au pic Linky, mode du contacteur du chauffe-eau.
- **Données d'occupation minimisées** (S-13.5) : `presence` jamais lue sauf variable explicite, et
  même alors en heures par jour seulement ; chambres regroupées ; analyse d'impact courte
  (`docs/api-notes.md`, `docs/juridique.md`). L'IA ne reçoit que des totaux mensuels pseudonymisés de
  fenêtres et de boost, chambres en une seule ligne (S-5.10).
- **Prises Shelly** (Shelly Cloud, compteur cumulé réparti par jour) et carte **« Autres usages en
  détail »** : reste Linky découpé en prises mesurées, postes saisis, talon de veille et non attribué.
  Le journal `httpx` est coupé au niveau INFO (il affichait des paramètres d'URL).
- **Home Assistant** : commande `import-ha` (historique REST, CSV, statistiques long terme), agrégats
  chiffrés (`data/ha.enc.json`, schéma publié), carte « Capteurs Home Assistant » avec taux d'accord
  entre un capteur d'ouverture et `open_window`. Étude Home Assistant + Zigbee : **no-go cet hiver**.
- **Coûts et simulateurs** : facture recoupée avec écart expliqué ligne par ligne, recharge d'une
  **voiture électrique** par offre (dépassements de puissance comptés sur la courbe 30 min),
  estimation **pompe à chaleur** à partir de la signature (hypothèses affichées), **mode locataire**
  (prix moyen, cartes Linky masquées, rapport limité au bail).
- **Audit et travaux** : surfaces et marqueurs « travaux » (signature avant / après, kWh/m²),
  **export recherche** anonymisé (dates décalées, pseudonymes, vérifié par le détecteur de fuites).
- **Alerte « froid prolongé »** (variable `COLD_ALERT_JSON`, désactivée par défaut) : issue GitHub
  avec des pseudonymes seulement, fermée au retour ; ce n'est pas un dispositif de sécurité.
- **Famille et accessibilité** : mode simple en **langage clair** (FALC) avec glossaire au toucher,
  **invitation par QR code** (l'adresse seule, jamais la phrase), aide d'installation iPhone / Android,
  Safari iOS : clé effacée par le système expliquée, **WebKit dans la CI**.
- **Station** : clés de modules stables (un module ajouté ne reprend pas l'historique d'un autre) ;
  étude de l'emplacement du module intérieur libre.
- **Audit des données** (`docs/audit-donnees.md`) : inventaire anonyme par source (Intuis, station,
  Linky), passé sur le compte réel ; suites en issues (v1.5 et v1.6).
- **Processus** : revues par agents (code et design) écrites et outillées (`docs/revues-agents/`,
  `scripts/revue_issues.py`, workflow facultatif `revue-agents.yml`), inventaire de l'interface
  (`docs/design/inventaire.md`), revue de fin de version (`docs/bmad/revues/v1.4.md`) et cadrage v1.5.

**À faire par le propriétaire** pour profiter de la v1.4 sur le vrai compte :

- variable de dépôt `ROOM_STATE_HOURLY` = `true` pour lancer le relevé horaire (sans elle, les cartes
  fenêtres, boost et délestage restent vides) ; `ROOM_STATE_PRESENCE` seulement avec l'accord du foyer ;
- secrets `SHELLY_AUTH_KEY` et `SHELLY_SERVER` (ou depuis Paramètres) si des prises Shelly sont posées,
  puis comparer après deux nuits avec l'application Shelly ;
- variable `COLD_ALERT_JSON` (seuil, durée, pièces) si l'alerte froid est voulue, et un essai avec un
  seuil élevé pour voir l'issue s'ouvrir puis se fermer ;
- scanner le QR code d'invitation depuis un téléphone ; vérifier les noms des modes du contacteur.

## v1.3 — novembre 2026 : confort, coûts, robustesse, sécurité

- **Contrat partagé** entre tous les appareils (variable de dépôt `CONTRACT_JSON`, validée par le
  collecteur, rangée dans la méta chiffrée) ; verrouillage après inactivité ; clé mémorisée 30 jours.
- **Vue Confort** : CO₂ nocturne des chambres, humidité de la cave et point de rosée, heures sous
  19 °C (seuil réglable), sonde du radiateur comparée à la station dans la même pièce.
- **Courbe de charge Linky** (30 min) : journée type, talon, pic de 12 mois ; **sauvegarde chiffrée**
  téléchargeable et commande `restore-backup`.
- **Coûts** : budget annuel et projection, empreinte CO₂ (facteur modifiable), effet d'un nouveau
  tarif réglementé, coût d'une journée de télétravail, absences détectées.
- **Analyses** : chauffe-eau en heures creuses, simulateur de consigne (±2 °C), signature sur l'écart
  intérieur − extérieur, soirs « volets fermés » notés à la main.
- **Qualité des données** : jours réels / estimés / perdus par mois, jours perdus reconstitués à part
  (Linky ou signature), jours « suspects », exclus des jours inhabituels.
- **IA** : faits enrichis, pièces pseudonymisées (« Pièce A… »), coût et utilité de chaque analyse,
  questions types sans IA.
- **Exports** : CSV/JSON long documenté (`docs/export-long.md`), rapport annuel anonymisé,
  comparateur d'offres et pic de puissance dans le rapport.
- **Collecteur** : détection des changements de format des API, compteur et plafond d'appels par
  source, champs de `homestatus` listés par le diagnostic (fenêtre ouverte disponible, #162) ;
  issue automatique « Jeton à renouveler ».
- **Sécurité** : Trusted Types imposés par la CSP, attestation de build et empreintes SHA-256
  publiées (`gh attestation verify`).
- **Accessibilité et mobile** : audit axe dans la CI, contraste élevé et taille de texte système,
  balayage pour changer de période ou d'onglet, pièce épinglée, hors-ligne préparé.
- **Vie privée du foyer** : vue foyer qui regroupe les chambres (désactivable par appareil).
- Cadre juridique (`docs/juridique.md`), `CONTRIBUTING.md` et devcontainer, démo complète.
- Revue de fin de version (`docs/bmad/revues/v1.3.md`) et cadrage v1.4 avec 62 personas.

## v1.2 — novembre 2026 : contrat, comparateur, station, paramètres

- Mode projet : règles BMAD (`docs/PROJET.md`), gabarits d'issues et de PR, jalons, une issue par récit.
- Station Netatmo complète : salon, chambre des enfants, cave, extérieur (température, humidité, CO₂).
- Historique de contrat (offre, puissance par période) et fichiers de tarifs extensibles à d'autres
  fournisseurs ; comparateur EDF Base / HP-HC / Tempo jour par jour (couleurs Tempo réelles).
- Puissance maximale appelée (Linky) comparée à la puissance souscrite.
- Études : volets Wiser (no-go passerelle, mesure d'abord) et plateforme domotique ouverte
  (Home Assistant, matériel manquant).
- **Paramètres dans l'application** : saisie des identifiants, chiffrés dans le navigateur puis écrits en
  secrets GitHub ; lancement de la collecte. Jeton GitHub jamais stocké ; CSP stricte.
- Bandeau « données arrêtées » ; résumé de chaque collecte dans GitHub ; Dependabot.
- `rekey` (changer la phrase de passe, workflow dédié) et estimation de robustesse (`strength`).
- Dépendances : ECharts 6.1 (correctif XSS), Vitest 5, actions GitHub à jour.
- Revue 50 personas de la v1.2 (`docs/bmad/revues/v1.2.md`).
- Comparateur : simulation d'une autre puissance souscrite, avec alerte si le pic Linky la dépasse.
- Station : jours au-dessus de 1 000 ppm de CO₂ et de 65 % d'humidité par module.
- « Jours inhabituels » : écarts nets à la signature énergétique (règle déterministe, sans IA).
- Mode simple : verdict et chiffres clés en grands caractères.
- Paramètres : ce qui est public, ce qui part chez des tiers.
- Changement de puissance souscrite déduit du Linky (premier dépassement de l'ancienne puissance),
  ajouté au contrat d'un clic. Linky : lecture du format Enedis 2026.
- État de chaque source (dernier succès, dernier échec) dans Paramètres et le résumé de collecte.
- Accessibilité : résumé textuel de chaque graphique pour les lecteurs d'écran ; écran de chargement.
- Tests visuels automatiques de la démo (Playwright, 3 appareils, 5 vues) dans la CI.

## v1.1 — novembre 2026 : comprendre sa consommation

- Historique complet depuis novembre 2022 : quatre types de mesure selon l'époque, chauffe-eau lu au
  niveau du module, jours perdus par le serveur reconstitués depuis les totaux mensuels (« estimés »).
- Coût au tarif réglementé EDF heures pleines / creuses, jour par jour (open data CRE), abonnement
  inclus ; ou prix personnels.
- Météo (Open-Meteo ou station Netatmo), degrés-jours, comparaison à climat égal, signature énergétique.
- Verdict du mois, projection de fin d'année, calendrier, profils horaires, températures des pièces,
  cascade par pièce, part dans la consommation Linky, rapport annuel imprimable.
- Analyse mensuelle rédigée par Claude, chiffres vérifiés, données envoyées visibles.
- Alerte par issue GitHub si la collecte échoue ; diagnostic anonyme de l'API.
- Cadrage BMAD et revue 50 personas.

## v1.0 — novembre 2026 : première version

- Collecte quotidienne chiffrée (GitHub Actions), PWA sur GitHub Pages, comparaison d'années, filtres
  par pièce et par usage, export CSV, mode démo.
