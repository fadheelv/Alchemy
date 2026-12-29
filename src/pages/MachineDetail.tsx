import { useEffect, useState, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { BRAND } from "@/demo/config";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/StatusBadge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader,
  DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  ResponsiveContainer, LineChart, Line,
  XAxis, YAxis, Tooltip, CartesianGrid,
  AreaChart, Area,
} from "recharts";
import {
  ArrowLeft, Brain, MapPin, Calendar, Wrench,
  UserCheck, Sparkles, Gauge, Cpu, Activity,
  Trash2, CheckCircle2, AlertTriangle, ShieldAlert,
  Bell, TrendingDown, Clock, Zap, ChevronRight,
  MessageCircle, PhoneCall,
} from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNow, format } from "date-fns";

// ── Types (new schema) ───────────────────────────────────────────────
type Machine = {
  id: string;
  machine_code?: string;
  name: string;
  type: string;
  location: string;
  status: string;
  health_score: number;
  installed_at: string | null;
  last_maintenance_at: string | null;
  is_active: boolean;
  manufacturer?: string | null;
};

type SensorRow = {
  id: string; machine_id: string; recorded_at: string;
  bearing_temp?: number; inlet_temp?: number; outlet_temp?: number;
  vibration_axial?: number; vibration_radial?: number;
  motor_current?: number; cycle?: number;
};

type PredictionRow = {
  id: string; machine_id: string;
  rul_estimate: number; health_percentage: number;
  risk_level: number; decision: string;
  rule_alerts: string[];
  top_contributing_sensors: { sensor: string; impact: number }[];
  predicted_at: string;
};

type AnomalyRow = {
  id: string; machine_id: string;
  severity: string; description: string;
  anomaly_type: string; is_resolved: boolean;
  detected_at: string;
};

type NotificationRow = {
  id: string; machine_id: string;
  channel: string; subject: string | null;
  message: string; severity: string;
  trigger_type: string | null; created_at: string;
};

// ── Helpers ──────────────────────────────────────────────────────────
const safeN = (v: unknown, fb = 0): number => {
  const n = Number(v); return isFinite(n) && !isNaN(n) ? n : fb;
};

const healthToStatus = (h: number): "healthy" | "warning" | "critical" => {
  if (h >= 80) return "healthy";
  if (h >= 50) return "warning";
  return "critical";
};

const healthBarColor = (h: number) =>
  h >= 80 ? "bg-status-healthy" : h >= 50 ? "bg-status-warning" : "bg-status-critical";

const healthTextColor = (h: number) =>
  h >= 80 ? "text-status-healthy" : h >= 50 ? "text-status-warning" : "text-status-critical";

const severityIcon = (s: string) => {
  if (s === "critical") return <ShieldAlert className="h-4 w-4 text-status-critical" />;
  if (s === "warning")  return <AlertTriangle className="h-4 w-4 text-status-warning" />;
  return <Activity className="h-4 w-4 text-primary" />;
};

// RUL cycles → estimated time
const MINUTES_PER_CYCLE = 5;
const rulToTime = (cycles: number) => {
  const hours = (cycles * MINUTES_PER_CYCLE) / 60;
  const days  = hours / 24;
  if (hours < 1)       return `~${Math.round(cycles * MINUTES_PER_CYCLE)} menit`;
  if (hours < 24)      return `~${hours.toFixed(1)} jam`;
  if (days  < 7)       return `~${days.toFixed(1)} hari`;
  return `~${(days / 7).toFixed(1)} minggu`;
};

