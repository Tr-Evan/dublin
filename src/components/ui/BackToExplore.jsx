import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTrip } from "../../contexts/TripContext";
import Button from "./Button";

export default function BackToExplore() {
  const navigate = useNavigate();
  const trip = useTrip();

  return (
    <Button
      type="button"
      variant="secondary"
      icon={ArrowLeft}
      iconPosition="start"
      onClick={() => navigate(trip?.tripId ? `/trip/${trip.tripId}/explorer` : "/")}
    >
      Retour à Explorer
    </Button>
  );
}
