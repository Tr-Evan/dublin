import { useState } from "react";
import { ArrowLeft, MailCheck, Send } from "lucide-react";
import { supabase } from "../../services/supabaseClient";
import getAuthErrorMessage from "../../utils/getAuthErrorMessage";
import Alert from "../ui/Alert";
import Button from "../ui/Button";

/**
 * Écran d'attente de confirmation d'adresse.
 * `justSignedUp` : un e-mail vient de partir ; sinon, tentative de connexion sur une adresse non vérifiée.
 */
export default function VerifyEmailNotice({ email, redirectTo, justSignedUp = true, onBack }) {
  const [state, setState] = useState({ busy: false, error: "", success: "" });

  async function resend() {
    setState({ busy: true, error: "", success: "" });
    try {
      const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: redirectTo } });
      if (error) throw error;
      setState({ busy: false, error: "", success: "E-mail de vérification renvoyé. Pensez à regarder dans les indésirables." });
    } catch (resendError) {
      setState({ busy: false, error: getAuthErrorMessage(resendError), success: "" });
    }
  }

  return (
    <div className="space-y-4">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary-soft text-primary"><MailCheck size={22} aria-hidden="true" /></span>
      <h2 className="text-xl font-semibold text-fg">{justSignedUp ? "Consultez votre boîte mail" : "Adresse à vérifier"}</h2>
      <p role="status" className="text-sm leading-6 text-muted">
        {justSignedUp ? "Nous avons envoyé un lien de vérification à " : "Cliquez sur le lien de vérification envoyé à "}
        <strong className="break-all text-fg">{email}</strong>. {justSignedUp ? "Ouvrez-le pour valider votre adresse et activer votre compte." : "Vous ne le trouvez pas ? Demandez-en un nouveau."}
      </p>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.success && <Alert tone="success">{state.success}</Alert>}
      <Button type="button" className="w-full" icon={Send} loading={state.busy} onClick={() => void resend()}>Renvoyer l'e-mail de vérification</Button>
      <Button type="button" variant="secondary" className="w-full" icon={ArrowLeft} iconPosition="start" onClick={onBack}>Retour à la connexion</Button>
    </div>
  );
}
