import { useState } from "react";
import { BedDouble, BookHeart, ChevronRight, Compass, FileLock2, ListChecks, LoaderCircle, LogIn, LogOut, Pencil, QrCode, Trash2, UserRound, Users, Wallet } from "lucide-react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAdminAuth } from "../auth/AdminAuth";
import CreateTripModal from "../components/trips/CreateTripModal";
import TripPlanStatus from "../components/trips/TripPlanGenerator";
import Alert from "../components/ui/Alert";
import AuthLayout from "../components/ui/AuthLayout";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import { Input } from "../components/ui/Field";
import SectionHeading from "../components/ui/SectionHeading";
import { useToast } from "../components/ui/Toast";
import { useTrip } from "../contexts/TripContext";
import useSignOut from "../hooks/useSignOut";
import { hasSupabaseConfig } from "../services/supabaseClient";
import { deleteTrip as deleteTripRecord } from "../services/tripService";
import getErrorMessage from "../utils/getErrorMessage";

/*
 * Route `/trip/:tripId/admin` : paramètres du voyage (organisateur).
 * L'ajout et l'édition de contenu vivent dans chaque module (Explorer, Carnet, Coffre-fort, Checklist).
 * Route `/admin` : connexion au compte.
 */

const signInHighlights = [
  { icon: BookHeart, title: "Carnet & Proches", text: "Récits, photos et position en direct." },
  { icon: Wallet, title: "Budget partagé", text: "Qui doit quoi, sans tableur." },
  { icon: FileLock2, title: "Billets hors ligne", text: "Disponibles même en mode avion." },
];

function SignInForm({ onSignIn, authError }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSignIn(email, password);
    } catch (signInError) {
      setError(getErrorMessage(signInError));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthLayout eyebrow="HeyHans" title="Vos voyages vous attendent" description="Votre concierge de voyage personnel : programme, carnet, budget et billets au même endroit." highlights={signInHighlights}>
      <form onSubmit={submit} className="space-y-4">
        <h2 className="text-xl font-semibold text-fg">Connexion à votre compte</h2>
        <Input label="Adresse e-mail" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
        <Input label="Mot de passe" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        {(error || authError) && <Alert tone="error">{error || authError}</Alert>}
        <Button type="submit" className="w-full" icon={LogIn} loading={busy}>{busy ? "Connexion…" : "Se connecter"}</Button>
      </form>
    </AuthLayout>
  );
}

