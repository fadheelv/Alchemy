export type MachineStatus =
  | "healthy"
  | "warning"
  | "critical"
  | "offline";

/**
 * Hitung status mesin berdasarkan health percentage
 */
export function getMachineStatus(
  health?: number | null
): MachineStatus {
  if (health === null || health === undefined) {
    return "offline";
  }

  if (health >= 80) {
    return "healthy";
  }

  if (health >= 50) {
    return "warning";
  }

  return "critical";
}

/**
 * Warna progress bar / badge
 */
export function getStatusColor(
  status: MachineStatus
): string {
  switch (status) {
    case "healthy":
      return "bg-status-healthy";

    case "warning":
      return "bg-status-warning";

    case "critical":
      return "bg-status-critical";

    default:
      return "bg-muted";
  }
}

/**
 * Label UI
 */
export function getStatusLabel(
  status: MachineStatus
): string {
  switch (status) {
    case "healthy":
      return "Healthy";

    case "warning":
      return "Warning";

    case "critical":
      return "Critical";

    default:
      return "Offline";
  }
}