import PlaceCollection from "../components/places/PlaceCollection";
import SectionHeading from "../components/ui/SectionHeading";

export default function Pubs() {
  return (
    <PlaceCollection
      kind="pub"
      loadingLabel="Chargement des pubs…"
      emptyLabel="Aucun lieu de sortie n'a encore été ajouté à ce voyage."
      heading={(
        <SectionHeading eyebrow="Ce soir, on sort" title="Sorties" />
      )}
    />
  );
}
