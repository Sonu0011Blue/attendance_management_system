import io
import csv

def sanitize_csv_cell(val):
    """
    Sanitizes potential CSV formula injection (CWE-1236).
    Prefixes cells starting with formula triggers (=, +, -, @, tab, CR) with a single quote.
    """
    if val is None:
        return ""
    val_str = str(val)
    if val_str and val_str[0] in ['=', '+', '-', '@', '\t', '\r']:
        return f"'{val_str}"
    return val_str

def generate_attendance_csv(headers: list, rows: list) -> io.StringIO:
    """
    Generates a CSV string buffer for spreadsheet export with formula injection sanitization.
    """
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([sanitize_csv_cell(h) for h in headers])
    for r in rows:
        writer.writerow([sanitize_csv_cell(cell) for cell in r])
    output.seek(0)
    return output
