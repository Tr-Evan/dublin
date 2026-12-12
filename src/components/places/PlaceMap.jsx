import { useEffect } from "react";
import { CircleMarker, MapContainer, Popup, TileLayer, Tooltip, useMap } from "react-leaflet";
import Button from "../ui/Button";

const HOTEL_COLOR = "#d97757";

// Recadre quand l'ensemble des points change, pas à chaque rafraîchissement.
function FitBounds({ points }) {
  const map = useMap();
  const key = points.map(([lat, lng]) => `${lat},${lng}`).join("|");
  useEffect(() => {
    if (points.length) map.fitBounds(points, { padding: [36, 36], maxZoom: 15 });
  }, [key, map]);
  return null;
}

export default function PlaceMap({ places, coordinates, proximity, hotel, hotelName, center, color, onOpen }) {
  const located = places.filter((place) => coordinates.has(place.id));
  const points = located.map((place) => [coordinates.get(place.id).lat, coordinates.get(place.id).lng]);
  if (hotel) points.push([hotel.lat, hotel.lng]);

  return (
    <MapContainer center={[center.lat, center.lng]} zoom={13} scrollWheelZoom={false} className="family-map !h-[26rem] sm:!h-[32rem]">
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright" rel="noreferrer">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <FitBounds points={points} />
      {hotel && (
        <CircleMarker center={[hotel.lat, hotel.lng]} radius={11} pathOptions={{ color: "#ffffff", fillColor: HOTEL_COLOR, fillOpacity: 1, weight: 4 }}>
          <Tooltip direction="top" offset={[0, -10]}>{hotelName || "Hébergement"}</Tooltip>
        </CircleMarker>
      )}
      {located.map((place) => {
        const point = coordinates.get(place.id);
        return (
          <CircleMarker key={place.id} center={[point.lat, point.lng]} radius={9} pathOptions={{ color: "#ffffff", fillColor: color, fillOpacity: 1, weight: 3 }}>
            <Tooltip direction="top" offset={[0, -8]}>{place.name}</Tooltip>
            <Popup>
              <p className="!m-0 text-sm font-semibold">{place.name}</p>
              <p className="!m-0 !mt-1 text-xs">{[place.category, proximity.get(place.id)?.label].filter(Boolean).join(" · ")}</p>
              <Button type="button" size="sm" className="mt-2" onClick={() => onOpen(place)}>Voir la fiche</Button>
            </Popup>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
