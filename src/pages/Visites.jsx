import { motion } from "framer-motion";
import PlaceCard from "../components/ui/PlaceCard";
import SectionHeading from "../components/ui/SectionHeading";
import Badge from "../components/ui/Badge";
import BackToExplore from "../components/ui/BackToExplore";
import usePlaces from "../hooks/usePlaces";

export default function Visites() {
  const { places, loading, error } = usePlaces("visite");
  return (
    <div className="space-y-8">
      <BackToExplore />
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <Badge tone="mint">Culture · histoire · découverte</Badge>
        <SectionHeading eyebrow="Carnet partagé" title="Les incontournables" description="Les visites du séjour, leurs informations pratiques et les itinéraires renseignés par les membres." />
      </motion.div>
      <section className="grid gap-4 md:grid-cols-2">
        {loading && !places.length && <p className="text-sm text-muted">Chargement des visites…</p>}
        {error && <p role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{error}</p>}
        {!loading && !places.length && !error && <p className="glass-card rounded-2xl p-4 text-sm text-muted">Aucune visite n'a encore été ajoutée à ce voyage.</p>}
        {places.map((place, index) => <motion.div key={place.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.06 }}><PlaceCard place={place} /></motion.div>)}
      </section>
    </div>
  );
}
