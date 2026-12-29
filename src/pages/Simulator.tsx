import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { Card } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/StatusBadge";
import {
  ResponsiveContainer, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip,
  AreaChart, Area, ReferenceLine,
} from "recharts";
import { IS_DEMO } from "@/demo/config";
import { analyzeWithAI, PredictRequest, AIInsight } from "@/lib/ai-engine";
import { supabase } from "@/integrations/supabase/client";
import {
  SlidersHorizontal, Brain, Cpu, Activity,
  Zap, Thermometer, Gauge, RotateCw,
  TrendingDown, AlertTriangle, CheckCircle2,
  ChevronRight, RefreshCw,
} from "lucide-react";

// ── Types ────────────────────────────────────────────────────────────
type Machine = { id: string; name: string; type: string; status: string; health_score: number };

// ── Helper ───────────────────────────────────────────────────────────
const safeN = (v: unknown, fb = 0): number => {
  const n = Number(v);
  return isFinite(n) && !isNaN(n) ? n : fb;
};

const severityGradient = (s: string) =>
  s === "critical" ? "from-status-critical/10 to-transparent border-status-critical/20" :
  s === "warning"  ? "from-status-warning/10 to-transparent border-status-warning/20"   :
  "from-primary/5 to-transparent border-primary/10";

