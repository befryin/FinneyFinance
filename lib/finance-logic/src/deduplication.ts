// Fuzzy logic algorithms and deduplication utilities for categories and transactions

export interface FuzzyMatchResult {
  score: number; // 0.0 to 1.0
  reasons: string[];
  metrics: {
    jaroWinkler: number;
    damerauLevenshtein: number;
    tokenSort: number;
    tokenSet: number;
    diceCoefficient: number;
    isPhoneticMatch: boolean;
  };
}

/**
 * Normalizes text for comparison:
 * Lowercases, strips diacritics/accents, converts common symbols,
 * strips non-alphanumeric punctuation and collapses whitespace.
 */
export function normalizeText(str: string): string {
  if (!str) return "";
  return str
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // remove diacritics
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\+/g, " and ")
    .replace(/@/g, " at ")
    .replace(/%/g, " percent ")
    .replace(/[$€£¥#_—–\-\/\\:;,.!?(){}\[\]"']/g, " ") // punctuation to spaces
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Tokenizes text into normalized words.
 */
export function tokenize(str: string): string[] {
  const norm = normalizeText(str);
  if (!norm) return [];
  return norm.split(" ").filter(Boolean);
}

/**
 * Strips common bank transaction prefixes/suffixes, terminal IDs, store numbers,
 * telephone numbers, location tags, etc. from merchant descriptions.
 */
export function cleanMerchantName(payee: string): string {
  if (!payee) return "";
  let cleaned = payee.trim();

  // Strip common transaction prefixes added by banks/processors
  const prefixRegexes = [
    /^(pos purchase|pos debit|point of sale|interac e-transfer|e-transfer|interac|pre-?authorized debit|preauth debit|preauth|pad|direct deposit|payroll|bill pmt|bill payment|debit card purchase|checkcard purchase|checkcard|debit card|atm withdrawal|withdrawal|transfer to|transfer from|tfr-to|tfr-fr|payment - thank you|payment thank you|automatic payment|preauth draft)\s*[:\-#]?\s*/i,
    /^(paypal\s*\*|sq\s*\*|tst\s*\*|sp\s*\*|amzn(?: mktp)?(?: [a-z]{2})?\s*\*|amzn\s*\*|uber\s*\*|lyft\s*\*|doordash\s*\*|dd\s*\*|instacart\s*\*|shopify\s*\*|stripe\s*\*|klarna\s*\*)\s*/i,
  ];

  for (const regex of prefixRegexes) {
    cleaned = cleaned.replace(regex, "");
  }

  // Strip trailing phone numbers (e.g., 800-123-4567, 1-800-...)
  cleaned = cleaned.replace(
    /\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g,
    "",
  );

  // Strip store/terminal identifiers (e.g. #1234, STORE 0582, LOC 991, TERM 0023)
  cleaned = cleaned.replace(
    /(?:#\d+|\b(?:store|loc|terminal|term|unit|branch)\s*#?\d+)\b/gi,
    "",
  );

  // Strip postal codes (Canadian: A1A 1A1, US: 5 digits zip)
  cleaned = cleaned.replace(/\b[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d\b/g, "");
  cleaned = cleaned.replace(/\b\d{5}(?:-\d{4})?\b/g, "");

  // Strip common web suffixes
  cleaned = cleaned.replace(
    /\b(www\.)?[a-zA-Z0-9-]+\.(com|ca|org|net|io|co|us)\b/gi,
    "",
  );

  // Strip corporate suffixes at the end
  cleaned = cleaned.replace(
    /\b(inc|corp|corporation|llc|ltd|limited|co|company)\.?$/i,
    "",
  );

  if (/^amzn/i.test(payee) && (!cleaned || /^[a-z0-9*_-]+$/i.test(cleaned))) {
    return "Amazon";
  }

  // Final trim and normalize whitespace
  return cleaned.replace(/\s+/g, " ").trim();
}

/**
 * Computes Damerau-Levenshtein distance (handles insertions, deletions, substitutions, and transpositions).
 */
export function damerauLevenshteinDistance(s1: string, s2: string): number {
  const l1 = s1.length;
  const l2 = s2.length;
  if (l1 === 0) return l2;
  if (l2 === 0) return l1;

  const d: number[][] = [];
  for (let i = 0; i <= l1; i++) {
    d[i] = [];
    d[i][0] = i;
  }
  for (let j = 0; j <= l2; j++) {
    d[0][j] = j;
  }

  for (let i = 1; i <= l1; i++) {
    for (let j = 1; j <= l2; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1, // deletion
        d[i][j - 1] + 1, // insertion
        d[i - 1][j - 1] + cost, // substitution
      );

      // Transposition
      if (
        i > 1 &&
        j > 1 &&
        s1[i - 1] === s2[j - 2] &&
        s1[i - 2] === s2[j - 1]
      ) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }

  return d[l1][l2];
}

/**
 * Computes normalized Damerau-Levenshtein similarity (0.0 to 1.0).
 */
export function damerauLevenshteinSimilarity(s1: string, s2: string): number {
  const maxLen = Math.max(s1.length, s2.length);
  if (maxLen === 0) return 1.0;
  const dist = damerauLevenshteinDistance(s1, s2);
  return Math.max(0, 1 - dist / maxLen);
}

/**
 * Computes Jaro-Winkler similarity (0.0 to 1.0).
 * Particularly effective for short entity names, prefixes, and typos.
 */
export function jaroWinklerSimilarity(
  s1: string,
  s2: string,
  prefixScale: number = 0.1,
): number {
  if (s1 === s2) return 1.0;
  const l1 = s1.length;
  const l2 = s2.length;
  if (l1 === 0 || l2 === 0) return 0.0;

  const matchWindow = Math.floor(Math.max(l1, l2) / 2) - 1;
  const s1Matches = new Array(l1).fill(false);
  const s2Matches = new Array(l2).fill(false);

  let matches = 0;
  for (let i = 0; i < l1; i++) {
    const start = Math.max(0, i - matchWindow);
    const end = Math.min(i + matchWindow + 1, l2);
    for (let j = start; j < end; j++) {
      if (!s2Matches[j] && s1[i] === s2[j]) {
        s1Matches[i] = true;
        s2Matches[j] = true;
        matches++;
        break;
      }
    }
  }

  if (matches === 0) return 0.0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < l1; i++) {
    if (!s1Matches[i]) continue;
    while (!s2Matches[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }

  const jaro =
    (matches / l1 + matches / l2 + (matches - transpositions / 2) / matches) /
    3;

  // Winkler prefix scaling bonus for up to 4 common prefix chars
  let prefix = 0;
  const maxPrefix = Math.min(4, Math.min(l1, l2));
  for (let i = 0; i < maxPrefix; i++) {
    if (s1[i] === s2[i]) prefix++;
    else break;
  }

  return jaro + prefix * prefixScale * (1 - jaro);
}

/**
 * Computes Token Sort Ratio:
 * Normalizes tokens, sorts them alphabetically, and calculates similarity.
 * Perfect for matching "Insurance Auto" with "Auto Insurance".
 */
export function tokenSortSimilarity(s1: string, s2: string): number {
  const t1 = tokenize(s1).sort().join(" ");
  const t2 = tokenize(s2).sort().join(" ");
  if (!t1 && !t2) return 1.0;
  if (!t1 || !t2) return 0.0;
  return jaroWinklerSimilarity(t1, t2);
}

/**
 * Computes Token Set Ratio:
 * Extracts intersection and diff tokens, computing similarity between subsets.
 * Perfect for matching "Home Utilities" with "Utilities - Electricity Home".
 */
export function tokenSetSimilarity(s1: string, s2: string): number {
  const set1 = new Set(tokenize(s1));
  const set2 = new Set(tokenize(s2));

  if (set1.size === 0 && set2.size === 0) return 1.0;
  if (set1.size === 0 || set2.size === 0) return 0.0;

  const intersection = new Set([...set1].filter((x) => set2.has(x)));
  const diff1 = new Set([...set1].filter((x) => !set2.has(x)));
  const diff2 = new Set([...set2].filter((x) => !set1.has(x)));

  const sortedInter = [...intersection].sort().join(" ");
  const sorted1 = [...intersection, ...diff1].sort().join(" ");
  const sorted2 = [...intersection, ...diff2].sort().join(" ");

  if (!sortedInter) {
    return tokenSortSimilarity(s1, s2);
  }

  const sim1 = jaroWinklerSimilarity(sortedInter, sorted1);
  const sim2 = jaroWinklerSimilarity(sortedInter, sorted2);
  const sim3 = jaroWinklerSimilarity(sorted1, sorted2);

  return Math.max(sim1, sim2, sim3);
}

/**
 * Character bi-gram Dice coefficient (Sørensen-Dice).
 */
export function diceCoefficientSimilarity(s1: string, s2: string): number {
  const norm1 = normalizeText(s1).replace(/\s+/g, "");
  const norm2 = normalizeText(s2).replace(/\s+/g, "");
  if (norm1 === norm2) return 1.0;
  if (norm1.length < 2 || norm2.length < 2) return 0.0;

  const bigrams1 = new Map<string, number>();
  for (let i = 0; i < norm1.length - 1; i++) {
    const bg = norm1.substring(i, i + 2);
    bigrams1.set(bg, (bigrams1.get(bg) || 0) + 1);
  }

  let intersection = 0;
  for (let j = 0; j < norm2.length - 1; j++) {
    const bg = norm2.substring(j, j + 2);
    const count = bigrams1.get(bg) || 0;
    if (count > 0) {
      bigrams1.set(bg, count - 1);
      intersection++;
    }
  }

  const total = norm1.length - 1 + norm2.length - 1;
  return (2.0 * intersection) / total;
}

/**
 * Standard Soundex phonetic algorithm.
 */
export function soundex(str: string): string {
  const norm = str.toUpperCase().replace(/[^A-Z]/g, "");
  if (!norm) return "";

  const firstLetter = norm[0];
  const mapping: Record<string, string> = {
    B: "1",
    F: "1",
    P: "1",
    V: "1",
    C: "2",
    G: "2",
    J: "2",
    K: "2",
    Q: "2",
    S: "2",
    X: "2",
    Z: "2",
    D: "3",
    T: "3",
    L: "4",
    M: "5",
    N: "5",
    R: "6",
  };

  let code = firstLetter;
  let prevCode = mapping[firstLetter] || "0";

  for (let i = 1; i < norm.length; i++) {
    const c = norm[i];
    const digit = mapping[c] || "0";
    if (digit !== "0" && digit !== prevCode) {
      code += digit;
      if (code.length === 4) break;
    }
    prevCode = digit;
  }

  return (code + "0000").slice(0, 4);
}

/**
 * Comprehensive fuzzy similarity evaluation between two text strings.
 */
export function calculateFuzzySimilarity(
  str1: string,
  str2: string,
): FuzzyMatchResult {
  const norm1 = normalizeText(str1);
  const norm2 = normalizeText(str2);

  const reasons: string[] = [];

  // Exact normalized match
  if (norm1 === norm2 && norm1.length > 0) {
    return {
      score: 1.0,
      reasons: ["Exact match (case/spacing normalized)"],
      metrics: {
        jaroWinkler: 1.0,
        damerauLevenshtein: 1.0,
        tokenSort: 1.0,
        tokenSet: 1.0,
        diceCoefficient: 1.0,
        isPhoneticMatch: true,
      },
    };
  }

  const jw = jaroWinklerSimilarity(norm1, norm2);
  const dl = damerauLevenshteinSimilarity(norm1, norm2);
  const ts = tokenSortSimilarity(norm1, norm2);
  const tset = tokenSetSimilarity(norm1, norm2);
  const dice = diceCoefficientSimilarity(norm1, norm2);

  // Check phonetic similarity on primary token
  const tokens1 = tokenize(norm1);
  const tokens2 = tokenize(norm2);
  const snd1 = tokens1[0] ? soundex(tokens1[0]) : "";
  const snd2 = tokens2[0] ? soundex(tokens2[0]) : "";
  const isPhoneticMatch = snd1.length > 0 && snd1 === snd2;

  // Check for specific match reasons
  if (ts >= 0.98 && norm1.length > 3) {
    reasons.push("Word order variation");
  } else if (tset >= 0.95 && tokens1.length !== tokens2.length) {
    reasons.push("Sub-phrase containment");
  }

  if (dl >= 0.85 && dl < 1.0) {
    reasons.push(`Minor typo (Levenshtein ${Math.round(dl * 100)}%)`);
  }

  if (jw >= 0.9 && !reasons.includes("Minor typo")) {
    reasons.push(`High prefix & letter similarity (${Math.round(jw * 100)}%)`);
  }

  if (isPhoneticMatch && jw >= 0.7) {
    reasons.push("Sounds alike (phonetic match)");
  }

  // Composite score using weighted ensemble
  // Jaro-Winkler (30%), Token Set (30%), Token Sort (20%), Levenshtein (20%)
  let composite = 0.3 * jw + 0.3 * tset + 0.2 * ts + 0.2 * dl;

  // If token sort is a complete match (same words in different order), boost composite
  if (ts >= 0.99 && tokens1.length > 1) {
    composite = Math.max(composite, 0.96);
  }

  // Bonus for phonetic match if similarity is already substantial
  if (isPhoneticMatch && composite >= 0.65) {
    composite = Math.min(1.0, composite + 0.05);
  }

  // Substring containment bonus (e.g. "Insurance" inside "Car Insurance")
  if (
    (norm1.includes(norm2) || norm2.includes(norm1)) &&
    Math.min(norm1.length, norm2.length) >= 4
  ) {
    composite = Math.max(composite, 0.82);
    if (!reasons.some((r) => r.includes("Sub-phrase"))) {
      reasons.push("Direct substring match");
    }
  }

  return {
    score: Math.min(1.0, Math.max(0.0, composite)),
    reasons: reasons.length > 0 ? reasons : ["General fuzzy similarity"],
    metrics: {
      jaroWinkler: Math.round(jw * 1000) / 1000,
      damerauLevenshtein: Math.round(dl * 1000) / 1000,
      tokenSort: Math.round(ts * 1000) / 1000,
      tokenSet: Math.round(tset * 1000) / 1000,
      diceCoefficient: Math.round(dice * 1000) / 1000,
      isPhoneticMatch,
    },
  };
}

// ============================================================================
// Category Deduplication (category:subcategory hierarchy aware)
// ============================================================================

export interface CategoryItem {
  id: string;
  name: string;
  group: string;
  type: string;
  isSystem?: boolean;
}

export interface ParsedCategoryPath {
  category: string; // The parent category (e.g. "Food", "Utilities", "Auto")
  subcategory: string; // The subcategory (e.g. "Groceries", "Electric", "Gas")
  fullPath: string; // Formatted as "category:subcategory" (e.g. "Food:Groceries")
}

/**
 * Parses and formats a category into category:subcategory components.
 * Handles both "Group" + "Name", and direct "Category:Subcategory" strings.
 */
export function parseCategoryPath(cat: {
  name: string;
  group?: string;
}): ParsedCategoryPath {
  const rawName = (cat.name || "").trim();
  const rawGroup = (cat.group || "").trim();

  // If the name itself already contains a colon (e.g. "Food:Groceries" or "Auto:Insurance")
  if (rawName.includes(":")) {
    const parts = rawName.split(":").map((p) => p.trim());
    const parent = parts[0] || rawGroup || "General";
    const sub = parts.slice(1).join(":").trim() || parent;
    return {
      category: parent,
      subcategory: sub,
      fullPath: `${parent}:${sub}`,
    };
  }

  // If group is set and distinct from name
  if (
    rawGroup &&
    rawGroup.toLowerCase() !== "general" &&
    rawGroup !== rawName
  ) {
    return {
      category: rawGroup,
      subcategory: rawName,
      fullPath: `${rawGroup}:${rawName}`,
    };
  }

  // If group is 'General' or empty, use group as parent and name as subcategory
  const parent = rawGroup || "General";
  return {
    category: parent,
    subcategory: rawName || "General",
    fullPath: `${parent}:${rawName || "General"}`,
  };
}

export interface CategoryDuplicateSuggestion {
  id: string; // unique key for suggestion pair
  categoryA: CategoryItem;
  categoryB: CategoryItem;
  parsedA: ParsedCategoryPath;
  parsedB: ParsedCategoryPath;
  similarity: number; // 0.0 - 1.0 (or percentage)
  reasons: string[];
  suggestedTargetId: string; // The recommended category to KEEP
  suggestedSourceId: string; // The recommended category to MERGE & DELETE
  sameGroup: boolean;
  sameType: boolean;
  isSameParentCategory: boolean;
  isExactSubcategoryMatch: boolean;
  usageA?: number;
  usageB?: number;
}

export interface CategoryDedupOptions {
  threshold?: number; // default 0.72
  sameTypeOnly?: boolean; // default true
  categoryUsageMap?: Record<string, number>; // id -> total transactions/splits/rules using this category
  allowCrossCategorySubcategories?: boolean; // default false (only match if parent category is same or similar)
}

/**
 * Analyzes categories to identify potential duplicate pairs and recommend mergers
 * at the sub-category level (accounting for category:subcategory hierarchy).
 */
export function findDuplicateCategories(
  categories: CategoryItem[],
  options: CategoryDedupOptions = {},
): CategoryDuplicateSuggestion[] {
  const threshold = options.threshold ?? 0.72;
  const sameTypeOnly = options.sameTypeOnly ?? true;
  const usageMap = options.categoryUsageMap || {};
  const allowCrossCategory = options.allowCrossCategorySubcategories ?? false;

  const suggestions: CategoryDuplicateSuggestion[] = [];

  for (let i = 0; i < categories.length; i++) {
    const c1 = categories[i];
    const p1 = parseCategoryPath(c1);

    for (let j = i + 1; j < categories.length; j++) {
      const c2 = categories[j];
      const p2 = parseCategoryPath(c2);

      // Skip if type mismatch when sameTypeOnly is true
      const sameType = c1.type === c2.type;
      if (sameTypeOnly && !sameType) continue;

      const normParent1 = normalizeText(p1.category);
      const normParent2 = normalizeText(p2.category);
      const isSameParentCategory =
        normParent1 === normParent2 && normParent1.length > 0;

      const normSub1 = normalizeText(p1.subcategory);
      const normSub2 = normalizeText(p2.subcategory);
      const isExactSubcategoryMatch =
        normSub1 === normSub2 && normSub1.length > 0;

      // 1. Identical full path (e.g. "Food:Groceries" and "Food:Groceries" via different formats)
      if (p1.fullPath.toLowerCase() === p2.fullPath.toLowerCase()) {
        const usage1 = usageMap[c1.id] || 0;
        const usage2 = usageMap[c2.id] || 0;

        let targetId = c1.id;
        let sourceId = c2.id;
        if (c2.isSystem && !c1.isSystem) {
          targetId = c2.id;
          sourceId = c1.id;
        } else if (!c1.isSystem && !c2.isSystem && usage2 > usage1) {
          targetId = c2.id;
          sourceId = c1.id;
        }

        suggestions.push({
          id: `${c1.id}_${c2.id}`,
          categoryA: c1,
          categoryB: c2,
          parsedA: p1,
          parsedB: p2,
          similarity: 1.0,
          reasons: ["Identical category:subcategory path"],
          suggestedTargetId: targetId,
          suggestedSourceId: sourceId,
          sameGroup: isSameParentCategory,
          sameType,
          isSameParentCategory,
          isExactSubcategoryMatch: true,
          usageA: usage1,
          usageB: usage2,
        });
        continue;
      }

      // Compute subcategory fuzzy similarity
      const subMatch = calculateFuzzySimilarity(p1.subcategory, p2.subcategory);
      // Compute parent category fuzzy similarity
      const parentMatch = isSameParentCategory
        ? { score: 1.0, reasons: [] }
        : calculateFuzzySimilarity(p1.category, p2.category);

      let finalScore = 0;
      const reasons: string[] = [];

      if (isSameParentCategory) {
        // CASE A: Exactly same parent category (e.g. Food:Groceries vs Food:Grocery)
        // Deduplicate at the subcategory level within this category
        if (isExactSubcategoryMatch) {
          finalScore = 1.0;
          reasons.push(`Exact duplicate subcategory in "${p1.category}"`);
        } else if (subMatch.score >= threshold) {
          finalScore = Math.min(1.0, subMatch.score + 0.05);
          reasons.push(`Subcategory variation in "${p1.category}"`);
          reasons.push(...subMatch.reasons);
        }
      } else if (parentMatch.score >= 0.65) {
        // CASE B: Equivalent or very similar parent categories (e.g. Food & Dining:Groceries vs Food:Groceries)
        if (isExactSubcategoryMatch) {
          finalScore = Math.min(
            1.0,
            0.65 * 1.0 + 0.35 * parentMatch.score + 0.05,
          );
          reasons.push(
            `Exact subcategory "${p1.subcategory}" across similar categories (${p1.category} ↔ ${p2.category})`,
          );
        } else if (subMatch.score >= threshold) {
          finalScore = 0.65 * subMatch.score + 0.35 * parentMatch.score;
          reasons.push(
            `Subcategory variation (${p1.subcategory} ↔ ${p2.subcategory})`,
          );
          reasons.push(
            `Similar parent categories (${p1.category} ↔ ${p2.category})`,
          );
        }
      } else if (allowCrossCategory) {
        // CASE C: Different parent categories (only if explicitly enabled)
        if (isExactSubcategoryMatch) {
          finalScore = 0.7;
          reasons.push(
            `Identical subcategory across different categories (${p1.category} vs ${p2.category})`,
          );
        }
      }

      if (finalScore >= threshold) {
        const usage1 = usageMap[c1.id] || 0;
        const usage2 = usageMap[c2.id] || 0;

        // Recommendation logic for which category to KEEP:
        // 1. System category cannot be deleted
        // 2. Keep the one with higher usage count
        // 3. Keep shorter / cleaner subcategory name
        let targetId = c1.id;
        let sourceId = c2.id;

        if (c2.isSystem && !c1.isSystem) {
          targetId = c2.id;
          sourceId = c1.id;
        } else if (!c1.isSystem && !c2.isSystem) {
          if (usage2 > usage1) {
            targetId = c2.id;
            sourceId = c1.id;
          } else if (usage1 === usage2) {
            if (p2.subcategory.length < p1.subcategory.length) {
              targetId = c2.id;
              sourceId = c1.id;
            }
          }
        }

        suggestions.push({
          id: `${c1.id}_${c2.id}`,
          categoryA: c1,
          categoryB: c2,
          parsedA: p1,
          parsedB: p2,
          similarity: Math.round(finalScore * 100) / 100,
          reasons: Array.from(new Set(reasons)),
          suggestedTargetId: targetId,
          suggestedSourceId: sourceId,
          sameGroup: isSameParentCategory,
          sameType,
          isSameParentCategory,
          isExactSubcategoryMatch,
          usageA: usage1,
          usageB: usage2,
        });
      }
    }
  }

  // Sort suggestions by highest similarity first
  return suggestions.sort((a, b) => b.similarity - a.similarity);
}

// ============================================================================
// Transaction Deduplication & Matching
// ============================================================================

export interface TransactionDedupCandidate {
  id: string;
  accountId: string;
  date: string;
  amount: number;
  payee?: string;
  type?: string;
  status?: string;
  categoryId?: string | null;
  memo?: string | null;
  createdAt?: string;
  isSplit?: boolean;
}

export interface TransactionDuplicateGroup<
  T extends TransactionDedupCandidate = TransactionDedupCandidate,
> {
  id: string;
  transactions: T[];
  recommendedKeepId: string;
  recommendedDeleteIds: string[];
  similarity: number; // 0.0 - 1.0
  reasons: string[];
  isCrossAccount: boolean;
}

export interface TransactionDedupOptions {
  /**
   * By default, deduplication is done strictly within the same account.
   * If true, enables deduplication across multiple accounts.
   */
  crossAccount?: boolean;
  dateToleranceDays?: number; // default 3
  amountTolerance?: number; // default 0.01 (cents)
  similarityThreshold?: number; // default 0.72
}

/**
 * Calculates calendar difference in days between two YYYY-MM-DD or ISO dates.
 */
export function getDaysDifference(d1: string, d2: string): number {
  if (!d1 || !d2) return 999;
  const time1 = new Date(d1.slice(0, 10)).getTime();
  const time2 = new Date(d2.slice(0, 10)).getTime();
  if (isNaN(time1) || isNaN(time2)) return 999;
  return Math.abs(time1 - time2) / (1000 * 60 * 60 * 24);
}

/**
 * Evaluates duplicate similarity between two transactions.
 */
export function evaluateTransactionPair(
  t1: TransactionDedupCandidate,
  t2: TransactionDedupCandidate,
  dateToleranceDays: number = 3,
  amountTolerance: number = 0.01,
): { isMatch: boolean; similarity: number; reasons: string[] } {
  // 1. Amount sign & magnitude check (never treat a +$100 refund as duplicate of a -$100 charge)
  if ((t1.amount > 0 && t2.amount < 0) || (t1.amount < 0 && t2.amount > 0)) {
    return { isMatch: false, similarity: 0, reasons: [] };
  }
  const a1 = Math.abs(t1.amount);
  const a2 = Math.abs(t2.amount);
  const amountDiff = Math.abs(a1 - a2);

  if (amountDiff > amountTolerance) {
    return { isMatch: false, similarity: 0, reasons: [] };
  }

  // 2. Date check
  const daysDiff = getDaysDifference(t1.date, t2.date);
  if (daysDiff > dateToleranceDays) {
    return { isMatch: false, similarity: 0, reasons: [] };
  }

  const reasons: string[] = [];

  // Amount score
  let amountScore = 1.0;
  if (amountDiff > 0.001) {
    amountScore = 0.95;
    reasons.push(`Amount matches within $${amountDiff.toFixed(2)}`);
  } else {
    reasons.push("Exact amount match");
  }

  // Date score
  let dateScore = 1.0;
  if (daysDiff === 0) {
    reasons.push("Same date");
  } else {
    dateScore = Math.max(0.5, 1.0 - (daysDiff / (dateToleranceDays + 1)) * 0.4);
    reasons.push(`Dates within ${Math.round(daysDiff)} day(s)`);
  }

  // Payee / description fuzzy match
  const raw1 = t1.payee || t1.type || "";
  const raw2 = t2.payee || t2.type || "";
  const clean1 = cleanMerchantName(raw1);
  const clean2 = cleanMerchantName(raw2);

  let payeeScore = 1.0;
  if (clean1 && clean2) {
    const fuzzy = calculateFuzzySimilarity(clean1, clean2);
    payeeScore = fuzzy.score;
    if (fuzzy.reasons.length > 0) {
      reasons.push(...fuzzy.reasons);
    }
  } else if (raw1 && raw2) {
    const fuzzy = calculateFuzzySimilarity(raw1, raw2);
    payeeScore = fuzzy.score;
  }

  // Overall combined score:
  // Amount (45%), Date (25%), Payee (30%)
  const combined = 0.45 * amountScore + 0.25 * dateScore + 0.3 * payeeScore;

  return {
    isMatch: combined >= 0.7 && payeeScore >= 0.6,
    similarity: Math.round(combined * 100) / 100,
    reasons: Array.from(new Set(reasons)),
  };
}

/**
 * Selects the optimal transaction to KEEP from a duplicate set.
 * Heuristic priority:
 * 1. Reconciled > Cleared > Pending / Imported
 * 2. Has Category > Uncategorized
 * 3. Split transaction > Non-split
 * 4. Has memo / notes > Empty
 * 5. Older creation timestamp (original) > Newly imported
 */
export function pickRecommendedKeepTransaction<
  T extends TransactionDedupCandidate,
>(txs: T[]): T {
  const scoreTx = (t: T): number => {
    let score = 0;
    // Status preference
    if (t.status === "reconciled") score += 1000;
    else if (t.status === "cleared") score += 500;
    else if (t.status === "pending") score += 200;
    else if (t.status === "imported") score += 100;

    // Has category
    if (t.categoryId) score += 50;

    // Split transaction has user-entered details
    if (t.isSplit) score += 30;

    // Has user memo
    if (t.memo && t.memo.trim().length > 0) score += 20;

    // Prefer older transaction (first recorded)
    if (t.createdAt) {
      const createdTime = new Date(t.createdAt).getTime();
      if (!isNaN(createdTime)) {
        // slight subtraction for newer dates
        score -= createdTime / 1e13;
      }
    }

    return score;
  };

  let best = txs[0];
  let bestScore = scoreTx(best);

  for (let i = 1; i < txs.length; i++) {
    const s = scoreTx(txs[i]);
    if (s > bestScore) {
      best = txs[i];
      bestScore = s;
    }
  }

  return best;
}

/**
 * Identifies duplicate transaction clusters within an account or optionally across multiple accounts.
 */
export function findDuplicateTransactions<T extends TransactionDedupCandidate>(
  transactions: T[],
  options: TransactionDedupOptions = {},
): TransactionDuplicateGroup<T>[] {
  const crossAccount = options.crossAccount ?? false;
  const dateTolerance = options.dateToleranceDays ?? 3;
  const amountTolerance = options.amountTolerance ?? 0.01;
  const similarityThreshold = options.similarityThreshold ?? 0.7;

  if (transactions.length < 2) return [];

  // Group by account if not crossAccount
  const partitions: T[][] = [];
  if (!crossAccount) {
    const accountMap = new Map<string, T[]>();
    for (const t of transactions) {
      let list = accountMap.get(t.accountId);
      if (!list) {
        list = [];
        accountMap.set(t.accountId, list);
      }
      list.push(t);
    }
    partitions.push(...Array.from(accountMap.values()));
  } else {
    partitions.push(transactions);
  }

  const resultGroups: TransactionDuplicateGroup<T>[] = [];

  for (const list of partitions) {
    // Sort chronologically
    const sorted = [...list].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
    const visited = new Set<string>();

    for (let i = 0; i < sorted.length; i++) {
      const t1 = sorted[i];
      if (visited.has(t1.id)) continue;

      const group: T[] = [t1];
      const matchReasons: string[] = [];
      let totalSim = 1.0;

      for (let j = i + 1; j < sorted.length; j++) {
        const t2 = sorted[j];
        if (visited.has(t2.id)) continue;

        // Date sanity cutoff
        const days = getDaysDifference(t1.date, t2.date);
        if (days > dateTolerance) {
          // Since sorted by date, break early if far in future
          if (
            new Date(t2.date).getTime() - new Date(t1.date).getTime() >
            (dateTolerance + 2) * 86400000
          ) {
            break;
          }
        }

        const evalResult = evaluateTransactionPair(
          t1,
          t2,
          dateTolerance,
          amountTolerance,
        );
        if (
          evalResult.isMatch &&
          evalResult.similarity >= similarityThreshold
        ) {
          group.push(t2);
          visited.add(t2.id);
          matchReasons.push(...evalResult.reasons);
          totalSim = Math.min(totalSim, evalResult.similarity);
        }
      }

      if (group.length > 1) {
        visited.add(t1.id);
        const recommendedKeep = pickRecommendedKeepTransaction(group);
        const recommendedDeleteIds = group
          .filter((t) => t.id !== recommendedKeep.id)
          .map((t) => t.id);

        const isCross = group.some((t) => t.accountId !== group[0].accountId);

        resultGroups.push({
          id: `dup_group_${t1.id}`,
          transactions: group,
          recommendedKeepId: recommendedKeep.id,
          recommendedDeleteIds,
          similarity: totalSim,
          reasons: Array.from(new Set(matchReasons)),
          isCrossAccount: isCross,
        });
      }
    }
  }

  return resultGroups;
}

/**
 * Matches an incoming imported transaction against existing transactions.
 * Returns duplicate flag, matched transaction, similarity score, and human-readable explanation.
 */
export function matchImportTransaction<T extends TransactionDedupCandidate>(
  incoming: { date: string; amount: number; payee: string; accountId?: string },
  existing: T[],
  options: {
    dateToleranceDays?: number;
    amountTolerance?: number;
    similarityThreshold?: number;
  } = {},
): {
  isDuplicate: boolean;
  matchedTransaction?: T;
  similarity: number;
  reason?: string;
} {
  const dateTolerance = options.dateToleranceDays ?? 2;
  const amountTolerance = options.amountTolerance ?? 0.01;
  const threshold = options.similarityThreshold ?? 0.75;

  let bestMatch: T | undefined;
  let bestSim = 0;
  let bestReasons: string[] = [];

  for (const t of existing) {
    const evalResult = evaluateTransactionPair(
      {
        id: "incoming",
        accountId: incoming.accountId || "",
        date: incoming.date,
        amount: incoming.amount,
        payee: incoming.payee,
      },
      t,
      dateTolerance,
      amountTolerance,
    );

    if (evalResult.isMatch && evalResult.similarity > bestSim) {
      bestSim = evalResult.similarity;
      bestMatch = t;
      bestReasons = evalResult.reasons;
    }
  }

  if (bestMatch && bestSim >= threshold) {
    const reasonText =
      bestReasons.length > 0
        ? bestReasons.join(", ")
        : "Amount, date and merchant match";
    return {
      isDuplicate: true,
      matchedTransaction: bestMatch,
      similarity: bestSim,
      reason: `${Math.round(bestSim * 100)}% match: ${bestMatch.date} - ${bestMatch.payee || "Transaction"} (${bestMatch.amount}) [${reasonText}]`,
    };
  }

  return {
    isDuplicate: false,
    similarity: 0,
  };
}
