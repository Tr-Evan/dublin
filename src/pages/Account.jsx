import { useEffect, useId, useRef, useState } from "react";
import { BadgeCheck, Bell, Camera, Download, Globe, KeyRound, LoaderCircle, LogOut, Mail, Monitor, Moon, Palette, Save, Sun, Trash2, UserRound, UserX } from "lucide-react";
import { Navigate } from "react-router-dom";
import { useAdminAuth } from "../auth/AdminAuth";
import Alert from "../components/ui/Alert";
import Avatar from "../components/ui/Avatar";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import { Input } from "../components/ui/Field";
import PageHeader from "../components/ui/PageHeader";
import Tabs from "../components/ui/Tabs";
import { useToast } from "../components/ui/Toast";
import useMyProfile, { displayNameOf } from "../hooks/useMyProfile";
import useSignOut from "../hooks/useSignOut";
import { removeAvatar, updateDisplayName, updateProfilePreferences, uploadAvatar } from "../services/profileService";
import { supabase } from "../services/supabaseClient";
import { getAccountTheme, getInterfacePreferences, setAccountTheme, setInterfacePreferences } from "../styles/themeEngine";
import getAuthErrorMessage, { MIN_PASSWORD_LENGTH } from "../utils/getAuthErrorMessage";
import getErrorMessage from "../utils/getErrorMessage";

function Section({ icon: Icon, title, description, children }) {
  const titleId = useId();
  return (
    <Card as="section" padding="lg" aria-labelledby={titleId} className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary"><Icon size={18} aria-hidden="true" /></span>
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg font-semibold text-fg">{title}</h2>
          {description && <p className="mt-1 text-sm leading-6 text-muted">{description}</p>}
        </div>
      </div>
      {children}
    </Card>
  );
}

/** Petit état « envoi / erreur / succès » commun aux formulaires de la page. */
function useAction() {
  const [state, setState] = useState({ busy: false, error: "", success: "" });
  async function run(action, successMessage) {
    setState({ busy: true, error: "", success: "" });
    try {
      const result = await action();
      setState({ busy: false, error: "", success: typeof successMessage === "function" ? successMessage(result) : successMessage });
      return true;
    } catch (actionError) {
      setState({ busy: false, error: getErrorMessage(actionError), success: "" });
      return false;
    }
  }
  return { ...state, run, reset: () => setState({ busy: false, error: "", success: "" }) };
}

function Feedback({ action }) {
  if (action.error) return <Alert tone="error">{action.error}</Alert>;
  if (action.success) return <Alert tone="success">{action.success}</Alert>;
  return null;
}

function AvatarSection({ user, profile, avatarUrl, schemaReady }) {
  const inputRef = useRef(null);
  const action = useAction();
  const [preview, setPreview] = useState("");
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const name = displayNameOf(profile, user);

  async function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const localUrl = URL.createObjectURL(file);
    setPreview(localUrl);
    await action.run(() => uploadAvatar(user.id, file), "Photo de profil mise à jour.");
    setPreview("");
  }

  return (
    <Section icon={Camera} title="Photo de profil" description="Visible par vous et par les membres de vos voyages. Recadrée en carré, sans données de localisation.">
      <div className="flex flex-wrap items-center gap-5">
        <div className="relative">
          <Avatar src={preview || avatarUrl} name={name} size="xl" />
          {action.busy && <span className="absolute inset-0 grid place-items-center rounded-full bg-black/40 text-white"><LoaderCircle size={24} className="animate-spin" aria-label="Envoi en cours" /></span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => void choose(event)} />
          <Button type="button" icon={Camera} iconPosition="start" loading={action.busy} disabled={!schemaReady} onClick={() => inputRef.current?.click()}>{avatarUrl ? "Changer la photo" : "Ajouter une photo"}</Button>
          {profile?.avatar_path && <Button type="button" variant="danger" icon={Trash2} iconPosition="start" disabled={action.busy} onClick={() => { if (window.confirm("Supprimer votre photo de profil ?")) void action.run(() => removeAvatar(user.id), "Photo supprimée : vos initiales s'affichent à la place."); }}>Supprimer</Button>}
        </div>
      </div>
      <p className="text-xs text-muted">JPEG, PNG ou WebP · 8 Mo maximum.</p>
      <Feedback action={action} />
    </Section>
  );
}

