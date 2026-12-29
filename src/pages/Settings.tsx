import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { BRAND, IS_DEMO } from "@/demo/config";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import {
  Sliders, User, Plug, Thermometer, Activity,
  Zap, Shield, TrendingDown, Info, Save,
  CheckCircle2, AlertTriangle, RefreshCw,
  Database, Cpu, Factory, BarChart3,
} from "lucide-react";

// ── Types (new schema: settings table, key-value) ────────────────────
type SettingRow = {
  id: string;
  machine_id: string | null;   // NULL = global
  key: string;
  value: string;
  description: string | null;
  updated_at: string;
};

// ── Threshold keys yang ada di settings table ────────────────────────
const THRESHOLD_KEYS = [
  {
    key:         "temp_threshold_warning",
    label:       "Suhu Warning",
    unit:        "°C",
    icon:        <Thermometer className="h-4 w-4 text-status-warning" />,
    description: "Suhu bearing mesin yang memicu peringatan awal",
    step:        "1",
    min:         0, max: 200,
    severity:    "warning",
  },
  {
    key:         "temp_threshold_critical",
    label:       "Suhu Critical",
    unit:        "°C",
    icon:        <Thermometer className="h-4 w-4 text-status-critical" />,
    description: "Suhu bearing yang memicu alert kritis — mesin harus segera dihentikan",
    step:        "1",
    min:         0, max: 200,
    severity:    "critical",
  },
  {
    key:         "vibration_threshold",
    label:       "Vibration Threshold",
    unit:        "mm/s",
    icon:        <Activity className="h-4 w-4 text-status-warning" />,
    description: "Batas getaran aksial maksimum sebelum anomali terdeteksi",
    step:        "0.1",
    min:         0, max: 50,
    severity:    "warning",
  },
  {
    key:         "rul_threshold_warning",
    label:       "RUL Warning",
    unit:        "cycles",
    icon:        <TrendingDown className="h-4 w-4 text-status-warning" />,
    description: "Sisa umur mesin (RUL) yang memicu peringatan preventive maintenance",
    step:        "1",
    min:         0, max: 500,
    severity:    "warning",
  },
  {
    key:         "rul_threshold_critical",
    label:       "RUL Critical",
    unit:        "cycles",
    icon:        <TrendingDown className="h-4 w-4 text-status-critical" />,
    description: "RUL yang memicu alert kritis — segera jadwalkan corrective maintenance",
    step:        "1",
    min:         0, max: 500,
    severity:    "critical",
  },
  {
    key:         "risk_threshold_warning",
    label:       "Risk Level Warning",
    unit:        "(0–1)",
    icon:        <Shield className="h-4 w-4 text-status-warning" />,
    description: "Skor risiko dari AI model (0–1) yang memicu warning. Contoh: 0.5 = 50% risiko",
    step:        "0.05",
    min:         0, max: 1,
    severity:    "warning",
  },
  {
    key:         "risk_threshold_critical",
    label:       "Risk Level Critical",
    unit:        "(0–1)",
    icon:        <Shield className="h-4 w-4 text-status-critical" />,
    description: "Skor risiko AI yang memicu alert kritis. Nilai mendekati 1 = hampir pasti failure",
    step:        "0.05",
    min:         0, max: 1,
    severity:    "critical",
  },
] as const;

// ── Helper ───────────────────────────────────────────────────────────
const safeN = (v: unknown, fb = 0) => { const n = Number(v); return isFinite(n) && !isNaN(n) ? n : fb; };

