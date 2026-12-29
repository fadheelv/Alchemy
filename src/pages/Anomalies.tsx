import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDistanceToNow } from "date-fns";
import { AlertTriangle, Activity, CheckCircle2, Clock, Filter, ArrowUpRight, ShieldAlert, Zap, TrendingDown } from "lucide-react";

// ── Types (new schema) ───────────────────────────────────────────────
type Anomaly = {
  id: string;
  machine_id: string;
  prediction_id: string | null;
  anomaly_type: string;
  description: string;
  severity: string;
  sensor_name: string | null;
  sensor_value: number | null;
  threshold_value: number | null;
  is_resolved: boolean;
  resolved_at: string | null;
  detected_at: string;
};

// Enriched with prediction data
type EnrichedAnomaly = Anomaly & {
  machine_name: string;
  root_cause: string;          // dari predictions.top_contributing_sensors
  decision: string;            // dari predictions.decision
  rul_estimate: number | null; // dari predictions.rul_estimate
  health_pct: number | null;   // dari predictions.health_percentage
  rule_alerts: string[];       // dari predictions.rule_alerts
};

// ── Helper ───────────────────────────────────────────────────────────
const safeN = (v: unknown, fb = 0): number => {
  const n = Number(v);
  return isFinite(n) && !isNaN(n) ? n : fb;
};

const severityColor = (s: string) => {
  if (s === "critical") return "border-l-status-critical bg-status-critical/5";
  if (s === "warning")  return "border-l-status-warning bg-status-warning/5";
  return "border-l-primary/30 bg-muted/20";
};

const severityIcon = (s: string) => {
  if (s === "critical") return <ShieldAlert className="h-4 w-4 text-status-critical" />;
  if (s === "warning")  return <AlertTriangle className="h-4 w-4 text-status-warning" />;
  return <Activity className="h-4 w-4 text-primary" />;
};

