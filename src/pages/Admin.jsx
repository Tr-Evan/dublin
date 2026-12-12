import { useMemo, useState } from "react";
import { CalendarDays, Check, FileLock2, Images, ListChecks, LoaderCircle, LogIn, LogOut, Newspaper, Pencil, Plus, Settings2, ShieldCheck, Trash2, Wallet } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useAdminAuth } from "../auth/AdminAuth";
import { useLocationSharing } from "../auth/LocationSharing";
import LocationSharingControl from "../components/admin/LocationSharingControl";
import AdminTimeline from "../components/family/AdminTimeline";
import VaultManager from "../components/documents/VaultManager";
import CreateTripModal from "../components/trips/CreateTripModal";
import PlaceEditorForm from "../components/admin/PlaceEditorForm";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import PlaceCard from "../components/ui/PlaceCard";
import SectionHeading from "../components/ui/SectionHeading";
import Checklist from "./Checklist";
import usePlaces from "../hooks/usePlaces";
import useSchedule from "../hooks/useSchedule";
import { setActivityDate, setActivityVisited } from "../services/familyService";
import { deletePlace, deletePlaceImages, savePlace, uploadPlaceImages } from "../services/placeService";
import { deleteTrip as deleteTripRecord } from "../services/tripService";
import { hasSupabaseConfig } from "../services/supabaseClient";
import { useTrip } from "../contexts/TripContext";
import getErrorMessage from "../utils/getErrorMessage";

const placeKinds = [
  { key: "visite", label: "Visites" },
  { key: "food", label: "Food" },
  { key: "pub", label: "Pubs" },
];
const adminTabs = [
  { key: "places", label: "Lieux & sorties", icon: Images },
  { key: "family", label: "Journal Famille", icon: Newspaper },
  { key: "vault", label: "Coffre-fort", icon: FileLock2 },
  { key: "checklist", label: "Checklist", icon: ListChecks },
];
const adminTabStorageKey = (tripId) => `trip:${tripId}:admin-active-tab`;

function getInitialAdminTab(tripId, role) {
  if (role !== "admin") return "places";
  try {
    const savedTab = window.localStorage.getItem(adminTabStorageKey(tripId));
    return adminTabs.some((tab) => tab.key === savedTab) ? savedTab : "places";
  } catch (storageError) {
    console.error("Impossible de restaurer l'onglet d'administration.", storageError);
    return "places";
  }
}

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
    <form onSubmit={submit} className="glass-card mx-auto max-w-lg space-y-5 rounded-3xl p-6 sm:p-8">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-mint/[0.1] text-mint"><ShieldCheck size={21} /></div>
      <div><h2 className="text-xl font-semibold text-white">Connexion des administrateurs</h2><p className="mt-2 text-sm leading-6 text-slate-400">Utilisez votre compte Supabase pour administrer ce voyage.</p></div>
      <label className="block text-xs font-medium text-slate-300">Adresse e-mail<input className="mt-2 min-h-11 w-full rounded-xl border border-white/10 bg-ink/80 px-3 text-sm text-white outline-none focus:border-mint/40" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label className="block text-xs font-medium text-slate-300">Mot de passe<input className="mt-2 min-h-11 w-full rounded-xl border border-white/10 bg-ink/80 px-3 text-sm text-white outline-none focus:border-mint/40" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      {(error || authError) && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">{error || authError}</p>}
      <Button type="submit" icon={busy ? LoaderCircle : LogIn} disabled={busy}>{busy ? "Connexion…" : "Se connecter"}</Button>
    </form>
  );
}

