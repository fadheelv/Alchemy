import { useEffect, useState, useRef, useCallback } from "react";
import { Bell, LogOut, Search, Activity, Sun, Moon, X, Cpu, AlertTriangle, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { BRAND } from "@/demo/config";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { formatDistanceToNow } from "date-fns";

// ── Types (new schema) ───────────────────────────────────────────────
type Notif = {
  id: string;
  subject: string | null;    // ← schema baru (bukan title)
  message: string;
  severity: string;
  is_read: boolean;           // ← schema baru (bukan read)
  created_at: string;
  machine_id: string | null;
  trigger_type: string | null;
};

type SearchResult = {
  type: "machine" | "anomaly";
  id: string;
  machine_id?: string;
  title: string;
  subtitle: string;
  severity?: string;
  status?: string;
};

// ── Dark mode hook ────────────────────────────────────────────────────
function useDarkMode() {
  const [isDark, setIsDark] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("theme") === "dark" ||
      (!localStorage.getItem("theme") && window.matchMedia("(prefers-color-scheme: dark)").matches);
  });

  const toggle = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      const root = document.documentElement;

      // Tambah class untuk animasi transisi
      root.classList.add("theme-transitioning");

      if (next) {
        root.classList.add("dark");
        localStorage.setItem("theme", "dark");
      } else {
        root.classList.remove("dark");
        localStorage.setItem("theme", "light");
      }

      // Hapus class transisi setelah animasi selesai
      setTimeout(() => root.classList.remove("theme-transitioning"), 400);
      return next;
    });
  }, []);

  // Terapkan theme saat mount
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [isDark]);

  return { isDark, toggle };
}

