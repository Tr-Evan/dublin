import { BedDouble, Compass, MapPin, Martini, Sparkles, Utensils } from "lucide-react";
import { Link } from "react-router-dom";
import { buildRecommendationContext } from "../../../utils/recommendationContext";
import Badge from "../../ui/Badge";
import { GeneratePlacesButton } from "../../trips/TripPlanGenerator";
import BentoTile from "./BentoTile";

const categories = [
  { kind: "food", label: "Bonnes tables", icon: Utensils },
  { kind: "visite", label: "À visiter", icon: Compass },
  { kind: "pub", label: "Le soir", icon: Martini },
];

/**
 * Emplacement des futures recommandations IA. `recommendations` attendra des objets
 * `{ id, kind, name, detail }` ; tant que le moteur n'existe pas, rien n'est inventé.
 */
export default function RecommendationsTile({ trip, role, recommendations = [] }) {
  const context = buildRecommendationContext(trip);
  const fromHotel = context.anchor.type === "accommodation";
  const AnchorIcon = fromHotel ? BedDouble : MapPin;

  return (
    <BentoTile icon={Sparkles} eyebrow="Concierge IA" title={fromHotel ? "Autour de l'hôtel" : "À destination"}>
      <p className="flex items-start gap-2 text-sm text-slate-300">
        <AnchorIcon size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
        <span className="min-w-0">{context.anchor.label}{context.radiusLabel && <span className="block text-xs text-muted">{[context.radiusLabel, ...context.mobility].join(" · ")}</span>}</span>
      </p>
      {context.interests.length > 0 && (
        <ul aria-label="Centres d'intérêt" className="mt-3 flex flex-wrap gap-1.5">
          {context.interests.map(({ value, label }) => <li key={value}><Badge className="px-2.5 py-1">{label}</Badge></li>)}
        </ul>
      )}
      <ul className="mt-4 space-y-2">
        {categories.map(({ kind, label, icon: Icon }) => {
          const matches = recommendations.filter((item) => item.kind === kind);
          return (
            <li key={kind} className="rounded-2xl border border-dashed border-line-strong p-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                <Icon size={15} aria-hidden="true" className="text-primary" />{label}
                {!matches.length && <span className="ml-auto text-xs font-medium text-muted">Bientôt</span>}
              </p>
              {matches.map((item) => <p key={item.id} className="mt-2 text-sm text-slate-300">{item.name}<span className="block text-xs text-muted">{item.detail}</span></p>)}
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <GeneratePlacesButton size="sm" variant="soft" />
        <Link to={`/trip/${trip.id}/explorer`} className="text-xs font-semibold text-primary">Voir les lieux du voyage</Link>
      </div>
      {!fromHotel && role === "admin" && (
        <p className="mt-3 text-xs leading-5 text-muted">
          <Link to={`/trip/${trip.id}/admin`} className="font-semibold text-primary">Ajoutez l'hébergement</Link> pour des suggestions au plus près.
        </p>
      )}
    </BentoTile>
  );
}
