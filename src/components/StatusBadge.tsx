import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export const StatusBadge = ({ status, className }: { status: string; className?: string }) => {
  const map: Record<string, { label: string; cls: string }> = {
    healthy: { label: "Healthy", cls: "bg-status-healthy-bg text-status-healthy border-status-healthy/20" },
    warning: { label: "Warning", cls: "bg-status-warning-bg text-status-warning border-status-warning/30" },
    critical: { label: "Critical", cls: "bg-status-critical-bg text-status-critical border-status-critical/30" },
    low: { label: "Low risk", cls: "bg-status-healthy-bg text-status-healthy border-status-healthy/20" },
    medium: { label: "Medium risk", cls: "bg-status-warning-bg text-status-warning border-status-warning/30" },
    high: { label: "High risk", cls: "bg-status-critical-bg text-status-critical border-status-critical/30" },
    info: { label: "Info", cls: "bg-muted text-muted-foreground border-border" },
    pending: { label: "Pending", cls: "bg-muted text-muted-foreground border-border" },
    in_progress: { label: "In progress", cls: "bg-status-warning-bg text-status-warning border-status-warning/30" },
    done: { label: "Done", cls: "bg-status-healthy-bg text-status-healthy border-status-healthy/20" },
  };
  const m = map[status] ?? { label: status, cls: "bg-muted text-muted-foreground" };
  return (
    <Badge variant="outline" className={cn("gap-1.5 font-medium capitalize", m.cls, className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", {
        "bg-status-healthy": ["healthy", "low", "done"].includes(status),
        "bg-status-warning": ["warning", "medium", "in_progress"].includes(status),
        "bg-status-critical": ["critical", "high"].includes(status),
        "bg-muted-foreground": ["info", "pending"].includes(status),
      })} />
      {m.label}
    </Badge>
  );
};
