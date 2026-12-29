import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { BRAND, DEMO_EMAIL, IS_DEMO } from "@/demo/config";
import { DemoSignIn } from "@/demo/demo-sign-in";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { toast } from "sonner";
import {
  Factory,
  Loader2,
  Eye,
  EyeOff,
} from "lucide-react";

import { z } from "zod";

const schema = z.object({
  email: z.string().trim().email("Enter a valid email").max(255),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters")
    .max(72),
});

const Auth = () => {
  const auth = useAuth() as any;

  const { user, loading } = auth;

  const navigate = useNavigate();

  const [mode, setMode] = useState<"signin" | "signup">("signin");

  const [email, setEmail] = useState("");

  const [password, setPassword] = useState("");

  const [submitting, setSubmitting] = useState(false);

  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (!loading && user) {
      navigate("/", { replace: true });
    }
  }, [user, loading, navigate]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();

    const parsed = schema.safeParse({
      email,
      password,
    });

    if (!parsed.success) {
      toast.error(parsed.error.issues[0].message);
      return;
    }

    setSubmitting(true);

    try {
      if (mode === "signup") {
        auth._setIgnoring?.(true);

        const { error: signUpError } =
          await supabase.auth.signUp({
            email,
            password,
            options: {
              emailRedirectTo: `${window.location.origin}/`,
            },
          });

        if (signUpError) {
          auth._setIgnoring?.(false);
          throw signUpError;
        }

        await supabase.auth.signOut();

        toast.success(
          "Account created! Please sign in with your new account.",
          {
            duration: 5000,
          }
        );

        setMode("signin");

        setPassword("");
      } else {
        const { error: signInError } =
          await supabase.auth.signInWithPassword({
            email,
            password,
          });

        if (signInError) throw signInError;

        toast.success("Welcome back!");

        navigate("/", {
          replace: true,
        });
      }
    } catch (err: any) {
      const msg = mapError(err.message);

      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const openDemo = async () => {
    await supabase.auth.signInWithPassword({ email: DEMO_EMAIL, password: "" });
    navigate("/", { replace: true });
  };

  const mapError = (raw: string): string => {
    if (!raw)
      return "Something went wrong. Please try again.";

    if (raw.includes("Invalid login credentials"))
      return "Incorrect email or password.";

    if (raw.includes("Email not confirmed"))
      return "Email not confirmed. Please check your inbox.";

    if (raw.includes("User already registered"))
      return "This email is already registered. Please sign in.";

    if (raw.includes("Password should be"))
      return "Password must be at least 6 characters.";

    if (raw.includes("Unable to validate email"))
      return "Invalid email format.";

    return raw;
  };

  return (
    <div className="min-h-screen flex">
      {/* LEFT PANEL */}
      <div className="hidden lg:flex flex-col justify-between w-1/2 p-12 bg-gradient-hero text-primary-foreground relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-10"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, white 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
        />

        <div className="relative">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-primary-foreground/15 backdrop-blur flex items-center justify-center">
              <Factory className="h-6 w-6" />
            </div>

            <div>
              <div className="font-display font-bold text-xl">
                {BRAND}
              </div>

              <div className="text-xs uppercase tracking-widest opacity-80">
                Predictive Maintenance
              </div>
            </div>
          </div>
        </div>

        <div className="relative space-y-6">
          <h1 className="text-4xl xl:text-5xl font-display font-bold leading-tight">
            Stop reacting.
            <br />
            Start <span className="text-accent">predicting.</span>
          </h1>

          <p className="text-lg opacity-90 max-w-md">
            Real-time sensor intelligence for pumps,
            mixers, spray dryers, and compressors —
            built for food manufacturing safety and uptime.
          </p>
        </div>

        <div className="relative text-xs opacity-70">
          {IS_DEMO ? "Demo with made up data" : "© Kerry Operations"} · SCADA · MES · ERP integrated
        </div>
      </div>

      {/* RIGHT PANEL */}
      <div className="flex-1 flex items-center justify-center p-6 md:p-12">
        <Card className="w-full max-w-md p-8 shadow-elegant">
          <div className="lg:hidden flex items-center gap-2 mb-6">
            <div className="h-9 w-9 rounded-lg bg-gradient-primary flex items-center justify-center">
              <Factory className="h-5 w-5 text-primary-foreground" />
            </div>

            <span className="font-display font-bold text-lg">
              {BRAND}
            </span>
          </div>

          {IS_DEMO ? <DemoSignIn onSignIn={openDemo} /> : <>
          <h2 className="text-2xl font-display font-bold">
            {mode === "signin"
              ? "Welcome back"
              : "Create your account"}
          </h2>

          <p className="text-sm text-muted-foreground mt-1">
            {mode === "signin"
              ? "Sign in to monitor your factory"
              : "Start predicting failures before they happen"}
          </p>

          <form
            onSubmit={submit}
            className="space-y-4 mt-6"
          >
            <div className="space-y-2">
              <Label htmlFor="email">
                Email
              </Label>

              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) =>
                  setEmail(e.target.value)
                }
                placeholder="operator@kerry.com"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">
                Password
              </Label>

              <div className="relative">
                <Input
                  id="password"
                  type={
                    showPassword
                      ? "text"
                      : "password"
                  }
                  autoComplete={
                    mode === "signup"
                      ? "new-password"
                      : "current-password"
                  }
                  required
                  value={password}
                  onChange={(e) =>
                    setPassword(e.target.value)
                  }
                  placeholder=""
                  className="pr-10"
                />

                <button
                  type="button"
                  onClick={() =>
                    setShowPassword(!showPassword)
                  }
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>

              {mode === "signup" && (
                <p className="text-xs text-muted-foreground">
                  At least 6 characters
                </p>
              )}
            </div>

            <Button
              type="submit"
              disabled={submitting}
              className="w-full bg-gradient-primary hover:opacity-95 h-11"
            >
              {submitting && (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              )}

              {mode === "signin"
                ? "Sign in"
                : "Create account"}
            </Button>
          </form>

          <div className="text-sm text-center text-muted-foreground mt-6">
            {mode === "signin"
              ? "Don't have an account?"
              : "Already have an account?"}{" "}

            <button
              type="button"
              className="text-primary font-medium hover:underline"
              onClick={() => {
                setMode(
                  mode === "signin"
                    ? "signup"
                    : "signin"
                );

                setPassword("");
              }}
            >
              {mode === "signin"
                ? "Create account"
                : "Sign in"}
            </button>
          </div>

          <Link
            to="/"
            className="block text-xs text-center text-muted-foreground mt-4 hover:text-foreground transition-colors"
          >
            ← Back to home
          </Link>
          </>}
        </Card>
      </div>
    </div>
  );
};

export default Auth;