// What the chat assistant says in Demo mode (or when live AI fails). It answers the suggested
// questions through the same tools as Ask, summarizes the pipeline with the pipeline tool, and
// handles greetings and "what can you do". Everything else gets an honest notice.

import type { ChatInput } from '../../shared/aiContract';
import { dedupeSources, scriptedAnswer } from '../../shared/askScript';
import { runAskTool } from '../../shared/askTools';
import { checkNumbersGrounded } from '../../shared/grounding';
import type { AskAnswer } from '../../shared/types';

const plain = (answer: string, answered = true): AskAnswer => ({ answer, answered, sources: [], toolCalls: [], grounding: { checked: 0, ungrounded: [] } });

export const CHAT_INTRO =
  "Hi, I'm the SubNest assistant. Ask me about the pipeline, the deal open in Deal Desk, its rent roll, returns and debt, the vacant suites or the leasing inquiries. You can type, or press the microphone and talk to me.";

export function chatFallback(input: ChatInput): { data: AskAnswer; note: string } {
  const q = input.question.trim();
  const scripted = scriptedAnswer(input);
  if (scripted) return { data: scripted, note: 'scripted answer from the same tools and data' };

  if (/^(hi|hello|hey|good (morning|afternoon|evening)|hola|bonjour)\b/i.test(q) || /what can you do|help me|who are you/i.test(q)) {
    return { data: plain(CHAT_INTRO), note: 'scripted greeting' };
  }

  if (/pipeline|deals?\b|funnel|open deals/i.test(q)) {
    const out = runAskTool('listPipelineDeals', {}, input.data);
    const r = out.result as { error?: string; totals?: { openDeals: number; openVolume: string; priceWeightedCapRate: string }; deals?: { name: string; stage: string; askingPrice: string; capRate: string }[] };
    if (r.totals && r.deals) {
      const open = r.deals.filter((d) => ['Screening', 'Underwriting', 'IC review', 'LOI'].includes(d.stage));
      const top = [...open].slice(0, 4).map((d) => `- **${d.name}** (${d.stage}): ${d.askingPrice}, ${d.capRate} cap rate`);
      const answer = [`The pipeline has **${r.totals.openDeals} open deals** worth ${r.totals.openVolume}, at a price-weighted cap rate of ${r.totals.priceWeightedCapRate}.`, ...top].join('\n');
      return {
        data: {
          answer,
          answered: true,
          sources: dedupeSources(out.sources),
          toolCalls: [{ name: 'listPipelineDeals', args: {} }],
          grounding: checkNumbersGrounded(answer, { question: q, results: [out.result] }),
        },
        note: 'scripted answer from the pipeline tool',
      };
    }
  }

  return {
    data: plain(
      'In Demo mode I can answer the suggested questions, summarize the pipeline and explain what I do. Switch the badge at the top to Live AI to ask me anything else, by text or by voice.',
      false,
    ),
    note: 'a notice: free-form chat needs Live AI',
  };
}
