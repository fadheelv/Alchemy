/**
 * Invented data for the demo: a small food plant with eight machines and a few hours of
 * history. No row comes from a real factory. Times are relative to the moment it is opened.
 */
import { dashboardStats, predict, type Limits } from "./ai";

// Rows hold whatever columns a table has, so their values stay loose here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
export type DemoState = { signedIn: boolean; displayName: string; tables: Record<string, Row[]> };

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const HISTORY = 40;
const HISTORY_STEP = 5 * MINUTE;

const id = (group: number, n: number) =>
  `${(group * 0x1000000 + n * 0x1357).toString(16).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** [code, name, type, location, stress level, installed on, days since maintenance] */
const MACHINES: [string, string, string, string, number, string, number][] = [
  ["PUMP-01", "Feed Pump 1", "Pump", "Line 1, Wet Mixing", 0.48, "2023-03-14", 12],
  ["PUMP-02", "Feed Pump 2", "Pump", "Line 2, Cleaning", 0.72, "2021-08-02", 41],
  ["MIX-01", "Ribbon Mixer 1", "Mixer", "Line 1, Blending", 0.45, "2023-01-20", 6],
  ["MIX-02", "Ribbon Mixer 2", "Mixer", "Line 3, Powder", 0.93, "2020-10-11", 77],
  ["DRY-01", "Spray Dryer 1", "Spray Dryer", "Tower 1", 0.5, "2022-09-05", 19],
  ["DRY-02", "Spray Dryer 2", "Spray Dryer", "Tower 2", 0.71, "2021-05-17", 46],
  ["COMP-01", "Air Compressor 1", "Compressor", "Utility Room A", 0.44, "2024-02-08", 9],
  ["COMP-02", "Air Compressor 2", "Compressor", "Utility Room B", 0.52, "2022-06-30", 27],
];

const SETTINGS: [string, string, string][] = [
  ["temp_threshold_warning", "75", "Suhu bearing yang memicu peringatan awal"],
  ["temp_threshold_critical", "85", "Suhu bearing yang memicu alert kritis"],
  ["vibration_threshold", "5", "Batas getaran aksial maksimum"],
  ["rul_threshold_warning", "80", "RUL yang memicu peringatan"],
  ["rul_threshold_critical", "30", "RUL yang memicu alert kritis"],
  ["risk_threshold_warning", "0.5", "Skor risiko yang memicu warning"],
  ["risk_threshold_critical", "0.8", "Skor risiko yang memicu alert kritis"],
];

export function limitsFrom(settings: Row[]): Limits {
  const value = (key: string, fallback: number) => {
    const n = parseFloat(settings.find((s) => s.key === key && s.machine_id == null)?.value);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return {
    temperature: value("temp_threshold_critical", 85),
    vibration: value("vibration_threshold", 5),
    current: 50,
  };
}

export function createSeed(now = Date.now()): DemoState {
  const at = (ago: number) => new Date(now - ago).toISOString();
  const settings = SETTINGS.map(([key, value, description], i) => ({
    id: id(0x51, i + 1),
    machine_id: null,
    key,
    value,
    description,
    updated_at: at(30 * DAY),
  }));
  const limits = limitsFrom(settings);

  const machines: Row[] = [];
  const sensor_data: Row[] = [];
  const predictions: Row[] = [];
  const dashboard_stats: Row[] = [];

  MACHINES.forEach(([machine_code, name, type, location, stress, installed_at, days], m) => {
    const machine_id = id(0xa1, m + 1);
    let health = 100;
    for (let t = 0; t < HISTORY; t++) {
      const n = m * HISTORY + t + 1;
      const recorded_at = at((HISTORY - t) * HISTORY_STEP);
      // Two slow waves and a little noise look like a sensor and stay close to the stress level.
      const wave = Math.sin((t + m * 7) / 4) * 0.02 + Math.sin((t + m * 3) / 1.7) * 0.012;
      const factor = 0.55 + (stress + wave) * 0.5;
      const noise = () => (Math.random() - 0.5) * 0.03;
      const temp = +(limits.temperature * (factor + noise())).toFixed(2);
      const reading = {
        inlet_temp: +(temp - 5).toFixed(2),
        outlet_temp: +(temp + 5).toFixed(2),
        bearing_temp: +(temp + 2).toFixed(2),
        vibration_axial: +(limits.vibration * (factor * 0.95 + noise())).toFixed(3),
        motor_current: +(limits.current * (factor * 0.9 + noise())).toFixed(2),
      };
      sensor_data.push({
        id: id(0x5e, n),
        machine_id,
        source: "simulator",
        cycle: t + 1,
        ...reading,
        vibration_radial: +(reading.vibration_axial * 1.2).toFixed(3),
        recorded_at,
      });
      const ai = predict(reading, limits);
      health = Math.round(ai.health);
      predictions.push({
        id: id(0x9d, n),
        machine_id,
        sensor_data_id: id(0x5e, n),
        rul_estimate: ai.rul,
        health_percentage: ai.health,
        risk_level: ai.risk,
        decision: ai.decision,
        rule_alerts: ai.alerts,
        top_contributing_sensors: ai.sensors,
        predicted_at: recorded_at,
      });
      const rates = {
        availability: +(0.85 + (health / 100) * 0.13).toFixed(3),
        performance: +(0.82 + (health / 100) * 0.15).toFixed(3),
        quality: +(0.92 + (health / 100) * 0.07).toFixed(3),
      };
      const stats = dashboardStats({ ...rates, cycle: t + 1, rul_history: [ai.rul] });
      dashboard_stats.push({
        id: id(0xd5, n),
        machine_id,
        ...rates,
        cycle: t + 1,
        rul_history: [ai.rul],
        oee_score: stats.oee_metrics.score,
        oee_status: stats.oee_metrics.status,
        ...stats.reliability,
        recorded_at,
      });
    }
    machines.push({
      id: machine_id,
      machine_code,
      name,
      type,
      location,
      manufacturer: null,
      status: health >= 75 ? "healthy" : health >= 50 ? "warning" : "critical",
      health_score: health,
      is_active: true,
      is_deleted: false,
      installed_at,
      last_maintenance_at: at(days * DAY),
      created_at: at(300 * DAY + m * MINUTE),
      updated_at: at(HISTORY_STEP),
    });
  });

  const byTime = (column: string) => (a: Row, b: Row) => (a[column] < b[column] ? -1 : 1);
  sensor_data.sort(byTime("recorded_at"));
  predictions.sort(byTime("predicted_at"));
  dashboard_stats.sort(byTime("recorded_at"));

  /** The prediction of machine `m` that was made about `minutes` ago. */
  const predictionOf = (m: number, minutes: number) =>
    id(0x9d, m * HISTORY + Math.max(1, HISTORY - Math.floor(minutes / 5)));

  /** [machine, severity, sensor, value, minutes ago, resolved, description] */
  const events: [number, string, string, number, number, boolean, string][] = [
    [3, "critical", "vibration_axial", 1.03, 14, false, "Ribbon Mixer 2: getaran aksial melewati batas kritis dan terus naik."],
    [1, "warning", "bearing_temp", 0.92, 38, false, "Feed Pump 2: suhu bearing bergeser dari pola normal."],
    [5, "warning", "motor_current", 0.91, 65, false, "Spray Dryer 2: arus motor naik turun lebih sering dari biasanya."],
    [3, "warning", "vibration_axial", 0.95, 120, true, "Ribbon Mixer 2: getaran aksial mulai naik."],
    [7, "info", "bearing_temp", 0.82, 170, true, "Air Compressor 2: variasi kecil pada suhu bearing, masih dalam batas normal."],
  ];
  const anomalies = events.map(([m, severity, sensor, value, minutes, resolved, description], i) => ({
    id: id(0xab, i + 1),
    machine_id: id(0xa1, m + 1),
    prediction_id: predictionOf(m, minutes),
    anomaly_type: "statistical",
    description,
    severity,
    sensor_name: sensor,
    sensor_value: value,
    threshold_value: 1,
    is_resolved: resolved,
    resolved_at: resolved ? at((minutes - 30) * MINUTE) : null,
    detected_at: at(minutes * MINUTE),
  }));
  const notifications = anomalies.map((a, i) => ({
    id: id(0x4f, i + 1),
    machine_id: a.machine_id,
    anomaly_id: a.id,
    prediction_id: a.prediction_id,
    channel: "in_app",
    recipient: null,
    subject: `${MACHINES[events[i][0]][1]}: ${a.severity.toUpperCase()}`,
    message: a.description,
    trigger_type: a.severity === "critical" ? "rul_threshold" : "anomaly",
    severity: a.severity,
    is_sent: true,
    is_read: i > 2,
    sent_at: a.detected_at,
    created_at: a.detected_at,
  }));

  /** [machine, anomaly, technician, type, status, hours ago, description] */
  const jobs: [number, number | null, string, string, string, number, string][] = [
    [3, 0, "Raka Contoh", "corrective", "in_progress", 0.2, "Cek kelurusan poros dan kencangkan dudukan mixer."],
    [1, 1, "Sekar Contoh", "predictive", "scheduled", 0.5, "Siapkan bearing pengganti sebelum jadwal cleaning berikutnya."],
    [6, null, "Bima Contoh", "preventive", "scheduled", 20, "Ganti filter udara dan cek tekanan oli."],
    [2, null, "Sekar Contoh", "preventive", "completed", 144, "Pelumasan rutin dan cek sensor getaran."],
    [0, null, "Raka Contoh", "preventive", "completed", 288, "Inspeksi seal dan kalibrasi sensor suhu."],
  ];
  const maintenance_logs = jobs.map(([m, anomaly, technician, type, status, hours, description], i) => ({
    id: id(0x3a, i + 1),
    machine_id: id(0xa1, m + 1),
    anomaly_id: anomaly == null ? null : id(0xab, anomaly + 1),
    technician_name: technician,
    maintenance_type: type,
    damage_type: null,
    description,
    started_at: status === "scheduled" ? null : at(hours * 60 * MINUTE),
    completed_at: status === "completed" ? at((hours - 2) * 60 * MINUTE) : null,
    downtime_hours: status === "completed" ? 2 : null,
    mttr_hours: null,
    mtbf_cycles: null,
    cost: null,
    status,
    created_at: at(hours * 60 * MINUTE),
  }));

  return {
    signedIn: false,
    displayName: "Operator Demo",
    tables: {
      machines,
      sensor_data,
      predictions,
      dashboard_stats,
      anomalies,
      notifications,
      maintenance_logs,
      settings,
    },
  };
}