function Account() {
  const { session } = useAdminAuth();
  const signOut = useSignOut();
  const [error, setError] = useState("");

  async function logOut() {
    setError("");
    try {
      await signOut();
    } catch (signOutError) {
      setError(`Impossible de fermer la session : ${getErrorMessage(signOutError)}`);
    }
  }

  return (
    <Card padding="lg" className="space-y-4">
      <div><h2 className="text-lg font-semibold text-fg">Votre compte</h2><p className="mt-1 break-all text-sm text-muted">Connecté avec {session.user.email}</p></div>
      {error && <p role="alert" className="text-sm text-rose-200">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button as={Link} to="/account" icon={UserRound} iconPosition="start">Gérer mon compte</Button>
        <Button type="button" variant="secondary" icon={LogOut} onClick={() => void logOut()}>Se déconnecter</Button>
      </div>
    </Card>
  );
}

function ShortcutLink({ to, icon: Icon, title, description }) {
  return (
    <Card as={Link} to={to} interactive padding="none" className="flex items-center gap-3 p-4">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary"><Icon size={19} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-fg">{title}</span><span className="mt-0.5 block text-xs text-muted">{description}</span></span>
      <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted" />
    </Card>
  );
}

function TripSettings({ tripContext }) {
  const { trip, tripId, refresh } = tripContext;
  const navigate = useNavigate();
  const { toast } = useToast();
  // `false` ou l'index de l'étape du formulaire à ouvrir (0 : destination, 1 : hébergement).
  const [editingTrip, setEditingTrip] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function saveTripChanges(_tripId, values) {
    // `refresh` recharge le voyage et remonte la page : la confirmation passe par un toast.
    await refresh();
    toast(`Les paramètres de « ${values.title} » ont été enregistrés.`, { tone: "success" });
  }

  async function removeTrip() {
    if (!window.confirm(`Supprimer « ${trip.title} » et toutes les données du voyage ? Cette action est définitive.`)) return;
    setDeleting(true);
    setError("");
    try {
      await deleteTripRecord(tripId);
      navigate("/", { replace: true });
    } catch (deleteError) {
      setError(`Impossible de supprimer le voyage. ${getErrorMessage(deleteError)}`);
      setDeleting(false);
    }
  }

  const base = `/trip/${tripId}`;

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <SectionHeading eyebrow="Organisateur" title="Paramètres du voyage" description={`Réglages de « ${trip.title} ». Seul l'organisateur y a accès.`} />

      <TripPlanStatus />

      <div className="grid gap-4 md:grid-cols-2">
        <Card padding="lg" className="space-y-4">
          <div><h2 className="text-lg font-semibold text-fg">Informations et apparence</h2><p className="mt-1 text-sm leading-6 text-muted">Destination, dates, hébergement, voyageurs, mobilité, couleur et thème.</p></div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" icon={Pencil} disabled={deleting} onClick={() => setEditingTrip(0)}>Modifier le voyage</Button>
            <Button type="button" variant="secondary" icon={BedDouble} disabled={deleting} onClick={() => setEditingTrip(1)}>{trip.hasAccommodation ? "Hébergement" : "Ajouter l'hébergement"}</Button>
          </div>
        </Card>
        <Account />
      </div>

      <section aria-labelledby="content-title">
        <h2 id="content-title" className="text-lg font-semibold text-fg">Gérer le contenu</h2>
        <p className="mb-4 mt-1 text-sm text-muted">Chaque ajout se fait désormais directement dans sa rubrique.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <ShortcutLink to={`${base}/explorer`} icon={Compass} title="Explorer & Programme" description="Adresses et planning" />
          <ShortcutLink to={`${base}/family`} icon={Users} title="Carnet & Proches" description="Journal de bord et position en direct" />
          <ShortcutLink to={`${base}/documents`} icon={FileLock2} title="Coffre-fort" description="Billets et réservations" />
          <ShortcutLink to={`${base}/checklist`} icon={ListChecks} title="Checklist" description="Avant le départ" />
          <ShortcutLink to={`${base}/share`} icon={QrCode} title="Invitations & QR codes" description="Voyageurs et proches" />
        </div>
      </section>

      <Card padding="lg" className="space-y-4">
        <div><h2 className="text-lg font-semibold text-fg">Supprimer le voyage</h2><p className="mt-1 text-sm leading-6 text-muted">Efface définitivement le voyage, ses photos et ses documents pour tous les membres.</p></div>
        {error && <p role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{error}</p>}
        <Button type="button" variant="danger" icon={Trash2} loading={deleting} onClick={() => void removeTrip()}>{deleting ? "Suppression…" : "Supprimer le voyage"}</Button>
      </Card>

      {editingTrip !== false && <CreateTripModal trip={trip} initialStep={editingTrip} onClose={() => setEditingTrip(false)} onUpdated={saveTripChanges} />}
    </div>
  );
}

export default function Admin() {
  const tripContext = useTrip();
  const auth = useAdminAuth();

  if (!hasSupabaseConfig) return <Card padding="lg" className="mx-auto max-w-xl"><h1 className="text-2xl font-semibold text-fg">Configurez Supabase</h1><p className="mt-3 text-sm leading-6 text-muted">Créez un fichier .env à partir de .env.example, renseignez l'URL du projet et sa clé anon, puis exécutez supabase/schema.sql.</p></Card>;
  if (auth.loading) return <div className="flex items-center justify-center gap-3 py-24 text-sm text-slate-300"><LoaderCircle size={19} className="animate-spin text-mint" />Vérification de la session…</div>;
  if (!auth.session) return <SignInForm onSignIn={auth.signIn} authError={auth.error} />;
  if (!tripContext) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <Card padding="lg" className="space-y-3"><h1 className="text-2xl font-semibold text-fg">Vous êtes connecté</h1><p className="text-sm leading-6 text-muted">Les paramètres d'un voyage s'ouvrent depuis ce voyage.</p><Button as={Link} to="/">Voir mes voyages</Button></Card>
        <Account />
      </div>
    );
  }
  // Ancien lien de l'espace d'édition : les voyageurs sont envoyés là où l'édition se fait désormais.
  if (tripContext.role !== "admin") return <Navigate to={`/trip/${tripContext.tripId}/explorer`} replace />;
  return <TripSettings key={tripContext.tripId} tripContext={tripContext} />;
}
