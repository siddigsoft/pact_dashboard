-- ============================================================================
-- ODK Central Field Team Live Sync & Coverage Gap Analysis
-- Creates configuration, synced entity roster, synced submission stream,
-- locality staffing targets, and sync audit run tables with RLS & Realtime.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.odk_sync_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  display_name text NOT NULL,
  base_url text NOT NULL DEFAULT 'https://odk.pactorg.com',
  project_id integer NOT NULL DEFAULT 7,
  form_id text NOT NULL DEFAULT 'PFT_2025_12_09',
  entity_list_name text,
  sync_entities boolean NOT NULL DEFAULT true,
  sync_submissions boolean NOT NULL DEFAULT true,
  auto_sync_enabled boolean NOT NULL DEFAULT true,
  auto_sync_interval_minutes integer NOT NULL DEFAULT 5 CHECK (auto_sync_interval_minutes BETWEEN 1 AND 1440),
  field_mapping jsonb NOT NULL DEFAULT '{}'::jsonb,
  discovered_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_sync_at timestamptz,
  last_sync_status text CHECK (last_sync_status IS NULL OR last_sync_status IN ('success', 'partial', 'error')),
  last_sync_message text,
  last_entity_count integer NOT NULL DEFAULT 0,
  last_submission_count integer NOT NULL DEFAULT 0,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.odk_field_team_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_id uuid NOT NULL REFERENCES public.odk_sync_configs(id) ON DELETE CASCADE,
  entity_uuid text NOT NULL,
  label text,
  full_name text,
  hub_raw text,
  state_raw text,
  locality_raw text,
  hub_id text,
  state_id text,
  locality_id text,
  role text,
  gender text,
  phone text,
  email text,
  employment_status text,
  odk_created_at timestamptz,
  odk_updated_at timestamptz,
  raw_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (config_id, entity_uuid)
);

CREATE TABLE IF NOT EXISTS public.odk_field_team_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_id uuid NOT NULL REFERENCES public.odk_sync_configs(id) ON DELETE CASCADE,
  instance_id text NOT NULL,
  submitter_name text,
  review_state text,
  full_name text,
  hub_raw text,
  state_raw text,
  locality_raw text,
  hub_id text,
  state_id text,
  locality_id text,
  role text,
  gender text,
  phone text,
  email text,
  employment_status text,
  submitted_at timestamptz,
  odk_updated_at timestamptz,
  raw_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (config_id, instance_id)
);

CREATE TABLE IF NOT EXISTS public.odk_field_team_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_id uuid NOT NULL REFERENCES public.odk_sync_configs(id) ON DELETE CASCADE,
  hub_id text NOT NULL,
  state_id text NOT NULL,
  locality_id text NOT NULL,
  target_total integer NOT NULL DEFAULT 0 CHECK (target_total >= 0),
  target_supervisors integer NOT NULL DEFAULT 0 CHECK (target_supervisors >= 0),
  target_coordinators integer NOT NULL DEFAULT 0 CHECK (target_coordinators >= 0),
  target_enumerators integer NOT NULL DEFAULT 0 CHECK (target_enumerators >= 0),
  notes text,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (config_id, state_id, locality_id)
);

CREATE TABLE IF NOT EXISTS public.odk_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_id uuid NOT NULL REFERENCES public.odk_sync_configs(id) ON DELETE CASCADE,
  trigger_type text NOT NULL DEFAULT 'manual' CHECK (trigger_type IN ('manual', 'scheduled', 'test')),
  triggered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL CHECK (status IN ('running', 'success', 'partial', 'error')),
  entities_synced integer NOT NULL DEFAULT 0,
  submissions_synced integer NOT NULL DEFAULT 0,
  duration_ms integer,
  error_message text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

-- Indexes for fast Hub / State / Locality rollups and live feeds
CREATE INDEX IF NOT EXISTS idx_odk_ft_entities_geo
  ON public.odk_field_team_entities (config_id, hub_id, state_id, locality_id);

