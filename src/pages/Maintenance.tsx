import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { BRAND } from "@/demo/config";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/StatusBadge";
import {
  Dialog, DialogContent, DialogHeader,
  DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem,
  SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Plus, Wrench, Clock, CheckCircle2,
  AlertTriangle, User, Cpu, MessageCircle,
  Calendar, Activity, ArrowRight, Trash2,
  ChevronRight, PhoneCall,
} from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNow, format } from "date-fns";

// ── Types (new schema: maintenance_logs) ────────────────────────────
type MaintenanceLog = {
  id: string;
  machine_id: string | null;
  anomaly_id: string | null;
  technician_name: string | null;
  maintenance_type: string;        // preventive | corrective | predictive
  damage_type: string | null;
  description: string | null;
  started_at: string | null;
  completed_at: string | null;
  downtime_hours: number | null;
  mttr_hours: number | null;
  mtbf_cycles: number | null;
  cost: number | null;
  status: string;                  // scheduled | in_progress | completed | cancelled
  created_at: string;
};

type Machine    = { id: string; name: string; type: string; location: string; status: string };
type Anomaly    = { id: string; machine_id: string; severity: string; description: string; detected_at: string };
type SensorRow  = { bearing_temp?: number; vibration_axial?: number; motor_current?: number; cycle?: number; recorded_at?: string };
type Prediction = { decision?: string; rul_estimate?: number; top_contributing_sensors?: { sensor: string; impact: number }[] };

// ── Helper ───────────────────────────────────────────────────────────
const safeN = (v: unknown, fb = 0) => { const n = Number(v); return isFinite(n) && !isNaN(n) ? n : fb; };

const statusConfig: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  scheduled:   { label: "Scheduled",   color: "border-primary/30 bg-primary/5",            icon: <Clock      className="h-4 w-4 text-primary"          /> },
  in_progress: { label: "In Progress", color: "border-status-warning/30 bg-status-warning/5", icon: <Wrench     className="h-4 w-4 text-status-warning"  /> },
  completed:   { label: "Completed",   color: "border-status-healthy/30 bg-status-healthy/5", icon: <CheckCircle2 className="h-4 w-4 text-status-healthy" /> },
  cancelled:   { label: "Cancelled",   color: "border-muted bg-muted/30",                   icon: <Trash2     className="h-4 w-4 text-muted-foreground"  /> },
};

const typeColor: Record<string, string> = {
  corrective:  "bg-status-critical/10 text-status-critical border-status-critical/20",
  preventive:  "bg-primary/10 text-primary border-primary/20",
  predictive:  "bg-status-warning/10 text-status-warning border-status-warning/20",
};

const COLS: { key: string; label: string }[] = [
  { key: "scheduled",   label: "Scheduled"   },
  { key: "in_progress", label: "In Progress" },
  { key: "completed",   label: "Completed"   },
];

