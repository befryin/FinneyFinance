import assert from "node:assert/strict";
import {
  normalizeText,
  cleanMerchantName,
  jaroWinklerSimilarity,
  damerauLevenshteinSimilarity,
  tokenSortSimilarity,
  tokenSetSimilarity,
  calculateFuzzySimilarity,
  parseCategoryPath,
  findDuplicateCategories,
  findDuplicateTransactions,
  matchImportTransaction,
  pickRecommendedKeepTransaction,
} from "../src/deduplication.ts";

console.log("--- Starting Deduplication & Fuzzy Logic Tests ---");

// 0. Category path parsing (category:subcategory)
{
  const p1 = parseCategoryPath({ name: "Groceries", group: "Food" });
  assert.equal(p1.category, "Food");
  assert.equal(p1.subcategory, "Groceries");
  assert.equal(p1.fullPath, "Food:Groceries");

  const p2 = parseCategoryPath({ name: "Food:Groceries", group: "General" });
  assert.equal(p2.category, "Food");
  assert.equal(p2.subcategory, "Groceries");
  assert.equal(p2.fullPath, "Food:Groceries");

  const p3 = parseCategoryPath({ name: "Auto:Car Insurance", group: "Auto" });
  assert.equal(p3.category, "Auto");
  assert.equal(p3.subcategory, "Car Insurance");
  assert.equal(p3.fullPath, "Auto:Car Insurance");

  console.log("✓ parseCategoryPath tests passed");
}

// 1. Text normalization tests
{
  assert.equal(normalizeText("Food & Dining!"), "food and dining");
  assert.equal(normalizeText("Café / Coffee"), "cafe coffee");
  assert.equal(normalizeText("Auto-Insurance..."), "auto insurance");
  console.log("✓ normalizeText tests passed");
}

// 2. Merchant cleaning tests
{
  assert.equal(cleanMerchantName("SQ *COFFEE SHOP #1234"), "COFFEE SHOP");
  assert.equal(
    cleanMerchantName("POS PURCHASE STARBUCKS #0491 TORONTO ON"),
    "STARBUCKS TORONTO ON",
  );
  assert.equal(cleanMerchantName("PAYPAL *UBER TRIP CA"), "UBER TRIP CA");
  assert.equal(cleanMerchantName("AMZN MKTP US*1A2B3C"), "Amazon");
  assert.equal(cleanMerchantName("INTERAC E-TRANSFER JOHN DOE"), "JOHN DOE");
  console.log("✓ cleanMerchantName tests passed");
}

// 3. String distance & similarity tests
{
  // Jaro-Winkler
  const jw1 = jaroWinklerSimilarity("groceries", "groceries");
  assert.equal(jw1, 1.0);
  const jw2 = jaroWinklerSimilarity("dixon", "dicksonx");
  assert.ok(jw2 > 0.8, `Expected > 0.80, got ${jw2}`);

  // Damerau-Levenshtein
  const dl1 = damerauLevenshteinSimilarity("internet", "intrnet");
  assert.ok(dl1 > 0.85);

  // Transposition in Damerau-Levenshtein
  const dlTrans = damerauLevenshteinSimilarity("costco", "csotco");
  assert.ok(dlTrans > 0.8);

  // Token sort
  const ts1 = tokenSortSimilarity("Auto Insurance", "Insurance Auto");
  assert.equal(ts1, 1.0);

  // Token set
  const tset1 = tokenSetSimilarity("Personal Care", "Care Personal Store");
  assert.ok(tset1 > 0.85);

  console.log("✓ Similarity metrics tests passed");
}

// 4. Comprehensive fuzzy comparison
{
  const res1 = calculateFuzzySimilarity("Food & Dining", "Food and Dining");
  assert.equal(res1.score, 1.0);

  const res2 = calculateFuzzySimilarity("Groceries", "Grocery");
  assert.ok(
    res2.score > 0.85,
    `Expected Groceries/Grocery > 0.85, got ${res2.score}`,
  );

  const res3 = calculateFuzzySimilarity(
    "Streaming Services",
    "Services Streaming",
  );
  assert.ok(res3.score > 0.95);
  assert.ok(res3.reasons.some((r) => r.includes("Word order")));

  console.log("✓ calculateFuzzySimilarity tests passed");
}

