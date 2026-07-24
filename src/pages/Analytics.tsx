import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import {
  Activity, BarChart3, CheckCircle, Clock,
  Settings, ShieldAlert, Target, TrendingUp,
  Cpu, Zap, AlertTriangle, ArrowUpRight, ArrowDownRight,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart, Area,
  XAxis, YAxis, Tooltip, CartesianGrid,
  LineChart, Line, Legend,
  RadarChart, Radar, PolarGrid, PolarAngleAxis,
  BarChart, Bar, Cell,
} from "recharts";
import { format } from "date-fns";

// ── Types (new schema: dashboard_stats) ─────────────────────────────
type DashboardStat = {
  id: string;
  machine_id: string;
  availability: number;       // 0–1
  performance: number;        // 0–1
  quality: number;            // 0–1
  oee_score: number;          // 0–100 langsung dari FastAPI
  oee_status: string;
  estimated_mtbf_cycles: number;
  next_failure_cycle: number;
  recorded_at: string;
};

type Machine = { id: string; name: string; type: string; status: string; health_score: number };

// ── Helper ───────────────────────────────────────────────────────────
const safeN = (v: unknown, fb = 0): number => {
  const n = Number(v);
  return isFinite(n) && !isNaN(n) ? n : fb;
};

const pct = (v: number) => Math.round(safeN(v) * 100);   // 0–1 → 0–100
const oeeColor = (score: number) => {
  if (score >= 85) return "text-status-healthy";
  if (score >= 65) return "text-status-warning";
  return "text-status-critical";
};
const oeeLabel = (score: number) => {
  if (score >= 85) return { label: "World Class", color: "bg-status-healthy/10 text-status-healthy border-status-healthy/20" };
  if (score >= 65) return { label: "Fair",        color: "bg-status-warning/10 text-status-warning border-status-warning/20"  };
  return              { label: "Poor",        color: "bg-status-critical/10 text-status-critical border-status-critical/20" };
};

const COLORS = ["hsl(var(--primary))", "hsl(var(--accent))", "#f59e0b", "hsl(var(--status-healthy))"];

