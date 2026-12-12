# HeyHans — cartographie de l’existant

> **Référence produit et UX — état du dépôt inspecté le 12 décembre 2026**  
> Cette cartographie décrit l’implémentation présente dans le dépôt, pas une cible. Les droits « interface » désignent les actions exposées par l’application ; les droits « backend » désignent les accès autorisés par les politiques RLS du schéma actif [`supabase/schema.sql`](../supabase/schema.sql). Les deux ne coïncident pas toujours.

## Périmètre et sources de vérité

- Routage et enveloppes d’écran : [`src/App.jsx`](../src/App.jsx), [`src/components/layout/Header.jsx`](../src/components/layout/Header.jsx), [`src/components/layout/BottomNavigation.jsx`](../src/components/layout/BottomNavigation.jsx).
- Écrans : [`src/pages/`](../src/pages), plus les composants de partage et de coffre-fort sous [`src/components/`](../src/components).
- Session et contexte voyage : [`src/auth/AdminAuth.jsx`](../src/auth/AdminAuth.jsx), [`src/contexts/TripContext.jsx`](../src/contexts/TripContext.jsx).
- Modèle, politiques d’accès et invitations : [`supabase/schema.sql`](../supabase/schema.sql). Les fichiers sous `supabase/legacy-migrations/` sont des archives, non le contrat actif.
- Synchronisation hors ligne et PWA : [`src/hooks/useOfflineSync.js`](../src/hooks/useOfflineSync.js), [`src/services/`](../src/services), [`vite.config.js`](../vite.config.js), [`public/manifest.json`](../public/manifest.json).

Les données de voyage ne sont pas consultables anonymement. Une route de voyage charge d’abord la session puis vérifie l’appartenance à `trip_members`; la RLS Supabase applique une seconde barrière. Sans configuration Supabase, certains écrans publics d’accueil/invitation s’affichent, mais le contenu d’un voyage ne se charge pas.

# 1. Plan du site et arborescence actuelle

## Routes

| Route | Écran / résultat | Accès et comportement |
|---|---|---|
| `/` | Dashboard « Tous vos voyages » | Route publique : présente HeyHans aux visiteurs et un lien de connexion. Pour un utilisateur connecté, liste ses voyages, permet d’en créer un et ouvre un voyage choisi. |
| `/admin` | Écran de connexion / espace admin sans voyage actif | Route publique. Sans session : formulaire e-mail/mot de passe. Avec session mais sans contexte de voyage : invite à choisir un voyage ; ce n’est pas un back-office global avec rôle système. |
| `/join/:token` | Rejoindre le carnet | Route publique d’invitation. Propose connexion ou création de compte, puis accepte automatiquement l’invitation après authentification. Si l’inscription Auth est désactivée, explique qu’un compte doit être créé/invité dans Supabase. Lien de retour vers `/`. |
| `/trip/:tripId` | Accueil du voyage (`Home`) | Nécessite une session et une appartenance au voyage. Affiche le résumé, le compte à rebours, la météo, une incitation à installer la PWA et l’accès à la checklist. |
| `/trip/:tripId/explorer` | Explorer | Membres du voyage. Présente trois catégories de lieux. |
| `/trip/:tripId/programme` | Redirection vers `/trip/:tripId/explorer` | Ancienne/alias de route : aucun écran programme dédié. |
| `/trip/:tripId/visites` | Liste des visites | Membres ; cartes de lieux en lecture. |
| `/trip/:tripId/food` | Bonnes tables / adresses gourmandes | Membres ; cartes de lieux en lecture. |
| `/trip/:tripId/pubs` | Sorties et lieux de rencontre | Membres ; cartes de lieux en lecture. |
| `/trip/:tripId/family` | Famille : carte, partage GPS et journal chronologique | Membres authentifiés ; certaines commandes dépendent du rôle. |
| `/trip/:tripId/map` | Même écran que `/family` | Alias exact : carte, contrôle GPS et journal restent réunis. |
| `/trip/:tripId/share` | Invitations / partage | Route de membres, mais l’interface et les RPC réservent les commandes aux `admin`. Les non-admins qui ouvrent directement l’URL voient un message d’accès refusé. |
| `/trip/:tripId/budget` | Dépenses et remboursements | Membres `admin`/`traveler`. Un `relative` voit une page « Budget privé » sans données. |
| `/trip/:tripId/documents` | Coffre-fort | Membres `admin`/`traveler` ; un `relative` voit un écran d’accès restreint. |
| `/trip/:tripId/checklist` | Checklist partagée | Membres ; lecture pour tous les rôles, écriture pour `admin` et `traveler`. |
| `/trip/:tripId/admin` | « Le mode édition » / administration du voyage | Garde de route : session requise et rôle `admin` ou `traveler`, sinon redirection vers `/trip/:tripId`. La page n’accorde toutefois pas les mêmes onglets aux deux rôles. |
| `/trip/:tripId/*` (autre sous-route) | Redirection vers `/trip/:tripId` | Fallback interne au voyage. |
| Toute autre route | Redirection vers `/` | Fallback global. |

