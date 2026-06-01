import Database from 'better-sqlite3';

const db = new Database('data/finney.db');

const accounts = db.prepare('SELECT id, name, currency, is_multi_currency, secondary_currency FROM accounts').all();
console.log('--- ACCOUNTS ---');
console.log(accounts);

const txCount = db.prepare('SELECT account_id, COUNT(*) as count FROM transactions GROUP BY account_id').all();
console.log('\n--- TRANSACTION COUNTS BY ACCOUNT ---');
console.log(txCount);

const currencies = db.prepare('SELECT DISTINCT currency FROM transactions').all();
console.log('\n--- DISTINCT TRANSACTION CURRENCIES ---');
console.log(currencies);

const types = db.prepare('SELECT DISTINCT type FROM transactions').all();
console.log('\n--- DISTINCT TRANSACTION TYPES ---');
console.log(types);