// 5. Category duplicate detection & recommendation
{
  const testCategories = [
    { id: "cat1", name: "Groceries", group: "Food", type: "Expense" },
    { id: "cat2", name: "Grocery", group: "Food", type: "Expense" },
    { id: "cat3", name: "Electric Bill", group: "Utilities", type: "Expense" },
    {
      id: "cat4",
      name: "Bill - Electric",
      group: "Utilities",
      type: "Expense",
    },
    { id: "cat5", name: "Salary", group: "Income", type: "Income" },
  ];

  const usageMap = {
    cat1: 150, // Groceries used 150 times
    cat2: 2, // Grocery used only 2 times
    cat3: 5,
    cat4: 40,
  };

  const dups = findDuplicateCategories(testCategories, {
    threshold: 0.75,
    categoryUsageMap: usageMap,
  });

  assert.ok(
    dups.length >= 2,
    `Expected at least 2 duplicate pairs, got ${dups.length}`,
  );

  // Verify Groceries vs Grocery
  const grocPair = dups.find(
    (d) =>
      (d.categoryA.id === "cat1" && d.categoryB.id === "cat2") ||
      (d.categoryA.id === "cat2" && d.categoryB.id === "cat1"),
  );
  assert.ok(grocPair, "Groceries pair found");
  assert.equal(
    grocPair.suggestedTargetId,
    "cat1",
    "Should recommend keeping higher-usage cat1 (Groceries)",
  );
  assert.equal(
    grocPair.suggestedSourceId,
    "cat2",
    "Should recommend merging cat2 (Grocery)",
  );

  // Verify Electric Bill vs Bill - Electric
  const elecPair = dups.find(
    (d) =>
      (d.categoryA.id === "cat3" && d.categoryB.id === "cat4") ||
      (d.categoryA.id === "cat4" && d.categoryB.id === "cat3"),
  );
  assert.ok(elecPair, "Electric pair found");
  assert.equal(
    elecPair.suggestedTargetId,
    "cat4",
    "Should recommend keeping cat4 with 40 transactions",
  );
  assert.equal(grocPair.isSameParentCategory, true);
  assert.equal(grocPair.parsedA.fullPath, "Food:Groceries");
  assert.equal(grocPair.parsedB.fullPath, "Food:Grocery");

  // Verify that different parent categories with same subcategory are NOT falsely flagged as duplicates
  const crossCats = [
    { id: "p1", name: "Food", group: "Pet", type: "Expense" },
    { id: "h1", name: "Food", group: "Household", type: "Expense" },
    { id: "f1", name: "Groceries", group: "Food & Dining", type: "Expense" },
    { id: "f2", name: "Groceries", group: "Food", type: "Expense" },
  ];
  const crossDups = findDuplicateCategories(crossCats, { threshold: 0.75 });

  // Pet:Food vs Household:Food should NOT be suggested
  const falsePetMatch = crossDups.find(
    (d) =>
      (d.categoryA.id === "p1" && d.categoryB.id === "h1") ||
      (d.categoryA.id === "h1" && d.categoryB.id === "p1"),
  );
  assert.equal(
    falsePetMatch,
    undefined,
    "Different parent categories should not match even if subcategory name is identical",
  );

  // Food & Dining:Groceries vs Food:Groceries SHOULD be matched
  const crossGroupMatch = crossDups.find(
    (d) =>
      (d.categoryA.id === "f1" && d.categoryB.id === "f2") ||
      (d.categoryA.id === "f2" && d.categoryB.id === "f1"),
  );
  assert.ok(
    crossGroupMatch,
    "Equivalent parent categories with same subcategory should match",
  );
  assert.equal(crossGroupMatch.isExactSubcategoryMatch, true);

  console.log("✓ findDuplicateCategories tests passed");
}

