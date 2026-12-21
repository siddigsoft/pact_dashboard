-- ============================================================================
-- ODK Live Public Dashboard Read-Only Access (/odk-report)
-- Allows public share-link visitors (anon role) to view live ODK dashboard
-- charts, map pins, and coverage gap matrices without a PACT login.
-- Note: ODK credentials are NEVER stored in these tables (they live strictly
-- in Supabase Edge Function Secrets).
-- ============================================================================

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
