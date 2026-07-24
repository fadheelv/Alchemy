// Sensor + AI simulator. Runs in-browser (singleton) once user is authenticated.
// Flow per tick:
//   1. Generate sensor reading (43 param)
//   2. Insert ke sensor_data → dapat sensor_data_id
//   3. Kirim ke FastAPI /predict → simpan ke predictions → dapat prediction_id
//   4. Kirim ke FastAPI /dashboard-stats → simpan ke dashboard_stats
//   5. Update machines status
//   6. Insert anomalies (dengan prediction_id) + notifications

import { supabase } from "@/integrations/supabase/client";
import {
  analyzeWithAI,
  fetchDashboardStats,
  statusFromHealth,
  Threshold,
  PredictRequest,
} from "./ai-engine";

type Machine = {
  id: string;
  name: string;
  type: string;
  location: string;
  status: string;
  health_score: number;
};

let started = false;
let timer: number | null = null;
const tickState = new Map<string, { stress: number; lastAnomalyAt: number; cycle: number }>();

// ── Helper: safe number ──────────────────────────────────────────────
const safeN = (v: unknown, fb = 0): number => {
  const n = Number(v);
  return isFinite(n) && !isNaN(n) ? n : fb;
};

// ── Fetch machines + global thresholds dari settings ─────────────────
async function fetchMachinesAndThresholds() {
  const [{ data: machines }, { data: settings }] = await Promise.all([
    supabase.from("machines").select("*").eq("is_active", true),
    supabase.from("settings").select("*").is("machine_id", null),
  ]);

  const settingsMap = new Map<string, number>();
  settings?.forEach((s: any) => settingsMap.set(s.key, parseFloat(s.value)));

  const globalThr: Threshold = {
    temperature_max: settingsMap.get("temp_threshold_critical") ?? 85,
    vibration_max:   settingsMap.get("vibration_threshold")     ?? 5,
    current_max:     50,
  };

  const thrMap = new Map<string, Threshold>();
  machines?.forEach((m: any) => thrMap.set(m.id, globalThr));

  return { machines: (machines ?? []) as Machine[], thrMap };
}

// ── Generate 43 sensor parameters ────────────────────────────────────
function generateFullReading(
  m: Machine,
  thr: Threshold,
  stress: number,
  currentCycle: number
): PredictRequest {
  const base    = (max: number, factor: number) =>
    max * factor + (Math.random() - 0.5) * max * 0.05;
  const sFactor = 0.55 + stress * 0.5;

  const temp    = +Math.max(20, base(thr.temperature_max || 100, sFactor)).toFixed(2);
  const vib     = +Math.max(0.1, base(thr.vibration_max  || 5,   sFactor * 0.95)).toFixed(3);
  const curr    = +Math.max(1,   base(thr.current_max    || 50,  sFactor * 0.9)).toFixed(2);
  const pumpSpd = m.type === "Compressor"
    ? 2900 + (Math.random() - 0.5) * 100
    : 1450 + (Math.random() - 0.5) * 80;

  return {
    cycle:                currentCycle,
    op1:                  +(Math.random() * 5).toFixed(2),
    op2:                  +(Math.random() * 5).toFixed(2),
    op3:                  +(Math.random() * 100).toFixed(2),
    inlet_temp:           +(temp - 5).toFixed(2),
    outlet_temp:          +(temp + 5).toFixed(2),
    bearing_temp:         +(temp + 2).toFixed(2),
    fluid_pressure:       +(base(100, sFactor)).toFixed(2),
    pump_speed:           +pumpSpd.toFixed(2),
    vibration_axial:      vib,
    vibration_radial:     +(vib * 1.2).toFixed(3),
    motor_current:        curr,
    motor_voltage:        +(220 + (Math.random() - 0.5) * 5).toFixed(2),
    flow_rate:            +(base(50, 1.0 - stress * 0.2)).toFixed(2),
    coolant_temp:         +(temp - 15).toFixed(2),
    coolant_pressure:     +(base(40, sFactor)).toFixed(2),
    oil_level:            +(100 - stress * 20).toFixed(2),
    oil_pressure:         +(base(60, sFactor)).toFixed(2),
    ambient_temp:         +(30 + Math.random() * 5).toFixed(2),
    ambient_humidity:     +(60 + Math.random() * 10).toFixed(2),
    acoustic_noise:       +(base(80, sFactor)).toFixed(2),
    shaft_alignment:      +(stress * 0.1).toFixed(3),
    torque:               +(base(200, sFactor)).toFixed(2),
    power_consumption:    +(curr * 220 / 1000).toFixed(2),
    seal_pressure:        +(base(30, sFactor)).toFixed(2),
    bearing_temp_mean:    temp,
    bearing_temp_std:     +(stress * 2).toFixed(2),
    bearing_temp_norm:    +(temp / 100).toFixed(4),
    bearing_temp_diff:    +(Math.random() * 2).toFixed(2),
    vibration_axial_mean: vib,
    vibration_axial_std:  +(stress * 0.5).toFixed(3),
    vibration_axial_norm: +(vib / 5).toFixed(4),
    vibration_axial_diff: +(Math.random() * 0.1).toFixed(3),
    motor_current_mean:   curr,
    motor_current_std:    +(stress * 2).toFixed(2),
    motor_current_norm:   +(curr / 50).toFixed(4),
    motor_current_diff:   +(Math.random() * 1).toFixed(2),
    fluid_pressure_mean:  +(base(100, sFactor)).toFixed(2),
    fluid_pressure_norm:  1.0,
    pump_speed_mean:      +pumpSpd.toFixed(2),
    pump_speed_norm:      1.0,
    flow_rate_mean:       +(base(50, 1.0 - stress * 0.2)).toFixed(2),
    flow_rate_norm:       1.0,
  };
}

