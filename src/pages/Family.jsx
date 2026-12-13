import { BookHeart, Eye, LockKeyhole, Radio } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import LocationSharingControl from "../components/admin/LocationSharingControl";
import FamilyMap from "../components/family/FamilyMap";
import Journal from "../components/family/Journal";
import Alert from "../components/ui/Alert";
import PageHeader from "../components/ui/PageHeader";
import cn from "../components/ui/cn";
import { useLocationSharing } from "../auth/LocationSharing";
import { useTrip } from "../contexts/TripContext";
import { supabase } from "../services/supabaseClient";

const spaces = [
  { key: "journal", path: "family", icon: BookHeart, title: "Journal de bord", description: "Récits et photos, jour après jour" },
  { key: "map", path: "map", icon: Radio, title: "Carte & Position en direct", description: "Où sont les voyageurs en ce moment" },
];

// `/family` ouvre le journal, `/map` la position : chaque sous-espace garde son adresse.
export default function Family() {
  const { trip, tripId, role } = useTrip();
  const { pathname } = useLocation();
  const { tracking, sharingTripId } = useLocationSharing();
  const space = pathname.replace(/\/+$/, "").endsWith("/map") ? "map" : "journal";
  const sharingHere = tracking && sharingTripId === tripId;

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <PageHeader eyebrow={trip.title} icon={BookHeart} title="Carnet partagé & Proches" description={`Ce que ${trip.destination} vous raconte, et où en sont les voyageurs.`}>
        <nav aria-label="Sous-espaces du carnet" className="mt-6 grid gap-3 sm:grid-cols-2">
          {spaces.map(({ key, path, icon: Icon, title, description }) => {
            const active = key === space;
            return (
              <Link key={key} to={`/trip/${tripId}/${path}`} replace aria-current={active ? "page" : undefined} className={cn("flex items-center gap-3 rounded-3xl border p-4 transition", active ? "border-primary bg-elevated shadow-soft" : "border-line bg-ink/40 hover:border-line-strong hover:bg-elevated")}>
                <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl", active ? "bg-primary text-primary-foreground" : "bg-primary-soft text-primary")}><Icon size={19} aria-hidden="true" /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-fg">{title}</span>
                  <span className="mt-0.5 block text-xs text-muted">{key === "map" && sharingHere ? "Vous partagez votre position" : description}</span>
                </span>
              </Link>
            );
          })}
        </nav>
      </PageHeader>

      {!supabase && <Alert tone="warning">Le carnet est momentanément indisponible. Réessayez un peu plus tard.</Alert>}

      {space === "journal" ? <Journal /> : (
        <section aria-label="Carte & Position en direct" className="space-y-6">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight text-fg">Carte & Position en direct</h2>
            <p className="mt-2 text-sm text-muted">Le partage est désactivé par défaut : chaque voyageur choisit de l'activer.</p>
          </div>
          <Alert icon={LockKeyhole}>
            <strong className="font-semibold text-fg">Confidentialité.</strong> Les positions sont arrondies à environ 100 m et visibles uniquement par les membres du voyage, proches invités compris. « En direct » signifie une mise à jour de moins de 5 minutes ; au-delà, c'est la dernière position connue.
          </Alert>
          {role === "relative" && <Alert icon={Eye}>Vous suivez le voyage en tant que proche : votre position n'est jamais demandée ni partagée.</Alert>}
          <LocationSharingControl />
          <FamilyMap />
        </section>
      )}
    </div>
  );
}