Il n’existe pas de route publique d’exploration d’un voyage, de route distincte par jour ou de route dédiée aux réglages de compte/membres. Les `tripId` sont les identifiants des voyages ; `token` est le secret de lien d’invitation.

## Enveloppe et navigation

### Hors voyage

- `AppShell` affiche le `Header`, la navigation principale, le contenu et le pied de page « HeyHans · Votre concierge de voyage personnel ».
- Le titre d’en-tête est « Mes voyages », le sous-titre de contexte « Vos séjours » / « Choisir un voyage ».
- Sur `/`, la navigation principale ne contient qu’un item **Voyages** (lien `/`).
- L’icône engrenage du Header pointe vers `/admin` ; sur `/admin`, elle pointe donc à nouveau vers cette même route.
- Sur `/join/:token`, l’en-tête et la navigation restent présents ; le seul item principal permet de revenir à `/`.

### Dans un voyage

- Le `TripContextProvider` valide l’accès avant de rendre l’enveloppe. En chargement ou en erreur d’accès, le Shell et ses menus ne sont pas rendus.
- Le Header remplace le titre par le titre du voyage. Date et destination sont affichées sur grand écran ; une pastille destination apparaît sur petit écran.
- Le rail/navigation principale a quatre items, identiques pour les rôles : **Accueil**, **Explorer**, **Coffre-fort**, **Famille**. Il est fixe en bas sur mobile et devient une barre latérale sur écran `md` et plus.
- Les routes `visites`, `food`, `pubs` activent l’item **Explorer**. La route `/programme` redirige aussi vers Explorer.
- **Administration** est un bouton engrenage dans le Header, visible à `admin` et `traveler` (libellé/infobulle « Ouvrir l’administration » pour admin, « Gérer les lieux » pour traveler).
- **Partager le voyage** est une icône distincte dans le Header, visible seulement à `admin`, vers `/share`.
- **Budget** n’est pas dans la navigation principale : son lien est dans la page d’administration.
- **Checklist** n’est pas dans la navigation principale : accès par le CTA de l’accueil et l’onglet Checklist de l’Admin.
- L’onglet Famille contient à la fois carte GPS et journal ; aucun item Carte, Programme ou Journal autonome.
- Le bas de page est conservé dans le Shell, avec un espacement supplémentaire sur mobile pour la navigation fixe.

## Sous-sections, modales et actions superposées

| Élément | Emplacement / déclencheur | Contenu et rôle |
|---|---|---|
| Création / édition de voyage | Dashboard → **Créer un voyage** ; Admin admin → **Modifier le voyage** | Modale portail. Titre, destination, dates, couleur d’accent et thème clair/sombre. Création réservée à une session ; édition exposée à l’admin du voyage. |
| Confirmation de suppression du voyage | Admin → **Supprimer** | `window.confirm`, suppression irréversible annoncée. |
| Éditeur de lieu | Admin → Lieux & sorties → **Ajouter** / **Modifier** | Formulaire intégré à la page (pas une modale). Catégorie, informations pratiques, transport, liens, note, détails et jusqu’à huit images. |
| Confirmation de suppression d’un lieu | Carte de lieu dans Admin → **Supprimer** | `window.confirm`. |
| Composition d’un souvenir | Admin → Journal Famille → **Partager un souvenir** | Modale portail : date/heure, titre, message et photos ; brouillon texte/session et photos locales. |
| Confirmation de suppression d’un souvenir | Admin → Journal Famille → corbeille | `window.confirm`. |
| Aperçu de document | Coffre-fort → bouton d’ouverture d’une image | Overlay/dialogue d’image, avec fermeture. Les fichiers PDF ne sont pas prévisualisables par l’interface actuelle. |
| Galerie plein écran | Images de lieux ou du journal → clic sur photo | Lightbox portail, navigation précédent/suivant, fermeture Échap et clic extérieur. |
| Prévisualisation/installation PWA | Accueil du voyage | Bloc intégré ; sur iOS, le bouton déplie les consignes Safari. |
| Suppression dépense | Budget → corbeille | `window.confirm`. |
| Révocation d’invitation | Partage → **Révoquer** | Action dans la liste des invitations actives, pas une modale. QR et lien sont montrés après génération seulement. |

