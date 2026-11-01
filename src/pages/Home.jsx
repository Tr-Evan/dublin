import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, ClipboardCheck, Plane, Smartphone, Sparkles } from "lucide-react";
import { trip } from "../data/itineraryData";
import dublinSkyline from "../assets/dublin-skyline.svg";
import hotelImage from "../assets/DUBSTGREFL-chambre-deluxe-superieure-riu-plaza-the-gresham-dublin-sejour-a-dublin-tui.png";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import SectionHeading from "../components/ui/SectionHeading";
import WeatherWidget from "../components/weather/WeatherWidget";
import { useTrip } from "../contexts/TripContext";

function useCountdown(targetDate) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const remaining = Math.max(0, new Date(targetDate).getTime() - now);
  return {
    days: Math.floor(remaining / 86_400_000),
    hours: Math.floor((remaining % 86_400_000) / 3_600_000),
    minutes: Math.floor((remaining % 3_600_000) / 60_000),
    started: remaining === 0 && now < new Date(trip.endDate).getTime(),
    ended: now >= new Date(trip.endDate).getTime(),
  };
}

function FlightCard({ label, time, date, detail, icon: Icon }) {
  return (
    <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 rounded-2xl border border-white/[0.07] bg-white/[0.035] p-4">
      <span className="grid h-11 w-11 place-items-center rounded-2xl bg-mint/[0.09] text-mint"><Icon size={19} /></span>
      <div className="min-w-0">
        <p className="text-xs leading-4 text-muted">{label} · {date}</p>
        <p className="mt-0.5 text-lg font-semibold text-white">{time}</p>
        <p className="text-xs leading-4 text-slate-400">{detail}</p>
      </div>
    </div>
  );
}

