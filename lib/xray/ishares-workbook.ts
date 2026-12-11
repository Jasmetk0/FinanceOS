/**
 * Bounded reader for the official iShares SpreadsheetML download.
 * This is the observed ss:Workbook format, not OOXML (.xlsx) or arbitrary XML.
 * No DTD, external entities, formulas, links, comments or nested cell markup.
 */
export interface IsharesWorkbookIdentity {
  isin:string;
  fundName:string;
  benchmark:string;
  currency:string;
  income:string;
  baseCurrencyLabel?:"Base Currency"|"Fund Base Currency";
  includeTypeColumn?:boolean;
}

export interface IsharesWorkbookValuation {
  readonly fundIsin:string;
  readonly asOf:string;
  readonly currency:string;
  readonly netAssetsOfFund:number;
}

const NS="urn:schemas-microsoft-com:office:spreadsheet";
const MAX_BYTES=8*1024*1024;
const MAX_ROWS=40_000;
const MAX_COLUMNS=32;
const MAX_CELLS=250_000;
const MAX_TEXT=16_384;
const PARENTS:Record<string,string|null>={
  Workbook:null,Styles:"Workbook",Style:"Styles",Alignment:"Style",
  Font:"Style",NumberFormat:"Style",Worksheet:"Workbook",Table:"Worksheet",
  Row:"Table",Cell:"Row",Data:"Cell",
};
const ATTRIBUTES:Record<string,readonly string[]>={
  Workbook:["xmlns:ss"],Styles:[],Style:["ss:ID"],
  Alignment:["ss:Horizontal","ss:Vertical","ss:WrapText"],
  Font:["ss:Color","ss:Underline","ss:Bold","ss:Italic"],
  NumberFormat:["ss:Format"],Worksheet:["ss:Name"],Table:[],
  Row:["ss:Height","ss:Index"],Cell:["ss:StyleID","ss:Index","ss:MergeAcross"],
  Data:["ss:Type"],
};
function fail(detail:string):never{throw new RangeError("Neplatný iShares workbook: "+detail);}

function xmlText(raw:string):string {
  // Reject unknown/bare entities before decoding, rather than repairing
  // general malformed XML or letting an entity introduce markup.
  if(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(raw))fail("neznámá XML entita");
  return raw.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g,(_,entity:string)=>{
    const named:Record<string,string>={amp:"&",lt:"<",gt:">",quot:'"',apos:"'"};
    if(named[entity]!==undefined)return named[entity];
    const cp=entity.startsWith("#x")?parseInt(entity.slice(2),16):Number(entity.slice(1));
    if(!Number.isInteger(cp)||cp>0x10ffff||cp<0x20&&!([9,10,13].includes(cp))||
        cp>=0xd800&&cp<=0xdfff||cp===0xfffe||cp===0xffff)fail("neplatný XML znak");
    return String.fromCodePoint(cp);
  });
}

