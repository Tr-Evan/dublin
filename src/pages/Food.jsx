import PlaceCollection from "../components/places/PlaceCollection";
import SectionHeading from "../components/ui/SectionHeading";

export default function Food() {
  return (
    <PlaceCollection
      kind="food"
      loadingLabel="Chargement des restaurants…"
      emptyLabel="Aucune adresse gourmande n'a encore été ajoutée à ce voyage."
      footnote="Prix et horaires à vérifier."
      heading={(
        <SectionHeading eyebrow="À table" title="Les bonnes tables" />
      )}
    />
  );
}
