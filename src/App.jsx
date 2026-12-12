import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useState } from "react";
import { motion } from "framer-motion";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigationType, useParams } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import { AdminAuthProvider, useAdminAuth } from "./auth/AdminAuth";
import { LocationSharingProvider } from "./auth/LocationSharing";
import { useTrip } from "./contexts/TripContext";
import BackBar from "./components/layout/BackBar";
import Header from "./components/layout/Header";
import CommandPalette from "./components/layout/CommandPalette";
import Dock from "./components/layout/Dock";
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

function AppShell({ children }) {
  const location = useLocation();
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
    <div className="min-h-screen bg-ink text-white">
      <Header onOpenPalette={setPaletteMode} />
      <main className="mx-auto max-w-7xl px-5 pb-10 pt-8 sm:px-8 sm:pt-10 md:px-10 md:pt-12">
        <motion.div key={location.pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16, ease: "easeOut" }}>
          <BackBar />
          <Suspense fallback={<RouteLoader />}>{children}</Suspense>
        </motion.div>
      </main>
      {/* La landing des visiteurs (`/`) a son propre footer éditorial. */}
      {!(location.pathname === "/" && !session) && (
        <footer className={`text-center text-xs text-muted ${tripContext ? "pb-28 md:pb-32" : "pb-8"}`}>HeyHans · Votre concierge de voyage personnel</footer>
      )}
      {tripContext && <Dock onSwitchTrip={() => setPaletteMode("trips")} />}
      {session && <CommandPalette mode={paletteMode} onClose={closePalette} />}
    </div>
  );
}

function TripRoutes() {
  const { tripId } = useParams();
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

function TripRouteLayout() {
  return <TripContextProvider><TripRoutes /></TripContextProvider>;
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
  return <BrowserRouter><AdminAuthProvider><OfflineSyncProvider><LocationSharingProvider><ToastProvider><AppContent /></ToastProvider></LocationSharingProvider></OfflineSyncProvider></AdminAuthProvider></BrowserRouter>;
}
