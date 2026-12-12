import { useState } from "react";
import { BedDouble, BookHeart, ChevronRight, Compass, FileLock2, ListChecks, LoaderCircle, LogIn, LogOut, Pencil, QrCode, Trash2, UserPlus, UserRound, Users, Wallet } from "lucide-react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useAdminAuth } from "../auth/AdminAuth";
import VerifyEmailNotice from "../components/auth/VerifyEmailNotice";
import CreateTripModal from "../components/trips/CreateTripModal";
import TripPlanStatus from "../components/trips/TripPlanGenerator";
import Alert from "../components/ui/Alert";
import AuthLayout from "../components/ui/AuthLayout";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import { Input } from "../components/ui/Field";
import SectionHeading from "../components/ui/SectionHeading";
import Tabs from "../components/ui/Tabs";
import { useToast } from "../components/ui/Toast";
import { useTrip } from "../contexts/TripContext";
import useSignOut from "../hooks/useSignOut";
import { hasSupabaseConfig, supabase } from "../services/supabaseClient";
import { deleteTrip as deleteTripRecord } from "../services/tripService";
import getAuthErrorMessage, { EMAIL_TAKEN_MESSAGE, MIN_PASSWORD_LENGTH, isEmailNotConfirmed } from "../utils/getAuthErrorMessage";
import getErrorMessage from "../utils/getErrorMessage";

/*
 * Route `/trip/:tripId/admin` : paramètres du voyage (organisateur).
 * L'ajout et l'édition de contenu vivent dans chaque module (Explorer, Carnet, Coffre-fort, Checklist).
 * Route `/admin` : connexion ou création de compte (`?mode=signup`).
 */

const signInHighlights = [
  { icon: BookHeart, title: "Carnet & Proches", text: "Récits, photos et position en direct." },
  { icon: Wallet, title: "Budget partagé", text: "Qui doit quoi, sans tableur." },
  { icon: FileLock2, title: "Billets hors ligne", text: "Disponibles même en mode avion." },
];

function AuthForm({ mode, onModeChange, onSignIn, authError }) {
  const signingUp = mode === "signup";
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // `null` ou { justSignedUp } : attente de la confirmation de l'adresse.
  const [verification, setVerification] = useState(null);
  const redirectTo = `${window.location.origin}/`;

  function changeMode(next) {
    setError("");
    setVerification(null);
    onModeChange(next);
  }

  async function signUp() {
    const name = displayName.replace(/\s+/g, " ").trim();
    if (!name) throw new Error("Indiquez le nom à afficher.");
    if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`);
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { display_name: name }, emailRedirectTo: redirectTo },
    });
    if (signUpError) throw signUpError;
    // Avec « Confirm email », Supabase masque un compte existant : succès sans aucune identité.
    if (data.user?.identities?.length === 0) throw new Error(EMAIL_TAKEN_MESSAGE);
    if (!data.session) setVerification({ justSignedUp: true });
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (signingUp) await signUp();
      else await onSignIn(email, password);
    } catch (submitError) {
      if (isEmailNotConfirmed(submitError)) setVerification({ justSignedUp: false });
      else setError(getAuthErrorMessage(submitError));
    } finally {
      setBusy(false);
    }
  }

  const shownError = error || (!signingUp && authError ? getAuthErrorMessage(authError) : "");

  return (
    <AuthLayout eyebrow="HeyHans" title="Vos voyages vous attendent" description="Votre concierge de voyage personnel : programme, carnet, budget et billets au même endroit." highlights={signInHighlights}>
      {verification ? (
        <VerifyEmailNotice email={email.trim()} redirectTo={redirectTo} justSignedUp={verification.justSignedUp} onBack={() => changeMode("signin")} />
      ) : (
        <>
          <Tabs label="Mode d’authentification" value={mode} onChange={changeMode} items={[{ value: "signin", label: "Connexion" }, { value: "signup", label: "Créer un compte" }]} />
          <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
            <h2 className="text-xl font-semibold text-fg">{signingUp ? "Créez votre compte" : "Connexion à votre compte"}</h2>
            {signingUp && <Input label="Nom affiché" autoComplete="nickname" maxLength={80} required value={displayName} onChange={(event) => setDisplayName(event.target.value)} />}
            <Input label="Adresse e-mail" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
            <Input label={signingUp ? `Mot de passe (${MIN_PASSWORD_LENGTH} caractères minimum)` : "Mot de passe"} type="password" autoComplete={signingUp ? "new-password" : "current-password"} required value={password} onChange={(event) => setPassword(event.target.value)} />
            {shownError && <Alert tone="error">{shownError}</Alert>}
            <Button type="submit" className="w-full" icon={signingUp ? UserPlus : LogIn} loading={busy}>{busy ? "Veuillez patienter…" : signingUp ? "Créer mon compte" : "Se connecter"}</Button>
          </form>
        </>
      )}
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
  const [searchParams, setSearchParams] = useSearchParams();
  const mode = searchParams.get("mode") === "signup" ? "signup" : "signin";

  if (!hasSupabaseConfig) return <Card padding="lg" className="mx-auto max-w-xl"><h1 className="text-2xl font-semibold text-fg">Configurez Supabase</h1><p className="mt-3 text-sm leading-6 text-muted">Créez un fichier .env à partir de .env.example, renseignez l'URL du projet et sa clé anon, puis exécutez supabase/schema.sql.</p></Card>;
  if (auth.loading) return <div className="flex items-center justify-center gap-3 py-24 text-sm text-slate-300"><LoaderCircle size={19} className="animate-spin text-mint" />Vérification de la session…</div>;
  if (!auth.session) return <AuthForm mode={mode} onModeChange={(next) => setSearchParams(next === "signup" ? { mode: next } : {}, { replace: true })} onSignIn={auth.signIn} authError={auth.error} />;
  // Inscription sans confirmation d'e-mail : la session est ouverte, direction les voyages.
  if (mode === "signup" && !tripContext) return <Navigate to="/" replace />;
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