# 2. Matrice des rôles et permissions réelles

### Résumé des rôles

- **Visiteur** : non authentifié ; le rôle n’existe pas dans les membres du voyage.
- **Utilisateur connecté sans voyage** : session valide, aucune ligne d’appartenance correspondante.
- **`admin`** : administrateur d’un voyage (rôle membre, pas rôle global).
- **`traveler`** : co-voyageur participant.
- **`relative`** : proche/observateur invité, en lecture seule dans les écrans métier.

La base définit `is_trip_member`, `can_write_trip` (`admin` + `traveler`) et `is_trip_owner` (`admin`). RLS autorise les membres à lire la plupart des données de voyage, les rôles `admin`/`traveler` à écrire dans les tables métier, et `admin` seul à gérer le voyage et les membres. Les données de documents et dépenses ont une lecture plus restrictive : seuls `admin`/`traveler`. Les buckets de documents suivent également cette restriction.

### Matrice interface et données

| Profil | Voir | Créer / modifier | Supprimer | Partager / gérer l’accès |
|---|---|---|---|---|
| **Visiteur non connecté** | Dashboard public et texte produit ; page d’invitation sans contenu privé ; page de connexion `/admin`. Pas de voyage, itinéraire, budget, journal ou document accessible anonymement. | Aucun contenu de voyage. Peut tenter de créer un compte uniquement depuis un lien `/join/:token`, si l’inscription Auth est activée. | Rien. | Peut consulter le lien d’invitation qu’il détient, mais doit se connecter/créer un compte pour l’accepter. |
| **Connecté sans voyage** | Dashboard et ses voyages (aucun si aucun membership) ; routes publiques `/admin` et `/join/:token`. Les routes `/trip/:tripId/*` échouent à la vérification d’appartenance. | Peut créer un voyage depuis Dashboard ; le trigger SQL lui attribue `admin`. | Rien tant qu’il ne possède pas un voyage. | Peut devenir admin en créant un voyage, ou rejoindre avec une invitation. Aucun écran de découverte ou de recherche de voyages publics. |
| **Organisateur `admin`** | Toutes les sections du voyage : Home, lieux, carte/journal, budget, documents, checklist, administration, partage et QR/invitations actives. | Tout ce qu’un `traveler` peut faire ; en plus créer/modifier les paramètres et thème du voyage, gérer les outils admin (publication journal, coffre-fort), inviter. La base permet aussi de modifier les membres. | Peut supprimer lieux, dépenses, éléments checklist, souvenirs, documents, invitations (révoquer) et le voyage complet. La RLS permet aussi le retrait d’un membre et la suppression de positions d’autrui. | Peut créer les invitations `traveler`/`relative`, voir celles encore actives et les révoquer. Pas d’écran de roster/modification/suppression de membres dans l’interface actuelle ; capacité RLS sous-jacente présente. |
| **Participant `traveler`** | Home, catégories Explorer, carte/journal, checklist, budget et documents. Peut ouvrir `/admin`, mais n’y voit que l’onglet **Lieux & sorties**. | Peut créer/modifier/supprimer des lieux et planifier/marquer les activités ; ajouter/cocher/supprimer checklist ; ajouter et supprimer dépenses et saisir un remboursement ; partager sa propre position GPS. Les politiques backend autorisent aussi l’écriture des souvenirs et des documents, mais les commandes d’import de documents et de publication du journal ne sont pas exposées dans son interface. | L’interface autorise suppression de lieux, checklist et dépenses. Elle ne propose pas de suppression de documents/journal pour traveler. | Pas d’accès à l’écran de partage des invitations (le Header n’affiche pas son bouton ; `/share` refuse ses commandes). |
| **Proche `relative`** | Home, Explorer/lieux, journal et positions approximatives, checklist en lecture. La route budget indique « Budget privé » ; le coffre-fort est explicitement restreint. Peut consulter l’accueil et la carte depuis les vues du voyage. | Aucune action d’écriture dans l’interface : pas d’édition lieux, checklist, dépenses, journal ni GPS. | Rien. | Aucun accès aux invitations, à l’administration ou au partage de position. |

### Écarts UI / backend à préserver ou arbitrer

