import { useEffect, useState, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/StatusBadge";
import {
  Activity, AlertTriangle, CheckCircle2, Cpu,
  TrendingUp, Shield, Clock, Brain, Zap,
  ArrowUpRight, ArrowDownRight,
} from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip,
  CartesianGrid, RadialBarChart, RadialBar, PolarAngleAxis,
  AreaChart, Area,
} from "recharts";
import { Button } from "@/components/ui/button";
import { formatDistanceToNow } from "date-fns";
import { IS_DEMO } from "@/demo/config";
import { fetchDashboardStats } from "@/lib/ai-engine";

// ── Types ────────────────────────────────────────────────────────────
type Machine = {
  id: string; name: string; type: string; location: string;
  status: string; health_score: number; last_maintenance_at: string | null;
};
type Sensor = {
  id: string; recorded_at: string; machine_id: string; cycle?: number;
  [key: string]: any;
};
type Anomaly = {
  id: string; machine_id: string; severity: string;
  description: string; detected_at: string;
};
type Prediction = {
  id: string; machine_id: string; rul_estimate: number;
  health_percentage: number; risk_level: number;
  decision: string; predicted_at: string;
};
type DashboardStat = {
  id: string; machine_id: string; oee_score: number; oee_status: string;
  availability: number; performance: number; quality: number;
  estimated_mtbf_cycles: number; next_failure_cycle: number; recorded_at: string;
};

// ── Helpers ──────────────────────────────────────────────────────────
const safeN = (v: unknown, fb = 0): number => {
  const n = Number(v); return isFinite(n) && !isNaN(n) ? n : fb;
};

// Health logic: ≥80 healthy, 50–79 warning, <50 critical
const healthToStatus = (h: number): "healthy" | "warning" | "critical" => {
  if (h >= 80) return "healthy";
  if (h >= 50) return "warning";
  return "critical";
};
const healthBarColor = (h: number) =>
  h >= 80 ? "bg-status-healthy" : h >= 50 ? "bg-status-warning" : "bg-status-critical";
const healthTextColor = (h: number) =>
  h >= 80 ? "text-status-healthy" : h >= 50 ? "text-status-warning" : "text-status-critical";