function attributes(raw:string,tag:string):Record<string,string>{
  const values:Record<string,string>={};
  const pattern=/\s+([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/gy;
  let at=0;
  while(at<raw.length){
    if(!raw.slice(at).trim())break;
    pattern.lastIndex=at;
    const match=pattern.exec(raw);
    if(!match||!ATTRIBUTES[tag].includes(match[1])||Object.hasOwn(values,match[1]))fail("neznámý/duplicitní atribut");
    values[match[1]]=xmlText(match[2]??match[3]);
    at=pattern.lastIndex;
  }
  return values;
}

function integer(raw:string|undefined,fallback:number,min:number,max:number):number{
  if(raw===undefined)return fallback;
  if(!/^\d+$/.test(raw))fail("neplatný index buňky");
  const value=Number(raw);
  if(!Number.isSafeInteger(value)||value<min||value>max)fail("index buňky mimo rozsah");
  return value;
}

function readWorkbook(xml:string,identity:IsharesWorkbookIdentity):Map<string,string[][]>{
  if(!xml||xml.length>MAX_BYTES||new TextEncoder().encode(xml).length>MAX_BYTES)fail("soubor je prázdný nebo větší než 8 MB");
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(xml))fail("neplatný XML znak");
  let text=xml.replace(/^\uFEFF/,"");
  text=text.replace(/^<\?xml\s+version="1\.0"(?:\s+encoding="UTF-8")?\s*\?>/,"");
  // The downloaded issuer file has exactly these marketing strings with
  // literal S&P. Accept them only as an entire String cell, never in holdings,
  // attributes or arbitrary text. All other malformed entities still fail.
  const allowedLiteralText=new Set([identity.fundName,identity.benchmark]);
  const sheets=new Map<string,string[][]>();
  const stack:string[]=[];
  let sheetName="",rows:string[][]|null=null,row:string[]|null=null;
  let currentCell=0,nextCell=0,cellHasData=false,dataText="",dataType="",tableSeen=false;
  let closed=false,totalRows=0,totalCells=0,at=0;
  const close=(tag:string)=>{
    if(stack.pop()!==tag)fail("nesouhlasící XML elementy");
    if(tag==="Data"){
      if(!row)fail("buňka bez řádku");
      row[currentCell]=dataText.trim();
    }else if(tag==="Cell"){
      if(!row)fail("buňka bez řádku");
      if(!cellHasData)row[currentCell]="";
    }else if(tag==="Row"){
      if(!rows||!row)fail("řádek mimo list");
      rows.push(row);row=null;
    }else if(tag==="Worksheet"){
      if(!tableSeen)fail("list bez tabulky");
      rows=null;sheetName="";
    }else if(tag==="Workbook")closed=true;
  };
  while(at<text.length){
    const opening=text.indexOf("<",at);
    const end=opening<0?text.length:opening;
    const raw=text.slice(at,end);
    if(stack.at(-1)==="Data"){
      if(raw.length>MAX_TEXT)fail("příliš dlouhá buňka");
      let value=raw;
      if(dataType==="String"&&raw.includes("&")&&allowedLiteralText.has(raw)&&
          ["Fund Header","Growth of Hypothetical 10,000","Key Facts"].includes(sheetName)){
        value=raw.replaceAll("&","&amp;");
      }
      dataText=xmlText(value);
    }else if(raw.trim())fail("text mimo buňku");
    if(opening<0){at=end;break;}
    if(text[opening+1]==="!"||text[opening+1]==="?")fail("DTD, instrukce a deklarace nejsou povoleny");
    let quote="",tagEnd=opening+1;
    for(;tagEnd<text.length&&tagEnd-opening<=4096;tagEnd++){
      const c=text[tagEnd];
      if(quote){if(c===quote)quote="";}
      else if(c==='"'||c==="'")quote=c;
      else if(c===">")break;
      else if(c==="<")fail("poškozený XML element");
    }
    if(tagEnd>=text.length||tagEnd-opening>4096||quote)fail("neukončený XML element");
    const token=text.slice(opening+1,tagEnd);
    at=tagEnd+1;
    const closing=/^\/ss:([A-Za-z]+)\s*$/.exec(token);
    if(closing){close(closing[1]);continue;}
    const match=/^ss:([A-Za-z]+)([\s\S]*?)(\/?)$/.exec(token);
    if(!match||!Object.hasOwn(PARENTS,match[1])||closed)fail("neznámý XML element");
    const tag=match[1],parent=stack.at(-1)??null;
    if(PARENTS[tag]!==parent||stack.length>8)fail("neplatná struktura XML");
    const attrs=attributes(match[2],tag);
    if(tag==="Workbook"){
      if(attrs["xmlns:ss"]!==NS||sheets.size)fail("neplatný namespace workbooku");
    }else if(tag==="Worksheet"){
      sheetName=attrs["ss:Name"]??"";
      if(!sheetName||sheetName.length>100||sheets.has(sheetName)||sheets.size>=16)fail("neplatný/duplicitní list");
      rows=[];sheets.set(sheetName,rows);tableSeen=false;
    }else if(tag==="Table"){
      if(tableSeen)fail("duplicitní tabulka");
      tableSeen=true;
    }else if(tag==="Row"){
      if(!rows)fail("řádek mimo list");
      const index=integer(attrs["ss:Index"],rows.length+1,rows.length+1,MAX_ROWS);
      totalRows+=index-rows.length;
      if(totalRows>MAX_ROWS)fail("příliš mnoho řádků");
      while(rows.length<index-1)rows.push([]);
      row=[];nextCell=0;
    }else if(tag==="Cell"){
      if(!row||++totalCells>MAX_CELLS)fail("příliš mnoho buněk");
      currentCell=integer(attrs["ss:Index"],nextCell+1,nextCell+1,MAX_COLUMNS)-1;
      const span=integer(attrs["ss:MergeAcross"],0,0,MAX_COLUMNS-1);
      nextCell=currentCell+span+1;
      if(nextCell>MAX_COLUMNS)fail("sloučená buňka mimo rozsah");
      while(row.length<currentCell)row.push("");
      cellHasData=false;
    }else if(tag==="Data"){
      if(cellHasData||!["String","Number","DateTime"].includes(attrs["ss:Type"]))fail("neplatný/duplicitní obsah buňky");
      cellHasData=true;dataText="";dataType=attrs["ss:Type"];
    }
    stack.push(tag);
    if(match[3])close(tag);
  }
  if(stack.length||!closed||!sheets.size)fail("neúplný workbook");
  return sheets;
}

const COLUMNS=["Issuer Ticker","Name","Sector","Asset Class","Market Value","Weight (%)",
  "Notional Value","Nominal","Market Currency"];
const FOOTER="Detailed Holdings and Analytics contains detailed portfolio holdings information and select analytics.";
function one(rows:string[][],key:string):string[]{
  const matches=rows.filter(row=>row[0]===key);
  if(matches.length!==1)fail("chybějící/duplicitní údaj "+key);
  return matches[0];
}
function number(raw:string):string{
  if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw)||!Number.isFinite(Number(raw.replaceAll(",",""))))
    fail("neplatné číslo podkladu");
  return raw.replaceAll(",","");
}
const csvCell=(text:string)=>'"'+text.replaceAll('"','""')+'"';

