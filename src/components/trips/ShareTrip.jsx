import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, Download, QrCode, Send, Share2, Trash2, UserPlus, Users } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useAdminAuth } from "../../auth/AdminAuth";
import { useTrip } from "../../contexts/TripContext";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import Card from "../ui/Card";
import EmptyState from "../ui/EmptyState";
import PageHeader from "../ui/PageHeader";
import Skeleton, { LoadingState } from "../ui/Skeleton";
import { removeTripChangesChannel, subscribeToTripChanges } from "../../services/realtimeService";
import { getTripMembers } from "../../services/tripMembersService";
import { ROLE_LABELS, ROLE_TONES } from "../../utils/roles";
import { supabase } from "../../services/supabaseClient";
import getErrorMessage from "../../utils/getErrorMessage";

const inviteRoles = [
  { role: "traveler", title: "Co-voyageur", description: "Participe au voyage avec vous.", icon: Share2 },
  { role: "relative", title: "Proche", description: "Suit le voyage sans rien pouvoir modifier.", icon: Users },
];

function downloadQrCode(container, filename) {
  const svg = container?.querySelector("svg");
  if (!svg) return;
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Membres actuels du voyage, actualisés quand quelqu'un rejoint. */
function TripMembers() {
  const { tripId } = useTrip();
  const { session } = useAdminAuth();
  const [result, setResult] = useState({ tripId, members: [], loading: true, error: "" });
  const isCurrent = result.tripId === tripId;

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const members = await getTripMembers(tripId);
        if (active) setResult({ tripId, members, loading: false, error: "" });
      } catch (loadError) {
        if (active) setResult({ tripId, members: [], loading: false, error: `Impossible de charger les membres. ${getErrorMessage(loadError)}` });
      }
    };
    void refresh();
    const channel = subscribeToTripChanges("share-members", tripId, ["trip_members"], () => void refresh());
    return () => {
      active = false;
      removeTripChangesChannel(channel);
    };
  }, [tripId]);

  const members = isCurrent ? result.members : [];

  return (
    <section aria-labelledby="members-title">
      <h2 id="members-title" className="text-xl font-semibold text-fg">Membres du voyage {members.length > 0 && <span className="font-sans text-sm font-medium text-muted">{members.length}</span>}</h2>
      {result.error && <Alert tone="error" className="mt-4">{result.error}</Alert>}
      {!isCurrent || result.loading ? (
        <LoadingState label="Chargement des membres…" className="mt-4 grid gap-3 sm:grid-cols-2"><Skeleton className="h-16 rounded-2xl" /><Skeleton className="h-16 rounded-2xl" /></LoadingState>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {members.map((member) => (
            <Card as="li" key={member.user_id} padding="none" className="flex items-center gap-3 p-4">
              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold uppercase text-primary">{member.display_name.charAt(0)}</span>
              <p className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{member.display_name}{member.user_id === session?.user?.id ? " · vous" : ""}</p>
              <Badge tone={ROLE_TONES[member.role]} className="px-2.5 py-1">{ROLE_LABELS[member.role] ?? member.role}</Badge>
            </Card>
          ))}
        </ul>
      )}
    </section>
  );
}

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
    if (!supabase) throw new Error("Les invitations sont momentanément indisponibles.");
    if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
    if (role !== "admin") throw new Error("Seul l'organisateur du séjour peut consulter les invitations.");
    const { data, error: loadError } = await supabase.rpc("list_trip_invitations", { p_trip_id: tripId });
    if (loadError?.code === "PGRST202" || loadError?.status === 404) {
      console.warn("Fonction list_trip_invitations absente : exécuter supabase/repair_share_trip_rpc.sql.", loadError);
      throw new Error("Les invitations ne sont pas encore disponibles. Signalez-le à la personne qui gère HeyHans.");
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
      setError("Les invitations sont momentanément indisponibles. Réessayez un peu plus tard.");
      return;
    }
    setBusy(true);
    setError("");
    const nextInvitations = { ...invitations };
    const failures = [];
    try {
      for (const { role: inviteRole, title: inviteTitle } of inviteRoles) {
        const { data, error: inviteError } = await supabase.rpc("create_trip_invitation", {
          p_trip_id: tripId,
          p_role: inviteRole,
        });
        if (inviteError) {
          failures.push(`${inviteTitle} : ${getErrorMessage(inviteError)}`);
          continue;
        }
        const invitation = Array.isArray(data) ? data[0] : data;
        if (!invitation?.id || !invitation?.token) {
          failures.push(`${inviteTitle} : le lien n'a pas pu être créé.`);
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
      setError(`Impossible de désactiver cette invitation. ${getErrorMessage(revokeError)}`);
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

  async function shareInvitation(roleTitle, url) {
    try {
      await navigator.share({ title: trip.title, text: `Rejoignez « ${trip.title} » sur HeyHans (${roleTitle}).`, url });
    } catch (shareError) {
      // Fermer la feuille de partage n'est pas une erreur.
      if (shareError.name !== "AbortError") setError(`Impossible de partager le lien : ${getErrorMessage(shareError)}`);
    }
  }

  if (role !== "admin") {
    return <p role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">Seul l'organisateur du séjour peut créer des invitations.</p>;
  }

  const canShare = typeof navigator.share === "function";

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <PageHeader
        eyebrow="Liens d'invitation privés"
        icon={QrCode}
        title="Inviter vos compagnons de voyage"
        description={`Un lien pour les voyageurs, un autre pour les proches de « ${trip.title} ».`}
        actions={<Button icon={UserPlus} iconPosition="start" loading={busy} onClick={() => void generateInvitations()}>{busy ? "Création des liens…" : invitations.traveler || invitations.relative ? "Créer de nouveaux liens" : "Créer les deux invitations"}</Button>}
      />

      {error && <Alert tone="error">{error}</Alert>}

      <TripMembers />

      <section aria-label="QR codes d'invitation" className="grid gap-4 md:grid-cols-2">
        {inviteRoles.map(({ role: inviteRole, title, description, icon: Icon }) => {
          const invitation = invitations[inviteRole];
          return (
            <Card as="article" key={inviteRole} padding="lg" className="flex flex-col">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary"><Icon size={18} aria-hidden="true" /></span>
                <div><h2 className="text-lg font-semibold text-fg">{title}</h2><p className="text-xs text-muted">{description}</p></div>
              </div>
              {invitation ? (
                <div className="mt-5 flex flex-col items-center gap-3">
                  {/* Fond blanc fixe : le QR reste lisible en thème sombre. */}
                  <div id={`qr-${inviteRole}`} className="rounded-3xl border border-line bg-[#fff] p-3">
                    <QRCodeSVG value={invitation.url} size={192} level="M" includeMargin aria-label={`QR code d'invitation ${title}`} />
                  </div>
                  <p className="w-full break-all rounded-xl border border-line bg-surface p-3 text-xs text-muted">{invitation.url}</p>
                  <p className="text-xs text-muted">Valable jusqu’au {new Date(invitation.expiresAt).toLocaleDateString("fr-FR")}.</p>
                  <div className="flex w-full flex-wrap gap-2">
                    <Button type="button" icon={Copy} iconPosition="start" className="flex-1" onClick={() => void copyInvitation(inviteRole, invitation.url)}>{copiedRole === inviteRole ? "Lien copié" : "Copier le lien"}</Button>
                    {canShare && <Button type="button" variant="secondary" icon={Send} iconPosition="start" className="flex-1" onClick={() => void shareInvitation(title, invitation.url)}>Partager</Button>}
                    <Button type="button" variant="secondary" size="icon" icon={Download} aria-label={`Télécharger le QR code ${title}`} title="Télécharger le QR code" onClick={() => downloadQrCode(document.getElementById(`qr-${inviteRole}`), `heyhans-invitation-${inviteRole}.svg`)} />
                  </div>
                </div>
              ) : (
                <div className="mt-5 grid flex-1 place-items-center rounded-3xl border border-dashed border-line-strong p-8 text-center text-sm text-muted">
                  <QrCode size={32} aria-hidden="true" className="mb-3 text-primary" />
                  Le QR code apparaîtra ici dès que les liens seront créés.
                </div>
              )}
            </Card>
          );
        })}
      </section>

      <Alert icon={Share2}>Chaque lien d’invitation privé est valable 30 jours. La personne invitée se connecte ou crée son compte ; si elle fait déjà partie du voyage, son rôle ne change pas. Par sécurité, un lien ne peut plus être affiché une fois la page quittée, mais vous pouvez le désactiver ci-dessous.</Alert>

      <section aria-labelledby="active-title">
        <h2 id="active-title" className="text-xl font-semibold text-fg">Invitations actives</h2>
        <p className="mt-1 text-sm leading-6 text-muted">Les liens expirés ou désactivés n’apparaissent pas. Désactiver un lien empêche toute nouvelle personne de rejoindre le voyage avec lui.</p>
        {loadingInvitations ? <LoadingState label="Chargement des invitations…" className="mt-4"><Skeleton className="h-16 rounded-2xl" /></LoadingState>
          : activeInvitations.length ? <Card as="ul" padding="none" className="mt-4 divide-y divide-line">
            {activeInvitations.map((invitation) => {
              const label = inviteRoles.find((item) => item.role === invitation.role)?.title ?? invitation.role;
              const generated = invitations[invitation.role]?.id === invitation.id;
              return <li key={invitation.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-fg">{label}</p>
                  <p className="mt-1 text-xs text-muted">Expire le {new Date(invitation.expires_at).toLocaleDateString("fr-FR")} · {generated ? "QR code affiché ci-dessus" : "ce lien ne peut plus être affiché"}</p>
                </div>
                <Button type="button" size="sm" variant="secondary" icon={Trash2} iconPosition="start" loading={revokingId === invitation.id} disabled={Boolean(revokingId) || busy} onClick={() => void revokeInvitation(invitation)}>{revokingId === invitation.id ? "Désactivation…" : "Désactiver"}</Button>
              </li>;
            })}
          </Card>
          : <EmptyState className="mt-4" icon={Users} title="Aucune invitation active." />}
      </section>
    </div>
  );
}
