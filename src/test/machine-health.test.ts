import { describe, it, expect } from "vitest";
import { predict } from "@/demo/ai";
import { getMachineStatus } from "@/lib/machine-status";

const limits = { temperature: 85, vibration: 4.5, current: 50 };

/** A reading where every sensor sits at the same share of its limit. */
const readingAt = (load: number) => ({
  bearing_temp: limits.temperature * load,
  vibration_axial: limits.vibration * load,
  motor_current: limits.current * load,
});

describe("getMachineStatus", () => {
  it.each([
    [100, "healthy"],
    [80, "healthy"],
    [79.9, "warning"],
    [50, "warning"],
    [49.9, "critical"],
    [0, "critical"],
  ])("maps health %s to %s", (health, status) => {
    expect(getMachineStatus(health)).toBe(status);
  });

  it("treats a machine without a reading as offline, not critical", () => {
    expect(getMachineStatus(null)).toBe("offline");
    expect(getMachineStatus(undefined)).toBe("offline");
  });
});

describe("predict (demo rules)", () => {
  it("raises no alert when every sensor is well below its limit", () => {
    const result = predict(readingAt(0.4), limits);
    expect(result.decision).toBe("NORMAL");
    expect(result.alerts).toEqual([]);
  });

  it("is critical and explains why when every sensor passes its limit", () => {
    const result = predict(readingAt(1.2), limits);
    expect(result.decision).toBe("CRITICAL");
    expect(result.alerts.length).toBeGreaterThan(0);
  });

  it("never predicts better health as the load goes up", () => {
    const health = [0.3, 0.5, 0.7, 0.8, 0.9, 1, 1.2, 1.5].map((l) => predict(readingAt(l), limits).health);
    expect(health).toEqual([...health].sort((a, b) => b - a));
  });

  it("lists the sensor closest to its limit first", () => {
    const result = predict({ ...readingAt(0.5), vibration_axial: limits.vibration * 1.3 }, limits);
    expect(result.sensors[0].sensor).toBe("vibration_axial");
  });

  it("keeps health between 4 and 99 for extreme readings", () => {
    for (const load of [0, 10]) {
      const { health } = predict(readingAt(load), limits);
      expect(health).toBeGreaterThanOrEqual(4);
      expect(health).toBeLessThanOrEqual(99);
    }
  });
});
