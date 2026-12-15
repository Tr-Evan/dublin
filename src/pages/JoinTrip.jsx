import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Ban, Eye, Hourglass, LoaderCircle, LogIn, RefreshCw, Send, Share2, UserPlus } from "lucide-react";
import { useAdminAuth } from "../auth/AdminAuth";
import VerifyEmailNotice from "../components/auth/VerifyEmailNotice";
import Alert from "../components/ui/Alert";
import AuthLayout from "../components/ui/AuthLayout";
import Button from "../components/ui/Button";
import { Input } from "../components/ui/Field";
import Tabs from "../components/ui/Tabs";
import {
  PSEUDONYM_MAX_LENGTH,
  REMOVED_MEMBER_MESSAGE,
  getGuestAccessErrorMessage,
  getInvitationPreview,
  getMyAccessRequest,
  removeAccessRequestChannel,
  requestTripAccess,
  signInAsGuest,
  subscribeToAccessRequest,
} from "../services/guestAccessService";
import { supabase } from "../services/supabaseClient";
import getAuthErrorMessage, { EMAIL_TAKEN_MESSAGE, MIN_PASSWORD_LENGTH, isEmailNotConfirmed } from "../utils/getAuthErrorMessage";
import getErrorMessage from "../utils/getErrorMessage";
import { isGuestUser } from "../utils/roles";

const INVALID_LINK_MESSAGE = "Ce lien d’invitation est invalide, expiré ou révoqué. Demandez à l’organisateur un nouveau lien.";
const STATUS_POLL_MS = 15_000;

function getInvitationErrorMessage(invitationError) {
  const detail = getErrorMessage(invitationError);
  if (/invalid or expired|invitation is no longer active/i.test(detail)) return INVALID_LINK_MESSAGE;
  if (/removed by its organizer/i.test(detail)) return REMOVED_MEMBER_MESSAGE;
  return `Impossible d'accepter l'invitation : ${detail}`;
}

const highlights = [
  { icon: Share2, title: "Co-voyageur", text: "Consulte et contribue : adresses, journal, budget, billets." },
  { icon: Eye, title: "Proche / observateur", text: "Suit le carnet de bord et la carte en direct, sans compte si besoin." },
];

