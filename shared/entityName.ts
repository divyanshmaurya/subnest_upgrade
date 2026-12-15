// Is a recorded party name a company, trust or public body rather than a person? Used wherever
// SubNest shows or links owners, sellers and lenders: people's names are never listed or linked.
import { normalizeOwnerName } from './sameOwner.js';

// "CO" is a company only as a word of its own ("EXAMPLE & CO."), never as part of "CO-TRUSTEE".
const ENTITY_RE =
  /\b(LLC|L\.L\.C|INC|CORP|CORPORATION|(?<!-)CO(?!-)|COMPANY|LP|L\.P|LLP|TRUST|ASSOC|ASSOCIATES|ASSOCIATION|PARTNERS|PARTNERSHIP|HOLDINGS|REALTY|PROPERTIES|PROPERTY|OWNER|FUND|BANK|AUTHORITY|CITY OF|STATE OF|UNIVERSITY|CHURCH|HOSPITAL|FOUNDATION|DEPT|DEPARTMENT|SOCIETY|CONDOMINIUM|CONDO|COOP|CO-OP|VENTURE|GROUP|LTD|NYC|NEW YORK)\b/i;

// Someone acting for an estate or a trust: "JANE EXAMPLE, AS CO-TRUSTEE", "JOHN EXAMPLE EXECUTOR".
// The name before the role decides; a bank acting as trustee stays a company. The role must end
// the name or lead into what it acts for, so "EXAMPLE NOMINEE CORP" is still a company.
const ROLE_RE =
  /(?:,\s*|\s+|^)(?:AS\s+)?(?:SUCCESSOR\s+|CO[-\s]?)?(?:TRUSTEE|EXECUTOR|EXECUTRIX|ADMINISTRATOR|ADMINISTRATRIX|GUARDIAN|CONSERVATOR|ATTORNEY[-\s]IN[-\s]FACT|NOMINEE|FIDUCIARY)S?(?=\s*$|\s*[,;(]|\s+(?:OF|FOR|UNDER|DTD|DATED|AND|U\/?[AT](?:\/?[AD])?)\b)/i;

// A trust held for a person or a family usually carries their name: "THE JANE EXAMPLE REVOCABLE TRUST",
// "THE JANE Q. EXAMPLE RESTATED TRUST AGREEMENT", "EXAMPLE GRANTOR RETAINED ANNUITY TRUST, DATED ...".
// Wording that marks such a trust, anywhere in a name that has TRUST in it:
const PERSONAL_TRUST_WORD_RE =
  /\b(?:REVOCABLE|IRREVOCABLE|IRR|LIVING|FAMILY|TESTAMENTARY|GRANTOR|GRAT|QPRT|ANNUITY|RESTATED|MARITAL|RESIDUARY|CREDIT\s+SHELTER|BYPASS|DYNASTY|CHARITABLE\s+(?:REMAINDER|LEAD)|SUPPLEMENTAL\s+NEEDS|SPECIAL\s+NEEDS|PERSONAL\s+RESIDENCE|GST|EXEMPT|NON-?EXEMPT|CHILDREN'?S|GRANDCHILDREN'?S|DESCENDANTS'?)\b/i;
// Wording that marks one on its own: "TRUST, DATED", "DECLARATION OF TRUST", "U/W/O", "F/B/O".
const PERSONAL_TRUST_PHRASE_RE =
  /\bTRUST,?\s+(?:AGREEMENT|DATED|DTD|UNDER|INDENTURE|FOR\s+THE\s+BENEFIT)\b|\bDECLARATION\s+OF\s+TRUST\b|\bU\/[ATW](?:\/[ADO])?(?![\w/])|\bU[AT][AD]\b|\bUWO\b|\bF\/?B\/?O\b/i;
// A middle initial ("Q.") in a trust's name points to a person; "U.S." and "N.A." do not count.
const MIDDLE_INITIAL_RE = /(?<![.\w])[A-Z]\.(?=\s)/;
const TRUST_RE = /\bTRUSTS?\b/i;

function companyWords(name: string): boolean {
  const personalTrust =
    PERSONAL_TRUST_PHRASE_RE.test(name) || (TRUST_RE.test(name) && (PERSONAL_TRUST_WORD_RE.test(name) || MIDDLE_INITIAL_RE.test(name)));
  if (personalTrust) {
    // A company can hold a personal trust's name ("EXAMPLE FAMILY TRUST LLC"): it counts only if
    // a company word remains once the trust wording, and the word TRUST itself, are taken out.
    const rest = name
      .replace(new RegExp(PERSONAL_TRUST_PHRASE_RE.source, 'gi'), ' ')
      .replace(new RegExp(PERSONAL_TRUST_WORD_RE.source, 'gi'), ' ')
      .replace(new RegExp(TRUST_RE.source, 'gi'), ' ');
    return ENTITY_RE.test(rest);
  }
  return ENTITY_RE.test(name);
}

/** Splits off a trustee or executor role; the name before it, or else what it acts for, decides. */
function classify(name: string | null | undefined, words: (s: string) => boolean): boolean {
  if (!name || !normalizeOwnerName(name)) return false;
  const role = ROLE_RE.exec(name);
  if (role) {
    const before = name.slice(0, role.index).replace(/[\s,;.]+$/, '').replace(/^THE$/i, '');
    // "TRUSTEES OF EXAMPLE UNIVERSITY": the role comes first, so what it acts for decides.
    if (!before) return words(name.slice(role.index + role[0].length));
    return words(before);
  }
  return words(name);
}

export function isEntityName(name: string | null | undefined): boolean {
  return classify(name, companyWords);
}

// Lenders are often recorded without a company suffix: "EXAMPLEBANK, N.A.", "EXAMPLE PFANDBRIEFBANK AG",
// "EXAMPLE FEDERAL CREDIT UNION", "EXAMPLE CAPITAL", or misspelt ("EXAMPLE CORPORTION"). BANK counts inside
// a word, but not as BANKS, a surname.
const LENDER_RE =
  /BANK(?!S\b)|\b(?:N\.?\s?A|AG|S\.\s?A|SA|GMBH|MBH|PLC|N\.V|B\.V|FSB|SPA|S\.P\.A|SARL|DAC|SLP|CREDIT\s+UNION|MORTGAGE|CAPITAL|FINANCE|FINANCIAL\w*|FUNDING|LENDING|LENDERS?|LOANS?|DEBT|SAVINGS|FEDERAL|LIFE|INSURANCE|ASSURANCE|RETIREMENT|PENSION|SECURITIES|INVEST\w*|ORIGINATION|GIROZENTRALE|SOCIETE|BANCO|BANQUE|BANCA|CORPO?R\w*|COM?PA?NY|REIT|BRANCH)\b/i;

/**
 * Lenders the public record names only by a short brand, with no word that marks an institution.
 * The one real name in this file, added with the owner's approval.
 */
export const KNOWN_LENDERS: readonly string[] = ['FANNIE MAE'];
const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const KNOWN_LENDER_SET = new Set(KNOWN_LENDERS.map(plain));

function lenderWords(s: string): boolean {
  if (KNOWN_LENDER_SET.has(plain(s))) return true;
  if (companyWords(s)) return true;
  const personalTrust = PERSONAL_TRUST_PHRASE_RE.test(s) || (TRUST_RE.test(s) && (PERSONAL_TRUST_WORD_RE.test(s) || MIDDLE_INITIAL_RE.test(s)));
  return !personalTrust && LENDER_RE.test(s);
}

/** A recorded lender that is an institution, not a person: used for the lender rows and links. */
export function isLenderName(name: string | null | undefined): boolean {
  return classify(name, lenderWords);
}