// 6. Transaction deduplication (within accounts and cross-account)
{
  const txs = [
    // Duplicate pair in Account A
    {
      id: "tx1",
      accountId: "acc_checking",
      date: "2026-05-10",
      amount: -45.5,
      payee: "Costco Wholesale",
      status: "reconciled",
      categoryId: "cat1",
    },
    {
      id: "tx2",
      accountId: "acc_checking",
      date: "2026-05-11",
      amount: -45.5,
      payee: "COSTCO WHOLESALE #102",
      status: "imported",
      categoryId: null,
    },

    // Duplicate transaction in Account B (different account!)
    {
      id: "tx3",
      accountId: "acc_credit_card",
      date: "2026-05-10",
      amount: -45.5,
      payee: "Costco Wholesale",
      status: "cleared",
    },

    // Unique transaction
    {
      id: "tx4",
      accountId: "acc_checking",
      date: "2026-05-15",
      amount: -12.0,
      payee: "Starbucks",
      status: "cleared",
    },
  ];

  // Default: within accounts only
  const withinAccountGroups = findDuplicateTransactions(txs, {
    crossAccount: false,
  });
  assert.equal(
    withinAccountGroups.length,
    1,
    "Within account should only find 1 group in acc_checking",
  );
  assert.equal(withinAccountGroups[0].transactions.length, 2);
  assert.equal(
    withinAccountGroups[0].recommendedKeepId,
    "tx1",
    "Should keep reconciled transaction tx1",
  );
  assert.deepEqual(
    withinAccountGroups[0].recommendedDeleteIds,
    ["tx2"],
    "Should mark tx2 for deletion",
  );
  assert.equal(withinAccountGroups[0].isCrossAccount, false);

  // Cross-account option: across multiple accounts
  const crossAccountGroups = findDuplicateTransactions(txs, {
    crossAccount: true,
  });
  assert.equal(
    crossAccountGroups.length,
    1,
    "Cross-account should find 1 group with all 3 Costco transactions",
  );
  assert.equal(crossAccountGroups[0].transactions.length, 3);
  assert.equal(
    crossAccountGroups[0].recommendedKeepId,
    "tx1",
    "Should still keep reconciled transaction tx1",
  );
  assert.equal(crossAccountGroups[0].isCrossAccount, true);

  console.log(
    "✓ findDuplicateTransactions (within & cross account) tests passed",
  );
}

// 7. Import matching tests
{
  const existing = [
    {
      id: "tx10",
      accountId: "acc1",
      date: "2026-04-01",
      amount: -24.99,
      payee: "NETFLIX.COM",
    },
  ];

  const incomingMatch = matchImportTransaction(
    {
      date: "2026-04-02",
      amount: -24.99,
      payee: "Netflix Monthly Subscription",
    },
    existing,
    { dateToleranceDays: 3 },
  );

  assert.ok(incomingMatch.isDuplicate, "Should detect duplicate during import");
  assert.ok(incomingMatch.similarity >= 0.75);
  assert.ok(incomingMatch.reason?.includes("match"));

  const incomingNonMatch = matchImportTransaction(
    { date: "2026-04-02", amount: -99.99, payee: "Different Store" },
    existing,
  );
  assert.equal(incomingNonMatch.isDuplicate, false);

  // Opposite sign (+24.99 refund vs -24.99 charge) must NOT be flagged as duplicate
  const refundSameMagnitude = matchImportTransaction(
    { date: "2026-04-01", amount: 24.99, payee: "NETFLIX.COM" },
    existing,
    { dateToleranceDays: 3 },
  );
  assert.equal(refundSameMagnitude.isDuplicate, false, "Refund (+$24.99) must not match charge (-$24.99)");

  console.log("✓ matchImportTransaction tests passed");
}

console.log("--- ALL DEDUPLICATION TESTS PASSED SUCCESSFULLY ---");
