import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Check,
  Compass,
  Footprints,
  LockKeyhole,
  LogIn,
  MapPin,
  NotebookPen,
  Plane,
  QrCode,
  Radio,
  Sun,
  Ticket,
  Users,
  Wallet,
  WifiOff,
} from "lucide-react";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import Card from "../ui/Card";
import cn from "../ui/cn";

/* Photographies Unsplash (licence libre), servies au bon format et à la bonne taille par leur CDN. */
const PHOTOS = {
  hero: "1469854523086-cc02fe5d8800",
  explore: "1527631746610-bca00a040d60",
  journal: "1504609773096-104ff2c73ba4",
  budget: "1539635278303-d4002c07eae3",
  vault: "1530521954074-e64f6810b32d",
  closing: "1523906834658-6e24ef2386f9",
};
const WIDTHS = [480, 768, 1080, 1440, 1920];
const photoUrl = (id, width) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${width}&q=70`;

function Photo({ id, alt, sizes, className = "", priority = false, fill = false }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={cn(fill ? "absolute inset-0" : "relative", "overflow-hidden bg-[linear-gradient(135deg,#e9dcc4,#c9d5dc)]", className)}>
      {!failed && (
        <img
          src={photoUrl(id, 1080)}
          srcSet={WIDTHS.map((width) => `${photoUrl(id, width)} ${width}w`).join(", ")}
          sizes={sizes}
          alt={alt}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          onError={() => setFailed(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
    </div>
  );
}

function Reveal({ children, className = "", delay = 0 }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

const glass = "rounded-2xl border border-line bg-elevated/95 shadow-soft-lg backdrop-blur";

/* ---------------------------------------------------------------- Hero */

function HeroMockup() {
  return (
    <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
      <div className="relative ml-auto w-full sm:w-[84%]">
        <Photo id={PHOTOS.hero} priority alt="Un van jaune sur une route du désert, entre des falaises de grès rouge" sizes="(min-width: 1024px) 520px, 90vw" className="aspect-[4/5] rounded-[2rem] shadow-soft-lg" />
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1/2 rounded-b-[2rem] bg-gradient-to-t from-[rgb(30_36_48/0.7)] to-transparent" />
        {/* Titre à droite : les cartes flottantes occupent le bord gauche de la photo. */}
        <div className="absolute bottom-5 left-5 right-5 flex flex-col items-start gap-2 sm:left-[38%] sm:items-end sm:text-right">
          <span className="rounded-full bg-[rgb(255_255_255/0.92)] px-3 py-1.5 text-xs font-bold text-[#1e2430]">J-12</span>
          <p className="text-on-dark text-xs font-semibold uppercase tracking-[0.2em] opacity-80">Road trip · Utah</p>
          <p className="text-on-dark font-display text-2xl font-semibold leading-tight">Canyons & grands espaces</p>
        </div>
        <div className={cn(glass, "absolute right-4 top-4 flex items-center gap-2 px-3 py-2 text-xs font-semibold text-fg")}>
          <Sun size={15} className="text-terracotta" aria-hidden="true" />24° · Moab
        </div>
      </div>

      <div className={cn(glass, "absolute -left-2 top-10 hidden w-64 p-4 sm:block lg:-left-10")}>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Aujourd'hui</p>
        <ul className="mt-3 space-y-3 text-sm">
          {[
            ["09:30", "Petit-déjeuner au Love Muffin", "#d97757"],
            ["11:00", "Arches National Park", "#6b8e78"],
            ["19:30", "Dîner à 600 m de l'hôtel", "#5b7c99"],
          ].map(([time, label, color]) => (
            <li key={time} className="flex items-start gap-3">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
              <span className="min-w-0"><span className="block text-[11px] font-semibold text-muted">{time}</span><span className="block truncate font-medium text-fg">{label}</span></span>
            </li>
          ))}
        </ul>
      </div>

      <div className={cn(glass, "absolute -bottom-6 left-0 hidden w-60 p-4 sm:block lg:-left-6")}>
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Budget du groupe</p>
          <Wallet size={15} className="text-muted" aria-hidden="true" />
        </div>
        <p className="mt-2 font-display text-2xl font-semibold text-fg">1 284 €</p>
        <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-surface">
          <span className="w-[42%] bg-sage" /><span className="w-[33%] bg-ocean" /><span className="w-[25%] bg-terracotta" />
        </div>
        <p className="mt-3 text-xs text-muted">Léa vous doit <span className="font-semibold text-fg">24,50 €</span></p>
      </div>

      <div className={cn(glass, "absolute -right-2 top-[42%] hidden items-center gap-3 p-3 sm:flex lg:-right-6")}>
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary-soft text-primary"><QrCode size={20} aria-hidden="true" /></span>
        <span className="text-xs"><span className="block font-semibold text-fg">3 proches connectés</span><span className="flex items-center gap-1 text-muted"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#2f6b4a]" />En direct</span></span>
      </div>
    </div>
  );
}

function Hero() {
  return (
    <section className="grid items-center gap-14 pb-10 pt-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16 lg:pt-6">
      <Reveal>
        <Badge tone="primary" icon={Compass}>Itinéraires · Carnet · Budget · Billets</Badge>
        <h1 className="mt-6 text-5xl font-semibold leading-[1.02] tracking-tight text-fg sm:text-6xl lg:text-7xl">
          Voyagez l'esprit <em className="font-display italic text-primary">léger</em>.
        </h1>
        <p className="mt-5 font-display text-2xl text-fg/80 sm:text-[1.7rem]">Votre concierge de voyage personnel.</p>
        <p className="mt-4 max-w-xl text-base leading-7 text-muted">
          HeyHans réunit ce qui compte pendant un voyage : les bonnes adresses autour de votre hébergement, le carnet de bord partagé avec vos proches, les comptes du groupe et vos billets, même sans réseau.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button as={Link} to="/admin?mode=signup" icon={ArrowRight} className="min-h-12 px-6 text-base shadow-glow">Commencer un voyage</Button>
          <Button as={Link} to="/admin" variant="secondary" icon={LogIn} iconPosition="start" className="min-h-12 px-6 text-base">Se connecter</Button>
        </div>
        <ul className="mt-9 flex flex-wrap gap-x-6 gap-y-3 text-sm text-muted">
          {[[WifiOff, "Fonctionne hors-ligne"], [QrCode, "Partage par QR code"], [Users, "Pensé pour voyager à plusieurs"]].map(([Icon, label]) => (
            <li key={label} className="flex items-center gap-2"><Icon size={16} className="text-primary" aria-hidden="true" />{label}</li>
          ))}
        </ul>
      </Reveal>
      <Reveal delay={0.12}><HeroMockup /></Reveal>
    </section>
  );
}

/* ------------------------------------------------------------- Piliers */

function ExploreVignette() {
  return (
    <div className={cn(glass, "w-full max-w-[18rem] p-4")}>
      <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary"><Footprints size={13} aria-hidden="true" />Autour de l'hébergement</p>
      <ul className="mt-3 space-y-2.5">
        {[["Café Lumen", "Food", "350 m", "terracotta"], ["Galerie nationale", "Visite", "900 m", "ocean"], ["The Old Stag", "Pub", "1,2 km", "sage"]].map(([name, kind, distance, tone]) => (
          <li key={name} className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium text-fg">{name}</span>
            <span className="flex shrink-0 items-center gap-2"><Badge tone={tone} className="!px-2 !py-0.5 !text-[10px]">{kind}</Badge><span className="text-xs text-muted">{distance}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function JournalVignette() {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://heyhans.app";
  return (
    <div className={cn(glass, "flex w-full max-w-[18rem] items-center gap-4 p-4")}>
      <div className="shrink-0 rounded-xl bg-[#fff] p-2"><QRCodeSVG value={`${origin}/`} size={76} bgColor="#ffffff" fgColor="#1e2430" level="L" /></div>
      <div>
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--color-success-text)]"><Radio size={13} aria-hidden="true" />En direct</p>
        <p className="mt-1 text-sm font-semibold text-fg">Suivez notre voyage</p>
        <p className="mt-1 text-xs leading-5 text-muted">Un scan suffit pour rejoindre le carnet.</p>
      </div>
    </div>
  );
}

function BudgetVignette() {
  return (
    <div className={cn(glass, "w-full max-w-[18rem] p-4")}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Qui doit quoi ?</p>
      <ul className="mt-3 space-y-2.5 text-sm">
        {[["Léa", "vous", "24,50 €"], ["Tom", "Sam", "12,00 €"]].map(([from, to, amount]) => (
          <li key={from} className="flex items-center justify-between gap-3">
            <span className="text-fg"><span className="font-semibold">{from}</span> <ArrowRight size={13} className="inline text-muted" aria-hidden="true" /> {to}</span>
            <span className="font-semibold text-fg">{amount}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-center gap-1.5 rounded-xl bg-[var(--color-success-soft)] px-3 py-2 text-xs font-medium text-[color:var(--color-success-text)]"><Check size={14} aria-hidden="true" />Comptes équilibrés en 2 remboursements</p>
    </div>
  );
}

function VaultVignette() {
  return (
    <div className="w-full max-w-[18rem] space-y-3">
      <div className={cn(glass, "overflow-hidden")}>
        <div className="flex items-center justify-between bg-primary px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary-foreground">
          <span className="flex items-center gap-1.5"><Ticket size={13} aria-hidden="true" />Carte d'embarquement</span><span>EI 520</span>
        </div>
        <div className="flex items-center justify-between px-4 py-3">
          <span><span className="block font-display text-2xl font-semibold text-fg">DUB</span><span className="text-[11px] text-muted">07:45</span></span>
          <Plane size={18} className="text-muted" aria-hidden="true" />
          <span className="text-right"><span className="block font-display text-2xl font-semibold text-fg">CDG</span><span className="text-[11px] text-muted">Porte B12</span></span>
        </div>
      </div>
      <div className={cn(glass, "p-4")}>
        <p className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Checklist <span className="flex items-center gap-1 normal-case tracking-normal text-muted"><WifiOff size={12} aria-hidden="true" />Hors-ligne</span></p>
        <ul className="mt-2.5 space-y-2 text-sm">
          {[["Passeports", true], ["Adaptateur secteur", true], ["Crème solaire", false]].map(([label, done]) => (
            <li key={label} className="flex items-center gap-2.5">
              <span className={cn("grid h-5 w-5 place-items-center rounded-md border", done ? "border-transparent bg-primary text-primary-foreground" : "border-line-strong")}>{done && <Check size={13} aria-hidden="true" />}</span>
              <span className={done ? "text-muted line-through" : "text-fg"}>{label}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const PILLARS = [
  {
    id: "itineraires",
    number: "01",
    icon: MapPin,
    eyebrow: "Itinéraires & découvertes",
    title: "Le meilleur du quartier, à deux pas de votre hébergement.",
    text: "Visites, restaurants, pubs : HeyHans classe chaque adresse par distance depuis là où vous dormez et construit le programme jour par jour avec le groupe.",
    points: ["Lieux triés par distance réelle", "Programme partagé, modifiable par les voyageurs", "Carte et itinéraires en un geste"],
    photo: PHOTOS.explore,
    alt: "Une voyageuse sac au dos dans une ruelle pavée d'une vieille ville italienne",
    Vignette: ExploreVignette,
  },
  {
    id: "carnet",
    number: "02",
    icon: NotebookPen,
    eyebrow: "Carnet de bord & partage en direct",
    title: "Vos proches vivent le voyage avec vous, en temps réel.",
    text: "Photos, récits et étapes publiés au fil de l'eau. Un QR code suffit pour inviter la famille en lecture seule : elle suit l'aventure sans rien pouvoir dérégler.",
    points: ["Carnet illustré publié en direct", "Invitation par QR code ou lien", "Position partagée, uniquement si vous le choisissez"],
    photo: PHOTOS.journal,
    alt: "Carnet de voyage, photos imprimées, appareil photo et boussole sur une table en bois",
    Vignette: JournalVignette,
  },
  {
    id: "budget",
    number: "03",
    icon: Wallet,
    eyebrow: "Budget partagé",
    title: "Les comptes entre amis, sans prise de tête.",
    text: "Chacun note ce qu'il paie, HeyHans calcule qui doit combien à qui, comme un Tricount intégré à votre voyage. Les remboursements se règlent en un geste.",
    points: ["Dépenses partagées ou personnelles", "Équilibre du groupe calculé en direct", "Invisible pour les proches invités"],
    photo: PHOTOS.budget,
    alt: "Un groupe d'amis randonneurs qui rient au pied des Dolomites",
    Vignette: BudgetVignette,
  },
  {
    id: "coffre-fort",
    number: "04",
    icon: LockKeyhole,
    eyebrow: "Coffre-fort & checklist",
    title: "Billets, réservations, check-list : tout est là, même sans réseau.",
    text: "Cartes d'embarquement, vouchers et réservations rangés dans un coffre-fort privé, réservé aux voyageurs. La check-list du groupe reste consultable hors-ligne.",
    points: ["Documents privés, liens d'accès temporaires", "Check-list collaborative", "Disponible hors-ligne, synchronisé au retour du réseau"],
    photo: PHOTOS.vault,
    alt: "Un voyageur détendu dans un aéroport, valise à côté, un avion décolle derrière la vitre",
    Vignette: VaultVignette,
  },
];

function Pillar({ pillar, index }) {
  const reversed = index % 2 === 1;
  const { Vignette, icon: Icon } = pillar;
  return (
    <article id={pillar.id} className="grid scroll-mt-28 items-center gap-10 lg:grid-cols-2 lg:gap-16">
      <Reveal className={cn("relative", reversed && "lg:order-2")}>
        <Photo id={pillar.photo} alt={pillar.alt} sizes="(min-width: 1024px) 560px, 92vw" className="aspect-[4/3] rounded-[2rem] shadow-soft" />
        <div className={cn("relative -mt-16 flex px-4 sm:absolute sm:-bottom-8 sm:mt-0 sm:px-0", reversed ? "sm:-left-6 lg:-left-10" : "justify-end sm:-right-6 lg:-right-10")}>
          <Vignette />
        </div>
      </Reveal>
      <Reveal delay={0.08} className={cn("lg:py-8", reversed && "lg:order-1")}>
        <div className="flex items-center gap-3">
          <span className="font-display text-sm font-semibold text-terracotta">{pillar.number}</span>
          <span className="h-px w-10 bg-line-strong" />
          <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary"><Icon size={14} aria-hidden="true" />{pillar.eyebrow}</span>
        </div>
        <h3 className="mt-5 font-display text-3xl font-semibold leading-tight tracking-tight text-fg sm:text-4xl">{pillar.title}</h3>
        <p className="mt-4 text-base leading-7 text-muted">{pillar.text}</p>
        <ul className="mt-6 space-y-3">
          {pillar.points.map((point) => (
            <li key={point} className="flex items-start gap-3 text-sm text-fg">
              <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-primary-soft text-primary"><Check size={12} aria-hidden="true" /></span>{point}
            </li>
          ))}
        </ul>
      </Reveal>
    </article>
  );
}

/* ---------------------------------------------------- Comment ça marche */

const STEPS = [
  { icon: Compass, title: "Créez le voyage", text: "Une destination, des dates, une couleur. HeyHans prépare l'espace du voyage." },
  { icon: Users, title: "Invitez votre tribu", text: "Chacun reçoit le bon rôle, et donc le bon accès.", roles: true },
  { icon: Plane, title: "Partez, Hans suit", text: "Tout se synchronise entre vous, et reste disponible quand le réseau disparaît." },
];

function HowItWorks() {
  return (
    <section aria-labelledby="landing-steps" className="py-6">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Comment ça marche</p>
        <h2 id="landing-steps" className="mt-3 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Trois étapes, zéro tableur.</h2>
      </Reveal>
      <div className="mt-10 grid gap-4 md:grid-cols-3">
        {STEPS.map(({ icon: Icon, title, text, roles }, index) => (
          <Reveal key={title} delay={index * 0.08}>
            <Card variant={index === 1 ? "hero" : "sand"} padding="lg" className="h-full">
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-elevated text-primary shadow-soft-sm"><Icon size={20} aria-hidden="true" /></span>
                <span className="font-display text-4xl font-semibold text-fg/15">0{index + 1}</span>
              </div>
              <h3 className="mt-5 font-display text-xl font-semibold text-fg">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted">{text}</p>
              {roles && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Badge tone="primary">Organisateur</Badge>
                  <Badge tone="ocean">Voyageur</Badge>
                  <Badge>Proche invité</Badge>
                </div>
              )}
            </Card>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------- Appel final + footer */

function ClosingCta() {
  return (
    <Reveal>
      <section className="relative overflow-hidden rounded-[2.25rem]">
        <Photo id={PHOTOS.closing} alt="" fill sizes="(min-width: 1280px) 1200px, 100vw" />
        <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(100deg,rgb(30_36_48/0.82)_0%,rgb(30_36_48/0.55)_50%,rgb(30_36_48/0.15)_100%)]" />
        <div className="relative max-w-xl px-7 py-16 sm:px-12 sm:py-20">
          <p className="text-on-dark text-xs font-semibold uppercase tracking-[0.2em] opacity-80">Prochaine escale</p>
          <h2 className="text-on-dark mt-3 text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">Votre prochain voyage commence ici.</h2>
          <p className="text-on-dark mt-4 text-base leading-7 opacity-85">Créez votre carnet, invitez vos compagnons de route et laissez Hans veiller sur les détails.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button as={Link} to="/admin?mode=signup" icon={ArrowRight} className="min-h-12 px-6 text-base">Commencer un voyage</Button>
            <Button as={Link} to="/admin" variant="ghost" className="min-h-12 border border-[rgb(255_255_255/0.4)] px-6 text-base !text-[#f8fafc] hover:!bg-[rgb(255_255_255/0.12)]">Se connecter</Button>
          </div>
        </div>
      </section>
    </Reveal>
  );
}

function LandingFooter() {
  return (
    <footer className="mt-24 border-t border-line pt-12">
      <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Link to="/" className="inline-flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-primary-soft text-primary"><Compass size={20} aria-hidden="true" /></span>
            <span className="font-display text-2xl font-semibold text-fg">HeyHans</span>
          </Link>
          <p className="mt-4 max-w-sm font-display text-lg italic leading-7 text-fg/75">« Le voyage commence bien avant le départ, et continue longtemps après. »</p>
          <p className="mt-3 text-sm text-muted">Votre concierge de voyage personnel.</p>
        </div>
        <nav aria-label="Fonctionnalités">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-fg">Le produit</p>
          <ul className="mt-4 space-y-2.5 text-sm">
            {PILLARS.map((pillar) => (
              <li key={pillar.id}><a href={`#${pillar.id}`} className="text-muted transition hover:text-primary">{pillar.eyebrow}</a></li>
            ))}
          </ul>
        </nav>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-fg">Votre espace</p>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li><Link to="/admin" className="text-muted transition hover:text-primary">Se connecter</Link></li>
            <li className="text-muted">Invité à un voyage ? Ouvrez simplement le lien ou scannez le QR code reçu.</li>
          </ul>
        </div>
      </div>
      <div className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-line py-6 text-xs text-muted">
        <p>© {new Date().getFullYear()} HeyHans · Fait avec soin pour les voyageurs.</p>
        <p>Photographies : <a href="https://unsplash.com/" target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-2 hover:text-primary">Unsplash</a></p>
      </div>
    </footer>
  );
}

/** Page d'accueil des visiteurs non connectés. */
export default function Landing() {
  return (
    <div className="mx-auto max-w-6xl">
      <Hero />
      <section aria-labelledby="landing-pillars" className="mt-24 sm:mt-32">
        <Reveal className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Tout votre voyage, au même endroit</p>
          <h2 id="landing-pillars" className="mt-3 text-3xl font-semibold tracking-tight text-fg sm:text-5xl">Un concierge qui pense à tout, pour que vous n'y pensiez plus.</h2>
        </Reveal>
        <div className="mt-16 space-y-24 sm:space-y-32">
          {PILLARS.map((pillar, index) => <Pillar key={pillar.id} pillar={pillar} index={index} />)}
        </div>
      </section>
      <div className="mt-28 sm:mt-36"><HowItWorks /></div>
      <div className="mt-20"><ClosingCta /></div>
      <LandingFooter />
    </div>
  );
}
