// HTTP policy for the local public CPI cache. The route separately applies
// FinanceOS's shared loopback and same-origin guard before this handler.
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
// Next's production Request can expose an empty incoming POST as a stream.
// Reject declared nonempty bodies and check the actual stream to EOF, never
// consume arbitrary request data or wait indefinitely before an external call.
async function emptyPost(request){
  const length=request.headers.get("content-length");
  if(length!==null&&length!=="0")return false;
  if(request.headers.has("transfer-encoding"))return false;
  if(request.body===null)return true;
  let reader,timer;
  try{
    reader=request.body.getReader();
    const result=await Promise.race([reader.read(),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1000);})]);
    return result?.done===true;
  }catch{return false;}
  finally{
    clearTimeout(timer);
    if(reader){void reader.cancel().catch(()=>{});reader.releaseLock();}
  }
}
export async function serveCsuAnnualCpi(request,cache,{preview=false}={}){
  const reject=(error,status)=>Response.json({error},{status,headers});
  if(new URL(request.url).search)return reject("Neplatný požadavek na inflaci.",400);
  if(!["GET","POST"].includes(request.method))return reject("Nepodporovaná metoda.",405);
  if(preview&&request.method==="POST")return reject("Živá aktualizace inflace není v Preview povolena.",403);
  if(request.method==="POST"&&!await emptyPost(request))return reject("Požadavek nesmí obsahovat data.",400);
  try{
    // GET is entirely passive, including on an empty cache. Only an explicit
    // POST may contact the fixed public ČSÚ endpoint, subject to throttling.
    const snapshot=request.method==="GET"?cache.peek():await cache.get({refresh:true});
    return Response.json(snapshot,{headers});
  }catch{return reject("Inflaci se nepodařilo načíst.",500);}
}
