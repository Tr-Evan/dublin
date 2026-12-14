import { BookHeart, Radio } from "lucide-react";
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
  { key: "journal", path: "family", icon: BookHeart, title: "Journal de bord", relativeTitle: "Carnet de bord", relativeHint: "Récits et photos publiés" },
  { key: "map", path: "map", icon: Radio, title: "Position en direct", relativeTitle: "Carte en direct", relativeHint: "Où sont les voyageurs" },
];

// `/family` ouvre le journal, `/map` la position : chaque sous-espace garde son adresse.
export default function Family() {
  const { trip, tripId, role } = useTrip();
  const { pathname } = useLocation();
  const { tracking, sharingTripId } = useLocationSharing();
  const space = pathname.replace(/\/+$/, "").endsWith("/map") ? "map" : "journal";
  const sharingHere = tracking && sharingTripId === tripId;
  // Proche : vue épurée centrée sur le carnet et la carte, sans outils de voyageur.
  const relative = role === "relative";

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <PageHeader
        eyebrow={trip.title}
        icon={BookHeart}
        title={relative ? "Suivre le voyage" : "Carnet & Proches"}
        description={relative ? `Les récits, les photos et la position des voyageurs à ${trip.destination}, au fil du séjour.` : undefined}
      >
        <nav aria-label="Sous-espaces du carnet" className="mt-6 grid gap-3 sm:grid-cols-2">
          {spaces.map(({ key, path, icon: Icon, title, relativeTitle, relativeHint }) => {
            const active = key === space;
            const hint = relative ? relativeHint : key === "map" && sharingHere ? "Vous partagez votre position" : "";
            return (
              <Link key={key} to={`/trip/${tripId}/${path}`} replace aria-current={active ? "page" : undefined} className={cn("flex items-center gap-3 rounded-3xl border p-4 transition", active ? "border-primary bg-elevated shadow-soft" : "border-line bg-ink/40 hover:border-line-strong hover:bg-elevated")}>
                <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl", active ? "bg-primary text-primary-foreground" : "bg-primary-soft text-primary")}><Icon size={19} aria-hidden="true" /></span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-fg">{relative ? relativeTitle : title}</span>
                  {hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}
                </span>
              </Link>
            );
          })}
        </nav>
      </PageHeader>

      {!supabase && <Alert tone="warning">Le carnet est momentanément indisponible. Réessayez un peu plus tard.</Alert>}

      {space === "journal" ? <Journal /> : (
        <section aria-label="Carte & Position en direct" className="space-y-6">
          {!relative && <LocationSharingControl />}
          <FamilyMap />
        </section>
      )}
    </div>
  );
}
