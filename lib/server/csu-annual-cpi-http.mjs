// HTTP policy for the local public CPI cache. The route separately applies
// FinanceOS's shared loopback and same-origin guard before this handler.
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export async function serveCsuAnnualCpi(request,cache,{preview=false}={}){
  const reject=(error,status)=>Response.json({error},{status,headers});
  if(new URL(request.url).search)return reject("Neplatný požadavek na inflaci.",400);
  if(!["GET","POST"].includes(request.method))return reject("Nepodporovaná metoda.",405);
  if(request.method==="POST"&&request.body!==null)return reject("Požadavek nesmí obsahovat data.",400);
  if(preview&&request.method==="POST")return reject("Živá aktualizace inflace není v Preview povolena.",403);
  try{
    // GET is entirely passive, including on an empty cache. Only an explicit
    // POST may contact the fixed public ČSÚ endpoint, subject to throttling.
    const snapshot=request.method==="GET"?cache.peek():await cache.get({refresh:true});
    return Response.json(snapshot,{headers});
  }catch{return reject("Inflaci se nepodařilo načíst.",500);}
}
