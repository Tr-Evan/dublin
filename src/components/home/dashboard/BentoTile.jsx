import { useId } from "react";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import Card from "../../ui/Card";
import cn from "../../ui/cn";
import Skeleton, { LoadingState } from "../../ui/Skeleton";

/** Coque commune des tuiles : en-tête, lien vers la page complète, contenu. */
export default function BentoTile({ icon: Icon, eyebrow, title, to, linkLabel, loading = false, error = "", children, className = "" }) {
  const titleId = useId();
  return (
    <Card as="section" aria-labelledby={titleId} className={cn("flex h-full min-w-0 flex-col gap-4", className)}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary"><Icon size={19} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{eyebrow}</p>
          <h2 id={titleId} className="text-lg font-semibold text-fg">{title}</h2>
        </div>
        {to && (
          <Link to={to} aria-label={linkLabel} title={linkLabel} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-muted transition-colors hover:border-primary-border hover:bg-primary-soft hover:text-primary">
            <ArrowUpRight size={17} aria-hidden="true" />
          </Link>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        {loading ? (
          <LoadingState className="space-y-2">
            <Skeleton className="h-10" />
            <Skeleton className="h-10 w-2/3" />
          </LoadingState>
        ) : children}
      </div>
      {error && <p role="alert" className="rounded-xl bg-[var(--color-danger-soft)] px-3 py-2 text-xs leading-5 text-rose-200">{error}</p>}
    </Card>
  );
}