CREATE INDEX IF NOT EXISTS idx_odk_ft_entities_updated
  ON public.odk_field_team_entities (config_id, odk_updated_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_odk_ft_submissions_geo
  ON public.odk_field_team_submissions (config_id, hub_id, state_id, locality_id);

CREATE INDEX IF NOT EXISTS idx_odk_ft_submissions_date
  ON public.odk_field_team_submissions (config_id, submitted_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_odk_ft_targets_geo
  ON public.odk_field_team_targets (config_id, hub_id, state_id, locality_id);

CREATE INDEX IF NOT EXISTS idx_odk_sync_runs_recent
  ON public.odk_sync_runs (config_id, started_at DESC);

-- Helper function: checks if current authenticated user can manage ODK configs/targets
-- Lowercases role text before stripping non-letters so "Super Admin" -> "superadmin"
CREATE OR REPLACE FUNCTION public.can_manage_odk_field_team()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND regexp_replace(lower(coalesce(p.role, '')), '[^a-z]', '', 'g')
        IN ('superadmin', 'admin', 'ict', 'fom', 'fieldoperationmanager', 'fieldoperationmanagerfom', 'seniormanagement', 'countrydirector')
  )
  OR EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = auth.uid()
      AND regexp_replace(lower(coalesce(ur.role::text, '')), '[^a-z]', '', 'g')
        IN ('superadmin', 'admin', 'ict', 'fom', 'fieldoperationmanager', 'fieldoperationmanagerfom', 'seniormanagement', 'countrydirector')
  );
$$;

-- Enable RLS
ALTER TABLE public.odk_sync_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.odk_field_team_entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.odk_field_team_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.odk_field_team_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.odk_sync_runs ENABLE ROW LEVEL SECURITY;

-- Read policies (authenticated users; Field Ops route/tab permissions gate access in UI)
DROP POLICY IF EXISTS "odk_sync_configs_read" ON public.odk_sync_configs;
CREATE POLICY "odk_sync_configs_read" ON public.odk_sync_configs
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "odk_ft_entities_read" ON public.odk_field_team_entities;
CREATE POLICY "odk_ft_entities_read" ON public.odk_field_team_entities
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "odk_ft_submissions_read" ON public.odk_field_team_submissions;
CREATE POLICY "odk_ft_submissions_read" ON public.odk_field_team_submissions
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "odk_ft_targets_read" ON public.odk_field_team_targets;
CREATE POLICY "odk_ft_targets_read" ON public.odk_field_team_targets
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "odk_sync_runs_read" ON public.odk_sync_runs;
CREATE POLICY "odk_sync_runs_read" ON public.odk_sync_runs
  FOR SELECT TO authenticated USING (true);

-- Write policies for managers/admins on configs & staffing targets
DROP POLICY IF EXISTS "odk_sync_configs_manage" ON public.odk_sync_configs;
CREATE POLICY "odk_sync_configs_manage" ON public.odk_sync_configs
  FOR ALL TO authenticated
  USING (public.can_manage_odk_field_team())
  WITH CHECK (public.can_manage_odk_field_team());

DROP POLICY IF EXISTS "odk_ft_targets_manage" ON public.odk_field_team_targets;
CREATE POLICY "odk_ft_targets_manage" ON public.odk_field_team_targets
  FOR ALL TO authenticated
  USING (public.can_manage_odk_field_team())
  WITH CHECK (public.can_manage_odk_field_team());

-- Enable Supabase Realtime for live UI updates without manual refresh
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.odk_field_team_entities;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.odk_field_team_submissions;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.odk_sync_configs;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Seed default ODK Central configuration for PACT Field Team Personnel Update (2027)
INSERT INTO public.odk_sync_configs (
  slug,
  display_name,
  base_url,
  project_id,
  form_id,
  sync_entities,
  sync_submissions,
  auto_sync_enabled,
  auto_sync_interval_minutes
) VALUES (
  'field_team_2027',
  'PACT Field Team Personnel Update (2027)',
  'https://odk.pactorg.com',
  7,
  'PFT_2025_12_09',
  true,
  true,
  true,
  5
) ON CONFLICT (slug) DO NOTHING;
