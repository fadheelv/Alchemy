/**
 * Stand-in for the FastAPI model server in the public demo build.
 *
 * It answers the same two endpoints with the same response shape, but the numbers come
 * from the simple rules below, not from the trained model.
 */
export type Limits = { temperature: number; vibration: number; current: number };

export type Prediction = {
  health: number;
  rul: number;
  risk: number;
  decision: "NORMAL" | "WARNING" | "CRITICAL";
  alerts: string[];
  sensors: { sensor: string; impact: number }[];
};

type Reading = { bearing_temp: number; vibration_axial: number; motor_current: number };

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const round = (n: number, digits = 2) => +n.toFixed(digits);
/** Goes smoothly from 0 to 1 around `at`. */
const step = (x: number, at: number, width: number) => 1 / (1 + Math.exp((at - x) / width));

/** Health falls in two steps as the sensors come closer to their limits. */
export function predict(reading: Reading, limits: Limits): Prediction {
  const sensors = [
    { sensor: "bearing_temp", load: (reading.bearing_temp - 2) / limits.temperature },
    { sensor: "vibration_axial", load: reading.vibration_axial / (limits.vibration * 0.95) },
    { sensor: "motor_current", load: reading.motor_current / (limits.current * 0.9) },
  ].sort((a, b) => b.load - a.load);

  const mean = sensors.reduce((sum, s) => sum + s.load, 0) / sensors.length;
  const load = mean + 0.15 * (sensors[0].load - mean);
  const health = clamp(
    96 - 27 * step(load, 0.86, 0.01) - 29 * step(load, 0.96, 0.01) - 40 * Math.max(0, load - 0.7),
    4,
    99,
  );

  const decision = health < 50 ? "CRITICAL" : health < 75 ? "WARNING" : "NORMAL";
  const messages: Record<string, string> = {
    bearing_temp: `Suhu bearing ${reading.bearing_temp.toFixed(1)} °C mendekati atau melewati batas ${limits.temperature} °C`,
    vibration_axial: `Getaran aksial ${reading.vibration_axial.toFixed(2)} mm/s mendekati atau melewati batas ${limits.vibration} mm/s`,
    motor_current: `Arus motor ${reading.motor_current.toFixed(1)} A mendekati atau melewati batas ${limits.current} A`,
  };
  const alertsShown = decision === "CRITICAL" ? 2 : decision === "WARNING" ? 1 : 0;

  return {
    health: round(health, 1),
    rul: round(0.0172 * health * health, 1),
    risk: round(clamp(1.25 - 1.2 * (health / 100), 0.02, 0.98)),
    decision,
    alerts: sensors.slice(0, alertsShown).map((s) => messages[s.sensor]),
    sensors: sensors.map((s) => ({ sensor: s.sensor, impact: round(s.load) })),
  };
}

export function dashboardStats(input: {
  availability: number;
  performance: number;
  quality: number;
  cycle: number;
  rul_history: number[];
}) {
  const score = round(input.availability * input.performance * input.quality * 100, 1);
  const rul = input.rul_history;
  const mean = rul.reduce((sum, n) => sum + n, 0) / Math.max(1, rul.length);
  return {
    oee_metrics: { score, status: score >= 85 ? "World Class" : score >= 65 ? "Fair" : "Poor" },
    reliability: {
      estimated_mtbf_cycles: Math.round(mean * 1.6),
      next_failure_cycle: Math.round(input.cycle + (rul[0] ?? 0)),
    },
  };
}