function HotelDetails() {
  return (
    <div className="relative z-10 flex h-full flex-col justify-end p-5 sm:p-6">
      <p className="mb-1 text-sm font-semibold uppercase tracking-wide text-emerald-400">{trip.datesLabel} · Hébergement partagé</p>
      <h3 className="mb-2 text-2xl font-bold text-white">{trip.hotel.name}</h3>
      <p className="mb-4 text-sm leading-relaxed text-white/90">{trip.hotel.address}<br />Point de départ idéal, à proximité des principales adresses du centre-ville.</p>
      <a
        className="flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/20 px-5 py-2 text-sm text-white backdrop-blur-sm transition-all hover:bg-white/30"
        href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(trip.hotel.name)}`}
        target="_blank"
        rel="noreferrer"
      >
        Voir l’itinéraire <ArrowRight size={16} />
      </a>
    </div>
  );
}

export default function Home() {
  const tripContext = useTrip();
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isIos, setIsIos] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showIosInstructions, setShowIosInstructions] = useState(false);
  const [installError, setInstallError] = useState("");
  const countdown = useCountdown(trip.startDate);
  const countdownLabel = countdown.ended ? "Le séjour est terminé" : countdown.started ? "Profitez bien de Dublin !" : "avant le départ";

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    setIsInstalled(standalone);
    setIsIos(/iPhone|iPad|iPod/i.test(window.navigator.userAgent));

    const handleInstallPrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  async function installApp() {
    setInstallError("");
    if (isIos) {
      setShowIosInstructions((current) => !current);
      return;
    }
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") setIsInstalled(true);
      setInstallPrompt(null);
    } catch (promptError) {
      setInstallError(`L'installation n'a pas pu démarrer : ${promptError.message}`);
    }
  }

  return (
    <div className="space-y-12">
      <motion.section initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="hero-panel relative overflow-hidden rounded-[2rem] p-6 sm:p-10 lg:p-12">
        <div className="absolute -right-16 -top-24 h-80 w-80 rounded-full bg-mint/[0.09] blur-3xl" />
        <img src={dublinSkyline} alt="" aria-hidden="true" className="pointer-events-none absolute bottom-0 right-0 z-0 w-[min(78%,540px)] opacity-[0.13] sm:w-[55%]" />
        <div className="relative z-10 grid gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:items-end">
          <div>
            <Badge tone="mint" icon={Sparkles}>{trip.datesLabel}</Badge>
            <p className="mt-7 text-sm font-medium uppercase tracking-[0.24em] text-mint">Escapade irlandaise</p>
            <h1 className="mt-3 max-w-xl text-4xl font-semibold leading-[1.08] tracking-tight text-white sm:text-6xl">
              Enola & Evan,<br /><span className="text-mint">à Dublin.</span>
            </h1>
            <p className="mt-5 max-w-lg text-sm leading-7 text-slate-300 sm:text-base">
              Quatre jours de découvertes, de bonnes adresses et de musique au coin du feu. Le carnet partagé pour explorer Dublin.
            </p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-ink/50 p-5 shadow-glow backdrop-blur-xl sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.17em] text-muted">Le grand départ</p>
                <p className="mt-2 text-sm text-slate-300">{countdownLabel}</p>
              </div>
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-mint/[0.1] text-mint"><Plane size={20} /></span>
            </div>
            {!countdown.ended && !countdown.started && (
              <div className="my-5 grid grid-cols-3 gap-2">
                {[["Jours", countdown.days], ["Heures", countdown.hours], ["Minutes", countdown.minutes]].map(([label, value]) => (
                  <div key={label} className="rounded-2xl bg-white/[0.045] px-2 py-3 text-center">
                    <span className="block text-2xl font-semibold tabular-nums text-white">{String(value).padStart(2, "0")}</span>
                    <span className="mt-1 block text-[10px] uppercase tracking-widest text-muted">{label}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-3">
              <FlightCard label="Arrivée à Dublin" time={trip.flights.arrival.time} date="Mar. 20 oct." detail={`Départ ${trip.flights.arrival.departureTime}`} icon={Plane} />
              <FlightCard label="Vol retour" time={trip.flights.departure.time} date="Ven. 23 oct." detail={`Arrivée ${trip.flights.departure.arrivalTime}`} icon={ArrowRight} />
            </div>
          </div>
        </div>
      </motion.section>

      <section>
        <SectionHeading eyebrow="Le point de chute" title="Bienvenue à Dublin" description={trip.hotel.description} />
        <div className="grid gap-4 md:grid-cols-[1.3fr_0.7fr]">
          <div className="space-y-3">
            <article className="relative isolate h-[300px] overflow-hidden rounded-3xl border border-white/10 shadow-glow sm:h-[340px] md:h-full">
              <img src={hotelImage} alt="Riu Plaza The Gresham Dublin" className="absolute inset-0 h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent" aria-hidden="true" />
              <div
                className="absolute inset-0 backdrop-blur-md [mask-image:linear-gradient(to_top,black_20%,transparent_80%)] [-webkit-mask-image:linear-gradient(to_top,black_20%,transparent_80%)]"
                aria-hidden="true"
              />
              <HotelDetails />
            </article>
          </div>
          <WeatherWidget />
        </div>
      </section>

      {!isInstalled && (installPrompt || isIos) && (
        <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="glass-card rounded-3xl p-5 sm:flex sm:items-center sm:justify-between sm:gap-5 sm:p-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.17em] text-mint">Toujours à portée de main</p>
            <h2 className="mt-2 text-lg font-semibold text-white">Installer le carnet de voyage</h2>
            {showIosInstructions && <p className="mt-2 max-w-lg text-sm leading-6 text-slate-300">Dans Safari, touchez Partager puis « Sur l’écran d’accueil » pour installer l’application.</p>}
            {installError && <p role="alert" className="mt-2 text-xs text-rose-200">{installError}</p>}
          </div>
          <motion.button
            type="button"
            onClick={() => void installApp()}
            whileTap={{ scale: 0.97 }}
            className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-mint px-5 text-sm font-semibold text-ink transition hover:bg-emerald-200 sm:mt-0 sm:w-auto"
          >
            <Smartphone size={18} />
            {isIos ? "Comment installer l’app" : "Installer l’app sur le téléphone"}
          </motion.button>
        </motion.section>
      )}

      <section aria-labelledby="preparatifs-title" className="glass-card rounded-3xl p-5 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.17em] text-mint">Avant le départ</p>
          <h2 id="preparatifs-title" className="mt-2 text-xl font-semibold text-white">Les préparatifs</h2>
          <p className="mt-1 text-sm leading-6 text-slate-400">La checklist partagée des essentiels à acheter et à emporter.</p>
        </div>
        <Button className="mt-4 w-full sm:mt-0 sm:w-auto" href={`/trip/${tripContext?.tripId}/checklist`} icon={ClipboardCheck}>Ouvrir la checklist</Button>
      </section>
    </div>
  );
}
