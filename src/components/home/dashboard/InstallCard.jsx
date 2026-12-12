import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Smartphone } from "lucide-react";
import getErrorMessage from "../../../utils/getErrorMessage";
import Button from "../../ui/Button";

/** Invitation à installer la PWA, affichée seulement quand l'appareil le permet. */
export default function InstallCard() {
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isIos, setIsIos] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showIosInstructions, setShowIosInstructions] = useState(false);
  const [installError, setInstallError] = useState("");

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

  if (isInstalled || (!installPrompt && !isIos)) return null;

  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="glass-card rounded-3xl p-5 sm:flex sm:items-center sm:justify-between sm:gap-5 sm:p-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.17em] text-mint">Toujours à portée de main</p>
        <h2 className="mt-2 text-lg font-semibold text-fg">Installer HeyHans</h2>
        {showIosInstructions && <p className="mt-2 max-w-lg text-sm leading-6 text-slate-300">Dans Safari, touchez Partager puis « Sur l’écran d’accueil » pour installer l’application.</p>}
        {installError && <p role="alert" className="mt-2 text-xs text-rose-200">{installError}</p>}
      </div>
      <Button type="button" icon={Smartphone} iconPosition="start" onClick={() => void installApp()} className="mt-4 w-full sm:mt-0 sm:w-auto">
        {isIos ? "Comment installer HeyHans" : "Installer HeyHans"}
      </Button>
    </motion.section>
  );
}
