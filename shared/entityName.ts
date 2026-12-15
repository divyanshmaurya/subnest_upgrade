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

// A trust held for a person or a family usually carries their name: "THE JANE EXAMPLE REVOCABLE TRUST".
const PERSONAL_TRUST_RE =
  /\b(?:REVOCABLE|IRREVOCABLE|LIVING|FAMILY|TESTAMENTARY|GRANTOR|SUPPLEMENTAL\s+NEEDS|QUALIFIED\s+PERSONAL\s+RESIDENCE)\s+TRUST\b|\bTRUST\s+(?:DATED|DTD|U\/?A|UNDER|AGREEMENT\s+DATED)\b|\bU\/?[AT]\/?[AD]\b/i;

function companyWords(name: string): boolean {
  if (PERSONAL_TRUST_RE.test(name)) {
    // A company can hold a personal trust's name ("EXAMPLE FAMILY TRUST LLC"): it counts only if
    // a company word remains once the trust wording is taken out.
    return ENTITY_RE.test(name.replace(new RegExp(PERSONAL_TRUST_RE.source, 'gi'), ' '));
  }
  return ENTITY_RE.test(name);
}

export function isEntityName(name: string | null | undefined): boolean {
  if (!name || !normalizeOwnerName(name)) return false;
  const role = ROLE_RE.exec(name);
  if (role) {
    const before = name.slice(0, role.index).replace(/[\s,;.]+$/, '').replace(/^THE$/i, '');
    // "TRUSTEES OF EXAMPLE UNIVERSITY": the role comes first, so what it acts for decides.
    if (!before) return companyWords(name.slice(role.index + role[0].length));
    return companyWords(before);
  }
  return companyWords(name);
}
