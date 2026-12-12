import getErrorMessage from "./getErrorMessage";

export const MIN_PASSWORD_LENGTH = 8;

export const EMAIL_TAKEN_MESSAGE = "Un compte existe déjà avec cette adresse e-mail. Connectez-vous avec ce compte.";

export function isEmailNotConfirmed(error) {
  return error?.code === "email_not_confirmed" || /email not confirmed/i.test(getErrorMessage(error));
}

/** Traduit les erreurs Supabase Auth les plus courantes. */
export default function getAuthErrorMessage(error) {
  const code = error?.code ?? "";
  const detail = getErrorMessage(error);

  // Délai imposé entre deux envois : « … you can only request this after 42 seconds ».
  const wait = detail.match(/after (\d+) seconds?/i);
  if (wait) return `Patientez ${wait[1]} secondes avant de demander un nouvel e-mail.`;
  if (code === "over_email_send_rate_limit" || /email rate limit/i.test(detail)) {
    return "La limite d'envoi d'e-mails est atteinte. Réessayez dans une heure environ.";
  }
  if (code === "over_request_rate_limit" || error?.status === 429 || /rate limit|too many requests/i.test(detail)) {
    return "Trop de tentatives. Patientez quelques minutes avant de réessayer.";
  }
  if (code === "user_already_exists" || code === "email_exists" || /already (been )?registered|already exists/i.test(detail)) {
    return EMAIL_TAKEN_MESSAGE;
  }
  if (code === "weak_password" || /password should|weak password/i.test(detail)) {
    return `Mot de passe trop court ou trop simple : au moins ${MIN_PASSWORD_LENGTH} caractères, en mêlant lettres et chiffres.`;
  }
  if (code === "signup_disabled" || code === "email_provider_disabled" || /signups? (are |is )?(not allowed|disabled)/i.test(detail)) {
    return "L'inscription est désactivée sur ce projet. Demandez à l'administrateur de créer ou d'inviter votre compte.";
  }
  if (code === "email_address_not_authorized" || /not authorized/i.test(detail)) {
    return "L'envoi d'e-mails n'est pas autorisé vers cette adresse. L'administrateur doit configurer un serveur SMTP dans Supabase.";
  }
  if (code === "email_address_invalid" || /unable to validate email|email address .* is invalid/i.test(detail)) {
    return "Cette adresse e-mail n'est pas valide.";
  }
  if (isEmailNotConfirmed(error)) return "Votre adresse e-mail n'est pas encore vérifiée.";
  if (code === "invalid_credentials" || /invalid login credentials/i.test(detail)) {
    return "Adresse e-mail ou mot de passe incorrect.";
  }
  if (/failed to fetch|network/i.test(detail)) return "Connexion au serveur impossible. Vérifiez votre réseau.";
  return detail;
}