// ── Component ────────────────────────────────────────────────────────
const Analytics = () => {
  const [stats, setStats]       = useState<DashboardStat[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [loading, setLoading]   = useState(true);
  const [selectedMachineId, setSelectedMachineId] = useState<string>("all");

  // ── Load ─────────────────────────────────────────────────────────
  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const [{ data: s }, { data: m }] = await Promise.all([
        supabase
          .from("dashboard_stats")           // ← schema baru (bukan oee_metrics)
          .select("*")
          .order("recorded_at", { ascending: false })
          .limit(300),
        supabase.from("machines").select("id,name,type,status,health_score"),
      ]);
      setStats(((s ?? []) as DashboardStat[]).reverse());
      setMachines((m ?? []) as Machine[]);
      if (m && m.length > 0) setSelectedMachineId("all");
      setLoading(false);
    };
    load();

    const ch = supabase
      .channel("analytics-rt")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "dashboard_stats" },
        (pl) => {
          setStats((prev) => {
            const next = [...prev, pl.new as DashboardStat];
            return next.length > 300 ? next.slice(next.length - 300) : next;
          });
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(ch); };
  }, []);

  // ── Filter by machine ─────────────────────────────────────────────
  const filteredStats = selectedMachineId === "all"
    ? stats
    : stats.filter((s) => s.machine_id === selectedMachineId);

  // Latest overall (average semua mesin atau mesin terpilih)
  const latestPerMachine = new Map<string, DashboardStat>();
  for (const s of [...stats].reverse()) {
    if (!latestPerMachine.has(s.machine_id)) latestPerMachine.set(s.machine_id, s);
  }
  const latestList = [...latestPerMachine.values()];

  const avgOee   = latestList.length ? latestList.reduce((a, s) => a + safeN(s.oee_score), 0) / latestList.length : 0;
  const avgAvail = latestList.length ? pct(latestList.reduce((a, s) => a + safeN(s.availability), 0) / latestList.length) : 0;
  const avgPerf  = latestList.length ? pct(latestList.reduce((a, s) => a + safeN(s.performance),  0) / latestList.length) : 0;
  const avgQual  = latestList.length ? pct(latestList.reduce((a, s) => a + safeN(s.quality),      0) / latestList.length) : 0;

  // Single selected machine latest
  const singleLatest = selectedMachineId !== "all"
    ? latestPerMachine.get(selectedMachineId)
    : null;

  const displayOee   = singleLatest ? Math.round(safeN(singleLatest.oee_score))   : Math.round(avgOee);
  const displayAvail = singleLatest ? pct(safeN(singleLatest.availability))        : avgAvail;
  const displayPerf  = singleLatest ? pct(safeN(singleLatest.performance))         : avgPerf;
  const displayQual  = singleLatest ? pct(safeN(singleLatest.quality))             : avgQual;

  // ── Chart data ────────────────────────────────────────────────────
  // Ambil max 60 titik untuk chart, average per menit kalau data banyak
  const chartData = filteredStats.slice(-60).map((s) => ({
    time:         format(new Date(s.recorded_at), "HH:mm"),
    oee:          Math.round(safeN(s.oee_score)),
    availability: pct(safeN(s.availability)),
    performance:  pct(safeN(s.performance)),
    quality:      pct(safeN(s.quality)),
  }));

  // Radar chart data: latest per machine
  const radarData = [
    { metric: "Availability", value: displayAvail },
    { metric: "Performance",  value: displayPerf  },
    { metric: "Quality",      value: displayQual  },
    { metric: "OEE",          value: displayOee   },
  ];

  // Per-machine bar chart
  const machineBarData = machines.map((m) => {
    const stat = latestPerMachine.get(m.id);
    return {
      name:  m.name.replace("Centrifugal ", "").replace(" Station", "").replace(" Unit", ""),
      oee:   stat ? Math.round(safeN(stat.oee_score)) : 0,
      health: Math.round(safeN(m.health_score)),
    };
  });

  // MTBF summary
  const avgMtbf = latestList.length
    ? Math.round(latestList.reduce((a, s) => a + safeN(s.estimated_mtbf_cycles), 0) / latestList.length)
    : 0;
  const avgNextFailure = latestList.length
    ? Math.round(latestList.reduce((a, s) => a + safeN(s.next_failure_cycle), 0) / latestList.length)
    : 0;

  const oeeInfo = oeeLabel(displayOee);

  // Trend: bandingkan 10 data terakhir vs 10 sebelumnya
  const last10  = filteredStats.slice(-10);
  const prev10  = filteredStats.slice(-20, -10);
  const trendOee = last10.length && prev10.length
    ? Math.round(
        last10.reduce((a, s) => a + safeN(s.oee_score), 0) / last10.length -
        prev10.reduce((a, s) => a + safeN(s.oee_score), 0) / prev10.length
      )
    : 0;

  return (
    <div className="space-y-6 max-w-[1480px] mx-auto">

      {/* ── Header ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-display font-bold flex items-center gap-2">
            <BarChart3 className="h-7 w-7 text-primary" />
            Analytics & OEE Tracking
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            Real-time OEE monitoring · data dari FastAPI via <code className="text-xs bg-muted px-1 py-0.5 rounded">dashboard_stats</code>
          </p>
        </div>

        <div className="flex items-center gap-3">
          {/* Machine filter */}
          <select
            value={selectedMachineId}
            onChange={(e) => setSelectedMachineId(e.target.value)}
            className="bg-muted/40 border border-border text-sm rounded-md px-3 py-1.5 focus:ring-1 focus:ring-primary outline-none"
          >
            <option value="all">All Machines (avg)</option>
            {machines.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>

          <div className="flex items-center gap-2 bg-muted/30 px-3 py-1.5 rounded-lg border border-border text-xs">
            <span className="h-2 w-2 rounded-full bg-status-healthy animate-pulse" />
            <span className="text-muted-foreground font-medium">Live</span>
          </div>
        </div>
      </div>

      {/* ── KPI Cards ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* OEE Overall — main card */}
        <Card className="relative overflow-hidden p-6 col-span-2 lg:col-span-1 bg-gradient-to-br from-primary/10 to-primary/0 border-primary/20">
          <div className="flex justify-between items-start mb-3">
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider">OEE Overall</div>
            <Target className="h-4 w-4 text-primary opacity-70" />
          </div>
          <div className="flex items-baseline gap-1 mb-2">
            <span className={`text-5xl font-display font-bold tabular-nums ${oeeColor(displayOee)}`}>
              {loading ? "—" : displayOee}
            </span>
            <span className="text-xl text-muted-foreground">%</span>
          </div>
          <div className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border font-medium ${oeeInfo.color}`}>
            {oeeInfo.label}
          </div>
          {trendOee !== 0 && (
            <div className={`flex items-center gap-1 text-xs mt-2 ${trendOee > 0 ? "text-status-healthy" : "text-status-critical"}`}>
              {trendOee > 0
                ? <ArrowUpRight className="h-3 w-3" />
                : <ArrowDownRight className="h-3 w-3" />}
              {trendOee > 0 ? "+" : ""}{trendOee} pts vs prev 10 ticks
            </div>
          )}
          <p className="text-[11px] text-muted-foreground mt-3 pt-3 border-t border-border/50">
            Availability × Performance × Quality
          </p>
        </Card>

        <OeeCard title="Availability" value={loading ? 0 : displayAvail} icon={Clock}
          description="Operating Time / Planned Time"
          colorClass={oeeColor(displayAvail)}
          bar={{ value: displayAvail, color: "hsl(var(--accent))" }}
        />
        <OeeCard title="Performance" value={loading ? 0 : displayPerf} icon={Settings}
          description="Ideal Cycle / Operating Time"
          colorClass={oeeColor(displayPerf)}
          bar={{ value: displayPerf, color: "#f59e0b" }}
        />
        <OeeCard title="Quality" value={loading ? 0 : displayQual} icon={CheckCircle}
          description="Good Count / Total Count"
          colorClass={oeeColor(displayQual)}
          bar={{ value: displayQual, color: "hsl(var(--status-healthy))" }}
        />
      </div>

      {/* ── Reliability KPI ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <ReliabilityCard icon={<Cpu className="h-5 w-5 text-primary" />}
          label="Est. MTBF" value={`${avgMtbf} cyc`}
          sub="Mean Time Between Failures" color="text-primary" />
        <ReliabilityCard icon={<AlertTriangle className="h-5 w-5 text-status-warning" />}
          label="Next Failure" value={avgNextFailure > 0 ? `Cycle ${avgNextFailure}` : "—"}
          sub="Predicted by FastAPI AI" color="text-status-warning" />
        <ReliabilityCard icon={<Activity className="h-5 w-5 text-status-healthy" />}
          label="Machines Active" value={`${machines.filter(m => m.status !== "offline").length}/${machines.length}`}
          sub="Connected assets" color="text-status-healthy" />
        <ReliabilityCard icon={<Zap className="h-5 w-5 text-accent-foreground" />}
          label="OEE Status" value={oeeInfo.label}
          sub="Industry benchmark" color="text-foreground" />
      </div>

      {/* ── Charts Row 1 ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* OEE Trend (Area) */}
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold">OEE Trend Timeline</h3>
              <p className="text-xs text-muted-foreground">Historical trajectory · last {chartData.length} ticks</p>
            </div>
            <TrendingUp className="h-4 w-4 text-muted-foreground opacity-50" />
          </div>
          <div className="h-64">
            {loading ? (
              <Skeleton />
            ) : chartData.length === 0 ? (
              <Empty msg="Belum ada data OEE — simulator perlu dijalankan dulu." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="oeeGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor="hsl(var(--primary))" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0}    />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" tickMargin={8} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip
                    contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                    formatter={(v: any) => [`${v}%`]}
                  />
                  <Area type="monotone" dataKey="oee" name="OEE"
                    stroke="hsl(var(--primary))" strokeWidth={2.5}
                    fill="url(#oeeGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        {/* Radar Chart */}
        <Card className="p-5">
          <div className="mb-4">
            <h3 className="font-semibold">Factor Radar</h3>
            <p className="text-xs text-muted-foreground">A · P · Q vs OEE</p>
          </div>
          <div className="h-64">
            {loading ? <Skeleton /> : (
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData}>
                  <PolarGrid stroke="hsl(var(--border))" />
                  <PolarAngleAxis dataKey="metric" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                  <Radar name="Score" dataKey="value" stroke="hsl(var(--primary))"
                    fill="hsl(var(--primary))" fillOpacity={0.25} strokeWidth={2} />
                  <Tooltip
                    contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                    formatter={(v: any) => [`${v}%`]}
                  />
                </RadarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      {/* ── Charts Row 2 ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* A vs P vs Q Line Chart */}
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold">Factor Breakdown</h3>
              <p className="text-xs text-muted-foreground">Availability vs Performance vs Quality</p>
            </div>
          </div>
          <div className="h-56">
            {loading ? <Skeleton /> : chartData.length === 0 ? <Empty msg="No data yet." /> : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.5} />
                  <XAxis dataKey="time" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip
                    contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                    formatter={(v: any) => [`${v}%`]}
                  />
                  <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
                  <Line type="monotone" dataKey="availability" name="Availability"
                    stroke="hsl(var(--accent))" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="performance"  name="Performance"
                    stroke="#f59e0b"              strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="quality"      name="Quality"
                    stroke="hsl(var(--status-healthy))" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        {/* Per-machine OEE Bar Chart */}
        <Card className="p-5">
          <div className="mb-4">
            <h3 className="font-semibold">OEE per Machine</h3>
            <p className="text-xs text-muted-foreground">Latest score per asset</p>
          </div>
          <div className="h-56">
            {loading ? <Skeleton /> : machineBarData.length === 0 ? <Empty msg="No machines." /> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={machineBarData} margin={{ top: 5, right: 5, left: -20, bottom: 0 }} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" width={70} />
                  <Tooltip
                    contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                    formatter={(v: any) => [`${v}%`]}
                  />
                  <Bar dataKey="oee" name="OEE" radius={[0, 4, 4, 0]}>
                    {machineBarData.map((entry, i) => (
                      <Cell
                        key={i}
                        fill={entry.oee >= 85 ? "hsl(var(--status-healthy))" :
                              entry.oee >= 65 ? "#f59e0b" :
                              "hsl(var(--status-critical))"}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      {/* ── Six Big Losses ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <LossCard
          title="Availability Losses"
          items={["Equipment Failure (Breakdowns)", "Setup & Adjustments"]}
          icon={Activity}
          tone="text-status-critical bg-status-critical/5 border-status-critical/20"
        />
        <LossCard
          title="Performance Losses"
          items={["Idling & Minor Stops", "Reduced Speed"]}
          icon={TrendingUp}
          tone="text-status-warning bg-status-warning/5 border-status-warning/20"
        />
        <LossCard
          title="Quality Losses"
          items={["Process Defects", "Reduced Yield"]}
          icon={ShieldAlert}
          tone="text-primary bg-primary/5 border-primary/20"
        />
      </div>
    </div>
  );
};

// ── Sub-components ────────────────────────────────────────────────────

const OeeCard = ({ title, value, icon: Icon, description, colorClass, bar }: {
  title: string; value: number; icon: any; description: string;
  colorClass: string; bar: { value: number; color: string };
}) => (
  <Card className="relative overflow-hidden p-5">
    <div className="flex justify-between items-start mb-3">
      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{title}</span>
      <Icon className="h-4 w-4 text-muted-foreground opacity-60" />
    </div>
    <div className="flex items-baseline gap-1 mb-3">
      <span className={`text-4xl font-display font-bold tabular-nums ${colorClass}`}>{value}</span>
      <span className="text-lg text-muted-foreground">%</span>
    </div>
    {/* Mini progress bar */}
    <div className="h-1.5 rounded-full bg-muted overflow-hidden mb-3">
      <div
        className="h-full rounded-full transition-all duration-500"
        style={{ width: `${Math.min(100, value)}%`, background: bar.color }}
      />
    </div>
    <p className="text-[11px] text-muted-foreground">{description}</p>
  </Card>
);

const ReliabilityCard = ({ icon, label, value, sub, color }: {
  icon: React.ReactNode; label: string; value: string; sub: string; color: string;
}) => (
  <Card className="p-4 flex items-start gap-3">
    <div className="mt-0.5 shrink-0">{icon}</div>
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">{label}</div>
      <div className={`text-xl font-display font-bold tabular-nums ${color}`}>{value}</div>
      <div className="text-[11px] text-muted-foreground mt-0.5 truncate">{sub}</div>
    </div>
  </Card>
);

const LossCard = ({ title, items, icon: Icon, tone }: {
  title: string; items: string[]; icon: any; tone: string;
}) => (
  <Card className={`p-5 border ${tone}`}>
    <div className="flex items-center gap-2 mb-3">
      <Icon className="h-4 w-4" />
      <h4 className="font-semibold text-sm">{title}</h4>
    </div>
    <ul className="space-y-2">
      {items.map((item, i) => (
        <li key={i} className="text-sm flex items-center gap-2 text-muted-foreground">
          <div className="w-1.5 h-1.5 rounded-full bg-current opacity-50 shrink-0" />
          {item}
        </li>
      ))}
    </ul>
  </Card>
);

const Skeleton = () => (
  <div className="h-full flex items-center justify-center">
    <div className="space-y-2 w-full px-4">
      {[60, 80, 50, 70, 40].map((w, i) => (
        <div key={i} className="h-3 rounded bg-muted animate-pulse" style={{ width: `${w}%` }} />
      ))}
    </div>
  </div>
);

const Empty = ({ msg }: { msg: string }) => (
  <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2">
    <BarChart3 className="h-8 w-8 opacity-20" />
    <p className="text-sm text-center max-w-xs">{msg}</p>
  </div>
);

export default Analytics;