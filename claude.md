# HeyHans — Guide Projet pour Claude Code

## Identité & Stack
- Application multi-voyages : **HeyHans** (« Votre concierge de voyage personnel »)[cite: 1].
- Stack : React, Vite, Tailwind CSS, Supabase (Auth, Postgres/RLS, Storage, Realtime), PWA (`vite-plugin-pwa`), Framer Motion[cite: 1, 2].
- Build & vérification : `npm run build` (pas de script `lint` ou `test` dédié dans `package.json`)[cite: 1, 2].

## Architecture & Sources de Vérité
- Routes & layout : `src/App.jsx`, `src/components/layout/Header.jsx`, `src/components/layout/Dock.jsx`, `CommandPalette.jsx`, `destinations.js`[cite: 1, 2].
- Contextes & auth : `src/contexts/TripContext.jsx`, `src/auth/AdminAuth.jsx`, `src/auth/LocationSharing.jsx`[cite: 1, 2].
- Pages & modules : `src/pages/` (`Dashboard.jsx`, `Home.jsx`, `Explore.jsx`, `Visites.jsx`, `Food.jsx`, `Pubs.jsx`, `Family.jsx`, `Budget.jsx`, `Checklist.jsx`, `Admin.jsx`, `JoinTrip.jsx`) et `src/components/` (`trips/`, `admin/`, `family/`, `documents/`, `weather/`, `ui/`)[cite: 1, 2].
- Services & hooks : `src/services/` (`tripService.js`, `tripMembersService.js`, `placeService.js`, `timelineService.js`, `budgetService.js`, `checklistService.js`, `documentService.js`, `locationService.js`, `realtimeService.js`, `weatherService.js`, `journalDraftService.js`, `familyService.js`, `supabaseClient.js`) et `src/hooks/`[cite: 1, 2].
- Base de données : `supabase/schema.sql` est le contrat actif (`supabase/legacy-migrations/` est uniquement historique : ne pas s'appuyer dessus comme source de vérité)[cite: 1, 2].

## Invariants à Préserver
- Multi-voyages strict : toute donnée métier et tout canal Realtime doit rester isolé par `trip_id`[cite: 1].
- Rôles par voyage : `admin` (organisateur), `traveler` (participant), `relative` (proche en lecture seule ; pas d'accès budget ni coffre-fort). Toujours vérifier le rôle sur le voyage actif (`tripId`)[cite: 1].
- Erreurs & sécurité : utiliser `src/utils/getErrorMessage.js` pour éviter d'afficher `[object Object]` ; ne jamais exposer de clé secrète côté client ; préserver les comportements offline/IndexedDB et les buckets privés/signés existants[cite: 1, 2].

## Règles de Travail & Optimisation Contexte
- Lire uniquement les fichiers pertinents pour la tâche en cours. Ne pas fouiller `node_modules/`, `dist/` ou `supabase/legacy-migrations/` sauf demande explicite.
- Respecter strictement le périmètre demandé à chaque étape (ne pas anticiper les étapes suivantes ni casser les routes existantes).
- Toujours lancer `npm run build` après modification de code et signaler tout écart éventuel.