1. **Journal** : l’interface de publication et de suppression est sous l’onglet **Journal Famille** de l’Admin et donc visible uniquement au rôle `admin`. Le schéma RLS permet pourtant aux `admin` **et `traveler`** de créer, modifier et supprimer `journal_posts` et médias.
2. **Documents** : la page coffre-fort pour les `admin`/`traveler` est essentiellement consultation, aperçu et téléchargement hors ligne. L’import/remplacement/suppression est dans `VaultManager`, uniquement monté dans l’onglet Admin réservé à `admin`. Le schéma autorise un `traveler` à lire/écrire/supprimer les lignes de documents et à gérer des objets du bucket `travel-documents`.
3. **Membres** : les politiques RLS autorisent un `admin` à ajouter, modifier ou retirer des memberships, mais aucun écran de liste ou de gestion directe des membres n’est implémenté. Le parcours visible ne gère que les invitations.
4. **Positions** : l’interface ne propose à chacun que son propre partage/effacement. La RLS permet à un admin d’actualiser ou supprimer les positions des autres membres.
5. **Profil** : la table `profiles` existe et le compte peut mettre à jour son propre `display_name` côté backend ; aucun réglage de profil n’est exposé dans les pages inspectées.
6. **Coffre-fort, budget** : le texte d’invitation du rôle `relative` annonce une lecture du voyage ; cela ne comprend pas ces deux modules, qui sont filtrés dans l’UI et par RLS.

# 3. Inventaire détaillé des fonctionnalités actuelles

