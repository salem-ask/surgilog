import sys
from openpyxl import load_workbook
wv = load_workbook(sys.argv[1], data_only=True)
def show(sheet, rng):
    ws = wv[sheet]
    print(f"--- {sheet} {rng}")
    for row in ws[rng]:
        vals = [c.value for c in row]
        if any(v not in (None, "") for v in vals):
            print(row[0].row, [v if not hasattr(v, "strftime") else v.strftime("%d/%m/%Y") for v in vals])
# erreurs dans tout le classeur
errs = []
for ws in wv.worksheets:
    for row in ws.iter_rows():
        for c in row:
            if isinstance(c.value, str) and c.value.startswith("#") and c.value[1:4].isupper():
                errs.append((ws.title, c.coordinate, c.value))
print("ERREURS:", len(errs), errs[:40])
for spec in sys.argv[2:]:
    s, r = spec.split("|")
    show(s, r)
