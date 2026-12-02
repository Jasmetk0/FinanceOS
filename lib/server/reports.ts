import { getDb } from "@/lib/server/db";
import {readAnnualReports} from "./annual-report-evidence";
export type {AnnualProviderReport} from "./annual-report-evidence";
export function getAnnualReports(){return readAnnualReports(getDb());}

