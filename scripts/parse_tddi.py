import fitz
import os
import re
import sys
import json
from datetime import datetime

# ---------------- Configuration ----------------
COMMISSION_FEE = 9.99

# Patterns to define table boundaries
BEGINNING_PATTERN = re.compile(r'beginning cash balance', re.IGNORECASE)
ENDING_PATTERN = re.compile(r'^[A-Z][a-z]{2}\s+\d{1,2}\s+Ending cash balance\s+\$[\d,]+\.\d+$', re.IGNORECASE)
CONTINUED_MARKER = re.compile(r'\(continued on next page\)', re.IGNORECASE)
TABLE_HEADER = re.compile(r'Date\s+Activity\s+Description', re.IGNORECASE)

def clean_monetary_value(v):
    if not v or not isinstance(v, str) or v.strip() == '':
        return None
    s = v.strip().replace('$', '').replace(',', '')
    if s.startswith('(') and s.endswith(')'):
        s = '-' + s[1:-1]
    try:
        return float(s)
    except ValueError:
        return None

def process_date(date_str, year):
    if not date_str.strip():
        return ''
    try:
        return datetime.strptime(f"{date_str} {year}", "%b %d %Y").strftime("%Y-%m-%d")
    except ValueError:
        return date_str

def is_numeric(s):
    if not s:
        return False
    s = s.strip().replace('$', '').replace(',', '')
    if s.startswith('(') and s.endswith(')'):
        s = s[1:-1]
    return bool(re.fullmatch(r'-?[\d,]*\.?\d+', s))

def line_starts_transaction(line):
    parts = line.strip().split()
    return len(parts) >= 2 and re.match(r'^[A-Z][a-z]{2}$', parts[0]) and parts[1].isdigit()

def detect_target_field_by_indent(raw_line, threshold=15):
    indent = len(raw_line) - len(raw_line.lstrip())
    return 'activity' if indent < threshold else 'description'

def parse_transaction_line_preserve_order(line):
    tokens = re.split(r'\s{2,}', line.strip())
    if len(tokens) < 2:
        return None

    date = tokens[0].strip()
    activity = tokens[1].strip()
    description_parts = []
    numeric_parts = []

    for token in tokens[2:]:
        if is_numeric(token) or len(numeric_parts) > 0:
            numeric_parts.append(token.strip())
        else:
            description_parts.append(token.strip())

    quantity = ''
    price = ''
    amount = ''

    if len(numeric_parts) > 0:
        numeric_parts = numeric_parts[:-1]  # Remove cash balance
    
    if len(numeric_parts) == 1:
        amount = numeric_parts[0]
    elif len(numeric_parts) == 2:
        activity_lower = activity.lower()
        if 'contribution' in activity_lower or 'withdrawal' in activity_lower or 'transfer' in activity_lower:
            val1 = clean_monetary_value(numeric_parts[0]) or 0
            val2 = clean_monetary_value(numeric_parts[1]) or 0
            amount = numeric_parts[0] if abs(val1) >= abs(val2) else numeric_parts[1]
        else:
            quantity = numeric_parts[0]
            amount = numeric_parts[1]
    elif len(numeric_parts) == 3:
        quantity = numeric_parts[0]
        price = numeric_parts[1]
        amount = numeric_parts[2]

    return {
        'date': date,
        'activity': activity,
        'description': ' '.join(description_parts).strip(),
        'amount': amount,
        'price': price,
        'quantity': quantity,
        'commission': ''
    }

def process_pdf_with_fast_parsing(pdf_path, statement_year):
    all_transactions = []
    last_tx = None
    in_table = False
    
    with fitz.open(pdf_path) as doc:
        for page_num, page in enumerate(doc):
            text_lines = page.get_text("text", sort=True).splitlines()

            for i, line in enumerate(text_lines):
                stripped = line.strip()
                if not stripped:
                    continue
                
                if BEGINNING_PATTERN.search(line):
                    in_table = True
                    continue
                
                if TABLE_HEADER.search(line):
                    in_table = True
                    continue
                
                if in_table and CONTINUED_MARKER.search(line):
                    in_table = False
                    continue
                
                if in_table and ENDING_PATTERN.search(line):
                    in_table = False
                    if last_tx:
                        all_transactions.append(last_tx)
                        last_tx = None
                    continue
                
                if not in_table:
                    continue
                
                if line_starts_transaction(line):
                    if last_tx:
                        all_transactions.append(last_tx)
                        last_tx = None
                    
                    parsed = parse_transaction_line_preserve_order(line)
                    if parsed:
                        last_tx = parsed
                elif last_tx:
                    parts = [p for p in re.split(r'\s{2,}', line) if p.strip()]
                    if len(line) > 150:
                        continue
                    if len(parts) > 8:
                        continue
                    line_lower = line.lower()
                    if any(x in line_lower for x in ['account number', 'account type', 'page', 'td direct investing']):
                        continue
                    
                    if all(is_numeric(p) for p in parts) and len(parts) <= 3:
                        if not last_tx['amount']:
                            if len(parts) == 1:
                                last_tx['amount'] = parts[0]
                            elif len(parts) == 2:
                                last_tx['quantity'] = parts[0]
                                last_tx['amount'] = parts[1]
                            elif len(parts) == 3:
                                last_tx['quantity'] = parts[0]
                                last_tx['price'] = parts[1]
                                last_tx['amount'] = parts[2]
                    elif len(parts) <= 3:
                        target = detect_target_field_by_indent(line)
                        continuation = line.strip()
                        if len(continuation) < 100:
                            last_tx[target] = (last_tx[target] + ' ' + continuation).strip()
    if last_tx:
        all_transactions.append(last_tx)

    return all_transactions

