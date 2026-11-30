import {dispatchRiskJob,type RiskJob} from "./risk-jobs.ts";
// The project uses DOM typings; this narrow port describes only the
// dedicated worker APIs needed here, without mixing global DOM/WebWorker libs.
const port=self as unknown as {onmessage:((event:MessageEvent<RiskJob>)=>void)|null;postMessage:(value:unknown)=>void};
port.onmessage=event=>port.postMessage(dispatchRiskJob(event.data));
