-- Opportunities saved with the invalid stage 'negotiating' do not appear on the CRM board.
-- Run only if the check returns rows. Review any that should really be 'won' or 'lost'.
update public.crm_opportunities
   set stage = 'negotiation', updated_at = now()
 where stage = 'negotiating'
returning id, title, stage;
