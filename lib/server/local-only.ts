import { NextResponse } from "next/server";
import {localRequestRejection} from "@/lib/shared/local-request-policy";

export function localOnly(request: Request): NextResponse | null {
 const rejection=localRequestRejection(request);
 return rejection?NextResponse.json({error:rejection.message},{status:rejection.status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}}):null;
}
