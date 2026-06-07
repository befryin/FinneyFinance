import fitz
import csv
import os
import re
from datetime import datetime

# ---------------- Configuration ----------------
COMMISSION_FEE = 9.99
DEBUG = False

# Patterns to define table boundaries
BEGINNING_PATTERN = re.compile(r'beginning cash balance', re.IGNORECASE)
# Ending pattern: Date (e.g. "Aug 31") followed by "Ending cash balance" and dollar amount
ENDING_PATTERN = re.compile(r'^[A-Z][a-z]{2}\s+\d{1,2}\s+Ending cash balance\s+\$\d+\.\d+$', re.IGNORECASE)
CONTINUED_MARKER = re.compile(r'\(continued on next page\)', re.IGNORECASE)
TABLE_HEADER = re.compile(r'Date\s+Activity\s+Description', re.IGNORECASE)

# ---------------- Helper Functions ----------------
def d_print(msg):
    if DEBUG:
        print(f"[DEBUG] {msg}")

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
    d_print(f"↪️ Orphan indent: {indent}")
    return 'activity' if indent < threshold else 'description'

def is_continuation_line(line):
    """Check if line is a continuation marker like '(continued on next page)'"""
    return bool(CONTINUED_MARKER.search(line))


# ---------------- Parsing Function ----------------
def parse_transaction_line_preserve_order(line):
    """
    Parse transaction line with intelligent field detection.
    The rightmost numeric value is always cash balance (ignored).
    For the remaining numeric values, we need to determine which are quantity, price, and amount.
    """
    tokens = re.split(r'\s{2,}', line.strip())
    if len(tokens) < 2:
        return None

    date = tokens[0].strip()
    activity = tokens[1].strip()
    description_parts = []
    numeric_parts = []

    # Separate description and numeric parts
    for token in tokens[2:]:
        if is_numeric(token) or len(numeric_parts) > 0:
            numeric_parts.append(token.strip())
        else:
            description_parts.append(token.strip())

    # Initialize all fields as empty
    quantity = ''
    price = ''
    amount = ''

    # The rightmost numeric value is cash balance (ignore it)
    if len(numeric_parts) > 0:
        numeric_parts = numeric_parts[:-1]  # Remove cash balance
    
    # Assign remaining numeric values based on activity type and count
    if len(numeric_parts) == 1:
        # Only one numeric value - it's the amount for contributions/distributions
        amount = numeric_parts[0]
    elif len(numeric_parts) == 2:
        # Two numeric values - could be quantity + amount, or price + amount
        activity_lower = activity.lower()
        if 'contribution' in activity_lower or 'withdrawal' in activity_lower or 'transfer' in activity_lower:
            # For cash transactions, both values are likely amounts (use the larger one)
            val1 = clean_monetary_value(numeric_parts[0]) or 0
            val2 = clean_monetary_value(numeric_parts[1]) or 0
            amount = numeric_parts[0] if abs(val1) >= abs(val2) else numeric_parts[1]
        else:
            # For stock transactions, likely quantity and amount
            quantity = numeric_parts[0]
            amount = numeric_parts[1]
    elif len(numeric_parts) == 3:
        # Three numeric values - quantity, price, amount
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
        'commission': ''  # Will set later if buy/sell
    }

