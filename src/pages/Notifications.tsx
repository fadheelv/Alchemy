import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { BRAND } from "@/demo/config";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/StatusBadge";
import {
  Dialog, DialogContent, DialogHeader,
  DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDistanceToNow, format } from "date-fns";
import {
  Bell, BellOff, CheckCheck, ShieldAlert,
  AlertTriangle, Info, MessageCircle, ExternalLink,
  Cpu, Clock, Activity, Zap, TrendingDown,
  ChevronRight, PhoneCall, Filter,
} from "lucide-react";

// ── Types (new schema) ───────────────────────────────────────────────
type Notification = {
  id: string;
  machine_id: string | null;
  anomaly_id: string | null;
  prediction_id: string | null;
  channel: string;
  recipient: string | null;
  subject: string | null;
  message: string;
  trigger_type: string | null;   // anomaly | rul_threshold | critical
  is_sent: boolean;
  is_read: boolean;              // kolom baru (via migration)
  severity: string;              // kolom baru (via migration)
  sent_at: string | null;
  created_at: string;
};

type Machine = { id: string; name: string; type: string; location: string; status: string };

// Enriched with joined data
type EnrichedNotif = Notification & {
  machine_name: string;
  anomaly_description: string | null;
  anomaly_severity: string | null;
  root_cause: string | null;
  rul_estimate: number | null;
  health_pct: number | null;
  decision: string | null;
  sensor_bearing_temp: number | null;
  sensor_vibration: number | null;
  sensor_current: number | null;
  sensor_cycle: number | null;
  sensor_recorded_at: string | null;
};

// ── Helpers ──────────────────────────────────────────────────────────
const safeN = (v: unknown, fb = 0) => { const n = Number(v); return isFinite(n) && !isNaN(n) ? n : fb; };

const severityIcon = (s: string) => {
  if (s === "critical") return <ShieldAlert className="h-5 w-5 text-status-critical" />;
  if (s === "warning")  return <AlertTriangle className="h-5 w-5 text-status-warning" />;
  return                       <Info className="h-5 w-5 text-primary" />;
};

const severityRing = (s: string) => {
  if (s === "critical") return "border-l-status-critical bg-status-critical/5";
  if (s === "warning")  return "border-l-status-warning bg-status-warning/5";
  return                       "border-l-primary/30 bg-primary/[0.02]";
};

const triggerLabel: Record<string, string> = {
  anomaly:       "Anomaly Detected",
  rul_threshold: "RUL Threshold",
  critical:      "Critical Alert",
};

// ── Build WhatsApp message ────────────────────────────────────────────
function buildWAMessage(n: EnrichedNotif): string {
  const now = format(new Date(), "dd/MM/yyyy HH:mm");
  const lines = [
    `🔔 *ALERT NOTIFIKASI MESIN*`,
    `📅 ${now}`,
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `🏭 *MACHINE INFO*`,
    `• Mesin      : ${n.machine_name}`,
    n.machine_id ? `• ID         : ${n.machine_id.slice(0, 8).toUpperCase()}` : "",
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `🚨 *ALERT DETAIL*`,
    `• Trigger    : ${triggerLabel[n.trigger_type ?? ""] ?? n.trigger_type ?? "—"}`,
    `• Severity   : ${(n.severity ?? "info").toUpperCase()}`,
    `• Subject    : ${n.subject ?? "—"}`,
    `• Pesan      : ${n.message}`,
    `• Waktu      : ${format(new Date(n.created_at), "dd/MM/yyyy HH:mm:ss")}`,
    ``,
    n.anomaly_description ? [
      `━━━━━━━━━━━━━━━━━━━`,
      `🔍 *DETECTED ANOMALY*`,
      `• Deskripsi  : ${n.anomaly_description}`,
      n.anomaly_severity ? `• Severity   : ${n.anomaly_severity.toUpperCase()}` : "",
    ].filter(Boolean).join("\n") : "",
    ``,
    n.root_cause ? [
      `━━━━━━━━━━━━━━━━━━━`,
      `⚡ *ROOT CAUSE*`,
      `• ${n.root_cause}`,
    ].join("\n") : "",
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `📊 *DATA SENSOR TERBARU*`,
    n.sensor_bearing_temp != null ? `• Bearing Temp    : ${safeN(n.sensor_bearing_temp).toFixed(1)} °C` : "• Bearing Temp    : —",
    n.sensor_vibration    != null ? `• Vibration Axial : ${safeN(n.sensor_vibration).toFixed(3)} mm/s`  : "• Vibration Axial : —",
    n.sensor_current      != null ? `• Motor Current   : ${safeN(n.sensor_current).toFixed(2)} A`       : "• Motor Current   : —",
    n.sensor_cycle        != null ? `• Cycle           : ${safeN(n.sensor_cycle)}`                      : "• Cycle           : —",
    n.sensor_recorded_at  ? `• Direkam pada    : ${format(new Date(n.sensor_recorded_at), "dd/MM HH:mm")}` : "",
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `🤖 *AI PREDICTION*`,
    `• RUL Estimate : ${n.rul_estimate != null ? `${Math.round(safeN(n.rul_estimate))} cycles` : "—"}`,
    `• Health       : ${n.health_pct  != null ? `${Math.round(safeN(n.health_pct))}%`          : "—"}`,
    `• AI Decision  : ${n.decision ?? "—"}`,
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `✅ *REKOMENDASI*`,
    `• ${
      n.severity === "critical" ? "Segera hentikan operasi dan lakukan inspeksi darurat!" :
      n.severity === "warning"  ? "Pantau ketat dan jadwalkan maintenance dalam waktu dekat." :
      "Lanjutkan pemantauan rutin sesuai SOP."
    }`,
    ``,
    `_Pesan otomatis dari ${BRAND} Predictive Maintenance System_`,
  ].filter((l) => l !== "").join("\n");

  return lines;
}