function DisplayNameSection({ user, profile }) {
  const current = displayNameOf(profile, user);
  const [value, setValue] = useState(current);
  const action = useAction();
  useEffect(() => setValue(current), [current]);
  const trimmed = value.replace(/\s+/g, " ").trim();

  return (
    <Section icon={UserRound} title="Nom affiché" description="Utilisé dans le budget partagé, le carnet, la position en direct et la liste des membres.">
      <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(event) => { event.preventDefault(); void action.run(() => updateDisplayName(user.id, value), "Nom affiché enregistré."); }}>
        <Input label="Nom affiché" className="flex-1" autoComplete="nickname" maxLength={80} required value={value} onChange={(event) => { setValue(event.target.value); action.reset(); }} />
        <Button type="submit" icon={Save} iconPosition="start" loading={action.busy} disabled={!trimmed || trimmed === current}>Enregistrer</Button>
      </form>
      <Feedback action={action} />
    </Section>
  );
}

function EmailSection({ user }) {
  const [email, setEmail] = useState("");
  const action = useAction();
  const resend = useAction();
  const verified = Boolean(user.email_confirmed_at);
  const pendingEmail = user.new_email;

  function submit(event) {
    event.preventDefault();
    const next = email.trim().toLowerCase();
    void action.run(async () => {
      if (!next || next === user.email?.toLowerCase()) throw new Error("Saisissez une adresse différente de l'adresse actuelle.");
      const { error } = await supabase.auth.updateUser({ email: next }, { emailRedirectTo: `${window.location.origin}/account` });
      if (error) throw new Error(getAuthErrorMessage(error));
      setEmail("");
    }, `Un lien de confirmation a été envoyé à ${next}. Selon la configuration du projet, l'ancienne adresse doit aussi confirmer le changement.`);
  }

  return (
    <Section icon={Mail} title="Adresse e-mail" description="Sert à vous connecter et à recevoir les liens de sécurité.">
      <div className="flex flex-wrap items-center gap-2">
        <p className="break-all text-sm font-semibold text-fg">{user.email}</p>
        {verified
          ? <Badge tone="success" icon={BadgeCheck}>Vérifiée</Badge>
          : <Badge tone="amber">Non vérifiée</Badge>}
      </div>
      <p className="text-xs text-muted">
        {verified
          ? `Adresse vérifiée le ${new Date(user.email_confirmed_at).toLocaleDateString("fr-FR", { dateStyle: "long" })}.`
          : "Ouvrez le lien de confirmation reçu par e-mail, ou demandez-en un nouveau."}
      </p>
      {pendingEmail && <Alert tone="info">Changement en attente vers <strong className="break-all">{pendingEmail}</strong> : cliquez sur le lien reçu pour le confirmer.</Alert>}
      {!verified && (
        <div className="space-y-2">
          <Button type="button" size="sm" variant="secondary" loading={resend.busy} onClick={() => void resend.run(async () => {
            const { error } = await supabase.auth.resend({ type: "signup", email: user.email, options: { emailRedirectTo: `${window.location.origin}/account` } });
            if (error) throw new Error(getAuthErrorMessage(error));
          }, "E-mail de vérification renvoyé.")}>Renvoyer l'e-mail de vérification</Button>
          <Feedback action={resend} />
        </div>
      )}
      <form className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-end" onSubmit={submit}>
        <Input label="Nouvelle adresse e-mail" type="email" className="flex-1" autoComplete="email" required value={email} onChange={(event) => { setEmail(event.target.value); action.reset(); }} />
        <Button type="submit" icon={Mail} iconPosition="start" loading={action.busy} disabled={!email.trim()}>Changer l'e-mail</Button>
      </form>
      <Feedback action={action} />
    </Section>
  );
}

