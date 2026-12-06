import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, Download, Printer, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { buildQuestionnaireBlocks, questionnaireHtml, type QuestionnaireSurvey } from './surveyQuestionnaire';
import { loadQuestionnaireQuestions } from './surveyQuestionnaireData';

export function SurveyQuestionnairePreview({ survey, canExport, viewerId }: {
  survey: QuestionnaireSurvey; canExport: boolean; viewerId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const [error, setError] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const query = useQuery({
    queryKey: ['survey-questionnaire', survey.id, viewerId],
    enabled: open && canExport && !!viewerId,
    queryFn: ({ signal }) => loadQuestionnaireQuestions(supabase, survey.id, signal),
    staleTime: 0, retry: false, refetchOnWindowFocus: false,
  });
  const blocks = useMemo(() => buildQuestionnaireBlocks(query.data || []), [query.data]);
  const html = useMemo(() => questionnaireHtml(survey, blocks), [survey, blocks]);
  const ready = !!query.data && !query.isFetching && !query.error && canExport;
  const changeOpen = (value: boolean) => { setOpen(value && canExport); setError(''); setFrameReady(false); };
  const print = async () => {
    if (!ready || !frameReady) return;
    setError('');
    try {
      const window = frame.current?.contentWindow;
      if (!window) throw new Error('The questionnaire preview is not available.');
      await window.document.fonts?.ready;
      window.focus(); window.print();
    } catch (e) { setError(e instanceof Error ? e.message : 'Printing failed. Please retry.'); }
  };
  const download = async () => {
    if (!ready || busy) return;
    setBusy(true); setError('');
    try {
      const { downloadSurveyQuestionnaire } = await import('./downloadSurveyQuestionnaire');
      await downloadSurveyQuestionnaire(survey, blocks);
    } catch (e) { setError(e instanceof Error ? e.message : 'PDF generation failed. Please retry.'); }
    finally { setBusy(false); }
  };
  if (!canExport) return null;
  return <>
    <Button size="sm" variant="outline" className="gap-1.5 text-xs" onClick={() => changeOpen(true)} data-testid="btn-pdf-questionnaire">
      <FileText className="w-3.5 h-3.5" />PDF Questionnaire
    </Button>
    <Dialog open={open && canExport} onOpenChange={changeOpen}>
      <DialogContent className="w-[96vw] max-w-6xl h-[92dvh] flex flex-col gap-3 p-4 sm:p-6">
        <DialogHeader className="shrink-0"><DialogTitle>Full questionnaire · PDF &amp; Print</DialogTitle>
          <DialogDescription>Complete saved form. Conditional questions and every configured option are included. Unsaved builder edits and respondent answers are not included.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2 shrink-0 pr-5">
          <p className="text-xs text-muted-foreground flex-1 min-w-48">Saved form · All questions and options · Conditional questions included · No answers</p>
          <Button size="sm" variant="outline" disabled={!ready || !frameReady || busy} onClick={() => void print()}><Printer className="w-4 h-4 mr-1.5" />Print questionnaire</Button>
          <Button size="sm" disabled={!ready || busy} onClick={() => void download()}>{busy ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Download className="w-4 h-4 mr-1.5" />}Download PDF</Button>
        </div>
        {(error || query.error) && <div role="alert" className="text-sm text-destructive border rounded-md p-3">
          {error || (query.error as Error).message}
          {query.error && <Button size="sm" variant="outline" className="ml-2" onClick={() => void query.refetch()}>Retry loading</Button>}
        </div>}
        {query.isFetching && <p role="status" className="text-sm p-4">Loading the complete saved questionnaire…</p>}
        {ready && <iframe ref={frame} title="Complete blank survey questionnaire" srcDoc={html}
          sandbox="allow-same-origin allow-modals" className="w-full flex-1 min-h-0 border rounded-lg bg-slate-100"
          onLoad={() => { void (async () => { await frame.current?.contentDocument?.fonts?.ready; setFrameReady(true); })(); }} />}
      </DialogContent>
    </Dialog>
  </>;
}