| Module | Où / actions concrètes | Accès | Données manipulées et fonctionnement |
|---|---|---|---|
| **Dashboard multi-voyages** | `/` (`Dashboard`). Liste les voyages du compte, triés par date de début ; carte avec rôle, titre, destination, dates, accent et lien d’ouverture. Bouton de création. Visiteur : présentation et lien connexion ; connecté sans voyage : état vide + création/invitation. | Public pour la coquille/marketing ; liste et création seulement connectés. | Jointure `trip_members` → `trips` : titre, destination, dates, thème/couleur, rôle. Pas de recherche, filtre, archivage ou tableau de synthèse par voyage. |
| **Créer un voyage** | Depuis Dashboard, modale « Créer un voyage ». Donne titre, destination, date début/fin, couleur et thème ; navigue directement vers le voyage créé. | Toute session Auth peut créer ; le créateur est admin par trigger SQL. | `trips` et `trip_members`; la plage de dates doit être valide. Couleur par défaut `#6366f1`, thème `light`. |
| **Éditer / supprimer un voyage** | Admin → Modifier le voyage ouvre la même modale. Admin → Supprimer demande confirmation puis revient au Dashboard. | Admin seulement dans l’UI et RLS. | Modification titre/destination/dates/`primary_color`/`theme_mode`. Suppression retire d’abord les objets des trois buckets puis supprime le voyage ; les lignes liées sont en cascade. |
| **Accueil du voyage / dashboard contextuel** | `/trip/:tripId`. Compte à rebours avant le départ, état pendant/après séjour, titre/destination/dates, météo et CTA checklist. Bandeau d’installation PWA selon appareil/état. | Membres authentifiés, tous rôles. | Métadonnées voyage ; dates ; requête météo Open-Meteo mise en cache localement. Pas de personnalisation de widgets ni de tableau d’activité consolidé. |
| **Explorer / lieux** | `/explorer` puis `/visites`, `/food`, `/pubs`. Les cartes montrent galerie, catégorie, prix, horaires, adresse, détails, transport, note, lien officiel/réservation et bouton Google Maps « Y aller ». | Lecture pour tous les membres ; écriture via Admin pour admin/traveler ; relative en lecture seule. | `places` : `kind` = `visite`, `food`, `pub`; nom, catégorie, description, coordonnées textuelles, heures, prix/fourchette, temps/distance, détails JSON, notes, liens et chemins d’images. Images privées dans `place-covers`, signées à la lecture. Les cartes de lieux sont mises en cache localStorage et les données déjà chargées peuvent s’afficher en mode déconnecté. Aucune base de lieux préchargée. |
| **Édition des lieux** | Admin → Lieux & sorties. Trois onglets de catégorie avec compteurs ; ajout/édition inline ; suppression confirmée. Galerie de jusqu’à 8 photos. | Admin et traveler dans l’UI (si le membre a accès à `/admin`); relative non. | Écriture dans `places`; images JPEG/PNG/WebP ≤ 8 Mo chacune à l’import, converties/compressées en JPEG, 1600×1200 max environ. CRUD de ligne et stockage privé. |
| **Programme / itinéraire par jour** | Il n’existe pas de page autonome : `/programme` renvoie vers Explorer. Dans Admin → Lieux, l’éditeur de chaque lieu associe une date (entre les dates du voyage) et permet de marquer l’activité visitée. Ces activités apparaissent ensuite par jour dans le journal Famille. | Affichage du programme aux membres ; planifier/cocher/déplanifier dans l’UI admin/traveler. | `day_schedule` : `place_id`, date, auteur, état visité, ordre (`sort_order`). La date peut être supprimée pour déplanifier. Le composant permet une seule date par lieu ; aucun réordonnancement/heure/édition de programme multi-étapes visible. |
| **Journal de bord et médias** | `/family` (lecture) et onglet Admin **Journal Famille** (publication/suppression). Cartes chronologiques par jour avec titre, heure, texte et galerie. Les entrées de programme datées sont intercalées/signalées séparément. Lightbox photo. | Lecture membre, y compris relative. Publication/suppression UI admin seulement ; RLS admin/traveler. | `journal_posts` : date/heure de voyage, titre, description, auteur, chemins de plusieurs photos. Jusqu’à 8 photos JPEG/PNG/WebP ≤ 25 Mo chacune avant compression, bucket privé `journal-media`. Realtime par `trip_id`. Brouillon texte en `sessionStorage`; photos du brouillon et queue d’envoi dans IndexedDB sur l’appareil. |
| **Brouillons / journal hors ligne** | Le compositeur admin restaure le texte de la session et les fichiers photo locaux. Si la publication est hors ligne, elle est mise en file et le provider tente de synchroniser au retour réseau ; l’onglet Admin affiche nombre en attente / état / erreur. | Utilisateur admin (contrôle UI); la synchronisation demande une session valide du même compte que l’auteur. | IndexedDB `triptogether-journal-drafts` et `triptogether-offline-journal`. Les photos sont compressées avant leur mise en file. Le cache d’affichage journal en localStorage ne conserve pas les URL signées ; les images du journal ne sont donc pas garanties hors ligne. |
| **Carte et GPS live / dernière position** | `/family` et alias `/map`. Carte satellite avec marqueurs, zones d’incertitude et nom/état. Contrôle GPS sur Family pour admin/traveler. Activation explicite, arrêt du watch, reprise et effacement de sa position. | Tous les membres voient les dernières positions ; seuls admin/traveler voient le contrôle de partage. Le relative consulte mais ne publie pas. | Une ligne par `(trip_id,user_id)` dans `locations`; coordonnées arrondies à 3 décimales (environ 100 m), nom et horodatage. Envoi à la première position puis au plus une fois/minute si déplacement de moins de 100 m ; watch du navigateur actif pendant que la page reste ouverte. « En direct » si mise à jour < 5 minutes ; l’arrêt conserve la dernière position. Caches localStorage par voyage et abonnement Realtime. Tuiles Esri cacheables par Workbox. |
| **Budget / remboursements** | `/budget`, lien depuis Admin (« Budget partagé »). Dépenses communes ou personnelles, total, dépenses personnelles par payeur, solde commun et action **Rembourser la dette** si le compte courant est débiteur. Liste triée par date ; suppression possible. | Visible aux `admin` et `traveler`; `relative` bloqué dans l’UI et en RLS. Ajout/suppression admin/traveler. | `expenses` : payeur = compte courant, intitulé, montant EUR, date, partagé ou personnel, remboursement et destinataire. La balance répartit à parts égales les dépenses partagées entre admin/travelers ; les dépenses perso ne la changent pas. Le remboursement crée une nouvelle dépense non partagée. Realtime sur dépenses et memberships. Pas d’édition d’une dépense ni de sélection d’une quote-part personnalisée. |
| **Coffre-fort documentaire** | `/documents` depuis navigation. Liste des images accessibles, statut de sauvegarde hors ligne, aperçu et enregistrement/téléchargement local. La gestion admin séparée est un onglet Admin : billets aller/retour, remplacement, autres documents, suppression. | `admin`/`traveler` lisent le coffre ; relative voit le refus. Dans l’UI, la gestion (ajout/remplacement/suppression) est admin seulement. | `documents` et bucket privé `travel-documents`. Formats JPEG/PNG/WebP uniquement, max 15 Mo sélectionnés et compressés (cible 300 Ko), pas de PDF (recommander une capture d’écran). Deux emplacements aller/retour dédiés au compte utilisateur ; autres fichiers libres. Les billets de ces emplacements sont copiés automatiquement dans IndexedDB à l’import ; les autres fichiers nécessitent « Enregistrer hors ligne / Télécharger » sur chaque appareil. Hors ligne, seuls les blobs déjà enregistrés localement sont disponibles ; conservation soumise aux quotas navigateur. |
| **Checklist départ** | CTA « Ouvrir la checklist » sur Home, route `/checklist`, également intégrée à l’onglet Admin Checklist (admin). Ajout titre/description, cocher/décocher, suppression, compte d’avancement et rafraîchissement manuel. | Lecture tous membres ; création, changement d’état et suppression admin/traveler. Relative en lecture. | `departure_checklist` : titre, description, auteur, état fini et ordre; isolée par `trip_id`; Realtime. Pas de checklist modèle ou catégories/dates d’échéance. |
| **Invitations et QR codes** | Header admin → `/share`. Génère deux liens, un `traveler` et un `relative`, affiche URL + QR et copie ; liste invitations actives avec expiration et révocation. | Admin seulement. L’invité doit ensuite s’authentifier. | Fonctions RPC sécurisées ; token aléatoire porteur valide 30 jours, hash SHA-256 seulement en base. Le token clair n’est retourné qu’à la création et conservé dans l’état du navigateur : impossible de le réafficher après rechargement ; il faut révoquer / en créer un nouveau. L’acceptation ne change pas le rôle d’un compte déjà membre. Pas d’invitation email ni d’annuaire de participants dans l’application. |
| **Administration du voyage** | `/trip/:tripId/admin` avec quatre onglets admin : Lieux & sorties, Journal Famille, Coffre-fort, Checklist. Boutons paramètres/suppression du voyage, lien budget, déconnexion. Les travelers ne voient que Lieux & sorties. Onglet sélectionné mémorisé par voyage dans localStorage pour admin. | Admin et traveler accèdent à la route ; droits d’onglets/actions variables. Relative redirigé par le garde de route. `/admin` sans voyage donne la connexion ou le message de sélection. | Opérations décrites par modules ci-dessus ; Auth Supabase email/mot de passe et session persistée/renouvelée. Pas de rôle ou console d’administration de plateforme. |
| **Membres et profils** | Pas de page dédiée. Les profils et memberships sont consommés indirectement dans Dashboard, invitations et budget. | Admin RLS peut administrer les memberships, mais interface absente. | `profiles`: id, `display_name`, date de mise à jour. `trip_members`: voyage, utilisateur, rôle. Le profil de compte n’a pas d’écran d’édition. |
| **Thème clair/sombre et accentuation** | Choix à la création du voyage et dans la modale Modifier le voyage. Le thème et les variables CSS s’appliquent aux vues du voyage et aux cartes du Dashboard. | Choix/changement par admin ; les autres membres consomment la configuration. | `trips.theme_mode` (`light`/`dark`) et `primary_color` hexadécimal. Valeurs initiales `light` et `#6366f1`. Pas de préférence de thème personnelle ni de bascule dans les réglages compte. La couleur de la barre d’état mobile est ajustée au thème du voyage. |
| **Météo de destination** | Widget sur l’accueil du voyage uniquement. Conditions actuelles, ressenti, minima/maxima, probabilité de pluie, vent et prévisions 7 jours. | Membres qui voient le Home. | Géocodage de la première partie de la destination via Open-Meteo puis forecast sans clé API ; actualisation toutes les 10 minutes pendant l’écran, cache localStorage par destination utilisé comme secours. Ce n’est ni une prévision personnalisée par activité ni un calendrier météo par jour du séjour. |
| **PWA / mode hors ligne** | App installable via manifeste standalone ; incitation d’installation sur Home de voyage (prompt navigateur, instructions Safari iOS). Le service worker est enregistré immédiatement et auto-update. | Interface d’installation disponible selon navigateur/appareil. L’accès aux données de voyage reste soumis à authentification et droits. | Workbox précache les assets générés ; fallback navigation vers `index.html`; cache runtime des réponses forecast et des tuiles cartographiques Esri configurées (max entrées/durée limités). Caches applicatifs séparés : lieux, journal sans URL photo, positions et météo en localStorage ; documents et brouillons/queue en IndexedDB. Ce n’est pas un mode offline complet garanti : la session/contextualisation d’un voyage et les droits serveur exigent encore une session; tous les médias distants ne sont pas embarqués automatiquement. |