def apply_final_transformations(transactions, year):
    processed = []
    for t in transactions:
        activity_raw = t['activity']
        desc = t['description']

        if "d - deferred sales charge" in desc.lower():
            continue

        if "dividend reinvestment plan" in f"{activity_raw} {desc}".lower():
            activity = 'ReInvDiv'
        elif "distribution" in activity_raw.lower():
            activity = 'Div'
        elif "contribution" in activity_raw.lower() or "withdrawal" in activity_raw.lower():
            activity = 'Cash'
        elif "transfer" in activity_raw.lower():
            activity = 'Cash'
        elif "resp grant" in activity_raw.lower():
            activity = 'Cash'
            desc = 'RESP Grant'
        elif "interest" in activity_raw.lower():
            activity = 'IntInc'
        else:
            activity = activity_raw

        amount = clean_monetary_value(t['amount'])
        price = clean_monetary_value(t['price'])
        quantity = clean_monetary_value(t['quantity'])
        commission = clean_monetary_value(t['commission'])

        if amount is not None:
            amount = abs(amount)
        if price is not None:
            price = abs(price)
        if quantity is not None:
            quantity = abs(quantity)

        if 'transfer to' in desc.lower():
            if amount is not None:
                amount = -amount

        if 'buy' in activity_raw.lower() or 'sell' in activity_raw.lower():
            if amount is not None:
                amount -= COMMISSION_FEE
            commission = COMMISSION_FEE

        processed.append({
            'date': process_date(t['date'], year),
            'activity': activity,
            'description': desc,
            'amount': amount,
            'price': price,
            'quantity': quantity,
            'commission': commission
        })

    to_remove = set()
    for i, t1 in enumerate(processed):
        if t1['activity'] == 'Div' and t1['amount'] is not None:
            for j, t2 in enumerate(processed):
                if t2['activity'] == 'ReInvDiv' and t1['amount'] == t2['amount'] and t1['date'] == t2['date']:
                    words1 = set(re.findall(r'\w+', t1['description'].lower()))
                    words2 = set(re.findall(r'\w+', t2['description'].lower()))
                    if words1.intersection(words2):
                        to_remove.add(i)
                        break
                        
    final_processed = [t for i, t in enumerate(processed) if i not in to_remove]
    return final_processed

def extract_account_metadata(pdf_path):
    account_number = None
    statement_year = None
    
    with fitz.open(pdf_path) as doc:
        if len(doc) > 0:
            first_page_text = doc[0].get_text("text")
            
            acct_patterns = [
                r'Account\s+Number\s*:\s*([a-zA-Z0-9\-\s]+)',
                r'Account\s+No\.?\s*:\s*([a-zA-Z0-9\-\s]+)',
                r'Numéro\s+de\s+compte\s*:\s*([a-zA-Z0-9\-\s]+)',
                r'Account\s+Number\s*/\s*Numéro\s+de\s+compte\s*:\s*([a-zA-Z0-9\-\s]+)'
            ]
            for pat in acct_patterns:
                m = re.search(pat, first_page_text, re.IGNORECASE)
                if m:
                    raw_acct = m.group(1).strip()
                    raw_acct = raw_acct.split('\n')[0].strip()
                    cleaned = re.sub(r'[^a-zA-Z0-9\-]', '', raw_acct)
                    if cleaned:
                        account_number = cleaned
                        break
            
            year_matches = re.findall(r'\b(20[1-3]\d)\b', first_page_text)
            if year_matches:
                for line in first_page_text.splitlines():
                    if any(kw in line.lower() for kw in ['period', 'ending', 'statement', 'date']):
                        line_years = re.findall(r'\b(20[1-3]\d)\b', line)
                        if line_years:
                            statement_year = int(line_years[0])
                            break
                if not statement_year:
                    statement_year = int(year_matches[0])
                    
    return account_number, statement_year

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"status": "error", "error": "No directory path provided"}))
        sys.exit(1)
        
    directory = sys.argv[1]
    if not os.path.exists(directory):
        print(json.dumps({"status": "error", "error": f"Directory not found: {directory}"}))
        sys.exit(1)
        
    files = [f for f in os.listdir(directory) if f.lower().endswith(".pdf")]
    if not files:
        print(json.dumps({"status": "error", "error": f"No PDF files found in: {directory}"}))
        sys.exit(0)
        
    for f in sorted(files):
        print(json.dumps({"status": "processing", "filename": f}))
        sys.stdout.flush()
        
        try:
            full_path = os.path.join(directory, f)
            acct_num, year = extract_account_metadata(full_path)
            
            # If year not detected, fallback to current year
            if not year:
                year = datetime.now().year
                
            raw_tx = process_pdf_with_fast_parsing(full_path, year)
            final_tx = apply_final_transformations(raw_tx, year)
            
            print(json.dumps({
                "status": "completed",
                "filename": f,
                "filePath": full_path,
                "accountNumber": acct_num,
                "year": year,
                "transactions": final_tx
            }))
            sys.stdout.flush()
        except Exception as e:
            print(json.dumps({"status": "error", "filename": f, "error": str(e)}))
            sys.stdout.flush()
            
    print(json.dumps({"status": "done"}))
    sys.stdout.flush()

if __name__ == "__main__":
    main()
