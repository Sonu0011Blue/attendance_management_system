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

class EchoBuffer:
    """An object that implements just the write method of the file-like interface to stream CSV rows."""
    def write(self, value):
        return value

def stream_attendance_csv(headers: list, rows_iterator):
    """
    Generator yielding CSV formatted rows one line at a time for StreamingHttpResponse.
    Ensures bounded O(1) memory consumption regardless of student roster or record count.
    Sanitizes each cell against CSV formula injection (CWE-1236).
    """
    pseudo_buffer = EchoBuffer()
    writer = csv.writer(pseudo_buffer)
    yield writer.writerow([sanitize_csv_cell(h) for h in headers])
    for r in rows_iterator:
        yield writer.writerow([sanitize_csv_cell(cell) for cell in r])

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
