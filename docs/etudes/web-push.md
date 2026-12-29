# Notifications sur le téléphone (Web Push) — étude et architecture (#800)

Étude du 27/12/2026, écrite avant le code de la PR de #800 et tenue à jour par elle. Les choix sont
faits **par délégation du propriétaire** (D159 à D162, [`decisions.md`](../bmad/decisions.md)) : en
place, à confirmer. **Rien n'a été vérifié sur un vrai téléphone** : ce qui reste à prouver est au § 7.

## 1. Le constat, et ce qui est retenu (D159)

Une alerte de la collecte (échec, jeton à renouveler, froid prolongé…) ouvre une *issue* GitHub
publique ; le foyer l'apprend par l'e-mail de GitHub, s'il le lit. Rien n'arrive sur le téléphone,
là où l'appli est installée.

Retenu : une **notification Web Push en plus de l'issue**, jamais à sa place. L'issue reste la trace
(fil de commentaires, fermeture automatique) ; la notification prévient. Sans appareil abonné, rien
ne change : la collecte fait exactement ce qu'elle faisait (test
`test_without_the_secrets_nothing_is_sent_and_nothing_is_printed`).

## 2. L'architecture (D162)

Il n'y a pas de serveur : l'envoi est fait par la collecte de la nuit (GitHub Actions), avec les
bibliothèques déjà verrouillées (`cryptography`, `httpx` ; aucune dépendance nouvelle).

| Élément | Où | Détail |
|---|---|---|
| Abonnement d'un appareil | secret du dépôt `PUSH_SUBSCRIPTION_1` à `_6`, un par appareil | adresse chez le service de push du navigateur, ses deux clés, les alertes choisies, la plage calme (#1199), et la clé privée VAPID de cet abonnement ; scellé dans le navigateur (libsodium, le chemin des autres secrets), illisible ensuite, même pour le propriétaire |
| Clé VAPID (RFC 8292) | dans ce même secret | **une paire par abonnement**, faite par WebCrypto sur l'appareil au moment d'activer ; la clé privée n'est gardée nulle part ailleurs, aucune session ni aucun fichier du dépôt ne la connaît |
| Sur l'appareil | stockage du navigateur | son numéro d'emplacement, son choix d'alertes et sa plage calme, une empreinte de l'adresse (16 caractères) ; ni l'adresse ni une clé |
| Décision d'envoyer | `collect.yml` | chaque étape « Alerte … » écrit un mot dans un fichier **à la ligne où elle crée ou commente son issue** : une alerte et sa notification ne peuvent pas diverger (AGENTS.md §5) |
| Envoi | `collector/push.py`, dernière étape de la collecte | chiffrement RFC 8291 (aes128gcm), signature VAPID, un POST par appareil et par alerte |
| Réception | `web/public/sw-push.js`, chargé par le service worker | notification, pastille, ouverture de l'écran au toucher |
| Essai | workflow `notification-essai.yml` | lancé par l'appli avec le jeton GitHub, pour un emplacement |

**Pourquoi un secret par appareil.** Un secret GitHub ne se relit pas : une liste d'abonnements dans
un seul secret ne pourrait pas être complétée par un second téléphone sans perdre le premier. Six
emplacements numérotés, dont l'appli lit seulement les **noms** (lesquels sont pris).

**Pourquoi une clé VAPID par abonnement, et non une clé du dépôt.** La consigne de départ était une
clé privée en secret et sa clé publique « là où l'appli peut la relire », donc dans une variable du
dépôt. Or l'appli n'écrit aucune variable (#497, tenu par un test), et une clé partagée oblige à la
garder quelque part pour le deuxième appareil. Une paire par abonnement supprime les deux problèmes :
rien de public à publier, rien à partager, et retirer un appareil détruit sa clé. Le standard le
permet (la clé identifie l'expéditeur *d'un abonnement*). Contrepartie : changer le choix des alertes
refait l'abonnement (même geste qu'activer), puisque le secret ne se modifie pas en place.

