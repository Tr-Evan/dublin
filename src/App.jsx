import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigationType, useParams } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import { AdminAuthProvider, useAdminAuth } from "./auth/AdminAuth";
import { LocationSharingProvider } from "./auth/LocationSharing";
import { useTrip } from "./contexts/TripContext";
import BackBar from "./components/layout/BackBar";
import Header from "./components/layout/Header";
import CommandPalette from "./components/layout/CommandPalette";
import Dock from "./components/layout/Dock";
import TripJournalTransition, { TripJournalProvider } from "./components/trips/TripJournalTransition";
import TripJournalStow, { TripJournalMemory } from "./components/trips/TripJournalStow";
import TripGenerationOverlay, { TripGenerationHold } from "./components/trips/TripGenerationOverlay";
import { useTripGenerationRun } from "./hooks/useTripPlanGeneration";
import { OfflineSyncProvider } from "./hooks/useOfflineSync";
import { TripContextProvider } from "./contexts/TripContext";
import Skeleton, { LoadingState } from "./components/ui/Skeleton";
import { ToastProvider } from "./components/ui/Toast";

const Admin = lazy(() => import("./pages/Admin"));
const Budget = lazy(() => import("./pages/Budget"));
const Checklist = lazy(() => import("./pages/Checklist"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Family = lazy(() => import("./pages/Family"));
const JoinTrip = lazy(() => import("./pages/JoinTrip"));
const Home = lazy(() => import("./pages/Home"));
const Explore = lazy(() => import("./pages/Explore"));
const ShareTrip = lazy(() => import("./components/trips/ShareTrip"));
const Visites = lazy(() => import("./pages/Visites"));
const Food = lazy(() => import("./pages/Food"));
const Pubs = lazy(() => import("./pages/Pubs"));
const DocumentVault = lazy(() => import("./components/documents/DocumentVault"));
const Account = lazy(() => import("./pages/Account"));

function RouteLoader() {
  return (
    <LoadingState label="Chargement du carnet…" className="space-y-4">
      <Skeleton className="h-10 w-56" />
      <Skeleton className="h-52 rounded-3xl" />
      <div className="grid gap-4 sm:grid-cols-2"><Skeleton className="h-32 rounded-3xl" /><Skeleton className="h-32 rounded-3xl" /></div>
    </LoadingState>
  );
}

function AdminProtectedRoute({ children }) {
  const auth = useAdminAuth();
  const { tripId, role } = useTrip();
  if (auth.loading) return <div className="flex items-center justify-center gap-3 py-24 text-sm text-slate-300"><LoaderCircle size={19} className="animate-spin text-mint" />Vérification de la session…</div>;
  if (!auth.session?.access_token || !["admin", "traveler"].includes(role)) return <Navigate to={`/trip/${tripId}`} replace />;
  return children;
}

/** Ordre des vues du carnet : Aperçu, Explorer, Carnet & Proches, Budget, puis les outils. */
const VIEW_RANKS = { "": 0, explorer: 1, visites: 1, food: 1, pubs: 1, family: 2, map: 2, share: 2, budget: 3, documents: 4, checklist: 4, admin: 4 };

function viewRank(pathname) {
  const [root, , view = ""] = pathname.split("/").slice(1);
  return root === "trip" ? VIEW_RANKS[view] ?? 0 : -1;
}

/** Sens de la page tournée : 1 vers l'avant, -1 vers l'arrière, 0 sur place. */
function useTurnDirection(pathname) {
  const [turn, setTurn] = useState({ pathname, direction: 0 });
  if (turn.pathname !== pathname) setTurn({ pathname, direction: Math.sign(viewRank(pathname) - viewRank(turn.pathname)) });
  return turn.direction;
}

function AppShell({ children }) {
  const location = useLocation();
  const direction = useTurnDirection(location.pathname);
  const navigationType = useNavigationType();
  const { session } = useAdminAuth();
  const tripContext = useTrip();
  const [paletteMode, setPaletteMode] = useState(null);
  const closePalette = useCallback(() => setPaletteMode(null), []);

  // Une nouvelle page s'ouvre en haut ; « retour » garde la position du navigateur.
  useLayoutEffect(() => {
    if (navigationType !== "POP") window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname]);

  useEffect(() => {
    setPaletteMode(null);
  }, [location.pathname]);

  useEffect(() => {
    if (!session) return undefined;
    function handleShortcut(event) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      // Ne pas recouvrir un formulaire ouvert dans un autre dialogue.
      setPaletteMode((current) => (current || document.querySelector('[role="dialog"]') ? null : "all"));
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [session]);

  return (
    <div className="min-h-screen overflow-x-clip bg-ink text-white">
      <Header />
      <main className="mx-auto max-w-7xl px-5 pb-10 pt-5 sm:px-8 sm:pt-10 md:px-10 md:pt-12">
        <div key={location.pathname}>
          <BackBar />
          <Suspense fallback={<RouteLoader />}>
            <div className="paper-enter" style={direction ? { "--turn-x": `${direction * 16}px`, "--turn-y": "0px" } : undefined}>{children}</div>
          </Suspense>
        </div>
      </main>
      {/* La landing des visiteurs (`/`) a son propre footer éditorial. */}
      {!(location.pathname === "/" && !session) && (
        <footer className={`text-center text-xs text-muted ${tripContext ? "pb-28 md:pb-32" : "pb-8"}`}>HeyHans · Votre concierge de voyage personnel</footer>
      )}
      {tripContext && <Dock />}
      {session && <CommandPalette mode={paletteMode} onClose={closePalette} />}
    </div>
  );
}

/** Proche (`relative`) : carnet de bord et carte en direct seulement ; toute autre adresse y ramène. */
function RelativeTripRoutes({ tripId }) {
  return (
    <AppShell>
      <Routes>
        <Route path="family" element={<Family />} />
        <Route path="map" element={<Family />} />
        <Route path="*" element={<Navigate to={`/trip/${tripId}/family`} replace />} />
      </Routes>
    </AppShell>
  );
}

function TripRoutes() {
  const { tripId } = useParams();
  const { role } = useTrip();
  const generationRun = useTripGenerationRun(tripId);
  if (role === "relative") return <RelativeTripRoutes tripId={tripId} />;
  // Création : la scène plein écran (`TripGenerationOverlay`) couvre la génération de toutes les
  // étapes ; la page du voyage n'est rendue qu'ensuite, avec des données fraîches.
  if (generationRun?.immersive && (generationRun.phase === "generating" || generationRun.phase === "ready")) {
    return <TripGenerationHold run={generationRun} />;
  }
  return (
    <AppShell>
      <Routes>
        <Route index element={<Home />} />
        <Route path="explorer" element={<Explore />} />
        <Route path="programme" element={<Navigate to={`/trip/${tripId}/explorer`} replace />} />
        <Route path="visites" element={<Visites />} />
        <Route path="food" element={<Food />} />
        <Route path="pubs" element={<Pubs />} />
        <Route path="family" element={<Family />} />
        <Route path="map" element={<Family />} />
        <Route path="share" element={<ShareTrip key={tripId} />} />
        <Route path="budget" element={<Budget />} />
        <Route path="documents" element={<DocumentVault />} />
        <Route path="checklist" element={<Checklist />} />
        <Route path="admin" element={<AdminProtectedRoute><Admin /></AdminProtectedRoute>} />
        <Route path="*" element={<Navigate to={`/trip/${tripId}`} replace />} />
      </Routes>
    </AppShell>
  );
}

/**
 * L'entrée dans un voyage depuis le hub est jouée par `TripJournalTransition` et la sortie vers le hub
 * par `TripJournalStow` (portails globaux), pas ici ; `TripJournalMemory` retient le voyage affiché.
 */
function TripRouteLayout() {
  return <TripContextProvider><TripJournalMemory /><TripRoutes /></TripContextProvider>;
}

function AppContent() {
  return (
    <Routes>
      <Route path="/" element={<AppShell><Dashboard /></AppShell>} />
      <Route path="/join/:token" element={<AppShell><JoinTrip /></AppShell>} />
      <Route path="/trip/:tripId/*" element={<TripRouteLayout />} />
      <Route path="/admin" element={<AppShell><Admin /></AppShell>} />
      <Route path="/account" element={<AppShell><Account /></AppShell>} />
      <Route path="/profile" element={<Navigate to="/account" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return <BrowserRouter><AdminAuthProvider><OfflineSyncProvider><LocationSharingProvider><ToastProvider><TripJournalProvider><AppContent /><TripJournalTransition /><TripJournalStow /><TripGenerationOverlay /></TripJournalProvider></ToastProvider></LocationSharingProvider></OfflineSyncProvider></AdminAuthProvider></BrowserRouter>;
}
