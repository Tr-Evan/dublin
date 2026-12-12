import { useEffect, useId, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { motion } from "framer-motion";
import { ChevronRight, Grid2x2, LogOut, Repeat, UserRound } from "lucide-react";
import { useAdminAuth } from "../../auth/AdminAuth";
import { useTrip } from "../../contexts/TripContext";
import useSignOut from "../../hooks/useSignOut";
import getErrorMessage from "../../utils/getErrorMessage";
import Modal from "../ui/Modal";
import cn from "../ui/cn";
import { useToast } from "../ui/Toast";
import { getTripDestinations } from "./destinations";

const itemClass = "relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-3xl px-1 text-[11px] font-semibold leading-none transition-colors sm:min-w-[5.5rem] sm:flex-none";

function DockItemContent({ icon: Icon, label, shortLabel, active, indicatorId }) {
  return (
    <>
      {active && <motion.span layoutId={indicatorId} aria-hidden="true" className="absolute inset-0 rounded-3xl bg-primary-soft" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
      <Icon size={21} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" className="relative" />
      {shortLabel ? (
        <>
          <span className="relative max-w-full truncate sm:hidden">{shortLabel}</span>
          <span className="relative hidden max-w-full truncate sm:block">{label}</span>
        </>
      ) : <span className="relative max-w-full truncate">{label}</span>}
    </>
  );
}

const rowClass = "flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-colors hover:bg-surface";

function MoreRow({ icon: Icon, title, description, active }) {
  return (
    <>
      <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl", active ? "bg-primary text-primary-foreground" : "bg-primary-soft text-primary")}><Icon size={19} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-fg">{title}</span>
        {description && <span className="mt-0.5 block text-xs text-muted">{description}</span>}
      </span>
      <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-muted" />
    </>
  );
}

/** Barre flottante d'un voyage : destinations principales + menu « Plus ». */
export default function Dock({ onSwitchTrip }) {
  const { tripId, role } = useTrip();
  const { pathname } = useLocation();
  const { session } = useAdminAuth();
  const signOut = useSignOut();
  const { toast } = useToast();
  const indicatorId = useId();
  const [moreOpen, setMoreOpen] = useState(false);
  const destinations = getTripDestinations(tripId, role);
  const main = destinations.filter(({ group }) => group === "dock");
  const more = destinations.filter(({ group }) => group === "more");
  const moreActive = more.some((destination) => destination.isActive(pathname));

  useEffect(() => setMoreOpen(false), [pathname]);

  async function logOut() {
    setMoreOpen(false);
    try {
      await signOut();
    } catch (signOutError) {
      toast(`Impossible de fermer la session : ${getErrorMessage(signOutError)}`, { tone: "error" });
    }
  }

  return (
    <>
      <nav aria-label="Navigation du voyage" className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-5">
        <div className="pointer-events-auto flex w-full max-w-md items-stretch gap-1 rounded-[28px] border border-line bg-elevated/80 p-1.5 shadow-soft-lg backdrop-blur-2xl sm:w-auto sm:max-w-none">
          {main.map(({ key, to, label, shortLabel, icon, isActive }) => {
            const active = isActive(pathname);
            return (
              <Link key={key} to={to} aria-current={active ? "page" : undefined} className={cn(itemClass, active ? "text-primary" : "text-muted hover:text-fg")}>
                <DockItemContent icon={icon} label={label} shortLabel={shortLabel} active={active} indicatorId={indicatorId} />
              </Link>
            );
          })}
          <button type="button" aria-haspopup="dialog" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)} className={cn(itemClass, moreActive || moreOpen ? "text-primary" : "text-muted hover:text-fg")}>
            <DockItemContent icon={Grid2x2} label="Plus" active={moreActive} indicatorId={indicatorId} />
          </button>
        </div>
      </nav>

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} placement="dock" title="Plus d'outils" closeLabel="Fermer le menu">
        <ul className="-mx-2 space-y-1">
          {more.map(({ key, to, label, description, icon, isActive }) => (
            <li key={key}>
              <Link to={to} onClick={() => setMoreOpen(false)} aria-current={isActive(pathname) ? "page" : undefined} className={rowClass}>
                <MoreRow icon={icon} title={label} description={description} active={isActive(pathname)} />
              </Link>
            </li>
          ))}
        </ul>
        <div className="-mx-2 mt-3 space-y-1 border-t border-line pt-3">
          <button type="button" className={rowClass} onClick={() => { setMoreOpen(false); onSwitchTrip(); }}>
            <MoreRow icon={Repeat} title="Changer de voyage" />
          </button>
          {session && <Link to="/account" onClick={() => setMoreOpen(false)} className={rowClass}>
            <MoreRow icon={UserRound} title="Mon compte" description="Photo, e-mail, mot de passe, affichage" />
          </Link>}
          {session && <button type="button" className={rowClass} onClick={() => void logOut()}>
            <MoreRow icon={LogOut} title="Se déconnecter" description={session.user.email} />
          </button>}
        </div>
      </Modal>
    </>
  );
}
