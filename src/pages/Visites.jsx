import PlaceCollection from "../components/places/PlaceCollection";
import Badge from "../components/ui/Badge";
import SectionHeading from "../components/ui/SectionHeading";

export default function Visites() {
  return (
    <PlaceCollection
      kind="visite"
      gridClass="md:grid-cols-2"
      loadingLabel="Chargement des visites…"
      emptyLabel="Aucune visite n'a encore été ajoutée à ce voyage."
      heading={(
        <div>
          <Badge tone="mint">Culture · histoire · découverte</Badge>
          <SectionHeading eyebrow="Carnet partagé" title="Les incontournables" description="Les visites du séjour, leurs informations pratiques et les itinéraires renseignés par les membres." />
        </div>
      )}
    />
  );
}
