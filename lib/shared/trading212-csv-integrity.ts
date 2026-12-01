// Strict cash export framing. Never interpret a truncated report as a
// complete empty or partial history. Error strings contain no broker data.
export function parseTrading212Csv(text:string):Array<Record<string,string>>{
 const rows:string[][]=[];
 let row:string[]=[],field="",state:"plain"|"quoted"|"closed"="plain";
 const endField=()=>{row.push(field);field="";state="plain";};
 const endRow=()=>{endField();if(row.some(v=>v.trim()))rows.push(row);row=[];};
 const malformed=()=>new Error("Trading 212 CSV export has invalid row structure.");
 text=text.replace(/^\uFEFF/,"");
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(state==="quoted"){
   if(ch==='"'){if(text[i+1]==='"'){field+='"';i++;}else state="closed";}
   else field+=ch;
   continue;
  }
  if(ch===","){endField();continue;}
  if(ch==="\n"||ch==="\r"){
   if(ch==="\r"&&text[i+1]==="\n")i++;
   endRow();continue;
  }
  if(state==="closed")throw malformed();
  if(ch==='"'){if(field.length)throw malformed();state="quoted";}
  else field+=ch;
 }
 if(state==="quoted")throw malformed();
 if(field.length||row.length||state==="closed")endRow();
 const header=rows.shift()?.map(v=>v.trim())??[];
 if(!header.length||header.some(v=>!v)||new Set(header.map(v=>v.toLowerCase())).size!==header.length||
    rows.some(v=>v.length!==header.length))throw malformed();
 return rows.map(values=>Object.fromEntries(header.map((name,i)=>[name,values[i]])));
}

/** Time (UTC) is UTC even when the export omits the offset. Reject invalid
 * calendar dates instead of letting Date silently roll them into next month. */
export function normalizeTrading212CsvUtc(value:string):string|null{
 const raw=value.trim().replace(/\uFFFD(?=:\d{2}$)/,"+00");
 const m=/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})?$/i.exec(raw);
 if(!m)return null;
 const local=m[1]+"T"+m[2]+(m[3]??"");
 const calendar=new Date(local+"Z");
 if(!Number.isFinite(calendar.getTime())||calendar.toISOString().slice(0,19)!==local.slice(0,19))return null;
 const utc=new Date(local+(m[4]??"Z"));
 return Number.isFinite(utc.getTime())?utc.toISOString():null;
}

export type CashIdentity={id:string;occurredAt:string;currency:string;amount:number;kind:string;category:string};
export function validateTrading212CashIdentities(rows:readonly CashIdentity[]){
 const seen=new Map<string,string>();
 for(const row of rows){
  if(!row.id.trim()||!normalizeTrading212CsvUtc(row.occurredAt)||!/^[A-Z]{3}$/.test(row.currency)||!Number.isFinite(row.amount))
   throw new Error("Trading 212 CSV export has an invalid recognized cash movement.");
  const key=JSON.stringify([row.occurredAt,row.currency,row.amount,row.kind,row.category]);
  const prior=seen.get(row.id);
  if(prior!==undefined&&prior!==key)throw new Error("Trading 212 CSV export has conflicting cash identities.");
  seen.set(row.id,key);
 }
}
