import { useEffect, useState } from "react";
import { NavLink } from "@/components/NavLink";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { BRAND, IS_DEMO } from "@/demo/config";
import {
  LayoutDashboard, Cpu, AlertTriangle, TrendingDown,
  Wrench, SlidersHorizontal, Bell, Settings, Factory,
  Activity, ChevronRight, BarChart3,
} from "lucide-react";

// ── Nav items ─────────────────────────────────────────────────────────
export const NAV_ITEMS = [
  { to: "/",             icon: LayoutDashboard,  label: "Dashboard",       end: true  },
  { to: "/machines",     icon: Cpu,              label: "Machines"                    },
  { to: "/anomalies",    icon: AlertTriangle,    label: "Anomalies"                   },
  { to: "/predictions",  icon: TrendingDown,     label: "Prediction (RUL)"            },
  { to: "/maintenance",  icon: Wrench,           label: "Maintenance"                 },
  { to: "/simulator",    icon: SlidersHorizontal, label: "Simulator"                  },
  { to: "/notifications", icon: Bell,            label: "Notifications"               },
  { to: "/analytics",   icon: BarChart3,         label: "Analytics"                   },
  { to: "/settings",    icon: Settings,          label: "Settings"                    },
];

// Groups for visual separation
const NAV_GROUPS = [
  { label: "Overview",   items: [0, 1] },
  { label: "Monitoring", items: [2, 3, 4] },
  { label: "Tools",      items: [5, 6, 7] },
  { label: "System",     items: [8] },
];

