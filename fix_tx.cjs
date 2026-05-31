const fs = require('fs');
let tx = fs.readFileSync('artifacts/finance-tracker/src/pages/Transactions.tsx', 'utf8');
tx = tx.replace(/value="currency_conversion">currency_conversion<\/SelectItem>/, 'value="currency_conversion">Currency Conversion<\/SelectItem>');
tx = tx.replace(/Target Amount \(Amount Received\)/g, 'Amount Received');
fs.writeFileSync('artifacts/finance-tracker/src/pages/Transactions.tsx', tx);
console.log('Fixed Transactions.tsx');