// ── Component ────────────────────────────────────────────────────────
const Simulator = () => {
  // Machine state
  const [machines, setMachines]           = useState<Machine[]>([]);
  const [selectedMachineId, setSelectedMachineId] = useState<string>("");

  // Slider state
  const [rpm,  setRpm]  = useState([1500]);
  const [temp, setTemp] = useState([60]);
  const [load, setLoad] = useState([50]);

  // AI result state
  const [insight,    setInsight]    = useState<AIInsight | null>(null);
  const [loading,    setLoading]    = useState(false);
  const [lastCalled, setLastCalled] = useState<Date | null>(null);

  // History untuk trend chart
  const [history, setHistory] = useState<{
    rpm: number; temp: number; load: number;
    health: number; rul: number; severity: string;
  }[]>([]);

  // Debounce ref
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Load machines ─────────────────────────────────────────────────
  useEffect(() => {
    const load = async () => {
      const { data } = await supabase
        .from("machines")
        .select("id,name,type,status,health_score")
        .eq("is_active", true)
        .order("name");
      const mData = (data ?? []) as Machine[];
      setMachines(mData);
      if (mData.length > 0) setSelectedMachineId(mData[0].id);
    };
    load();
  }, []);

  // ── Call FastAPI /predict ─────────────────────────────────────────
  const runSimulation = useCallback(async (
    machineId: string,
    rpmVal: number,
    tempVal: number,
    loadVal: number,
  ) => {
    if (!machineId) return;
    setLoading(true);

    const vibration = +(1 + (loadVal / 100) * 5 + Math.abs(rpmVal - 1500) / 800).toFixed(3);
    const current   = +(8 + (loadVal / 100) * 30).toFixed(2);
    const stress    = loadVal / 100;

    const payload: PredictRequest = {
      cycle:                1,
      op1:                  +(stress * 5).toFixed(2),
      op2:                  +(stress * 3).toFixed(2),
      op3:                  +(loadVal).toFixed(2),
      inlet_temp:           +(tempVal - 5).toFixed(2),
      outlet_temp:          +(tempVal + 5).toFixed(2),
      bearing_temp:         +(tempVal + 10).toFixed(2),
      fluid_pressure:       +(100 + stress * 40).toFixed(2),
      pump_speed:           rpmVal,
      vibration_axial:      vibration,
      vibration_radial:     +(vibration * 0.9).toFixed(3),
      motor_current:        current,
      motor_voltage:        220,
      flow_rate:            +(60 - stress * 15).toFixed(2),
      coolant_temp:         +(35 + stress * 15).toFixed(2),
      coolant_pressure:     +(35 + stress * 10).toFixed(2),
      oil_level:            +(100 - stress * 30).toFixed(2),
      oil_pressure:         +(45 + stress * 10).toFixed(2),
      ambient_temp:         32,
      ambient_humidity:     65,
      acoustic_noise:       +(70 + stress * 20).toFixed(2),
      shaft_alignment:      +(stress * 0.05).toFixed(3),
      torque:               +(100 + loadVal * 1.2).toFixed(2),
      power_consumption:    +(current * 220 / 1000).toFixed(3),
      seal_pressure:        +(25 + stress * 10).toFixed(2),
      bearing_temp_mean:    +(tempVal + 10).toFixed(2),
      bearing_temp_std:     +(1 + stress * 2).toFixed(2),
      bearing_temp_norm:    +((tempVal + 10) / 120).toFixed(4),
      bearing_temp_diff:    +(stress * 2).toFixed(2),
      vibration_axial_mean: vibration,
      vibration_axial_std:  +(0.1 + stress * 0.4).toFixed(3),
      vibration_axial_norm: +(vibration / 6).toFixed(4),
      vibration_axial_diff: +(stress * 0.2).toFixed(3),
      motor_current_mean:   current,
      motor_current_std:    +(0.5 + stress * 2).toFixed(2),
      motor_current_norm:   +(current / 50).toFixed(4),
      motor_current_diff:   +(stress * 1).toFixed(2),
      fluid_pressure_mean:  +(100 + stress * 40).toFixed(2),
      fluid_pressure_norm:  +(0.6 + stress * 0.4).toFixed(4),
      pump_speed_mean:      rpmVal,
      pump_speed_norm:      +(rpmVal / 3000).toFixed(4),
      flow_rate_mean:       +(60 - stress * 15).toFixed(2),
      flow_rate_norm:       +((60 - stress * 15) / 60).toFixed(4),
    };

    // analyzeWithAI(sensorData, machineId) — sesuai signature baru
    const result = await analyzeWithAI(payload, machineId);
    setInsight(result);
    setLastCalled(new Date());

    if (result) {
      setHistory((prev) => [
        ...prev.slice(-29),
        { rpm: rpmVal, temp: tempVal, load: loadVal, health: safeN(result.healthScore), rul: safeN(result.rulHours), severity: result.severity },
      ]);
    }

    setLoading(false);
  }, []);

  // Debounced trigger on slider change
  useEffect(() => {
    if (!selectedMachineId) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      runSimulation(selectedMachineId, rpm[0], temp[0], load[0]);
    }, 400);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [rpm, temp, load, selectedMachineId, runSimulation]);

  // ── Display values ────────────────────────────────────────────────
  const display: AIInsight = insight ?? {
    severity:       "info",
    healthScore:    0,
    rulHours:       0,
    recommendation: "Geser slider untuk mulai simulasi.",
    description:    "Menunggu input parameter…",
    rootCause:      "—",
    riskLevel:      "low",
  };

  const selectedMachine = machines.find((m) => m.id === selectedMachineId);

  // RUL decay projection (30 steps)
  const rulTrend = useMemo(() => {
    const arr: { step: number; rul: number; safe: boolean }[] = [];
    let rul   = safeN(display.rulHours, 0);
    const decay = display.severity === "critical" ? 0.90 : display.severity === "warning" ? 0.96 : 0.998;
    const warn  = rul * 0.5;
    for (let i = 0; i < 30; i++) {
      arr.push({ step: i, rul: Math.round(rul), safe: rul > warn });
      rul *= decay;
    }
    return arr;
  }, [display.rulHours, display.severity]);

  // Health history chart
  const healthTrend = history.map((h, i) => ({
    i,
    health: h.health,
    rul:    h.rul,
  }));

  // Stress indicator (0–100)
  const stressLevel = Math.round(
    (load[0] / 100) * 50 +
    (Math.abs(rpm[0] - 1500) / 1500) * 30 +
    (Math.max(0, temp[0] - 60) / 60) * 20
  );

  return (
    <div className="space-y-6 max-w-[1480px] mx-auto">

      {/* ── Header ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-display font-bold flex items-center gap-2">
            <SlidersHorizontal className="h-6 w-6 text-primary" />
            Wear Simulator
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            {IS_DEMO
              ? "Change the operating conditions and see how they affect the remaining useful life. Predictions here are simulated."
              : "Simulasikan kondisi operasi dan prediksi dampaknya terhadap RUL via FastAPI AI model."}
          </p>
        </div>

        {/* Machine selector */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-sm">
            <Cpu className="h-4 w-4 text-muted-foreground" />
            <select
              value={selectedMachineId}
              onChange={(e) => setSelectedMachineId(e.target.value)}
              className="bg-muted/40 border border-border rounded-md px-3 py-1.5 text-sm focus:ring-1 focus:ring-primary outline-none min-w-[200px]"
            >
              {machines.length === 0 && <option value="">Loading machines…</option>}
              {machines.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </div>
          {selectedMachine && <StatusBadge status={selectedMachine.status} />}
        </div>
      </div>

      {/* ── Main Grid ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">

        {/* ── Left: Sliders + Stats ── */}
        <div className="lg:col-span-4 space-y-4">
          <Card className="p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-primary" />
                Parameter Input
              </h3>
              {loading && (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  Analyzing…
                </span>
              )}
            </div>

            <SliderRow
              label="RPM"
              icon={<RotateCw className="h-3.5 w-3.5 text-primary" />}
              value={rpm}
              onChange={setRpm}
              min={500} max={3000} step={50} unit="rpm"
              warnAbove={2500} dangerAbove={2800}
            />
            <SliderRow
              label="Temperature"
              icon={<Thermometer className="h-3.5 w-3.5 text-status-critical" />}
              value={temp}
              onChange={setTemp}
              min={20} max={120} step={1} unit="°C"
              warnAbove={75} dangerAbove={90}
            />
            <SliderRow
              label="Load"
              icon={<Gauge className="h-3.5 w-3.5 text-status-warning" />}
              value={load}
              onChange={setLoad}
              min={0} max={100} step={1} unit="%"
              warnAbove={70} dangerAbove={85}
            />

            {/* Stress meter */}
            <div className="pt-2 border-t">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-muted-foreground flex items-center gap-1">
                  <Activity className="h-3 w-3" />Composite Stress Level
                </span>
                <span className={`font-semibold tabular-nums ${
                  stressLevel >= 70 ? "text-status-critical" :
                  stressLevel >= 40 ? "text-status-warning" :
                  "text-status-healthy"
                }`}>{stressLevel}%</span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    stressLevel >= 70 ? "bg-status-critical" :
                    stressLevel >= 40 ? "bg-status-warning" :
                    "bg-status-healthy"
                  }`}
                  style={{ width: `${Math.min(100, stressLevel)}%` }}
                />
              </div>
            </div>
          </Card>

          {/* Result KPI Cards */}
          <div className={`rounded-xl border bg-gradient-to-br p-4 ${severityGradient(display.severity)}`}>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Brain className="h-4 w-4 text-primary" />
                <span className="text-sm font-semibold">AI Prediction Result</span>
              </div>
              <StatusBadge status={display.severity} />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <StatCard
                label="Health Score"
                value={`${safeN(display.healthScore)}%`}
                icon={<Activity className="h-3.5 w-3.5" />}
                color={
                  safeN(display.healthScore) >= 75 ? "text-status-healthy" :
                  safeN(display.healthScore) >= 50 ? "text-status-warning" :
                  "text-status-critical"
                }
              />
              <StatCard
                label="RUL"
                value={`${safeN(display.rulHours)} cyc`}
                icon={<TrendingDown className="h-3.5 w-3.5" />}
                color={
                  safeN(display.rulHours) > 80  ? "text-status-healthy" :
                  safeN(display.rulHours) > 30  ? "text-status-warning" :
                  "text-status-critical"
                }
              />
              <StatCard
                label="Risk"
                value={display.riskLevel.toUpperCase()}
                icon={<AlertTriangle className="h-3.5 w-3.5" />}
                color={
                  display.riskLevel === "high"   ? "text-status-critical" :
                  display.riskLevel === "medium" ? "text-status-warning"  :
                  "text-status-healthy"
                }
              />
            </div>

            {lastCalled && (
              <p className="text-[10px] text-muted-foreground mt-3">
                Last updated: {lastCalled.toLocaleTimeString()}
              </p>
            )}
          </div>

          {/* Recommendation */}
          <Card className="p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Zap className="h-4 w-4 text-primary" />
              AI Recommendation
            </div>
            <p className="text-sm font-medium">{display.recommendation}</p>
            {display.rootCause !== "—" && display.rootCause !== "Tidak ada anomali." && (
              <p className="text-xs text-muted-foreground flex items-start gap-1.5 mt-1">
                <ChevronRight className="h-3 w-3 mt-0.5 shrink-0" />
                Root cause: {display.rootCause}
              </p>
            )}
            <p className="text-xs text-muted-foreground border-t pt-2 mt-1">
              {display.description}
            </p>
          </Card>
        </div>

        {/* ── Right: Charts ── */}
        <div className="lg:col-span-8 space-y-4">

          {/* RUL Decay Projection */}
          <Card className="p-5">
            <div className="flex items-center gap-2 mb-1">
              <div className="h-8 w-8 rounded-lg bg-gradient-primary flex items-center justify-center">
                <Brain className="h-4 w-4 text-primary-foreground" />
              </div>
              <div>
                <h3 className="font-semibold">Predicted RUL Decay</h3>
                <p className="text-xs text-muted-foreground">
                  Projected degradation over next 30 operating cycles under current settings
                </p>
              </div>
            </div>

            <div className="h-56 mt-3">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={rulTrend} margin={{ top: 5, right: 5, left: -20, bottom: 15 }}>
                  <defs>
                    <linearGradient id="rulGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"
                        stopColor={
                          display.severity === "critical" ? "hsl(var(--status-critical))" :
                          display.severity === "warning"  ? "#f59e0b" :
                          "hsl(var(--status-healthy))"
                        }
                        stopOpacity={0.4}
                      />
                      <stop offset="95%" stopColor="hsl(var(--background))" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis
                    dataKey="step"
                    tick={{ fontSize: 10 }}
                    stroke="hsl(var(--muted-foreground))"
                    label={{ value: "cycles", position: "insideBottom", offset: -8, fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
                  />
                  <YAxis tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip
                    contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                    formatter={(v: any) => [`${v} cycles`, "RUL"]}
                  />
                  {/* Warning threshold line at 50% of initial RUL */}
                  {safeN(display.rulHours) > 0 && (
                    <ReferenceLine
                      y={Math.round(safeN(display.rulHours) * 0.5)}
                      stroke="hsl(var(--status-warning))"
                      strokeDasharray="4 4"
                      label={{ value: "⚠ Warning threshold", fontSize: 9, fill: "hsl(var(--status-warning))", position: "insideTopRight" }}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="rul"
                    name="RUL"
                    stroke={
                      display.severity === "critical" ? "hsl(var(--status-critical))" :
                      display.severity === "warning"  ? "#f59e0b" :
                      "hsl(var(--status-healthy))"
                    }
                    strokeWidth={2.5}
                    fill="url(#rulGrad)"
                    dot={false}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>

          {/* Session history chart */}
          <Card className="p-5">
            <div className="flex items-center justify-between mb-1">
              <div>
                <h3 className="font-semibold">Simulation Session History</h3>
                <p className="text-xs text-muted-foreground">
                  Health & RUL across your last {history.length} parameter changes
                </p>
              </div>
              {history.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-xs h-7"
                  onClick={() => setHistory([])}
                >
                  Clear
                </Button>
              )}
            </div>

            <div className="h-48 mt-3">
              {history.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-muted-foreground gap-2">
                  <Activity className="h-7 w-7 opacity-20" />
                  <p className="text-sm">Geser slider untuk mulai merekam history simulasi.</p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={healthTrend} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="i" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                    <YAxis tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                    <Tooltip
                      contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }}
                      formatter={(v: any, name: string) => [`${v}${name === "health" ? "%" : " cyc"}`, name === "health" ? "Health" : "RUL"]}
                    />
                    <Line type="monotone" dataKey="health" name="health"
                      stroke="hsl(var(--primary))" strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line type="monotone" dataKey="rul" name="rul"
                      stroke="hsl(var(--status-critical))" strokeWidth={2} dot={false} isAnimationActive={false} strokeDasharray="4 2" />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Legend */}
            {history.length > 0 && (
              <div className="flex gap-4 text-xs mt-2">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <span className="h-2 w-2 rounded-sm bg-primary" />Health %
                </span>
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <span className="h-2 w-2 rounded-sm bg-status-critical" />RUL (cycles)
                </span>
              </div>
            )}
          </Card>

          {/* Quick scenario tips */}
          <div className="grid grid-cols-3 gap-3">
            <ScenarioCard
              label="Normal Operation"
              desc="RPM 1500 · Temp 60°C · Load 50%"
              color="border-status-healthy/30 bg-status-healthy/5"
              icon={<CheckCircle2 className="h-4 w-4 text-status-healthy" />}
              onClick={() => { setRpm([1500]); setTemp([60]); setLoad([50]); }}
            />
            <ScenarioCard
              label="High Load Stress"
              desc="RPM 2200 · Temp 85°C · Load 80%"
              color="border-status-warning/30 bg-status-warning/5"
              icon={<AlertTriangle className="h-4 w-4 text-status-warning" />}
              onClick={() => { setRpm([2200]); setTemp([85]); setLoad([80]); }}
            />
            <ScenarioCard
              label="Critical Overload"
              desc="RPM 2800 · Temp 105°C · Load 95%"
              color="border-status-critical/30 bg-status-critical/5"
              icon={<Zap className="h-4 w-4 text-status-critical" />}
              onClick={() => { setRpm([2800]); setTemp([105]); setLoad([95]); }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

// ── Sub-components ────────────────────────────────────────────────────

const SliderRow = ({
  label, icon, value, onChange, min, max, step, unit, warnAbove, dangerAbove,
}: {
  label: string; icon: React.ReactNode; value: number[]; onChange: (v: number[]) => void;
  min: number; max: number; step: number; unit: string; warnAbove?: number; dangerAbove?: number;
}) => {
  const v = value[0];
  const colorClass =
    dangerAbove && v >= dangerAbove ? "text-status-critical" :
    warnAbove   && v >= warnAbove   ? "text-status-warning"  :
    "text-foreground";

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <Label className="flex items-center gap-1.5 text-sm">
          {icon}{label}
        </Label>
        <span className={`text-sm font-mono font-bold tabular-nums ${colorClass}`}>
          {v} {unit}
        </span>
      </div>
      <Slider value={value} onValueChange={onChange} min={min} max={max} step={step} />
      <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
        <span>{min} {unit}</span>
        <span>{max} {unit}</span>
      </div>
    </div>
  );
};

const StatCard = ({ label, value, icon, color }: {
  label: string; value: string; icon: React.ReactNode; color: string;
}) => (
  <div className="rounded-lg bg-background/60 border border-border/50 p-3 text-center">
    <div className={`flex items-center justify-center gap-1 mb-1 ${color}`}>{icon}</div>
    <div className={`font-display font-bold text-base tabular-nums leading-tight ${color}`}>{value}</div>
    <div className="text-[10px] text-muted-foreground mt-0.5 uppercase tracking-wide">{label}</div>
  </div>
);

const ScenarioCard = ({ label, desc, color, icon, onClick }: {
  label: string; desc: string; color: string; icon: React.ReactNode; onClick: () => void;
}) => (
  <button
    onClick={onClick}
    className={`w-full text-left rounded-xl border p-3 transition-all hover:shadow-md hover:scale-[1.02] ${color}`}
  >
    <div className="flex items-center gap-2 mb-1">
      {icon}
      <span className="text-xs font-semibold">{label}</span>
    </div>
    <p className="text-[11px] text-muted-foreground leading-snug">{desc}</p>
  </button>
);

export default Simulator;