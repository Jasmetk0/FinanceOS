export const INSTRUMENT_OPTION_LIMIT=50;
const normalize=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();

/** A bounded native select; every instrument remains findable by exact ID or label.
 * Retain the selected option even if a new query would otherwise hide it. */
export function instrumentOptions<T extends {assetId:string}>(positions:readonly T[],query:string,selected:string,label:(position:T)=>string){
 const term=normalize(query);
 const matches=term?positions.filter(p=>normalize(p.assetId).includes(term)||normalize(label(p)).includes(term)):positions;
 const exact=term?matches.find(p=>normalize(p.assetId)===term):undefined;
 const visible=exact?[exact,...matches.filter(p=>p!==exact).slice(0,INSTRUMENT_OPTION_LIMIT-1)]:matches.slice(0,INSTRUMENT_OPTION_LIMIT);
 if(selected&&!visible.some(p=>p.assetId===selected)){
   const current=positions.find(p=>p.assetId===selected);
   if(current)visible.push(current);
 }
 return {visible,matchingCount:matches.length};
}