function AdminWorkspace({ auth, tripContext }) {
  const locationSharing = useLocationSharing();
  const navigate = useNavigate();
  const [kind, setKind] = useState("visite");
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [editingTrip, setEditingTrip] = useState(false);
  const isAdmin = tripContext.role === "admin";
  const canEditPlaces = isAdmin || tripContext.role === "traveler";
  const [activeTab, setActiveTab] = useState(() => getInitialAdminTab(tripContext.tripId, tripContext.role));
  const visibleTabs = isAdmin ? adminTabs : adminTabs.filter(({ key }) => key === "places");
  const visibleActiveTab = visibleTabs.some(({ key }) => key === activeTab) ? activeTab : "places";
  const visits = usePlaces("visite");
  const food = usePlaces("food");
  const pubs = usePlaces("pub");
  const { schedule, error: scheduleError, refresh: refreshSchedule } = useSchedule();
  const dataByKind = { visite: visits, food, pub: pubs };
  const scheduleByPlace = useMemo(() => new Map(schedule.map((item) => [item.place_id, item])), [schedule]);
  const placeError = [visits.error, food.error, pubs.error].filter(Boolean).join(" ");
  const active = dataByKind[kind];

  function selectAdminTab(tabKey) {
    if (!isAdmin && tabKey !== "places") return;
    setActiveTab(tabKey);
    try {
      window.localStorage.setItem(adminTabStorageKey(tripContext.tripId), tabKey);
    } catch (storageError) {
      console.error("Impossible de mémoriser l'onglet d'administration.", storageError);
    }
  }

  async function save(values, images) {
    setError("");
    setNotice("");
    let uploadedPaths = [];
    let committed = false;
    try {
      if (images.length) uploadedPaths = await uploadPlaceImages(images, tripContext.tripId, auth.session.user.id);
      const previousPaths = values.imagePaths?.length ? values.imagePaths : values.imagePath ? [values.imagePath] : [];
      const imagePaths = images.length ? uploadedPaths : previousPaths;
      const place = {
        ...values,
        id: editing?.id ?? crypto.randomUUID(),
        imagePaths,
        imagePath: imagePaths[0] ?? null,
      };
      const saved = await savePlace(tripContext.tripId, auth.session.user.id, place, kind);
      committed = true;
      if (images.length && previousPaths.length) await deletePlaceImages(previousPaths);
      await active.refresh();
      setEditing(null);
      setAdding(false);
      setNotice(`« ${saved.name} » a bien été enregistré.`);
    } catch (saveError) {
      if (uploadedPaths.length && !committed) {
        try {
          await deletePlaceImages(uploadedPaths);
        } catch (cleanupError) {
          setError(`${getErrorMessage(saveError)} La photo importée n'a pas pu être nettoyée : ${getErrorMessage(cleanupError)}`);
          throw new Error(`${getErrorMessage(saveError)} (la photo importée n'a pas pu être nettoyée)`);
        }
      }
      setError(getErrorMessage(saveError));
      throw saveError;
    }
  }

  async function remove(place) {
    if (!window.confirm(`Supprimer « ${place.name} » et son éventuelle photo ?`)) return;
    setError("");
    let removeError = "";
    try {
      await deletePlace(tripContext.tripId, place);
      setNotice("L'adresse a été supprimée.");
    } catch (deleteError) {
      removeError = getErrorMessage(deleteError);
    } finally {
      await Promise.all([active.refresh(), refreshSchedule()]);
      if (removeError) setError(removeError);
    }
  }

  async function saveTripChanges(_tripId, values) {
    await tripContext.refresh();
    setEditingTrip(false);
    setNotice(`Les paramètres de « ${values.title} » ont été enregistrés.`);
  }

  async function removeTrip() {
    if (!window.confirm(`Supprimer « ${tripContext.trip.title} » et toutes les données du voyage ? Cette action est définitive.`)) return;
    setBusy("delete-trip");
    setError("");
    try {
      await deleteTripRecord(tripContext.tripId);
      navigate("/", { replace: true });
    } catch (deleteError) {
      setError(`Impossible de supprimer le voyage. ${getErrorMessage(deleteError)}`);
      setActiveTab("places");
    } finally {
      setBusy("");
    }
  }

  async function updateDate(placeId, visitDate) {
    setBusy(placeId);
    setError("");
    try {
      await setActivityDate(tripContext.tripId, placeId, visitDate, auth.session.user.id);
      await refreshSchedule();
    } catch (scheduleUpdateError) {
      setError(getErrorMessage(scheduleUpdateError));
    } finally {
      setBusy("");
    }
  }

  async function toggleVisited(activity) {
    setBusy(activity.place_id);
    setError("");
    try {
      await setActivityVisited(tripContext.tripId, activity.id, !activity.visited);
      await refreshSchedule();
    } catch (scheduleUpdateError) {
      setError(getErrorMessage(scheduleUpdateError));
    } finally {
      setBusy("");
    }
  }

  async function logOut() {
    setError("");
    try {
      if (locationSharing.sharing) {
        await locationSharing.disableSharing();
        if (locationSharing.error) setError(locationSharing.error);
      }
      await auth.signOut();
    } catch (signOutError) {
      setError(`Impossible de fermer la session : ${getErrorMessage(signOutError)}`);
    }
  }

  return (
    <div className="space-y-10">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div><Badge tone="mint" icon={ShieldCheck}>Session {isAdmin ? "administrateur" : "participant"} · {auth.session.user.email}</Badge><h1 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Le mode édition</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{isAdmin ? "Outils disponibles dans les onglets : lieux, journal, coffre-fort et checklist." : "Vous pouvez contribuer aux lieux et au programme de ce voyage."}</p></div>
        <div className="flex flex-wrap gap-2">
          <Link to={tripContext?.tripId ? `/trip/${tripContext.tripId}/budget` : "/"} className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-mint/20 bg-mint/[0.06] px-4 text-sm font-semibold text-mint transition hover:bg-mint/[0.12]"><Wallet size={17} />Budget partagé</Link>
          {isAdmin && <Button type="button" variant="secondary" icon={Settings2} disabled={Boolean(busy)} onClick={() => setEditingTrip(true)}>Modifier le voyage</Button>}
          {isAdmin && <Button type="button" variant="secondary" icon={Trash2} disabled={Boolean(busy)} onClick={() => void removeTrip()}>Supprimer</Button>}
          <Button variant="secondary" icon={LogOut} onClick={() => void logOut()}>Déconnexion</Button>
        </div>
      </section>

      <nav aria-label="Sections d'administration" className="grid grid-cols-2 gap-2 rounded-3xl border border-white/[0.07] bg-white/[0.025] p-2 lg:grid-cols-4" role="tablist">
        {visibleTabs.map(({ key, label, icon: Icon }) => <button key={key} id={`admin-tab-${key}`} type="button" role="tab" aria-selected={visibleActiveTab === key} aria-controls={`admin-panel-${key}`} onClick={() => selectAdminTab(key)} className={`flex min-h-12 items-center justify-center gap-2 rounded-2xl px-3 py-2 text-sm font-semibold transition ${visibleActiveTab === key ? "bg-mint/[0.12] text-mint shadow-glow" : "text-slate-400 hover:bg-white/[0.04] hover:text-white"}`}><Icon size={16} />{label}</button>)}
      </nav>

      {visibleActiveTab === "places" && <div id="admin-panel-places" role="tabpanel" aria-labelledby="admin-tab-places" className="space-y-8">
      {isAdmin && <LocationSharingControl />}
      <section className="glass-card rounded-3xl p-5 sm:p-6">
        <SectionHeading eyebrow="Carnet partagé" title="Adresses du voyage" description="Les modifications sont enregistrées dans Supabase et partagées avec les membres en temps réel." action={canEditPlaces ? <Button icon={Plus} disabled={Boolean(busy)} onClick={() => { setAdding(true); setEditing(null); }}>Ajouter</Button> : null} />
        <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Catégorie d'adresses">
          {placeKinds.map((item) => <button key={item.key} type="button" role="tab" aria-selected={kind === item.key} onClick={() => { setKind(item.key); setEditing(null); setAdding(false); }} className={`rounded-full border px-4 py-2 text-sm font-medium transition ${kind === item.key ? "border-mint/30 bg-mint/[0.1] text-mint" : "border-white/10 bg-white/[0.025] text-slate-400 hover:text-white"}`}>{item.label}<span className="ml-2 text-xs opacity-70">{dataByKind[item.key].places.length}</span></button>)}
        </div>

        {(placeError || scheduleError || error) && <p role="alert" className="mb-4 rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{placeError || scheduleError || error}</p>}
        {notice && <p role="status" className="mb-4 rounded-2xl border border-mint/20 bg-mint/[0.06] p-4 text-sm text-mint">{notice}</p>}

        {!active.loading && !active.places.length && <p className="glass-card mb-5 rounded-2xl p-5 text-sm text-muted">Aucune adresse dans cette catégorie pour le moment. Ajoutez-en une pour ce voyage.</p>}

        {canEditPlaces && (adding || editing) && <div className="mb-5"><PlaceEditorForm key={editing?.id ?? `${kind}-new`} place={editing} kind={kind} onSave={save} onCancel={() => { setEditing(null); setAdding(false); }} /></div>}
        {active.loading && <p className="py-6 text-sm text-muted">Chargement des adresses…</p>}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {active.places.map((place) => {
            const activity = scheduleByPlace.get(place.id);
            return (
              <div key={place.id} className="space-y-3">
                <PlaceCard place={place} />
                <div className="glass-card space-y-3 rounded-2xl p-3">
                  {canEditPlaces && <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="secondary" icon={Pencil} disabled={Boolean(busy)} onClick={() => { setEditing(place); setAdding(false); }}>Modifier</Button>
                    <Button type="button" variant="secondary" icon={Trash2} disabled={Boolean(busy)} onClick={() => void remove(place)}>Supprimer</Button>
                    <label className="flex min-h-11 flex-1 items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-3 text-xs text-slate-300">
                      <CalendarDays size={15} className="shrink-0 text-mint" />
                      <span className="whitespace-nowrap">Planifier</span>
                      <input
                        type="date"
                        min={tripContext.trip.startDate}
                        max={tripContext.trip.endDate}
                        value={activity?.visit_date ?? ""}
                        disabled={Boolean(busy)}
                        onChange={(event) => void updateDate(place.id, event.target.value)}
                        className="min-w-0 flex-1 bg-transparent text-xs text-white outline-none"
                        aria-label={`Planifier ${place.name}`}
                      />
                    </label>
                  </div>}
                  {canEditPlaces && activity && <Button
                    type="button"
                    variant="secondary"
                    icon={Check}
                    disabled={Boolean(busy)}
                    onClick={() => void toggleVisited(activity)}
                  >{activity.visited ? "Marquer comme non visité" : "Marquer comme visité"}</Button>}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      </div>}
      {visibleActiveTab === "family" && <div id="admin-panel-family" role="tabpanel" aria-labelledby="admin-tab-family" className="pb-24"><AdminTimeline /></div>}
      {visibleActiveTab === "vault" && <section id="admin-panel-vault" role="tabpanel" aria-labelledby="admin-tab-vault" className="glass-card rounded-3xl p-5 sm:p-6"><VaultManager /></section>}
      {visibleActiveTab === "checklist" && <section id="admin-panel-checklist" role="tabpanel" aria-labelledby="admin-tab-checklist" className="glass-card rounded-3xl p-5 sm:p-6"><Checklist /></section>}
      {isAdmin && editingTrip && <CreateTripModal
        trip={tripContext.trip}
        onClose={() => setEditingTrip(false)}
        onUpdated={saveTripChanges}
      />}
    </div>
  );
}

export default function Admin() {
  const tripContext = useTrip();
  const auth = useAdminAuth();

  if (!hasSupabaseConfig) return <div className="glass-card mx-auto max-w-xl rounded-3xl p-6"><h1 className="text-2xl font-semibold text-white">Configurez Supabase</h1><p className="mt-3 text-sm leading-6 text-slate-400">Créez un fichier .env à partir de .env.example, renseignez l'URL du projet et sa clé anon, puis exécutez supabase/schema.sql.</p></div>;
  if (auth.loading) return <div className="flex items-center justify-center gap-3 py-24 text-sm text-slate-300"><LoaderCircle size={19} className="animate-spin text-mint" />Vérification de la session…</div>;
  if (!auth.session) return <div className="space-y-5"><SectionHeading eyebrow="Espace équipe" title="Administration du voyage" description="Connexion requise pour gérer les lieux, les documents et le partage de position." /><SignInForm onSignIn={auth.signIn} authError={auth.error} /></div>;
  if (!tripContext) {
    return <div className="glass-card mx-auto max-w-xl space-y-3 rounded-3xl p-6"><h1 className="text-2xl font-semibold text-white">Choisissez un voyage</h1><p className="text-sm leading-6 text-slate-400">L’administration s’ouvre depuis un voyage auquel vous avez le rôle administrateur.</p><Link to="/" className="inline-flex min-h-10 items-center text-sm font-semibold text-mint hover:text-white">Voir mes voyages</Link></div>;
  }
  if (!["admin", "traveler"].includes(tripContext.role)) {
    return <DeniedSession auth={{ ...auth, error: "Seul un administrateur de ce voyage peut accéder à l’espace d’administration." }} />;
  }
  return <AdminWorkspace key={tripContext.tripId} auth={auth} tripContext={tripContext} />;
}

function DeniedSession({ auth }) {
  const [error, setError] = useState("");
  async function signOut() {
    setError("");
    try {
      await auth.signOut();
    } catch (signOutError) {
      setError(`Impossible de fermer la session : ${getErrorMessage(signOutError)}`);
    }
  }
  return <div className="glass-card mx-auto max-w-xl space-y-4 rounded-3xl p-6"><h1 className="text-2xl font-semibold text-white">Accès administrateur requis</h1><p className="text-sm leading-6 text-slate-400">{error || auth.error || `Le compte ${auth.session.user.email} n'est pas autorisé à modifier ce carnet.`}</p><Button variant="secondary" icon={LogOut} onClick={() => void signOut()}>Se déconnecter</Button></div>;
}
