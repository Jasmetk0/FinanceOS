import {runRetirementMonteCarlo,runRetirementMonteCarloWithContributions,solveRiskContribution,solveRiskRetirementAge,solveRiskWithdrawal,compareWithdrawalStrategies,runCorrelatedRetirement,runHistoricalBootstrap,compareRetirementCrises,runRetirementCrisisArm} from "./risk.ts";
import {compareFireScenarios} from "./fire-scenario-comparison.ts";
export const riskJobs={
 monteCarlo:runRetirementMonteCarlo,
 scheduledMonteCarlo:runRetirementMonteCarloWithContributions,
 contribution:solveRiskContribution,
 age:solveRiskRetirementAge,
 withdrawal:solveRiskWithdrawal,
 strategies:compareWithdrawalStrategies,
 correlated:runCorrelatedRetirement,
 bootstrap:runHistoricalBootstrap,
 scenarios:compareFireScenarios,
 crises:compareRetirementCrises,
 crisisArm:runRetirementCrisisArm,
};
type Jobs=typeof riskJobs;
export type RiskJobKind=keyof Jobs;
export type RiskJob<K extends RiskJobKind=RiskJobKind>={[P in K]:{kind:P;args:Parameters<Jobs[P]>}}[K];
export type RiskJobResult<K extends RiskJobKind>=ReturnType<Jobs[K]>;
export type RiskReply={ok:true;result:RiskJobResult<RiskJobKind>}|{ok:false;error:string};
export function dispatchRiskJob(job:RiskJob):RiskReply{
 try{
   switch(job.kind){
     case "monteCarlo":return {ok:true,result:riskJobs.monteCarlo(...job.args)};
     case "scheduledMonteCarlo":return {ok:true,result:riskJobs.scheduledMonteCarlo(...job.args)};
     case "contribution":return {ok:true,result:riskJobs.contribution(...job.args)};
     case "age":return {ok:true,result:riskJobs.age(...job.args)};
     case "withdrawal":return {ok:true,result:riskJobs.withdrawal(...job.args)};
     case "strategies":return {ok:true,result:riskJobs.strategies(...job.args)};
     case "correlated":return {ok:true,result:riskJobs.correlated(...job.args)};
     case "bootstrap":return {ok:true,result:riskJobs.bootstrap(...job.args)};
     case "scenarios":return {ok:true,result:riskJobs.scenarios(...job.args)};
     case "crises":return {ok:true,result:riskJobs.crises(...job.args)};
     case "crisisArm":return {ok:true,result:riskJobs.crisisArm(...job.args)};
     default:throw new Error("Neznámý typ výpočtu.");
   }
 }catch(e){return {ok:false,error:e instanceof Error?e.message:String(e)};}
}
