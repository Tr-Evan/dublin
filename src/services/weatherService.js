const geocodingUrl = "https://geocoding-api.open-meteo.com/v1/search";
const forecastUrl = "https://api.open-meteo.com/v1/forecast";
const cacheKey = (destination) => `trip-weather-v1:${destination.trim().toLocaleLowerCase("fr")}`;

export const weatherConditions = {
  0: { label: "Ciel dégagé", icon: "sun" },
  1: { label: "Plutôt dégagé", icon: "sun" },
  2: { label: "Éclaircies et nuages", icon: "cloud-sun" },
  3: { label: "Nuageux", icon: "cloud" },
  45: { label: "Brouillard", icon: "fog" },
  48: { label: "Brouillard givrant", icon: "fog" },
  51: { label: "Bruine légère", icon: "rain" },
  53: { label: "Bruine modérée", icon: "rain" },
  55: { label: "Bruine dense", icon: "rain" },
  56: { label: "Bruine verglaçante", icon: "snow" },
  57: { label: "Bruine verglaçante", icon: "snow" },
  61: { label: "Pluie légère", icon: "rain" },
  63: { label: "Pluie modérée", icon: "rain" },
  65: { label: "Pluie soutenue", icon: "rain" },
  66: { label: "Pluie verglaçante", icon: "snow" },
  67: { label: "Pluie verglaçante", icon: "snow" },
  71: { label: "Neige légère", icon: "snow" },
  73: { label: "Neige modérée", icon: "snow" },
  75: { label: "Neige soutenue", icon: "snow" },
  77: { label: "Grains de neige", icon: "snow" },
  80: { label: "Averses légères", icon: "rain" },
  81: { label: "Averses modérées", icon: "rain" },
  82: { label: "Fortes averses", icon: "rain" },
  85: { label: "Averses de neige", icon: "snow" },
  86: { label: "Fortes averses de neige", icon: "snow" },
  95: { label: "Orage", icon: "storm" },
  96: { label: "Orage et grêle", icon: "storm" },
  99: { label: "Orage et grêle", icon: "storm" },
};

export function getCachedWeather(destination) {
  if (!destination) return null;
  try {
    const cached = localStorage.getItem(cacheKey(destination));
    return cached ? JSON.parse(cached) : null;
  } catch {
    return null;
  }
}

export async function getTripWeather(destination, signal) {
  const searchTerm = destination?.split(",")[0].trim();
  if (!searchTerm) throw new Error("La destination de ce voyage n'est pas renseignée.");

  const geocoding = new URL(geocodingUrl);
  geocoding.search = new URLSearchParams({ name: searchTerm, count: "1", language: "fr", format: "json" }).toString();
  const geocodingResponse = await fetch(geocoding, { signal, headers: { Accept: "application/json" } });
  if (!geocodingResponse.ok) throw new Error(`Le service de géolocalisation répond ${geocodingResponse.status}.`);
  const { results } = await geocodingResponse.json();
  const location = results?.[0];
  if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) {
    throw new Error(`Aucune ville trouvée pour « ${destination} ».`);
  }

  const forecastRequest = new URL(forecastUrl);
  forecastRequest.search = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_probability_max,wind_speed_10m_max,sunrise,sunset",
    forecast_days: "7",
    timezone: location.timezone || "auto",
  }).toString();
  const response = await fetch(forecastRequest, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Le service météo répond ${response.status}.`);
  const result = await response.json();
  const current = result.current;
  const forecast = result.daily;
  if (!current || !forecast || !Array.isArray(forecast.time) || forecast.time.length < 7) {
    throw new Error("La réponse météo ne contient pas les prévisions attendues.");
  }

  const round = (value) => (Number.isFinite(value) ? Math.round(value) : null);
  // Open-Meteo renvoie des heures déjà exprimées à destination (« 2026-12-13T08:31 »).
  const clock = (value) => (typeof value === "string" ? value.slice(11, 16) : null);
  const weather = {
    timezone: typeof result.timezone === "string" ? result.timezone : null,
    current: {
      temperature: Math.round(current.temperature_2m),
      feelsLike: Math.round(current.apparent_temperature),
      code: current.weather_code,
      windSpeed: Math.round(current.wind_speed_10m),
    },
    today: {
      minimum: Math.round(forecast.temperature_2m_min[0]),
      maximum: Math.round(forecast.temperature_2m_max[0]),
      precipitationChance: forecast.precipitation_probability_max[0],
    },
    forecast: forecast.time.map((date, index) => ({
      date,
      code: forecast.weather_code[index],
      minimum: Math.round(forecast.temperature_2m_min[index]),
      maximum: Math.round(forecast.temperature_2m_max[index]),
      feelsLikeMin: round(forecast.apparent_temperature_min?.[index]),
      feelsLikeMax: round(forecast.apparent_temperature_max?.[index]),
      precipitationChance: round(forecast.precipitation_probability_max?.[index]),
      windSpeed: round(forecast.wind_speed_10m_max?.[index]),
      sunrise: clock(forecast.sunrise?.[index]),
      sunset: clock(forecast.sunset?.[index]),
    })),
    updatedAt: new Date().toISOString(),
  };

  try {
    localStorage.setItem(cacheKey(destination), JSON.stringify(weather));
  } catch {
    // Live weather remains available when browser storage is full or disabled.
  }
  return weather;
}
