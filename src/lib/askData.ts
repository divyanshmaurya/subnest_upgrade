// Builds the Ask SubNest request: the question plus the app's structured data (the extracted
// fields and rent roll, the portfolio, and the analyzed inquiries), never the raw document.

import { MAX_INPUT_CHARS } from '../../shared/aiContract';
import type { AskData, AskInput, AskTurn } from '../../shared/askTools';
import type { FinancingInputs, InquiryExtraction, MemoExtraction, Sourced } from '../../shared/types';
import type { ReturnsAssumptions } from '../../shared/returns';
import type { InquiryView } from '../state/LeasingState';
import type { Building, Suite } from '../../shared/types';

/** The tools only read inquiry values, so the quotes stay in the browser. */
function slimExtraction(ex: InquiryExtraction): InquiryExtraction {
  const out = { ...ex } as Record<string, unknown>;
  for (const [k, v] of Object.entries(ex)) {
    if (v && typeof v === 'object' && 'quote' in (v as object)) out[k] = { ...(v as Sourced<unknown>), quote: '' };
  }
  return out as unknown as InquiryExtraction;
}

export function buildAskInput(
  question: string,
  history: AskTurn[],
  deal: { extraction: MemoExtraction; financing: FinancingInputs; returns?: ReturnsAssumptions } | null,
  views: InquiryView[],
  today: string,
  portfolio: { buildings: Building[]; suites: Suite[] } = { buildings: [], suites: [] },
): { input: AskInput; trimmed: boolean } {
  const data: AskData = {
    today,
    deal: deal ? { extraction: deal.extraction, financing: deal.financing, returns: deal.returns } : null,
    buildings: portfolio.buildings,
    suites: portfolio.suites,
    inquiries: views.map((v) => ({
      inquiry: { id: v.inquiry.id, channel: v.inquiry.channel, from: v.inquiry.from, receivedAt: v.inquiry.receivedAt, subject: v.inquiry.subject },
      extraction: v.analysis ? slimExtraction(v.analysis.extraction) : null,
      sent: !!v.sentAt,
    })),
  };
  let input: AskInput = { question, history: history.slice(-3), data };
  const size = () => JSON.stringify(input).length;
  const limit = MAX_INPUT_CHARS - 200;
  let trimmed = false;
  // Large uploads: shed the least useful parts first, and say so in the UI.
  if (size() > limit) input = { ...input, history: history.slice(-1) };
  if (size() > limit && input.data.deal) {
    trimmed = true;
    const ex = input.data.deal.extraction;
    input = { ...input, data: { ...input.data, deal: { ...input.data.deal, extraction: { ...ex, rentRoll: ex.rentRoll.map((r) => ({ ...r, quote: '' })) } } } };
  }
  while (size() > limit && input.data.deal && input.data.deal.extraction.rentRoll.length > 1) {
    const ex = input.data.deal.extraction;
    input = { ...input, data: { ...input.data, deal: { ...input.data.deal, extraction: { ...ex, rentRoll: ex.rentRoll.slice(0, Math.floor(ex.rentRoll.length * 0.8)) } } } };
  }
  return { input, trimmed };
}