**Un proche sans jeton.** Écrire un secret demande le jeton GitHub du propriétaire : il le saisit
sur le téléphone du proche le temps d'activer (le jeton n'est jamais gardé, il s'efface en quittant
l'appli). Désactiver marche sans jeton (l'abonnement est résilié sur l'appareil ; l'emplacement se
retire depuis un appareil qui a le jeton).

**Abonnement expiré.** Le service de push répond 404 ou 410 : le journal dit « emplacement n » sans
rien d'autre, et la collecte ne réessaie pas cet appareil la même nuit. Elle ne peut pas supprimer
le secret (son jeton n'a pas ce droit, et ne doit pas l'avoir) : l'appareil concerné affiche « à
réactiver » à sa prochaine ouverture, et le propriétaire peut retirer un emplacement depuis l'écran.

## 3. Quelles alertes (D160)

Les sept qui ouvrent ou commentent une issue : collecte en échec, jeton à renouveler, IA bloquée,
froid prolongé, jour inhabituel, veille en hausse, appareil injoignable ou pile faible. Chacune se
désactive **par appareil**. Le texte est fixe, écrit dans le code : **ni valeur, ni nom de pièce ou
d'appareil, ni identifiant** ; seul le jour inhabituel porte sa date, qui est déjà dans l'issue
publique. Chaque notification mène à l'écran qui montre le détail, déchiffré sur l'appareil.

## 4. La pastille (D161)

À chaque push, le service worker pose sur l'icône le **nombre de notifications affichées**
(`navigator.setAppBadge`) ; l'appli l'efface à l'ouverture et au retour au premier plan. Sans effet
là où le navigateur ne connaît pas l'API (Firefox).

## 4 bis. La plage calme (#1199)

Deux heures choisies sur l'appareil, aucune par défaut. Dans la plage, la notification est **toujours
affichée**, avec l'option `silent: true` : ni son ni vibration. Il n'y a pas de second envoi le matin.

**Qui décide.** La plage est scellée avec l'abonnement ; la collecte la remet à l'appareil dans le
message chiffré (taille inchangée, journal muet), et le service worker la compare à **l'heure de
l'appareil** au moment d'afficher. Décider dans la collecte aurait demandé un fuseau, un changement
d'heure et l'heure d'arrivée, qu'elle ne connaît pas (un téléphone éteint reçoit plus tard). Un
abonnement sans plage donne le message d'avant ; une plage illisible vaut « aucune » : l'alerte sonne,
elle n'est jamais perdue.

**Ce que fait `silent`, lu le 29/12/2026 dans les sources, non vérifié sur un téléphone.**