// ── Component ─────────────────────────────────────────────────────────
export const AppHeader = () => {
  const { user, signOut } = useAuth();
  const navigate          = useNavigate();
  const { isDark, toggle: toggleTheme } = useDarkMode();

  // Notifications state — schema baru
  const [notifs, setNotifs]   = useState<Notif[]>([]);

  // Search state
  const [query, setQuery]         = useState("");
  const [results, setResults]     = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const searchRef                 = useRef<HTMLDivElement>(null);
  const inputRef                  = useRef<HTMLInputElement>(null);
  const searchDebounce            = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Load notifications ────────────────────────────────────────────
  useEffect(() => {
    const load = async () => {
      const { data } = await supabase
        .from("notifications")
        .select("id,subject,message,severity,is_read,created_at,machine_id,trigger_type")
        .order("created_at", { ascending: false })
        .limit(15);
      if (data) setNotifs(data as Notif[]);
    };
    load();

    const ch = supabase.channel("header-notifs")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, (p) =>
        setNotifs((prev) => [p.new as Notif, ...prev].slice(0, 15))
      )
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications" }, (p) =>
        setNotifs((prev) => prev.map((n) => n.id === (p.new as any).id ? p.new as Notif : n))
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  // ── Search — query machines + anomalies dari schema baru ──────────
  const runSearch = useCallback(async (q: string) => {
    if (!q.trim() || q.length < 2) { setResults([]); setShowResults(false); return; }
    setSearching(true);
    setShowResults(true);

    const [{ data: machines }, { data: anomalies }] = await Promise.all([
      supabase
        .from("machines")
        .select("id,name,type,location,status,health_score")
        .or(`name.ilike.%${q}%,type.ilike.%${q}%,location.ilike.%${q}%`)
        .limit(5),
      supabase
        .from("anomalies")
        .select("id,machine_id,description,severity,detected_at")
        .ilike("description", `%${q}%`)
        .eq("is_resolved", false)
        .limit(4),
    ]);

    const machineResults: SearchResult[] = (machines ?? []).map((m: any) => ({
      type: "machine" as const,
      id:       m.id,
      title:    m.name,
      subtitle: `${m.type} · ${m.location}`,
      status:   m.status,
    }));

    const anomalyResults: SearchResult[] = (anomalies ?? []).map((a: any) => ({
      type:       "anomaly" as const,
      id:         a.id,
      machine_id: a.machine_id,
      title:      a.description.length > 60 ? a.description.slice(0, 60) + "…" : a.description,
      subtitle:   `Anomaly · ${formatDistanceToNow(new Date(a.detected_at), { addSuffix: true })}`,
      severity:   a.severity,
    }));

    setResults([...machineResults, ...anomalyResults]);
    setSearching(false);
  }, []);

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const q = e.target.value;
    setQuery(q);
    if (searchDebounce.current) clearTimeout(searchDebounce.current);
    searchDebounce.current = setTimeout(() => runSearch(q), 300);
  };

  const clearSearch = () => {
    setQuery("");
    setResults([]);
    setShowResults(false);
    inputRef.current?.focus();
  };

  const handleResultClick = (r: SearchResult) => {
    setShowResults(false);
    setQuery("");
    if (r.type === "machine") navigate(`/machines/${r.id}`);
    else if (r.type === "anomaly" && r.machine_id) navigate(`/machines/${r.machine_id}`);
  };

  // Close search dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowResults(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // ── Derived ───────────────────────────────────────────────────────
  const unread   = notifs.filter((n) => !n.is_read).length;
  const initials = user?.email?.slice(0, 2).toUpperCase() ?? "U";

  const markAllRead = async () => {
    await supabase.from("notifications").update({ is_read: true }).eq("is_read", false);
    setNotifs((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const severityDot = (s: string) =>
    s === "critical" ? "bg-status-critical" :
    s === "warning"  ? "bg-status-warning"  : "bg-primary";

  return (
    <>
      {/* Global transition style — injected once */}
      <style>{`
        .theme-transitioning * {
          transition: background-color 0.35s ease, border-color 0.35s ease, color 0.35s ease !important;
        }
      `}</style>

      <header className="h-16 border-b bg-card/80 backdrop-blur-md sticky top-0 z-30 flex items-center px-4 md:px-6 gap-3">

        {/* ── Mobile brand ── */}
        <div className="md:hidden flex items-center gap-2">
          <div className="h-8 w-8 rounded-lg bg-gradient-primary flex items-center justify-center shadow-sm">
            <Activity className="h-4 w-4 text-primary-foreground" />
          </div>
          <span className="font-display font-bold">{BRAND}</span>
        </div>

        {/* ── Search box ── */}
        <div className="hidden md:flex items-center flex-1 max-w-lg relative" ref={searchRef}>
          <div className="relative w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            <input
              ref={inputRef}
              value={query}
              onChange={handleSearchChange}
              onFocus={() => { if (query.length >= 2) setShowResults(true); }}
              placeholder="Search machines, anomalies…"
              className="w-full h-10 pl-9 pr-8 rounded-xl bg-muted/50 border border-transparent focus:bg-card focus:border-border outline-none transition-all text-sm placeholder:text-muted-foreground"
            />
            {query && (
              <button
                onClick={clearSearch}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Search dropdown */}
          {showResults && (
            <div className="absolute top-12 left-0 right-0 bg-card border border-border rounded-xl shadow-lg overflow-hidden z-50">
              {searching ? (
                <div className="p-4 text-sm text-muted-foreground flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                  Searching…
                </div>
              ) : results.length === 0 ? (
                <div className="p-4 text-sm text-muted-foreground text-center">
                  No results for "<span className="font-medium text-foreground">{query}</span>"
                </div>
              ) : (
                <div>
                  {results.map((r) => (
                    <button
                      key={`${r.type}-${r.id}`}
                      onClick={() => handleResultClick(r)}
                      className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-muted/50 transition-colors text-left"
                    >
                      <div className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                        r.type === "machine"
                          ? "bg-primary/10 text-primary"
                          : r.severity === "critical"
                          ? "bg-status-critical/10 text-status-critical"
                          : "bg-status-warning/10 text-status-warning"
                      }`}>
                        {r.type === "machine"
                          ? <Cpu className="h-4 w-4" />
                          : <AlertTriangle className="h-4 w-4" />
                        }
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium truncate">{r.title}</div>
                        <div className="text-xs text-muted-foreground truncate">{r.subtitle}</div>
                      </div>
                      {r.status && (
                        <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full border ${
                          r.status === "healthy"  ? "bg-status-healthy/10 text-status-healthy border-status-healthy/20" :
                          r.status === "warning"  ? "bg-status-warning/10 text-status-warning border-status-warning/20"  :
                          r.status === "critical" ? "bg-status-critical/10 text-status-critical border-status-critical/20" :
                          "bg-muted text-muted-foreground border-border"
                        }`}>{r.status}</span>
                      )}
                      {r.severity && (
                        <span className={`h-2 w-2 rounded-full shrink-0 ${severityDot(r.severity)}`} />
                      )}
                      <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex-1 md:flex-none" />

        {/* ── Integration badges ── */}
        <div className="hidden lg:flex items-center gap-1.5 text-xs">
          {[
            { label: "SCADA", dot: "bg-status-healthy" },
            { label: "MES",   dot: "bg-status-healthy" },
            { label: "ERP",   dot: "bg-status-warning"  },
          ].map((b) => (
            <Badge key={b.label} variant="outline"
              className="gap-1.5 px-2 py-0.5 text-[11px] font-medium border-border/60 bg-muted/30">
              <span className={`h-1.5 w-1.5 rounded-full ${b.dot}`} />
              {b.label}
            </Badge>
          ))}
        </div>

        {/* ── Dark mode toggle ── */}
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          className="relative h-9 w-9 rounded-xl border border-border/50 bg-muted/30 hover:bg-muted transition-all"
          title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
        >
          {/* Sun icon — visible in dark mode */}
          <Sun className={`h-4 w-4 absolute transition-all duration-300 ${
            isDark ? "opacity-100 rotate-0 scale-100" : "opacity-0 rotate-90 scale-50"
          }`} />
          {/* Moon icon — visible in light mode */}
          <Moon className={`h-4 w-4 absolute transition-all duration-300 ${
            isDark ? "opacity-0 -rotate-90 scale-50" : "opacity-100 rotate-0 scale-100"
          }`} />
        </Button>

        {/* ── Notifications dropdown ── */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon"
              className="relative h-9 w-9 rounded-xl border border-border/50 bg-muted/30 hover:bg-muted">
              <Bell className="h-4 w-4" />
              {unread > 0 && (
                <span className="absolute -top-0.5 -right-0.5 h-5 min-w-5 px-1 rounded-full bg-status-critical text-white text-[10px] font-bold flex items-center justify-center">
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
            </Button>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" className="w-80 rounded-xl p-0 overflow-hidden shadow-xl border-border/60">
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b bg-muted/30">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-muted-foreground" />
                <span className="font-semibold text-sm">Notifications</span>
                {unread > 0 && (
                  <span className="h-5 min-w-5 px-1.5 rounded-full bg-status-critical text-white text-[10px] font-bold flex items-center justify-center">
                    {unread}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {unread > 0 && (
                  <button className="text-[11px] text-primary hover:underline" onClick={markAllRead}>
                    Mark all read
                  </button>
                )}
                <button className="text-[11px] text-muted-foreground hover:text-foreground hover:underline"
                  onClick={() => navigate("/notifications")}>
                  See all
                </button>
              </div>
            </div>

            {/* List */}
            <div className="max-h-80 overflow-y-auto">
              {notifs.length === 0 ? (
                <div className="p-6 text-sm text-muted-foreground text-center">
                  <Bell className="h-7 w-7 mx-auto mb-2 opacity-20" />
                  No notifications yet
                </div>
              ) : (
                notifs.slice(0, 8).map((n) => (
                  <button
                    key={n.id}
                    className={`w-full flex items-start gap-3 px-4 py-3 hover:bg-muted/40 transition-colors text-left border-b border-border/30 last:border-0 ${
                      !n.is_read ? "bg-primary/[0.03]" : ""
                    }`}
                    onClick={() => {
                      if (n.machine_id) navigate(`/machines/${n.machine_id}`);
                      else navigate("/notifications");
                    }}
                  >
                    <div className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      n.severity === "critical" ? "bg-status-critical/10" :
                      n.severity === "warning"  ? "bg-status-warning/10"  : "bg-primary/10"
                    }`}>
                      <span className={`h-2.5 w-2.5 rounded-full ${severityDot(n.severity)}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium truncate">
                          {n.subject ?? n.message.slice(0, 45)}
                        </span>
                        {!n.is_read && (
                          <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{n.message}</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* ── User menu ── */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="h-9 px-2 gap-2 rounded-xl hover:bg-muted">
              <div className="h-8 w-8 rounded-xl bg-gradient-primary text-primary-foreground flex items-center justify-center text-xs font-bold shadow-sm">
                {initials}
              </div>
              <span className="hidden md:inline text-sm font-medium max-w-32 truncate">{user?.email}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52 rounded-xl shadow-xl border-border/60">
            <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">
              Signed in as<br />
              <span className="font-semibold text-foreground truncate block">{user?.email}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate("/settings")} className="gap-2 cursor-pointer">
              Settings
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={async () => { await signOut(); navigate("/auth"); }}
              className="gap-2 cursor-pointer text-status-critical focus:text-status-critical"
            >
              <LogOut className="h-4 w-4" />Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
    </>
  );
};