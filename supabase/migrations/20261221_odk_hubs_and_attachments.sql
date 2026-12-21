-- ============================================================================
-- ODK Standalone Hub/State/Target Configuration & Public Read-Only Access
-- Stores custom ODK Hubs (name, color, assigned states) and State-level
-- staffing targets directly inside odk_sync_configs so the ODK Dashboard is
-- 100% independent of any other PACT module.
-- ============================================================================

ALTER TABLE public.odk_sync_configs
  ADD COLUMN IF NOT EXISTS hub_config jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS state_targets jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Public read-only access for /odk-report shareable dashboard
-- (Zero ODK credentials are stored in these tables; secrets stay in Edge Functions)
DROP POLICY IF EXISTS "odk_sync_configs_public_read" ON public.odk_sync_configs;
CREATE POLICY "odk_sync_configs_public_read" ON public.odk_sync_configs
  FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "odk_ft_entities_public_read" ON public.odk_field_team_entities;
CREATE POLICY "odk_ft_entities_public_read" ON public.odk_field_team_entities
  FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "odk_ft_submissions_public_read" ON public.odk_field_team_submissions;
CREATE POLICY "odk_ft_submissions_public_read" ON public.odk_field_team_submissions
  FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "odk_ft_targets_public_read" ON public.odk_field_team_targets;
CREATE POLICY "odk_ft_targets_public_read" ON public.odk_field_team_targets
  FOR SELECT TO anon USING (true);
