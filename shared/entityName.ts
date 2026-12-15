// Is a recorded party name a company, trust or public body rather than a person? Used wherever
// SubNest shows or links owners and sellers: people's names are never listed or linked.
import { normalizeOwnerName } from './sameOwner.js';

const ENTITY_RE =
  /\b(LLC|L\.L\.C|INC|CORP|CORPORATION|CO|COMPANY|LP|L\.P|LLP|TRUST|ASSOC|ASSOCIATES|ASSOCIATION|PARTNERS|PARTNERSHIP|HOLDINGS|REALTY|PROPERTIES|PROPERTY|OWNER|FUND|BANK|AUTHORITY|CITY OF|STATE OF|UNIVERSITY|CHURCH|HOSPITAL|FOUNDATION|DEPT|DEPARTMENT|SOCIETY|CONDOMINIUM|CONDO|COOP|CO-OP|VENTURE|GROUP|LTD|NYC|NEW YORK)\b/i;

export function isEntityName(name: string | null | undefined): boolean {
  if (!name || !normalizeOwnerName(name)) return false;
  return ENTITY_RE.test(name);
}
