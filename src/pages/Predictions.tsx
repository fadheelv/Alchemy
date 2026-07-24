import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/StatusBadge";
import {
  ResponsiveContainer, AreaChart, Area,
  XAxis, YAxis, Tooltip, CartesianGrid,
  LineChart, Line,
} from "recharts";
import {
  TrendingDown, Clock, Activity, AlertTriangle,
  CheckCircle2, ShieldAlert, Cpu, ArrowUpRight,
  Brain, Gauge,
} from "lucide-react";

// ── Types ────────────────────────────────────────────────────────────
type Machine = {
  id: string;
  name: string;
  type: string;
  location: string;
  status: string;
  health_score: number;
};

type Prediction = {
  id: string;
  machine_id: string;
  rul_estimate: number;
  health_percentage: number;
  risk_level: number;       // float 0–1
  decision: string;         // NORMAL | WARNING | CRITICAL
  rule_alerts: string[];
  predicted_at: string;
};

// ── Constants ────────────────────────────────────────────────────────
// 1 cycle = 5 detik (interval simulator). Sesuaikan jika interval berbeda.
const SECONDS_PER_CYCLE = 5;

// ── Helpers ──────────────────────────────────────────────────────────
const safeN = (v: unknown, fb = 0): number => {
  const n = Number(v);
  return isFinite(n) && !isNaN(n) ? n : fb;
};

/**
 * HEALTH STATUS LOGIC (industri standard):
 * 80–100% → Healthy  (hijau)
 * 50–79%  → Warning  (oranye)
 * < 50%   → Critical (merah)
 */
const healthToStatus = (h: number): "healthy" | "warning" | "critical" => {
  if (h >= 80) return "healthy";
  if (h >= 50) return "warning";
  return "critical";
};

const healthColor = (h: number) => {
  if (h >= 80) return "bg-status-healthy";
  if (h >= 50) return "bg-status-warning";
  return "bg-status-critical";
};

const healthTextColor = (h: number) => {
  if (h >= 80) return "text-status-healthy";
  if (h >= 50) return "text-status-warning";
  return "text-status-critical";
};

/**
 * RISK STATUS dari risk_level float + decision string
 */
const riskToStatus = (p: Prediction): "healthy" | "warning" | "critical" => {
  if (p.decision === "CRITICAL" || safeN(p.risk_level) >= 0.8) return "critical";
  if (p.decision === "WARNING"  || safeN(p.risk_level) >= 0.5) return "warning";
  return "healthy";
};

/**
 * Konversi RUL cycles → estimasi waktu rusak
 * 1 cycle = SECONDS_PER_CYCLE detik
 */
const rulToTime = (cycles: number): { value: number; unit: string; label: string } => {
  const totalSeconds = cycles * SECONDS_PER_CYCLE;
  const totalMinutes = totalSeconds / 60;
  const totalHours   = totalMinutes / 60;
  const totalDays    = totalHours   / 24;

  if (totalDays >= 1) {
    return {
      value: +totalDays.toFixed(1),
      unit:  "days",
      label: `${totalDays.toFixed(1)} hari`,
    };
  }
  if (totalHours >= 1) {
    return {
      value: +totalHours.toFixed(1),
      unit:  "hours",
      label: `${totalHours.toFixed(1)} jam`,
    };
  }
  return {
    value: +totalMinutes.toFixed(0),
    unit:  "minutes",
    label: `${totalMinutes.toFixed(0)} menit`,
  };
};

