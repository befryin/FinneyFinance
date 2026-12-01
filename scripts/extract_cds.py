import pdfplumber
import os
import re
import sys
import json

# --- BOX MAPPING ---
BOX_NAMES = {
    '21': 'Capital Gains',
    '23': 'Actual Eligible Divs',
    '24': 'Foreign Business Income',
    '25': 'Foreign Non-Business Income',
    '26': 'Other Income',
    '29': 'Other Income',
    '30': 'Capital Gains Eligible for Deduction',
    '31': 'Capital Gains Distributions',
    '33': 'Foreign Business Income Tax Paid',
    '34': 'Foreign Non-Business Income Tax Paid',
    '37': 'Interest from Canadian Sources',
    '38': 'Foreign Business Income Exempt', 
    '39': 'Taxable Amount of Dividends (Other than Eligible)',
    '42': 'Return of Capital',
    '49': 'Actual Amount of Eligible Dividends',
    '50': 'Taxable Amount of Eligible Dividends',
    '51': 'Total Capital Gains'
}

def extract_number(text):
    if not text or str(text).strip() == '':
        return 0.0
    text = str(text).replace(',', '').replace('$', '').strip()
    try:
        return float(text)
    except:
        return 0.0

def collect_distribution_amounts(main_table):
    dist_amounts = []
    for i, row in enumerate(main_table):
        if not row or len(row) < 3:
            continue
        desc = str(row[2]) if len(row) > 2 else ""
        if "Total Distribution" in desc and "Per Unit" in desc:
            for col_idx in range(3, len(row)):
                val = extract_number(row[col_idx])
                if val > 0:
                    dist_amounts.append(val)
            if i + 1 < len(main_table):
                next_row = main_table[i + 1]
                for col_idx in range(3, len(next_row)):
                    val = extract_number(next_row[col_idx])
                    if val > 0:
                        dist_amounts.append(val)
            break
    return dist_amounts

def collect_box_values(main_table, box_id, num_distributions):
    values = [0.0] * num_distributions
    for i, row in enumerate(main_table):
        if not row or len(row) < 3:
            continue
        box_num_cell = str(row[0]) if row[0] else ""
        box_match = re.match(r'^(\d{2})\b', box_num_cell.strip())
        if not box_match:
            box_match = re.match(r'^(\d{2})\s', box_num_cell)
        if box_match and box_match.group(1) == box_id:
            collected_values = []
            for col_idx in range(3, len(row)):
                val = extract_number(row[col_idx])
                collected_values.append(val)
            if i + 1 < len(main_table):
                next_row = main_table[i + 1]
                for col_idx in range(3, len(next_row)):
                    val = extract_number(next_row[col_idx])
                    if val > 0:
                        list_idx = col_idx - 3
                        while len(collected_values) <= list_idx:
                            collected_values.append(0.0)
                        if collected_values[list_idx] == 0.0:
                            collected_values[list_idx] = val
            while collected_values and collected_values[-1] == 0.0:
                collected_values.pop()
            while len(collected_values) < num_distributions:
                collected_values.append(0.0)
            return collected_values[:num_distributions]
    return values

def parse_cds_pdf(pdf_path, filename):
    data = {
        'filename': filename, 
        'ticker': 'Unknown', 
        'year': 'Unknown', 
        'method': 'Unknown',
        'pdfPath': pdf_path,
        'totalDistribution': 0.0,
        'boxes': {}
    }
    
    with pdfplumber.open(pdf_path) as pdf:
        page = pdf.pages[0]
        full_text = page.extract_text() or ""
        
        # Extract metadata
        match = re.search(r'SYMBOL/SYMBOLE\s*:\s*([A-Z0-9\.]{2,7})', full_text, re.IGNORECASE)
        if match:
            ticker = match.group(1).strip()
            if ticker not in ["DATE", "PAGE", "OF", "THE", "CAD", "USD"]:
                data['ticker'] = ticker
        
        match = re.search(r'TAXATION YEAR.*?(\d{4})', full_text, re.IGNORECASE)
        if match:
            data['year'] = match.group(1)
        else:
            match = re.search(r'\b(202\d)\b', full_text)
            if match:
                data['year'] = match.group(1)
        
        match = re.search(r'CALCULATION METHOD.*?:\s*(RATE|PERCENT)', full_text, re.IGNORECASE)
        if match:
            data['method'] = match.group(1).upper()
        
        tables = page.extract_tables()
        if not tables:
            return data
        
        main_table = tables[0]
        dist_amounts = collect_distribution_amounts(main_table)
        total_distribution = sum(dist_amounts) if dist_amounts else 0.0
        data['totalDistribution'] = total_distribution
        
        num_distributions = len(dist_amounts)
        for box_id, box_name in BOX_NAMES.items():
            values = collect_box_values(main_table, box_id, num_distributions)
            if data['method'] == 'PERCENT':
                percentage = 0.0
                for v in values:
                    if v > 0:
                        percentage = v / 100.0
                        break
                final_value = percentage * total_distribution
            else:
                final_value = sum(values)
            
            if final_value > 0:
                data['boxes'][box_id] = final_value
                
    return data

def main():
    download_dir = os.getcwd()
    
    # Allow command line override of download directory
    if len(sys.argv) > 1:
        download_dir = sys.argv[1]
        
    if not os.path.exists(download_dir):
        print(json.dumps({"status": "error", "error": f"Directory not found: {download_dir}"}))
        sys.exit(1)
        
    files = [f for f in os.listdir(download_dir) if f.lower().endswith(".pdf")]
    if not files:
        print(json.dumps({"status": "error", "error": f"No PDF files found in {download_dir}"}))
        sys.exit(0)
        
    for f in sorted(files):
        # Stream start of processing for this file
        print(json.dumps({"status": "processing", "filename": f}))
        sys.stdout.flush()
        
        try:
            full_path = os.path.join(download_dir, f)
            result = parse_cds_pdf(full_path, f)
            print(json.dumps({
                "status": "completed",
                "filename": f,
                "ticker": result['ticker'],
                "year": result['year'],
                "method": result['method'],
                "totalDistribution": result['totalDistribution'],
                "pdfPath": result['pdfPath'],
                "boxes": result['boxes']
            }))
            sys.stdout.flush()
        except Exception as e:
            print(json.dumps({"status": "error", "filename": f, "error": str(e)}))
            sys.stdout.flush()
            
    print(json.dumps({"status": "done"}))
    sys.stdout.flush()

if __name__ == "__main__":
    main()
