import collections, hashlib, json, pathlib, re, xml.etree.ElementTree as ET, os
directory=pathlib.Path("public-bodies")
old=json.loads((directory/"report.json").read_text())
N="{urn:schemas-microsoft-com:office:spreadsheet}"
output=[]
for entry in [{"isin":"IE00B5BMR087","productId":"253743","requests":old["live"]["requests"][-1:]}]+old["otherFunds"]:
    record=entry["requests"][0]
    data=(directory/(entry["productId"]+".xml")).read_bytes()
    assert len(data)==record["bytes"] and hashlib.sha256(data).hexdigest()==record["sha256"]
    assert len(data)<=8*1024*1024 and b"<!DOCTYPE" not in data.upper() and b"<!ENTITY" not in data.upper()
    text=data.decode("utf-8")
    literal=list(re.finditer(r'&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)',text))
    # Read-only inventory of retained public bytes. Never production repair.
    patched=re.sub(r'&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)',"&amp;",text)
    root=ET.fromstring(patched)
    sheets={}
    for sheet in root.findall(N+"Worksheet"):
        rows=[]
        table=sheet.find(N+"Table")
        for element in table.findall(N+"Row"):
            row=[]
            for cell in element.findall(N+"Cell"):
                index=int(cell.get(N+"Index",len(row)+1))
                while len(row)<index-1:row.append("")
                value=cell.find(N+"Data")
                row.append("" if value is None else "".join(value.itertext()).strip())
            rows.append(row)
        sheets[sheet.get(N+"Name")]=rows
    rows=sheets["Holdings"]
    header=rows[2]
    positions=[r for r in rows[3:] if len(r)==len(header) and any(r)]
    fields={name:i for i,name in enumerate(header)}
    def get(row,key):
        at=fields.get(key)
        return row[at] if at is not None and at<len(row) else ""
    def value(raw):
        normalized=re.sub(r'^[A-Z]{3}\s+',"",raw).replace(",","")
        try:return float(normalized)
        except ValueError:return None
    kinds=collections.Counter(get(r,"Asset Class") for r in positions)
    currencies=collections.Counter(get(r,"Market Currency") for r in positions)
    equities=[r for r in positions if get(r,"Asset Class")=="Equity"]
    tickers=collections.defaultdict(list)
    for source_row,r in enumerate(rows[3:],start=4):
        if get(r,"Asset Class")=="Equity":tickers[get(r,"Issuer Ticker")].append({"worksheetRow":source_row,"name":get(r,"Name"),"currency":get(r,"Market Currency"),"value":get(r,"Market Value"),"type":get(r,"Type")})
    malformed=[dict(zip(header,r)) for r in positions if get(r,"Asset Class") not in ["Equity","Cash","Cash Collateral and Margins","FX","Futures"] or not re.fullmatch(r"[A-Z]{3}",get(r,"Market Currency")) or not get(r,"Sector") or not get(r,"Market Value").startswith("USD ")]
    values=[value(get(r,"Market Value")) for r in positions]
    weights=[value(get(r,"Weight (%)")) for r in positions]
    report={"isin":entry["isin"],"productId":entry["productId"],"sha256":record["sha256"],
      "fundHeader":sheets.get("Fund Header",[])[:4],"keyFacts":sheets.get("Key Facts"),
      "characteristics":sheets.get("Portfolio Characteristics"),"holdingsHeader":rows[:3],
      "sourceRows":len(positions),"classes":dict(kinds),"currencies":dict(currencies),
      "equityCount":len(equities),"types":dict(collections.Counter(get(r,"Type") for r in positions)),
      "typeByClass":dict(collections.Counter(get(r,"Type")+" | "+get(r,"Asset Class") for r in positions)),
      "nonstandardTypes":[{"worksheetRow":i,**dict(zip(header,r))} for i,r in enumerate(rows[3:],start=4) if len(r)==len(header) and get(r,"Type") not in ["","EQUITY","CASH","FUND","FUTURE"]][:12],"duplicateEquityTickers":{k:v for k,v in tickers.items() if len(v)>1 or k=="-"},
      "nonCspxClassificationExamples":malformed[:12],
      "valuesValid":all(v is not None for v in values),"weightsValid":all(v is not None for v in weights),
      "positiveValue":sum(max(v or 0,0) for v in values),"negativeValue":sum(max(-(v or 0),0) for v in values),
      "publishedWeight":sum(v or 0 for v in weights),
      "literalAmpersands":len(literal),"literalExamples":[text[max(0,m.start()-65):m.start()+65] for m in literal[:12]],
      "tail":rows[-4:]}
    output.append(report)
path=pathlib.Path(os.environ["CSPX_EVIDENCE_DIR"]);path.mkdir(parents=True,exist_ok=True)
(path/"structure.json").write_text(json.dumps(output,indent=2,ensure_ascii=False)+"\n")
print(json.dumps(output,indent=2,ensure_ascii=False))
