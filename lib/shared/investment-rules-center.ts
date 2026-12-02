import {evaluatePositionLimits,type RiskHolding} from "./direct-position-risk.ts";
import {evaluateBudgets,type BudgetData} from "./position-budgets.ts";
import type {InvestmentPlanSnapshot} from "./investment-plan-snapshot.ts";
export const RULE_GROUPS=["dca","weights","budgets","lookthrough","sectors","locations"] as const;
export type RuleGroup=typeof RULE_GROUPS[number];
export type RuleStatus="breach"|"recorded"|"unknown"|"scheduled"|"active"|"paused"|"superseded"|"open-xray";
export type RuleRow={id:string;group:RuleGroup;label:string;identity:string;limit:number;unit:"pct"|"czk";status:RuleStatus;value:number|null;detail:string;href:string};
const priority:Record<RuleStatus,number>={breach:0,unknown:1,"open-xray":2,active:3,paused:4,scheduled:5,recorded:6,superseded:7};
export function buildInvestmentRules(snapshot:InvestmentPlanSnapshot,holdings:readonly RiskHolding[],budgets:BudgetData,asOf:string){
  const rows:RuleRow[]=[];
  const phases=snapshot.dca;
  const active=new Map<string,string>();
  for(const p of phases)if(p.start<=asOf&&(!active.has(p.assetId)||active.get(p.assetId)!<p.start))active.set(p.assetId,p.start);
  for(const p of phases)rows.push({id:JSON.stringify(["dca",p.assetId,p.start]),group:"dca",label:p.label,identity:p.assetId,limit:p.amountCzk,unit:"czk",status:p.start>asOf?"scheduled":active.get(p.assetId)!==p.start?"superseded":p.amountCzk===0?"paused":"active",value:null,detail:p.start+" · "+({daily:"denně",weekly:"týdně",monthly:"měsíčně"}[p.frequency]),href:"/plan#dca-manager"});
  for(const p of evaluatePositionLimits(holdings,snapshot.weights).checks)rows.push({id:JSON.stringify(["weights",p.assetId]),group:"weights",label:p.label,identity:p.assetId,limit:p.maxWeightPct,unit:"pct",status:p.status==="over"?"breach":p.status==="within"?"recorded":"unknown",value:p.weightPct,detail:"Kladné evidované přímé pozice",href:"/investments#direct-limits"});
  for(const p of evaluateBudgets(budgets,snapshot.budgets))rows.push({id:JSON.stringify(["budgets",p.assetId,p.kind]),group:"budgets",label:p.label,identity:p.assetId,limit:p.capCzk,unit:"czk",status:p.status==="over"?"breach":p.status==="recorded_within"?"recorded":"unknown",value:p.value,detail:p.kind==="purchases"?"Hrubé evidované nákupy · historie může být neúplná":"Poslední evidovaná tržní hodnota",href:"/investments#position-budgets"});
  for(const p of snapshot.lookthrough??[])rows.push({id:JSON.stringify(["lookthrough",p.key]),group:"lookthrough",label:p.label,identity:p.key,limit:p.maxWeightPct,unit:"pct",status:"open-xray",value:null,detail:"Přímá a nepřímá expozice podle ISIN",href:"/xray#lookthrough-limits"});
  for(const p of snapshot.sectors??[])rows.push({id:JSON.stringify(["sectors",p.sector]),group:"sectors",label:p.label,identity:p.sector,limit:p.maxWeightPct,unit:"pct",status:"open-xray",value:null,detail:"Sektorová expozice podle doložených podkladů",href:"/xray#sector-limits"});
  for(const p of snapshot.locations??[])rows.push({id:JSON.stringify(["locations",p.location]),group:"locations",label:p.label,identity:p.location,limit:p.maxWeightPct,unit:"pct",status:"open-xray",value:null,detail:"Geografická evidence iShares Location",href:"/xray#location-limits"});
  rows.sort((a,b)=>priority[a.status]-priority[b.status]||a.label.localeCompare(b.label)||a.id.localeCompare(b.id));
  const counts=Object.fromEntries(RULE_GROUPS.map(group=>[group,rows.filter(r=>r.group===group).length])) as Record<RuleGroup,number>;
  return {rows,counts,breaches:rows.filter(r=>r.status==="breach").length,unknown:rows.filter(r=>r.status==="unknown").length,requiresXray:rows.filter(r=>r.status==="open-xray").length};
}
export function filterInvestmentRules(rows:readonly RuleRow[],group:RuleGroup|"all",query:string,attentionOnly:boolean){
  const q=query.trim().toLocaleLowerCase("cs-CZ");
  return rows.filter(r=>(group==="all"||r.group===group)&&(!attentionOnly||["breach","unknown","open-xray"].includes(r.status))&&(!q||(r.label+" "+r.identity+" "+r.detail).toLocaleLowerCase("cs-CZ").includes(q)));
}