function StatusCard({ icon: Icon, tone = "primary", title, children }) {
  return (
    <div className="flex items-start gap-3 rounded-3xl border border-line bg-surface p-5">
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${tone === "danger" ? "bg-[var(--color-danger-soft)] text-[color:var(--color-danger-text)]" :"bg-primary-soft text-primary"}`}><Icon size={19} aria-hidden="true" /></span>
      <div className="min-w-0">
        <p className="font-semibold text-fg">{title}</p>
        <div className="mt-1 space-y-2 text-sm text-muted">{children}</div>
      </div>
    </div>
  );
}

/** Demande d'un proche sans compte : en attente, refusée ou retirée. */
function AccessRequestStatus({ request, refreshing, onRefresh }) {
  if (request.status === "approved") {
    return <p role="status" className="flex items-center gap-3 text-sm text-muted"><LoaderCircle size={18} aria-hidden="true" className="animate-spin text-primary" />Demande acceptée : ouverture du carnet…</p>;
  }
  if (request.status === "rejected") {
    return <StatusCard icon={Ban} tone="danger" title="Demande non acceptée">L’organisateur n’a pas validé votre demande d’accès à ce voyage. Contactez-le directement si vous pensez qu’il s’agit d’une erreur.</StatusCard>;
  }
  if (request.status === "revoked") {
    return <StatusCard icon={Ban} tone="danger" title="Accès retiré">L’organisateur a retiré votre accès à ce voyage.</StatusCard>;
  }
  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <StatusCard icon={Hourglass} title="Demande envoyée à l’organisateur">
        <p>Merci {request.display_name} ! Dès que l’organisateur aura accepté, vous accéderez au carnet de bord et à la carte en direct.</p>
        <p>Cette page se met à jour toute seule : inutile de la recharger.</p>
      </StatusCard>
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex items-center gap-2 text-xs text-muted"><LoaderCircle size={14} aria-hidden="true" className="animate-spin text-primary" />En attente de validation…</p>
        <Button type="button" size="sm" variant="secondary" icon={RefreshCw} iconPosition="start" loading={refreshing} onClick={onRefresh}>Vérifier maintenant</Button>
      </div>
      <p className="text-xs text-muted">Vous pouvez fermer cette page : rouvrez le même lien plus tard, sur cet appareil et ce navigateur, pour retrouver votre demande.</p>
    </div>
  );
}

export default function JoinTrip() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { session, loading: authLoading } = useAdminAuth();
  const guest = isGuestUser(session?.user);
  const [preview, setPreview] = useState({ loading: true, data: null });
  const [mode, setMode] = useState(null);
  const [pseudonym, setPseudonym] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [verification, setVerification] = useState(null);
  const [retry, setRetry] = useState(0);
  const [request, setRequest] = useState(null);
  const [checkingRequest, setCheckingRequest] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const attempt = useRef("");
  const checkedRequest = useRef("");

  const relativeLink = preview.data?.role === "relative";
  const invalidLink = !preview.loading && preview.data === null;
  const activeMode = mode ?? (relativeLink ? "guest" : "signin");

  // Rôle du lien, lisible sans compte : propose le parcours « pseudonyme » aux seuls liens « proche ».
  useEffect(() => {
    if (!supabase) {
      setPreview({ loading: false, data: { role: null } });
      return undefined;
    }
    let active = true;
    setPreview({ loading: true, data: null });
    getInvitationPreview(token)
      .then((data) => { if (active) setPreview({ loading: false, data }); })
      // Aperçu indisponible : le parcours avec compte reste proposé et signale lui-même un lien invalide.
      .catch(() => { if (active) setPreview({ loading: false, data: { role: null } }); });
    return () => { active = false; };
  }, [token]);

  // Compte (non anonyme) : acceptation immédiate de l'invitation, comme avant.
  useEffect(() => {
    if (authLoading || !session?.user?.id || guest || !supabase) return undefined;
    const attemptKey = `${session.user.id}:${token}:${retry}`;
    if (attempt.current === attemptKey) return undefined;
    attempt.current = attemptKey;
    let active = true;
    setJoining(true);
    setError("");

    void supabase.rpc("accept_trip_invitation", { p_token: token }).then(({ data, error: joinError }) => {
      if (!active) return;
      if (joinError) {
        attempt.current = "";
        setError(getInvitationErrorMessage(joinError));
        setJoining(false);
        return;
      }
      if (!data) {
        attempt.current = "";
        setError("L'invitation n'a pas retourné de voyage.");
        setJoining(false);
        return;
      }
      navigate(`/trip/${data}`, { replace: true });
    }).catch((joinError) => {
      if (!active) return;
      attempt.current = "";
      setError(getInvitationErrorMessage(joinError));
      setJoining(false);
    });

    return () => { active = false; };
  }, [authLoading, session?.user?.id, guest, token, retry, navigate]);

  // Proche sans compte déjà identifié sur cet appareil : retrouve sa demande pour ce lien.
  useEffect(() => {
    if (authLoading || !guest || busy || !supabase) return undefined;
    const key = `${session.user.id}:${token}`;
    if (checkedRequest.current === key) return undefined;
    checkedRequest.current = key;
    let active = true;
    setCheckingRequest(true);
    getMyAccessRequest(token)
      .then((next) => { if (active) setRequest(next); })
      .catch((requestError) => { if (active) setError(getGuestAccessErrorMessage(requestError)); })
      .finally(() => { if (active) setCheckingRequest(false); });
    return () => {
      active = false;
      checkedRequest.current = "";
    };
  }, [authLoading, guest, busy, session?.user?.id, token]);

  const refreshRequest = useCallback(async () => {
    const next = await getMyAccessRequest(token);
    if (next) setRequest(next);
  }, [token]);

  // En attente : temps réel + vérification périodique (réseau instable, onglet en veille).
  useEffect(() => {
    if (request?.status !== "pending") return undefined;
    const refresh = () => { refreshRequest().catch(() => {}); };
    const channel = subscribeToAccessRequest(request.id, refresh);
    const timer = window.setInterval(refresh, STATUS_POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      removeAccessRequestChannel(channel);
    };
  }, [request?.id, request?.status, refreshRequest]);

  useEffect(() => {
    if (request?.status === "approved" && request.trip_id) navigate(`/trip/${request.trip_id}`, { replace: true });
  }, [request?.status, request?.trip_id, navigate]);

  async function checkNow() {
    setRefreshing(true);
    setError("");
    try {
      await refreshRequest();
    } catch (refreshError) {
      setError(getGuestAccessErrorMessage(refreshError));
    } finally {
      setRefreshing(false);
    }
  }

  async function submitGuest(event) {
    event.preventDefault();
    const name = pseudonym.trim();
    if (!name) {
      setError(`Choisissez un pseudonyme de 1 à ${PSEUDONYM_MAX_LENGTH} caractères.`);
      return;
    }
    if (!supabase) {
      setError("Les invitations sont momentanément indisponibles.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const guestSession = guest ? session : await signInAsGuest(name);
      const next = await requestTripAccess(token, name);
      checkedRequest.current = `${guestSession?.user?.id}:${token}`;
      setRequest(next);
    } catch (guestError) {
      setError(getGuestAccessErrorMessage(guestError));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (!supabase) {
      setError("Configurez Supabase pour rejoindre un voyage.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = activeMode === "signin"
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({
            email: email.trim(),
            password,
            // Retour sur le lien d'invitation pour rejoindre le voyage après vérification.
            options: { data: { display_name: displayName.trim() }, emailRedirectTo: window.location.href },
          });

      if (result.error) {
        if (isEmailNotConfirmed(result.error)) setVerification({ justSignedUp: false });
        else setError(getAuthErrorMessage(result.error));
      } else if (activeMode === "signup" && result.data.user?.identities?.length === 0) {
        setError(EMAIL_TAKEN_MESSAGE);
      } else if (activeMode === "signup" && !result.data.session) {
        setVerification({ justSignedUp: true });
      }
    } catch (authError) {
      setError(getAuthErrorMessage(authError));
    } finally {
      setBusy(false);
    }
  }

  const tabs = [
    ...(relativeLink ? [{ value: "guest", label: "Sans compte" }] : []),
    { value: "signin", label: "Connexion" },
    { value: "signup", label: "Créer un compte" },
  ];
  const tripTitle = preview.data?.trip_title;
  const accountSession = session && !guest;
  const loading = authLoading || preview.loading || joining || (guest && checkingRequest && !request);
  const showForms = !loading && !accountSession && !request && !invalidLink;

  return (
    <AuthLayout
      eyebrow={relativeLink ? "Invitation d’un proche" : "Invitation à un voyage"}
      title={relativeLink ? (tripTitle ? `Suivre « ${tripTitle} »` : "Suivre le voyage") : "Rejoindre le carnet"}
      description={relativeLink
        ? "Choisissez simplement un pseudonyme : l’organisateur validera votre demande. Aucun compte n’est nécessaire."
        : "Connectez-vous ou créez un compte. Le rôle d’accès sera attribué automatiquement par l’invitation."}
      highlights={highlights}
    >
      {loading && (
        <p role="status" className="flex items-center gap-3 text-sm text-muted"><LoaderCircle size={18} aria-hidden="true" className="animate-spin text-primary" />{joining ? "Acceptation de l’invitation…" : "Vérification du lien…"}</p>
      )}

      {!loading && request && <AccessRequestStatus request={request} refreshing={refreshing} onRefresh={() => void checkNow()} />}
      {!loading && !request && !accountSession && invalidLink && <Alert tone="error">{INVALID_LINK_MESSAGE}</Alert>}

      {showForms && (verification ? (
        <VerifyEmailNotice email={email.trim()} redirectTo={window.location.href} justSignedUp={verification.justSignedUp} onBack={() => { setVerification(null); setMode("signin"); setError(""); }} />
      ) : (
        <>
          <Tabs label="Mode d’accès" value={activeMode} onChange={(value) => { setMode(value); setError(""); }} items={tabs} />
          {guest && !relativeLink && <Alert tone="info" className="mt-4">Ce lien est réservé aux co-voyageurs : connectez-vous ou créez un compte pour le rejoindre.</Alert>}
          {activeMode === "guest" ? (
            <form onSubmit={(event) => void submitGuest(event)} className="mt-5 space-y-4">
              <Input label="Votre pseudonyme" hint="Visible par les voyageurs, par exemple « Mamie Jo » ou « Tonton Paul »." required autoComplete="nickname" maxLength={PSEUDONYM_MAX_LENGTH} value={pseudonym} onChange={(event) => setPseudonym(event.target.value)} />
              {error && <Alert tone="error">{error}</Alert>}
              <Button type="submit" className="w-full" icon={Send} loading={busy}>{busy ? "Envoi de la demande…" : "Demander l’accès"}</Button>
              <p className="text-xs text-muted">Vous verrez le carnet de bord et la carte en direct une fois votre demande acceptée. Aucune adresse e-mail n’est demandée.</p>
            </form>
          ) : (
            <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
              {activeMode === "signup" && <Input label="Nom affiché" required autoComplete="nickname" maxLength={80} value={displayName} onChange={(event) => setDisplayName(event.target.value)} />}
              <Input label="Adresse e-mail" required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
              <Input label="Mot de passe" required type="password" minLength={activeMode === "signup" ? MIN_PASSWORD_LENGTH : undefined} autoComplete={activeMode === "signin" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} />
              {error && <Alert tone="error">{error}</Alert>}
              <Button type="submit" className="w-full" icon={activeMode === "signin" ? LogIn : UserPlus} loading={busy}>{busy ? "Veuillez patienter…" : activeMode === "signin" ? "Se connecter et rejoindre" : "Créer le compte et rejoindre"}</Button>
            </form>
          )}
        </>
      ))}

      {!loading && request && error && <Alert tone="error" className="mt-4">{error}</Alert>}
      {!loading && accountSession && error && (
        <div className="space-y-4">
          <Alert tone="error">{error}</Alert>
          <Button type="button" variant="secondary" icon={ArrowRight} onClick={() => setRetry((current) => current + 1)}>Réessayer</Button>
        </div>
      )}
      {!loading && accountSession && !error && <p role="status" className="text-sm text-muted">Préparation de votre accès…</p>}
      {!guest && <Link to="/" className="mt-4 inline-flex min-h-11 items-center gap-2 self-start text-sm font-medium text-muted hover:text-fg">Retour à mes voyages <ArrowRight size={14} aria-hidden="true" /></Link>}
    </AuthLayout>
  );
}
