export const MAX_HISTORICAL_PRICE_CSV_SIZE=8*1024*1024;
export const MAX_HISTORICAL_PRICE_CSV_ROWS=25_000;
const MAX_COLUMNS=128;
type Delimiter=","|";"|"\t";
export type HistoricalPriceCsv={headers:string[];rows:string[][];delimiter:Delimiter};

function normalizeHeader(value:string){
 return value.trim().toLowerCase().replace(/[_-]+/g," ").replace(/\s+/g," ").trim();
}

function parseWithDelimiter(source:string,delimiter:Delimiter):HistoricalPriceCsv{
 const records:string[][]=[];
 let row:string[]=[],cell="",state:"start"|"plain"|"quoted"|"closed"="start";
 const endCell=()=>{
  row.push(cell.trim());
  if(row.length>MAX_COLUMNS)throw new Error("CSV obsahuje příliš mnoho sloupců.");
  cell="";state="start";
 };
 const endRecord=()=>{
  endCell();
  if(row.length!==1||row[0]!==""){
   records.push(row);
   if(records.length>MAX_HISTORICAL_PRICE_CSV_ROWS+1)throw new Error("CSV obsahuje více než 25 000 datových řádků.");
  }
  row=[];
 };
 for(let i=0;i<source.length;i++){
  const char=source[i];
  if(state==="quoted"){
   if(char==='"'){
    if(source[i+1]==='"'){cell+='"';i++;}
    else state="closed";
   }else cell+=char;
   continue;
  }
  if(char===delimiter){endCell();continue;}
  if(char==="\r"||char==="\n"){
   if(char==="\r"&&source[i+1]==="\n")i++;
   endRecord();continue;
  }
  if(char==='"'){
   if(state!=="start")throw new Error("Neplatné uvozovky v CSV.");
   state="quoted";continue;
  }
  if(state==="closed")throw new Error("Neočekávaný znak za uvozovkami v CSV.");
  state="plain";cell+=char;
 }
 if(state==="quoted")throw new Error("Neukončené uvozovky v CSV.");
 endRecord();
 if(records.length<2)throw new Error("CSV musí obsahovat hlavičku a alespoň jeden cenový řádek.");
 const [headers,...rows]=records;
 const normalized=headers.map(normalizeHeader);
 if(headers.length<2||normalized.some(h=>!h)||new Set(normalized).size!==headers.length)
  throw new Error("CSV musí mít alespoň dva jedinečné, neprázdné názvy sloupců.");
 if(rows.some(r=>r.length!==headers.length))
  throw new Error("Počet sloupců v CSV neodpovídá hlavičce.");
 return {headers,rows,delimiter};
}

/** Accept only one structurally valid dialect. Quoted delimiters do not
 * determine the dialect. Fail closed on ambiguous or malformed files. */
export function parseHistoricalPriceCsv(text:string):HistoricalPriceCsv{
 if(typeof text!=="string"||text.length>MAX_HISTORICAL_PRICE_CSV_SIZE||text.includes("\0")||text.includes("\uFFFD"))
  throw new Error("CSV je příliš velké nebo obsahuje neplatné znaky.");
 const source=text.replace(/^\uFEFF/,"");
 const candidates:HistoricalPriceCsv[]=[];
 for(const delimiter of [",",";","\t"] as const){
  try{candidates.push(parseWithDelimiter(source,delimiter));}catch{/* invalid dialect */}
 }
 if(candidates.length!==1)throw new Error(candidates.length>1
  ?"Nejednoznačný oddělovač CSV. Použij jediný oddělovač sloupců."
  :"Neplatné CSV: zkontroluj uvozovky, jedinečné hlavičky, počet sloupců a limit 25 000 řádků.");
 return candidates[0];
}

/** No substring matching or preference for the first of multiple candidates. */
export function autoHistoricalPriceColumn(headers:readonly string[],aliases:readonly string[]):string{
 const wanted=new Set(aliases.map(normalizeHeader));
 const matches=headers.filter(h=>wanted.has(normalizeHeader(h)));
 return matches.length===1?matches[0]:"";
}

export function historicalPriceColumnIndices(headers:readonly string[],date:string,close:string,currency:string){
 const dateIndex=headers.indexOf(date),closeIndex=headers.indexOf(close);
 const currencyIndex=currency?headers.indexOf(currency):-1;
 if(dateIndex<0||closeIndex<0||dateIndex===closeIndex||
  (currency&&(currencyIndex<0||currencyIndex===dateIndex||currencyIndex===closeIndex)))return null;
 return {dateIndex,closeIndex,currencyIndex};
}
