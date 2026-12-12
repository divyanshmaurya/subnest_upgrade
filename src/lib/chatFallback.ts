// What the chat assistant says when the AI service is unavailable. It answers the suggested
// questions through the same tools as Ask, summarizes the pipeline with the pipeline tool, and
// handles greetings and "what can you do". Everything else gets an honest notice.

import type { ChatInput } from '../../shared/aiContract';
import { dedupeSources, scriptedAnswer } from '../../shared/askScript';
import { runAskTool } from '../../shared/askTools';
import { checkNumbersGrounded } from '../../shared/grounding';
import type { AskAnswer } from '../../shared/types';
/** Built-in public-record answers: the question picks the tool, the tool's rows become the answer. */
function recordsAnswer(input: ChatInput): { data: AskAnswer; note: string } | null {
  const r = input.data.records;
  if (!r) return null;
  const q = input.question;
  let tool: string;
  if (/conver/i.test(q)) tool = 'conversionCandidates';
  else if (/matur|coming due|cmbs|securiti|refinanc/i.test(q)) tool = 'loansComingDue';
  else if (/portfolio|my buildings|our buildings/i.test(q)) tool = 'portfolioSummary';
  else if (/target|top\b|best (buildings|deals|opportunities)|buy ?box|signals?/i.test(q)) tool = 'topTargets';
  else if (r.search && !/\b\d{1,5}\s+(?:[nsew]\.?\s+)?\w+\s+(?:street|st|avenue|ave|place|plaza)\b/i.test(q)) tool = 'searchBuildings';
  else if (r.named.length && /\b\d{1,5}\s+\w/.test(q)) tool = 'findBuilding';
  else return null;
  const args: Record<string, unknown> = tool === 'findBuilding' ? { address: r.named[0]!.address } : {};
  const out = runAskTool(tool, args, input.data);
  const res = out.result as Record<string, unknown> & { error?: string };
  if (res.error) return null;
  const lines: string[] = [];
  type View = Record<string, unknown> & { address: string; bbl: string };
  const bline = (b: View, extra: string) => `- **${b.address}** (BBL ${b.bbl}): ${extra}`;
  if (tool === 'searchBuildings') {
    const t = res.largest as (View & { area: string; grossSf: unknown; yearBuilt: unknown })[];
    lines.push(`**${Number(res.matchingBuildings).toLocaleString('en-US')}** buildings match (${(res.filtersApplied as string[]).join(', ')}), searching ${res.searched}.${t.length ? ' The largest:' : ''}`);
    for (const b of t) lines.push(bline(b, `${b.area}, ${typeof b.grossSf === 'number' ? `${b.grossSf.toLocaleString('en-US')} SF` : 'size not recorded'}, built ${b.yearBuilt}.`));
  } else if (tool === 'topTargets') {
    const t = res.targets as (View & { targetScore: string; area: string; signalsFired: string[] })[];
    lines.push(`Top ${t.length} targets in your buy box (${res.funnel}):`);
    for (const b of t) lines.push(bline(b, `${b.area}, ${b.targetScore.split(':')[0]}: ${b.signalsFired.join(', ').toLowerCase() || 'no signals'}.`));
  } else if (tool === 'conversionCandidates') {
    const t = res.highestScores as (View & { conversionScreen: string; grossSf: unknown })[];
    lines.push(`**${res.eligibleBuildings}** office buildings pass the conversion screen. The highest scores:`);
    for (const b of t) lines.push(bline(b, `${b.conversionScreen}, ${typeof b.grossSf === 'number' ? `${b.grossSf.toLocaleString('en-US')} SF` : 'size not recorded'}.`));
  } else if (tool === 'loansComingDue') {
    const t = res.loans as { address: string; balance: string; rate: string; maturity: string; status: string }[];
    lines.push(`**${res.count}** securitized loans mature between ${String(res.window).replace(' to ', ' and ')}, ${res.totalBalance} in all.`);
    for (const l of t.slice(0, 5)) lines.push(`- **${l.address}**: ${l.balance} at ${l.rate}, due ${l.maturity}, ${l.status}.`);
  } else if (tool === 'portfolioSummary') {
    lines.push(`Your portfolio: **${res.buildings} buildings**, occupancy ${res.occupancy}, NOI ${res.noi}, debt ${res.debt} at ${res.weightedRate}; ${res.maturingWithin24Months} matures within 24 months.`);
  } else {
    const b = (res.buildings as Record<string, unknown>[])[0]!;
    lines.push(`**${b.address}** (BBL ${b.bbl}), ${String(b.type).toLowerCase()} in ${b.area}:`);
    for (const k of ['grossSf', 'yearBuilt', 'ownerAsRecorded', 'reportedOccupancy', 'lastSale', 'lastMortgage', 'securitizedLoan', 'conversionScreen', 'targetScore'])
      lines.push(`- ${k.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${typeof b[k] === 'number' ? (b[k] as number).toLocaleString('en-US') : b[k]}`);
  }
  const answer = lines.join('\n');
  return {
    data: { answer, answered: true, sources: dedupeSources(out.sources), toolCalls: [{ name: tool, args }], grounding: checkNumbersGrounded(answer, { question: q, results: [out.result] }) },
    note: `scripted answer from the ${tool} tool`,
  };
}

const plain = (answer: string, answered = true): AskAnswer => ({ answer, answered, sources: [], toolCalls: [], grounding: { checked: 0, ungrounded: [] } });

export const CHAT_INTRO =
  "Hi, I'm the SubNest assistant. Ask me about a building by address, how many buildings match a description, today's top targets, conversion candidates, loans coming due, your portfolio, the pipeline, the deal open in Deal Desk, its rent roll, returns and debt, the vacant suites or the leasing inquiries. You can type, or press the microphone and talk to me.";

export function chatFallback(input: ChatInput): { data: AskAnswer; note: string } {
  const q = input.question.trim();
  const scripted = scriptedAnswer(input);
  if (scripted) return { data: scripted, note: 'scripted answer from the same tools and data' };

  if (/^(hi|hello|hey|good (morning|afternoon|evening)|hola|bonjour)\b/i.test(q) || /what can you do|help me|who are you/i.test(q)) {
    return { data: plain(CHAT_INTRO), note: 'scripted greeting' };
  }

  if (!/pipeline|funnel|open deals/i.test(q)) {
    const m = recordsAnswer(input);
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
      'The AI service is unavailable right now, so I can only answer the suggested questions, look up buildings, targets, conversions and loans, summarize the pipeline and explain what I do. Try again in a minute for anything else.',
      false,
    ),
    note: 'a notice: free-form chat needs the AI service',
  };
}
