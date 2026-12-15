import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Inbox, QrCode, Send, Share2, Trash2, UserMinus, UserPlus, Users, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useAdminAuth } from "../../auth/AdminAuth";
import { useTrip } from "../../contexts/TripContext";
import Alert from "../ui/Alert";
import Avatar from "../ui/Avatar";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import Card from "../ui/Card";
import EmptyState from "../ui/EmptyState";
import InfoTip from "../ui/InfoTip";
import PageHeader from "../ui/PageHeader";
import Skeleton, { LoadingState } from "../ui/Skeleton";
import { useToast } from "../ui/Toast";
import { removeTripChangesChannel, subscribeToTripChanges } from "../../services/realtimeService";
import {
  getMemberActionErrorMessage,
  getPendingAccessRequests,
  getTripMembers,
  isMissingAccessSchema,
  removeTripMember,
  reviewAccessRequest,
} from "../../services/tripMembersService";
import { ROLE_LABELS, ROLE_TONES } from "../../utils/roles";
import { supabase } from "../../services/supabaseClient";
import getErrorMessage from "../../utils/getErrorMessage";

const inviteRoles = [
  { role: "traveler", title: "Co-voyageur", description: "Participe au voyage avec vous.", icon: Share2 },
  { role: "relative", title: "Proche", description: "Suit le carnet et la carte, sans compte, après votre accord.", icon: Users },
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

function SectionTitle({ id, title, count, info }) {
  return (
    <div className="flex items-center gap-1">
      <h2 id={id} className="text-xl font-semibold text-fg">{title} {count > 0 && <span className="font-sans text-sm font-medium text-muted">{count}</span>}</h2>
      {info && <InfoTip label={`À propos : ${title}`}>{info}</InfoTip>}
    </div>
  );
}

function removalMessage(member) {
  return member.role === "relative"
    ? `Retirer l'accès de « ${member.display_name} » ? Cette personne ne verra plus le carnet de bord ni la carte de ce voyage.`
    : `Retirer « ${member.display_name} » du voyage ? Ses souvenirs du journal, les lieux et documents qu'elle a ajoutés et sa position partagée seront supprimés. Cette action est définitive.`;
}

/**
 * Espace unique des accès du voyage : demandes des proches sans compte (accepter / refuser)
 * et membres actifs (retirer). Actualisé en temps réel, isolé par `trip_id`.
 */
function TripAccess() {
  const { tripId } = useTrip();
  const { session } = useAdminAuth();
  const { toast } = useToast();
  // `requests: null` : demandes indisponibles (script SQL des proches invités pas encore appliqué).
  const [result, setResult] = useState({ tripId, members: [], requests: [], loading: true, error: "" });
  const [pendingAction, setPendingAction] = useState("");
  const isCurrent = result.tripId === tripId;

  const refresh = useCallback(async () => {
    try {
      const [members, requests] = await Promise.all([
        getTripMembers(tripId),
        getPendingAccessRequests(tripId).catch((requestsError) => {
          if (!isMissingAccessSchema(requestsError)) throw requestsError;
          console.warn("Table trip_access_requests absente : exécuter supabase/add_guest_relative_access.sql.", requestsError);
          return null;
        }),
      ]);
      return { tripId, members, requests, loading: false, error: "" };
    } catch (loadError) {
      return { tripId, members: [], requests: [], loading: false, error: `Impossible de charger les accès du voyage. ${getErrorMessage(loadError)}` };
    }
  }, [tripId]);

  useEffect(() => {
    let active = true;
    const load = () => refresh().then((next) => { if (active) setResult(next); });
    void load();
    const channel = subscribeToTripChanges("share-access", tripId, ["trip_members", "trip_access_requests"], () => void load());
    return () => {
      active = false;
      removeTripChangesChannel(channel);
    };
  }, [refresh, tripId]);

  async function runAction(key, action, successMessage) {
    setPendingAction(key);
    try {
      await action();
      toast(successMessage, { tone: "success" });
    } catch (actionError) {
      toast(getMemberActionErrorMessage(actionError), { tone: "error", duration: 0 });
    } finally {
      setResult(await refresh());
      setPendingAction("");
    }
  }

  function review(request, approve) {
    void runAction(
      `request:${request.id}`,
      () => reviewAccessRequest(tripId, request.id, approve),
      approve ? `${request.display_name} peut maintenant suivre le voyage.` : `La demande de ${request.display_name} a été refusée.`,
    );
  }

  function remove(member) {
    if (!window.confirm(removalMessage(member))) return;
    void runAction(`member:${member.user_id}`, () => removeTripMember(tripId, member.user_id), `${member.display_name} n'a plus accès au voyage.`);
  }

  const members = isCurrent ? result.members : [];
  const requests = isCurrent ? result.requests : [];
  const loading = !isCurrent || result.loading;
  const groups = [
    { key: "crew", title: "Organisation & co-voyageurs", items: members.filter((member) => member.role !== "relative") },
    { key: "relatives", title: "Proches", items: members.filter((member) => member.role === "relative") },
  ];

  return (
    <>
      {result.error && <Alert tone="error">{result.error}</Alert>}

      {requests !== null && (
        <section aria-labelledby="requests-title">
          <SectionTitle id="requests-title" title="Demandes en attente" count={requests.length} info="Les proches qui ouvrent un lien « Proche » peuvent demander l'accès avec un simple pseudonyme, sans compte. Ils ne voient rien du voyage tant que vous n'avez pas accepté." />
          {loading ? <LoadingState label="Chargement des demandes…" className="mt-4"><Skeleton className="h-16 rounded-2xl" /></LoadingState>
            : requests.length ? (
              <ul className="mt-4 space-y-3">
                {requests.map((request) => {
                  const busy = pendingAction === `request:${request.id}`;
                  return (
                    <Card as="li" key={request.id} padding="none" className="flex flex-col gap-3 border-primary-border p-4 sm:flex-row sm:items-center">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <Avatar name={request.display_name} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-fg">{request.display_name}</p>
                          <p className="text-xs text-muted">Proche sans compte · demande du {new Date(request.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</p>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button type="button" size="sm" icon={Check} iconPosition="start" loading={busy} disabled={Boolean(pendingAction)} onClick={() => review(request, true)}>Accepter</Button>
                        <Button type="button" size="sm" variant="danger" icon={X} iconPosition="start" disabled={Boolean(pendingAction)} onClick={() => review(request, false)}>Refuser</Button>
                      </div>
                    </Card>
                  );
                })}
              </ul>
            ) : <EmptyState className="mt-4" icon={Inbox} title="Aucune demande en attente." />}
        </section>
      )}

      <section aria-labelledby="members-title" className="space-y-5">
        <SectionTitle id="members-title" title="Membres & proches actifs" count={members.length} info="Retirer une personne révoque immédiatement son accès au voyage. L'organisateur ne peut pas être retiré." />
        {loading ? (
          <LoadingState label="Chargement des membres…" className="grid gap-3 sm:grid-cols-2"><Skeleton className="h-16 rounded-2xl" /><Skeleton className="h-16 rounded-2xl" /></LoadingState>
        ) : groups.map(({ key, title, items }) => (
          <div key={key}>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{title} · {items.length}</h3>
            {items.length ? (
              <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {items.map((member) => {
                  const self = member.user_id === session?.user?.id;
                  const removable = member.role !== "admin" && !self;
                  return (
                    <Card as="li" key={member.user_id} padding="none" className="flex items-center gap-3 p-4">
                      <Avatar name={member.display_name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-fg">{member.display_name}{self ? " · vous" : ""}</p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          <Badge tone={ROLE_TONES[member.role]} className="px-2 py-0.5">{ROLE_LABELS[member.role] ?? member.role}</Badge>
                          {member.guest && <Badge className="px-2 py-0.5">Sans compte</Badge>}
                        </div>
                      </div>
                      {removable && <Button type="button" size="sm" variant="ghost" icon={UserMinus} iconPosition="start" loading={pendingAction === `member:${member.user_id}`} disabled={Boolean(pendingAction)} onClick={() => remove(member)} aria-label={`Retirer ${member.display_name}`}>Retirer</Button>}
                    </Card>
                  );
                })}
              </ul>
            ) : <p className="mt-3 text-sm text-muted">{key === "relatives" ? "Aucun proche pour l'instant : partagez le lien « Proche » ci-dessous." : "Personne d'autre pour l'instant."}</p>}
          </div>
        ))}
      </section>
    </>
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
        eyebrow="Invitations, demandes et membres"
        icon={QrCode}
        title="Gérer les accès du voyage"
        info="Chaque lien privé est valable 30 jours. Un co-voyageur se connecte ou crée son compte. Un proche peut aussi demander l'accès avec un simple pseudonyme : vous acceptez ou refusez sa demande ici."
        actions={<Button icon={UserPlus} iconPosition="start" loading={busy} onClick={() => void generateInvitations()}>{busy ? "Création des liens…" : invitations.traveler || invitations.relative ? "Créer de nouveaux liens" : "Créer les deux invitations"}</Button>}
      />

      {error && <Alert tone="error">{error}</Alert>}

      <TripAccess />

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
                  <p className="text-xs text-muted">Valable jusqu’au {new Date(invitation.expiresAt).toLocaleDateString("fr-FR")} · affiché cette fois seulement.</p>
                  <div className="flex w-full flex-wrap gap-2">
                    <Button type="button" icon={Copy} iconPosition="start" className="flex-1" onClick={() => void copyInvitation(inviteRole, invitation.url)}>{copiedRole === inviteRole ? "Lien copié" : "Copier le lien"}</Button>
                    {canShare && <Button type="button" variant="secondary" icon={Send} iconPosition="start" className="flex-1" onClick={() => void shareInvitation(title, invitation.url)}>Partager</Button>}
                    <Button type="button" variant="secondary" size="icon" icon={Download} aria-label={`Télécharger le QR code ${title}`} title="Télécharger le QR code" onClick={() => downloadQrCode(document.getElementById(`qr-${inviteRole}`), `heyhans-invitation-${inviteRole}.svg`)} />
                  </div>
                </div>
              ) : (
                <div className="mt-5 grid flex-1 place-items-center rounded-3xl border border-dashed border-line-strong p-8 text-center text-sm text-muted">
                  <QrCode size={32} aria-hidden="true" className="mb-3 text-primary" />
                  QR code après création.
                </div>
              )}
            </Card>
          );
        })}
      </section>

      <section aria-labelledby="active-title">
        <div className="flex items-center gap-1">
          <h2 id="active-title" className="text-xl font-semibold text-fg">Invitations actives</h2>
          <InfoTip label="À propos des invitations actives">Désactiver un lien empêche toute nouvelle arrivée par ce lien. Les liens expirés ou désactivés ne sont plus listés. Par sécurité, un lien ne peut pas être réaffiché après avoir quitté la page.</InfoTip>
        </div>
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
