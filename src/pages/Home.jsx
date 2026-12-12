import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { CalendarDays, ClipboardCheck, MapPin, Smartphone, Sparkles } from "lucide-react";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import WeatherWidget from "../components/weather/WeatherWidget";
import { useTrip } from "../contexts/TripContext";
import getErrorMessage from "../utils/getErrorMessage";

function formatTripDates(activeTrip) {
  if (!activeTrip?.startDate || !activeTrip?.endDate) return "";
  const options = { day: "numeric", month: "short" };
  const start = new Date(`${activeTrip.startDate}T12:00:00`).toLocaleDateString("fr-FR", options);
  const end = new Date(`${activeTrip.endDate}T12:00:00`).toLocaleDateString("fr-FR", { ...options, year: "numeric" });
  return `${start} — ${end}`;
}

function useCountdown(targetDate, targetEndDate) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const remaining = Math.max(0, new Date(`${targetDate}T00:00:00`).getTime() - now);
  const endTime = new Date(`${targetEndDate}T23:59:59`).getTime();
  return {
    days: Math.floor(remaining / 86_400_000),
    hours: Math.floor((remaining % 86_400_000) / 3_600_000),
    minutes: Math.floor((remaining % 3_600_000) / 60_000),
    started: remaining === 0 && now < endTime,
    ended: now >= endTime,
  };
}

export default function Home() {
  const tripContext = useTrip();
  const activeTrip = tripContext?.trip;
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isIos, setIsIos] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showIosInstructions, setShowIosInstructions] = useState(false);
  const [installError, setInstallError] = useState("");
  const countdown = useCountdown(activeTrip?.startDate, activeTrip?.endDate);
  const countdownLabel = countdown.ended ? "Le séjour est terminé" : countdown.started ? `Profitez bien de ${activeTrip?.destination}!` : "avant le départ";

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
      setInstallError(`L'installation n'a pas pu démarrer : ${getErrorMessage(promptError)}`);
    }
  }

  return (
    <div className="space-y-12">
      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <motion.section initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="hero-panel relative overflow-hidden rounded-[2rem] p-6 sm:p-10">
          <div className="absolute -right-16 -top-24 h-80 w-80 rounded-full bg-mint/[0.09] blur-3xl" />
          <div className="relative z-10">
            <Badge tone="mint" icon={Sparkles}>{formatTripDates(activeTrip)}</Badge>
            <p className="mt-7 text-sm font-medium uppercase tracking-[0.24em] text-mint">Carnet partagé</p>
            <h1 className="mt-3 text-4xl font-semibold leading-[1.08] tracking-tight text-white sm:text-6xl">
              {activeTrip?.title},<br /><span className="text-primary">{activeTrip?.destination}.</span>
            </h1>
            <p className="mt-5 max-w-lg text-sm leading-7 text-slate-300 sm:text-base">
              Retrouvez les informations, les adresses et les souvenirs partagés de ce voyage.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3 text-sm text-slate-300">
              <span className="inline-flex items-center gap-2"><MapPin size={16} className="text-primary" />{activeTrip?.destination}</span>
              <span className="inline-flex items-center gap-2"><CalendarDays size={16} className="text-primary" />{formatTripDates(activeTrip)}</span>
            </div>
          </div>
          <div className="relative z-10 mt-8 rounded-3xl border border-white/10 bg-ink/50 p-5 shadow-glow backdrop-blur-xl sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.17em] text-muted">Le voyage</p>
            <p className="mt-2 text-sm text-slate-300">{countdownLabel}</p>
            {!countdown.ended && !countdown.started && (
              <div className="mt-5 grid grid-cols-3 gap-2">
                {[["Jours", countdown.days], ["Heures", countdown.hours], ["Minutes", countdown.minutes]].map(([label, value]) => (
                  <div key={label} className="rounded-2xl bg-white/[0.045] px-2 py-3 text-center">
                    <span className="block text-2xl font-semibold tabular-nums text-white">{String(value).padStart(2, "0")}</span>
                    <span className="mt-1 block text-[10px] uppercase tracking-widest text-muted">{label}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </motion.section>
        <WeatherWidget />
      </div>

      {!isInstalled && (installPrompt || isIos) && (
        <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="glass-card rounded-3xl p-5 sm:flex sm:items-center sm:justify-between sm:gap-5 sm:p-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.17em] text-mint">Toujours à portée de main</p>
            <h2 className="mt-2 text-lg font-semibold text-white">Installer HeyHans</h2>
            {showIosInstructions && <p className="mt-2 max-w-lg text-sm leading-6 text-slate-300">Dans Safari, touchez Partager puis « Sur l’écran d’accueil » pour installer l’application.</p>}
            {installError && <p role="alert" className="mt-2 text-xs text-rose-200">{installError}</p>}
          </div>
          <motion.button
            type="button"
            onClick={() => void installApp()}
            whileTap={{ scale: 0.97 }}
            className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:brightness-95 sm:mt-0 sm:w-auto"
          >
            <Smartphone size={18} />
            {isIos ? "Comment installer HeyHans" : "Installer HeyHans"}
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
