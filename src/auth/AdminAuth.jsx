import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { supabase } from "../services/supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";

const AdminAuthContext = createContext(null);

export function AdminAuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supabase) return undefined;
    let current = true;

    const acceptSession = (nextSession) => {
      if (!current) return;
      setSession(nextSession);
      setError("");
      setLoading(false);
    };

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError && current) {
        setError(`Impossible de restaurer la session : ${getErrorMessage(sessionError)}`);
        setLoading(false);
        return;
      }
      acceptSession(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      queueMicrotask(() => acceptSession(nextSession));
    });
    return () => {
      current = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo(() => ({
    session,
    loading,
    error,
    async signIn(email, password) {
      if (!supabase) throw new Error("Configurez Supabase avant la connexion.");
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) throw new Error(getErrorMessage(signInError));
    },
    async signOut() {
      if (!supabase) return;
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw new Error(getErrorMessage(signOutError));
    },
  }), [session, loading, error]);

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}

export function useAdminAuth() {
  const auth = useContext(AdminAuthContext);
  if (!auth) throw new Error("useAdminAuth doit être utilisé dans AdminAuthProvider.");
  return auth;
}