// ── Component ─────────────────────────────────────────────────────────
export const AppSidebar = () => {
  const { pathname } = useLocation();
  const navigate     = useNavigate();

  // Live counts for badges
  const [unreadNotifs,   setUnreadNotifs]   = useState(0);
  const [activeAnomalies, setActiveAnomalies] = useState(0);
  const [activeMachines,  setActiveMachines]  = useState(0);

  // System health
  const [allOnline, setAllOnline] = useState(true);

  useEffect(() => {
    const load = async () => {
      const [{ count: notifCount }, { count: anomalyCount }, { data: machines }] = await Promise.all([
        supabase.from("notifications").select("*", { count: "exact", head: true }).eq("is_read", false),
        supabase.from("anomalies").select("*", { count: "exact", head: true }).eq("is_resolved", false),
        supabase.from("machines").select("id,status,is_active").eq("is_active", true),
      ]);

      setUnreadNotifs(notifCount ?? 0);
      setActiveAnomalies(anomalyCount ?? 0);
      setActiveMachines(machines?.length ?? 0);

      const hasCritical = machines?.some((m: any) => m.status === "critical");
      setAllOnline(!hasCritical);
    };
    load();

    // Realtime: update badges live
    const ch = supabase.channel("sidebar-badges")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, () =>
        setUnreadNotifs((p) => p + 1)
      )
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications" }, async () => {
        const { count } = await supabase.from("notifications").select("*", { count: "exact", head: true }).eq("is_read", false);
        setUnreadNotifs(count ?? 0);
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "anomalies" }, () =>
        setActiveAnomalies((p) => p + 1)
      )
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "anomalies" }, async () => {
        const { count } = await supabase.from("anomalies").select("*", { count: "exact", head: true }).eq("is_resolved", false);
        setActiveAnomalies(count ?? 0);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "machines" }, async () => {
        const { data } = await supabase.from("machines").select("id,status,is_active").eq("is_active", true);
        setActiveMachines(data?.length ?? 0);
        setAllOnline(!(data?.some((m: any) => m.status === "critical")));
      })
      .subscribe();

    return () => { supabase.removeChannel(ch); };
  }, []);

  // Badge per nav item
  const badgeFor = (label: string): number | null => {
    if (label === "Notifications") return unreadNotifs > 0 ? unreadNotifs : null;
    if (label === "Anomalies")     return activeAnomalies > 0 ? activeAnomalies : null;
    if (label === "Machines")      return activeMachines > 0 ? activeMachines : null;
    return null;
  };

  return (
    <aside className="hidden md:flex w-60 lg:w-64 shrink-0 flex-col border-r bg-sidebar">

      {/* ── Brand ── */}
      <div className="h-16 flex items-center gap-3 px-5 border-b shrink-0">
        <div className="h-9 w-9 rounded-xl flex items-center justify-center overflow-hidden shrink-0">
          {IS_DEMO ? (
            <span className="h-full w-full bg-gradient-primary flex items-center justify-center">
              <Factory className="h-5 w-5 text-primary-foreground" />
            </span>
          ) : (
            <img src="/kerry.png" alt="Kerry Logo" className="h-full w-full object-contain" />
          )}
        </div>
        <div className="leading-tight min-w-0">
          <div className="font-display font-bold text-base tracking-tight">{BRAND}</div>
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground truncate">
            Predictive Maintenance
          </div>
        </div>
      </div>

      {/* ── Nav ── */}
      <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {/* Group label */}
            <div className="px-3 mb-1.5">
              <span className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground/60">
                {group.label}
              </span>
            </div>

            {/* Group items */}
            <div className="space-y-0.5">
              {group.items.map((idx) => {
                const item   = NAV_ITEMS[idx];
                const active = item.end ? pathname === item.to : pathname.startsWith(item.to);
                const badge  = badgeFor(item.label);

                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={`
                      group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm
                      transition-all duration-150 cursor-pointer
                      ${active
                        ? "bg-primary text-primary-foreground shadow-sm font-semibold"
                        : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-foreground"
                      }
                    `}
                    activeClassName=""
                  >
                    {/* Icon */}
                    <div className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 transition-all ${
                      active
                        ? "bg-primary-foreground/20"
                        : "bg-muted/50 group-hover:bg-muted"
                    }`}>
                      <item.icon className={`h-3.5 w-3.5 ${
                        active ? "text-primary-foreground" : "text-muted-foreground group-hover:text-foreground"
                      }`} />
                    </div>

                    {/* Label */}
                    <span className="flex-1 truncate">{item.label}</span>

                    {/* Badge */}
                    {badge !== null && (
                      <span className={`
                        text-[10px] font-bold min-w-5 h-5 px-1 rounded-full flex items-center justify-center shrink-0
                        ${active
                          ? "bg-primary-foreground/25 text-primary-foreground"
                          : item.label === "Anomalies"
                          ? "bg-status-warning/20 text-status-warning border border-status-warning/30"
                          : item.label === "Notifications"
                          ? "bg-status-critical/20 text-status-critical border border-status-critical/30"
                          : "bg-primary/15 text-primary border border-primary/20"
                        }
                      `}>
                        {badge > 99 ? "99+" : badge}
                      </span>
                    )}

                    {/* Active indicator arrow */}
                    {active && (
                      <ChevronRight className="h-3.5 w-3.5 text-primary-foreground/60 shrink-0" />
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* ── Footer: System Status ── */}
      <div className="p-3 border-t shrink-0">
        <div
          className={`rounded-xl p-3.5 cursor-pointer transition-all ${
            allOnline
              ? "bg-gradient-to-br from-status-healthy/15 to-status-healthy/5 border border-status-healthy/20 hover:border-status-healthy/40"
              : "bg-gradient-to-br from-status-critical/15 to-status-critical/5 border border-status-critical/20 hover:border-status-critical/40"
          }`}
          onClick={() => navigate("/")}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
              System Status
            </span>
            <Activity className={`h-3.5 w-3.5 ${allOnline ? "text-status-healthy" : "text-status-critical"}`} />
          </div>

          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full shrink-0 ${
              allOnline ? "bg-status-healthy animate-pulse" : "bg-status-critical animate-pulse"
            }`} />
            <span className={`text-sm font-semibold ${
              allOnline ? "text-status-healthy" : "text-status-critical"
            }`}>
              {allOnline ? "All pipelines online" : "Critical alert active"}
            </span>
          </div>

          <div className="flex items-center gap-3 mt-2 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1">
              <Cpu className="h-3 w-3" />{activeMachines} machines
            </span>
            {activeAnomalies > 0 && (
              <span className="flex items-center gap-1 text-status-warning">
                <AlertTriangle className="h-3 w-3" />{activeAnomalies} alerts
              </span>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};