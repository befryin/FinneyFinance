import pdfplumber
import pandas as pd
import os
import re

# --- CONFIGURATION ---
DOWNLOAD_DIR = os.getcwd()
OUTPUT_CSV = "CDS_Extracted_Data.csv"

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
    """Extract a single numeric value from text, returning 0.0 if not found."""
    if not text or text.strip() == '':
        return 0.0
    
    # Remove commas and dollar signs
    text = str(text).replace(',', '').replace('$', '').strip()
    
    try:
        return float(text)
    except:
        return 0.0

def collect_distribution_amounts(main_table):
    """
    Collect all distribution amounts from the table.
    Handles cases where values span multiple rows.
    """
    dist_amounts = []
    
    # Look for the "Total Distribution" row
    for i, row in enumerate(main_table):
        if not row or len(row) < 3:
            continue
            
        desc = str(row[2]) if len(row) > 2 else ""
        
        if "Total Distribution" in desc and "Per Unit" in desc:
            # This row AND the next row may contain distribution values
            # Collect from this row (columns 3+)
            for col_idx in range(3, len(row)):
                val = extract_number(row[col_idx])
                if val > 0:
                    dist_amounts.append(val)
            
            # Check the next row for additional values
            if i + 1 < len(main_table):
                next_row = main_table[i + 1]
                for col_idx in range(3, len(next_row)):
                    val = extract_number(next_row[col_idx])
                    if val > 0:
                        dist_amounts.append(val)
            
            break
    
    return dist_amounts

def collect_box_values(main_table, box_id, num_distributions):
    """
    Collect all values for a specific box across potentially multiple rows.
    Returns a list of values (one per distribution).
    """
    values = [0.0] * num_distributions
    
    for i, row in enumerate(main_table):
        if not row or len(row) < 3:
            continue
        
        box_num_cell = str(row[0]) if row[0] else ""
        
        # Check if this row starts with the target box number
        box_match = re.match(r'^(\d{2})\b', box_num_cell.strip())
        if not box_match:
            box_match = re.match(r'^(\d{2})\s', box_num_cell)
        
        if box_match and box_match.group(1) == box_id:
            # Found the box row, now collect values from this row and next row
            # Collect from both rows and merge by position
            collected_values = []
            
            # First pass: collect from this row (columns 3+)
            for col_idx in range(3, len(row)):
                val = extract_number(row[col_idx])
                collected_values.append(val)
            
            # Second pass: check next row and merge values
            if i + 1 < len(main_table):
                next_row = main_table[i + 1]
                # Start from the same column index
                for col_idx in range(3, len(next_row)):
                    val = extract_number(next_row[col_idx])
                    if val > 0:
                        # Calculate the position in our collected list
                        list_idx = col_idx - 3
                        # If this position doesn't exist yet, extend the list
                        while len(collected_values) <= list_idx:
                            collected_values.append(0.0)
                        # Add to existing value or set if zero
                        if collected_values[list_idx] == 0.0:
                            collected_values[list_idx] = val
                        else:
                            # Both rows have values in same column - keep both (shouldn't happen often)
                            pass
            
            # Remove trailing zeros
            while collected_values and collected_values[-1] == 0.0:
                collected_values.pop()
            
            # Pad to num_distributions if needed
            while len(collected_values) < num_distributions:
                collected_values.append(0.0)
            
            return collected_values[:num_distributions]
    
    return values