// ── Build deskripsi anomaly yang unik dan informatif ──────────────────
function buildAnomalyDescription(
  insight: { severity: string; healthScore: number; rulHours: number; riskLevel: string },
  topSensors: { sensor: string; impact: number }[],
  machineName: string,
  stress: number
): string {
  const topSensor = topSensors[0]?.sensor ?? "sensor";
  const impact    = safeN(topSensors[0]?.impact, 0).toFixed(1);
  const health    = insight.healthScore;
  const rul       = insight.rulHours;

  const templates = {
    critical: [
      `${machineName}: ${topSensor} melebihi threshold kritis (impact: ${impact}). Health turun ke ${health}%.`,
      `Degradasi kritis terdeteksi di ${machineName} — ${topSensor} menunjukkan deviasi tinggi (${impact}). RUL: ${rul} cycles.`,
      `${machineName} memerlukan perhatian segera. ${topSensor} adalah sensor utama pemicu anomali (impact: ${impact}).`,
    ],
    warning: [
      `${machineName}: Pola abnormal pada ${topSensor} (impact: ${impact}). Health score: ${health}%.`,
      `Peringatan dini di ${machineName} — ${topSensor} bergeser dari baseline (${impact}). RUL tersisa: ${rul} cycles.`,
      `${machineName}: Fluktuasi ${topSensor} terdeteksi (impact: ${impact}). Pantau lebih ketat.`,
    ],
    info: [
      `${machineName}: Variasi minor pada ${topSensor} (impact: ${impact}). Dalam batas normal.`,
      `${machineName}: Statistical pattern shift pada ${topSensor}. Health: ${health}%.`,
    ],
  };

  const pool = templates[insight.severity as keyof typeof templates] ?? templates.info;
  // Pilih template berdasarkan stress level (bukan random) agar konsisten per mesin
  const idx = Math.floor(stress * (pool.length - 1));
  return pool[Math.max(0, Math.min(idx, pool.length - 1))];
}

