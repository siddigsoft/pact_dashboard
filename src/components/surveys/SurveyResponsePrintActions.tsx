import { useRef, useState } from 'react';
import { Printer, Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import type { QuestionnaireQuestion, QuestionnaireSurvey } from './surveyQuestionnaire';
import type { SubmissionAnswer, SubmissionRecord } from './surveyResponseForm';

async function loadResponseAnswers(responseId: string, preloaded?: SubmissionAnswer[]): Promise<SubmissionAnswer[]> {
  if (preloaded && preloaded.length > 0) return preloaded;
  const { data, error } = await supabase
    .from('survey_answers')
    .select('*')
    .eq('response_id', responseId);
  if (error) throw error;
  return (data ?? []) as SubmissionAnswer[];
}

export function SurveyResponsePrintActions({
  survey,
  questions,
  response,
  answers,
  canExport,
  compact = false,
}: {
  survey: QuestionnaireSurvey;
  questions: QuestionnaireQuestion[];
  response: SubmissionRecord;
  answers?: SubmissionAnswer[];
  canExport: boolean;
  compact?: boolean;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<'print' | 'pdf' | null>(null);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);

  if (!canExport) return null;

  const handlePrint = async () => {
    if (busy) return;
    setBusy('print');
    try {
      const fullAnswers = await loadResponseAnswers(response.id, answers);
      const { surveyResponseFormHtml } = await import('./surveyResponseForm');
      const html = surveyResponseFormHtml(survey, questions, response, fullAnswers);

      // Remove any prior hidden print iframe
      if (printFrameRef.current) {
        printFrameRef.current.remove();
        printFrameRef.current = null;
      }
      const iframe = document.createElement('iframe');
      iframe.setAttribute('title', 'Completed survey response form');
      iframe.setAttribute('sandbox', 'allow-same-origin allow-modals');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.style.visibility = 'hidden';
      document.body.appendChild(iframe);
      printFrameRef.current = iframe;

      await new Promise<void>((resolve, reject) => {
        iframe.onload = async () => {
          try {
            const win = iframe.contentWindow;
            if (!win) throw new Error('Print frame is unavailable.');
            await win.document.fonts?.ready;
            win.focus();
            win.print();
            resolve();
          } catch (err) {
            reject(err);
          }
        };
        iframe.srcdoc = html;
      });
    } catch (e) {
      toast({
        title: 'Print failed',
        description: e instanceof Error ? e.message : 'Could not prepare the response form for printing.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (busy) return;
    setBusy('pdf');
    try {
      const fullAnswers = await loadResponseAnswers(response.id, answers);
      const { downloadSurveyResponsePdf } = await import('./surveyResponseForm');
      await downloadSurveyResponsePdf(survey, questions, response, fullAnswers);
    } catch (e) {
      toast({
        title: 'PDF export failed',
        description: e instanceof Error ? e.message : 'Could not generate the response PDF.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  if (compact) {
    return (
      <>
        <button
          type="button"
          onClick={() => void handlePrint()}
          disabled={!!busy}
          className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition-colors disabled:opacity-50"
          title="Print response as form"
          data-testid={`btn-print-response-${response.id}`}
        >
          {busy === 'print' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => void handleDownloadPdf()}
          disabled={!!busy}
          className="p-1.5 rounded-lg hover:bg-indigo-50 text-slate-400 hover:text-indigo-600 transition-colors disabled:opacity-50"
          title="Download response form PDF"
          data-testid={`btn-pdf-response-${response.id}`}
        >
          {busy === 'pdf' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
        </button>
      </>
    );
  }

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-8 gap-1.5 text-xs"
        disabled={!!busy}
        onClick={() => void handlePrint()}
        data-testid="btn-print-submission-form"
      >
        {busy === 'print' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
        Print Form
      </Button>
      <Button
        type="button"
        size="sm"
        className="h-8 gap-1.5 text-xs"
        disabled={!!busy}
        onClick={() => void handleDownloadPdf()}
        data-testid="btn-pdf-submission-form"
      >
        {busy === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
        Download PDF
      </Button>
    </div>
  );
}