/** Normalize the verified table to the existing strict CSV financial validator.
 * No inferred identifiers, exchange or issuer country are supplied. */
export function readIsharesWorkbook(xml:string,identity:IsharesWorkbookIdentity):{csv:string;valuation:IsharesWorkbookValuation}{
  const sheets=readWorkbook(xml,identity);
  const required=(name:string)=>{
    const rows=sheets.get(name);
    if(!rows)fail("chybí list "+name);
    return rows;
  };
  const header=required("Fund Header"),facts=required("Key Facts");
  const baseCurrencyLabel=identity.baseCurrencyLabel??"Base Currency";
  if(facts.filter(row=>row[0]==="Base Currency"||row[0]==="Fund Base Currency").length!==1)
    fail("chybějící/duplicitní základní měna fondu");
  if(header[0]?.length!==1||header[0][0]!==identity.fundName||
      one(facts,"ISIN")[1]!==identity.isin||
      one(facts,baseCurrencyLabel)[1]!==identity.currency||
      one(facts,"Share Class Currency")[1]!==identity.currency||
      one(facts,"Use of Income")[1]!==identity.income||
      one(facts,"Benchmark Index")[1]!==identity.benchmark||
      one(facts,"Asset Class")[1]!=="Equity")fail("identita fondu neodpovídá povolenému zdroji");
  const holdings=required("Holdings");
  const columns=identity.includeTypeColumn?[...COLUMNS.slice(0,2),"Type",...COLUMNS.slice(2)]:COLUMNS;
  if(holdings[0]?.length!==1||holdings[0][0]!=="All"||
      holdings[1]?.length!==2||holdings[1][0]!=="as of"||
      JSON.stringify(holdings[2])!==JSON.stringify(columns))fail("neznámá tabulka úplného složení");
  const asOf=holdings[1][1];
  const count=one(required("Portfolio Characteristics"),"Number of Holdings");
  if(!/^[1-9]\d*$/.test(count[1]??"")||Number(count[1])>25_000||
      count[2]!=="as of "+asOf)fail("chybí odpovídající datum/počet podkladů");
  // Whole-fund assets are independent of rounded constituent weights. Never
  // substitute the share-class assets or per-share NAV for this exact field.
  if(facts.filter(row=>row[0]?.toLowerCase()==="net assets of fund").length!==1)
    fail("chybějící/duplicitní Net Assets of Fund");
  const assets=one(facts,"Net Assets of Fund");
  if(assets.length!==3||assets[2]!=="as of "+asOf||
      !assets[1]?.startsWith(identity.currency+" "))fail("neplatné datum nebo měna Net Assets of Fund");
  const netAssetsOfFund=Number(number(assets[1].slice(identity.currency.length+1)));
  if(!Number.isFinite(netAssetsOfFund)||netAssetsOfFund<=0)fail("Net Assets of Fund musí být konečné a kladné");

  const csv:string[][]=[
    ["Fund Holdings as of",asOf],
    ["Ticker","Name","Sector","Asset Class","Market Value","Weight (%)",
      "Exchange","Location","Market Currency",...(identity.includeTypeColumn?["Type"]:[])],
  ];
  let tail=false,footer=false,equities=0;
  for(const cells of holdings.slice(3)){
    if(cells.every(value=>!value)){tail=true;continue;}
    if(cells.length===1&&cells[0]===FOOTER&&!footer){tail=true;footer=true;continue;}
    if(tail||cells.length!==columns.length)fail("poškozený/neočekávaný řádek složení");
    const type=identity.includeTypeColumn?cells[2]:null;
    const canonical=identity.includeTypeColumn?[...cells.slice(0,2),...cells.slice(3)]:cells;
    const [ticker,name,sector,kind,market,weight,notional,nominal,currency]=canonical;
    if(!ticker||!name||!sector||!/^[A-Z]{3}$/.test(currency)||
        !["Equity","Cash","Cash Collateral and Margins","Money Market","FX","Futures"].includes(kind)||
        !market.startsWith(identity.currency+" "))fail("neplatná klasifikace nebo měna podkladu");
    // Metadata counts source Equity lines, before any Type-aware economic
    // classification (for example an explicit CFD remains non-stock).
    if(kind==="Equity")equities++;
    const value=number(market.slice(identity.currency.length+1));
    number(notional);number(nominal);
    csv.push([ticker,name,sector,kind,value,number(weight),"","",currency,...(type===null?[]:[type])]);
  }
  if(!footer||equities!==Number(count[1]))fail("počet akcií neodpovídá úplnému složení");
  // Source tickers alone cannot identify distinct listings. Reserve ALL raw
  // symbols before generating any row ID, including future rows and non-stock
  // positions. Even identical names/currencies must not collapse two lines.
  const positions=csv.slice(2),counts=new Map<string,number>();
  const reserved=new Set(positions.map(row=>row[0].toUpperCase()));
  for(const row of positions){
    if(row[3]==="Equity"){
      const ticker=row[0].toUpperCase();
      counts.set(ticker,(counts.get(ticker)??0)+1);
    }
  }
  const assigned=new Set<string>();
  for(let index=0;index<positions.length;index++){
    const row=positions[index];
    if(row[3]!=="Equity")continue;
    const ticker=row[0].toUpperCase();
    let symbol=ticker;
    if(ticker==="-"||(counts.get(ticker)??0)>1){
      // Holdings has three header rows. The ID refers to this snapshot's
      // original worksheet row, not an inferred stable cross-date security.
      const suffix="#ROW"+(index+4);
      symbol=ticker+"@WORKBOOK"+suffix;
      for(let collision=1;reserved.has(symbol);collision++){
        symbol=ticker+"@WORKBOOK-"+collision+suffix;
      }
      reserved.add(symbol);
    }
    if(assigned.has(symbol))fail("duplicitní identita zdrojového řádku");
    assigned.add(symbol);row[0]=symbol;
  }
  return {csv:csv.map(row=>row.map(csvCell).join(",")).join("\n"),
    valuation:{fundIsin:identity.isin,asOf,currency:identity.currency,netAssetsOfFund}};
}

/** Text-only compatibility helper. Financial readers of a workbook must use
 * readIsharesWorkbook and pass its separately checked whole-fund valuation. */
export function isharesWorkbookCsv(xml:string,identity:IsharesWorkbookIdentity):string{
  return readIsharesWorkbook(xml,identity).csv;
}
