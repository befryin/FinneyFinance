import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const loaderPath = path.join(testDir, 'ts-loader.mjs');

const tests = [
  'valuation.test.mjs',
  'returns.test.mjs',
  'deduplication.test.mjs',
  'corporateTax.test.mjs',
  'balances.test.ts',
  'sortingAndHoldings.test.ts',
  'tax.test.ts',
  'allocationMatrix.test.ts',
];

for (const file of tests) {
  const fullPath = path.join(testDir, file);
  console.log(`\n▶ Running ${file}...`);
  execFileSync(process.execPath, ['--import', loaderPath, fullPath], {
    stdio: 'inherit',
  });
}

console.log(`\n✅ All ${tests.length} finance-logic test suites passed!`);
