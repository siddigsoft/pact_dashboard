import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SurveyQuestionnairePreview } from './SurveyQuestionnairePreview';
const mocks = vi.hoisted(() => ({ load: vi.fn(), download: vi.fn(), downloadExcel: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('./surveyQuestionnaireData', () => ({ loadQuestionnaireQuestions: mocks.load }));
vi.mock('./downloadSurveyQuestionnaire', () => ({ downloadSurveyQuestionnaire: mocks.download }));
vi.mock('./downloadSurveyQuestionnaireExcel', () => ({ downloadSurveyQuestionnaireExcel: mocks.downloadExcel }));
const survey = { id: 's', title: 'Staff questionnaire', form_version: 1 };
function mount(canExport = true) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <SurveyQuestionnairePreview survey={survey} canExport={canExport} viewerId="viewer" />
  </QueryClientProvider>);
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.load.mockResolvedValue([{ id: 'q', label: 'Full question text', type: 'radio', order_index: 0, options: ['First choice', 'Last choice'] }]);
  mocks.download.mockResolvedValue(undefined);
  mocks.downloadExcel.mockResolvedValue(undefined);
});
afterEach(cleanup);
describe('questionnaire preview actions', () => {
  it('does not expose an export action or read data when export permission is absent', () => {
    mount(false);
    expect(screen.queryByTestId('btn-pdf-questionnaire')).toBeNull();
    expect(screen.queryByTestId('btn-excel-questionnaire')).toBeNull();
    expect(mocks.load).not.toHaveBeenCalled();
  });
  it('loads all questions on demand, previews safely and downloads PDF and Excel from the same model', async () => {
    mount();
    expect(mocks.load).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('btn-pdf-questionnaire'));
    const frame = await screen.findByTitle('Complete blank survey questionnaire') as HTMLIFrameElement;
    expect(frame.getAttribute('srcdoc')).toContain('Last choice');
    expect(frame.getAttribute('sandbox')).not.toContain('allow-scripts');
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledWith(survey, expect.arrayContaining([expect.objectContaining({ question: expect.objectContaining({ id: 'q' }) })])));
    fireEvent.click(screen.getByRole('button', { name: 'Download Excel' }));
    await waitFor(() => expect(mocks.downloadExcel).toHaveBeenCalledWith(survey, expect.arrayContaining([expect.objectContaining({ question: expect.objectContaining({ id: 'q' }) })])));
  });
  it('downloads the formatted Excel questionnaire directly from the toolbar button', async () => {
    mount();
    fireEvent.click(screen.getByTestId('btn-excel-questionnaire'));
    await waitFor(() => expect(mocks.downloadExcel).toHaveBeenCalledWith(survey, expect.arrayContaining([expect.objectContaining({ question: expect.objectContaining({ id: 'q' }) })])));
  });
  it('prints the isolated questionnaire rather than the builder page', async () => {
    mount();
    fireEvent.click(screen.getByTestId('btn-pdf-questionnaire'));
    const frame = await screen.findByTitle('Complete blank survey questionnaire') as HTMLIFrameElement;
    const print = vi.fn();
    frame.contentWindow!.print = print;
    frame.contentWindow!.focus = vi.fn();
    fireEvent.load(frame);
    const button = screen.getByRole('button', { name: 'Print questionnaire' }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
  });
  it('disables exports and reports a load failure instead of showing a partial questionnaire', async () => {
    mocks.load.mockRejectedValue(new Error('Questionnaire unavailable'));
    mount();
    fireEvent.click(screen.getByTestId('btn-pdf-questionnaire'));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('Questionnaire unavailable'));
    expect((screen.getByRole('button', { name: 'Download PDF' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Download Excel' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTitle('Complete blank survey questionnaire')).toBeNull();
  });
});