# ---------------- PDF Processing ----------------
def process_pdf_with_fast_parsing(pdf_path, statement_year):
    all_transactions = []
    last_tx = None  # Track transaction across pages
    in_table = False  # Track if we're inside a transaction table
    
    with fitz.open(pdf_path) as doc:
        for page_num, page in enumerate(doc):
            d_print(f"--- Page {page_num + 1} ---")
            text_lines = page.get_text("text", sort=True).splitlines()

            for i, line in enumerate(text_lines):
                stripped = line.strip()
                if not stripped:
                    continue
                
                # Check for table start (beginning balance or table header on continuation page)
                if BEGINNING_PATTERN.search(line):
                    in_table = True
                    d_print(f"📊 Table started (beginning balance) at line {i}")
                    continue
                
                if TABLE_HEADER.search(line):
                    in_table = True
                    d_print(f"📊 Table resumed (found header) at line {i}")
                    continue
                
                # Check for continuation marker - pause table processing until next page
                if in_table and CONTINUED_MARKER.search(line):
                    in_table = False
                    d_print(f"⏸️ Table paused (continued on next page) at line {i}")
                    continue
                
                # Check for table end - ending cash balance line
                if in_table and ENDING_PATTERN.search(line):
                    in_table = False
                    d_print(f"🛑 Table ended at line {i}: {stripped}")
                    # Save any pending transaction
                    if last_tx:
                        all_transactions.append(last_tx)
                        last_tx = None
                    continue
                
                
                # Only process lines when inside a table
                if not in_table:
                    continue
                
                if line_starts_transaction(line):
                    # Save previous transaction before starting new one
                    if last_tx:
                        all_transactions.append(last_tx)
                    
                    parsed = parse_transaction_line_preserve_order(line)
                    if parsed:
                        last_tx = parsed
                        d_print(f"🆕 Detected transaction line: {parsed}")
                elif last_tx:
                    # Continuation line - but be strict about what we accept
                    parts = [p for p in re.split(r'\s{2,}', line) if p.strip()]
                    
                    # Reject lines that look like junk
                    if len(line) > 150:
                        d_print(f"⚠️ Ignored overly long line: {line[:50]}...")
                        continue
                    
                    # Reject lines with too many parts or that look like headers/footers
                    if len(parts) > 8:
                        d_print(f"⚠️ Ignored line with too many parts: {line[:50]}...")
                        continue
                    
                    # Reject lines that look like account info or page markers
                    line_lower = line.lower()
                    if any(x in line_lower for x in ['account number', 'account type', 'page', 'td direct investing']):
                        d_print(f"⚠️ Ignored non-transaction line: {line[:50]}...")
                        continue
                    
                    # Check if this might be a numeric-only continuation
                    if all(is_numeric(p) for p in parts) and len(parts) <= 3:
                        # This might be numeric values that belong to the transaction
                        if not last_tx['amount']:
                            # Assign numerics similar to original logic
                            if len(parts) == 1:
                                last_tx['amount'] = parts[0]
                            elif len(parts) == 2:
                                last_tx['quantity'] = parts[0]
                                last_tx['amount'] = parts[1]
                            elif len(parts) == 3:
                                last_tx['quantity'] = parts[0]
                                last_tx['price'] = parts[1]
                                last_tx['amount'] = parts[2]
                            d_print(f"🔢 Added numeric continuation: {parts}")
                    elif len(parts) <= 3:
                        # Text continuation - only accept short continuations
                        target = detect_target_field_by_indent(line)
                        continuation = line.strip()
                        # Only append if it looks reasonable (not too long, no weird patterns)
                        if len(continuation) < 100:
                            last_tx[target] = (last_tx[target] + ' ' + continuation).strip()
                            d_print(f"🔁 Appended continuation to {target}: '{continuation}'")
                        else:
                            d_print(f"⚠️ Ignored long continuation: {continuation[:50]}...")
                    else:
                        d_print(f"⚠️ Ignored ambiguous line: {line[:50]}...")

    # Don't forget to add the last transaction
    if last_tx:
        all_transactions.append(last_tx)

    return all_transactions

