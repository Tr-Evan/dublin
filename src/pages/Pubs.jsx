import { Music2 } from "lucide-react";
import PlaceCollection from "../components/places/PlaceCollection";
import Badge from "../components/ui/Badge";
import SectionHeading from "../components/ui/SectionHeading";

export default function Pubs() {
  return (
    <PlaceCollection
      kind="pub"
      loadingLabel="Chargement des pubs…"
      emptyLabel="Aucun lieu de sortie n'a encore été ajouté à ce voyage."
      heading={(
        <div>
          <Badge tone="rose" icon={Music2}>Trad sessions · musique live</Badge>
          <SectionHeading eyebrow="Ce soir, on sort" title="Sorties et lieux de rencontre" description="Les activités et adresses du soir sélectionnées pour ce voyage." />
        </div>
      )}
    />
  );
}
