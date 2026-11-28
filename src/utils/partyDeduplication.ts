import { Party, Salesperson } from '../types';

export function normalizePartyName(name: string): string {
  if (!name) return '';
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function normalizePartyNameForComposite(name?: string): string {
  if (!name) return '';
  return String(name)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function getCanonicalMarketingPersonKey(
  partyOrSp: { salesmanCode?: string; salespersonName?: string } | null | undefined,
  salespersons: Salesperson[] = []
): string {
  if (!partyOrSp) return '__unassigned__';
  const code = String(partyOrSp.salesmanCode || '').trim().toLowerCase();
  const name = String(partyOrSp.salespersonName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!code && !name) return '__unassigned__';

  if (Array.isArray(salespersons) && salespersons.length > 0) {
    const matched = salespersons.find(
      (sp) =>
        (code &&
          ((sp.code || '').trim().toLowerCase() === code ||
            (sp.id || '').trim().toLowerCase() === code)) ||
        (name && (sp.name || '').trim().toLowerCase().replace(/\s+/g, ' ') === name)
    );
    if (matched) {
      return `sp:${(matched.code || matched.id || matched.name || '').trim().toLowerCase().replace(/\s+/g, ' ')}`;
    }
  }
  return `raw:${code || name}`;
}

export function getPartyCompositeKey(
  party: { name?: string; salesmanCode?: string; salespersonName?: string } | null | undefined,
  salespersons: Salesperson[] = []
): string {
  const normName = normalizePartyNameForComposite(party?.name);
  if (!normName) return '';
  const mktKey = getCanonicalMarketingPersonKey(party, salespersons);
  return `${normName}::${mktKey}`;
}

export function formatMarketingPersonLabel(
  party: { salesmanCode?: string; salespersonName?: string } | null | undefined,
  salespersons: Salesperson[] = []
): string {
  if (!party) return 'Unassigned';
  const code = String(party.salesmanCode || '').trim();
  const name = String(party.salespersonName || '').trim();
  if (!code && !name) return 'Unassigned';

  if (Array.isArray(salespersons) && salespersons.length > 0) {
    const matched = salespersons.find(
      (sp) =>
        (code && ((sp.code || '').trim().toLowerCase() === code.toLowerCase() || (sp.id || '').trim().toLowerCase() === code.toLowerCase())) ||
        (name && (sp.name || '').trim().toLowerCase() === name.toLowerCase())
    );
    if (matched) {
      return matched.code ? `${matched.name} (${matched.code})` : matched.name;
    }
  }
  if (name && code) return `${name} (${code})`;
  return name || code || 'Unassigned';
}

export function findCompositeDuplicateParty(
  candidate: { id?: string; name?: string; salesmanCode?: string; salespersonName?: string } | null | undefined,
  existingParties: Party[],
  salespersons: Salesperson[] = [],
  excludeId?: string
): Party | undefined {
  if (!candidate || !Array.isArray(existingParties)) return undefined;
  const candKey = getPartyCompositeKey(candidate, salespersons);
  if (!candKey) return undefined;

  return existingParties.find((existing) => {
    if (!existing) return false;
    if (excludeId && existing.id === excludeId) return false;
    return getPartyCompositeKey(existing, salespersons) === candKey;
  });
}

export interface SkippedDuplicatePartyInfo {
  incoming: Party;
  existing: Party;
  matchType: 'existing' | 'in_batch';
  marketingPersonLabel: string;
}

export function partitionPartiesByCompositeDuplicate(
  incomingParties: Party[],
  existingParties: Party[],
  salespersons: Salesperson[] = []
): {
  uniqueParties: Party[];
  skippedDuplicates: SkippedDuplicatePartyInfo[];
} {
  const existingByCompositeKey = new Map<string, Party>();
  for (const existing of existingParties || []) {
    if (!existing) continue;
    const key = getPartyCompositeKey(existing, salespersons);
    if (key && !existingByCompositeKey.has(key)) {
      existingByCompositeKey.set(key, existing);
    }
  }

  const batchByCompositeKey = new Map<string, Party>();
  const uniqueParties: Party[] = [];
  const skippedDuplicates: SkippedDuplicatePartyInfo[] = [];

  for (const incoming of incomingParties || []) {
    if (!incoming || !normalizePartyNameForComposite(incoming.name)) continue;
    const key = getPartyCompositeKey(incoming, salespersons);
    if (!key) continue;

    const existingMatch = existingByCompositeKey.get(key);
    if (existingMatch) {
      skippedDuplicates.push({
        incoming,
        existing: existingMatch,
        matchType: 'existing',
        marketingPersonLabel: formatMarketingPersonLabel(incoming, salespersons)
      });
      continue;
    }

    const batchMatch = batchByCompositeKey.get(key);
    if (batchMatch) {
      skippedDuplicates.push({
        incoming,
        existing: batchMatch,
        matchType: 'in_batch',
        marketingPersonLabel: formatMarketingPersonLabel(incoming, salespersons)
      });
      continue;
    }

    batchByCompositeKey.set(key, incoming);
    uniqueParties.push(incoming);
  }

  return { uniqueParties, skippedDuplicates };
}

// Clean alphanumeric key to match variations like "M/S Brother" vs "M/s Brother" or "M/S. Brother"
export function getPartyCleanKey(name: string): string {
  if (!name) return '';
  const std = standardizePartyName(name);
  return std.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Check if a name is a fake/system/internal name rather than a real customer party
export function isInvalidPartyName(name: string): boolean {
  if (!name || !name.trim()) return true;
  const lower = name.trim().toLowerCase();
  return (
    lower === 'cash deposit' ||
    lower === 'head office' ||
    lower === 'head office expense settlement' ||
    lower === 'head office cash deposit' ||
    lower === 'madhupur sales center' ||
    lower === 'madhupur sales center / showroom' ||
    lower === 'sales center' ||
    lower === 'showroom' ||
    lower === 'imported customer' ||
    lower === 'unknown party' ||
    lower === '-' ||
    lower.startsWith('auto deposit')
  );
}

/**
 * Standardizes common truncated party names:
 * e.g., 'Lucky Enterprise llElectric & Hardwa' -> 'Lucky Enterprise Electric & Hardware'
 * e.g., 'Lucky Enterprise Electric & Hardwa' -> 'Lucky Enterprise Electric & Hardware'
 */
export function standardizePartyName(name: string): string {
  if (!name) return '';
  const trimmed = name.trim();
  const lower = trimmed.toLowerCase();

  // 1. Lucky Enterprise variations
  if (
    lower.includes('lucky enterprise') ||
    (/lucky/i.test(lower) && (/enterprise/i.test(lower) || /electric/i.test(lower) || /hardwa/i.test(lower) || /llelectric/i.test(lower)))
  ) {
    return 'Lucky Enterprise Electric & Hardware';
  }
  if (/^lucky\s+/i.test(trimmed)) {
    return 'Lucky Enterprise Electric & Hardware';
  }

  // 2. Brother Electric Store variations
  if (lower.includes('brother electric') || lower.includes('brother store') || lower.includes('brother el') || lower === 'ms brother electric store' || lower === 'm/s brother electric store') {
    return 'M/S Brother Electric Store';
  }

  // 3. New Sonchita Enterprise variations
  if (lower.includes('sonchita enterprise') || lower.includes('sonchita') || lower.includes('sanchita') || lower === 'new sonchita enterprise') {
    return 'New Sonchita Enterprise';
  }

  // 4. Tamanna Akhi Enterprise variations
  if (lower.includes('tamanna akhi') || lower.includes('tamanna') || lower.includes('akhi enter')) {
    return 'Tamanna Akhi Enterprice';
  }

  // 5. Alif Enterprise variations
  if (lower.includes('alif enterprise') || lower === 'm/s alif enterprise' || lower === 'ms alif enterprise') {
    return 'M/s Alif Enterprise';
  }

  // 6. Shupti Electric variations
  if (lower.includes('shupti electric') || lower.includes('shupti')) {
    return 'Shupti Electric & Lighting House';
  }

  // 7. Partho Electric variations
  if (lower.includes('partho electric') || lower === 'partho') {
    return 'Partho Electric';
  }

  // 8. Sattar Electric variations
  if (lower.includes('sattar electric') || lower === 'sattar') {
    return 'Sattar Electric';
  }

  // 9. Sarker Electric variations
  if (lower.includes('sarker electric') || lower === 'sarker') {
    return 'Sarker Electric';
  }

  // 10. Maa Electric variations
  if (lower.includes('maa electric') || lower === 'maa') {
    return 'Maa Electric';
  }

  // 11. Shohag Electric variations
  if (lower.includes('shohag electric') || lower === 'shohag') {
    return 'Shohag Electric';
  }

  // 12. Nahar Electric variations
  if (lower.includes('nahar electric') || lower === 'nahar') {
    return 'Nahar Electric';
  }

  // 13. Tangail Cable House variations
  if (lower.includes('tangail cable') || lower === 'tangail cable house') {
    return 'Tangail Cable House';
  }

  // 14. Shorif Iqbal Store variations
  if (lower.includes('shorif iqbal') || lower.includes('sharif iqbal')) {
    return 'Shorif Iqbal Store';
  }

  return trimmed;
}

export function mergePartyPair(existing: Party, incoming: Party): Party {
  const isExistingStable = Boolean(existing.id && !existing.id.startsWith('p-auto-') && !existing.id.startsWith('party-auto-'));
  const isIncomingStable = Boolean(incoming.id && !incoming.id.startsWith('p-auto-') && !incoming.id.startsWith('party-auto-'));

  // Stable ID (like 'p-1', 'p-4') takes precedence
  const chosenId = isExistingStable ? existing.id : (isIncomingStable ? incoming.id : existing.id);

  // Take the longer / better-formatted name
  const stdIncomingName = standardizePartyName(incoming.name || '');
  const stdExistingName = standardizePartyName(existing.name || '');
  const chosenName = (stdIncomingName.length >= stdExistingName.length)
    ? stdIncomingName
    : stdExistingName;

  // Address: if one is specific (not just 'Madhupur' or empty), keep it
  const isExistingSpecificAddr = existing.address && existing.address.trim().toLowerCase() !== 'madhupur';
  const isIncomingSpecificAddr = incoming.address && incoming.address.trim().toLowerCase() !== 'madhupur';
  const chosenAddress = isExistingSpecificAddr
    ? existing.address.trim()
    : (isIncomingSpecificAddr ? incoming.address.trim() : (existing.address || incoming.address || ''));

  const chosenPhone = (existing.phone && existing.phone.trim())
    ? existing.phone.trim()
    : (incoming.phone?.trim() || incoming.mobile?.trim() || existing.mobile?.trim() || '');

  const chosenMobile = (existing.mobile && existing.mobile.trim())
    ? existing.mobile.trim()
    : (incoming.mobile?.trim() || '');

  const chosenSalesmanCode = (existing.salesmanCode && existing.salesmanCode.trim())
    ? existing.salesmanCode.trim()
    : (incoming.salesmanCode?.trim() || '');

  const chosenSalespersonName = (existing.salespersonName && existing.salespersonName.trim())
    ? existing.salespersonName.trim()
    : (incoming.salespersonName?.trim() || '');

  const chosenBranchId = (existing.branchId && existing.branchId.trim())
    ? existing.branchId.trim()
    : (incoming.branchId?.trim() || '');

  let rawBranchName = (existing.branchName && existing.branchName.trim())
    ? existing.branchName.trim()
    : (incoming.branchName?.trim() || '');
  if (/madhupur/i.test(rawBranchName)) {
    rawBranchName = 'Madhupur Sales Center';
  } else if (rawBranchName) {
    rawBranchName = rawBranchName.replace(/\s*\/\s*Showroom$/i, '').trim();
  }
  const chosenBranchName = rawBranchName;

  const chosenOpeningBal = (existing.openingBalance && existing.openingBalance > 0)
    ? existing.openingBalance
    : (incoming.openingBalance || 0);

  return {
    ...existing,
    ...incoming,
    id: chosenId,
    name: chosenName,
    address: chosenAddress,
    phone: chosenPhone,
    mobile: chosenMobile,
    salesmanCode: chosenSalesmanCode,
    salespersonName: chosenSalespersonName,
    branchId: chosenBranchId,
    branchName: chosenBranchName,
    openingBalance: chosenOpeningBal,
  };
}

/**
 * Enforces that Subrata Sutradhar (Salesman Code 134) has strictly at most his 1st 9 parties.
 * Any other parties beyond the first 9 have their salesperson unassigned so they are never
 * incorrectly listed under Subrata Sutradhar in the Customer Directory.
 */
export function enforceSubrataNinePartyCap(parties: Party[]): Party[] {
  if (!Array.isArray(parties)) return [];
  let subrataCount = 0;
  return parties.map((p) => {
    if (!p) return p;
    const isSubrata =
      p.salesmanCode === '134' ||
      (p.salespersonName || '').toLowerCase().includes('subrata');
    if (isSubrata) {
      subrataCount++;
      if (subrataCount > 9) {
        return {
          ...p,
          salesmanCode: undefined,
          salespersonName: undefined
        };
      }
    }
    return p;
  });
}

/**
 * Deduplicates an array of parties:
 * - Eliminates double/triple records by matching on clean party name keys
 * - Merges data so phone, address, and salesperson information are preserved
 * - Filters out invalid/system labels
 * - Enforces Subrata Sutradhar exactly 1st 9 party cap
 */
export function deduplicateParties(parties: Party[], salespersons: Salesperson[] = []): Party[] {
  if (!Array.isArray(parties)) return [];

  const map = new Map<string, Party>();

  for (const p of parties) {
    if (!p || !p.name) continue;
    const stdName = standardizePartyName(p.name);
    if (isInvalidPartyName(stdName)) continue;

    const normKey = getPartyCleanKey(stdName);
    if (!normKey) continue;

    // Allow parties with the same name to coexist when assigned to different marketing persons / salesmen
    const mktKey = getCanonicalMarketingPersonKey(p, salespersons);
    const dedupKey = `${normKey}::${mktKey}`;

    if (!map.has(dedupKey)) {
      map.set(dedupKey, {
        ...p,
        name: stdName
      });
    } else {
      const existing = map.get(dedupKey)!;
      map.set(dedupKey, mergePartyPair(existing, p));
    }
  }

  return Array.from(map.values());
}

/**
 * Removes duplicated Party Name or Address text (e.g. "Sattar Electric, Sattar Electric",
 * "Sattar Electric Sattar Electric", "Party Name: ...", or trailing address baked into Party Name
 * when the separate Address field already contains that address).
 */
export function sanitizeBillPartyAndAddress(
  rawPartyName?: string | null,
  rawAddress?: string | null
): { partyName: string; address: string } {
  const collapseRepeatedText = (input: string, prefixPattern: RegExp): string => {
    let val = String(input || '').replace(/\u00A0/g, ' ').trim();
    if (!val) return '';

    // Iteratively strip accidental field prefixes (e.g. "Party Name: Party Name: ...")
    for (let i = 0; i < 3; i++) {
      const stripped = val.replace(prefixPattern, '').trim();
      if (stripped === val) break;
      val = stripped;
    }

    const normSeg = (s: string) =>
      s.toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]+/g, ' ').replace(/\s+/g, ' ').trim();

    // 1. Deduplicate newline / semicolon / comma / pipe separated segments
    const splitByDelimiter = (text: string, re: RegExp, joiner: string): string => {
      const parts = text.split(re).map((p) => p.trim()).filter(Boolean);
      if (parts.length <= 1) return text;
      const seen = new Set<string>();
      const unique: string[] = [];
      for (const part of parts) {
        const key = normSeg(part);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        unique.push(part);
      }
      return unique.join(joiner);
    };

    val = splitByDelimiter(val, /\r?\n+|\s*[;|]\s*/, ', ');
    val = splitByDelimiter(val, /\s*,\s*/, ', ');

    // 2. Collapse exact duplicated halves separated by whitespace (e.g. "Sattar Electric Sattar Electric")
    const words = val.split(/\s+/).filter(Boolean);
    if (words.length >= 2 && words.length % 2 === 0) {
      const half = words.length / 2;
      const firstHalf = words.slice(0, half).join(' ');
      const secondHalf = words.slice(half).join(' ');
      if (normSeg(firstHalf) && normSeg(firstHalf) === normSeg(secondHalf)) {
        val = firstHalf;
      }
    }

    // 3. Collapse consecutive identical word n-grams (phrases of 2+ words, or single words length >= 3)
    let tokens = val.split(/\s+/).filter(Boolean);
    let changed = true;
    while (changed && tokens.length >= 2) {
      changed = false;
      const maxSpan = Math.floor(tokens.length / 2);
      for (let span = maxSpan; span >= 1; span--) {
        for (let i = 0; i <= tokens.length - span * 2; i++) {
          const left = tokens.slice(i, i + span).join(' ');
          const right = tokens.slice(i + span, i + span * 2).join(' ');
          const leftKey = normSeg(left);
          const rightKey = normSeg(right);
          if (leftKey && leftKey === rightKey && (span >= 2 || leftKey.length >= 3)) {
            tokens.splice(i + span, span);
            changed = true;
            break;
          }
        }
        if (changed) break;
      }
    }

    return tokens.join(' ').replace(/\s*,\s*,+/g, ',').replace(/^[,;\-\s]+|[,;\s]+$/g, '').trim();
  };

  let partyName = collapseRepeatedText(rawPartyName || '', /^(?:party\s*name|customer\s*name|party)\s*[:\-–—]+\s*/i);
  let address = collapseRepeatedText(rawAddress || '', /^(?:address|addr)\s*[:\-–—]+\s*/i);

  const normAlpha = (s: string) =>
    s.toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]+/g, ' ').replace(/\s+/g, ' ').trim();

  // Remove trailing address from partyName if address field already carries it
  // (e.g. partyName: "Sattar Electric, Madhupur" & address: "Madhupur" -> "Sattar Electric")
  if (partyName && address) {
    const cleanAddr = normAlpha(address);
    const cleanParty = normAlpha(partyName);

    if (cleanAddr && cleanParty && cleanParty !== cleanAddr) {
      const escapedAddr = address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const trailingPatterns = [
        new RegExp(`[,\\-–—/\\s]+${escapedAddr}\\s*$`, 'i'),
        new RegExp(`\\(\\s*${escapedAddr}\\s*\\)\\s*$`, 'i')
      ];
      for (const pat of trailingPatterns) {
        const candidate = partyName.replace(pat, '').replace(/[,;\-\/\s]+$/g, '').trim();
        if (candidate && candidate !== partyName) {
          partyName = candidate;
          break;
        }
      }

      // Also check comma-delimited suffix tokens if punctuation differed slightly
      const commaIdx = partyName.lastIndexOf(',');
      if (commaIdx > 0) {
        const afterComma = partyName.slice(commaIdx + 1).trim();
        const beforeComma = partyName.slice(0, commaIdx).trim();
        if (beforeComma && normAlpha(afterComma) === cleanAddr) {
          partyName = beforeComma;
        }
      }

      // If address mistakenly starts with "<partyName>, <rest>", strip leading partyName
      const cleanPartyAfter = normAlpha(partyName);
      if (cleanPartyAfter && cleanAddr.startsWith(`${cleanPartyAfter} `)) {
        const escapedParty = partyName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const trimmedAddr = address
          .replace(new RegExp(`^${escapedParty}\\s*[,\\-–—/]+\\s*`, 'i'), '')
          .trim();
        if (trimmedAddr) {
          address = trimmedAddr;
        }
      }
    }
  }

  return {
    partyName: collapseRepeatedText(partyName, /^(?:party\s*name|customer\s*name|party)\s*[:\-–—]+\s*/i),
    address: collapseRepeatedText(address, /^(?:address|addr)\s*[:\-–—]+\s*/i)
  };
}

