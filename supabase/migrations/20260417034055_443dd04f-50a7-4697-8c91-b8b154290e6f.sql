
-- Profiles
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT,
  role TEXT NOT NULL DEFAULT 'operator',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users view own profile" ON public.profiles FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users insert own profile" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = user_id);

-- Machines
CREATE TABLE public.machines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  location TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'healthy',
  health_score INT NOT NULL DEFAULT 100,
  installed_at DATE,
  last_maintenance_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.machines ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Auth view machines" ON public.machines FOR SELECT TO authenticated USING (true);
CREATE POLICY "Auth update machines" ON public.machines FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Auth insert machines" ON public.machines FOR INSERT TO authenticated WITH CHECK (true);

-- Sensor data
CREATE TABLE public.sensor_data (
  id BIGSERIAL PRIMARY KEY,
  machine_id UUID NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE,
  temperature NUMERIC NOT NULL,
  vibration NUMERIC NOT NULL,
  current NUMERIC NOT NULL,
  rpm NUMERIC,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sensor_machine_time ON public.sensor_data(machine_id, recorded_at DESC);
ALTER TABLE public.sensor_data ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Auth view sensor" ON public.sensor_data FOR SELECT TO authenticated USING (true);
CREATE POLICY "Auth insert sensor" ON public.sensor_data FOR INSERT TO authenticated WITH CHECK (true);

-- Anomalies
CREATE TABLE public.anomalies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id UUID NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE,
  severity TEXT NOT NULL,
  description TEXT NOT NULL,
  root_cause TEXT,
  recommendation TEXT,
  resolved BOOLEAN NOT NULL DEFAULT false,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_anom_time ON public.anomalies(detected_at DESC);
ALTER TABLE public.anomalies ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Auth view anom" ON public.anomalies FOR SELECT TO authenticated USING (true);
CREATE POLICY "Auth insert anom" ON public.anomalies FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Auth update anom" ON public.anomalies FOR UPDATE TO authenticated USING (true);

-- Predictions
CREATE TABLE public.predictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id UUID NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE,
  rul_hours NUMERIC NOT NULL,
  risk_level TEXT NOT NULL,
  confidence NUMERIC NOT NULL DEFAULT 0.85,
  predicted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_pred_machine_time ON public.predictions(machine_id, predicted_at DESC);
ALTER TABLE public.predictions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Auth view pred" ON public.predictions FOR SELECT TO authenticated USING (true);
CREATE POLICY "Auth insert pred" ON public.predictions FOR INSERT TO authenticated WITH CHECK (true);

-- Maintenance tasks
CREATE TABLE public.maintenance_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id UUID REFERENCES public.machines(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  technician TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  priority TEXT NOT NULL DEFAULT 'medium',
  due_date TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.maintenance_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Auth view tasks" ON public.maintenance_tasks FOR SELECT TO authenticated USING (true);
CREATE POLICY "Auth insert tasks" ON public.maintenance_tasks FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Auth update tasks" ON public.maintenance_tasks FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Auth delete tasks" ON public.maintenance_tasks FOR DELETE TO authenticated USING (true);

-- Notifications
CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id UUID REFERENCES public.machines(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info',
  read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notif_time ON public.notifications(created_at DESC);
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Auth view notif" ON public.notifications FOR SELECT TO authenticated USING (true);
CREATE POLICY "Auth insert notif" ON public.notifications FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Auth update notif" ON public.notifications FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Auth delete notif" ON public.notifications FOR DELETE TO authenticated USING (true);

-- OEE metrics
CREATE TABLE public.oee_metrics (
  id BIGSERIAL PRIMARY KEY,
  machine_id UUID REFERENCES public.machines(id) ON DELETE CASCADE,
  availability NUMERIC NOT NULL,
  performance NUMERIC NOT NULL,
  quality NUMERIC NOT NULL,
  oee NUMERIC NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.oee_metrics ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Auth view oee" ON public.oee_metrics FOR SELECT TO authenticated USING (true);
CREATE POLICY "Auth insert oee" ON public.oee_metrics FOR INSERT TO authenticated WITH CHECK (true);

-- Alert thresholds
CREATE TABLE public.alert_thresholds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_type TEXT NOT NULL UNIQUE,
  temperature_max NUMERIC NOT NULL,
  vibration_max NUMERIC NOT NULL,
  current_max NUMERIC NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.alert_thresholds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Auth view thresh" ON public.alert_thresholds FOR SELECT TO authenticated USING (true);
CREATE POLICY "Auth update thresh" ON public.alert_thresholds FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Auth insert thresh" ON public.alert_thresholds FOR INSERT TO authenticated WITH CHECK (true);

-- updated_at function + triggers
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

CREATE TRIGGER trg_profiles_upd BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_machines_upd BEFORE UPDATE ON public.machines FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_tasks_upd BEFORE UPDATE ON public.maintenance_tasks FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (user_id, display_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)));
  RETURN NEW;
END; $$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Realtime
ALTER TABLE public.sensor_data REPLICA IDENTITY FULL;
ALTER TABLE public.anomalies REPLICA IDENTITY FULL;
ALTER TABLE public.predictions REPLICA IDENTITY FULL;
ALTER TABLE public.notifications REPLICA IDENTITY FULL;
ALTER TABLE public.machines REPLICA IDENTITY FULL;
ALTER TABLE public.oee_metrics REPLICA IDENTITY FULL;

ALTER PUBLICATION supabase_realtime ADD TABLE public.sensor_data;
ALTER PUBLICATION supabase_realtime ADD TABLE public.anomalies;
ALTER PUBLICATION supabase_realtime ADD TABLE public.predictions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
ALTER PUBLICATION supabase_realtime ADD TABLE public.machines;
ALTER PUBLICATION supabase_realtime ADD TABLE public.oee_metrics;

-- Seed machines
INSERT INTO public.machines (name, type, location, status, health_score, installed_at, last_maintenance_at) VALUES
('PUMP-A01', 'Pump', 'Line 1 - Wet Mixing', 'healthy', 94, '2022-03-15', now() - interval '12 days'),
('PUMP-A02', 'Pump', 'Line 2 - CIP System', 'warning', 72, '2021-07-20', now() - interval '38 days'),
('MIXER-B01', 'Mixer', 'Line 1 - Blending', 'healthy', 88, '2023-01-10', now() - interval '6 days'),
('MIXER-B02', 'Mixer', 'Line 3 - Powder Blend', 'critical', 41, '2020-11-05', now() - interval '74 days'),
('DRYER-C01', 'Spray Dryer', 'Tower 1', 'healthy', 91, '2022-09-01', now() - interval '20 days'),
('DRYER-C02', 'Spray Dryer', 'Tower 2', 'warning', 68, '2021-04-18', now() - interval '45 days'),
('COMP-D01', 'Compressor', 'Utility Room A', 'healthy', 96, '2023-05-22', now() - interval '8 days'),
('COMP-D02', 'Compressor', 'Utility Room B', 'critical', 38, '2019-12-12', now() - interval '90 days');

-- Seed thresholds
INSERT INTO public.alert_thresholds (machine_type, temperature_max, vibration_max, current_max) VALUES
('Pump', 75, 4.5, 28),
('Mixer', 80, 5.0, 35),
('Spray Dryer', 180, 3.5, 60),
('Compressor', 90, 4.0, 45);
