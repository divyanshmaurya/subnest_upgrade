// What the chat assistant says when the AI service is unavailable. It answers the suggested
// questions through the same tools as Ask, summarizes the pipeline with the pipeline tool, and
// handles greetings and "what can you do". Everything else gets an honest notice.

import type { ChatInput } from '../../shared/aiContract';
import { dedupeSources, scriptedAnswer } from '../../shared/askScript';
import { runAskTool } from '../../shared/askTools';
import { checkNumbersGrounded } from '../../shared/grounding';
import type { AskAnswer } from '../../shared/types';
import { getDataset } from '../../shared/marketDataset';
import { parseContextFor, parseMarketQueryRules } from '../../shared/marketParse';
import { SIGNAL_DEFS } from '../../shared/marketSignals';

const MARKET_WORDS = /\b(listings?|for sale|on the market|buy ?box|top matches|value[- ]add|submarkets?|office|retail|multifamily|apartments|mixed[- ]use|hotels?|industrial|warehouses?|development sites?|air rights|motivated|distressed|price cuts?|below comps|loans? maturing)\b/i;

interface ListingRow {
  id: string;
  name: string;
  assetClass: string;
  submarket: string;
  askingPrice: string;
  capRate: string;
  occupancy: string;
  fitScore: number;
  versusComps: string;
  signals: string[];
}

/** Built-in market answer: the rule parser turns the question into searchListings arguments. */
function marketAnswer(input: ChatInput): { data: AskAnswer; note: string } | null {
  const mk = input.data.market;
  if (!mk) return null;
  const ds = getDataset(mk.marketId);
  const ctx = parseContextFor(ds);
  const top = /\btop matches|best (deals|matches|opportunities) (today|in my buy ?box)\b/i.test(input.question);
  const tool = top ? 'topMatches' : 'searchListings';
  let args: Record<string, unknown> = {};
  if (!top) {
    const { filter } = parseMarketQueryRules(input.question, ctx);
    const submarkets = filter.submarketIds.map((id) => ctx.submarkets.find((s) => s.id === id)?.name ?? id);
    args = { ...filter, submarkets, limit: 5 };
    delete args.submarketIds;
  }
  const out = runAskTool(tool, args, input.data);
  const r = out.result as { error?: string; matchCount?: number; activeListings?: number; filtersApplied?: string[]; listings?: ListingRow[]; matches?: ListingRow[]; inBuyBox?: number };
  if (r.error) return null;
  const rows = (r.listings ?? r.matches ?? []).slice(0, 5);
  const lines: string[] = [];
  if (top) lines.push(`Of the **${r.inBuyBox} listings inside your buy box**, these score highest today:`);
  else if (r.matchCount === 0) lines.push(`No active listings match ${r.filtersApplied?.length ? r.filtersApplied.join(', ') : 'that'}. Try widening the search on the Market page.`);
  else
    lines.push(
      `**${r.matchCount} of ${r.activeListings} listings** match${r.filtersApplied?.length ? ` ${r.filtersApplied.join(', ')}` : ''}. The highest fit scores:`,
    );
  for (const x of rows) {
    const why = x.signals.length ? ` Signals: ${x.signals.map((s) => s.split(':')[0]!.toLowerCase()).join(', ')}.` : '';
    lines.push(`- **${x.name}** (${x.id}), ${x.assetClass.toLowerCase()} in ${x.submarket}: ${x.askingPrice}, ${x.capRate} cap, ${x.occupancy} occupied, ${x.versusComps}. Fit ${x.fitScore}.${why}`);
  }
  if (rows.length) lines.push('', 'Open any of them on the Market page to see the formulas, comps and score breakdown. Fictional sample data.');
  const answer = lines.join('\n');
  return {
    data: { answer, answered: true, sources: dedupeSources(out.sources), toolCalls: [{ name: tool, args }], grounding: checkNumbersGrounded(answer, { question: input.question, results: [out.result], labels: Object.values(SIGNAL_DEFS).map((d) => d.label) }) },
    note: `scripted answer from the ${tool} tool`,
  };
}

const plain = (answer: string, answered = true): AskAnswer => ({ answer, answered, sources: [], toolCalls: [], grounding: { checked: 0, ungrounded: [] } });

export const CHAT_INTRO =
  "Hi, I'm the SubNest assistant. Ask me about the pipeline, listings for sale in the market, the deal open in Deal Desk, its rent roll, returns and debt, the vacant suites or the leasing inquiries. You can type, or press the microphone and talk to me.";

export function chatFallback(input: ChatInput): { data: AskAnswer; note: string } {
  const q = input.question.trim();
  const scripted = scriptedAnswer(input);
  if (scripted) return { data: scripted, note: 'scripted answer from the same tools and data' };

  if (/^(hi|hello|hey|good (morning|afternoon|evening)|hola|bonjour)\b/i.test(q) || /what can you do|help me|who are you/i.test(q)) {
    return { data: plain(CHAT_INTRO), note: 'scripted greeting' };
  }

  if (!/pipeline|funnel|open deals/i.test(q) && MARKET_WORDS.test(q)) {
    const m = marketAnswer(input);
    if (m) return m;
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
      'The AI service is unavailable right now, so I can only answer the suggested questions, search listings, summarize the pipeline and explain what I do. Try again in a minute for anything else.',
      false,
    ),
    note: 'a notice: free-form chat needs the AI service',
  };
}