def parse_cds_pdf(pdf_path, filename):
    """Parse a CDS T3 PDF form and extract all relevant data."""
    data = {
        'Filename': filename, 
        'Ticker': 'Unknown', 
        'Year': 'Unknown', 
        'Method': 'Unknown',
        'Link': ''
    }
    
    try:
        with pdfplumber.open(pdf_path) as pdf:
            page = pdf.pages[0]
            full_text = page.extract_text() or ""
            
            # 1. EXTRACT METADATA FROM TEXT
            # Ticker/Symbol
            match = re.search(r'SYMBOL/SYMBOLE\s*:\s*([A-Z0-9\.]{2,7})', full_text, re.IGNORECASE)
            if match:
                ticker = match.group(1).strip()
                if ticker not in ["DATE", "PAGE", "OF", "THE", "CAD", "USD"]:
                    data['Ticker'] = ticker
            
            # Year
            match = re.search(r'TAXATION YEAR.*?(\d{4})', full_text, re.IGNORECASE)
            if match:
                data['Year'] = match.group(1)
            else:
                match = re.search(r'\b(202\d)\b', full_text)
                if match:
                    data['Year'] = match.group(1)
            
            # Calculation Method
            match = re.search(r'CALCULATION METHOD.*?:\s*(RATE|PERCENT)', full_text, re.IGNORECASE)
            if match:
                data['Method'] = match.group(1).upper()
            
            data['Link'] = f'=HYPERLINK("{pdf_path}", "Open PDF")'
            
            # 2. EXTRACT TABLE DATA
            tables = page.extract_tables()
            
            if not tables:
                print(f"Warning: No tables found in {filename}")
                return data
            
            main_table = tables[0]
            
            # 3. COLLECT DISTRIBUTION AMOUNTS
            dist_amounts = collect_distribution_amounts(main_table)
            total_distribution = sum(dist_amounts) if dist_amounts else 0.0
            data['Total Distribution ($)'] = total_distribution
            
            num_distributions = len(dist_amounts)
            
            # 4. EXTRACT BOX VALUES
            for box_id, box_name in BOX_NAMES.items():
                values = collect_box_values(main_table, box_id, num_distributions)
                
                # Calculate final value based on method
                if data['Method'] == 'PERCENT':
                    # In PERCENT mode, take the first non-zero percentage
                    percentage = 0.0
                    for v in values:
                        if v > 0:
                            percentage = v / 100.0
                            break
                    
                    final_value = percentage * total_distribution
                else:
                    # In RATE mode, sum all distribution values
                    final_value = sum(values)
                
                # Store if non-zero
                if final_value > 0:
                    key = f"{box_id} - {box_name}"
                    data[key] = final_value
            
            box_count = len([k for k in data.keys() if k[0].isdigit()])
            print(f"✓ {filename}")
            print(f"  {data['Ticker']:6s} | {data['Year']} | {data['Method']:7s} | Dists: {num_distributions:2d} | Total: ${total_distribution:8.5f} | Boxes: {box_count}")
    
    except Exception as e:
        print(f"✗ Error: {filename}: {e}")
        import traceback
        traceback.print_exc()
    
    return data

def main():
    """Main function to process all PDFs in the directory."""
    results = []
    
    if not os.path.exists(DOWNLOAD_DIR):
        print(f"ERROR: Folder '{DOWNLOAD_DIR}' not found.")
        print("Please update DOWNLOAD_DIR in the script to match your folder location.")
        return
    
    # Get all PDF files
    files = [f for f in os.listdir(DOWNLOAD_DIR) if f.lower().endswith(".pdf")]
    
    if not files:
        print(f"No PDF files found in {DOWNLOAD_DIR}")
        return
    
    print(f"\n{'='*80}")
    print(f"CDS T3 PDF EXTRACTOR")
    print(f"{'='*80}")
    print(f"Processing {len(files)} PDF files from: {DOWNLOAD_DIR}\n")
    
    # Process each file
    for f in sorted(files):
        full_path = os.path.join(DOWNLOAD_DIR, f)
        results.append(parse_cds_pdf(full_path, f))
    
    # Create DataFrame
    if results:
        df = pd.DataFrame(results)
        
        # Organize columns
        fixed_cols = ['Ticker', 'Year', 'Method', 'Total Distribution ($)']
        
        # Get all box columns and sort them numerically
        box_cols = [c for c in df.columns if c[0:2].isdigit() and " - " in c]
        box_cols.sort(key=lambda x: int(x.split(' ')[0]))
        
        # Final column order
        final_cols = fixed_cols + box_cols + ['Link', 'Filename']
        
        # Reindex with all columns (fill missing with NaN)
        df = df.reindex(columns=final_cols)
        
        # Save to CSV
        out_path = os.path.join(DOWNLOAD_DIR, OUTPUT_CSV)
        
        # If output directory is read-only, save to home directory
        try:
            df.to_csv(out_path, index=False)
        except (OSError, PermissionError):
            out_path = os.path.join(os.path.expanduser('~'), OUTPUT_CSV)
            df.to_csv(out_path, index=False)
        
        print(f"\n{'='*80}")
        print(f"SUCCESS! Data extracted from {len(results)} files")
        print(f"Output: {out_path}")
        print(f"{'='*80}\n")
        
        # Show summary
        print("Summary Statistics:")
        print(f"  Unique Tickers:    {df['Ticker'].nunique()}")
        print(f"  Years:             {', '.join(sorted(df['Year'].unique()))}")
        print(f"  Methods:           {', '.join(df['Method'].unique())}")
        print(f"  Total Distributions: ${df['Total Distribution ($)'].sum():.2f}")
        print(f"  Box Columns:       {len(box_cols)}")
        print()
    else:
        print("No data extracted.")

if __name__ == "__main__":
    main()
