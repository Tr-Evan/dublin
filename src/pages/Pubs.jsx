import { motion } from "framer-motion";
import { Music2 } from "lucide-react";
import PlaceCard from "../components/ui/PlaceCard";
import SectionHeading from "../components/ui/SectionHeading";
import Badge from "../components/ui/Badge";
import BackToExplore from "../components/ui/BackToExplore";
import usePlaces from "../hooks/usePlaces";

export default function Pubs() {
  const { places, loading, error } = usePlaces("pub");
  return (
    <div className="space-y-8">
      <BackToExplore />
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <Badge tone="rose" icon={Music2}>Trad sessions · musique live</Badge>
        <SectionHeading eyebrow="Ce soir, on sort" title="Sorties et lieux de rencontre" description="Les activités et adresses du soir sélectionnées pour ce voyage." />
      </motion.div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {loading && !places.length && <p className="text-sm text-muted">Chargement des pubs…</p>}
        {error && <p role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{error}</p>}
        {!loading && !places.length && !error && <p className="glass-card rounded-2xl p-4 text-sm text-muted">Aucun lieu de sortie n'a encore été ajouté à ce voyage.</p>}
        {places.map((place, index) => <motion.div key={place.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.07 }}><PlaceCard place={place} /></motion.div>)}
      </div>
    </div>
  );
}