// ── Component ────────────────────────────────────────────────────────
const Settings = () => {
  const { user } = useAuth();

  // Settings state (key → value string)
  const [settingMap, setSettingMap] = useState<Map<string, SettingRow>>(new Map());
  const [editValues, setEditValues] = useState<Record<string, string>>({});
  const [savingKey,  setSavingKey]  = useState<string | null>(null);
  const [loadingSettings, setLoadingSettings] = useState(true);

  // Profile state (dari Supabase Auth user object)
  const [displayName, setDisplayName] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // ── Load settings ────────────────────────────────────────────────
  useEffect(() => {
    const load = async () => {
      setLoadingSettings(true);
      const { data, error } = await supabase
        .from("settings")
        .select("*")
        .is("machine_id", null)   // global settings saja
        .order("key");

      if (error) {
        console.error("Gagal load settings:", error);
      } else {
        const map = new Map<string, SettingRow>();
        (data ?? []).forEach((s: SettingRow) => map.set(s.key, s));
        setSettingMap(map);

        // Init edit values dari DB
        const initEdit: Record<string, string> = {};
        THRESHOLD_KEYS.forEach(({ key }) => {
          initEdit[key] = map.get(key)?.value ?? "";
        });
        setEditValues(initEdit);
      }
      setLoadingSettings(false);
    };

    load();

    // Ambil display name dari user metadata
    if (user) {
      setDisplayName(
        (user.user_metadata?.display_name as string) ??
        (user.user_metadata?.full_name as string) ??
        ""
      );
    }
  }, [user]);

  // ── Save single threshold ────────────────────────────────────────
  const saveThreshold = async (key: string) => {
    const val = editValues[key];
    if (val === "" || val === undefined) return toast.error("Nilai tidak boleh kosong");

    setSavingKey(key);
    const existing = settingMap.get(key);

    if (existing) {
      // Update existing row
      const { error } = await supabase
        .from("settings")
        .update({ value: val, updated_at: new Date().toISOString() })
        .eq("id", existing.id);
      if (error) { toast.error(`Gagal simpan: ${error.message}`); setSavingKey(null); return; }
    } else {
      // Insert new row (kalau belum ada)
      const thr = THRESHOLD_KEYS.find((t) => t.key === key);
      const { error } = await supabase
        .from("settings")
        .insert({
          machine_id:  null,
          key,
          value:       val,
          description: thr?.description ?? null,
        });
      if (error) { toast.error(`Gagal simpan: ${error.message}`); setSavingKey(null); return; }
    }

    // Update local map
    setSettingMap((prev) => {
      const next = new Map(prev);
      const existing = next.get(key);
      if (existing) next.set(key, { ...existing, value: val });
      return next;
    });

    toast.success(`Threshold "${key}" berhasil disimpan!`);
    setSavingKey(null);
  };

  // ── Save all thresholds sekaligus ────────────────────────────────
  const saveAllThresholds = async () => {
    setSavingKey("all");
    const promises = THRESHOLD_KEYS.map(({ key }) => saveThreshold(key));
    await Promise.all(promises);
    setSavingKey(null);
    toast.success("Semua threshold berhasil disimpan!");
  };

  // ── Save profile (update Supabase Auth metadata) ─────────────────
  const saveProfile = async () => {
    if (!user) return;
    setSavingProfile(true);
    const { error } = await supabase.auth.updateUser({
      data: { display_name: displayName },
    });
    setSavingProfile(false);
    if (error) return toast.error(`Gagal update profil: ${error.message}`);
    toast.success("Profil berhasil diperbarui!");
  };

  // ── Render ───────────────────────────────────────────────────────
  return (
    <div className="space-y-6 max-w-[1480px] mx-auto">

      {/* ── Header ── */}
      <div>
        <h1 className="text-2xl md:text-3xl font-display font-bold">Settings</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Konfigurasi threshold alert AI, profil pengguna, dan status integrasi sistem.
        </p>
      </div>

      {/* ── Alert Thresholds ── */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <Sliders className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h3 className="font-semibold">Alert Thresholds</h3>
              <p className="text-xs text-muted-foreground">
                Batas nilai sensor yang memicu notifikasi otomatis dari AI engine
              </p>
            </div>
          </div>
          <Button
            size="sm"
            className="bg-gradient-primary"
            disabled={savingKey === "all" || loadingSettings}
            onClick={saveAllThresholds}
          >
            {savingKey === "all"
              ? <><RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" />Saving…</>
              : <><Save className="h-3.5 w-3.5 mr-1.5" />Save All</>
            }
          </Button>
        </div>

        {/* Info banner */}
        <div className="flex items-start gap-2 bg-blue-500/5 border border-blue-500/20 rounded-lg p-3 mb-5 text-xs text-blue-600 dark:text-blue-400">
          <Info className="h-4 w-4 shrink-0 mt-0.5" />
          <p>
            Nilai threshold ini dipakai oleh <strong>simulator.ts</strong> dan <strong>AI engine</strong>
            untuk menentukan kapan mesin masuk status Warning atau Critical.
            Ubah sesuai kondisi operasional pabrik.
          </p>
        </div>

        {loadingSettings ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {THRESHOLD_KEYS.map((_, i) => (
              <div key={i} className="h-28 rounded-xl bg-muted animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {THRESHOLD_KEYS.map((thr) => {
              const currentVal  = settingMap.get(thr.key)?.value ?? "—";
              const editVal     = editValues[thr.key] ?? "";
              const isDirty     = editVal !== currentVal;
              const isSaving    = savingKey === thr.key;

              return (
                <div
                  key={thr.key}
                  className={`rounded-xl border p-4 transition-all ${
                    thr.severity === "critical"
                      ? "border-status-critical/20 bg-status-critical/[0.03]"
                      : "border-status-warning/20 bg-status-warning/[0.03]"
                  }`}
                >
                  {/* Header */}
                  <div className="flex items-center gap-2 mb-1">
                    {thr.icon}
                    <span className="font-semibold text-sm">{thr.label}</span>
                    <span className={`ml-auto text-[10px] font-medium px-1.5 py-0.5 rounded-full border ${
                      thr.severity === "critical"
                        ? "bg-status-critical/10 text-status-critical border-status-critical/20"
                        : "bg-status-warning/10 text-status-warning border-status-warning/20"
                    }`}>
                      {thr.severity.toUpperCase()}
                    </span>
                  </div>

                  {/* Description */}
                  <p className="text-[11px] text-muted-foreground mb-3 leading-relaxed">
                    {thr.description}
                  </p>

                  {/* Input row */}
                  <div className="flex items-center gap-2">
                    <div className="flex-1">
                      <Label className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 block">
                        Nilai ({thr.unit})
                      </Label>
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          step={thr.step}
                          min={thr.min}
                          max={thr.max}
                          value={editVal}
                          onChange={(e) =>
                            setEditValues((prev) => ({ ...prev, [thr.key]: e.target.value }))
                          }
                          className="h-8 text-sm font-mono tabular-nums"
                        />
                        <span className="text-xs text-muted-foreground whitespace-nowrap">{thr.unit}</span>
                      </div>
                    </div>

                    <Button
                      size="sm"
                      className={`h-8 text-xs mt-5 shrink-0 ${
                        isDirty ? "bg-gradient-primary" : "bg-muted text-muted-foreground"
                      }`}
                      disabled={!isDirty || isSaving}
                      onClick={() => saveThreshold(thr.key)}
                    >
                      {isSaving
                        ? <RefreshCw className="h-3 w-3 animate-spin" />
                        : isDirty
                        ? <><Save className="h-3 w-3 mr-1" />Save</>
                        : <CheckCircle2 className="h-3 w-3" />
                      }
                    </Button>
                  </div>

                  {/* Current saved value */}
                  <p className="text-[10px] text-muted-foreground mt-2">
                    Tersimpan: <span className="font-mono font-medium">{currentVal} {thr.unit}</span>
                    {isDirty && (
                      <span className="text-status-warning ml-2">· ada perubahan belum disimpan</span>
                    )}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* ── Profile ── */}
      <Card className="p-6">
        <div className="flex items-center gap-2 mb-5">
          <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
            <User className="h-4 w-4 text-primary" />
          </div>
          <div>
            <h3 className="font-semibold">Your Profile</h3>
            <p className="text-xs text-muted-foreground">Informasi akun pengguna sistem</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl">
          <div>
            <Label className="text-xs text-muted-foreground uppercase tracking-wider mb-1.5 block">
              Email
            </Label>
            <Input
              value={user?.email ?? ""}
              disabled
              className="bg-muted/40 text-muted-foreground"
            />
            <p className="text-[11px] text-muted-foreground mt-1">Email tidak bisa diubah</p>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground uppercase tracking-wider mb-1.5 block">
              Display Name
            </Label>
            <Input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Muhammad Fahran"
            />
          </div>
        </div>

        <Button
          size="sm"
          className="mt-4 bg-gradient-primary"
          onClick={saveProfile}
          disabled={savingProfile}
        >
          {savingProfile
            ? <><RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" />Saving…</>
            : <><Save className="h-3.5 w-3.5 mr-1.5" />Save Profile</>
          }
        </Button>
      </Card>

      {/* ── Integrations ── */}
      <Card className="p-6">
        <div className="flex items-center gap-2 mb-2">
          <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
            <Plug className="h-4 w-4 text-primary" />
          </div>
          <div>
            <h3 className="font-semibold">System Integrations</h3>
            <p className="text-xs text-muted-foreground">Status koneksi pipeline data industri</p>
          </div>
        </div>

        {/* Penjelasan integrasi */}
        <div className="flex items-start gap-2 bg-blue-500/5 border border-blue-500/20 rounded-lg p-3 mb-5 text-xs text-blue-600 dark:text-blue-400">
          <Info className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p>
              <strong>SCADA</strong> (Supervisory Control and Data Acquisition) — sistem yang mengumpulkan
              data sensor langsung dari mesin fisik secara real-time. Di sistem ini, <strong>simulator.ts</strong> berperan
              sebagai SCADA virtual yang generate dan kirim data sensor ke Supabase setiap 5 detik.
            </p>
            <p>
              <strong>MES</strong> (Manufacturing Execution System) — sistem yang mengatur jadwal produksi,
              kualitas output, dan order pabrik. Data MES bisa diintegrasikan untuk mengetahui kapan mesin
              sedang aktif produksi vs idle.
            </p>
            <p>
              <strong>ERP</strong> (Enterprise Resource Planning) — sistem manajemen bisnis seperti SAP.
              Integrasi ERP memungkinkan sinkronisasi data spare part, anggaran maintenance, dan laporan
              downtime ke sistem pusat perusahaan.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <IntegrationCard
            icon={<Activity className="h-5 w-5" />}
            name="SCADA"
            status="connected"
            desc="Streaming sensor telemetry via simulator"
            detail="Data sensor masuk setiap 5 detik ke tabel sensor_data"
            color="text-status-healthy bg-status-healthy/10 border-status-healthy/20"
          />
          <IntegrationCard
            icon={<Factory className="h-5 w-5" />}
            name="MES"
            status="connected"
            desc="Production orders & quality tracking"
            detail="Terhubung ke dashboard_stats untuk monitoring OEE"
            color="text-status-healthy bg-status-healthy/10 border-status-healthy/20"
          />
          <IntegrationCard
            icon={<BarChart3 className="h-5 w-5" />}
            name="ERP"
            status="warning"
            desc="Spare parts inventory sync"
            detail="Menunggu konfigurasi API key ERP — hubungi IT admin"
            color="text-status-warning bg-status-warning/10 border-status-warning/20"
          />
        </div>
      </Card>

      {/* ── System Info ── */}
      <Card className="p-6">
        <div className="flex items-center gap-2 mb-5">
          <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
            <Database className="h-4 w-4 text-primary" />
          </div>
          <div>
            <h3 className="font-semibold">System Information</h3>
            <p className="text-xs text-muted-foreground">Info teknis sistem {BRAND} Predictive Maintenance</p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            { label: "Backend AI",    value: IS_DEMO ? "Simulated in the browser" : "FastAPI + Uvicorn",    icon: <Zap className="h-4 w-4 text-primary" />              },
            { label: "AI Model",      value: IS_DEMO ? "Simple rules, not the real model" : "XGBoost (RUL)",        icon: <Cpu className="h-4 w-4 text-primary" />              },
            { label: "Database",      value: IS_DEMO ? "Made up data in this tab" : "Supabase (PostgreSQL)", icon: <Database className="h-4 w-4 text-primary" />        },
            { label: "Sensor Update", value: "Every 5s (live)",       icon: <Activity className="h-4 w-4 text-status-healthy" /> },
          ].map((item) => (
            <div key={item.label} className="rounded-lg bg-muted/30 border border-border/50 p-3">
              <div className="flex items-center gap-1.5 mb-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                {item.icon}{item.label}
              </div>
              <p className="text-sm font-semibold">{item.value}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};

// ── IntegrationCard ───────────────────────────────────────────────────
const IntegrationCard = ({ icon, name, status, desc, detail, color }: {
  icon: React.ReactNode; name: string; status: string;
  desc: string; detail: string; color: string;
}) => (
  <div className={`rounded-xl border p-4 ${color}`}>
    <div className="flex items-center justify-between mb-2">
      <div className="flex items-center gap-2">
        {icon}
        <span className="font-display font-bold">{name}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className={`h-2 w-2 rounded-full ${
          status === "connected" ? "bg-status-healthy animate-pulse" : "bg-status-warning"
        }`} />
        <span className="text-[10px] uppercase tracking-wider font-medium">
          {status === "connected" ? "Connected" : "Warning"}
        </span>
      </div>
    </div>
    <p className="text-sm font-medium mb-1">{desc}</p>
    <p className="text-[11px] opacity-80 leading-relaxed">{detail}</p>
    {status === "warning" && (
      <div className="flex items-center gap-1 mt-2 text-[11px]">
        <AlertTriangle className="h-3 w-3 shrink-0" />
        Perlu konfigurasi
      </div>
    )}
    {status === "connected" && (
      <div className="flex items-center gap-1 mt-2 text-[11px]">
        <CheckCircle2 className="h-3 w-3 shrink-0" />
        Beroperasi normal
      </div>
    )}
  </div>
);

export default Settings;