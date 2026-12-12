import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, LoaderCircle, QrCode, Share2, Trash2, Users } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useTrip } from "../../contexts/TripContext";
import Button from "../ui/Button";
import { supabase } from "../../services/supabaseClient";
import getErrorMessage from "../../utils/getErrorMessage";

const inviteRoles = [
  { role: "traveler", title: "Co-voyageur", description: "Peut consulter et contribuer au voyage.", icon: Share2 },
  { role: "relative", title: "Proche / observateur", description: "Peut consulter le voyage en lecture seule.", icon: Users },
];

export default function ShareTrip() {
  const { trip, tripId, role } = useTrip();
  const [invitations, setInvitations] = useState({});
  const [activeInvitations, setActiveInvitations] = useState([]);
  const [loadingInvitations, setLoadingInvitations] = useState(true);
  const [busy, setBusy] = useState(false);
  const [revokingId, setRevokingId] = useState("");
  const [error, setError] = useState("");
  const [copiedRole, setCopiedRole] = useState("");
  const requestId = useRef(0);

  const loadInvitations = useCallback(async () => {
    if (!supabase) throw new Error("Configurez Supabase pour consulter les invitations.");
    if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
    if (role !== "admin") throw new Error("Seuls les administrateurs peuvent consulter les invitations.");
    const { data, error: loadError } = await supabase.rpc("list_trip_invitations", { p_trip_id: tripId });
    if (loadError?.code === "PGRST202" || loadError?.status === 404) {
      throw new Error("La fonction list_trip_invitations manque sur Supabase. Exécutez supabase/repair_share_trip_rpc.sql dans le SQL Editor.");
    }
    if (loadError) throw new Error(getErrorMessage(loadError));
    return Array.isArray(data) ? data : [];
  }, [role, tripId]);

  useEffect(() => {
    if (role !== "admin" || !tripId) {
      setActiveInvitations([]);
      setLoadingInvitations(false);
      return undefined;
    }
    const request = ++requestId.current;
    setLoadingInvitations(true);
    setError("");
    loadInvitations()
      .then((rows) => {
        if (request === requestId.current) setActiveInvitations(rows);
      })
      .catch((loadError) => {
        if (request === requestId.current) setError(`Impossible de charger les invitations actives. ${getErrorMessage(loadError)}`);
      })
      .finally(() => {
        if (request === requestId.current) setLoadingInvitations(false);
      });
    return () => { requestId.current += 1; };
  }, [loadInvitations, role, tripId]);

  async function generateInvitations() {
    if (!supabase) {
      setError("Configurez Supabase pour créer des invitations.");
      return;
    }
    setBusy(true);
    setError("");
    const nextInvitations = { ...invitations };
    const failures = [];
    try {
      for (const { role: inviteRole } of inviteRoles) {
        const { data, error: inviteError } = await supabase.rpc("create_trip_invitation", {
          p_trip_id: tripId,
          p_role: inviteRole,
        });
        if (inviteError) {
          failures.push(`${inviteRole} : ${getErrorMessage(inviteError)}`);
          continue;
        }
        const invitation = Array.isArray(data) ? data[0] : data;
        if (!invitation?.id || !invitation?.token) {
          failures.push(`${inviteRole} : Supabase n'a pas retourné de token.`);
          continue;
        }
        nextInvitations[inviteRole] = {
          id: invitation.id,
          url: `${window.location.origin}/join/${invitation.token}`,
          expiresAt: invitation.expires_at,
        };
        setInvitations({ ...nextInvitations });
      }

      try {
        setActiveInvitations(await loadInvitations());
      } catch (loadError) {
        failures.push(`Actualisation : ${getErrorMessage(loadError)}`);
      }
      if (failures.length) setError(`Certaines invitations n'ont pas pu être créées. ${failures.join(" · ")}`);
    } catch (generationError) {
      setError(`La création des invitations a échoué. ${getErrorMessage(generationError)}`);
    } finally {
      setBusy(false);
    }
  }

  async function revokeInvitation(invitation) {
    setRevokingId(invitation.id);
    setError("");
    try {
      const { error: revokeError } = await supabase.rpc("revoke_trip_invitation", {
        p_trip_id: tripId,
        p_invitation_id: invitation.id,
      });
      if (revokeError) throw revokeError;
      setActiveInvitations((current) => current.filter((entry) => entry.id !== invitation.id));
      setInvitations((current) => {
        const roleInvitation = current[invitation.role];
        if (roleInvitation?.id !== invitation.id) return current;
        const next = { ...current };
        delete next[invitation.role];
        return next;
      });
    } catch (revokeError) {
      setError(`Impossible de révoquer cette invitation. ${getErrorMessage(revokeError)}`);
    } finally {
      setRevokingId("");
    }
  }

  async function copyInvitation(roleToCopy, url) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedRole(roleToCopy);
      window.setTimeout(() => setCopiedRole(""), 2000);
    } catch (copyError) {
      setError(`Impossible de copier le lien : ${getErrorMessage(copyError)}`);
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
          <p className="text-sm leading-6 text-slate-300">Chaque lien contient un token unique, valable 30 jours. L’invité doit se connecter ou créer un compte si l’inscription Auth est activée. Si l’utilisateur est déjà membre, son rôle existant est conservé. Le token n’est jamais stocké en clair : les liens générés ne peuvent plus être affichés après rechargement, mais peuvent être révoqués ici.</p>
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

      <section className="glass-card space-y-4 rounded-3xl p-5 sm:p-7">
        <div>
          <h2 className="text-lg font-semibold text-white">Invitations actives</h2>
          <p className="mt-1 text-sm leading-6 text-slate-400">Les liens expirés ou révoqués ne sont pas listés. Révoquer un lien empêche toute nouvelle adhésion avec ce token.</p>
        </div>
        {loadingInvitations ? <p className="text-sm text-slate-400">Chargement des invitations…</p>
          : activeInvitations.length ? <ul className="space-y-3">
            {activeInvitations.map((invitation) => {
              const label = inviteRoles.find((item) => item.role === invitation.role)?.title ?? invitation.role;
              const generated = invitations[invitation.role]?.id === invitation.id ? invitations[invitation.role] : null;
              return <li key={invitation.id} className="flex flex-col gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-white">{label}</p>
                  <p className="mt-1 text-xs text-slate-400">Expire le {new Date(invitation.expires_at).toLocaleDateString("fr-FR")}</p>
                  {generated
                    ? <div className="mt-3 flex flex-wrap items-center gap-3"><QRCodeSVG value={generated.url} size={88} level="M" includeMargin aria-label={`QR code d'invitation ${label}`} /><span className="min-w-0 flex-1 break-all text-xs text-slate-300">{generated.url}</span><Button type="button" variant="secondary" icon={Copy} onClick={() => void copyInvitation(invitation.role, generated.url)}>{copiedRole === invitation.role ? "Lien copié" : "Copier"}</Button></div>
                    : <p className="mt-2 text-xs text-slate-500">Le lien secret n’est plus disponible sur cet appareil. Révoquez-le si nécessaire et créez-en un nouveau.</p>}
                </div>
                <Button type="button" variant="secondary" icon={revokingId === invitation.id ? LoaderCircle : Trash2} disabled={Boolean(revokingId) || busy} onClick={() => void revokeInvitation(invitation)}>{revokingId === invitation.id ? "Révocation…" : "Révoquer"}</Button>
              </li>;
            })}
          </ul>
          : <p className="rounded-2xl border border-dashed border-white/10 p-4 text-sm text-slate-400">Aucune invitation active.</p>}
      </section>
    </section>
  );
}