# 4. Diagnostic UX et pistes de simplification

## Frictions observables dans l’architecture actuelle

1. **Les entrées primaires ne couvrent pas les tâches principales.** La navigation principale affiche Accueil, Explorer, Coffre-fort, Famille, mais pas Budget, Checklist, Partage, Programme ni Admin. Ces fonctions sont réparties entre un CTA Home, deux icônes de Header et les onglets d’un espace d’édition.
2. **« Administration » est à la fois le point d’accès aux outils contributifs et un espace fourre-tout.** Lieux, journal, coffre-fort et checklist sont rassemblés derrière un engrenage ; certaines actions portent sur le quotidien du voyage (checklist, partager un souvenir), d’autres sur la configuration ou le contenu.
3. **L’Admin recouvre des capacités aux droits inégaux.** Le même écran accepte `traveler`, mais n’y expose que Lieux & sorties ; la gestion de documents, journal, paramètres, invitations et suppression est réservée à `admin`. Le libellé générique « mode édition » et la page « Administration du voyage » rendent cette différence peu prévisible.
4. **Programme éclaté entre trois concepts.** L’alias `/programme` n’a pas de contenu ; la planification se fait lieu par lieu en Admin ; le programme daté réapparaît dans le journal Famille, sans heure ni écran dédié. Découverte (Explorer), préparation (Admin) et consultation sur place (Famille) sont disjointes.
5. **Famille mélange trois intentions.** GPS, consultation des dernières positions et journal chronologique occupent une même route, alors que le suivi live est une action de présence, le journal un flux de souvenirs et le programme un outil quotidien. La route `/map` ne sépare pas réellement la carte.
6. **Budget et checklist sont des destinations cachées.** Le budget est accessible seulement par un lien Admin ; la checklist par Home ou onglet Admin. Les visiteurs peuvent aussi entrer dans ces pages via URL directe et recevoir un refus partiel, plutôt que voir une règle d’accès avant navigation.
7. **Actions « partage » multiples sans vue d’ensemble.** Le partage des invités vit dans une route `share` (admin uniquement), le GPS dans Famille, et le partage de souvenirs sous Admin. Aucun écran ne montre clairement qui a accès au carnet, quel rôle est accordé, ou comment le retirer.
8. **Les documents ont deux surfaces concurrentes.** Le coffre-fort de la navigation est nommé « Privé · lecture seule », tandis que l’import/édition est sous l’Admin. Pour `traveler`, il n’existe pas de commande visible pour importer ou remplacer, malgré les droits backend d’écriture.
9. **La navigation mobile est dense et partielle.** Quatre destinations en barre fixe, libellés de petite taille ; l’accès admin/partage est réduit à des icônes et les fonctions majeures absentes du rail nécessitent de connaître leur emplacement contextuel.
10. **Parcours découverte → préparation → séjour sans continuité explicite.** Explorer n’expose pas de planification, l’Admin est le seul lieu d’ajout/programmation, et Home ne met en avant qu’une checklist. Sur place, le journal regroupe programme et souvenirs, sans accès direct structuré au « programme du jour ».
11. **Redondance de consultation et d’édition.** Les lieux sont consultés dans les pages par catégorie et manipulés dans Admin ; documents et checklist sont accessibles en page autonome et en onglet Admin ; journal est lu sur Famille et géré dans Admin. La séparation est logique pour les droits, mais implique des changements de contexte pour une même tâche.
12. **Différences de sécurité et de capacités peu visibles.** Relative peut lire positions, lieux et journal, mais pas documents ni budget ; traveler a certains droits backend non proposés par l’UI. Le système est sécurisé côté RLS, mais l’expérience n’explique pas uniformément les limites et n’aide pas l’utilisateur à comprendre pourquoi une fonction manque.
13. **Fonctionnalités de préparation incomplètes côté présentation.** Les cartes contiennent des prix et horaires saisis par les membres, pas d’actualisation de données externes. Le programme permet une date et un état visité, mais pas d’heure, d’ordre manipulable ou d’affichage dédié. Le coffre-fort rejette les PDF et ne garantit le mode hors ligne qu’après enregistrement appareil par appareil.
14. **Hors-ligne segmenté.** Certains textes/données ont des caches et certains fichiers IndexedDB, mais leur disponibilité est différente et dépend du navigateur. La PWA peut faire croire à un accès complet si les prérequis (session active, copie locale explicite, cache déjà consulté) ne sont pas expliqués.
15. **Pas d’espace membre / compte.** Pas de liste des voyageurs, modification du profil, changement de rôle ou sortie du voyage depuis l’application. Les invitations actives sont administrées, mais l’état des membres et les révocations de membership ne le sont pas dans l’UI.