- Norme : « silent » = ni son ni vibration, et une erreur si `vibrate` est aussi donné (l'appli ne le
  donne pas) ([MDN, showNotification](https://developer.mozilla.org/docs/Web/API/ServiceWorkerRegistration/showNotification),
  [WHATWG](https://notifications.spec.whatwg.org/)).
- **Android, Chrome** : l'option est transmise à `NotificationCompat.Builder.setSilent`
  ([StandardNotificationBuilder.java](https://github.com/chromium/chromium/blob/main/chrome/browser/notifications/android/java/src/org/chromium/chrome/browser/notifications/StandardNotificationBuilder.java)),
  qui fait taire **cette** notification quels que soient le son et la vibration du canal, et l'empêche
  de surgir à l'écran ([NotificationCompat.java](https://github.com/androidx/androidx/blob/androidx-main/core/core/src/main/java/androidx/core/app/NotificationCompat.java)).
- **iPhone, iPad** : WebKit ne pose le son de la notification que si `silent` n'est pas vrai
  ([WebPushDaemon.mm](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/webpushd/WebPushDaemon.mm),
  `platformShouldPlaySound`) ; option connue depuis Safari 16.6
  ([données de compatibilité MDN](https://github.com/mdn/browser-compat-data/blob/main/api/Notification.json)).
  Rien n'y est dit de la vibration : à constater sur l'appareil.
- Navigateurs plus anciens (Safari avant 16.6, Firefox avant 132) : option ignorée, la notification
  sonne. L'écran le dit.
- « Silencieux » ne veut pas dire caché : WebKit (même fichier) compte contre le site un push **sans**
  notification affichée, pas une notification sans son.

## 5. Ce qui part chez des tiers

- **Le service de push du navigateur** (Google pour Chrome et la plupart des Android, Apple pour
  iOS et Safari, Mozilla pour Firefox, Microsoft pour Edge) reçoit de GitHub Actions un message
  **chiffré de bout en bout** pour l'appareil : il ne peut pas le lire. Il voit l'heure, la taille,
  l'adresse IP de GitHub, et l'adresse du site dans la signature (`https://<compte>.github.io/<dépôt>`,
  ou `APP_URL`). Tous les messages sont remplis à la **même taille** (1126 octets) : la taille ne dit
  pas quelle alerte. Le nombre de messages d'une nuit, lui, se voit.
- **GitHub** garde les abonnements en secrets, et voit les lancements du workflow d'essai.
- Les envois ne partent que vers une **liste fermée** d'hôtes (services de push des quatre
  navigateurs, en https) : un abonnement forgé ne peut pas faire appeler une autre adresse par la
  collecte. Samsung Internet passe, d'après sa documentation, par le service de Google : non vérifié.
- Aucun service nouveau n'est contacté tant qu'aucun appareil n'est abonné.

## 6. Ce qui ne tient pas, ou tient mal

- **iPhone et iPad** : seulement dans l'appli **installée sur l'écran d'accueil**, iOS 16.4 ou plus.
  L'écran le dit et guide ; il n'y a pas de contournement.
- **« Recharger l'application »** (⚙ Aide) désinscrit le service worker : l'abonnement est perdu,
  l'écran affiche « à réactiver ».
- **L'origine partagée de GitHub Pages** (#229) : la permission de notifier vaut pour tout
  `<compte>.github.io`. Un autre site du compte pourrait afficher des notifications sous ce nom, mais
  pas lire celles-ci ni l'abonnement.
- **L'essai** passe par un workflow : une à deux minutes, et il faut le jeton. Un navigateur ne peut
  pas écrire lui-même au service de push (pas de CORS), et le secret n'est lisible que d'un workflow.
- **Le retard de la collecte** (planification de GitHub) retarde d'autant la notification.
- Un appareil dont l'abonnement a expiré n'est signalé que dans le journal et sur cet appareil : pas
  d'issue, pour ne pas en ouvrir une par téléphone éteint.

## 7. Ce qui est prouvé, et ce qui reste à prouver

Prouvé par test, sans réseau : le message chiffré est celui de l'exemple de la RFC 8291 (annexe A),
octet pour octet, et un déchiffrement indépendant le relit ; la signature VAPID se vérifie avec la
clé publique donnée au navigateur ; chaque étape d'alerte de `collect.yml` écrit son mot quand elle
écrit son issue, et seulement alors (étapes exécutées avec un `gh` factice) ; l'envoi vers un serveur
simulé (201, 404, 410, 403, 429, panne) ; sans secret, aucune sortie et aucun appel ; l'écran
(activer, essai, choisir, retirer, désactiver) contre un GitHub simulé, la boîte scellée ouverte par
le test et relue par le collecteur ; le service worker construit reçoit un push et affiche la
notification (Chromium, protocole DevTools).

**À prouver par le propriétaire, sur de vrais appareils** — aucun test ne remplace ceci :

1. un vrai abonnement (`pushManager.subscribe` est simulé dans les tests : le Chromium de Playwright
   le refuse), sur Android (Chrome) et sur iPhone (appli installée) ;
2. « Envoyer une notification d'essai » : elle arrive, écran verrouillé compris ; la pastille
   apparaît, et s'efface à l'ouverture ;
3. toucher la notification ouvre le bon écran, appli fermée et appli ouverte ;
4. une vraie alerte de la nuit arrive (la plus simple : attendre, ou la collecte en échec d'un essai) ;
5. que le service de push accepte une clé VAPID par abonnement dans la durée (conforme au standard ;
   non observé sur plusieurs semaines) et que le message à taille fixe passe chez Apple ;
6. la plage calme (#1199) : une plage qui contient l'heure actuelle, « Enregistrer ce choix », puis une
   notification d'essai, écran verrouillé : elle s'affiche sans son ni vibration, sur Android et sur
   iPhone ; plage vidée, le même essai sonne.