// ── WhatsApp message builder ─────────────────────────────────────────
async function buildWhatsAppMessage(log: MaintenanceLog, machines: Machine[]): Promise<string> {
  const machine = machines.find((m) => m.id === log.machine_id);

  // Fetch latest sensor data
  let sensor: SensorRow = {};
  let anomaly: Anomaly | null = null;
  let prediction: Prediction = {};

  if (log.machine_id) {
    const [{ data: s }, { data: a }, { data: p }] = await Promise.all([
      supabase.from("sensor_data")
        .select("bearing_temp,vibration_axial,motor_current,cycle,recorded_at")
        .eq("machine_id", log.machine_id)
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("anomalies")
        .select("*")
        .eq("machine_id", log.machine_id)
        .eq("is_resolved", false)
        .order("detected_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("predictions")
        .select("decision,rul_estimate,top_contributing_sensors")
        .eq("machine_id", log.machine_id)
        .order("predicted_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    sensor     = (s ?? {}) as SensorRow;
    anomaly    = a as Anomaly | null;
    prediction = (p ?? {}) as Prediction;
  }

  // Root cause dari top contributing sensors
  const topSensors = Array.isArray(prediction.top_contributing_sensors)
    ? prediction.top_contributing_sensors : [];
  const rootCause = topSensors.length > 0
    ? topSensors.slice(0, 2).map((s) => `${s.sensor} (impact: ${safeN(s.impact).toFixed(2)})`).join(", ")
    : log.damage_type ?? "Tidak terdeteksi";

  // Recommendation berdasarkan maintenance type
  const recommendation =
    log.maintenance_type === "corrective"  ? "Lakukan penggantian komponen dan kalibrasi ulang sensor yang bermasalah." :
    log.maintenance_type === "predictive"  ? "Pantau kondisi mesin secara ketat. Siapkan spare part sebelum failure terjadi." :
    "Lakukan inspeksi rutin, pelumasan, dan pengecekan semua sensor.";

  const now = format(new Date(), "dd/MM/yyyy HH:mm");

  const msg = [
    `🔧 *MAINTENANCE SCHEDULE ALERT*`,
    `📅 ${now}`,
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `🏭 *MACHINE INFO*`,
    `• ID Mesin   : ${machine?.id.slice(0, 8).toUpperCase() ?? "—"}`,
    `• Nama       : ${machine?.name ?? "—"}`,
    `• Tipe       : ${machine?.type ?? "—"}`,
    `• Lokasi     : ${machine?.location ?? "—"}`,
    `• Status     : ${machine?.status?.toUpperCase() ?? "—"}`,
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `👷 *TASK INFO*`,
    `• Teknisi    : ${log.technician_name ?? "Belum di-assign"}`,
    `• Jenis      : ${log.maintenance_type.toUpperCase()}`,
    `• Deskripsi  : ${log.description ?? "—"}`,
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `📊 *DATA SENSOR TERBARU*`,
    `• Bearing Temp   : ${sensor.bearing_temp != null ? `${safeN(sensor.bearing_temp).toFixed(1)} °C` : "—"}`,
    `• Vibration Axial: ${sensor.vibration_axial != null ? `${safeN(sensor.vibration_axial).toFixed(3)} mm/s` : "—"}`,
    `• Motor Current  : ${sensor.motor_current != null ? `${safeN(sensor.motor_current).toFixed(2)} A` : "—"}`,
    `• Cycle          : ${sensor.cycle != null ? safeN(sensor.cycle) : "—"}`,
    sensor.recorded_at ? `• Direkam pada   : ${format(new Date(sensor.recorded_at), "dd/MM HH:mm")}` : "",
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `🚨 *DETECTED ANOMALY*`,
    anomaly
      ? [
          `• Severity   : ${anomaly.severity.toUpperCase()}`,
          `• Deskripsi  : ${anomaly.description}`,
          `• Waktu      : ${formatDistanceToNow(new Date(anomaly.detected_at), { addSuffix: true })}`,
        ].join("\n")
      : "• Tidak ada anomali aktif",
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `🔍 *ROOT CAUSE*`,
    `• ${rootCause}`,
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `✅ *REKOMENDASI TINDAKAN*`,
    `• ${recommendation}`,
    ``,
    `━━━━━━━━━━━━━━━━━━━`,
    `RUL Estimate : ${prediction.rul_estimate != null ? `${Math.round(safeN(prediction.rul_estimate))} cycles` : "—"}`,
    `AI Decision  : ${prediction.decision ?? "—"}`,
    ``,
    `_Pesan ini dikirim otomatis dari ${BRAND} Predictive Maintenance System_`,
  ].filter((line) => line !== "").join("\n");

  return msg;
}

// ── Component ─────────────────────────────────────────────────────────
const Maintenance = () => {
  const [logs, setLogs]         = useState<MaintenanceLog[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [anomalies, setAnomalies] = useState<Anomaly[]>([]);
  const [open, setOpen]         = useState(false);
  const [sending, setSending]   = useState<string | null>(null);    // log id being sent to WA
  const [waPhone, setWaPhone]   = useState("");                      // phone number for WA
  const [waDialogLog, setWaDialogLog] = useState<MaintenanceLog | null>(null);

  const [form, setForm] = useState({
    machine_id:       "",
    anomaly_id:       "",
    technician_name:  "",
    maintenance_type: "preventive",
    damage_type:      "",
    description:      "",
    status:           "scheduled",
  });

  // ── Load ────────────────────────────────────────────────────────
  const load = async () => {
    const [{ data: l }, { data: m }, { data: a }] = await Promise.all([
      supabase
        .from("maintenance_logs")              // ← schema baru
        .select("*")
        .order("created_at", { ascending: false }),
      supabase.from("machines").select("id,name,type,location,status"),
      supabase
        .from("anomalies")
        .select("id,machine_id,severity,description,detected_at")
        .eq("is_resolved", false)
        .order("detected_at", { ascending: false })
        .limit(50),
    ]);
    setLogs((l ?? []) as MaintenanceLog[]);
    setMachines((m ?? []) as Machine[]);
    setAnomalies((a ?? []) as Anomaly[]);
  };

  useEffect(() => {
    load();
    const ch = supabase
      .channel("maintenance-rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "maintenance_logs" }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  // ── Create log ─────────────────────────────────────────────────
  const create = async () => {
    if (!form.maintenance_type) return toast.error("Tipe maintenance wajib diisi");
    const { error } = await supabase.from("maintenance_logs").insert({
      machine_id:       form.machine_id      || null,
      anomaly_id:       form.anomaly_id      || null,
      technician_name:  form.technician_name || null,
      maintenance_type: form.maintenance_type,
      damage_type:      form.damage_type     || null,
      description:      form.description     || null,
      status:           form.status,
    });
    if (error) return toast.error(error.message);
    toast.success("Maintenance task berhasil dibuat!");
    setOpen(false);
    setForm({ machine_id: "", anomaly_id: "", technician_name: "", maintenance_type: "preventive", damage_type: "", description: "", status: "scheduled" });
  };

  // ── Update status ───────────────────────────────────────────────
  const updateStatus = async (id: string, status: string) => {
    const extra: Record<string, any> = {};
    if (status === "in_progress") extra.started_at    = new Date().toISOString();
    if (status === "completed")   extra.completed_at  = new Date().toISOString();
    await supabase.from("maintenance_logs").update({ status, ...extra }).eq("id", id);
    toast.success(`Status diubah ke ${status}`);
  };

  // ── Delete ──────────────────────────────────────────────────────
  const remove = async (id: string) => {
    await supabase.from("maintenance_logs").update({ status: "cancelled" }).eq("id", id);
    toast.success("Task dibatalkan");
  };

  // ── Send to WhatsApp ────────────────────────────────────────────
  const sendToWhatsApp = async (log: MaintenanceLog, phone: string) => {
    if (!phone.trim()) return toast.error("Nomor WhatsApp wajib diisi!");
    setSending(log.id);

    try {
      const message = await buildWhatsAppMessage(log, machines);
      // Format phone: hilangkan + dan 0 di depan, tambah 62 (Indonesia)
      let cleanPhone = phone.replace(/\D/g, "");
      if (cleanPhone.startsWith("0")) cleanPhone = "62" + cleanPhone.slice(1);
      if (!cleanPhone.startsWith("62")) cleanPhone = "62" + cleanPhone;

      const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
      window.open(waUrl, "_blank");
      toast.success("WhatsApp dibuka dengan detail maintenance!");
    } catch (err) {
      toast.error("Gagal membangun pesan WhatsApp.");
    } finally {
      setSending(null);
      setWaDialogLog(null);
      setWaPhone("");
    }
  };

  // ── Derived ─────────────────────────────────────────────────────
  const machineName  = (id: string | null) => machines.find((m) => m.id === id)?.name ?? "—";
  const anomalyLabel = (id: string | null) => {
    const a = anomalies.find((a) => a.id === id);
    return a ? `${a.severity.toUpperCase()} · ${a.description.slice(0, 40)}…` : null;
  };

  const scheduledCount   = logs.filter((l) => l.status === "scheduled").length;
  const inProgressCount  = logs.filter((l) => l.status === "in_progress").length;
  const completedCount   = logs.filter((l) => l.status === "completed").length;

  return (
    <div className="space-y-6 max-w-[1480px] mx-auto">

      {/* ── Header ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-display font-bold">Maintenance</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Plan, track, and dispatch interventions — with WhatsApp alerts to technicians.
          </p>
        </div>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button className="bg-gradient-primary">
              <Plus className="h-4 w-4 mr-1.5" />New Task
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Wrench className="h-5 w-5 text-primary" />
                Create Maintenance Task
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-3 py-1">
              {/* Machine */}
              <div>
                <Label className="text-xs mb-1.5 block">Machine</Label>
                <Select value={form.machine_id} onValueChange={(v) => setForm({ ...form, machine_id: v, anomaly_id: "" })}>
                  <SelectTrigger><SelectValue placeholder="Pilih mesin…" /></SelectTrigger>
                  <SelectContent>
                    {machines.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        <span className="flex items-center gap-2">
                          <Cpu className="h-3.5 w-3.5 text-muted-foreground" />
                          {m.name} · {m.location}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Anomaly (filtered by machine) */}
              {form.machine_id && anomalies.filter((a) => a.machine_id === form.machine_id).length > 0 && (
                <div>
                  <Label className="text-xs mb-1.5 block">Link ke Anomaly (opsional)</Label>
                  <Select value={form.anomaly_id} onValueChange={(v) => setForm({ ...form, anomaly_id: v })}>
                    <SelectTrigger><SelectValue placeholder="Pilih anomaly…" /></SelectTrigger>
                    <SelectContent>
                      {anomalies.filter((a) => a.machine_id === form.machine_id).map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          <span className="text-xs">{a.severity.toUpperCase()} · {a.description.slice(0, 50)}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                {/* Type */}
                <div>
                  <Label className="text-xs mb-1.5 block">Tipe Maintenance</Label>
                  <Select value={form.maintenance_type} onValueChange={(v) => setForm({ ...form, maintenance_type: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="preventive">Preventive</SelectItem>
                      <SelectItem value="corrective">Corrective</SelectItem>
                      <SelectItem value="predictive">Predictive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {/* Status */}
                <div>
                  <Label className="text-xs mb-1.5 block">Status Awal</Label>
                  <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="scheduled">Scheduled</SelectItem>
                      <SelectItem value="in_progress">In Progress</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Damage type */}
              <div>
                <Label className="text-xs mb-1.5 block">Jenis Kerusakan</Label>
                <Input
                  placeholder="e.g. Bearing wear, overheat…"
                  value={form.damage_type}
                  onChange={(e) => setForm({ ...form, damage_type: e.target.value })}
                />
              </div>

              {/* Description */}
              <div>
                <Label className="text-xs mb-1.5 block">Deskripsi Tugas</Label>
                <Textarea
                  placeholder="Detail tindakan yang harus dilakukan…"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  rows={3}
                />
              </div>

              {/* Technician */}
              <div>
                <Label className="text-xs mb-1.5 block">Nama Teknisi</Label>
                <Input
                  placeholder="e.g. M. Fahran"
                  value={form.technician_name}
                  onChange={(e) => setForm({ ...form, technician_name: e.target.value })}
                />
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button className="bg-gradient-primary" onClick={create}>
                <Plus className="h-4 w-4 mr-1" />Create Task
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* ── Summary Cards ── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <SummaryCard icon={<Clock className="h-5 w-5 text-primary" />}
          label="Scheduled" value={scheduledCount}
          bg="bg-primary/5 border-primary/20" text="text-primary" />
        <SummaryCard icon={<Wrench className="h-5 w-5 text-status-warning" />}
          label="In Progress" value={inProgressCount}
          bg="bg-status-warning/5 border-status-warning/20" text="text-status-warning" />
        <SummaryCard icon={<CheckCircle2 className="h-5 w-5 text-status-healthy" />}
          label="Completed" value={completedCount}
          bg="bg-status-healthy/5 border-status-healthy/20" text="text-status-healthy" />
      </div>

      {/* ── Kanban Board ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {COLS.map((col) => {
          const colLogs = logs.filter((l) => l.status === col.key);
          const cfg     = statusConfig[col.key];
          return (
            <div key={col.key} className="space-y-3">
              {/* Column Header */}
              <div className={`flex items-center justify-between px-3 py-2 rounded-lg border ${cfg.color}`}>
                <h3 className="font-semibold text-sm flex items-center gap-2">
                  {cfg.icon}{col.label}
                </h3>
                <span className="text-xs font-medium tabular-nums px-2 py-0.5 rounded-full bg-background/60 border border-border">
                  {colLogs.length}
                </span>
              </div>

              {/* Cards */}
              <div className="space-y-3 min-h-[120px]">
                {colLogs.map((log) => (
                  <LogCard
                    key={log.id}
                    log={log}
                    machineName={machineName(log.machine_id)}
                    anomalyLabel={anomalyLabel(log.anomaly_id)}
                    onStatusChange={updateStatus}
                    onCancel={remove}
                    onSendWA={() => { setWaDialogLog(log); setWaPhone(""); }}
                  />
                ))}
                {colLogs.length === 0 && (
                  <Card className="p-6 text-center border-dashed">
                    <p className="text-xs text-muted-foreground">No tasks in this column</p>
                  </Card>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── WhatsApp Dialog ── */}
      <Dialog open={!!waDialogLog} onOpenChange={(o) => { if (!o) { setWaDialogLog(null); setWaPhone(""); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageCircle className="h-5 w-5 text-green-500" />
              Kirim ke WhatsApp
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="rounded-lg bg-green-500/5 border border-green-500/20 p-3 text-sm space-y-1">
              <p className="font-semibold text-green-700 dark:text-green-400">Detail yang akan dikirim:</p>
              <ul className="text-xs text-muted-foreground space-y-0.5 mt-1">
                {["ID & Nama Mesin", "Nama Teknisi", "Data Sensor Terbaru", "Detected Anomaly", "Root Cause", "Rekomendasi Tindakan", "RUL Estimate"].map((item) => (
                  <li key={item} className="flex items-center gap-1.5">
                    <ChevronRight className="h-3 w-3 text-green-500 shrink-0" />{item}
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <Label className="text-xs mb-1.5 block flex items-center gap-1.5">
                <PhoneCall className="h-3.5 w-3.5" />
                Nomor WhatsApp Teknisi
              </Label>
              <Input
                placeholder="e.g. 08123456789"
                value={waPhone}
                onChange={(e) => setWaPhone(e.target.value)}
                type="tel"
              />
              <p className="text-[11px] text-muted-foreground mt-1">
                Format: 08xxx atau +628xxx (Indonesia)
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => { setWaDialogLog(null); setWaPhone(""); }}>
              Batal
            </Button>
            <Button
              className="bg-green-600 hover:bg-green-700 text-white"
              disabled={sending === waDialogLog?.id}
              onClick={() => waDialogLog && sendToWhatsApp(waDialogLog, waPhone)}
            >
              <MessageCircle className="h-4 w-4 mr-1.5" />
              {sending === waDialogLog?.id ? "Membuka WA…" : "Kirim ke WhatsApp"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

// ── LogCard ──────────────────────────────────────────────────────────
const LogCard = ({
  log, machineName, anomalyLabel,
  onStatusChange, onCancel, onSendWA,
}: {
  log: MaintenanceLog;
  machineName: string;
  anomalyLabel: string | null;
  onStatusChange: (id: string, status: string) => void;
  onCancel: (id: string) => void;
  onSendWA: () => void;
}) => {
  const typeClass = typeColor[log.maintenance_type] ?? typeColor.preventive;

  return (
    <Card className="p-4 hover:shadow-md transition-all border-l-4 border-l-primary/30 group">
      {/* Top row */}
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-xs font-bold text-foreground/80 flex items-center gap-1">
            <Cpu className="h-3 w-3 text-muted-foreground" />
            {machineName}
          </span>
          <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full border ${typeClass}`}>
            {log.maintenance_type}
          </span>
        </div>
        <span className="text-[10px] text-muted-foreground whitespace-nowrap flex items-center gap-1 shrink-0">
          <Calendar className="h-3 w-3" />
          {formatDistanceToNow(new Date(log.created_at), { addSuffix: true })}
        </span>
      </div>

      {/* Damage type / title */}
      {log.damage_type && (
        <p className="text-sm font-semibold mb-1">{log.damage_type}</p>
      )}

      {/* Description */}
      {log.description && (
        <p className="text-xs text-muted-foreground line-clamp-2 mb-2">{log.description}</p>
      )}

      {/* Anomaly badge */}
      {anomalyLabel && (
        <div className="flex items-center gap-1.5 text-[10px] bg-status-warning/10 text-status-warning border border-status-warning/20 rounded-full px-2 py-0.5 w-fit mb-2">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span className="truncate max-w-[200px]">{anomalyLabel}</span>
        </div>
      )}

      {/* Technician */}
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-3">
        <User className="h-3.5 w-3.5" />
        {log.technician_name
          ? <span className="font-medium text-foreground">{log.technician_name}</span>
          : <span className="italic">Belum di-assign</span>
        }
        {log.started_at && (
          <span className="ml-auto flex items-center gap-1">
            <Activity className="h-3 w-3" />
            Started {formatDistanceToNow(new Date(log.started_at), { addSuffix: true })}
          </span>
        )}
      </div>

      {/* Action buttons */}
      <div className="flex flex-wrap gap-1.5">
        {log.status === "scheduled" && (
          <Button size="sm" variant="outline"
            className="h-7 text-xs"
            onClick={() => onStatusChange(log.id, "in_progress")}
          >
            <ArrowRight className="h-3 w-3 mr-1" />Start
          </Button>
        )}
        {log.status === "in_progress" && (
          <>
            <Button size="sm" variant="outline"
              className="h-7 text-xs"
              onClick={() => onStatusChange(log.id, "scheduled")}
            >
              ← Back
            </Button>
            <Button size="sm"
              className="h-7 text-xs bg-status-healthy/80 hover:bg-status-healthy text-white"
              onClick={() => onStatusChange(log.id, "completed")}
            >
              <CheckCircle2 className="h-3 w-3 mr-1" />Complete
            </Button>
          </>
        )}

        {/* WhatsApp button — muncul di scheduled & in_progress */}
        {log.status !== "completed" && log.status !== "cancelled" && (
          <Button
            size="sm"
            className="h-7 text-xs bg-green-600 hover:bg-green-700 text-white"
            onClick={onSendWA}
          >
            <MessageCircle className="h-3 w-3 mr-1" />WA
          </Button>
        )}

        {log.status !== "completed" && log.status !== "cancelled" && (
          <Button size="sm" variant="ghost"
            className="h-7 text-xs ml-auto text-muted-foreground hover:text-status-critical"
            onClick={() => onCancel(log.id)}
          >
            <Trash2 className="h-3 w-3 mr-1" />Cancel
          </Button>
        )}
      </div>
    </Card>
  );
};

// ── SummaryCard ───────────────────────────────────────────────────────
const SummaryCard = ({ icon, label, value, bg, text }: {
  icon: React.ReactNode; label: string; value: number; bg: string; text: string;
}) => (
  <Card className={`p-4 border ${bg} flex items-center gap-4`}>
    <div className={`h-10 w-10 rounded-lg ${bg} flex items-center justify-center shrink-0`}>
      {icon}
    </div>
    <div>
      <div className="text-xs text-muted-foreground uppercase tracking-wider">{label}</div>
      <div className={`text-2xl font-display font-bold tabular-nums ${text}`}>{value}</div>
    </div>
  </Card>
);

export default Maintenance;