const fs = require('fs');
const path = require('path');

const pagesDir = path.join(__dirname, 'src', 'pages');
const files = fs.readdirSync(pagesDir).filter(f => f.endsWith('.tsx'));

for (const file of files) {
  const filePath = path.join(pagesDir, file);
  let content = fs.readFileSync(filePath, 'utf8');

  if (content.includes('useLiveQuery')) {
    content = content.replace(/import \{ useLiveQuery \} from 'dexie-react-hooks';/g, 
      `import { usePortfolios, useAccounts, useHoldings, useSecurities, usePrices, useTransactions, useContributions, useCategories, useLedgerTransactions, useLedgerSplits, useRules, useDistributionImports } from '../hooks/useFinanceData';`);
    
    // Replace useLiveQuery lines
    content = content.replace(/useLiveQuery\(\(\) => db\.portfolios\.toArray\(\), \[\]\)/g, "usePortfolios().data || []");
    content = content.replace(/useLiveQuery\(\(\) => db\.accounts\.toArray\(\), \[\]\)/g, "useAccounts().data || []");
    content = content.replace(/useLiveQuery\(\(\) => db\.holdings\.toArray\(\), \[\]\)/g, "useHoldings().data || []");
    content = content.replace(/useLiveQuery\(\(\) => db\.securities\.toArray\(\), \[\]\)/g, "useSecurities().data || []");
    content = content.replace(/useLiveQuery\(\(\) => db\.priceCache\.toArray\(\), \[\]\)/g, "usePrices().data || []");
    content = content.replace(/useLiveQuery\(\(\) => db\.contributionRecords\.toArray\(\), \[\]\)/g, "useContributions().data || []");
    content = content.replace(/useLiveQuery\(\(\) => db\.expenseCategories\.toArray\(\), \[\]\)/g, "useCategories().data || []");
    content = content.replace(/useLiveQuery\(\(\) => db\.ledgerTransactions\.toArray\(\), \[\]\)/g, "useLedgerTransactions().data || []");
    content = content.replace(/useLiveQuery\(\(\) => db\.ledgerSplits\.toArray\(\), \[\]\)/g, "useLedgerSplits().data || []");
    content = content.replace(/useLiveQuery\(\(\) => db\.autoCategoryRules\.toArray\(\), \[\]\)/g, "useRules().data || []");
    content = content.replace(/useLiveQuery\(\(\) => db\.transactions\.toArray\(\), \[\]\)/g, "useTransactions('all').data || []");
    content = content.replace(/useLiveQuery\(\(\) => db\.transactions\.orderBy\('date'\)\.reverse\(\)\.toArray\(\), \[\]\)/g, "useTransactions('all').data || []");
    content = content.replace(/useLiveQuery\(\(\) =>\s*db\.transactions\s*\.where\('accountId'\)\.equals\(accountId\)\s*\.reverse\(\)\.toArray\(\),\s*\[accountId\]\)/g, "useTransactions(accountId).data || []");

    // Catch multiline or specific ones
    content = content.replace(/useLiveQuery\(\(\) =>\s*db\.transactions\.toArray\(\),\s*\[\]\)/g, "useTransactions('all').data || []");
    content = content.replace(/useLiveQuery\(\(\) =>\s*db\.distributionImports\.where\('status'\)\.equals\('pending'\)\.toArray\(\),\s*\[\]\)/g, "useDistributionImports('pending').data || []");
    content = content.replace(/useLiveQuery\(\(\) =>\s*db\.distributionImports\.where\('status'\)\.equals\('approved'\)\.toArray\(\),\s*\[\]\)/g, "useDistributionImports('approved').data || []");
    content = content.replace(/useLiveQuery\(\(\) =>\s*db\.distributionImports\.where\('status'\)\.noneOf\(\['pending'\]\)\.toArray\(\),\s*\[\]\)/g, "useDistributionImports('history').data || []");

    fs.writeFileSync(filePath, content, 'utf8');
  }
}

console.log("Migration script complete.");
