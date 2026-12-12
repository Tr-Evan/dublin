import cn from "./cn";

export default function Skeleton({ className = "" }) {
  return <div aria-hidden="true" className={cn("ui-skeleton rounded-xl", className)} />;
}

/** Annonce le chargement aux lecteurs d'écran autour d'une composition de squelettes. */
export function LoadingState({ label = "Chargement…", className = "", children }) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
