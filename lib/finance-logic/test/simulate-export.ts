import Database from 'better-sqlite3';
import { calculateRunningBalances } from '../src/balances';
import { sortTransactionsChronologically } from '../src/sorting';
import type { Transaction, TransactionTypeDef } from '../src/types';

const db = new Database('data/finney.db');

const txs = db.prepare(`SELECT * FROM transactions`).all() as any[];
const txTypes = db.prepare(`SELECT * FROM transaction_types`).all() as any[];

const typeMap = new Map(txTypes.map(t => [t.name.toLowerCase(), {
  id: t.id,
  name: t.name,
  cashImpact: t.cash_impact,
  costBasisImpact: t.cost_basis_impact,
  sharesImpact: t.shares_impact,
  isSystem: !!t.is_system
}] as any));

// Map DB transactions to what the frontend expects (dates, fields, camelCase)
const allTransactions: Transaction[] = txs.map(t => ({
  id: t.id,
  accountId: t.account_id,
  date: t.date,
  type: t.type,
  amount: t.amount,
  currency: t.currency,
  targetCurrency: t.target_currency || undefined,
  targetAmount: t.target_amount || undefined,
  securityId: t.security_id || undefined,
  shares: t.shares || undefined,
  price: t.price_per_share || undefined,
  commission: t.commission || undefined,
  exchangeRate: t.exchange_rate || undefined,
  categoryId: t.category_id || undefined,
  distributionClassification: t.distribution_classification || undefined,
  taxYear: t.tax_year || undefined,
  notes: t.description || undefined,
}));

console.log('Total transactions loaded:', allTransactions.length);

async function getProcessedRows(accountFilter: string = 'all') {
  let allTxs = [...allTransactions];
  if (accountFilter !== 'all') allTxs = allTxs.filter(t => t.accountId === accountFilter);

  const rows: Record<string, any>[] = [];
  const txsByAccount = new Map<string, Transaction[]>();
  for (const t of allTxs) {
    if (!txsByAccount.has(t.accountId)) txsByAccount.set(t.accountId, []);
    txsByAccount.get(t.accountId)!.push(t);
  }

  for (const [, accTxs] of txsByAccount.entries()) {
    const chronologicalTxs = sortTransactionsChronologically(accTxs, typeMap);

    let balances: Record<string, number> = {};
    for (const t of chronologicalTxs) {
      balances = calculateRunningBalances([t], typeMap, balances);

      const typeLower = t.type.toLowerCase();
      const c = Math.abs(t.commission || 0);
      const amt = Math.abs(t.amount || 0);
      let net = amt;
      const tDef = typeMap.get(typeLower);
      if (tDef) {
        if (tDef.cashImpact === 'decrease') net = amt + c;
        else if (tDef.cashImpact === 'increase') net = amt - c;
        else net = c;
      } else {
        if (['deposit', 'contribution', 'transfer in', 'dividend', 'interest', 'capital gain distribution', 'cash', 'return of capital', 'stock lending'].includes(typeLower)) {
          net = amt - c;
        } else if (['withdrawal', 'transfer out', 'fee', 'tax', 'buy', 'reinvested dividend'].includes(typeLower)) {
          net = amt + c;
        } else if (typeLower === 'sell') {
          net = amt - c;
        }
      }

      const cashImpactSign = (tDef?.cashImpact === 'decrease' || tDef?.cashImpact === 'none' || (!tDef && ['withdrawal', 'transfer out', 'fee', 'tax', 'buy', 'reinvested dividend'].includes(typeLower))) ? -1 : 1;
      const netAmountVal = cashImpactSign * net;

      rows.push({
        date: t.date.split('T')[0],
        type: t.type,
        amount: t.amount,
        commission: t.commission || 0,
        netAmount: netAmountVal.toFixed(2),
        balance: balances[t.currency] ? balances[t.currency].toFixed(2) : (t.currency ? '0.00' : ''),
        currency: t.currency,
      });
    }
  }

  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return rows;
}

(async () => {
  const rows = await getProcessedRows();
  console.log('\n--- SIMULATED EXPORT ROWS AROUND 2021-04-15 ---');
  const targetRows = rows.filter(r => r.date.startsWith('2021-'));
  console.log(targetRows);

  console.log('\n--- SIMULATED EXPORT ROWS AROUND 2001-02-12 ---');
  const targetRows2 = rows.filter(r => r.date.startsWith('2001-02'));
  console.log(targetRows2);
})();
