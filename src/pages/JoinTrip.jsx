import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Eye, LoaderCircle, LogIn, Share2, UserPlus } from "lucide-react";
import { useAdminAuth } from "../auth/AdminAuth";
import VerifyEmailNotice from "../components/auth/VerifyEmailNotice";
import Alert from "../components/ui/Alert";
import AuthLayout from "../components/ui/AuthLayout";
import Button from "../components/ui/Button";
import { Input } from "../components/ui/Field";
import Tabs from "../components/ui/Tabs";
import { supabase } from "../services/supabaseClient";
import getAuthErrorMessage, { EMAIL_TAKEN_MESSAGE, MIN_PASSWORD_LENGTH, isEmailNotConfirmed } from "../utils/getAuthErrorMessage";
import getErrorMessage from "../utils/getErrorMessage";

function getInvitationErrorMessage(invitationError) {
  const detail = getErrorMessage(invitationError);
  if (/invalid or expired|invitation is no longer active/i.test(detail)) {
    return "Ce lien d’invitation est invalide, expiré ou révoqué. Demandez à l’administrateur un nouveau lien.";
  }
  return `Impossible d'accepter l'invitation : ${detail}`;
}

const highlights = [
  { icon: Share2, title: "Co-voyageur", text: "Consulte et contribue : adresses, journal, budget, billets." },
  { icon: Eye, title: "Proche / observateur", text: "Suit le voyage en lecture seule, sans budget ni coffre-fort." },
];

export default function JoinTrip() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { session, loading: authLoading } = useAdminAuth();
  const [mode, setMode] = useState("signin");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [verification, setVerification] = useState(null);
  const [retry, setRetry] = useState(0);
  const attempt = useRef("");

  useEffect(() => {
    if (authLoading || !session?.user?.id || !supabase) return undefined;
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
  }, [authLoading, session?.user?.id, token, retry, navigate]);

  async function submit(event) {
    event.preventDefault();
    if (!supabase) {
      setError("Configurez Supabase pour rejoindre un voyage.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = mode === "signin"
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
      } else if (mode === "signup" && result.data.user?.identities?.length === 0) {
        setError(EMAIL_TAKEN_MESSAGE);
      } else if (mode === "signup" && !result.data.session) {
        setVerification({ justSignedUp: true });
      }
    } catch (authError) {
      setError(getAuthErrorMessage(authError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      eyebrow="Invitation à un voyage"
      title="Rejoindre le carnet"
      description="Connectez-vous ou créez un compte. Le rôle d’accès sera attribué automatiquement par l’invitation."
      highlights={highlights}
    >
      {authLoading || joining ? (
        <p role="status" className="flex items-center gap-3 text-sm text-muted"><LoaderCircle size={18} aria-hidden="true" className="animate-spin text-primary" />{joining ? "Acceptation de l’invitation…" : "Vérification de la session…"}</p>
      ) : !session && (verification ? (
        <VerifyEmailNotice email={email.trim()} redirectTo={window.location.href} justSignedUp={verification.justSignedUp} onBack={() => { setVerification(null); setMode("signin"); setError(""); }} />
      ) : (
        <>
          <Tabs
            label="Mode d’authentification"
            value={mode}
            onChange={(value) => { setMode(value); setError(""); }}
            items={[{ value: "signin", label: "Connexion" }, { value: "signup", label: "Créer un compte" }]}
          />
          <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
            {mode === "signup" && <Input label="Nom affiché" required autoComplete="nickname" maxLength={80} value={displayName} onChange={(event) => setDisplayName(event.target.value)} />}
            <Input label="Adresse e-mail" required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
            <Input label="Mot de passe" required type="password" minLength={mode === "signup" ? MIN_PASSWORD_LENGTH : undefined} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} />
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="submit" className="w-full" icon={mode === "signin" ? LogIn : UserPlus} loading={busy}>{busy ? "Veuillez patienter…" : mode === "signin" ? "Se connecter et rejoindre" : "Créer le compte et rejoindre"}</Button>
          </form>
        </>
      ))}

      {session && error && (
        <div className="space-y-4">
          <Alert tone="error">{error}</Alert>
          <Button type="button" variant="secondary" icon={ArrowRight} onClick={() => setRetry((current) => current + 1)}>Réessayer</Button>
        </div>
      )}
      {session && !joining && !error && <p role="status" className="text-sm text-muted">Préparation de votre accès…</p>}
      <Link to="/" className="mt-6 inline-flex items-center gap-2 self-start text-xs font-medium text-muted hover:text-fg">Retour à mes voyages <ArrowRight size={14} aria-hidden="true" /></Link>
    </AuthLayout>
  );
}
