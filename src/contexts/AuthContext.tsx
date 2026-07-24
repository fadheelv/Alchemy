import { createContext, useContext, useEffect, useState, useRef, ReactNode } from "react";
import { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

interface AuthCtx {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>({
  user: null,
  session: null,
  loading: true,
  signOut: async () => {},
});

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Flag to ignore auth events temporarily (used during signup flow).
  // This prevents a race condition: signUp() fires a SIGNED_IN event,
  // then signOut() fires SIGNED_OUT, but React state hasn't settled yet.
  const ignoringRef = useRef(false);

  useEffect(() => {
    // 1. Check for an existing session on first load
    supabase.auth.getSession().then(({ data: { session: s } }) => {
      if (!ignoringRef.current) {
        setSession(s);
        setUser(s?.user ?? null);
      }
      setLoading(false);
    });

    // 2. Listen for auth state changes
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      // While in the signup flow (ignoringRef = true),
      // skip all events except the final SIGNED_OUT
      if (ignoringRef.current && event !== "SIGNED_OUT") return;

      if (event === "SIGNED_OUT") {
        // Clear ignore flag on sign out
        ignoringRef.current = false;
        setSession(null);
        setUser(null);
      } else {
        setSession(s);
        setUser(s?.user ?? null);
      }
      setLoading(false);
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
    setSession(null);
    setUser(null);
  };

  // Expose _setIgnoring for Auth.tsx to call during signup
  // so onAuthStateChange does not trigger a dashboard redirect
  const contextValue: AuthCtx & { _setIgnoring?: (v: boolean) => void } = {
    user,
    session,
    loading,
    signOut,
    _setIgnoring: (v: boolean) => { ignoringRef.current = v; },
  };

  return <Ctx.Provider value={contextValue}>{children}</Ctx.Provider>;
};

export const useAuth = () => useContext(Ctx);