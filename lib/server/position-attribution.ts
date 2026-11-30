import type {DatabaseSync} from "node:sqlite";
const KINDS=["dividend","interest","fee"] as const;
type Kind=typeof KINDS[number];
type Flow={knownCzk:number;count:number;missing:number};
type Flows=Record<Kind,Flow>;
const empty=():Flows=>({dividend:{knownCzk:0,count:0,missing:0},interest:{knownCzk:0,count:0,missing:0},fee:{knownCzk:0,count:0,missing:0}});
type Row={assetId:string;symbol:string;name:string;provider:string;holdingCount:number;knownPnlCzk:number;missingPnlCount:number;completePnlCzk:number|null;flows:Flows};
/** Snapshot P/L and dated signed ledger amounts are separate evidence.
 * No inferred realized P/L, lot costs, fees embedded in trades or tax. */
export function readPositionAttribution(db:DatabaseSync){
 db.exec("SAVEPOINT position_attribution");
 try{
   const assets=db.prepare(`
     SELECT a.id,a.symbol,a.name,a.provider,COUNT(*) AS n,
       SUM(CASE WHEN h.unrealized_pnl_czk BETWEEN -1e300 AND 1e300 THEN h.unrealized_pnl_czk ELSE 0 END) AS known,
       SUM(CASE WHEN h.unrealized_pnl_czk BETWEEN -1e300 AND 1e300 THEN 0 ELSE 1 END) AS missing
     FROM holdings h JOIN assets a ON a.id=h.asset_id JOIN accounts ac ON ac.id=h.account_id
     WHERE ac.type IN ('brokerage','crypto','p2p') GROUP BY a.id
   `).all();
   const flows=db.prepare(`
     SELECT a.id,a.symbol,a.name,a.provider,t.kind,COUNT(*) AS n,
       SUM(CASE WHEN t.amount_czk BETWEEN -1e300 AND 1e300 THEN t.amount_czk ELSE 0 END) AS known,
       SUM(CASE WHEN t.amount_czk BETWEEN -1e300 AND 1e300 THEN 0 ELSE 1 END) AS missing
     FROM transactions t JOIN accounts ac ON ac.id=t.account_id LEFT JOIN assets a ON a.id=t.asset_id
     WHERE ac.type IN ('brokerage','crypto','p2p') AND t.kind IN ('dividend','interest','fee')
     GROUP BY a.id,t.kind
   `).all();
   const map=new Map<string,Row>();
   const row=(r:Record<string,unknown>)=>{
     const id=String(r.id);
     let v=map.get(id);
     if(!v){v={assetId:id,symbol:String(r.symbol),name:String(r.name),provider:String(r.provider),holdingCount:0,knownPnlCzk:0,missingPnlCount:0,completePnlCzk:null,flows:empty()};map.set(id,v);}
     return v;
   };
   for(const a of assets){
     const v=row(a);
     v.holdingCount=Number(a.n);v.knownPnlCzk=Number(a.known);v.missingPnlCount=Number(a.missing);
     v.completePnlCzk=v.missingPnlCount===0&&Number.isFinite(v.knownPnlCzk)?v.knownPnlCzk:null;
   }
   const unassigned=empty(),totals=empty();
   for(const f of flows){
     const kind=String(f.kind) as Kind;
     const values={knownCzk:Number(f.known),count:Number(f.n),missing:Number(f.missing)};
     if(!Number.isFinite(values.knownCzk))throw new RangeError("Neplatný součet transakcí.");
     const target=f.id===null?unassigned:row(f).flows;
     target[kind]=values;
     totals[kind].knownCzk+=values.knownCzk;totals[kind].count+=values.count;totals[kind].missing+=values.missing;
   }
   const positions=[...map.values()].sort((a,b)=>a.symbol.localeCompare(b.symbol)||a.assetId.localeCompare(b.assetId));
   let knownPnlCzk=0,holdingCount=0,missingPnlCount=0,positiveCzk=0,negativeCzk=0;
   for(const r of positions){
     if(!Number.isFinite(r.knownPnlCzk))throw new RangeError("Neplatný součet P/L.");
     knownPnlCzk+=r.knownPnlCzk;holdingCount+=r.holdingCount;missingPnlCount+=r.missingPnlCount;
     positiveCzk+=Math.max(0,r.knownPnlCzk);negativeCzk+=Math.min(0,r.knownPnlCzk);
   }
   if(![knownPnlCzk,positiveCzk,negativeCzk,...KINDS.map(k=>totals[k].knownCzk)].every(Number.isFinite))throw new RangeError("Neplatné celkové součty.");
   db.exec("RELEASE position_attribution");
   return {positions,unassigned,totals,knownPnlCzk,holdingCount,missingPnlCount,positiveCzk,negativeCzk,completePnlCzk:holdingCount>0&&missingPnlCount===0?knownPnlCzk:null};
 }catch(e){db.exec("ROLLBACK TO position_attribution");db.exec("RELEASE position_attribution");throw e;}
}