// ── Component ────────────────────────────────────────────────────────
const Predictions = () => {
  const navigate = useNavigate();
  const [machines, setMachines] = useState<Machine[]>([]);
  const [preds, setPreds]       = useState<Map<string, Prediction[]>>(new Map());
  const [selectedId, setSelectedId] = useState<string>("");

  useEffect(() => {
    const load = async () => {
      const [{ data: m }, { data: p }] = await Promise.all([
        supabase.from("machines").select("*"),
        supabase
          .from("predictions")
          .select("*")
          .order("predicted_at", { ascending: false })
          .limit(500),
      ]);

      const mData = (m ?? []) as Machine[];
      setMachines(mData);

      const map = new Map<string, Prediction[]>();
      ((p ?? []) as Prediction[]).forEach((pp) => {
        const arr = map.get(pp.machine_id) ?? [];
        arr.push(pp);
        map.set(pp.machine_id, arr);
      });
      setPreds(map);
    };

    load();

    const ch = supabase
      .channel("preds-rt")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "predictions" },
        (pl) => {
          const p = pl.new as Prediction;
          setPreds((prev) => {
            const m   = new Map(prev);
            const arr = [p, ...(m.get(p.machine_id) ?? [])].slice(0, 50);
            m.set(p.machine_id, arr);
            return m;
          });
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(ch); };
  }, []);

  // ── Ranked machines ───────────────────────────────────────────────
  const ranked = machines
    .map((m) => {
      const latest = preds.get(m.id)?.[0] ?? null;
      const rul    = latest ? safeN(latest.rul_estimate, 9999) : null;
      const health = latest ? safeN(latest.health_percentage, 0) : safeN(m.health_score, 0);
      const time   = rul !== null && rul < 9999 ? rulToTime(rul) : null;
      return { ...m, rul, health, time, latest };
    })
    .sort((a, b) => (a.rul ?? 9999) - (b.rul ?? 9999));

  // Selected machine for chart (default = top risk)
  const chartMachineId = selectedId || ranked[0]?.id;
  const chartMachine   = machines.find((m) => m.id === chartMachineId) ?? ranked[0];
  const chartPreds     = preds.get(chartMachineId) ?? [];

  const chartData = [...chartPreds]
    .slice(0, 30)
    .reverse()
    .map((p, i) => ({
      i,
      rul:    safeN(Math.round(safeN(p.rul_estimate)), 0),
      health: safeN(Math.round(safeN(p.health_percentage)), 0),
      risk:   Math.round(safeN(p.risk_level) * 100),
    }));

  // ── Summary stats ─────────────────────────────────────────────────
  const healthyCount  = ranked.filter((m) => healthToStatus(m.health) === "healthy").length;
  const warningCount  = ranked.filter((m) => healthToStatus(m.health) === "warning").length;
  const criticalCount = ranked.filter((m) => healthToStatus(m.health) === "critical").length;
  const avgHealth     = ranked.length
    ? Math.round(ranked.reduce((s, m) => s + m.health, 0) / ranked.length)
    : 0;

  // Machines with RUL < 30 cycles (urgent)
  const urgentMachines = ranked.filter((m) => m.rul !== null && m.rul < 30);

  return (
    <div className="space-y-6 max-w-[1480px] mx-auto">

      {/* ── Header ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-display font-bold flex items-center gap-2">
            <Brain className="h-7 w-7 text-primary" />
            Remaining Useful Life (RUL)
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            XGBoost regression · 1 cycle = {SECONDS_PER_CYCLE}s · estimasi waktu failure dihitung otomatis
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="h-2 w-2 rounded-full bg-status-healthy animate-pulse" />
          Live predictions
        </div>
      </div>

      {/* ── Health Logic Explanation ── */}
      <div className="flex flex-wrap gap-3">
        {[
          { label: "Healthy",  range: "80–100%", color: "bg-status-healthy/10 text-status-healthy border-status-healthy/20", dot: "bg-status-healthy",  count: healthyCount  },
          { label: "Warning",  range: "50–79%",  color: "bg-status-warning/10 text-status-warning border-status-warning/20",  dot: "bg-status-warning",  count: warningCount  },
          { label: "Critical", range: "< 50%",   color: "bg-status-critical/10 text-status-critical border-status-critical/20", dot: "bg-status-critical", count: criticalCount },
        ].map((item) => (
          <div key={item.label}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium ${item.color}`}>
            <span className={`h-2 w-2 rounded-full ${item.dot}`} />
            {item.label} ({item.range}) — {item.count} mesin
          </div>
        ))}
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border bg-muted/30 text-xs text-muted-foreground ml-auto">
          <Gauge className="h-3.5 w-3.5" />
          Avg health: <span className={`font-bold ml-1 ${healthTextColor(avgHealth)}`}>{avgHealth}%</span>
        </div>
      </div>

      {/* ── Urgent Alert Banner ── */}
      {urgentMachines.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl bg-status-critical/10 border border-status-critical/30 p-4">
          <ShieldAlert className="h-5 w-5 text-status-critical shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-status-critical text-sm">
              {urgentMachines.length} mesin hampir failure!
            </p>
            <p className="text-xs text-status-critical/80 mt-0.5">
              {urgentMachines.map((m) => m.name).join(", ")} — RUL di bawah 30 cycles.
              Segera jadwalkan maintenance darurat.
            </p>
          </div>
        </div>
      )}

      {/* ── Summary KPI ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <KpiCard icon={<CheckCircle2 className="h-5 w-5 text-status-healthy" />}
          label="Healthy" value={healthyCount}
          bg="bg-status-healthy/5 border-status-healthy/20" text="text-status-healthy" />
        <KpiCard icon={<AlertTriangle className="h-5 w-5 text-status-warning" />}
          label="Warning" value={warningCount}
          bg="bg-status-warning/5 border-status-warning/20" text="text-status-warning" />
        <KpiCard icon={<ShieldAlert className="h-5 w-5 text-status-critical" />}
          label="Critical" value={criticalCount}
          bg="bg-status-critical/5 border-status-critical/20" text="text-status-critical" />
        <KpiCard icon={<Activity className="h-5 w-5 text-primary" />}
          label="Avg Health" value={`${avgHealth}%`}
          bg="bg-primary/5 border-primary/20" text={healthTextColor(avgHealth)} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">

        {/* ── Asset Ranking Table ── */}
        <Card className="p-0 overflow-hidden lg:col-span-7">
          <div className="p-4 border-b flex items-center justify-between">
            <h3 className="font-semibold flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-status-critical" />
              Asset Ranking
            </h3>
            <span className="text-xs text-muted-foreground">
              Diurutkan dari RUL terendah (paling kritis)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="text-left p-3">Rank</th>
                  <th className="text-left p-3">Machine</th>
                  <th className="text-left p-3">RUL</th>
                  <th className="text-left p-3">Est. Failure</th>
                  <th className="text-left p-3">Health</th>
                  <th className="text-left p-3">Risk</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((m, idx) => {
                  const riskStatus   = m.latest ? riskToStatus(m.latest) : "healthy";
                  const hStatus      = healthToStatus(m.health);
                  const isUrgent     = m.rul !== null && m.rul < 30;
                  const isSelected   = m.id === chartMachineId;

                  return (
                    <tr
                      key={m.id}
                      onClick={() => { setSelectedId(m.id); navigate(`/machines/${m.id}`); }}
                      onMouseEnter={() => setSelectedId(m.id)}
                      className={`border-t cursor-pointer transition-all ${
                        isSelected ? "bg-primary/5" : "hover:bg-muted/30"
                      } ${isUrgent ? "bg-status-critical/5" : ""}`}
                    >
                      {/* Rank */}
                      <td className="p-3">
                        <span className={`font-display font-bold text-base ${
                          idx === 0 ? "text-status-critical" :
                          idx === 1 ? "text-status-warning"  :
                          "text-muted-foreground"
                        }`}>
                          #{idx + 1}
                        </span>
                      </td>

                      {/* Machine */}
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <div className={`h-7 w-7 rounded-md flex items-center justify-center shrink-0 ${
                            hStatus === "critical" ? "bg-status-critical/10" :
                            hStatus === "warning"  ? "bg-status-warning/10"  :
                            "bg-status-healthy/10"
                          }`}>
                            <Cpu className={`h-3.5 w-3.5 ${
                              hStatus === "critical" ? "text-status-critical" :
                              hStatus === "warning"  ? "text-status-warning"  :
                              "text-status-healthy"
                            }`} />
                          </div>
                          <div>
                            <div className="font-mono font-semibold text-sm leading-tight">{m.name}</div>
                            <div className="text-[11px] text-muted-foreground">{m.type}</div>
                          </div>
                        </div>
                      </td>

                      {/* RUL cycles */}
                      <td className="p-3">
                        <div className={`font-display font-bold text-base tabular-nums ${
                          m.rul !== null && m.rul < 30 ? "text-status-critical" :
                          m.rul !== null && m.rul < 80 ? "text-status-warning"  :
                          "text-foreground"
                        }`}>
                          {m.rul !== null && m.rul < 9999 ? `${Math.round(m.rul)} cyc` : "—"}
                        </div>
                        {isUrgent && (
                          <div className="text-[10px] text-status-critical font-medium animate-pulse">
                            ⚠ Segera!
                          </div>
                        )}
                      </td>

                      {/* Estimated failure time */}
                      <td className="p-3">
                        {m.time ? (
                          <div>
                            <div className={`text-sm font-semibold tabular-nums flex items-center gap-1 ${
                              m.time.unit === "minutes" ? "text-status-critical" :
                              m.time.unit === "hours"   ? "text-status-warning"  :
                              "text-foreground"
                            }`}>
                              <Clock className="h-3.5 w-3.5 shrink-0" />
                              {m.time.label}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              est. waktu failure
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>

                      {/* Health bar */}
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-2 rounded-full bg-muted overflow-hidden">
                            <div
                              className={`h-full transition-all ${healthColor(m.health)}`}
                              style={{ width: `${Math.min(100, m.health)}%` }}
                            />
                          </div>
                          <span className={`text-xs font-semibold tabular-nums ${healthTextColor(m.health)}`}>
                            {Math.round(m.health)}%
                          </span>
                        </div>
                        <div className={`text-[10px] mt-0.5 font-medium ${healthTextColor(m.health)}`}>
                          {hStatus.charAt(0).toUpperCase() + hStatus.slice(1)}
                        </div>
                      </td>

                      {/* Risk */}
                      <td className="p-3">
                        <StatusBadge status={riskStatus} />
                      </td>

                      {/* Action */}
                      <td className="p-3">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          onClick={(e) => { e.stopPropagation(); navigate(`/machines/${m.id}`); }}
                        >
                          <ArrowUpRight className="h-3.5 w-3.5 mr-1" />Open
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        {/* ── Right Panel: Charts ── */}
        <div className="lg:col-span-5 space-y-4">

          {/* Machine selector */}
          <Card className="p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <TrendingDown className="h-4 w-4 text-status-critical" />
                <div>
                  <h3 className="font-semibold text-sm">RUL & Health Trend</h3>
                  <p className="text-[11px] text-muted-foreground">
                    {chartMachine?.name ?? "—"} — {chartPreds.length} data points
                  </p>
                </div>
              </div>
              {/* Quick machine select */}
              <select
                value={chartMachineId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="text-xs bg-muted/40 border border-border rounded-md px-2 py-1 outline-none focus:ring-1 focus:ring-primary"
              >
                {ranked.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>

            {/* RUL Area Chart */}
            <div className="h-52">
              {chartData.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2">
                  <Brain className="h-7 w-7 opacity-20" />
                  <p className="text-sm">Simulator sedang warm up…</p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="rulFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%"   stopColor="hsl(var(--status-critical))" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="hsl(var(--status-critical))" stopOpacity={0}    />
                      </linearGradient>
                      <linearGradient id="healthFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%"   stopColor="hsl(var(--primary))" stopOpacity={0.25} />
                        <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0}    />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="i" tick={{ fontSize: 9 }} stroke="hsl(var(--muted-foreground))" />
                    <YAxis tick={{ fontSize: 9 }} stroke="hsl(var(--muted-foreground))" />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 11 }}
                      formatter={(v: any, name: string) => [
                        name === "RUL (cycles)" ? `${v} cyc` : `${v}%`,
                        name,
                      ]}
                    />
                    <Area type="monotone" dataKey="rul"    name="RUL (cycles)"
                      stroke="hsl(var(--status-critical))" strokeWidth={2} fill="url(#rulFill)" dot={false} isAnimationActive={false} />
                    <Area type="monotone" dataKey="health" name="Health %"
                      stroke="hsl(var(--primary))"         strokeWidth={2} fill="url(#healthFill)" dot={false} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
            <div className="flex gap-4 text-xs mt-2">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span className="h-2 w-2 rounded-sm bg-status-critical" />RUL (cycles)
              </span>
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span className="h-2 w-2 rounded-sm bg-primary" />Health %
              </span>
            </div>
          </Card>

          {/* Risk level trend */}
          <Card className="p-4">
            <h3 className="font-semibold text-sm mb-3 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-status-warning" />
              Risk Level Trend
              <span className="text-[11px] text-muted-foreground font-normal">(0–100%)</span>
            </h3>
            <div className="h-36">
              {chartData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-muted-foreground text-xs">
                  Menunggu data…
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="i" tick={{ fontSize: 9 }} stroke="hsl(var(--muted-foreground))" />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 9 }} stroke="hsl(var(--muted-foreground))" />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 11 }}
                      formatter={(v: any) => [`${v}%`, "Risk Level"]}
                    />
                    <Line type="monotone" dataKey="risk" name="Risk %"
                      stroke="#f59e0b" strokeWidth={2} dot={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </Card>

          {/* Selected machine snapshot */}
          {chartMachine && (() => {
            const latest = preds.get(chartMachine.id)?.[0];
            if (!latest) return null;
            const h      = safeN(latest.health_percentage);
            const rul    = safeN(latest.rul_estimate);
            const time   = rulToTime(rul);
            const hStat  = healthToStatus(h);
            return (
              <Card className={`p-4 border-l-4 ${
                hStat === "critical" ? "border-l-status-critical bg-status-critical/5" :
                hStat === "warning"  ? "border-l-status-warning bg-status-warning/5"   :
                "border-l-status-healthy bg-status-healthy/5"
              }`}>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-semibold text-sm">{chartMachine.name}</h4>
                  <StatusBadge status={hStat} />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <SnapStat
                    label="RUL"
                    value={`${Math.round(rul)} cyc`}
                    sub="cycles tersisa"
                    color={rul < 30 ? "text-status-critical" : rul < 80 ? "text-status-warning" : "text-foreground"}
                  />
                  <SnapStat
                    label="Est. Failure"
                    value={time.label}
                    sub="estimasi waktu rusak"
                    color={time.unit === "minutes" ? "text-status-critical" : time.unit === "hours" ? "text-status-warning" : "text-status-healthy"}
                  />
                  <SnapStat
                    label="Health"
                    value={`${Math.round(h)}%`}
                    sub={hStat}
                    color={healthTextColor(h)}
                  />
                </div>
                {latest.rule_alerts?.length > 0 && (
                  <div className="mt-3 text-[11px] bg-status-warning/10 border border-status-warning/20 rounded-lg px-3 py-2 text-status-warning flex items-start gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    {latest.rule_alerts[0]}
                  </div>
                )}
              </Card>
            );
          })()}
        </div>
      </div>
    </div>
  );
};

// ── Sub-components ────────────────────────────────────────────────────
const KpiCard = ({ icon, label, value, bg, text }: {
  icon: React.ReactNode; label: string; value: number | string; bg: string; text: string;
}) => (
  <Card className={`p-4 border ${bg} flex items-center gap-3`}>
    <div className={`h-9 w-9 rounded-lg ${bg} flex items-center justify-center shrink-0`}>{icon}</div>
    <div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`text-2xl font-display font-bold tabular-nums ${text}`}>{value}</div>
    </div>
  </Card>
);

const SnapStat = ({ label, value, sub, color }: {
  label: string; value: string; sub: string; color: string;
}) => (
  <div className="rounded-lg bg-background/60 border border-border/50 p-2.5 text-center">
    <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">{label}</div>
    <div className={`font-display font-bold text-sm tabular-nums ${color}`}>{value}</div>
    <div className="text-[10px] text-muted-foreground mt-0.5 capitalize">{sub}</div>
  </div>
);

export default Predictions;