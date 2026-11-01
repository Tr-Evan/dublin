import { useState } from "react";
import { Copy, LoaderCircle, QrCode, Share2, Users } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useTrip } from "../../contexts/TripContext";
import Button from "../ui/Button";
import { supabase } from "../../services/supabaseClient";

const inviteRoles = [
  { role: "traveler", title: "Co-voyageur", description: "Peut consulter et contribuer au voyage.", icon: Share2 },
  { role: "relative", title: "Proche / observateur", description: "Peut consulter le voyage en lecture seule.", icon: Users },
];

export default function ShareTrip() {
  const { trip, tripId, role } = useTrip();
  const [invitations, setInvitations] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copiedRole, setCopiedRole] = useState("");

  async function generateInvitations() {
    if (!supabase) {
      setError("Configurez Supabase pour créer des invitations.");
      return;
    }
    setBusy(true);
    setError("");
    const nextInvitations = { ...invitations };
    const failures = [];

    for (const { role: inviteRole } of inviteRoles) {
      const { data, error: inviteError } = await supabase.rpc("create_trip_invitation", {
        p_trip_id: tripId,
        p_role: inviteRole,
      });
      if (inviteError) {
        failures.push(`${inviteRole} : ${inviteError.message}`);
        continue;
      }
      const invitation = Array.isArray(data) ? data[0] : data;
      if (!invitation?.token) {
        failures.push(`${inviteRole} : Supabase n'a pas retourné de token.`);
        continue;
      }
      nextInvitations[inviteRole] = {
        url: `${window.location.origin}/join/${invitation.token}`,
        expiresAt: invitation.expires_at,
      };
      setInvitations({ ...nextInvitations });
    }

    if (failures.length) setError(`Certaines invitations n'ont pas pu être créées. ${failures.join(" · ")}`);
    setBusy(false);
  }

  async function copyInvitation(roleToCopy, url) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedRole(roleToCopy);
      window.setTimeout(() => setCopiedRole(""), 2000);
    } catch (copyError) {
      setError(`Impossible de copier le lien : ${copyError.message}`);
    }
  }

  if (role !== "admin") {
    return <p role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">Seuls les administrateurs du voyage peuvent créer des invitations.</p>;
  }

  return (
    <section className="mx-auto max-w-4xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Partager le voyage</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">Inviter des participants</h1>
        <p className="mt-2 text-sm text-slate-400">Créez un lien différent selon le niveau d’accès souhaité pour « {trip.title} ».</p>
      </header>

      <div className="glass-card rounded-3xl p-5 sm:p-7">
        <div className="flex items-start gap-3">
          <QrCode size={20} className="mt-0.5 shrink-0 text-primary" />
          <p className="text-sm leading-6 text-slate-300">Chaque lien contient un token unique, valable 30 jours. Une invitation détermine le rôle attribué après connexion ou création du compte.</p>
        </div>
        <Button className="mt-5" icon={busy ? LoaderCircle : Share2} disabled={busy} onClick={() => void generateInvitations()}>
          {busy ? "Création des liens…" : invitations.traveler || invitations.relative ? "Générer de nouveaux liens" : "Générer les deux invitations"}
        </Button>
      </div>

      {error && <p role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{error}</p>}

      <div className="grid gap-4 md:grid-cols-2">
        {inviteRoles.map(({ role: inviteRole, title, description, icon: Icon }) => {
          const invitation = invitations[inviteRole];
          return (
            <article key={inviteRole} className="glass-card rounded-3xl p-5">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary-soft text-primary"><Icon size={18} /></span>
                <div><h2 className="font-semibold text-white">{title}</h2><p className="mt-1 text-xs text-slate-400">{description}</p></div>
              </div>
              {invitation ? (
                <div className="mt-5 flex flex-col items-center gap-4">
                  <QRCodeSVG value={invitation.url} size={176} level="M" includeMargin aria-label={`QR code d'invitation ${title}`} />
                  <p className="w-full break-all rounded-xl border border-white/10 bg-black/20 p-3 text-xs text-slate-300">{invitation.url}</p>
                  <p className="text-xs text-muted">Valable jusqu’au {new Date(invitation.expiresAt).toLocaleDateString("fr-FR")}.</p>
                  <Button type="button" variant="secondary" icon={Copy} onClick={() => void copyInvitation(inviteRole, invitation.url)} className="w-full">
                    {copiedRole === inviteRole ? "Lien copié" : "Copier le lien"}
                  </Button>
                </div>
              ) : <p className="mt-5 text-sm text-slate-500">Le lien apparaîtra ici après génération.</p>}
            </article>
          );
        })}
      </div>
    </section>
  );
}
