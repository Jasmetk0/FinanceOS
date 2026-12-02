import {NextResponse,type NextRequest} from "next/server";
import {localOnly} from "@/lib/server/local-only";

// Guard pages as well as API routes; route-local checks remain defense in depth.
export function proxy(request:NextRequest){
 const blocked=localOnly(request);
 if(blocked)return blocked;
 const response=NextResponse.next();
 if(request.nextUrl.pathname.startsWith("/api/")){
   response.headers.set("Cache-Control","private, no-store");
   response.headers.set("X-Content-Type-Options","nosniff");
 }
 return response;
}
