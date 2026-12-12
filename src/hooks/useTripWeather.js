import { useEffect, useState } from "react";
import { useTrip } from "../contexts/TripContext";
import { getCachedWeather, getTripWeather } from "../services/weatherService";
import getErrorMessage from "../utils/getErrorMessage";

export default function useTripWeather() {
  const { trip } = useTrip();
  const destination = trip?.destination ?? "";
  const [result, setResult] = useState(() => ({
    destination,
    weather: getCachedWeather(destination),
    loading: Boolean(destination && !getCachedWeather(destination)),
    error: "",
    stale: false,
  }));
  const isCurrent = result.destination === destination;

  useEffect(() => {
    if (!destination) {
      setResult({ destination, weather: null, loading: false, error: "La destination du voyage n'est pas renseignée.", stale: false });
      return undefined;
    }

    const controller = new AbortController();
    const cachedWeather = getCachedWeather(destination);
    setResult({ destination, weather: cachedWeather, loading: !cachedWeather, error: "", stale: false });

    async function refresh() {
      try {
        const weather = await getTripWeather(destination, controller.signal);
        setResult({ destination, weather, loading: false, error: "", stale: false });
      } catch (weatherError) {
        if (weatherError.name === "AbortError") return;
        const fallback = getCachedWeather(destination);
        setResult({
          destination,
          weather: fallback,
          loading: false,
          error: `Impossible de mettre à jour la météo : ${getErrorMessage(weatherError)}`,
          stale: Boolean(fallback),
        });
      }
    }

    void refresh();
    const refreshTimer = window.setInterval(() => void refresh(), 10 * 60_000);
    return () => {
      controller.abort();
      window.clearInterval(refreshTimer);
    };
  }, [destination]);

  return {
    weather: isCurrent ? result.weather : getCachedWeather(destination),
    loading: !isCurrent || result.loading,
    error: isCurrent ? result.error : "",
    stale: isCurrent && result.stale,
  };
}
