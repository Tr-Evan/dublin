import { motion } from "framer-motion";
import { ArrowDown, ArrowUp, Eye, EyeOff, RotateCcw } from "lucide-react";
import Button from "../../ui/Button";
import cn from "../../ui/cn";
import Drawer from "../../ui/Drawer";

export default function CustomizeDrawer({ open, onClose, widgets, hidden, onMove, onToggle, onReset }) {
  return (
    <Drawer open={open} onClose={onClose} eyebrow="Accueil" title="Personnaliser l'accueil" description="Réordonnez ou masquez les blocs. Ce réglage est propre à cet appareil et à ce voyage.">
      <ol className="space-y-2">
        {widgets.map(({ id, label, icon: Icon }, index) => {
          const isHidden = hidden.includes(id);
          return (
            <motion.li key={id} layout="position" className="flex items-center gap-1 rounded-2xl border border-line bg-surface p-2">
              <span className={cn("flex min-w-0 flex-1 items-center gap-3 pl-1", isHidden && "opacity-50")}>
                <Icon size={18} aria-hidden="true" className="shrink-0 text-primary" />
                <span className="truncate text-sm font-semibold text-fg">{label}</span>
              </span>
              <Button type="button" variant="ghost" size="icon" icon={ArrowUp} disabled={index === 0} onClick={() => onMove(id, -1)} aria-label={`Monter ${label}`} />
              <Button type="button" variant="ghost" size="icon" icon={ArrowDown} disabled={index === widgets.length - 1} onClick={() => onMove(id, 1)} aria-label={`Descendre ${label}`} />
              <Button type="button" variant={isHidden ? "secondary" : "soft"} size="icon" icon={isHidden ? EyeOff : Eye} onClick={() => onToggle(id)} aria-pressed={!isHidden} aria-label={`Afficher ${label}`} />
            </motion.li>
          );
        })}
      </ol>
      <div className="mt-5 flex flex-wrap justify-between gap-2">
        <Button type="button" variant="ghost" icon={RotateCcw} iconPosition="start" onClick={onReset}>Réinitialiser</Button>
        <Button type="button" onClick={onClose}>Terminé</Button>
      </div>
    </Drawer>
  );
}
