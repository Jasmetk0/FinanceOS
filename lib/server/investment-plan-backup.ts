import {createHash} from "node:crypto";
import type {DatabaseSync} from "node:sqlite";
import {validateInvestmentPlanSnapshot,type SavedInvestmentPlan} from "../shared/investment-plan-snapshot.ts";

export const INVESTMENT_PLAN_BACKUP_KEY="investment_plan_snapshot_v1";
export class PlanBackupConflict extends Error {}
export function readInvestmentPlanBackup(db:DatabaseSync):SavedInvestmentPlan{
  const row=db.prepare("SELECT value,updated_at FROM plan_settings WHERE key=?").get(INVESTMENT_PLAN_BACKUP_KEY);
  if(!row)return {revision:null,updatedAt:null,snapshot:null};
  const raw=String(row.value);
  const updatedAt=String(row.updated_at);
  return {revision:createHash("sha256").update(JSON.stringify([raw,updatedAt])).digest("hex"),updatedAt,snapshot:validateInvestmentPlanSnapshot(JSON.parse(raw))};
}
export function writeInvestmentPlanBackup(db:DatabaseSync,input:unknown,expectedRevision:string|null):SavedInvestmentPlan{
  const snapshot=validateInvestmentPlanSnapshot(input);
  db.exec("SAVEPOINT investment_plan_backup");
  try{
    const before=readInvestmentPlanBackup(db);
    if(before.revision!==expectedRevision)throw new PlanBackupConflict("Záloha se mezitím změnila. Načti ji znovu.");
    db.prepare(`INSERT INTO plan_settings(key,value,updated_at) VALUES(?,?,?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`)
      .run(INVESTMENT_PLAN_BACKUP_KEY,JSON.stringify(snapshot),new Date().toISOString());
    const after=readInvestmentPlanBackup(db);
    db.exec("RELEASE investment_plan_backup");
    return after;
  }catch(error){
    db.exec("ROLLBACK TO investment_plan_backup");
    db.exec("RELEASE investment_plan_backup");
    throw error;
  }
}