## Axes de regroupement pour la prochaine étape (sans décision d’implémentation)

### A. Organiser l’information autour du cycle du voyage

- **Préparer** : synthèse du voyage, checklist, coffre-fort, lieux enregistrés et programme par journée.
- **Sur place** : « Aujourd’hui » avec programme, météo, navigation vers les lieux, état visité, journal et partage GPS.
- **Explorer** : une seule bibliothèque filtrable de lieux (visites, tables, sorties), avec action d’ajout au programme si droits suffisants.
- **Partager** : invitations/rôles et journal de souvenirs, tout en séparant nettement la gestion des personnes du partage de position live.

Ce regroupement évite d’imposer à l’utilisateur la distinction technique entre page de lecture et onglet Admin tout en conservant des actions adaptées au rôle.

### B. Remplacer la bifurcation « consulter / administrer » par des actions contextuelles

- Garder un point d’accès **Gérer le voyage** réservé à l’organisateur pour dates, thème, suppression et gestion d’accès.
- Présenter les commandes de contribution (ajouter/modifier un lieu, planifier, cocher checklist, ajouter un document ou souvenir) au plus près de leur objet et selon les permissions effectives.
- Construire un tableau des permissions produit à partir des politiques réelles : décider explicitement si traveler doit pouvoir gérer documents/journal comme la RLS l’autorise, ou restreindre le backend pour coller à l’interface. Ne pas laisser un écart implicite.

