"""Builds samples/old-format.xlsx: a MADE-UP workbook in the same layout as the old
GOLF BETS season sheets (plus one planning sheet that the importer should skip).
Run:  python tests/make_sample_xlsx.py      (standard library only)"""
import os, zipfile
from xml.sax.saxutils import escape

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'samples', 'old-format.xlsx')

SEASON = [  # all invented
    ['2025 Season +/- :', '$(4.00)', '', '', '', 20],
    [],
    ['Pretend Pro-Am'],
    ['Player', 'Bet Type', 'Odds', 'Units', 'Result', '(+/-)'],
    ['Imaginary Player One', 'Outright', 51, 1.6875, -1.6875, -33.75],
    ['Imaginary Player Two', 'Top 20', 2.5, 1, 1.5, 30],
    ['Imaginary Player Three', '1st Round Leader', 151, 0.5, -0.5, -10],
    ['', '', '', 3.1875, -0.6875, -13.75],
    [],
    ['Pretend Masters & Co'],
    ['Player', 'Bet Type', 'Odds', 'Units', 'Result', '(+/-)', '', 'OAD:', 'Imaginary Player Four'],
    ['Imaginary Player Four', 'Outright e/w 3', 34, 1, 0, 0],
    ['Imaginary Player Five', 'Winner Without X', 9.5, 1, None, None],
]
PLANNING = [['', 'Player', 'Odds', 'Wager', 'Payout'], ['', 'Imaginary Player Six', 80, 5, 400]]
OLD_AMERICAN = [  # older seasons: "EVENT:" label + name, odds as text like "(+3000)"
    ['2023 Season +/- :', 0],
    ['', '', 'UNIT SIZE:', 20],
    ['EVENT:', 'Pretend Shootout', '', 'Pretend Course'],
    ['Player', 'Bet Type', 'Odds', 'Units', 'Result', '(+/-)'],
    ['Imaginary Player Seven', 'Matchup', '(-125)', 1.25, 1, 20],
    ['Imaginary Player Eight', 'Outright', '(+3000', 0.5, -0.5, -10],
    ['', '', '', 1.75, 0.5, 10],
    [],
    ['EVENT:', 'Pretend Finale'],
    ['Player', 'Bet Type', 'Odds', 'Units', 'Result', '(+/-)'],
    ['Imaginary Player Nine', 'Top 5', '(+450)', 1, -1, -20],
]


def col(i):
    s = ''
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s


def sheet_xml(rows, shared):
    out = []
    for r, row in enumerate(rows, 1):
        cells = []
        for c, v in enumerate(row):
            if v is None or v == '':
                continue
            ref = f'{col(c)}{r}'
            if isinstance(v, (int, float)):
                cells.append(f'<c r="{ref}"><v>{v}</v></c>')
            else:
                if v not in shared:
                    shared.append(v)
                cells.append(f'<c r="{ref}" t="s"><v>{shared.index(v)}</v></c>')
        out.append(f'<row r="{r}">{"".join(cells)}</row>')
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            f'<sheetData>{"".join(out)}</sheetData></worksheet>')


def main():
    shared = []
    sheets = [('2025', SEASON), ('Outright', PLANNING), ('2023', OLD_AMERICAN)]
    xmls = [sheet_xml(rows, shared) for _, rows in sheets]
    ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    rns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    wb = (f'<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="{ns}" xmlns:r="{rns}"><sheets>'
          + ''.join(f'<sheet name="{escape(n)}" sheetId="{i+1}" r:id="rId{i+1}"/>' for i, (n, _) in enumerate(sheets))
          + '</sheets></workbook>')
    rels = ('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + ''.join(f'<Relationship Id="rId{i+1}" Type="{rns}/worksheet" Target="worksheets/sheet{i+1}.xml"/>' for i in range(len(sheets)))
            + '</Relationships>')
    sst = (f'<?xml version="1.0" encoding="UTF-8"?><sst xmlns="{ns}" count="{len(shared)}" uniqueCount="{len(shared)}">'
           + ''.join(f'<si><t>{escape(s)}</t></si>' for s in shared) + '</sst>')
    ct = ('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
          '<Default Extension="xml" ContentType="application/xml"/>'
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>')
    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', ct)
        z.writestr('xl/workbook.xml', wb)
        z.writestr('xl/_rels/workbook.xml.rels', rels)
        z.writestr('xl/sharedStrings.xml', sst)
        for i, x in enumerate(xmls):
            z.writestr(f'xl/worksheets/sheet{i+1}.xml', x)
    print('wrote', os.path.normpath(OUT))


if __name__ == '__main__':
    main()