// ── Component ─────────────────────────────────────────────────────────
const MachineDetail = () => {
  const { id }   = useParams();
  const navigate = useNavigate();

  const [machine,       setMachine]       = useState<Machine | null>(null);
  const [sensors,       setSensors]       = useState<SensorRow[]>([]);
  const [prediction,    setPrediction]    = useState<PredictionRow | null>(null);
  const [anomaly,       setAnomaly]       = useState<AnomalyRow | null>(null);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [loading,       setLoading]       = useState(true);
  const [sensorTick,    setSensorTick]    = useState(0); // force chart re-render

  // Dialogs
  const [showSchedule,  setShowSchedule]  = useState(false);
  const [showAssign,    setShowAssign]    = useState(false);
  const [showDelete,    setShowDelete]    = useState(false);
  const [showWA,        setShowWA]        = useState(false);

  // Form state
  const [techName,      setTechName]      = useState("");
  const [techPhone,     setTechPhone]     = useState("");
  const [deleteText,    setDeleteText]    = useState("");

  // ── Load ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!id) return;
    const load = async () => {
      setLoading(true);
      const [mRes, sRes, aRes, pRes, nRes] = await Promise.all([
        supabase.from("machines").select("*").eq("id", id).maybeSingle(),
        supabase.from("sensor_data")
          .select("id,machine_id,recorded_at,bearing_temp,inlet_temp,outlet_temp,vibration_axial,vibration_radial,motor_current,cycle")
          .eq("machine_id", id)
          .order("recorded_at", { ascending: false })
          .limit(50),
        supabase.from("anomalies").select("*").eq("machine_id", id)
          .order("detected_at", { ascending: false }).limit(1).maybeSingle(),
        supabase.from("predictions").select("*").eq("machine_id", id)
          .order("predicted_at", { ascending: false }).limit(1).maybeSingle(),
        supabase.from("notifications").select("*").eq("machine_id", id)
          .order("created_at", { ascending: false }).limit(10),
      ]);
      setMachine(mRes.data as Machine);
      setSensors(((sRes.data ?? []) as SensorRow[]).reverse());
      setAnomaly(aRes.data as AnomalyRow | null);
      setPrediction(pRes.data as PredictionRow | null);
      setNotifications((nRes.data ?? []) as NotificationRow[]);
      setLoading(false);
    };
    load();

    const ch = supabase.channel(`md-${id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "sensor_data", filter: `machine_id=eq.${id}` }, (pl) => {
        setSensors((prev) => [...prev.slice(-49), pl.new as SensorRow]);
        setSensorTick((t) => t + 1); // trigger chart re-render
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "machines", filter: `id=eq.${id}` }, (pl) =>
        setMachine((mm) => ({ ...(mm as Machine), ...(pl.new as Machine) }))
      )
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "predictions", filter: `machine_id=eq.${id}` }, (pl) =>
        setPrediction(pl.new as PredictionRow)
      )
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "anomalies", filter: `machine_id=eq.${id}` }, (pl) =>
        setAnomaly(pl.new as AnomalyRow)
      )
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `machine_id=eq.${id}` }, (pl) =>
        setNotifications((prev) => [pl.new as NotificationRow, ...prev].slice(0, 10))
      )
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id]);

  if (loading) return (
    <div className="flex items-center justify-center min-h-[60vh] text-muted-foreground">
      <div className="text-center space-y-2">
        <Activity className="h-10 w-10 mx-auto animate-pulse opacity-30" />
        <p className="text-sm">Loading machine data…</p>
      </div>
    </div>
  );

  if (!machine) return (
    <div className="flex items-center justify-center min-h-[60vh] text-muted-foreground">
      <div className="text-center">
        <ShieldAlert className="h-10 w-10 mx-auto mb-2 text-status-critical opacity-50" />
        <p className="font-medium">Machine not found</p>
        <Button variant="ghost" size="sm" className="mt-3" onClick={() => navigate("/machines")}>
          <ArrowLeft className="h-4 w-4 mr-1" />Back to Machines
        </Button>
      </div>
    </div>
  );

  // ── Derived values ───────────────────────────────────────────────
  const health     = prediction ? safeN(prediction.health_percentage) : safeN(machine.health_score);
  const hStatus    = healthToStatus(health);
  const rulDisplay = prediction ? `${Math.round(safeN(prediction.rul_estimate))} cycles` : "—";
  const rulTime    = prediction ? rulToTime(safeN(prediction.rul_estimate)) : null;
  const riskStatus = !prediction ? "healthy" as const
    : prediction.decision === "CRITICAL" || safeN(prediction.risk_level) >= 0.8 ? "critical" as const
    : prediction.decision === "WARNING"  || safeN(prediction.risk_level) >= 0.5 ? "warning" as const
    : "healthy" as const;

  const ruleAlerts = Array.isArray(prediction?.rule_alerts) ? prediction!.rule_alerts : [];
  const topSensors = Array.isArray(prediction?.top_contributing_sensors) ? prediction!.top_contributing_sensors : [];
  const rootCause  = topSensors.length > 0
    ? topSensors.slice(0, 2).map((s) => `${s.sensor} (${safeN(s.impact).toFixed(2)})`).join(" · ")
    : "—";
  const recommendation =
    riskStatus === "critical" ? "Segera hentikan operasi dan lakukan inspeksi darurat!"
    : riskStatus === "warning" ? "Pantau ketat dan jadwalkan maintenance dalam waktu dekat."
    : "Mesin beroperasi normal. Lanjutkan pemantauan rutin.";

  // Chart data — key={sensorTick} makes chart animate on new data
  const chartData = sensors.map((s, i) => ({
    i,
    temp: safeN(s.bearing_temp ?? s.inlet_temp ?? s.outlet_temp, 0),
    vib:  safeN(s.vibration_axial ?? s.vibration_radial, 0),
    cur:  safeN(s.motor_current, 0),
  }));

  // ── Actions ──────────────────────────────────────────────────────
  const scheduleMaintenance = async () => {
    const { error } = await supabase.from("maintenance_logs").insert({
      machine_id:       machine.id,
      anomaly_id:       anomaly?.id ?? null,
      technician_name:  techName.trim() || null,
      maintenance_type: anomaly ? "corrective" : "preventive",
      damage_type:      anomaly?.description ?? null,
      description:      anomaly ? `Resolve: ${anomaly.description}` : `Routine inspection of ${machine.name}`,
      status:           "scheduled",
    });
    if (error) { toast.error(error.message); return; }
    toast.success("Maintenance task created!");
    setShowSchedule(false);
  };

  const markResolved = async () => {
    const ops: Promise<any>[] = [
      supabase.from("machines").update({
        status: "healthy", health_score: 95, last_maintenance_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq("id", machine.id) as any,
    ];
    if (anomaly && !anomaly.is_resolved) {
      ops.push(supabase.from("anomalies").update({ is_resolved: true, resolved_at: new Date().toISOString() }).eq("id", anomaly.id) as any);
    }
    await Promise.all(ops);
    toast.success("Marked as resolved");
  };

  const deleteMachine = async () => {
    if (deleteText !== "DELETE") { toast.error('Ketik "DELETE" untuk konfirmasi'); return; }
    await supabase.from("machines").update({ is_active: false }).eq("id", machine.id);
    toast.success("Machine deactivated");
    navigate("/machines");
  };

  // WhatsApp
  const sendWA = () => {
    if (!techPhone.trim()) return;
    let phone = techPhone.replace(/\D/g, "");
    if (phone.startsWith("0")) phone = "62" + phone.slice(1);
    if (!phone.startsWith("62")) phone = "62" + phone;
    const now = format(new Date(), "dd/MM/yyyy HH:mm");
    const msg = [
      `🔧 *MACHINE DETAIL ALERT*`,
      `📅 ${now}`,
      ``,
      `━━━━━━━━━━━━━━━━━━━`,
      `🏭 *MACHINE INFO*`,
      `• Nama    : ${machine.name}`,
      `• Tipe    : ${machine.type}`,
      `• Lokasi  : ${machine.location}`,
      `• Health  : ${Math.round(health)}% (${hStatus.toUpperCase()})`,
      ``,
      `━━━━━━━━━━━━━━━━━━━`,
      `🤖 *AI PREDICTION*`,
      `• RUL     : ${rulDisplay}`,
      `• Est.    : ${rulTime ?? "—"}`,
      `• Decision: ${prediction?.decision ?? "—"}`,
      `• Risk    : ${riskStatus.toUpperCase()}`,
      ``,
      anomaly ? [
        `━━━━━━━━━━━━━━━━━━━`,
        `🚨 *DETECTED ANOMALY*`,
        `• ${anomaly.severity.toUpperCase()}: ${anomaly.description}`,
      ].join("\n") : "",
      ``,
      `━━━━━━━━━━━━━━━━━━━`,
      `⚡ *ROOT CAUSE*`,
      `• ${rootCause}`,
      ``,
      `━━━━━━━━━━━━━━━━━━━`,
      `✅ *REKOMENDASI*`,
      `• ${recommendation}`,
      ``,
      `_${BRAND} Predictive Maintenance System_`,
    ].filter(Boolean).join("\n");
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, "_blank");
    setShowWA(false); setTechPhone("");
    toast.success("WhatsApp dibuka!");
  };

  const healthGradientId = `healthGrad-${machine.id}`;

  return (
    <div className="space-y-5 max-w-[1480px] mx-auto">

      {/* ── Back + Delete ── */}
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
          <ArrowLeft className="h-4 w-4 mr-1" />Back
        </Button>
        <Button variant="outline" size="sm"
          className="text-status-critical border-status-critical/30 hover:bg-status-critical/10"
          onClick={() => { setShowDelete(true); setDeleteText(""); }}>
          <Trash2 className="h-3.5 w-3.5 mr-1.5" />Delete Machine
        </Button>
      </div>

      {/* ── Hero Header ── */}
      <div className="relative rounded-2xl overflow-hidden border shadow-md">
        {/* Gradient background */}
        <div className={`absolute inset-0 ${
          hStatus === "critical" ? "bg-gradient-to-br from-status-critical/20 via-background to-background" :
          hStatus === "warning"  ? "bg-gradient-to-br from-status-warning/15 via-background to-background" :
          "bg-gradient-to-br from-primary/15 via-background to-background"
        }`} />
        {/* Dot pattern overlay */}
        <div className="absolute inset-0 opacity-[0.04]"
          style={{ backgroundImage: "radial-gradient(circle at 1px 1px, currentColor 1px, transparent 0)", backgroundSize: "24px 24px" }} />

        <div className="relative p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            {/* Left */}
            <div className="flex items-center gap-4">
              <div className={`h-16 w-16 rounded-2xl flex items-center justify-center border-2 ${
                hStatus === "critical" ? "bg-status-critical/10 border-status-critical/30" :
                hStatus === "warning"  ? "bg-status-warning/10 border-status-warning/30"   :
                "bg-primary/10 border-primary/30"
              }`}>
                <Cpu className={`h-8 w-8 ${healthTextColor(health)}`} />
              </div>
              <div>
                <div className="text-xs uppercase tracking-widest text-muted-foreground mb-0.5">{machine.type}</div>
                <h1 className="text-2xl md:text-3xl font-display font-bold">{machine.name}</h1>
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground mt-1.5">
                  <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{machine.location}</span>
                  {machine.manufacturer && (
                    <span className="flex items-center gap-1"><Cpu className="h-3.5 w-3.5" />{machine.manufacturer}</span>
                  )}
                  <span className="flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" />
                    {machine.installed_at ? `Installed ${machine.installed_at}` : "Installation date —"}
                  </span>
                  {machine.last_maintenance_at && (
                    <span className="flex items-center gap-1 text-status-healthy">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Serviced {formatDistanceToNow(new Date(machine.last_maintenance_at), { addSuffix: true })}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Right — health gauge */}
            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="text-xs uppercase tracking-wider text-muted-foreground">Health Score</div>
                <div className={`text-5xl font-display font-bold tabular-nums mt-0.5 ${healthTextColor(health)}`}>
                  {Math.round(health)}%
                </div>
                <div className="w-32 h-2 rounded-full bg-muted overflow-hidden mt-2 ml-auto">
                  <div className={`h-full rounded-full transition-all duration-700 ${healthBarColor(health)}`}
                    style={{ width: `${Math.min(100, health)}%` }} />
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <StatusBadge status={hStatus} />
                <StatusBadge status={riskStatus} />
              </div>
            </div>
          </div>

          {/* KPI mini row */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-5">
            {[
              { label: "RUL",         value: rulDisplay,       icon: <TrendingDown className="h-4 w-4" />,   color: healthTextColor(health)                },
              { label: "Est. Failure", value: rulTime ?? "—",   icon: <Clock className="h-4 w-4" />,          color: riskStatus === "critical" ? "text-status-critical" : riskStatus === "warning" ? "text-status-warning" : "text-status-healthy" },
              { label: "Decision",    value: prediction?.decision ?? "NORMAL", icon: <Brain className="h-4 w-4" />, color: "text-foreground" },
              { label: "Sensor Pts",  value: `${sensors.length}`,              icon: <Activity className="h-4 w-4" />, color: "text-primary"   },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-xl bg-background/60 backdrop-blur border border-border/50 p-3">
                <div className="flex items-center gap-1.5 text-muted-foreground text-[10px] uppercase tracking-wide mb-1">
                  {kpi.icon}{kpi.label}
                </div>
                <div className={`font-display font-bold text-base tabular-nums ${kpi.color}`}>{kpi.value}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Main Grid ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">

        {/* ── LEFT: Live Charts ── */}
        <div className="lg:col-span-8 space-y-4">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            <span className="font-semibold text-sm">Live Sensor Stream</span>
            <span className="flex items-center gap-1 text-[10px] text-status-healthy bg-status-healthy/10 border border-status-healthy/20 px-1.5 py-0.5 rounded-full">
              <span className="h-1.5 w-1.5 rounded-full bg-status-healthy animate-pulse" />LIVE
            </span>
            <span className="text-xs text-muted-foreground ml-auto">{sensors.length} data points</span>
          </div>

          {/* Chart — key changes on each new sensor insert → animated re-render */}
          <LiveChart
            key={`temp-${sensorTick}`}
            title="Bearing Temperature"
            unit="°C"
            color="hsl(var(--status-critical))"
            gradientColor="hsl(var(--status-critical))"
            data={chartData}
            dataKey="temp"
            icon={<Zap className="h-3.5 w-3.5 text-status-critical" />}
          />
          <LiveChart
            key={`vib-${sensorTick}`}
            title="Vibration Axial"
            unit="mm/s"
            color="hsl(var(--accent))"
            gradientColor="hsl(var(--accent))"
            data={chartData}
            dataKey="vib"
            icon={<Activity className="h-3.5 w-3.5 text-accent-foreground" />}
          />
          <LiveChart
            key={`cur-${sensorTick}`}
            title="Motor Current"
            unit="A"
            color="hsl(var(--primary))"
            gradientColor="hsl(var(--primary))"
            data={chartData}
            dataKey="cur"
            icon={<Zap className="h-3.5 w-3.5 text-primary" />}
          />

          {chartData.length === 0 && (
            <Card className="p-10 text-center text-muted-foreground border-dashed">
              <Activity className="h-8 w-8 mx-auto mb-2 opacity-20 animate-pulse" />
              <p className="text-sm">Belum ada data sensor — simulator perlu dijalankan</p>
            </Card>
          )}
        </div>

        {/* ── RIGHT: AI + Actions ── */}
        <div className="lg:col-span-4 space-y-4">

          {/* AI Insight Card */}
          <Card className="overflow-hidden">
            <div className="bg-gradient-to-br from-primary/10 to-transparent p-4 border-b">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-lg bg-primary/20 flex items-center justify-center">
                  <Brain className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-sm">AI Insight</h3>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">XGBoost · {prediction?.decision ?? "NORMAL"}</p>
                </div>
                <div className="ml-auto"><StatusBadge status={riskStatus} /></div>
              </div>
            </div>

            <div className="p-4 space-y-3">
              {/* RUL + time */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-muted/30 p-3">
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground uppercase mb-1">
                    <Gauge className="h-3 w-3" />RUL
                  </div>
                  <div className={`font-display font-bold text-lg tabular-nums ${healthTextColor(health)}`}>
                    {rulDisplay}
                  </div>
                </div>
                <div className="rounded-lg bg-muted/30 p-3">
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground uppercase mb-1">
                    <Clock className="h-3 w-3" />Est. Failure
                  </div>
                  <div className={`font-display font-bold text-base tabular-nums ${
                    riskStatus === "critical" ? "text-status-critical" :
                    riskStatus === "warning"  ? "text-status-warning"  : "text-status-healthy"
                  }`}>{rulTime ?? "—"}</div>
                </div>
              </div>

              {/* Alert from FastAPI */}
              {ruleAlerts.length > 0 && (
                <AISection icon={<Sparkles className="h-3.5 w-3.5" />} label="AI Alert">
                  <p className="text-sm">{ruleAlerts[0]}</p>
                </AISection>
              )}

              {/* Root cause */}
              <AISection icon={<Brain className="h-3.5 w-3.5" />} label="Root Cause">
                <p className="text-sm font-medium">{rootCause}</p>
              </AISection>

              {/* Recommendation */}
              <AISection icon={<Wrench className="h-3.5 w-3.5" />} label="Recommendation" highlight>
                <p className="text-sm font-medium">{recommendation}</p>
              </AISection>

              {/* Active anomaly */}
              {anomaly && !anomaly.is_resolved && (
                <div className={`rounded-lg border p-3 ${
                  anomaly.severity === "critical" ? "border-status-critical/30 bg-status-critical/5" :
                  "border-status-warning/30 bg-status-warning/5"
                }`}>
                  <div className="flex items-center gap-1.5 mb-1">
                    {severityIcon(anomaly.severity)}
                    <span className="text-[10px] uppercase tracking-wider font-medium">Active Anomaly</span>
                  </div>
                  <p className="text-xs leading-relaxed">{anomaly.description}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">
                    {formatDistanceToNow(new Date(anomaly.detected_at), { addSuffix: true })}
                  </p>
                </div>
              )}
            </div>
          </Card>

          {/* Take Action Card */}
          <Card className="p-4">
            <h3 className="font-semibold mb-3 text-sm">Take Action</h3>
            <div className="space-y-2">
              <Button className="w-full justify-start bg-gradient-primary text-sm"
                onClick={() => setShowSchedule(true)}>
                <Wrench className="h-4 w-4 mr-2" />Schedule Maintenance
              </Button>
              <Button variant="outline" className="w-full justify-start text-sm"
                onClick={() => { setShowAssign(true); setTechName(""); }}>
                <UserCheck className="h-4 w-4 mr-2" />Assign Technician
              </Button>
              <Button
                className="w-full justify-start text-sm bg-green-600 hover:bg-green-700 text-white"
                onClick={() => { setShowWA(true); setTechPhone(""); }}>
                <MessageCircle className="h-4 w-4 mr-2" />Kirim ke WhatsApp
              </Button>
              <Button variant="outline"
                className="w-full justify-start text-sm text-status-healthy border-status-healthy/30 hover:bg-status-healthy/10"
                onClick={markResolved}>
                <CheckCircle2 className="h-4 w-4 mr-2" />Mark as Resolved
              </Button>
            </div>
            {machine.last_maintenance_at && (
              <p className="text-[11px] text-muted-foreground mt-3 pt-3 border-t">
                Last serviced {formatDistanceToNow(new Date(machine.last_maintenance_at), { addSuffix: true })}
              </p>
            )}
          </Card>

          {/* Recent Notifications */}
          <Card className="p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <Bell className="h-4 w-4 text-muted-foreground" />Recent Alerts
              </h3>
              <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full">
                {notifications.length}
              </span>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {notifications.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-4">No alerts yet</p>
              )}
              {notifications.slice(0, 5).map((n) => (
                <div key={n.id} className={`rounded-lg border p-2.5 text-xs ${
                  n.severity === "critical" ? "border-status-critical/20 bg-status-critical/5" :
                  n.severity === "warning"  ? "border-status-warning/20 bg-status-warning/5"   :
                  "border-border bg-muted/20"
                }`}>
                  <div className="flex items-center justify-between mb-1 gap-2">
                    <span className="font-semibold uppercase text-[10px] tracking-wider text-muted-foreground">
                      {n.channel}
                    </span>
                    <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                      {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-muted-foreground">{n.subject ?? n.message}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* ── Dialogs ── */}

      {/* Schedule Maintenance */}
      <Dialog open={showSchedule} onOpenChange={setShowSchedule}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Wrench className="h-5 w-5 text-primary" />Schedule Maintenance</DialogTitle>
            <DialogDescription>Buat task maintenance baru untuk mesin ini.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="rounded-lg border bg-muted/30 p-3 space-y-1.5 text-sm">
              <InfoRow label="Machine"  value={machine.name} />
              <InfoRow label="Type"     value={anomaly ? "Corrective" : "Preventive"} />
              <InfoRow label="Status"   value="Scheduled" />
              {anomaly && <InfoRow label="Anomaly" value={anomaly.description} />}
            </div>
            <div>
              <Label className="text-xs mb-1.5 block">Nama Teknisi (opsional)</Label>
              <Input placeholder="e.g. M. Fahran" value={techName} onChange={(e) => setTechName(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowSchedule(false)}>Cancel</Button>
            <Button className="bg-gradient-primary" onClick={scheduleMaintenance}>
              <CheckCircle2 className="h-4 w-4 mr-1.5" />Confirm Schedule
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Assign Technician */}
      <Dialog open={showAssign} onOpenChange={setShowAssign}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><UserCheck className="h-5 w-5 text-primary" />Assign Technician</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label className="text-xs mb-1.5 block">Nama Teknisi</Label>
              <Input placeholder="e.g. M. Fahran" value={techName} onChange={(e) => setTechName(e.target.value)} />
            </div>
            <Textarea readOnly value={anomaly?.description ?? recommendation} className="text-xs bg-muted/40 resize-none" rows={3} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAssign(false)}>Cancel</Button>
            <Button className="bg-gradient-primary" onClick={async () => {
              if (!techName.trim()) { toast.error("Masukkan nama teknisi"); return; }
              await supabase.from("maintenance_logs").insert({
                machine_id: machine.id, anomaly_id: anomaly?.id ?? null,
                technician_name: techName.trim(), maintenance_type: "corrective",
                description: `Assigned: ${anomaly?.description ?? "Field intervention"}`, status: "in_progress",
              });
              toast.success(`${techName} assigned!`);
              setShowAssign(false); setTechName("");
            }}>
              Assign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* WhatsApp */}
      <Dialog open={showWA} onOpenChange={setShowWA}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageCircle className="h-5 w-5 text-green-500" />Kirim ke WhatsApp
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="rounded-lg bg-green-500/5 border border-green-500/20 p-3 text-xs space-y-1 text-muted-foreground">
              {["Machine Info", "Health Score", "RUL + Est. Failure", "AI Decision", "Detected Anomaly", "Root Cause", "Rekomendasi"].map((item) => (
                <div key={item} className="flex items-center gap-1.5">
                  <ChevronRight className="h-3 w-3 text-green-500 shrink-0" />{item}
                </div>
              ))}
            </div>
            <div>
              <Label className="text-xs mb-1.5 block flex items-center gap-1.5">
                <PhoneCall className="h-3.5 w-3.5" />Nomor WhatsApp
              </Label>
              <Input placeholder="e.g. 08123456789" type="tel" value={techPhone} onChange={(e) => setTechPhone(e.target.value)} />
              <p className="text-[11px] text-muted-foreground mt-1">Format: 08xxx atau +628xxx</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowWA(false)}>Batal</Button>
            <Button disabled={!techPhone.trim()}
              className="bg-green-600 hover:bg-green-700 text-white"
              onClick={sendWA}>
              <MessageCircle className="h-4 w-4 mr-1.5" />Kirim
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete */}
      <Dialog open={showDelete} onOpenChange={setShowDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-status-critical">
              <Trash2 className="h-5 w-5" />Delete Machine
            </DialogTitle>
            <DialogDescription>
              Action ini akan menonaktifkan mesin dari sistem. Ketik <strong>DELETE</strong> untuk konfirmasi.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Label className="text-xs mb-1.5 block">Konfirmasi</Label>
            <Input placeholder='Ketik "DELETE"' value={deleteText} onChange={(e) => setDeleteText(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowDelete(false); setDeleteText(""); }}>Cancel</Button>
            <Button variant="destructive" onClick={deleteMachine}>Delete Machine</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

// ── Sub-components ────────────────────────────────────────────────────

const LiveChart = ({ title, unit, color, gradientColor, data, dataKey, icon }: {
  title: string; unit: string; color: string; gradientColor: string;
  data: any[]; dataKey: string; icon: React.ReactNode;
}) => {
  const gradId = `grad-${dataKey}-${Math.random().toString(36).slice(2, 6)}`;
  const latest = data.length > 0 ? data[data.length - 1][dataKey] : null;
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          {icon}
          <h4 className="text-sm font-semibold">{title}</h4>
          <span className="text-[10px] text-muted-foreground">({unit})</span>
        </div>
        <div className="flex items-center gap-2">
          {latest !== null && (
            <span className="font-mono font-bold text-sm tabular-nums" style={{ color }}>
              {typeof latest === "number" ? latest.toFixed(2) : latest} {unit}
            </span>
          )}
          <span className="text-[10px] text-status-healthy bg-status-healthy/10 border border-status-healthy/20 px-1.5 py-0.5 rounded-full">
            live
          </span>
        </div>
      </div>
      <div className="h-32">
        {data.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
            Menunggu data…
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 5, right: 5, left: -25, bottom: 0 }}>
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%"  stopColor={gradientColor} stopOpacity={0.3} />
                  <stop offset="95%" stopColor={gradientColor} stopOpacity={0}   />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="i" hide />
              <YAxis tick={{ fontSize: 9 }} stroke="hsl(var(--muted-foreground))" />
              <Tooltip
                contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 11 }}
                formatter={(v: any) => [`${typeof v === "number" ? v.toFixed(2) : v} ${unit}`, title]}
              />
              <Area type="monotone" dataKey={dataKey}
                stroke={color} strokeWidth={2}
                fill={`url(#${gradId})`}
                dot={false} isAnimationActive={true} animationDuration={300}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  );
};

const AISection = ({ icon, label, children, highlight }: {
  icon: React.ReactNode; label: string; children: React.ReactNode; highlight?: boolean;
}) => (
  <div className={`rounded-lg p-3 ${highlight ? "bg-accent/10 border border-accent/30" : "bg-muted/30"}`}>
    <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground mb-1.5">
      {icon}{label}
    </div>
    {children}
  </div>
);

const InfoRow = ({ label, value }: { label: string; value: string }) => (
  <div className="flex gap-2">
    <span className="text-muted-foreground min-w-20">{label}:</span>
    <span className="font-medium">{value}</span>
  </div>
);

export default MachineDetail;