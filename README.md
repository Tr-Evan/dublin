# HeyHans — Votre concierge de voyage personnel.

Planifiez vos itinéraires, partagez vos moments en direct avec vos proches, gérez votre budget à plusieurs et gardez tous vos billets à portée de main. Sans prise de tête.

HeyHans est une application multi-voyages React + Vite installable sur mobile. Retrouvez vos itinéraires, souvenirs partagés, budget, documents privés et météo de chaque destination dans un espace clair et rassurant. Chaque voyage possède son thème clair ou sombre et sa couleur d’accentuation, et ses données restent isolées par identifiant.

## 1. Dépendances et lancement

```powershell
npm install
npm run dev
```

Les dépendances sont déclarées dans `package.json`. Pour installer le projet :

```powershell
npm install
npm run build
```

Pour ne pas perdre de données hors ligne lors de la mise à jour, les identifiants de stockage déjà utilisés par les appareils (notamment les clés `triptogether-*` et les bases IndexedDB associées) restent inchangés. Les anciennes clés `dublin-*` sont lues par les routines de migration puis retirées uniquement après copie réussie. Ces identifiants techniques ne correspondent pas au nom affiché de l’application.

## 2. Créer le backend gratuit Supabase

1. Créez un projet Supabase sur le palier gratuit et notez son URL de projet et sa clé **publishable/anon**. L'offre dépend de ses quotas et de ses règles de disponibilité. Ne mettez jamais une clé `service_role` dans le navigateur, le dépôt ou les variables `VITE_*`.
2. Dans **SQL Editor**, exécutez [`supabase/schema.sql`](./supabase/schema.sql). C'est l'unique contrat SQL actif : il crée ou complète les tables, clés étrangères, index, triggers, politiques RLS, buckets privés et publication Realtime. Avant de l'appliquer à un projet existant, sauvegardez les données à conserver : le nettoyage révoque les accès anonymes et supprime des tables obsolètes, sans conversion automatique de leur contenu. Si une table canonique contient des lignes dans un format incompatible, le script s'arrête explicitement plutôt que d'attribuer ou convertir des données sans contexte. Le script remplace aussi les politiques de `storage.objects` afin d'empêcher une ancienne règle permissive d'exposer les buckets privés : utilisez un projet Supabase dédié à l'application, ou sauvegardez puis recréez les politiques nécessaires aux autres buckets du projet.
3. Créez le compte du premier administrateur dans **Authentication → Users** (ou inscrivez-vous via l'application). Le trigger SQL crée son profil. Connectez-vous, créez un voyage depuis le tableau de bord : le trigger ajoute automatiquement son créateur à `trip_members` avec le rôle `admin`. Les invitations `traveler` et `relative` sont ensuite gérées par les fonctions RPC sécurisées.
4. Configurez dans **Authentication → URL Configuration** l'URL de production comme **Site URL** et ses routes comme URL de redirection autorisées. Si l'inscription par e-mail est désactivée, créez/invitez d'abord les comptes dans **Authentication → Users** ; les personnes invitées pourront ensuite se connecter avec le lien `/join/:token`.
5. Créez un fichier local ignoré par Git :

   ```powershell
   Copy-Item .env.example .env
   ```

   Renseignez ces valeurs dans `.env` :

   ```dotenv
   VITE_SUPABASE_URL=https://VOTRE_PROJECT_ID.supabase.co
   VITE_SUPABASE_ANON_KEY=VOTRE_CLE_PUBLISHABLE_OU_ANON
   ```

6. Redémarrez `npm run dev`, créez un voyage depuis le tableau de bord et ouvrez-le. Les nouveaux voyages commencent en thème clair avec l’accent sauge `#4f7360`; chaque administrateur peut ensuite choisir un thème clair/sombre et une couleur d’accent propres au voyage. Les lieux se gèrent dans le voyage actif ; aucune liste préchargée n'est associée à une destination.

Les tables métier sont scellées par `trip_id` et protégées par RLS : les membres peuvent lire leur voyage, seuls `admin`/`traveler` peuvent écrire, et seuls les `admin` peuvent modifier ou supprimer le voyage et gérer ses membres. Les auteurs et payeurs doivent être le compte connecté. Le rôle `relative` est strictement en lecture seule : il peut consulter le voyage, le journal et les positions approximatives, mais pas les dépenses ni les documents privés. Les tables `journal_posts`, `expenses`, `locations`, `documents`, `places`, `day_schedule` et `departure_checklist` constituent le contrat utilisé par le frontend. Les anciennes migrations ont été déplacées dans [`supabase/legacy-migrations/`](./supabase/legacy-migrations/) à titre d'archive : ne les exécutez pas sur un nouveau projet. Les buckets `place-covers`, `journal-media` et `travel-documents` sont privés ; les chemins commencent par `<trip_id>/<user_id>/...`. Les photos sont fournies par URL signée et les documents ne sont jamais publiés publiquement. Les téléversements photo sont réencodés en JPEG pour retirer les métadonnées EXIF.

Les invitations sont des liens porteurs, valables 30 jours et révocables par un administrateur. Seul leur hash est conservé côté serveur ; le lien brut n'est affichable que juste après sa création sur l'appareil courant. Quand le compte est déjà membre du voyage, accepter une invitation ne modifie pas son rôle existant. Les proches se connectent avec un compte authentifié associé à une invitation : aucune consultation publique anonyme n'est ouverte.

## 3. Documents et mode hors ligne

`/trip/:tripId/documents` permet aux membres du voyage de consulter les documents, et l'ajout, le remplacement et la suppression sont réservés aux rôles administrateur/voyageur. Les emplacements aller/retour sont propres au compte connecté ; d'autres documents peuvent être ajoutés librement. Les images JPEG, PNG et WebP (15 Mo maximum à la sélection) sont compressées avant l'envoi. HEIC/HEIF n'est pas accepté ; sur iOS, choisissez « Le plus compatible » ou envoyez une capture d'écran JPEG. Les billets PDF doivent être importés sous forme de capture d'écran. Les documents résident dans le bucket privé `travel-documents` et aucun document de voyage n'est publié dans le journal.

Les billets importés dans les emplacements du compte sont automatiquement copiés dans IndexedDB sur l'appareil courant. Pour les documents déjà présents, utilisez **Enregistrer hors ligne / Télécharger** ou **Ouvrir** sur chaque appareil avant le départ. L'aperçu lit alors le blob local, sans dépendre du réseau ni du cache HTTP. La persistance dépend des quotas et règles d'éviction du navigateur : gardez également une copie des billets dans l'application de fichiers sécurisée de l'appareil.

La PWA précache l'interface et les tuiles cartographiques déjà consultées. Les images privées sont fournies par URL signée ; les documents restent disponibles hors ligne uniquement après leur enregistrement explicite dans le coffre-fort.

Les souvenirs du journal peuvent être rédigés hors ligne depuis le Carnet. Le texte et les images déjà compressées sont conservés dans IndexedDB sur l'appareil, puis envoyés automatiquement au retour du réseau, tant qu'une session valide (administrateur ou voyageur) est disponible.

## 4. Checklist et météo

La page `/trip/:tripId/checklist` est visible aux membres du voyage ; les rôles `admin` et `traveler` peuvent ajouter, cocher et supprimer des éléments. La liste est synchronisée en temps réel et filtrée par voyage.

La page `/trip/:tripId/budget` est consultable par les membres. Les rôles `admin` et `traveler` peuvent ajouter/supprimer des dépenses ; le compte courant est enregistré comme payeur. Le calcul répartit les dépenses partagées entre les voyageurs (`admin`/`traveler`) du voyage et enregistre les remboursements comme des transferts adressés à un membre précis.

Le tableau de bord géocode la destination du voyage actif et récupère la météo actuelle et les prévisions sur sept jours auprès d'Open-Meteo, sans clé API. La dernière réponse est conservée par destination dans le navigateur pour fournir un affichage de secours lorsque le réseau est indisponible.

## 5. Carnet & Proches : journal de bord et position en direct

Les routes `/trip/:tripId/family` (Journal de bord) et `/trip/:tripId/map` (Carte & Position en direct) sont réservées aux membres du voyage. Depuis le Journal de bord, les administrateurs et voyageurs peuvent publier un message daté avec plusieurs photos dans `journal_posts`. Les fichiers sont dans le bucket privé `journal-media` et les abonnements Realtime sont filtrés par `trip_id`.

La position est **désactivée par défaut**, et le navigateur ne demande le GPS qu'après le clic explicite sur **Activer mon partage**. Un administrateur ou co-voyageur connecté peut publier uniquement sa propre position dans `locations`; la clé unique est `(trip_id, user_id)`. Les positions approximatives sont visibles aux membres authentifiés du voyage, y compris les proches invités, et arrondies au millième de degré (environ 100 m). **Mettre en pause** conserve la dernière position ; **Effacer ma position** supprime sa ligne. Le badge indique **En direct** pendant moins de cinq minutes après la dernière mise à jour, puis affiche l'heure de la dernière position connue.

Le compositeur du journal conserve le texte du brouillon dans `sessionStorage` et les photos sélectionnées dans IndexedDB sur l'appareil, afin de les restaurer au retour du sélecteur photo mobile. Les images du journal acceptées sont JPEG, PNG et WebP, jusqu'à 25 Mo chacune avant compression ; HEIC/HEIF n'est pas annoncé comme pris en charge.

Le suivi fonctionne tant que l'application reste ouverte et que le système autorise la géolocalisation. iOS/Android peuvent interrompre un onglet placé en arrière-plan ; rouvrir la page du voyage permet de reprendre le partage. Les visites du programme ne sont affichées qu'après que vous leur avez attribué une date depuis Visites, Tables ou Sorties.

## 6. Déployer gratuitement sur Vercel

Importez le dépôt dans Vercel, puis définissez :

| Paramètre | Valeur |
| --- | --- |
| Commande de build | `npm run build` |
| Répertoire de sortie | `dist` |
| Variable | `VITE_SUPABASE_URL` |
| Variable | `VITE_SUPABASE_ANON_KEY` |

Redéployez après avoir ajouté ou changé une variable. La règle dans [`vercel.json`](./vercel.json) réécrit les routes React vers la page de l'application. Dans Supabase Authentication, ajoutez aussi l'URL de production à **Site URL** et **Redirect URLs**. La géolocalisation du navigateur requiert HTTPS (fourni sur Vercel).

## Navigation et rôles

Dans un voyage, un dock flottant mène à **Aperçu**, **Explorer**, **Carnet & Proches** et **Budget** (masqué pour les proches). Le menu **Plus** donne accès au coffre-fort, à la checklist, et pour l'organisateur aux invitations et aux paramètres. `Ctrl/Cmd + K`, ou le bouton de recherche de l'en-tête, saute vers une section ou un autre voyage. La liste des destinations est définie dans `src/components/layout/destinations.js`.

L'ajout et l'édition se font dans chaque rubrique, pour les rôles `admin` et `traveler` : adresses et programme dans Explorer, souvenirs dans le Journal de bord, documents dans le Coffre-fort, éléments dans la Checklist. Un voyageur supprime uniquement ses propres souvenirs et documents. `/trip/:tripId/admin` affiche les paramètres du voyage à l'organisateur et redirige un voyageur vers Explorer. `/admin` sert à la connexion.

Les zones photo permettent la sélection multiple ou le glisser-déposer. Les galeries ouvrent une lightbox navigable au clavier (Échap, flèches gauche/droite). Les routes de page sont chargées à la demande ; l'interface et les chunks générés sont précachés par le service worker.

## Structure du projet

```text
public/manifest.json
src/
  auth/            AdminAuth, LocationSharing
  components/
    admin/       formulaires de lieux, planification et géolocalisation
    checklist/   aperçu interactif de la checklist sur l'accueil
    documents/   coffre-fort privé et zones de dépôt
    family/      carte, timeline et formulaire de publication
    layout/      Header, Dock, CommandPalette, destinations
    places/      listes d'adresses, tiroir d'édition, programme
    ui/          primitives du design system (Button, Card, Modal…), galerie et lightbox
    weather/     widget météo et prévisions
  hooks/         lieux, programme, checklist, journal familial et météo
  pages/         Home, Visites, Food, Pubs, Checklist, Family, Admin
  services/      Supabase, lieux, programme, documents, checklist, journal, météo
supabase/schema.sql
```