// ── Component ────────────────────────────────────────────────────────
const Anomalies = () => {
  const navigate = useNavigate();
  const [items, setItems]       = useState<EnrichedAnomaly[]>([]);
  const [loading, setLoading]   = useState(true);
  const [filter, setFilter]     = useState<"all" | "critical" | "warning" | "info">("all");
  const [showResolved, setShowResolved] = useState(false);

  // ── Load and enrich anomalies ─────────────────────────────────────
  const enrichAndSet = async (rawAnomalies: Anomaly[], machineMap: Map<string, string>) => {
    if (rawAnomalies.length === 0) {
      setItems([]);
      return;
    }

    // Kumpulkan semua prediction_id yang tidak null
    const predIds = rawAnomalies
      .map((a) => a.prediction_id)
      .filter((id): id is string => !!id);

    // Kumpulkan machine_ids untuk ambil prediction terbaru per mesin (fallback)
    const machineIds = [...new Set(rawAnomalies.map((a) => a.machine_id))];

    // Fetch predictions by id (untuk yang punya prediction_id)
    const predByIdMap = new Map<string, any>();
    if (predIds.length > 0) {
      const { data: predRows } = await supabase
        .from("predictions")
        .select("id,machine_id,decision,rul_estimate,health_percentage,top_contributing_sensors,rule_alerts")
        .in("id", predIds);
      predRows?.forEach((p: any) => predByIdMap.set(p.id, p));
    }

    // Fetch latest prediction per machine (fallback untuk prediction_id NULL)
    const latestPredByMachine = new Map<string, any>();
    if (machineIds.length > 0) {
      const { data: latestPreds } = await supabase
        .from("predictions")
        .select("id,machine_id,decision,rul_estimate,health_percentage,top_contributing_sensors,rule_alerts,predicted_at")
        .in("machine_id", machineIds)
        .order("predicted_at", { ascending: false })
        .limit(machineIds.length * 3); // ambil beberapa per mesin

      latestPreds?.forEach((p: any) => {
        if (!latestPredByMachine.has(p.machine_id)) {
          latestPredByMachine.set(p.machine_id, p);
        }
      });
    }

    // Enrich setiap anomaly
    const enriched: EnrichedAnomaly[] = rawAnomalies.map((a) => {
      // Prioritas: prediction by id → latest prediction by machine
      const pred = (a.prediction_id && predByIdMap.get(a.prediction_id))
        || latestPredByMachine.get(a.machine_id);

      const topSensors: { sensor: string; impact: number }[] =
        Array.isArray(pred?.top_contributing_sensors)
          ? pred.top_contributing_sensors
          : [];

      // Root cause dari top contributing sensors
      const root_cause = topSensors.length > 0
        ? topSensors
            .slice(0, 2)
            .map((s) => `${s.sensor} (impact: ${safeN(s.impact).toFixed(2)})`)
            .join(" · ")
        : a.sensor_name
          ? `Sensor: ${a.sensor_name}` + (a.sensor_value != null ? ` = ${a.sensor_value}` : "")
          : "Sedang dianalisis";

      // Description yang lebih informatif
      const rule_alerts: string[] = Array.isArray(pred?.rule_alerts)
        ? pred.rule_alerts
        : [];

      return {
        ...a,
        machine_name: machineMap.get(a.machine_id) ?? "Unknown",
        root_cause,
        decision:     pred?.decision    ?? "NORMAL",
        rul_estimate: pred?.rul_estimate != null ? safeN(pred.rul_estimate) : null,
        health_pct:   pred?.health_percentage != null ? safeN(pred.health_percentage) : null,
        rule_alerts,
      };
    });

    setItems(enriched);
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const [{ data: a }, { data: m }] = await Promise.all([
        supabase
          .from("anomalies")
          .select("*")
          .order("detected_at", { ascending: false })
          .limit(200),
        supabase.from("machines").select("id,name"),
      ]);

      const machineMap = new Map<string, string>(
        (m ?? []).map((mm: any) => [mm.id, mm.name])
      );

      await enrichAndSet((a ?? []) as Anomaly[], machineMap);
      setLoading(false);
    };

    load();

    const ch = supabase
      .channel("anomalies-rt")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "anomalies" },
        async (pl) => {
          const newAnomaly = pl.new as Anomaly;
          // Fetch machine name
          const { data: mData } = await supabase
            .from("machines")
            .select("id,name")
            .eq("id", newAnomaly.machine_id)
            .maybeSingle();

          const machineMap = new Map<string, string>(
            mData ? [[mData.id, mData.name]] : []
          );

          setItems((prev) => {
            const tempMap = new Map(prev.map((p) => [p.machine_id, p]));
            const machineMapFull = new Map<string, string>(
              [...prev.map((p): [string, string] => [p.machine_id, p.machine_name]),
               ...(mData ? [[mData.id, mData.name]] as [string, string][] : [])]
            );
            enrichAndSet([newAnomaly, ...prev.map(e => ({
              id: e.id,
              machine_id: e.machine_id,
              prediction_id: e.prediction_id,
              anomaly_type: e.anomaly_type,
              description: e.description,
              severity: e.severity,
              sensor_name: e.sensor_name,
              sensor_value: e.sensor_value,
              threshold_value: e.threshold_value,
              is_resolved: e.is_resolved,
              resolved_at: e.resolved_at,
              detected_at: e.detected_at,
            }))].slice(0, 200), machineMapFull);
            return prev;
          });
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(ch); };
  }, []);

  // ── Mark resolved ─────────────────────────────────────────────────
  const markResolved = async (anomalyId: string) => {
    await supabase
      .from("anomalies")
      .update({ is_resolved: true, resolved_at: new Date().toISOString() })
      .eq("id", anomalyId);
    setItems((prev) =>
      prev.map((a) =>
        a.id === anomalyId
          ? { ...a, is_resolved: true, resolved_at: new Date().toISOString() }
          : a
      )
    );
  };

  // ── Derived stats ─────────────────────────────────────────────────
  const activeItems = items.filter((a) => !a.is_resolved);
  const criticalCount = activeItems.filter((a) => a.severity === "critical").length;
  const warningCount  = activeItems.filter((a) => a.severity === "warning").length;
  const infoCount     = activeItems.filter((a) => a.severity === "info").length;
  const resolvedCount = items.filter((a) => a.is_resolved).length;

  const filtered = items
    .filter((a) => showResolved || !a.is_resolved)
    .filter((a) => filter === "all" || a.severity === filter);

  return (
    <div className="space-y-6 max-w-[1480px] mx-auto">
      {/* ── Header ── */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl md:text-3xl font-display font-bold">Anomaly Detection</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Real-time anomalies detected by the AI engine · enriched from FastAPI predictions
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-status-healthy animate-pulse" />
            Live monitoring
          </span>
        </div>
      </div>

      {/* ── Summary Cards ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <SummaryCard
          icon={<ShieldAlert className="h-5 w-5 text-status-critical" />}
          label="Critical"
          value={criticalCount}
          bg="bg-status-critical/10 border-status-critical/20"
          textColor="text-status-critical"
        />
        <SummaryCard
          icon={<AlertTriangle className="h-5 w-5 text-status-warning" />}
          label="Warning"
          value={warningCount}
          bg="bg-status-warning/10 border-status-warning/20"
          textColor="text-status-warning"
        />
        <SummaryCard
          icon={<Activity className="h-5 w-5 text-primary" />}
          label="Info"
          value={infoCount}
          bg="bg-primary/5 border-primary/10"
          textColor="text-primary"
        />
        <SummaryCard
          icon={<CheckCircle2 className="h-5 w-5 text-status-healthy" />}
          label="Resolved"
          value={resolvedCount}
          bg="bg-status-healthy/10 border-status-healthy/20"
          textColor="text-status-healthy"
        />
      </div>

      {/* ── Filter Bar ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-muted-foreground" />
          <div className="flex flex-wrap gap-1.5">
            {(["all", "critical", "warning", "info"] as const).map((s) => (
              <Button
                key={s}
                size="sm"
                variant={filter === s ? "default" : "outline"}
                onClick={() => setFilter(s)}
                className={`capitalize ${filter === s ? "bg-gradient-primary shadow-sm" : ""}`}
              >
                {s === "all" ? `All (${activeItems.length})` :
                 s === "critical" ? `Critical (${criticalCount})` :
                 s === "warning"  ? `Warning (${warningCount})` :
                 `Info (${infoCount})`}
              </Button>
            ))}
          </div>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={() => setShowResolved((v) => !v)}
          className={showResolved ? "bg-muted" : ""}
        >
          <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
          {showResolved ? "Hide resolved" : `Show resolved (${resolvedCount})`}
        </Button>
      </div>

      {/* ── Anomaly List ── */}
      {loading ? (
        <Card className="p-12 text-center text-muted-foreground">
          <Activity className="h-8 w-8 mx-auto mb-3 animate-pulse opacity-40" />
          <p className="text-sm">Loading anomalies…</p>
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="p-12 text-center text-muted-foreground">
          <CheckCircle2 className="h-10 w-10 mx-auto mb-3 text-status-healthy opacity-60" />
          <p className="font-medium">No anomalies match this filter</p>
          <p className="text-xs mt-1">All systems operating within normal parameters.</p>
        </Card>
      ) : (
        <div className="space-y-2">
          {filtered.map((a) => (
            <AnomalyCard
              key={a.id}
              anomaly={a}
              onInvestigate={() => navigate(`/machines/${a.machine_id}`)}
              onResolve={() => markResolved(a.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
};

// ── AnomalyCard ──────────────────────────────────────────────────────
const AnomalyCard = ({
  anomaly: a,
  onInvestigate,
  onResolve,
}: {
  anomaly: EnrichedAnomaly;
  onInvestigate: () => void;
  onResolve: () => void;
}) => (
  <Card
    className={`border-l-4 transition-all hover:shadow-md ${severityColor(a.severity)} ${
      a.is_resolved ? "opacity-50" : ""
    }`}
  >
    <div className="p-4">
      <div className="flex items-start justify-between gap-4">
        {/* Left: icon + main info */}
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <div className="mt-0.5 shrink-0">{severityIcon(a.severity)}</div>

          <div className="flex-1 min-w-0">
            {/* Top row: machine + badges */}
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="font-mono font-bold text-sm">{a.machine_name}</span>
              <StatusBadge status={a.severity} />
              {a.is_resolved && (
                <span className="text-[10px] bg-status-healthy/20 text-status-healthy border border-status-healthy/30 px-1.5 py-0.5 rounded-full font-medium">
                  Resolved
                </span>
              )}
              {a.anomaly_type && (
                <span className="text-[10px] bg-muted text-muted-foreground border border-border px-1.5 py-0.5 rounded-full">
                  {a.anomaly_type}
                </span>
              )}
            </div>

            {/* Description */}
            <p className="text-sm font-medium text-foreground leading-snug mb-2">
              {a.description || "Anomali terdeteksi pada pola sensor mesin."}
            </p>

            {/* Root cause + RUL row */}
            <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1">
                <Zap className="h-3 w-3 shrink-0" />
                <span className="font-medium text-foreground/70">Root cause:</span>{" "}
                {a.root_cause}
              </span>

              {a.rul_estimate !== null && (
                <span className="flex items-center gap-1">
                  <TrendingDown className="h-3 w-3 shrink-0" />
                  <span className="font-medium text-foreground/70">RUL:</span>{" "}
                  {Math.round(a.rul_estimate)} cycles
                </span>
              )}

              {a.health_pct !== null && (
                <span className="flex items-center gap-1">
                  <Activity className="h-3 w-3 shrink-0" />
                  <span className="font-medium text-foreground/70">Health:</span>{" "}
                  {Math.round(a.health_pct)}%
                </span>
              )}
            </div>

            {/* Rule alerts (dari FastAPI) */}
            {a.rule_alerts.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {a.rule_alerts.slice(0, 2).map((alert, i) => (
                  <span
                    key={i}
                    className="text-[10px] bg-status-warning/10 text-status-warning border border-status-warning/20 px-2 py-0.5 rounded-full"
                  >
                    {alert}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: time + actions */}
        <div className="flex flex-col items-end gap-2 shrink-0">
          <span className="flex items-center gap-1 text-[11px] text-muted-foreground whitespace-nowrap">
            <Clock className="h-3 w-3" />
            {formatDistanceToNow(new Date(a.detected_at), { addSuffix: true })}
          </span>

          <div className="flex gap-1.5">
            {!a.is_resolved && (
              <Button
                size="sm"
                variant="outline"
                className="text-xs h-7 px-2 text-status-healthy border-status-healthy/30 hover:bg-status-healthy/10"
                onClick={(e) => { e.stopPropagation(); onResolve(); }}
              >
                <CheckCircle2 className="h-3 w-3 mr-1" />
                Resolve
              </Button>
            )}
            <Button
              size="sm"
              className="text-xs h-7 px-2 bg-gradient-primary"
              onClick={onInvestigate}
            >
              Investigate
              <ArrowUpRight className="h-3 w-3 ml-1" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  </Card>
);

// ── SummaryCard ──────────────────────────────────────────────────────
const SummaryCard = ({
  icon,
  label,
  value,
  bg,
  textColor,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  bg: string;
  textColor: string;
}) => (
  <Card className={`p-4 border ${bg}`}>
    <div className="flex items-center justify-between mb-2">
      {icon}
      <span className="text-xs text-muted-foreground uppercase tracking-wider">{label}</span>
    </div>
    <div className={`text-3xl font-display font-bold tabular-nums ${textColor}`}>{value}</div>
  </Card>
);

export default Anomalies;