function PasswordSection({ user }) {
  const [form, setForm] = useState({ current: "", next: "", confirm: "", nonce: "" });
  // Projets Supabase avec « Secure password change » : un code envoyé par e-mail est exigé.
  const [needsNonce, setNeedsNonce] = useState(false);
  const action = useAction();
  const update = (key) => (event) => { setForm((value) => ({ ...value, [key]: event.target.value })); action.reset(); };
  const mismatch = form.confirm && form.next !== form.confirm;

  function submit(event) {
    event.preventDefault();
    void action.run(async () => {
      if (form.next.length < MIN_PASSWORD_LENGTH) throw new Error(`Le nouveau mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`);
      if (form.next !== form.confirm) throw new Error("Les deux nouveaux mots de passe ne correspondent pas.");
      if (form.next === form.current) throw new Error("Choisissez un mot de passe différent de l'actuel.");
      // Vérifie le mot de passe actuel avant tout changement.
      const { error: checkError } = await supabase.auth.signInWithPassword({ email: user.email, password: form.current });
      if (checkError) throw new Error("Mot de passe actuel incorrect.");
      const { error } = await supabase.auth.updateUser({ password: form.next, ...(needsNonce && form.nonce.trim() ? { nonce: form.nonce.trim() } : {}) });
      if (error) {
        if (error.code === "reauthentication_needed" || /reauthenticat/i.test(error.message)) {
          const { error: nonceError } = await supabase.auth.reauthenticate();
          if (nonceError) throw nonceError;
          setNeedsNonce(true);
          throw new Error("Par sécurité, un code de confirmation vient de vous être envoyé par e-mail : saisissez-le puis validez à nouveau.");
        }
        throw error;
      }
      setForm({ current: "", next: "", confirm: "", nonce: "" });
      setNeedsNonce(false);
    }, "Mot de passe modifié.");
  }

  return (
    <Section icon={KeyRound} title="Mot de passe" description={`Au moins ${MIN_PASSWORD_LENGTH} caractères. Les autres appareils restent connectés jusqu'à l'expiration de leur session.`}>
      <form className="space-y-4" onSubmit={submit}>
        {/* Champ caché : aide les gestionnaires de mots de passe à associer le compte. */}
        <input type="email" autoComplete="username" value={user.email ?? ""} readOnly hidden />
        <Input label="Mot de passe actuel" type="password" autoComplete="current-password" required value={form.current} onChange={update("current")} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Nouveau mot de passe" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} value={form.next} onChange={update("next")} />
          <Input label="Confirmer le nouveau mot de passe" type="password" autoComplete="new-password" required value={form.confirm} onChange={update("confirm")} error={mismatch ? "Les mots de passe ne correspondent pas." : undefined} />
        </div>
        {needsNonce && <Input label="Code reçu par e-mail" inputMode="numeric" autoComplete="one-time-code" required value={form.nonce} onChange={update("nonce")} />}
        <Button type="submit" icon={KeyRound} iconPosition="start" loading={action.busy} disabled={!form.current || !form.next || !form.confirm || Boolean(mismatch)}>Changer le mot de passe</Button>
      </form>
      <Feedback action={action} />
    </Section>
  );
}

