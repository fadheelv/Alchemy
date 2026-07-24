import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";

import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/StatusBadge";

import { Search, Cpu, X } from "lucide-react";
import { toast } from "sonner";

import { getMachineStatus } from "@/lib/machine-status";

type Machine = {
  id: string;
  machine_code: string;
  name: string;
  type: string;
  location: string;
  manufacturer: string | null;

  status?: "healthy" | "warning" | "critical" | "offline";
  health_percentage?: number;

  is_active: boolean;
  installed_at: string | null;
  created_at?: string;
};

const Machines = () => {
  const navigate = useNavigate();

  const [machines, setMachines] = useState<Machine[]>([]);
  const [loading, setLoading] = useState(true);

  const [filter, setFilter] = useState<
    "all" | "healthy" | "warning" | "critical" | "offline"
  >("all");

  const [q, setQ] = useState("");

  const [showAddCard, setShowAddCard] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // ==========================================
  // FORM STATE
  // ==========================================
  const [newMachineCode, setNewMachineCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [newManufacturer, setNewManufacturer] = useState("");
  const [newInstalledAt, setNewInstalledAt] = useState("");

  // ==========================================
  // LOAD DATA + REALTIME
  // ==========================================
  useEffect(() => {
  let mounted = true;

  const loadMachines = async () => {
    const { data, error } = await supabase
      .from("machine_latest_status")
      .select("*")
      .eq("is_deleted", false)
      .order("created_at", { ascending: false });

    if (error) {
      console.error(error);
      return;
    }

    if (!mounted) return;

    const mapped: Machine[] = (data ?? []).map((m: any) => ({
      id: m.id ?? m.machine_id,

      machine_code: m.machine_code,

      name: m.name ?? m.machine_name,

      type: m.type,

      location: m.location,

      manufacturer: m.manufacturer,

      health_percentage: Number(
        m.health_percentage ?? 0
      ),

      status: m.status,

      is_active: m.is_active,

      installed_at: m.installed_at,
    }));

    setMachines(mapped);
    setLoading(false);
  };

  // first load
  loadMachines();

  // AUTO REFRESH
  const interval = setInterval(() => {
    loadMachines();
  }, 2000);

  return () => {
    mounted = false;
    clearInterval(interval);
  };
}, []);

  // ==========================================
  // RESET FORM
  // ==========================================
  const resetForm = () => {
    setNewMachineCode("");
    setNewName("");
    setNewType("");
    setNewLocation("");
    setNewManufacturer("");
    setNewInstalledAt("");
  };

  // ==========================================
  // SAVE MACHINE
  // ==========================================
  const handleSaveMachine = async () => {
    if (isSubmitting) return;

    if (
      !newMachineCode.trim() ||
      !newName.trim() ||
      !newType.trim() ||
      !newLocation.trim()
    ) {
      toast.error(
        "Machine Code, Name, Type, dan Location wajib diisi!"
      );
      return;
    }

    // FORMAT VALIDATION
    const codeRegex = /^[A-Z0-9-]+$/;

    if (!codeRegex.test(newMachineCode.trim())) {
      toast.error(
        "Machine code hanya boleh huruf besar, angka, dan tanda -"
      );
      return;
    }

    setIsSubmitting(true);

    const payload = {
      machine_code: newMachineCode.trim().toUpperCase(),
      name: newName.trim(),
      type: newType.trim(),
      location: newLocation.trim(),
      manufacturer: newManufacturer.trim() || null,
      installed_at: newInstalledAt || null,
      is_active: true,
    };

    const { error } = await supabase
  .from("machines")
  .insert(payload)
  .select()
  .single();

    setIsSubmitting(false);

    if (error) {
      console.error(error);

      if (error.code === "23505") {
        toast.error("Machine code sudah digunakan!");
      } else {
        toast.error(error.message);
      }

      return;
    }

    toast.success("Machine berhasil ditambahkan");

    resetForm();
    setShowAddCard(false);
  };

  // ==========================================
  // FILTER
  // ==========================================
  const filtered = machines
    .filter(
      (m) => filter === "all" || m.status === filter
    )
    .filter((m) => {
      const keyword = q.toLowerCase();

      return (
        m.name?.toLowerCase().includes(keyword) ||
        m.machine_code?.toLowerCase().includes(keyword) ||
        m.location?.toLowerCase().includes(keyword)
      );
    });

  return (
    <div className="space-y-6 max-w-[1480px] mx-auto">

      {/* HEADER */}
      <div>
        <h1 className="text-2xl md:text-3xl font-display font-bold">
          Machine Monitoring
        </h1>

        <p className="text-muted-foreground text-sm mt-1">
          All connected assets across the plant.
        </p>
      </div>

      {/* SEARCH + FILTER */}
      <div className="flex flex-col md:flex-row gap-3">

        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />

          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by code, name, or location"
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap gap-2 items-center">

          {(
            [
              "all",
              "healthy",
              "warning",
              "critical",
              "offline",
            ] as const
          ).map((s) => (
            <Button
              key={s}
              size="sm"
              variant={
                filter === s ? "default" : "outline"
              }
              onClick={() => setFilter(s)}
            >
              {s === "all"
                ? "All"
                : s.charAt(0).toUpperCase() + s.slice(1)}
            </Button>
          ))}

          <Button
            size="sm"
            className="bg-green-600 hover:bg-green-700 text-white"
            onClick={() => setShowAddCard(true)}
          >
            + Add Machine
          </Button>
        </div>
      </div>

      {/* ==========================================
          MODAL
      ========================================== */}
      {showAddCard && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">

          <div className="min-h-full flex items-center justify-center py-10">

            <Card
              className="
                w-full
                max-w-2xl
                bg-background
                border
                shadow-2xl
                rounded-2xl
                overflow-hidden
              "
            >

              {/* HEADER */}
              <div className="flex items-center justify-between border-b px-6 py-5">
                <div>
                  <h2 className="text-2xl font-bold">
                    Register Machine
                  </h2>

                  <p className="text-sm text-muted-foreground mt-1">
                    Add a new production asset to monitoring system.
                  </p>
                </div>

                <button
                  onClick={() => setShowAddCard(false)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* BODY */}
              <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">

                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Machine Code *
                  </label>

                  <Input
                    placeholder="e.g. PUMP-01"
                    value={newMachineCode}
                    onChange={(e) =>
                      setNewMachineCode(
                        e.target.value.toUpperCase()
                      )
                    }
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Machine Name *
                  </label>

                  <Input
                    placeholder="e.g. Main Pump"
                    value={newName}
                    onChange={(e) =>
                      setNewName(e.target.value)
                    }
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Machine Type *
                  </label>

                  <Input
                    placeholder="pump / mixer / compressor"
                    value={newType}
                    onChange={(e) =>
                      setNewType(e.target.value)
                    }
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Location *
                  </label>

                  <Input
                    placeholder="Production Floor A"
                    value={newLocation}
                    onChange={(e) =>
                      setNewLocation(e.target.value)
                    }
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Manufacturer
                  </label>

                  <Input
                    placeholder="Siemens"
                    value={newManufacturer}
                    onChange={(e) =>
                      setNewManufacturer(e.target.value)
                    }
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Installed Date
                  </label>

                  <Input
                    type="date"
                    value={newInstalledAt}
                    onChange={(e) =>
                      setNewInstalledAt(e.target.value)
                    }
                  />
                </div>
              </div>

              {/* FOOTER */}
              <div className="border-t px-6 py-5 flex justify-end gap-2">

                <Button
                  variant="outline"
                  onClick={() => setShowAddCard(false)}
                  disabled={isSubmitting}
                >
                  Cancel
                </Button>

                <Button
                  className="bg-green-600 hover:bg-green-700 text-white"
                  onClick={handleSaveMachine}
                  disabled={isSubmitting}
                >
                  {isSubmitting
                    ? "Saving..."
                    : "Save Machine"}
                </Button>

              </div>
            </Card>
          </div>
        </div>
      )}

      {/* MACHINE GRID */}
      {loading ? (
        <Card className="p-10 text-center">
          Loading machines...
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">

          {filtered.map((m) => (
            <Card
              key={m.id}
              className="
                p-5
                hover:shadow-elegant
                transition-all
                duration-200
                cursor-pointer
                group
              "
              onClick={() =>
                navigate(`/machines/${m.id}`)
              }
            >
              <div className="flex items-start justify-between">

                <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                  <Cpu className="h-5 w-5" />
                </div>

                <StatusBadge status={m.status} />
              </div>

              <div className="mt-4">

                <div className="font-mono text-xs text-primary mb-1">
                  {m.machine_code}
                </div>

                <div className="font-semibold text-lg group-hover:text-primary transition-colors">
                  {m.name}
                </div>

                <div className="text-xs text-muted-foreground mt-1">
                  {m.type} • {m.location}
                </div>

                {m.manufacturer && (
                  <div className="text-xs text-muted-foreground mt-1">
                    {m.manufacturer}
                  </div>
                )}
                <div className="mt-3">
  <div className="flex justify-between text-xs mb-1">
    <span className="text-muted-foreground">
      Health
    </span>

    <span className="font-semibold">
      {Math.round(m.health_percentage ?? 0)}%
    </span>
  </div>

  <div className="w-full h-2 rounded-full bg-muted overflow-hidden">
    <div
      className={`
        h-full transition-all
        ${
          (m.health_percentage ?? 0) >= 80
            ? "bg-green-500"
            : (m.health_percentage ?? 0) >= 50
            ? "bg-orange-500"
            : "bg-red-500"
        }
      `}
      style={{
        width: `${m.health_percentage ?? 0}%`,
      }}
    />
  </div>
</div>
              </div>
            </Card>
          ))}

          {filtered.length === 0 && (
            <Card className="p-8 col-span-full text-center text-muted-foreground">
              No machines found.
            </Card>
          )}
        </div>
      )}
    </div>
  );
};

export default Machines;