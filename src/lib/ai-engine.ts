// AI Engine: Jembatan komunikasi (Client) ke Backend FastAPI
// Flow: Frontend kirim sensor data → FastAPI hitung → Simpan ke Supabase → Web narik dari Supabase

import { supabase } from "@/integrations/supabase/client";
import { IS_DEMO } from "@/demo/config";

const AI_URL = "http://localhost:8000";

/** The public demo has no AI server, so it answers in the browser instead. */
async function callAI(path: string, body: unknown): Promise<Response> {
  const init = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
  if (IS_DEMO) return (await import("@/demo/client")).demoAiFetch(path, init);
  return fetch(`${AI_URL}${path}`, init);
}

// ==========================================
// 1. INTERFACE UNTUK PREDICT
// ==========================================
export interface PredictRequest {
  cycle: number;
  op1: number;
  op2: number;
  op3: number;
  inlet_temp: number;
  outlet_temp: number;
  bearing_temp: number;
  fluid_pressure: number;
  pump_speed: number;
  vibration_axial: number;
  vibration_radial: number;
  motor_current: number;
  motor_voltage: number;
  flow_rate: number;
  coolant_temp: number;
  coolant_pressure: number;
  oil_level: number;
  oil_pressure: number;
  ambient_temp: number;
  ambient_humidity: number;
  acoustic_noise: number;
  shaft_alignment: number;
  torque: number;
  power_consumption: number;
  seal_pressure: number;
  bearing_temp_mean: number;
  bearing_temp_std: number;
  bearing_temp_norm: number;
  bearing_temp_diff: number;
  vibration_axial_mean: number;
  vibration_axial_std: number;
  vibration_axial_norm: number;
  vibration_axial_diff: number;
  motor_current_mean: number;
  motor_current_std: number;
  motor_current_norm: number;
  motor_current_diff: number;
  fluid_pressure_mean: number;
  fluid_pressure_norm: number;
  pump_speed_mean: number;
  pump_speed_norm: number;
  flow_rate_mean: number;
  flow_rate_norm: number;
}

export type Threshold = {
  temperature_max: number;
  vibration_max: number;
  current_max: number;
};

export type Severity = "info" | "warning" | "critical";

export interface AIInsight {
  severity: Severity;
  description: string;
  rootCause: string;
  recommendation: string;
  rulHours: number;
  riskLevel: "low" | "medium" | "high";
  healthScore: number;
}

// ==========================================
// 2. INTERFACE UNTUK DASHBOARD STATS
// ==========================================
export interface StatsInput {
  availability: number;
  performance: number;
  quality: number;
  cycle: number;
  rul_history: number[];
}

export interface DashboardStatsResponse {
  oee_metrics: {
    score: number;
    status: string;
  };
  reliability: {
    estimated_mtbf_cycles: number;
    next_failure_cycle: number;
  };
}

// ==========================================
// HELPER: Sanitize semua nilai numerik
// Ganti NaN/Infinity/undefined/null → fallback (default 0)
// ==========================================
function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (!isFinite(n) || isNaN(n)) return fallback;
  return n;
}

function sanitizePayload<T extends Record<string, unknown>>(obj: T): T {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (Array.isArray(val)) {
      result[key] = val.map((v) => (typeof v === "number" ? safeNum(v) : v));
    } else if (typeof val === "number") {
      result[key] = safeNum(val);
    } else {
      result[key] = val;
    }
  }
  return result as T;
}

// ==========================================
// 3. FUNGSI FETCHER (API CALLS) + SAVE KE SUPABASE
// ==========================================

/**
 * Kirim sensor data ke FastAPI /predict,
 * simpan hasilnya ke tabel `predictions` di Supabase,
 * lalu return AIInsight untuk UI.
 */
