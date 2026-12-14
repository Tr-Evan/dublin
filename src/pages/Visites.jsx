import PlaceCollection from "../components/places/PlaceCollection";
import SectionHeading from "../components/ui/SectionHeading";

export default function Visites() {
  return (
    <PlaceCollection
      kind="visite"
      gridClass="md:grid-cols-2"
      loadingLabel="Chargement des visites…"
      emptyLabel="Aucune visite n'a encore été ajoutée à ce voyage."
      heading={(
        <SectionHeading eyebrow="Visites" title="Les incontournables" />
      )}
    />
  );
}
