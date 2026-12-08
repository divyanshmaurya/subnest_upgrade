// Deterministic stand-ins used when live AI is unavailable:
// - templateReply: a reply built only from the matched suites and tour slots (English or Spanish)
// - heuristicExtract: a basic rule-based reader for a pasted inquiry (clearly labeled, low confidence)

import type { ReplyInput } from './aiContract.js';
import type { InquiryExtraction, ReplyDraft, Sourced } from './types.js';
import { fmtDate, fmtPsf, fmtSf } from './format.js';
import type { SuiteMatch } from './leasing.js';

// ------------------------------------------------------------ suites

const ES_MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function esDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} de ${ES_MONTHS[m - 1]} de ${y}`;
}

function esNumber(n: number, decimals = 0): string {
  return n.toLocaleString('es-ES', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: 'always' } as Intl.NumberFormatOptions);
}

/** Suite description in the reply language (Spanish or English). */
export function describeSuiteIn(m: SuiteMatch, lang: string): string {
  const s = m.suite;
  if (lang.startsWith('es')) {
    return `Suite ${s.suite}, ${m.building.name} (${m.building.address}), piso ${s.floor}: ${esNumber(s.sf)} pies cuadrados ${s.askingRent == null ? 'con renta a consultar' : `a US$${esNumber(s.askingRent, 2)} por pie cuadrado al año`}, disponible desde el ${esDate(s.availableDate)}`;
  }
  return `Suite ${s.suite}, ${m.building.name} (${m.building.address}), floor ${s.floor}: ${fmtSf(s.sf)} at ${s.askingRent == null ? 'a rent upon request' : `${fmtPsf(s.askingRent)}/SF`}, available ${fmtDate(s.availableDate)}`;
}

// ------------------------------------------------------------ reply

function firstName(name: string | null): string | null {
  if (!name) return null;
  return name.trim().split(/\s+/)[0] || null;
}

const ES_MISSING: Record<string, string> = {
  'approximate square footage or headcount': 'la superficie aproximada o el número de personas',
  budget: 'el presupuesto',
  'target move-in date': 'la fecha de mudanza prevista',
  'preferred lease term': 'el plazo de arrendamiento preferido',
};

/** Ends a sentence with one period, even when it closes on an abbreviation like "S.A. de C.V." */
function sentence(s: string): string {
  return s.endsWith('.') ? s : `${s}.`;
}

function englishReply(i: ReplyInput): string {
  const name = firstName(i.contactName);
  const lines: string[] = [`Hi ${name ?? 'there'},`, ''];
  lines.push(sentence(`Thank you for reaching out${i.company ? ` about space for ${i.company}` : ''}`));
  if (i.suites.length) {
    lines.push('', 'Based on what you shared, these suites could work:');
    for (const s of i.suites) lines.push(`- ${s}`);
  }
  if (i.missingInfo.length) {
    lines.push('', `${i.suites.length ? 'It would also help to know' : 'To suggest the right space, could you share'} your ${i.missingInfo.join(', ')}?`);
  }
  lines.push('', "We'd be glad to show you the space. Would one of these times work for a tour (New York time)?");
  for (const t of i.tourSlotsEnglish) lines.push(`- ${t}`);
  lines.push('', 'Best regards,', i.senderName);
  return lines.join('\n');
}

function spanishReply(i: ReplyInput, suitesEs: string[]): string {
  const lines: string[] = [`Buenos días${i.contactName ? `, ${i.contactName}` : ''}:`, ''];
  lines.push(sentence(`Muchas gracias por su consulta${i.company ? ` sobre oficinas para ${i.company}` : ''}`));
  if (suitesEs.length) {
    lines.push('', 'Según lo que nos indica, estas opciones podrían funcionar:');
    for (const s of suitesEs) lines.push(`- ${s}`);
  }
  if (i.missingInfo.length) {
    const items = i.missingInfo.map((m) => ES_MISSING[m] ?? m).join(', ');
    lines.push('', `${suitesEs.length ? 'También nos ayudaría conocer' : 'Para recomendarle el espacio adecuado, ¿podría indicarnos'} ${items}${suitesEs.length ? '.' : '?'}`);
  }
  lines.push('', 'Con gusto le mostramos los espacios. ¿Le conviene alguno de estos horarios para una visita (hora de Nueva York)?');
  for (const t of i.tourSlotsLocal) lines.push(`- ${t}`);
  lines.push('', 'Saludos cordiales,', i.senderName);
  return lines.join('\n');
}

/** A scripted reply: only facts from the input, in Spanish or English. */
export function templateReply(i: ReplyInput): ReplyDraft {
  const english = englishReply(i);
  const subjectEn = i.company ? `Available space for ${i.company}` : 'Available office space';
  if (i.languageCode.startsWith('es')) {
    return {
      subject: i.company ? `Espacios disponibles para ${i.company}` : 'Oficinas disponibles',
      reply: spanishReply(i, i.suitesLocal),
      replyEnglish: english,
      languageCode: 'es',
    };
  }
  return { subject: subjectEn, reply: english, replyEnglish: english, languageCode: 'en' };
}

// ------------------------------------------------------------ heuristic extraction

function found<T>(value: T | null, quote: string): Sourced<T> {
  return value == null ? { value: null, quote: '', confidence: 'low' } : { value, quote, confidence: 'low', note: 'Read by the offline parser, not the AI.' };
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  ene: 1, abr: 4, ago: 8, dic: 12,
};

const num = (s: string) => Number(s.replace(/[,\s]/g, ''));

/** Basic rule-based reading of an inquiry, used when the AI is unavailable. Every value is low confidence. */
export function heuristicExtract(text: string): InquiryExtraction {
  const t = text;
  const spam = /\b(seo|guarantee[d]?|unsubscribe|click here|crypto|bitcoin|casino|lottery|viagra|% off)\b/i.exec(t);
  const spanish = /\b(necesitamos|oficina|presupuesto|pies cuadrados|gracias|buenos días|empresa)\b/i.test(t);

  const range = /(\d{1,3}(?:[,.]\d{3})+|\d{3,6})\s*(?:-|–|to|a)\s*(\d{1,3}(?:[,.]\d{3})+|\d{3,6})\s*(?:rsf|sf|sq\.?\s*ft|square feet|pies cuadrados)/i.exec(t);
  const single = /(\d{1,3}(?:[,.]\d{3})+|\d{3,6})\s*(?:rsf|sf|sq\.?\s*ft|square feet|pies cuadrados)/i.exec(t);
  const sfQuote = range?.[0] ?? single?.[0] ?? '';
  const toSf = (s: string) => num(s.replace(/\.(?=\d{3}\b)/g, ''));
  const sfMin = range ? toSf(range[1]) : single ? toSf(single[1]) : null;
  const sfMax = range ? toSf(range[2]) : sfMin;

  const budget = /\$\s?(\d{2,3}(?:\.\d{1,2})?)\s*(?:\/|per)\s*(?:rsf|sf|sq|square)/i.exec(t) ?? /(\d{2,3})\s*(?:dólares|dolares|usd)\s*por pie/i.exec(t);
  const head = /(\d{1,4})[-\s]*(?:people|person|employees|staff|persons|personas|empleados)/i.exec(t);
  const term = /(\d{1,2})[-\s]*(?:year|yr|años)/i.exec(t);
  const company =
    /company:\s*(.+)/i.exec(t) ??
    /empresa:\s*(.+)/i.exec(t) ??
    /\b(?:[Ww]e(?:'re|’re| are)|I represent|[Oo]n behalf of)\s+((?:[A-Z][\w&.'’-]*\s?){1,5})(?=[,.]|\s+(?:a|an|inc|llc)\b)/.exec(t);
  const name =
    /name:\s*(.+)/i.exec(t) ??
    /nombre:\s*(.+)/i.exec(t) ??
    /\b(?:[Mm]y name is|I'm|I’m|I am|[Ss]oy)\s+([A-Z][\p{L}'’-]+(?:\s+[A-Z][\p{L}'’-]+){1,2})/u.exec(t) ??
    /^\s*[-–—]\s*([A-Z][\p{L}'’-]+(?:\s+[A-Z][\p{L}'’-]+){1,2})\s*$/mu.exec(t);

  let moveIn: string | null = null;
  let moveQuote = '';
  const my = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|ene|abr|ago|dic)[a-z]*\.?\s+(?:de\s+)?(20\d{2})\b/i.exec(t);
  const q = /\bQ([1-4])\s*(20\d{2})\b/i.exec(t);
  if (my) {
    moveIn = `${my[2]}-${String(MONTHS[my[1].slice(0, 3).toLowerCase()]).padStart(2, '0')}-01`;
    moveQuote = my[0];
  } else if (q) {
    moveIn = `${q[2]}-${String((Number(q[1]) - 1) * 3 + 1).padStart(2, '0')}-01`;
    moveQuote = q[0];
  }

  return {
    language: spanish ? { code: 'es', name: 'Spanish' } : { code: 'en', name: 'English' },
    isSpam: !!spam,
    spamReason: spam ? `Contains "${spam[0]}"` : undefined,
    summary: spam ? 'Looks like marketing spam (offline parser).' : 'Read by the offline parser; connect live AI for a full reading.',
    contactName: found(name ? name[1].trim() : null, name?.[0] ?? ''),
    company: found(company ? company[1].trim() : null, company?.[0] ?? ''),
    industry: found<string>(null, ''),
    headcount: found(head ? num(head[1]) : null, head?.[0] ?? ''),
    sfMin: found(sfMin, sfQuote),
    sfMax: found(sfMax, sfQuote),
    budgetAmount: found(budget ? Number(budget[1]) : null, budget?.[0] ?? ''),
    budgetUnit: budget ? 'psf_year' : null,
    moveInDate: found(moveIn, moveQuote),
    termYears: found(term ? num(term[1]) : null, term?.[0] ?? ''),
    brokerRepresented: /\b(i represent|on behalf of my client|tenant rep)/i.test(t),
  };
}
