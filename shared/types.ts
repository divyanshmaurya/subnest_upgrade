// Shared types used by the browser app and the serverless function.
// Everything in /shared is pure TypeScript with no DOM or Node dependencies.

export type Confidence = 'high' | 'low';

/** A value the AI extracted, with the exact text it came from. */
export interface Sourced<T> {
  value: T | null;
  /** Exact quote from the source document ("" when the value was not found). */
  quote: string;
  confidence: Confidence;
  /** Optional short note from the extractor, e.g. why confidence is low. */
  note?: string;
  /** Set by the UI when a person edits the value. */
  edited?: boolean;
  /** The extracted value before the first edit. */
  originalValue?: T | null;
}

// ---------------------------------------------------------------- Deal Desk

export type FieldKind = 'text' | 'int' | 'money' | 'sf' | 'percent' | 'date';

export const FIELD_DEFS = [
  { key: 'propertyName', label: 'Property', kind: 'text', group: 'property' },
  { key: 'address', label: 'Address', kind: 'text', group: 'property' },
  { key: 'submarket', label: 'Submarket', kind: 'text', group: 'property' },
  { key: 'buildingClass', label: 'Building class', kind: 'text', group: 'property' },
  { key: 'stories', label: 'Stories', kind: 'int', group: 'property' },
  { key: 'yearBuilt', label: 'Year built / renovated', kind: 'text', group: 'property' },
  { key: 'askingPrice', label: 'Asking price', kind: 'money', group: 'financials' },
  { key: 'rentableSf', label: 'Rentable square feet', kind: 'sf', group: 'financials' },
  { key: 'statedNoi', label: 'Stated NOI', kind: 'money', group: 'financials' },
  { key: 'grossRent', label: 'Gross rent', kind: 'money', group: 'financials' },
  { key: 'operatingExpenses', label: 'Operating expenses', kind: 'money', group: 'financials' },
  { key: 'statedOccupancy', label: 'Stated occupancy', kind: 'percent', group: 'financials' },
  { key: 'rentRollDate', label: 'Rent roll date', kind: 'date', group: 'financials' },
] as const satisfies readonly { key: string; label: string; kind: FieldKind; group: 'property' | 'financials' }[];

export type FieldKey = (typeof FIELD_DEFS)[number]['key'];
export type FieldValue = string | number;
export type DealFields = Record<FieldKey, Sourced<FieldValue>>;

export interface RentRollRow {
  id: string;
  suite: string;
  floor: string;
  tenant: string;
  vacant: boolean;
  sf: number | null;
  /** Annual base rent per square foot. */
  rentPsf: number | null;
  /** ISO date YYYY-MM-DD */
  leaseStart: string | null;
  /** ISO date YYYY-MM-DD */
  leaseEnd: string | null;
  /** Exact row text from the document. */
  quote: string;
  confidence: Confidence;
  note?: string;
  edited?: boolean;
}

export interface MemoExtraction {
  fields: DealFields;
  rentRoll: RentRollRow[];
}

export interface FinancingInputs {
  /** Loan-to-value, 0..1 */
  ltv: number;
  /** Annual interest rate, 0..1 */
  rate: number;
  /** Amortization in years; 0 = interest-only */
  amortYears: number;
}

// ------------------------------------------------------------------ Leasing

export interface Building {
  id: string;
  name: string;
  address: string;
  submarket: string;
  totalSf: number;
  floors: number;
}

export interface Suite {
  id: string;
  buildingId: string;
  suite: string;
  floor: number;
  sf: number;
  /** Asking rent, $ per SF per year. Null = upon request. */
  askingRent: number | null;
  /** ISO date the suite can be occupied */
  availableDate: string;
  features?: string;
}

export interface Inquiry {
  id: string;
  channel: string;
  from: string;
  receivedAt: string;
  subject: string;
  body: string;
  custom?: boolean;
}

export type BudgetUnit = 'psf_year' | 'per_year' | 'per_month';

export interface InquiryExtraction {
  language: { code: string; name: string };
  isSpam: boolean;
  spamReason?: string;
  /** One-line English summary for the broker. */
  summary: string;
  contactName: Sourced<string>;
  company: Sourced<string>;
  industry: Sourced<string>;
  headcount: Sourced<number>;
  sfMin: Sourced<number>;
  sfMax: Sourced<number>;
  budgetAmount: Sourced<number>;
  budgetUnit: BudgetUnit | null;
  moveInDate: Sourced<string>;
  termYears: Sourced<number>;
  brokerRepresented: boolean;
}

export interface ReplyDraft {
  subject: string;
  /** Reply in the inquiry's language. */
  reply: string;
  /** English translation of the reply, for the broker. */
  replyEnglish: string;
  languageCode: string;
}

// -------------------------------------------------------------- Ask SubNest

export type SourceKind = 'rentRoll' | 'inquiry' | 'quote' | 'formula' | 'suite' | 'pipeline' | 'listing';

export interface SourceRef {
  kind: SourceKind;
  id: string;
  label: string;
  detail: string;
}

export interface ToolCallTrace {
  name: string;
  args: Record<string, unknown>;
}

export interface AskAnswer {
  answer: string;
  /** False when the data did not contain the answer (or there is no built-in answer for it). */
  answered: boolean;
  /** Rows, inquiries, suites, quotes and formulas the tools returned for this answer. */
  sources: SourceRef[];
  toolCalls: ToolCallTrace[];
  /** Numbers in the answer that do not appear in the tool results. */
  grounding: { checked: number; ungrounded: string[] };
}