# ---------------- Post-Processing ----------------
def apply_final_transformations(transactions, year):
    processed = []
    dropped_sales_charges = 0
    
    for t in transactions:
        activity_raw = t['activity']
        desc = t['description']

        # Drop extraneous lines matching Deferred Sales Charge
        if "d - deferred sales charge" in desc.lower():
            d_print(f"🗑️ Dropped extraneous transaction: {t['date']} | {desc}")
            dropped_sales_charges += 1
            continue

        # Normalize activity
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

        # Make all amounts absolute first
        if amount is not None:
            amount = abs(amount)
        if price is not None:
            price = abs(price)
        if quantity is not None:
            quantity = abs(quantity)

        # Make transfer amounts negative
        if 'transfer to' in desc.lower():
            if amount is not None:
                amount = -amount

        # Add commission for buy/sell
        if 'buy' in activity_raw.lower() or 'sell' in activity_raw.lower():
            if amount is not None:
                amount -= COMMISSION_FEE
            commission = COMMISSION_FEE

        processed.append({
            'date': process_date(t['date'], year),
            'activity': activity,
            'description': desc,
            'amount': f"{amount:.2f}" if amount is not None else '',
            'price': f"{price:.2f}" if price is not None else '',
            'quantity': f"{quantity:.8g}" if quantity is not None else '',
            'commission': f"{commission:.2f}" if commission is not None else ''
        })

    # --- Deduplicate Div vs ReInvDiv ---
    to_remove = set()
    for i, t1 in enumerate(processed):
        if t1['activity'] == 'Div' and t1['amount']:
            for j, t2 in enumerate(processed):
                # Look for a ReInvDiv with matching amount and date
                if t2['activity'] == 'ReInvDiv' and t1['amount'] == t2['amount'] and t1['date'] == t2['date']:
                    # Check if they share at least one word in the description (i.e. same security/ticker)
                    words1 = set(re.findall(r'\w+', t1['description'].lower()))
                    words2 = set(re.findall(r'\w+', t2['description'].lower()))
                    
                    if words1.intersection(words2):
                        to_remove.add(i)
                        d_print(f"🗑️ Dropped duplicate 'Div' in favor of 'ReInvDiv': {t1['date']} | {t1['description']} | ${t1['amount']}")
                        break # Found its matching ReInvDiv, safe to flag for removal
                        
    final_processed = [t for i, t in enumerate(processed) if i not in to_remove]
    
    # Store the stat so it can be optionally logged
    if dropped_sales_charges > 0:
        d_print(f"🧹 Blocked {dropped_sales_charges} 'Deferred Sales Charge' lines from output.")
        
    return final_processed

# ---------------- Main ----------------
def main():
    print("--- PDF Investment Statement Extractor ---")
    current_year = str(datetime.now().year)
    
    # Find all PDFs in the current directory
    pdf_files = [f for f in os.listdir('.') if f.lower().endswith('.pdf')]
    
    if not pdf_files:
        print("❌ No PDF files found in the current directory.")
        return
        
    print(f"📁 Found {len(pdf_files)} PDF(s) in the current directory. Processing using year: {current_year}\n")

    for pdf_file in pdf_files:
        print(f"📄 Processing: {pdf_file}...")
        raw_tx = process_pdf_with_fast_parsing(pdf_file, current_year)
        
        if raw_tx:
            print(f"  📊 Parsed {len(raw_tx)} potential transaction rows")
            final_data = apply_final_transformations(raw_tx, current_year)
            
            # Show how many items were stripped out by filters / deduplications 
            removed_count = len(raw_tx) - len(final_data)
            if removed_count > 0:
                 print(f"  🧹 Filtered/Deduplicated {removed_count} extraneous rows")
            
            out_csv = os.path.splitext(pdf_file)[0] + "_processed.csv"
            
            with open(out_csv, 'w', newline='', encoding='utf-8') as f:
                writer = csv.DictWriter(f, fieldnames=['date', 'activity', 'description', 'amount', 'price', 'quantity', 'commission'])
                writer.writeheader()
                writer.writerows(final_data)
                
            print(f"  ✅ Saved {len(final_data)} finalized records to: {out_csv}\n")
        else:
            print(f"  ⚠️ No transactions found in {pdf_file}.\n")

if __name__ == "__main__":
    main()
