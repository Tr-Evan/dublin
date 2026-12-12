import { Utensils } from "lucide-react";
import PlaceCollection from "../components/places/PlaceCollection";
import Badge from "../components/ui/Badge";
import SectionHeading from "../components/ui/SectionHeading";

export default function Food() {
  return (
    <PlaceCollection
      kind="food"
      loadingLabel="Chargement des restaurants…"
      emptyLabel="Aucune adresse gourmande n'a encore été ajoutée à ce voyage."
      footnote="Les prix et horaires sont fournis par les membres du voyage et peuvent évoluer."
      heading={(
        <div>
          <Badge tone="amber" icon={Utensils}>Bonnes adresses & menus</Badge>
          <SectionHeading eyebrow="À table" title="Les bonnes tables" description="Restaurants, cafés et pauses gourmandes ajoutés à ce voyage." />
        </div>
      )}
    />
  );
}
