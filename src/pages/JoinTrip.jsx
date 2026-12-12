import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, LoaderCircle, LogIn, UserPlus } from "lucide-react";
import { useAdminAuth } from "../auth/AdminAuth";
import Button from "../components/ui/Button";
import { supabase } from "../services/supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";

const inputClass = "mt-2 min-h-11 w-full rounded-xl border border-white/10 bg-ink/80 px-3 text-sm text-white outline-none transition focus:border-mint/40";

function getInvitationErrorMessage(invitationError) {
  const detail = getErrorMessage(invitationError);
  if (/invalid or expired|invitation is no longer active/i.test(detail)) {
    return "Ce lien d’invitation est invalide, expiré ou révoqué. Demandez à l’administrateur un nouveau lien.";
  }
  return `Impossible d'accepter l'invitation : ${detail}`;
}

export default function JoinTrip() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { session, loading: authLoading } = useAdminAuth();
  const [mode, setMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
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
    setMessage("");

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
    setMessage("");
    try {
      const result = mode === "signin"
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: { emailRedirectTo: window.location.href },
          });

      if (result.error) {
        const detail = getErrorMessage(result.error);
        if (mode === "signup" && /signups? (are )?not allowed|signup is disabled|signups disabled/i.test(detail)) {
          setMode("signin");
          setError("L’inscription est désactivée sur ce projet. Demandez à l’administrateur Supabase de créer ou d’inviter votre compte, puis connectez-vous avec ce compte.");
        } else {
          setError(mode === "signin" ? `Connexion impossible : ${detail}` : `Création du compte impossible : ${detail}`);
        }
      } else if (mode === "signup" && !result.data.session) {
        setMessage("Compte créé. Confirmez votre adresse e-mail, puis rouvrez ce lien d’invitation pour rejoindre le voyage.");
      }
    } catch (authError) {
      setError(`Échec de l’authentification : ${getErrorMessage(authError)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto max-w-lg">
      <div className="glass-card rounded-3xl p-6 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Invitation à un voyage</p>
        <h1 className="mt-2 text-2xl font-semibold text-white">Rejoindre le carnet</h1>
        <p className="mt-2 text-sm leading-6 text-slate-400">Connectez-vous ou créez un compte. Le rôle d’accès sera attribué automatiquement par l’invitation.</p>

        {authLoading || joining ? (
          <p role="status" className="mt-6 flex items-center gap-3 text-sm text-slate-300"><LoaderCircle size={18} className="animate-spin text-primary" />{joining ? "Acceptation de l’invitation…" : "Vérification de la session…"}</p>
        ) : !session && (
          <>
            <div className="mt-6 grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-black/15 p-1" role="group" aria-label="Mode d’authentification">
              {[["signin", "Connexion"], ["signup", "Créer un compte"]].map(([value, label]) => (
                <button key={value} type="button" aria-pressed={mode === value} onClick={() => { setMode(value); setError(""); setMessage(""); }} className={`min-h-10 rounded-lg text-sm font-semibold transition ${mode === value ? "bg-primary text-primary-foreground" : "text-slate-400 hover:text-white"}`}>{label}</button>
              ))}
            </div>
            <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-4">
              <label className="block text-xs font-medium text-slate-300">Adresse e-mail<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} /></label>
              <label className="block text-xs font-medium text-slate-300">Mot de passe<input required type="password" minLength={8} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass} /></label>
              {error && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">{error}</p>}
              {message && <p role="status" className="rounded-xl border border-mint/20 bg-mint/[0.06] p-3 text-sm text-mint">{message}</p>}
              <Button type="submit" className="w-full" icon={busy ? LoaderCircle : mode === "signin" ? LogIn : UserPlus} disabled={busy}>{busy ? "Veuillez patienter…" : mode === "signin" ? "Se connecter et rejoindre" : "Créer le compte et rejoindre"}</Button>
            </form>
          </>
        )}

        {session && error && (
          <div className="mt-6 space-y-4">
            <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">{error}</p>
            <Button type="button" variant="secondary" icon={ArrowRight} onClick={() => setRetry((current) => current + 1)}>Réessayer</Button>
          </div>
        )}
        {session && !joining && !error && <p role="status" className="mt-6 text-sm text-slate-300">Préparation de votre accès…</p>}
        <Link to="/" className="mt-6 inline-flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-white">Retour à mes voyages <ArrowRight size={14} /></Link>
      </div>
    </section>
  );
}