// ── Enrich notifications with joined data ────────────────────────────
async function enrichNotifications(
  raw: Notification[],
  machineMap: Map<string, Machine>
): Promise<EnrichedNotif[]> {
  if (raw.length === 0) return [];

  const machineIds  = [...new Set(raw.map((n) => n.machine_id).filter(Boolean))] as string[];
  const anomalyIds  = [...new Set(raw.map((n) => n.anomaly_id).filter(Boolean))] as string[];
  const predIds     = [...new Set(raw.map((n) => n.prediction_id).filter(Boolean))] as string[];

  // Fetch anomalies
  const anomalyMap = new Map<string, any>();
  if (anomalyIds.length > 0) {
    const { data } = await supabase
      .from("anomalies")
      .select("id,description,severity,detected_at")
      .in("id", anomalyIds);
    data?.forEach((a: any) => anomalyMap.set(a.id, a));
  }

  // Fetch predictions
  const predMap = new Map<string, any>();
  if (predIds.length > 0) {
    const { data } = await supabase
      .from("predictions")
      .select("id,decision,rul_estimate,health_percentage,top_contributing_sensors")
      .in("id", predIds);
    data?.forEach((p: any) => predMap.set(p.id, p));
  }

  // Fetch latest prediction per machine (fallback)
  const latestPredByMachine = new Map<string, any>();
  if (machineIds.length > 0) {
    const { data } = await supabase
      .from("predictions")
      .select("id,machine_id,decision,rul_estimate,health_percentage,top_contributing_sensors,predicted_at")
      .in("machine_id", machineIds)
      .order("predicted_at", { ascending: false })
      .limit(machineIds.length * 3);
    data?.forEach((p: any) => {
      if (!latestPredByMachine.has(p.machine_id)) latestPredByMachine.set(p.machine_id, p);
    });
  }

  // Fetch latest sensor per machine
  const latestSensorByMachine = new Map<string, any>();
  if (machineIds.length > 0) {
    for (const mid of machineIds) {
      const { data } = await supabase
        .from("sensor_data")
        .select("bearing_temp,vibration_axial,motor_current,cycle,recorded_at")
        .eq("machine_id", mid)
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) latestSensorByMachine.set(mid, data);
    }
  }

  return raw.map((n) => {
    const machine = n.machine_id ? machineMap.get(n.machine_id) : null;
    const anomaly = n.anomaly_id ? anomalyMap.get(n.anomaly_id) : null;
    const pred    = (n.prediction_id && predMap.get(n.prediction_id))
                    || (n.machine_id && latestPredByMachine.get(n.machine_id));
    const sensor  = n.machine_id ? latestSensorByMachine.get(n.machine_id) : null;

    const topSensors = Array.isArray(pred?.top_contributing_sensors)
      ? pred.top_contributing_sensors : [];
    const rootCause = topSensors.length > 0
      ? topSensors.slice(0, 2)
          .map((s: any) => `${s.sensor} (impact: ${safeN(s.impact).toFixed(2)})`).join(", ")
      : null;

    return {
      ...n,
      machine_name:         machine?.name ?? "Unknown Machine",
      anomaly_description:  anomaly?.description  ?? null,
      anomaly_severity:     anomaly?.severity      ?? null,
      root_cause:           rootCause,
      rul_estimate:         pred?.rul_estimate      != null ? safeN(pred.rul_estimate)      : null,
      health_pct:           pred?.health_percentage != null ? safeN(pred.health_percentage) : null,
      decision:             pred?.decision ?? null,
      sensor_bearing_temp:  sensor?.bearing_temp    != null ? safeN(sensor.bearing_temp)    : null,
      sensor_vibration:     sensor?.vibration_axial != null ? safeN(sensor.vibration_axial) : null,
      sensor_current:       sensor?.motor_current   != null ? safeN(sensor.motor_current)   : null,
      sensor_cycle:         sensor?.cycle            != null ? safeN(sensor.cycle)           : null,
      sensor_recorded_at:   sensor?.recorded_at ?? null,
    };
  });
}

