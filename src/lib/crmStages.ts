/** Stage rules for CRM opportunities. */

/** Stages reachable from a board card. Won and Lost are final there; use Edit to correct a mistake. */
export function nextStages(stage: string): string[] {
  if (stage === 'prospect') return ['proposal'];
  if (stage === 'proposal') return ['negotiation'];
  if (stage === 'negotiation') return ['won', 'lost'];
  return [];
}

/** Creating a project may only move an opportunity forward, never past or out of Won or Lost. */
export function stageAfterProjectCreated(projectType: string): { stage: string; onlyFrom: string[] } {
  return projectType === 'proposal'
    ? { stage: 'proposal', onlyFrom: ['prospect'] }
    : { stage: 'negotiation', onlyFrom: ['prospect', 'proposal'] };
}
