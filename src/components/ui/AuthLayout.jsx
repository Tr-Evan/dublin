import { Compass } from "lucide-react";
import cn from "./cn";
import Card from "./Card";

function Highlights({ items, className }) {
  if (!items.length) return null;
  return (
    <ul className={cn("space-y-4", className)}>
      {items.map(({ icon: Icon, title: itemTitle, text }) => (
        <li key={itemTitle} className="flex gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-elevated text-primary shadow-soft-sm"><Icon size={17} aria-hidden="true" /></span>
          <span><span className="block text-sm font-semibold text-fg">{itemTitle}</span><span className="block text-xs leading-5 text-muted">{text}</span></span>
        </li>
      ))}
    </ul>
  );
}

// Sur téléphone, le formulaire doit apparaître dès le premier écran : présentation compacte,
// avantages déplacés sous le formulaire. Mise en page en deux colonnes inchangée dès `md`.
export default function AuthLayout({ eyebrow, title, description, highlights = [], children }) {
  return (
    <section className="mx-auto grid max-w-4xl gap-4 md:grid-cols-2">
      <div className="hero-panel flex flex-col rounded-[2rem] p-5 sm:p-9">
        <span className="hidden h-12 w-12 place-items-center rounded-2xl bg-primary text-primary-foreground sm:grid"><Compass size={22} aria-hidden="true" /></span>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary sm:mt-6">{eyebrow}</p>
        <h1 className="mt-2 break-words text-2xl font-semibold tracking-tight text-fg sm:mt-3 sm:text-4xl">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-muted sm:mt-3">{description}</p>
        <Highlights items={highlights} className="mt-8 hidden md:mt-auto md:block md:pt-8" />
      </div>
      <Card padding="lg" className="flex flex-col justify-center rounded-[2rem]">{children}</Card>
      <Highlights items={highlights} className="px-2 pt-2 md:hidden" />
    </section>
  );
}