### C. Donner une entrée directe et cohérente aux fonctions clés

- Rendre **Programme**, **Budget**, **Checklist**, **Documents** et **Famille/Carte** trouvables sans passer par Admin ni connaître un CTA caché.
- Sur mobile, privilégier un petit nombre de destinations principales avec un accès secondaire clairement nommé (« Plus » ou un espace voyage), plutôt que des icônes isolées et des liens distribués dans les écrans.
- Éviter les destinations dupliquées : les écrans autonomes peuvent rester accessibles via liens profonds, mais les opérations quotidiennes devraient avoir un point d’entrée canonique.

### D. Unifier la planification sans perdre les capacités existantes

- Faire du programme une entité de première classe : jours du séjour, activités, horaires et ordre ; permettre d’ajouter un lieu depuis Explorer et de marquer l’activité faite depuis la vue du jour.
- Garder le journal comme flux chronologique de souvenirs, en y associant éventuellement le contexte du programme sans le confondre avec lui.
- Réutiliser les données de `day_schedule` et `places` ; cadrer comme évolution produit les données non présentes aujourd’hui (heure/ordre manipulable) au lieu de les présenter comme déjà disponibles.

### E. Clarifier l’accès et le partage

- Afficher le rôle et les droits effectifs au niveau du voyage ; fournir un répertoire membres et des contrôles de retrait/changement de rôle si ces actions doivent faire partie du produit.
- Distinguer visuellement invitation privée, journal partagé et position GPS ; présenter activation, précision, dernière mise à jour et persistance de la position avant demande d’autorisation GPS.
- Donner une explication cohérente lorsque budget ou documents sont volontairement privés aux proches.

### F. Rendre l’offline explicite et orienté tâche

- Signaler précisément quels éléments sont disponibles hors réseau et si le billet est bien sauvegardé localement.
- Proposer une vérification pré-départ « Prêt hors ligne » plutôt que laisser déduire l’état depuis le cache du navigateur.
- Expliquer les limites du GPS en arrière-plan, les quotas locaux, la nécessité de maintenir une session pour synchroniser les souvenirs, et les éléments qui ne sont pas cachés localement.

## Capacités à conserver lors de la refonte

La simplification ne doit pas faire disparaître : multi-voyages et rôles par voyage ; invitation par token/QR avec expiration/révocation ; CRUD de voyage et thèmes propres à chaque voyage ; lieux des trois catégories avec détails, liens, transport et photos ; planification par date et suivi « visité » ; checklist collaborative ; journal texte/multi-photos et brouillon/file offline ; positions GPS approximatives persistantes avec arrêt/effacement ; dépenses personnelles/partagées et remboursements ; coffre-fort à billets personnels aller/retour et documents additionnels avec copie hors ligne ; météo et PWA ; isolation des données par voyage et protections RLS.