function DisplaySection({ user, schemaReady }) {
  const [theme, setTheme] = useState(getAccountTheme);
  const [ui, setUi] = useState(getInterfacePreferences);
  const { toast } = useToast();

  function save(changes) {
    if (!schemaReady) return;
    // Synchronisation entre appareils, sans bloquer l'interface : l'application locale est immédiate.
    void updateProfilePreferences(user.id, changes).catch((saveError) => toast(`Préférence appliquée sur cet appareil seulement : ${getErrorMessage(saveError)}`, { tone: "error" }));
  }

  return (
    <Section icon={Palette} title="Affichage" description="Appliqué immédiatement. Dans un voyage, le thème choisi par l'organisateur reste prioritaire.">
      <div className="space-y-2">
        <p className="text-xs font-medium text-slate-300">Thème hors voyage</p>
        <Tabs label="Thème hors voyage" value={theme} onChange={(value) => { setTheme(setAccountTheme(value)); save({ theme: value }); }} items={[{ value: "light", label: "Clair", icon: Sun }, { value: "dark", label: "Sombre", icon: Moon }, { value: "system", label: "Système", icon: Monitor }]} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-300">Densité</p>
          <Tabs label="Densité" value={ui.density} onChange={(value) => { setUi(setInterfacePreferences({ density: value })); save({ density: value }); }} items={[{ value: "comfortable", label: "Confortable" }, { value: "compact", label: "Compacte" }]} />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-300">Arrondis</p>
          <Tabs label="Arrondis" value={ui.radius} onChange={(value) => { setUi(setInterfacePreferences({ radius: value })); save({ radius: value }); }} items={[{ value: "sharp", label: "Nets" }, { value: "default", label: "Standard" }, { value: "round", label: "Doux" }]} />
        </div>
      </div>
      {!schemaReady && <p className="text-xs text-muted">Préférences enregistrées sur cet appareil uniquement tant que la base n'est pas à jour.</p>}
    </Section>
  );
}

const UPCOMING = [
  { icon: Bell, title: "Notifications", text: "Rappels avant le départ et activité de vos voyages." },
  { icon: Globe, title: "Langue et devise", text: "Langue de l'interface et devise par défaut du budget." },
  { icon: Download, title: "Exporter mes données", text: "Archive de vos voyages, dépenses et carnets." },
  { icon: UserX, title: "Supprimer mon compte", text: "Suppression définitive du compte et de ses données." },
];

export default function Account() {
  const { session, loading: authLoading } = useAdminAuth();
  const { user, profile, avatarUrl, loading, error, schemaReady } = useMyProfile();
  const signOut = useSignOut();
  const [signOutError, setSignOutError] = useState("");

  if (authLoading) return <div className="flex items-center justify-center gap-3 py-24 text-sm text-muted"><LoaderCircle size={19} className="animate-spin text-primary" />Vérification de la session…</div>;
  if (!session) return <Navigate to="/admin" replace />;
  if (!supabase) return <Alert tone="error">Configurez Supabase pour gérer votre compte.</Alert>;

  const name = displayNameOf(profile, user);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Mon compte" icon={UserRound} title="Profil et préférences" description="Votre photo, votre nom, vos identifiants et vos préférences d'affichage.">
        <div className="mt-6 flex items-center gap-3">
          <Avatar src={avatarUrl} name={name} size="md" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-fg">{name || "Voyageur"}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
        </div>
      </PageHeader>

      {error && <Alert tone="error">{error}</Alert>}
      {!loading && !schemaReady && (
        <Alert tone="warning">
          <p className="font-semibold">Base de données à mettre à jour</p>
          <p>La photo de profil et la synchronisation des préférences nécessitent <code>supabase/add_account_profile.sql</code> (SQL Editor Supabase). Le reste de la page fonctionne déjà.</p>
        </Alert>
      )}

      <AvatarSection user={user} profile={profile} avatarUrl={avatarUrl} schemaReady={schemaReady} />
      <DisplayNameSection user={user} profile={profile} />
      <EmailSection user={user} />
      <PasswordSection user={user} />
      <DisplaySection user={user} schemaReady={schemaReady} />

      <Section icon={BadgeCheck} title="Bientôt disponible" description="Emplacements réservés aux prochaines options du compte.">
        <ul className="grid gap-3 sm:grid-cols-2">
          {UPCOMING.map(({ icon: Icon, title, text }) => (
            <li key={title} aria-disabled="true" className="flex items-start gap-3 rounded-2xl border border-dashed border-line p-4 opacity-75">
              <Icon size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-muted" />
              <span className="min-w-0"><span className="block text-sm font-semibold text-fg">{title}</span><span className="mt-0.5 block text-xs leading-5 text-muted">{text}</span></span>
            </li>
          ))}
        </ul>
      </Section>

      <Card padding="lg" className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-lg font-semibold text-fg">Session</h2><p className="mt-1 text-sm text-muted">Déconnecte cet appareil.</p></div>
        <Button type="button" variant="secondary" icon={LogOut} iconPosition="start" onClick={() => { setSignOutError(""); signOut().catch((signOutFailure) => setSignOutError(`Impossible de fermer la session : ${getErrorMessage(signOutFailure)}`)); }}>Se déconnecter</Button>
        {signOutError && <Alert tone="error" className="w-full">{signOutError}</Alert>}
      </Card>
    </div>
  );
}