// ── Component ────────────────────────────────────────────────────────
const Notifications = () => {
  const navigate = useNavigate();
  const [items, setItems]           = useState<EnrichedNotif[]>([]);
  const [loading, setLoading]       = useState(true);
  const [filter, setFilter]         = useState<"all" | "critical" | "warning" | "info" | "unread">("all");
  const [selected, setSelected]     = useState<EnrichedNotif | null>(null);
  const [waPhone, setWaPhone]       = useState("");
  const [showWA, setShowWA]         = useState(false);

  // ── Load ──────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: n }, { data: m }] = await Promise.all([
      supabase
        .from("notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(150),
      supabase.from("machines").select("id,name,type,location,status"),
    ]);

    const machineMap = new Map<string, Machine>(
      (m ?? []).map((mm: Machine) => [mm.id, mm])
    );

    const enriched = await enrichNotifications((n ?? []) as Notification[], machineMap);
    setItems(enriched);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const ch = supabase
      .channel("notifs-rt")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);

  // ── Mark read ─────────────────────────────────────────────────────
  const markRead = async (id: string) => {
    await supabase.from("notifications").update({ is_read: true }).eq("id", id);
    setItems((prev) => prev.map((n) => n.id === id ? { ...n, is_read: true } : n));
  };

  const markAllRead = async () => {
    await supabase.from("notifications").update({ is_read: true }).eq("is_read", false);
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  // ── Open detail ───────────────────────────────────────────────────
  const openDetail = async (n: EnrichedNotif) => {
    if (!n.is_read) markRead(n.id);
    setSelected(n);
    setWaPhone("");
    setShowWA(false);
  };

  // ── Send WA ───────────────────────────────────────────────────────
  const sendWA = (n: EnrichedNotif, phone: string) => {
    if (!phone.trim()) return;
    let clean = phone.replace(/\D/g, "");
    if (clean.startsWith("0")) clean = "62" + clean.slice(1);
    if (!clean.startsWith("62")) clean = "62" + clean;
    const msg = buildWAMessage(n);
    window.open(`https://wa.me/${clean}?text=${encodeURIComponent(msg)}`, "_blank");
  };

  // ── Derived ───────────────────────────────────────────────────────
  const unreadCount   = items.filter((n) => !n.is_read).length;
  const criticalCount = items.filter((n) => n.severity === "critical").length;
  const warningCount  = items.filter((n) => n.severity === "warning").length;

  const filtered = items.filter((n) => {
    if (filter === "unread")   return !n.is_read;
    if (filter === "all")      return true;
    return n.severity === filter;
  });

  return (
    <div className="space-y-6 max-w-[1480px] mx-auto">

      {/* ── Header ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-display font-bold flex items-center gap-2">
            <Bell className="h-7 w-7 text-primary" />
            Notifications
            {unreadCount > 0 && (
              <span className="inline-flex items-center justify-center h-6 min-w-6 px-1.5 rounded-full bg-status-critical text-white text-xs font-bold">
                {unreadCount}
              </span>
            )}
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            Real-time alerts dari AI engine · klik untuk detail + kirim ke WhatsApp
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={markAllRead} disabled={unreadCount === 0}>
          <CheckCheck className="h-4 w-4 mr-1.5" />Mark all read
        </Button>
      </div>

      {/* ── Summary Cards ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <SummaryCard icon={<Bell className="h-5 w-5 text-primary" />}
          label="Total" value={items.length}
          bg="bg-primary/5 border-primary/20" text="text-primary" />
        <SummaryCard icon={<ShieldAlert className="h-5 w-5 text-status-critical" />}
          label="Critical" value={criticalCount}
          bg="bg-status-critical/5 border-status-critical/20" text="text-status-critical" />
        <SummaryCard icon={<AlertTriangle className="h-5 w-5 text-status-warning" />}
          label="Warning" value={warningCount}
          bg="bg-status-warning/5 border-status-warning/20" text="text-status-warning" />
        <SummaryCard icon={<BellOff className="h-5 w-5 text-muted-foreground" />}
          label="Unread" value={unreadCount}
          bg="bg-muted/30 border-muted" text="text-foreground" />
      </div>

      {/* ── Filter ── */}
      <div className="flex items-center gap-2 flex-wrap">
        <Filter className="h-4 w-4 text-muted-foreground" />
        {(["all", "unread", "critical", "warning", "info"] as const).map((f) => (
          <Button
            key={f}
            size="sm"
            variant={filter === f ? "default" : "outline"}
            onClick={() => setFilter(f)}
            className={`capitalize ${filter === f ? "bg-gradient-primary shadow-sm" : ""}`}
          >
            {f === "all"    ? `All (${items.length})`       :
             f === "unread" ? `Unread (${unreadCount})`     :
             f === "critical" ? `Critical (${criticalCount})` :
             f === "warning"  ? `Warning (${warningCount})`   :
             "Info"}
          </Button>
        ))}
      </div>

      {/* ── Notification List ── */}
      {loading ? (
        <div className="space-y-2">
          {[...Array(5)].map((_, i) => (
            <Card key={i} className="p-4 animate-pulse">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-lg bg-muted" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 bg-muted rounded w-1/3" />
                  <div className="h-3 bg-muted rounded w-2/3" />
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card className="p-12 text-center text-muted-foreground">
          <BellOff className="h-10 w-10 mx-auto mb-3 opacity-20" />
          <p className="font-medium">Tidak ada notifikasi</p>
          <p className="text-xs mt-1">Semua sistem beroperasi normal.</p>
        </Card>
      ) : (
        <div className="space-y-2">
          {filtered.map((n) => (
            <Card
              key={n.id}
              onClick={() => openDetail(n)}
              className={`border-l-4 p-4 cursor-pointer transition-all hover:shadow-md group ${severityRing(n.severity)} ${
                !n.is_read ? "shadow-sm" : "opacity-75"
              }`}
            >
              <div className="flex items-start gap-3">
                {/* Icon */}
                <div className={`h-10 w-10 rounded-lg flex items-center justify-center shrink-0 ${
                  n.severity === "critical" ? "bg-status-critical/10" :
                  n.severity === "warning"  ? "bg-status-warning/10"  :
                  "bg-primary/10"
                }`}>
                  {severityIcon(n.severity)}
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-0.5">
                    <span className="font-semibold text-sm truncate max-w-xs">
                      {n.subject ?? n.message.slice(0, 60)}
                    </span>
                    {!n.is_read && (
                      <span className="h-2 w-2 rounded-full bg-primary shrink-0" />
                    )}
                    <StatusBadge status={n.severity} />
                    {n.trigger_type && (
                      <span className="text-[10px] bg-muted border border-border px-1.5 py-0.5 rounded-full text-muted-foreground">
                        {triggerLabel[n.trigger_type] ?? n.trigger_type}
                      </span>
                    )}
                  </div>

                  {/* Machine name */}
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-1">
                    <Cpu className="h-3 w-3" />
                    <span className="font-medium text-foreground/70">{n.machine_name}</span>
                  </div>

                  {/* Message preview */}
                  <p className="text-xs text-muted-foreground line-clamp-1">{n.message}</p>

                  {/* RUL + health inline */}
                  {(n.rul_estimate != null || n.health_pct != null) && (
                    <div className="flex gap-3 mt-1.5 text-[11px] text-muted-foreground">
                      {n.rul_estimate != null && (
                        <span className="flex items-center gap-1">
                          <TrendingDown className="h-3 w-3" />
                          RUL: {Math.round(safeN(n.rul_estimate))} cyc
                        </span>
                      )}
                      {n.health_pct != null && (
                        <span className="flex items-center gap-1">
                          <Activity className="h-3 w-3" />
                          Health: {Math.round(safeN(n.health_pct))}%
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Time + arrow */}
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span className="text-[11px] text-muted-foreground whitespace-nowrap flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {format(new Date(n.created_at), "dd/MM · HH:mm:ss")}
                  </span>
                  <ChevronRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity mt-1" />
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* ── Detail Dialog ── */}
      <Dialog open={!!selected} onOpenChange={(o) => { if (!o) { setSelected(null); setShowWA(false); setWaPhone(""); } }}>
        {selected && (
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {severityIcon(selected.severity)}
                <span className="truncate">{selected.subject ?? "Notification Detail"}</span>
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4 py-1">
              {/* Header meta */}
              <div className="flex flex-wrap gap-2 items-center">
                <StatusBadge status={selected.severity} />
                {selected.trigger_type && (
                  <span className="text-xs bg-muted border border-border px-2 py-0.5 rounded-full">
                    {triggerLabel[selected.trigger_type] ?? selected.trigger_type}
                  </span>
                )}
                <span className="text-xs text-muted-foreground ml-auto flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {format(new Date(selected.created_at), "dd MMMM yyyy · HH:mm:ss")}
                </span>
              </div>

              {/* Machine */}
              <InfoSection icon={<Cpu className="h-4 w-4 text-primary" />} title="Machine">
                <p className="font-semibold">{selected.machine_name}</p>
                {selected.machine_id && (
                  <Button size="sm" variant="ghost" className="h-6 px-2 text-xs mt-1"
                    onClick={() => { setSelected(null); navigate(`/machines/${selected.machine_id}`); }}>
                    <ExternalLink className="h-3 w-3 mr-1" />Buka halaman mesin
                  </Button>
                )}
              </InfoSection>

              {/* Alert message */}
              <InfoSection icon={<Bell className="h-4 w-4 text-status-warning" />} title="Alert Message">
                <p className="text-sm">{selected.message}</p>
              </InfoSection>

              {/* Anomaly */}
              {selected.anomaly_description && (
                <InfoSection icon={<ShieldAlert className="h-4 w-4 text-status-critical" />} title="Detected Anomaly">
                  {selected.anomaly_severity && <StatusBadge status={selected.anomaly_severity} />}
                  <p className="text-sm mt-1">{selected.anomaly_description}</p>
                </InfoSection>
              )}

              {/* Root cause */}
              {selected.root_cause && (
                <InfoSection icon={<Zap className="h-4 w-4 text-status-warning" />} title="Root Cause">
                  <p className="text-sm">{selected.root_cause}</p>
                </InfoSection>
              )}

              {/* Sensor data */}
              <InfoSection icon={<Activity className="h-4 w-4 text-primary" />} title="Data Sensor Terbaru">
                <div className="grid grid-cols-2 gap-2 mt-1">
                  <SensorItem label="Bearing Temp"
                    value={selected.sensor_bearing_temp != null ? `${safeN(selected.sensor_bearing_temp).toFixed(1)} °C` : "—"} />
                  <SensorItem label="Vibration Axial"
                    value={selected.sensor_vibration != null ? `${safeN(selected.sensor_vibration).toFixed(3)} mm/s` : "—"} />
                  <SensorItem label="Motor Current"
                    value={selected.sensor_current != null ? `${safeN(selected.sensor_current).toFixed(2)} A` : "—"} />
                  <SensorItem label="Cycle"
                    value={selected.sensor_cycle != null ? `${safeN(selected.sensor_cycle)}` : "—"} />
                </div>
                {selected.sensor_recorded_at && (
                  <p className="text-[11px] text-muted-foreground mt-2">
                    Direkam: {format(new Date(selected.sensor_recorded_at), "dd/MM/yyyy HH:mm:ss")}
                  </p>
                )}
              </InfoSection>

              {/* AI Prediction */}
              <InfoSection icon={<TrendingDown className="h-4 w-4 text-primary" />} title="AI Prediction">
                <div className="grid grid-cols-3 gap-2 mt-1">
                  <SensorItem label="RUL"
                    value={selected.rul_estimate != null ? `${Math.round(safeN(selected.rul_estimate))} cyc` : "—"} />
                  <SensorItem label="Health"
                    value={selected.health_pct != null ? `${Math.round(safeN(selected.health_pct))}%` : "—"} />
                  <SensorItem label="Decision"
                    value={selected.decision ?? "—"} />
                </div>
              </InfoSection>

              {/* Recommendation */}
              <div className="rounded-lg bg-primary/5 border border-primary/20 p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Rekomendasi Tindakan</p>
                <p className="text-sm font-medium">
                  {selected.severity === "critical"
                    ? "Segera hentikan operasi dan lakukan inspeksi darurat!"
                    : selected.severity === "warning"
                    ? "Pantau ketat dan jadwalkan maintenance dalam waktu dekat."
                    : "Lanjutkan pemantauan rutin sesuai SOP."}
                </p>
              </div>

              {/* WhatsApp section */}
              {showWA ? (
                <div className="rounded-lg bg-green-500/5 border border-green-500/20 p-4 space-y-3">
                  <p className="text-sm font-semibold text-green-700 dark:text-green-400 flex items-center gap-2">
                    <MessageCircle className="h-4 w-4" />
                    Kirim ke WhatsApp
                  </p>
                  <div>
                    <Label className="text-xs mb-1.5 block flex items-center gap-1.5">
                      <PhoneCall className="h-3.5 w-3.5" />Nomor WhatsApp
                    </Label>
                    <Input
                      placeholder="e.g. 08123456789"
                      value={waPhone}
                      onChange={(e) => setWaPhone(e.target.value)}
                      type="tel"
                      className="text-sm"
                    />
                    <p className="text-[11px] text-muted-foreground mt-1">
                      Format: 08xxx atau +628xxx (Indonesia)
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => setShowWA(false)}>
                      Batal
                    </Button>
                    <Button
                      size="sm"
                      disabled={!waPhone.trim()}
                      className="bg-green-600 hover:bg-green-700 text-white"
                      onClick={() => { sendWA(selected, waPhone); setShowWA(false); setWaPhone(""); }}
                    >
                      <MessageCircle className="h-4 w-4 mr-1.5" />Kirim Sekarang
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>

            <DialogFooter className="gap-2 flex-wrap">
              <Button variant="outline" size="sm"
                onClick={() => { setSelected(null); setShowWA(false); }}>
                Tutup
              </Button>
              {selected.machine_id && (
                <Button variant="outline" size="sm"
                  onClick={() => { setSelected(null); navigate(`/machines/${selected.machine_id}`); }}>
                  <ExternalLink className="h-3.5 w-3.5 mr-1.5" />Investigate
                </Button>
              )}
              {!showWA && (
                <Button
                  size="sm"
                  className="bg-green-600 hover:bg-green-700 text-white"
                  onClick={() => setShowWA(true)}
                >
                  <MessageCircle className="h-4 w-4 mr-1.5" />Kirim ke WhatsApp
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
};

// ── Sub-components ────────────────────────────────────────────────────
const SummaryCard = ({ icon, label, value, bg, text }: {
  icon: React.ReactNode; label: string; value: number; bg: string; text: string;
}) => (
  <Card className={`p-4 border ${bg} flex items-center gap-3`}>
    <div className={`h-9 w-9 rounded-lg ${bg} flex items-center justify-center shrink-0`}>{icon}</div>
    <div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`text-2xl font-display font-bold tabular-nums ${text}`}>{value}</div>
    </div>
  </Card>
);

const InfoSection = ({ icon, title, children }: {
  icon: React.ReactNode; title: string; children: React.ReactNode;
}) => (
  <div className="rounded-lg bg-muted/30 border border-border/50 p-3">
    <div className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-muted-foreground mb-2">
      {icon}{title}
    </div>
    {children}
  </div>
);

const SensorItem = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-md bg-background/60 border border-border/50 p-2">
    <div className="text-[10px] text-muted-foreground uppercase">{label}</div>
    <div className="font-mono font-semibold text-sm tabular-nums">{value}</div>
  </div>
);

export default Notifications;