import { ArrowLeft, ChevronRight } from "lucide-react";
import { Link, matchPath, useLocation, useNavigate } from "react-router-dom";
import { useTrip } from "../../contexts/TripContext";
import cn from "../ui/cn";
import { RELATIVE_PATHS, getTripDestinations } from "./destinations";

const SUB_COLLECTIONS = ["visites", "food", "pubs"];

/**
 * Parent logique de l'écran courant et fil d'Ariane.
 * `null` sur les accueils (`/` et aperçu du voyage), qui n'affichent pas de barre.
 */
function resolveTrail(pathname, tripContext) {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return null;
  const home = { to: "/", label: "Mes voyages" };

  if (path === "/account") return { parent: home, trail: [home, { label: "Mon compte" }] };
  if (path === "/admin") return { parent: home, trail: [home, { label: "Compte et connexion" }] };
  if (matchPath("/join/:token", path)) return { parent: home, trail: [home, { label: "Rejoindre un voyage" }] };

  const match = matchPath("/trip/:tripId/*", path) ?? matchPath("/trip/:tripId", path);
  if (!match) return { parent: home, trail: [home] };
  const { tripId } = match.params;
  const base = `/trip/${tripId}`;
  const tripCrumb = { to: base, label: tripContext?.trip?.title || "Voyage" };
  const section = (match.params["*"] ?? "").split("/")[0];
  // Accueil du voyage : le Header porte déjà le retour vers « Mes voyages ».
  if (!section) return null;
  // Proche : carnet et carte sont ses deux accueils (le dock passe de l'un à l'autre).
  if (tripContext?.role === "relative" && RELATIVE_PATHS.includes(section)) return null;

  const destinations = getTripDestinations(tripId, tripContext?.role);
  const current = destinations.find((destination) => destination.path === section);
  const sectionLabel = current?.title ?? current?.label ?? "Section";
  if (SUB_COLLECTIONS.includes(section)) {
    const explorer = { to: `${base}/explorer`, label: "Explorer" };
    return { parent: explorer, trail: [tripCrumb, explorer, { label: sectionLabel }] };
  }
  return {
    parent: { to: base, label: "Aperçu du voyage" },
    trail: [tripCrumb, { label: sectionLabel }],
    // Onglet du dock : sur téléphone, le dock suffit et la barre repousserait le contenu.
    inDock: current?.group === "dock",
  };
}

/**
 * Barre « Retour » commune à tous les écrans (sauf les accueils) :
 * revient à la page précédente de l'application si elle existe (history.back),
 * sinon au parent logique (voyage, puis liste des voyages) — utile après un lien direct ou un rechargement.
 */
export default function BackBar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const tripContext = useTrip();
  const resolved = resolveTrail(pathname, tripContext);
  if (!resolved) return null;
  const { parent, trail, inDock } = resolved;

  function goBack() {
    // React Router numérote les entrées de son historique : idx > 0 = page précédente dans l'application.
    const index = window.history.state?.idx;
    if (typeof index === "number" && index > 0) navigate(-1);
    else navigate(parent.to, { replace: true });
  }

  return (
    <div className={cn("mb-4 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 sm:mb-6", inDock ? "hidden sm:flex" : "flex")}>
      <button
        type="button"
        onClick={goBack}
        title={`Retour (${parent.label})`}
        className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-line bg-elevated px-3 text-sm font-semibold text-fg transition hover:border-line-strong hover:bg-surface focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        Retour
      </button>
      <nav aria-label="Fil d'Ariane" className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-1 overflow-hidden text-xs text-muted">
          {trail.map((crumb, index) => {
            const last = index === trail.length - 1;
            return (
              <li key={`${crumb.label}-${index}`} className={`flex min-w-0 items-center gap-1 ${last ? "" : "hidden sm:flex"}`}>
                {index > 0 && <ChevronRight size={13} aria-hidden="true" className="hidden shrink-0 sm:block" />}
                {crumb.to && !last
                  ? <Link to={crumb.to} className="truncate rounded font-medium hover:text-primary">{crumb.label}</Link>
                  : <span aria-current={last ? "page" : undefined} className="truncate font-semibold text-fg">{crumb.label}</span>}
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}
