import { lazy, Suspense } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import { AdminAuthProvider, useAdminAuth } from "./auth/AdminAuth";
import { LocationSharingProvider } from "./auth/LocationSharing";
import { useTrip } from "./contexts/TripContext";
import Header from "./components/layout/Header";
import BottomNavigation from "./components/layout/BottomNavigation";
import { OfflineSyncProvider } from "./hooks/useOfflineSync";
import { TripContextProvider } from "./contexts/TripContext";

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

function RouteLoader() {
  return <div className="flex min-h-[50vh] items-center justify-center gap-3 text-sm text-slate-300" role="status"><LoaderCircle size={20} className="animate-spin text-mint" />Chargement du carnet…</div>;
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
  return (
    <div className="min-h-screen bg-ink text-white">
      <Header />
      <BottomNavigation />
      <main className="mx-auto max-w-7xl px-5 pb-28 pt-8 sm:px-8 sm:pt-10 md:px-10 md:pb-12 md:pt-12">
        <AnimatePresence mode="wait">
          <motion.div key={location.pathname} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.22 }}>
            <Suspense fallback={<RouteLoader />}>{children}</Suspense>
          </motion.div>
        </AnimatePresence>
      </main>
      <footer className="pb-24 text-center text-xs text-muted md:pb-8">HeyHans · Votre concierge de voyage personnel</footer>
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
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return <BrowserRouter><AdminAuthProvider><OfflineSyncProvider><LocationSharingProvider><AppContent /></LocationSharingProvider></OfflineSyncProvider></AdminAuthProvider></BrowserRouter>;
}
