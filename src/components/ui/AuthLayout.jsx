import { Compass } from "lucide-react";
import Card from "./Card";

/** Connexion et invitation : panneau éditorial à gauche (au-dessus sur mobile), formulaire à droite. */
export default function AuthLayout({ eyebrow, title, description, highlights = [], children }) {
  return (
    <section className="mx-auto grid max-w-4xl gap-4 md:grid-cols-2">
      <div className="hero-panel flex flex-col rounded-[2rem] p-6 sm:p-9">
        <span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary text-primary-foreground"><Compass size={22} aria-hidden="true" /></span>
        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.2em] text-primary">{eyebrow}</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">{title}</h1>
        <p className="mt-3 text-sm leading-6 text-muted">{description}</p>
        {highlights.length > 0 && (
          <ul className="mt-8 space-y-4 md:mt-auto md:pt-8">
            {highlights.map(({ icon: Icon, title: itemTitle, text }) => (
              <li key={itemTitle} className="flex gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-elevated text-primary shadow-soft-sm"><Icon size={17} aria-hidden="true" /></span>
                <span><span className="block text-sm font-semibold text-fg">{itemTitle}</span><span className="block text-xs leading-5 text-muted">{text}</span></span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Card padding="lg" className="flex flex-col justify-center rounded-[2rem]">{children}</Card>
    </section>
  );
}