export async function analyzeWithAI(
  sensorData: PredictRequest,
  machineId: string,
  sensorDataId?: string
): Promise<AIInsight | null> {
  try {
    // Sanitize payload — pastikan tidak ada NaN/Infinity sebelum dikirim ke FastAPI
    const cleanPayload = sanitizePayload(sensorData as unknown as Record<string, unknown>);

    const response = await callAI("/predict", cleanPayload);

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`API Predict ${response.status}: ${errText}`);
    }

    const aiResult = await response.json();

    // === Ambil nilai dari response FastAPI, sanitize supaya tidak NaN ===
    const health     = safeNum(aiResult.machine_health?.health_percentage, 100);
    const rul        = safeNum(aiResult.machine_health?.rul_estimate, 0);
    const riskRaw    = safeNum(aiResult.machine_health?.risk_level, 0);
    const decision   = aiResult.analysis?.decision ?? "NORMAL";
    const alerts     = Array.isArray(aiResult.analysis?.rule_alerts)
      ? aiResult.analysis.rule_alerts
      : [];
    const topSensors = Array.isArray(aiResult.analysis?.top_contributing_sensors)
      ? aiResult.analysis.top_contributing_sensors
      : [];

    // === Tentukan severity & riskLevel ===
    let severity: Severity = "info";
    let riskLevel: "low" | "medium" | "high" = "low";

    if (decision === "CRITICAL" || decision === "ANOMALY" || health < 50) {
      severity  = "critical";
      riskLevel = "high";
    } else if (decision === "WARNING" || health < 75) {
      severity  = "warning";
      riskLevel = "medium";
    }

    const descriptionText = alerts.length > 0 ? alerts[0] : "Mesin beroperasi normal.";
    const rootCauseText   = topSensors.length > 0
      ? `Anomali dipicu oleh: ${topSensors[0].sensor} (impact: ${safeNum(topSensors[0].impact).toFixed(2)})`
      : "Tidak ada anomali.";

    // === Simpan ke Supabase tabel `predictions` ===
    const { error: predError } = await supabase.from("predictions").insert({
      machine_id:               machineId,
      sensor_data_id:           sensorDataId ?? null,
      rul_estimate:             safeNum(rul),
      health_percentage:        safeNum(health),
      risk_level:               safeNum(riskRaw),
      decision:                 decision,
      rule_alerts:              alerts,
      top_contributing_sensors: topSensors,
    });

    if (predError) {
      console.warn("Gagal simpan ke tabel predictions:", predError.message);
    }

    return {
      severity,
      description:    descriptionText,
      rootCause:      rootCauseText,
      recommendation: severity === "critical"
        ? "Segera jadwalkan maintenance darurat!"
        : "Lanjutkan pemantauan rutin.",
      rulHours:    safeNum(Math.round(rul), 0),
      riskLevel,
      healthScore: safeNum(Math.round(health), 100),
    };

  } catch (error) {
    console.error("Error di analyzeWithAI:", error);
    return null;
  }
}

/**
 * Kirim data OEE ke FastAPI /dashboard-stats,
 * simpan hasilnya ke tabel `dashboard_stats` di Supabase,
 * lalu return DashboardStatsResponse untuk UI.
 */
export async function fetchDashboardStats(
  statsData: StatsInput,
  machineId: string
): Promise<DashboardStatsResponse | null> {
  try {
    // Sanitize: pastikan semua angka valid, rul_history array of clean floats
    const cleanStats: StatsInput = {
      availability: safeNum(statsData.availability, 0),
      performance:  safeNum(statsData.performance, 0),
      quality:      safeNum(statsData.quality, 0),
      cycle:        safeNum(statsData.cycle, 0),
      // Filter NaN dan Infinity dari array, fallback ke [0] kalau kosong
      rul_history: (statsData.rul_history ?? [])
        .map((v) => safeNum(v, 0))
        .filter((v) => isFinite(v)),
    };

    // FastAPI butuh minimal 1 elemen di rul_history
    if (cleanStats.rul_history.length === 0) {
      cleanStats.rul_history = [0];
    }

    const response = await callAI("/dashboard-stats", cleanStats);

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`API Dashboard Stats ${response.status}: ${errText}`);
    }

    const data: DashboardStatsResponse = await response.json();

    // Sanitize response sebelum disimpan ke Supabase
    const oeeScore    = safeNum(data.oee_metrics?.score, 0);
    const mtbfCycles  = safeNum(data.reliability?.estimated_mtbf_cycles, 0);
    const nextFailure = safeNum(data.reliability?.next_failure_cycle, 0);

    // === Simpan ke Supabase tabel `dashboard_stats` ===
    const { error: statsError } = await supabase.from("dashboard_stats").insert({
      machine_id:             machineId,
      availability:           cleanStats.availability,
      performance:            cleanStats.performance,
      quality:                cleanStats.quality,
      cycle:                  cleanStats.cycle,
      rul_history:            cleanStats.rul_history,
      oee_score:              oeeScore,
      oee_status:             data.oee_metrics?.status ?? "Standard",
      estimated_mtbf_cycles:  mtbfCycles,
      next_failure_cycle:     nextFailure,
    });

    if (statsError) {
      console.warn("Gagal simpan ke tabel dashboard_stats:", statsError.message);
    }

    // Return dengan nilai yang sudah aman (tidak NaN)
    return {
      oee_metrics: {
        score:  oeeScore,
        status: data.oee_metrics?.status ?? "Standard",
      },
      reliability: {
        estimated_mtbf_cycles: mtbfCycles,
        next_failure_cycle:    nextFailure,
      },
    };

  } catch (error) {
    console.error("Error di fetchDashboardStats:", error);
    return null;
  }
}

// Helper murni untuk UI
export function statusFromHealth(h: number): "healthy" | "warning" | "critical" {
  const safe = safeNum(h, 100);
  if (safe >= 75) return "healthy";
  if (safe >= 50) return "warning";
  return "critical";
}