// ── Component ────────────────────────────────────────────────────────
const Dashboard = () => {
  const navigate = useNavigate();
  const [machines, setMachines]         = useState<Machine[]>([]);
  const [sensors, setSensors]           = useState<Sensor[]>([]);
  const [anomalies, setAnomalies]       = useState<Anomaly[]>([]);
  const [predictions, setPredictions]   = useState<Prediction[]>([]);
  const [dashStats, setDashStats]       = useState<DashboardStat[]>([]);
  const [aiStats, setAiStats]           = useState<any>(null);
  const [selectedMachineId, setSelectedMachineId] = useState<string>("");
  const [tick, setTick]                 = useState(0); // force chart re-render on new sensor

  const latestRef = useRef({ dashStats, sensors, predictions, selectedMachineId });
  useEffect(() => {
    latestRef.current = { dashStats, sensors, predictions, selectedMachineId };
  }, [dashStats, sensors, predictions, selectedMachineId]);

  // ── AI stats trigger ─────────────────────────────────────────────
  const triggerAiStats = useCallback(async (
    machineId: string,
    curStats: DashboardStat[],
    curSensors: Sensor[],
    curPreds: Prediction[],
  ) => {
    try {
      const latestStat   = curStats.find((s) => s.machine_id === machineId);
      const latestSensor = [...curSensors].filter((s) => s.machine_id === machineId).at(-1);
      const recentPreds  = curPreds
        .filter((p) => p.machine_id === machineId)
        .slice(0, 5)
        .map((p) => safeN(p.rul_estimate, 0));
      const payload = {
        availability: safeN(latestStat?.availability, 0.88),
        performance:  safeN(latestStat?.performance,  0.85),
        quality:      safeN(latestStat?.quality,      0.95),
        cycle:        safeN(latestSensor?.cycle,       45),
        rul_history:  recentPreds.length > 0 ? recentPreds : [120, 115, 110, 105, 100],
      };
      const result = await fetchDashboardStats(payload, machineId);
      if (result) setAiStats(result);
    } catch { /* FastAPI offline */ }
  }, []);

  // ── Load + realtime ───────────────────────────────────────────────
  useEffect(() => {
    const load = async () => {
      const [m, s, a, p, ds] = await Promise.all([
        supabase.from("machines").select("*").order("name"),
        supabase.from("sensor_data").select("*").order("recorded_at", { ascending: false }).limit(200),
        supabase.from("anomalies").select("*").order("detected_at", { ascending: false }).limit(20),
        supabase.from("predictions").select("*").order("predicted_at", { ascending: false }).limit(100),
        supabase.from("dashboard_stats").select("*").order("recorded_at", { ascending: false }).limit(40),
      ]);
      const mData  = (m.data  ?? []) as Machine[];
      const sData  = ([...(s.data ?? [])].reverse()) as Sensor[];
      const aData  = (a.data  ?? []) as Anomaly[];
      const pData  = (p.data  ?? []) as Prediction[];
      const dsData = (ds.data ?? []) as DashboardStat[];

      setMachines(mData); setSensors(sData); setAnomalies(aData);
      setPredictions(pData); setDashStats(dsData);

      const initial = mData.find((mac) => mac.status === "critical") ?? mData[0];
      if (initial) {
        setSelectedMachineId(initial.id);
        triggerAiStats(initial.id, dsData, sData, pData);
      }
    };
    load();

    const ch = supabase.channel("dashboard-rt")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "sensor_data" }, (pl) => {
        setSensors((prev) => {
          const next = [...prev.slice(-199), pl.new as Sensor];
          setTick((t) => t + 1); // trigger chart re-render
          return next;
        });
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "anomalies" }, (pl) =>
        setAnomalies((prev) => [pl.new as Anomaly, ...prev].slice(0, 20))
      )
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "dashboard_stats" }, (pl) =>
        setDashStats((prev) => [pl.new as DashboardStat, ...prev].slice(0, 40))
      )
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "predictions" }, (pl) =>
        setPredictions((prev) => [pl.new as Prediction, ...prev].slice(0, 100))
      )
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "machines" }, (pl) =>
        setMachines((prev) =>
          prev.map((mm) => mm.id === (pl.new as any).id ? { ...mm, ...(pl.new as any) } : mm)
        )
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [triggerAiStats]);

  // Periodic AI re-trigger
  useEffect(() => {
    const id = setInterval(() => {
      const { dashStats: ds, sensors: sen, predictions: pr, selectedMachineId: mid } = latestRef.current;
      if (mid && (ds.length > 0 || sen.length > 0)) triggerAiStats(mid, ds, sen, pr);
    }, 5000);
    return () => clearInterval(id);
  }, [triggerAiStats]);

  // ── Derived — health logic: ≥80 healthy, 50–79 warning, <50 critical ──
  const total    = machines.length;
  // Gunakan health_score untuk menentukan status (bukan kolom status yang mungkin stale)
  const healthy  = machines.filter((m) => healthToStatus(safeN(m.health_score, 100)) === "healthy").length;
  const warning  = machines.filter((m) => healthToStatus(safeN(m.health_score, 100)) === "warning").length;
  const critical = machines.filter((m) => healthToStatus(safeN(m.health_score, 100)) === "critical").length;
  const atRisk   = warning + critical;
  const healthyPct = total ? Math.round((healthy / total) * 100) : 0;
  const avgHealth  = total
    ? Math.round(machines.reduce((s, m) => s + safeN(m.health_score, 100), 0) / total)
    : 0;

  const latestOeeScore = safeN(dashStats[0]?.oee_score, 0);
  const prevOeeScore   = safeN(dashStats[5]?.oee_score, latestOeeScore);
  const oeeTrend       = latestOeeScore - prevOeeScore;

  const oeeChart = [...dashStats].slice(0, 20).reverse().map((d, i) => ({
    i, oee: safeN(d.oee_score, 0),
    avail: Math.round(safeN(d.availability) * 100),
  }));

  const latestPredByMachine = new Map<string, Prediction>();
  for (const p of predictions) {
    if (!latestPredByMachine.has(p.machine_id)) latestPredByMachine.set(p.machine_id, p);
  }

  // ── Live sensor stream — animates on new data (tick changes) ─────
  const focusMachine  = machines.find((m) => m.id === selectedMachineId) ?? machines[0];
  const focusSensors  = sensors
    .filter((s) => s.machine_id === focusMachine?.id)
    .slice(-40) // ambil 40 titik terakhir agar chart terasa bergerak
    .map((s, i) => ({
      i,
      temp: safeN(s.bearing_temp ?? s.inlet_temp, 0),
      vib:  safeN(s.vibration_axial ?? s.vibration_radial, 0),
      cur:  safeN(s.motor_current, 0),
    }));

  const focusPred   = latestPredByMachine.get(focusMachine?.id ?? "");
  const focusHealth = focusPred
    ? safeN(focusPred.health_percentage)
    : safeN(focusMachine?.health_score, 0);

  const mtbfDisplay = aiStats?.reliability?.estimated_mtbf_cycles
    ? `${safeN(aiStats.reliability.estimated_mtbf_cycles)} cyc`
    : null;

  return (
    <div className="space-y-6 max-w-[1480px] mx-auto">

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl md:text-3xl font-display font-bold">Plant Overview</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Real-time view across {total} production assets · streaming from SCADA
          </p>
        </div>
        <div className="hidden md:flex flex-col items-end gap-1.5 text-xs text-muted-foreground">
          <div className="flex items-center gap-2 bg-muted/30 border border-border px-3 py-1.5 rounded-lg">
            <span className="h-2 w-2 rounded-full bg-status-healthy animate-pulse" />
            Live · updates every 5s
          </div>
          {mtbfDisplay && (
            <div className="flex items-center gap-1 text-[11px] text-blue-400 font-mono font-medium bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
              <Brain className="h-3 w-3" />
              AI MTBF: {mtbfDisplay}
            </div>
          )}
        </div>
      </div>

      {/* ── KPI Row ── */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <KPI icon={Cpu}          label="Active Machines"  value={total}             accent="primary"  />
        <KPI
          icon={CheckCircle2}
          label="Healthy"
          value={`${healthyPct}%`}
          sub={`${healthy}/${total} machines`}
          tooltip="Mesin dengan Health Score ≥ 80%"
          accent="healthy"
        />
        <KPI
          icon={AlertTriangle}
          label="At Risk"
          value={atRisk}
          sub={`${warning} warning · ${critical} critical`}
          tooltip="Mesin dengan Health Score < 80%"
          accent={critical > 0 ? "critical" : "warning"}
        />
        <KPI
          icon={Activity}
          label="Critical Alerts"
          value={anomalies.filter((a) => a.severity === "critical").length}
          sub="Active anomalies"
          accent="critical"
        />
        <KPI
          icon={TrendingUp}
          label="OEE"
          value={`${Math.round(latestOeeScore)}%`}
          sub={
            <span className={`flex items-center gap-0.5 ${oeeTrend >= 0 ? "text-status-healthy" : "text-status-critical"}`}>
              {oeeTrend >= 0
                ? <ArrowUpRight className="h-3 w-3" />
                : <ArrowDownRight className="h-3 w-3" />}
              {oeeTrend >= 0 ? "+" : ""}{oeeTrend.toFixed(1)} pts
            </span>
          }
          accent="accent"
        />
      </div>

      {/* ── Health logic legend ── */}
      <div className="flex flex-wrap gap-2 text-xs">
        {[
          { color: "bg-status-healthy", label: "Healthy: ≥ 80%" },
          { color: "bg-status-warning", label: "Warning: 50–79%" },
          { color: "bg-status-critical", label: "Critical: < 50%" },
        ].map((l) => (
          <span key={l.label} className="flex items-center gap-1.5 text-muted-foreground bg-muted/40 border border-border px-2.5 py-1 rounded-full">
            <span className={`h-2 w-2 rounded-full ${l.color}`} />{l.label}
          </span>
        ))}
        {!IS_DEMO && (
          <span className="text-muted-foreground text-[11px] flex items-center gap-1 px-2">
            <Zap className="h-3 w-3" />
            Health Score diambil dari kolom <code className="bg-muted px-1 rounded">health_score</code> di tabel <code className="bg-muted px-1 rounded">machines</code>, di-update setiap tick oleh simulator via FastAPI
          </span>
        )}
      </div>

      {/* ── Middle Row ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">

        {/* Plant Health Gauge */}
        <Card className="p-5 lg:col-span-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-semibold">Plant Health Score</h3>
            <span className="text-xs text-muted-foreground">avg across {total} machines</span>
          </div>

          <div className="relative h-44">
            <ResponsiveContainer width="100%" height="100%">
              <RadialBarChart
                innerRadius="68%" outerRadius="100%"
                data={[{
                  name: "h", value: avgHealth,
                  fill: avgHealth >= 80
                    ? "hsl(var(--status-healthy))"
                    : avgHealth >= 50
                    ? "hsl(var(--status-warning))"
                    : "hsl(var(--status-critical))",
                }]}
                startAngle={210} endAngle={-30}
              >
                <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
                <RadialBar dataKey="value" cornerRadius={16} background={{ fill: "hsl(var(--muted))" }} />
              </RadialBarChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <div className={`text-4xl font-display font-bold ${healthTextColor(avgHealth)}`}>
                {avgHealth}
              </div>
              <div className="text-xs text-muted-foreground uppercase tracking-wider mt-0.5">
                Health · /100
              </div>
              <StatusBadge status={healthToStatus(avgHealth)} className="mt-2" />
            </div>
          </div>

          {/* Fleet breakdown */}
          <div className="grid grid-cols-3 gap-2 mt-3">
            {[
              { label: "Healthy", count: healthy, color: "text-status-healthy", bg: "bg-status-healthy/10" },
              { label: "Warning", count: warning, color: "text-status-warning", bg: "bg-status-warning/10" },
              { label: "Critical", count: critical, color: "text-status-critical", bg: "bg-status-critical/10" },
            ].map((item) => (
              <div key={item.label} className={`rounded-lg ${item.bg} p-2 text-center`}>
                <div className={`text-xl font-display font-bold tabular-nums ${item.color}`}>{item.count}</div>
                <div className="text-[10px] text-muted-foreground uppercase tracking-wide">{item.label}</div>
              </div>
            ))}
          </div>

          {/* OEE mini chart */}
          <div className="border-t pt-3 mt-3">
            <div className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
              <TrendingUp className="h-3 w-3" />OEE trend (last ticks)
            </div>
            <div className="h-16">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={oeeChart}>
                  <defs>
                    <linearGradient id="oeeFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%"   stopColor="hsl(var(--accent))" stopOpacity={0.5} />
                      <stop offset="100%" stopColor="hsl(var(--accent))" stopOpacity={0}   />
                    </linearGradient>
                  </defs>
                  <Area type="monotone" dataKey="oee" stroke="hsl(var(--accent))"
                    strokeWidth={2} fill="url(#oeeFill)" dot={false} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </Card>

        {/* Live Sensor Stream — animates on real-time insert */}
        <Card className="p-5 lg:col-span-5 flex flex-col">
          <div className="flex items-start justify-between mb-3">
            <div className="flex-1 min-w-0 mr-3">
              <h3 className="font-semibold mb-2 flex items-center gap-2">
                Live Sensor Stream
                <span className="flex items-center gap-1 text-[10px] text-status-healthy bg-status-healthy/10 border border-status-healthy/20 px-1.5 py-0.5 rounded-full font-normal">
                  <span className="h-1.5 w-1.5 rounded-full bg-status-healthy animate-pulse" />
                  LIVE
                </span>
              </h3>
              <select
                value={selectedMachineId}
                onChange={(e) => setSelectedMachineId(e.target.value)}
                className="w-full bg-muted/40 border border-border text-sm rounded-md px-3 py-1.5 focus:ring-1 focus:ring-primary outline-none"
              >
                {machines.length === 0 && <option value="">Loading assets…</option>}
                {machines.map((m) => (
                  <option key={m.id} value={m.id}>{m.name} · {m.location}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col items-end gap-1.5 shrink-0 mt-1">
              {focusMachine && <StatusBadge status={healthToStatus(focusHealth)} />}
              {focusPred && (
                <span className={`text-xs font-mono font-bold tabular-nums ${healthTextColor(focusHealth)}`}>
                  {Math.round(focusHealth)}%
                </span>
              )}
            </div>
          </div>

          {/* Chart — key={tick} forces re-render on each new sensor insert */}
          <div className="h-52 flex-1" key={`chart-${selectedMachineId}-${tick}`}>
            {focusSensors.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2">
                <Activity className="h-8 w-8 opacity-25 animate-pulse" />
                <span className="text-sm">Menunggu data sensor…</span>
                <span className="text-xs opacity-50">Pastikan simulator sedang berjalan</span>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={focusSensors} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="i" hide />
                  <YAxis tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip
                    contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 11 }}
                    labelFormatter={() => ""}
                  />
                  <Line type="monotone" dataKey="temp" stroke="hsl(var(--status-critical))"
                    strokeWidth={2} dot={false} name="Bearing Temp (°C)"  isAnimationActive={false} />
                  <Line type="monotone" dataKey="vib"  stroke="hsl(var(--accent))"
                    strokeWidth={2} dot={false} name="Vibration Axial"    isAnimationActive={false} />
                  <Line type="monotone" dataKey="cur"  stroke="hsl(var(--primary))"
                    strokeWidth={2} dot={false} name="Motor Current (A)"  isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="flex gap-4 text-xs mt-2.5 pt-2.5 border-t">
            <LegendDot color="hsl(var(--status-critical))" label="Bearing Temp" />
            <LegendDot color="hsl(var(--accent))"          label="Vibration"    />
            <LegendDot color="hsl(var(--primary))"         label="Motor Current" />
            <span className="ml-auto text-muted-foreground">{focusSensors.length} pts</span>
          </div>
        </Card>

        {/* Live Alerts */}
        <Card className="p-5 lg:col-span-3">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold">Live Alerts</h3>
            <Button variant="ghost" size="sm" onClick={() => navigate("/anomalies")}>All</Button>
          </div>
          <div className="space-y-2 max-h-[340px] overflow-y-auto pr-0.5">
            {anomalies.length === 0 && (
              <div className="text-center py-6 text-muted-foreground">
                <CheckCircle2 className="h-7 w-7 mx-auto mb-2 text-status-healthy opacity-50" />
                <p className="text-sm">No anomalies yet</p>
                <p className="text-xs mt-0.5 opacity-60">System warming up</p>
              </div>
            )}
            {anomalies.slice(0, 10).map((a) => {
              const m = machines.find((mm) => mm.id === a.machine_id);
              return (
                <button
                  key={a.id}
                  onClick={() => navigate(`/machines/${a.machine_id}`)}
                  className={`w-full text-left rounded-xl border p-3 transition-all hover:shadow-md border-l-4 ${
                    a.severity === "critical"
                      ? "border-l-status-critical bg-status-critical/5 border-status-critical/20"
                      : a.severity === "warning"
                      ? "border-l-status-warning bg-status-warning/5 border-status-warning/20"
                      : "border-l-primary/30 bg-muted/30 border-border"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-mono font-bold truncate">{m?.name ?? "—"}</span>
                    <StatusBadge status={a.severity} />
                  </div>
                  <p className="text-xs line-clamp-2 text-muted-foreground">{a.description}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">
                    {formatDistanceToNow(new Date(a.detected_at), { addSuffix: true })}
                  </p>
                </button>
              );
            })}
          </div>
        </Card>
      </div>

      {/* ── AI Stats Row ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <AIStatCard
          icon={<Clock className="h-5 w-5 text-primary" />}
          title="MTBF Estimate"
          value={aiStats?.reliability?.estimated_mtbf_cycles
            ? `${safeN(aiStats.reliability.estimated_mtbf_cycles)} cyc` : "—"}
          detail="Mean Time Between Failures (dari AI)"
          tone="primary"
        />
        <AIStatCard
          icon={<Zap className="h-5 w-5 text-status-warning" />}
          title="Next Failure Cycle"
          value={aiStats?.reliability?.next_failure_cycle
            ? `Cycle ${safeN(aiStats.reliability.next_failure_cycle)}` : "—"}
          detail="Prediksi siklus kegagalan berikutnya"
          tone="warning"
        />
        <AIStatCard
          icon={<TrendingUp className="h-5 w-5 text-status-healthy" />}
          title="OEE Score"
          value={aiStats?.oee_metrics?.score != null
            ? `${safeN(aiStats.oee_metrics.score)}%`
            : `${Math.round(latestOeeScore)}%`}
          detail={aiStats?.oee_metrics?.status ?? dashStats[0]?.oee_status ?? "dari dashboard_stats"}
          tone="healthy"
        />
        <AIStatCard
          icon={<Shield className="h-5 w-5 text-status-critical" />}
          title="Food Safety Risk"
          value={critical > 0 ? "Elevated" : "Normal"}
          detail={`${critical} critical asset${critical === 1 ? "" : "s"} terdeteksi`}
          tone={critical > 0 ? "critical" : "healthy"}
        />
      </div>

      {/* ── All Machines Table ── */}
      <Card className="p-0 overflow-hidden">
        <div className="p-5 border-b flex items-center justify-between">
          <h3 className="font-semibold">All Machines</h3>
          <Button variant="outline" size="sm" onClick={() => navigate("/machines")}>
            Open monitoring →
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-[10px] uppercase text-muted-foreground tracking-wider">
              <tr>
                <th className="text-left p-3">Machine</th>
                <th className="text-left p-3">Type</th>
                <th className="text-left p-3">Status</th>
                <th className="text-left p-3">Health</th>
                <th className="text-left p-3">RUL</th>
                <th className="text-left p-3">Risk</th>
                <th className="text-left p-3 hidden md:table-cell">Last Maintenance</th>
              </tr>
            </thead>
            <tbody>
              {machines.map((m) => {
                const p      = latestPredByMachine.get(m.id);
                const h      = p ? safeN(p.health_percentage) : safeN(m.health_score);
                const hSt    = healthToStatus(h);
                const riskSt = !p ? null
                  : p.decision === "CRITICAL" || safeN(p.risk_level) >= 0.8 ? "critical"
                  : p.decision === "WARNING"  || safeN(p.risk_level) >= 0.5 ? "warning"
                  : "healthy";

                return (
                  <tr key={m.id}
                    className="border-t hover:bg-muted/30 cursor-pointer transition-smooth"
                    onClick={() => navigate(`/machines/${m.id}`)}
                  >
                    <td className="p-3">
                      <div className="font-mono font-semibold">{m.name}</div>
                      <div className="text-xs text-muted-foreground">{m.location}</div>
                    </td>
                    <td className="p-3 text-muted-foreground">{m.type}</td>
                    <td className="p-3"><StatusBadge status={hSt} /></td>
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-1.5 rounded-full bg-muted overflow-hidden">
                          <div className={`h-full ${healthBarColor(h)}`}
                            style={{ width: `${Math.min(100, h)}%` }} />
                        </div>
                        <span className={`text-xs font-semibold tabular-nums ${healthTextColor(h)}`}>
                          {Math.round(h)}%
                        </span>
                      </div>
                    </td>
                    <td className="p-3 font-mono text-xs">
                      {p ? `${Math.round(safeN(p.rul_estimate))} cyc` : "—"}
                    </td>
                    <td className="p-3">
                      {riskSt ? <StatusBadge status={riskSt} /> : "—"}
                    </td>
                    <td className="p-3 text-muted-foreground text-xs hidden md:table-cell">
                      {m.last_maintenance_at
                        ? formatDistanceToNow(new Date(m.last_maintenance_at), { addSuffix: true })
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

// ── Sub-components ────────────────────────────────────────────────────
const KPI = ({ icon: Icon, label, value, sub, accent, tooltip }: any) => {
  const tones: Record<string, string> = {
    primary:  "from-primary/10 to-primary/0",
    healthy:  "from-status-healthy/10 to-status-healthy/0",
    warning:  "from-status-warning/15 to-status-warning/0",
    critical: "from-status-critical/15 to-status-critical/0",
    accent:   "from-accent/15 to-accent/0",
  };
  const iconColor: Record<string, string> = {
    primary:  "text-primary",   healthy:  "text-status-healthy",
    warning:  "text-status-warning", critical: "text-status-critical", accent: "text-accent-foreground",
  };
  return (
    <Card className="relative overflow-hidden" title={tooltip}>
      <div className={`absolute inset-0 bg-gradient-to-br ${tones[accent] ?? tones.primary} pointer-events-none`} />
      <div className="relative p-5">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs text-muted-foreground uppercase tracking-wider">{label}</span>
          <Icon className={`h-4 w-4 opacity-70 ${iconColor[accent]}`} />
        </div>
        <div className="text-3xl font-display font-bold tabular-nums">{value}</div>
        {sub && <div className="text-xs text-muted-foreground mt-1.5">{sub}</div>}
      </div>
    </Card>
  );
};

const AIStatCard = ({ icon, title, value, detail, tone }: any) => {
  const map: Record<string, string> = {
    primary:  "bg-primary/5 text-primary border-primary/15",
    warning:  "bg-status-warning/5 text-status-warning border-status-warning/15",
    healthy:  "bg-status-healthy/5 text-status-healthy border-status-healthy/15",
    critical: "bg-status-critical/5 text-status-critical border-status-critical/20",
  };
  return (
    <Card className={`p-4 border ${map[tone]}`}>
      <div className="flex items-center gap-2 mb-2">{icon}
        <span className="text-xs uppercase tracking-wider opacity-80">{title}</span>
      </div>
      <div className="text-2xl font-display font-bold tabular-nums mt-1">{value}</div>
      <div className="text-[11px] opacity-70 mt-1 leading-tight">{detail}</div>
    </Card>
  );
};

const LegendDot = ({ color, label }: { color: string; label: string }) => (
  <span className="flex items-center gap-1.5 text-muted-foreground">
    <span className="h-2 w-2 rounded-sm shrink-0" style={{ background: color }} />{label}
  </span>
);

export default Dashboard;