// ── MAIN TICK ────────────────────────────────────────────────────────
async function tick() {
  const { machines, thrMap } = await fetchMachinesAndThresholds();
  if (machines.length === 0) return;

  const now = Date.now();

  for (const m of machines) {
    const thr = thrMap.get(m.id);
    if (!thr) continue;

    // Init tickState
    let st = tickState.get(m.id);
    if (!st) {
      const initStress = m.status === "critical" ? 0.95 : m.status === "warning" ? 0.75 : 0.45;
      st = { stress: initStress, lastAnomalyAt: 0, cycle: 0 };
      tickState.set(m.id, st);
    }
    st.cycle += 1;

    // Random walk stress dengan mean reversion
    const meanRevert =
      (m.status === "critical" ? 0.92 : m.status === "warning" ? 0.72 : 0.5) - st.stress;
    st.stress = Math.max(
      0.2,
      Math.min(1.05, st.stress + meanRevert * 0.05 + (Math.random() - 0.5) * 0.05)
    );

    // ── STEP 1: Generate reading ──────────────────────────────────────
    const reading = generateFullReading(m, thr, st.stress, st.cycle);

    // ── STEP 2: Insert sensor_data → dapat sensor_data_id ─────────────
    const { data: sensorRow, error: sensorErr } = await supabase
      .from("sensor_data")
      .insert({ machine_id: m.id, source: "simulator", ...reading })
      .select("id")
      .single();

    if (sensorErr) {
      console.warn(`[${m.name}] Gagal insert sensor_data:`, sensorErr.message);
    }

    const sensorDataId: string | undefined = sensorRow?.id;

    // ── STEP 3: FastAPI /predict → simpan ke predictions → dapat insight + prediction_id ──
    // analyzeWithAI menyimpan ke tabel predictions dan return insight untuk UI
    // Kita perlu prediction_id — ambil dari query setelah insert
    const insight = await analyzeWithAI(reading, m.id, sensorDataId);
    if (!insight) continue;

    // Ambil prediction_id terbaru untuk mesin ini (baru saja di-insert oleh analyzeWithAI)
    const { data: latestPred } = await supabase
      .from("predictions")
      .select("id,top_contributing_sensors,rule_alerts")
      .eq("machine_id", m.id)
      .order("predicted_at", { ascending: false })
      .limit(1)
      .single();

    const predictionId: string | undefined   = latestPred?.id;
    const topSensors: { sensor: string; impact: number }[] =
      Array.isArray(latestPred?.top_contributing_sensors)
        ? latestPred.top_contributing_sensors
        : [];

    // ── STEP 4: FastAPI /dashboard-stats → simpan ke dashboard_stats ──
    const availability = +(0.85 + (insight.healthScore / 100) * 0.13).toFixed(3);
    const performance  = +(0.82 + (insight.healthScore / 100) * 0.15).toFixed(3);
    const quality      = +(0.92 + (insight.healthScore / 100) * 0.07).toFixed(3);

    await fetchDashboardStats(
      {
        availability,
        performance,
        quality,
        cycle:       st.cycle,
        rul_history: [safeN(insight.rulHours, 0)],
      },
      m.id
    );

    // ── STEP 5: Update machine status ─────────────────────────────────
    const newStatus = statusFromHealth(insight.healthScore);
    if (newStatus !== m.status || Math.abs(safeN(insight.healthScore) - safeN(m.health_score, 100)) >= 3) {
      await supabase
        .from("machines")
        .update({
          status:       newStatus,
          health_score: safeN(insight.healthScore, 100),
          updated_at:   new Date().toISOString(),
        })
        .eq("id", m.id);
    }

    // ── STEP 6: Insert anomaly + notification (throttle 45s per mesin) ──
    if (insight.severity !== "info" && now - st.lastAnomalyAt > 45_000) {
      st.lastAnomalyAt = now;

      // Buat deskripsi anomaly yang unik dan informatif per mesin
      const uniqueDescription = buildAnomalyDescription(
        insight,
        topSensors,
        m.name,
        st.stress
      );

      // Root cause dari top sensor
      const topSensorName = topSensors[0]?.sensor ?? null;

      // Insert anomaly dengan prediction_id yang sudah ada
      const { data: anomalyRow, error: anomalyErr } = await supabase
        .from("anomalies")
        .insert({
          machine_id:      m.id,
          prediction_id:   predictionId ?? null,   // ← FIX: prediction_id sekarang terisi
          anomaly_type:    "statistical",
          description:     uniqueDescription,       // ← FIX: deskripsi unik per mesin
          severity:        insight.severity,
          sensor_name:     topSensorName,
          sensor_value:    topSensors[0] ? safeN(topSensors[0].impact) : null,
        })
        .select("id")
        .single();

      if (anomalyErr) {
        console.warn(`[${m.name}] Gagal insert anomaly:`, anomalyErr.message);
      }

      // Insert notification dengan link ke anomaly
      await supabase.from("notifications").insert({
        machine_id:   m.id,
        anomaly_id:   anomalyRow?.id ?? null,
        prediction_id: predictionId ?? null,
        channel:      "in_app",
        subject:      `${insight.severity === "critical" ? "🚨" : "⚠️"} ${m.name}: ${insight.severity.toUpperCase()}`,
        message:      uniqueDescription,
        trigger_type: insight.severity === "critical" ? "rul_threshold" : "anomaly",
        is_sent:      true,
        sent_at:      new Date().toISOString(),
      });
    }
  }
}

// ── Export start / stop ──────────────────────────────────────────────
export function startSimulator(intervalMs = 5000) {
  if (started) return;
  started = true;
  void tick();
  timer = window.setInterval(() => void tick(), intervalMs) as unknown as number;
}

export function stopSimulator() {
  if (timer) window.clearInterval(timer);
  timer   = null;
  started = false;
}