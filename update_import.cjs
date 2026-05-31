const fs = require('fs');

let importCode = fs.readFileSync('artifacts/finance-tracker/src/pages/Import.tsx', 'utf8');

// 1. Add to APP_FIELDS
importCode = importCode.replace(
  `{ key: 'currency', label: 'Currency', required: false },`,
  `{ key: 'currency', label: 'Currency', required: false },
  { key: 'targetCurrency', label: 'Target Currency', required: false },
  { key: 'targetAmount', label: 'Target Amount (Received)', required: false },`
);

// 2. Add to ParsedRow type
importCode = importCode.replace(
  `currency: 'CAD' | 'USD';\n  notes?: string;`,
  `currency: 'CAD' | 'USD'; targetCurrency?: string; targetAmount?: number;\n  notes?: string;`
);

// 3. Extract in buildPreview()
importCode = importCode.replace(
  `const currency = (mapping.currency ? r[mapping.currency] : 'CAD') as 'CAD' | 'USD';`,
  `const currency = (mapping.currency ? r[mapping.currency] : 'CAD') as 'CAD' | 'USD';
      const targetCurrency = mapping.targetCurrency ? r[mapping.targetCurrency] : undefined;
      const targetAmountStr = mapping.targetAmount ? r[mapping.targetAmount]?.replace(/[$,]/g, '') : undefined;
      const targetAmount = targetAmountStr ? parseFloat(targetAmountStr) : undefined;`
);

// 4. Return in buildPreview()
importCode = importCode.replace(
  `return { originalIndex: i + 2, date, type: typeStr, amount: Math.abs(amountRaw), symbol, securityName: secName, shares, price, commission, currency, notes, classification, splitRatio, valid: !error, error, isNewSecurity };`,
  `return { originalIndex: i + 2, date, type: typeStr, amount: Math.abs(amountRaw), symbol, securityName: secName, shares, price, commission, currency, targetCurrency, targetAmount, notes, classification, splitRatio, valid: !error, error, isNewSecurity };`
);

// 5. Build transaction in doImport()
// I need to add targetCurrency and targetAmount to the mapped transaction object.
// We'll insert it right after currency.
const importTxStr = `currency: r.currency || 'CAD',
        classification: r.classification,`;
const importTxStrNew = `currency: r.currency || 'CAD',
        targetCurrency: r.targetCurrency,
        targetAmount: r.targetAmount,
        classification: r.classification,`;

importCode = importCode.replace(importTxStr, importTxStrNew);

fs.writeFileSync('artifacts/finance-tracker/src/pages/Import.tsx', importCode);
