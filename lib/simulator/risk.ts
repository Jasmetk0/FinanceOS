/**
 * Reproducible, local-only retirement Monte Carlo.
 *
 * Nominal monthly gross returns are i.i.d. lognormal with E[gross per
 * calendar year] = 1 + expectedAnnualReturnPct/100. Geometric median
 * growth is LOWER when volatility > 0; do not confuse expected simple
 * annual return with long-run investor CAGR.
 *
 * No brokerage transactions or provider secrets are read or mutated.
 */
export interface RetirementRiskInputs {
  currentAge: number;
  years: number;
  retirementAfterYears: number;
  initialCzk: number;
  monthlyContributionCzk: number;
  annualContributionIncreasePct: number;
  expectedAnnualReturnPct: number;
  annualVolatilityPct: number;
  annualInflationPct: number;
  retirementIncomeMonthlyRealCzk: number;
  goalWithdrawalRatePct: number;
  trials: number;
  seed: number;
}

export interface RetirementRiskYearPoint {
  year: number;
  p10RealCzk: number;
  medianRealCzk: number;
  p90RealCzk: number;
  fundedThroughYearPct: number;
  goalCapitalAtYearPct: number;
}

export interface RetirementRiskResult {
  points: RetirementRiskYearPoint[];
  trials: number;
  retirementGoalRealCzk: number;
  retirementGoalHitPct: number;
  incomeFundedPct: number;
  exhaustedPaths: number;
  medianFinalRealCzk: number;
  p10FinalRealCzk: number;
  p90FinalRealCzk: number;
  medianMarketMaxDrawdownPct: number;
  jointSuccessPct: number;
  medianRealShortfallCzk: number;
  p90RealShortfallCzk: number;
  medianFailedRealShortfallCzk: number | null;
  medianFirstFailedMonth: number | null;
  incomeFundedSamplingIntervalPct: [number, number];
}

export const RETIREMENT_RISK_DEFAULTS: RetirementRiskInputs = {
  currentAge: 22,
  years: 60,
  retirementAfterYears: 25,
  initialCzk: 500_000,
  monthlyContributionCzk: 5_000,
  annualContributionIncreasePct: 2.9,
  expectedAnnualReturnPct: 10,
  annualVolatilityPct: 20,
  annualInflationPct: 2.9,
  retirementIncomeMonthlyRealCzk: 50_000,
  goalWithdrawalRatePct: 3,
  trials: 2000,
  seed: 42,
};

function finite(value: number) { return typeof value === "number" && Number.isFinite(value); }
export function validateRetirementRisk(input: RetirementRiskInputs) {
  if (Object.values(input).some((value) => !finite(value))) throw new RangeError("Všechny parametry musí být konečná čísla.");
  if (!Number.isInteger(input.currentAge) || input.currentAge < 0 || input.currentAge > 100 ||
    !Number.isInteger(input.years) || input.years < 1 || input.years > 100 ||
    !Number.isInteger(input.retirementAfterYears) || input.retirementAfterYears < 0 ||
    input.retirementAfterYears >= input.years ||
    input.initialCzk < 0 || input.initialCzk > 1e12 ||
    input.monthlyContributionCzk < 0 || input.monthlyContributionCzk > 1e9 ||
    input.retirementIncomeMonthlyRealCzk < 0 || input.retirementIncomeMonthlyRealCzk > 1e9 ||
    input.expectedAnnualReturnPct <= -100 || input.expectedAnnualReturnPct > 100 ||
    input.annualVolatilityPct < 0 || input.annualVolatilityPct > 150 ||
    input.annualInflationPct <= -100 || input.annualInflationPct > 100 ||
    input.annualContributionIncreasePct <= -100 || input.annualContributionIncreasePct > 100 ||
    input.goalWithdrawalRatePct <= 0 || input.goalWithdrawalRatePct > 100 ||
    !Number.isInteger(input.trials) || input.trials < 100 || input.trials > 10000 ||
    !Number.isInteger(input.seed) || input.seed < 0 || input.seed > 0xffffffff) {
    throw new RangeError("Zkontroluj horizont, věk, částky, výnos, volatilitu, inflaci, počet běhů a seed.");
  }
}

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

function normalGenerator(seed: number) {
  const rng = mulberry32(seed);
  let spare: number | null = null;
  return () => {
    if (spare !== null) { const z = spare; spare = null; return z; }
    const a = Math.max(Number.MIN_VALUE, rng());
    const b = rng();
    const radius = Math.sqrt(-2 * Math.log(a));
    spare = radius * Math.sin(2 * Math.PI * b);
    return radius * Math.cos(2 * Math.PI * b);
  };
}

function quantile(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  const index = (sorted.length - 1) * p;
  const a = Math.floor(index), b = Math.ceil(index);
  return sorted[a] + (sorted[b] - sorted[a]) * (index - a);
}

function monthlyParameters(input: RetirementRiskInputs) {
  const sigma = input.annualVolatilityPct / 100 / Math.sqrt(12);
  const logDrift = Math.log1p(input.expectedAnnualReturnPct / 100) / 12 - sigma * sigma / 2;
  return { sigma, logDrift };
}

/** Wilson score interval for Monte Carlo sampling error only (95%).
 * Does not quantify uncertainty in economic assumptions or model validity. */
export function samplingIntervalPct(successes:number,trials:number):[number,number] {
  if(!Number.isInteger(trials)||trials<=0||!Number.isInteger(successes)||successes<0||successes>trials)
    throw new RangeError("Neplatný počet simulací.");
  const p=successes/trials,z=1.959963984540054,z2=z*z;
  const denominator=1+z2/trials;
  const center=(p+z2/(2*trials))/denominator;
  const half=z*Math.sqrt(p*(1-p)/trials+z2/(4*trials*trials))/denominator;
  return [successes===0?0:100*Math.max(0,center-half),successes===trials?100:100*Math.min(1,center+half)];
}

export function runRetirementMonteCarlo(input: RetirementRiskInputs): RetirementRiskResult {
  validateRetirementRisk(input);
  const {sigma,logDrift}=monthlyParameters(input),gaussian=normalGenerator(input.seed);
  return runRetirementWithGross(input,()=>Math.exp(logDrift+sigma*gaussian()));
}

/** Explicit nominal replacements at the beginning of accumulation.
 * Consume the exact same seeded market draws as the original model.
 * Never add scheduled amounts to the original contributions. */
export function runRetirementMonteCarloWithContributions(input:RetirementRiskInputs,replacements:readonly number[]):RetirementRiskResult {
  validateRetirementRisk(input);
  if(!Array.isArray(replacements)||replacements.length>60||replacements.length>input.retirementAfterYears*12||
     Array.from(replacements).some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0||!Number.isSafeInteger(Math.round(v*100))))
    throw new RangeError("Neplatný rozpis náhradních příspěvků FIRE.");
  const {sigma,logDrift}=monthlyParameters(input),gaussian=normalGenerator(input.seed);
  return runRetirementWithGross(input,()=>Math.exp(logDrift+sigma*gaussian()),replacements);
}

function runRetirementWithGross(input:RetirementRiskInputs,nextGross:(month:number,run:number)=>number,replacements:readonly number[]=[]):RetirementRiskResult {
  const months = input.years * 12;
  const retirementStartMonth = input.retirementAfterYears * 12 + 1;
  const factor = 1 + input.annualInflationPct / 100;
  const savingsIncrease = 1 + input.annualContributionIncreasePct / 100;
  const annualValues: number[][] = Array.from({ length: input.years + 1 }, () => []);
  const finalValues: number[] = [];
  const drawdowns: number[] = [];
  const requiredRealCzk = input.retirementIncomeMonthlyRealCzk * 12 / (input.goalWithdrawalRatePct / 100);
  const fundedThroughYear=new Uint32Array(input.years+1);
  const goalAtYear=new Uint32Array(input.years+1);
  const shortfalls:number[]=[],failedShortfalls:number[]=[],firstFailures:number[]=[];
  // Deterministic schedules are identical across trials. Compute only once.
  const inflationFactors=Array.from({length:months+1},(_,m)=>Math.pow(factor,m/12));
  const monthlyCash=Array.from({length:months+1},(_,m)=>m===0?0:m<retirementStartMonth?
    (m<=replacements.length?replacements[m-1]:input.monthlyContributionCzk*Math.pow(savingsIncrease,Math.floor((m-1)/12))):
    input.retirementIncomeMonthlyRealCzk*inflationFactors[m]);
  if(!Number.isFinite(requiredRealCzk)||inflationFactors.some(v=>!Number.isFinite(v)||v<=0)||monthlyCash.some(v=>!Number.isFinite(v)))
    throw new RangeError("Časový plán přesáhl podporovaný rozsah.");
  let goalHits = 0, incomeFunded = 0, exhausted = 0, jointSuccess=0;
  for (let run = 0; run < input.trials; run++) {
    let balance = input.initialCzk, failed = false, goalHit=false, realShortfall=0;
    let marketIndex = 1, marketPeak = 1, worstMarketDrawdown = 0;
    annualValues[0].push(balance);
    fundedThroughYear[0]++;
    if(balance>=requiredRealCzk)goalAtYear[0]++;
    if (input.retirementAfterYears === 0 && balance >= requiredRealCzk) {goalHits++;goalHit=true;}
    for (let month = 1; month <= months; month++) {
      const gross = nextGross(month,run);
      if(!Number.isFinite(gross)||gross<=0)throw new RangeError("Neplatný měsíční výnos.");
      marketIndex *= gross;
      marketPeak = Math.max(marketPeak, marketIndex);
      worstMarketDrawdown = Math.max(worstMarketDrawdown, 1 - marketIndex / marketPeak);
      balance *= gross;
      if (month < retirementStartMonth) {
        balance += monthlyCash[month];
      } else {
        const nominalWithdrawal=monthlyCash[month];
        const gap=Math.max(0,nominalWithdrawal-balance);
        if (gap>1e-8) {
          if(!failed)firstFailures.push(month);
          failed=true;
          realShortfall+=gap/inflationFactors[month];
        }
        balance = Math.max(0, balance - nominalWithdrawal);
      }
      const real=balance/inflationFactors[month];
      if (!Number.isFinite(balance)||!Number.isFinite(real)||!Number.isFinite(realShortfall)||!Number.isFinite(marketIndex)||marketIndex<=0)
        throw new RangeError("Výsledná hodnota simulace přesáhla podporovaný rozsah.");
      if (month === input.retirementAfterYears * 12 && input.retirementAfterYears > 0 &&
          real >= requiredRealCzk) {goalHits++;goalHit=true;}
      if (month % 12 === 0) {
        const year=month/12;
        annualValues[year].push(real);
        if(!failed)fundedThroughYear[year]++;
        if(real>=requiredRealCzk)goalAtYear[year]++;
      }
    }
    if (!failed) {incomeFunded++;if(goalHit)jointSuccess++;}
    else {exhausted++;failedShortfalls.push(realShortfall);}
    shortfalls.push(realShortfall);
    finalValues.push(balance / inflationFactors[months]);
    drawdowns.push(worstMarketDrawdown * 100);
  }
  const points: RetirementRiskYearPoint[] = annualValues.map((values, year) => {
    values.sort((a, b) => a - b);
    return { year, p10RealCzk: quantile(values, .1), medianRealCzk: quantile(values, .5), p90RealCzk: quantile(values, .9), fundedThroughYearPct:100*fundedThroughYear[year]/input.trials,goalCapitalAtYearPct:100*goalAtYear[year]/input.trials };
  });
  finalValues.sort((a, b) => a - b);
  drawdowns.sort((a, b) => a - b);
  shortfalls.sort((a,b)=>a-b);failedShortfalls.sort((a,b)=>a-b);firstFailures.sort((a,b)=>a-b);
  return {
    points, trials: input.trials,
    retirementGoalRealCzk: requiredRealCzk,
    retirementGoalHitPct: goalHits / input.trials * 100,
    incomeFundedPct: incomeFunded / input.trials * 100,
    exhaustedPaths: exhausted,
    medianFinalRealCzk: quantile(finalValues, .5),
    p10FinalRealCzk: quantile(finalValues, .1),
    p90FinalRealCzk: quantile(finalValues, .9),
    medianMarketMaxDrawdownPct: quantile(drawdowns, .5),
    jointSuccessPct:100*jointSuccess/input.trials,
    medianRealShortfallCzk:quantile(shortfalls,.5),p90RealShortfallCzk:quantile(shortfalls,.9),
    medianFailedRealShortfallCzk:failedShortfalls.length?quantile(failedShortfalls,.5):null,
    medianFirstFailedMonth:firstFailures.length?quantile(firstFailures,.5):null,
    incomeFundedSamplingIntervalPct:samplingIntervalPct(incomeFunded,input.trials),
  };
}

/** Fixed compound-return counterfactual with one explicit market shock. */
export function stressRetirement(input: RetirementRiskInputs, shockYear: number, shockPct: number) {
  validateRetirementRisk(input);
  if (!Number.isInteger(shockYear) || shockYear < 1 || shockYear > input.years ||
      !finite(shockPct) || shockPct > 0 || shockPct < -100) {
    throw new RangeError("Nastav platný rok propadu a procento ztráty.");
  }
  const returnMonth = Math.pow(1 + input.expectedAnnualReturnPct / 100, 1 / 12);
  const factor = 1 + input.annualInflationPct / 100;
  const contributionGrowth = 1 + input.annualContributionIncreasePct / 100;
  let balance = input.initialCzk;
  const points = [{ year: 0, realCzk: balance }];
  let shortfallCzk = 0;
  for (let month = 1; month <= input.years * 12; month++) {
    balance *= returnMonth;
    if (month === shockYear * 12) balance *= 1 + shockPct / 100;
    if (month <= input.retirementAfterYears * 12) {
      balance += input.monthlyContributionCzk *
        Math.pow(contributionGrowth, Math.floor((month - 1) / 12));
    } else {
      const demanded = input.retirementIncomeMonthlyRealCzk * Math.pow(factor, month / 12);
      const paid = Math.min(balance, demanded);
      shortfallCzk += demanded - paid;
      balance -= paid;
    }
    const realCzk=balance/Math.pow(factor,month/12);
    if(![balance,realCzk,shortfallCzk].every(Number.isFinite))throw new RangeError("Stresový scénář přesáhl podporovaný rozsah.");
    if (month % 12 === 0) points.push({ year: month / 12, realCzk });
  }
  return { points, shortfallCzk };
}

export const CONTRIBUTION_STEP_CZK=100;
export type ContributionSuccess="capital"|"funding"|"joint";
/** Minimum on a discrete contribution grid for the same seeded sample as
 * runRetirementMonteCarlo. Derive a candidate from affine accumulation and
 * backward withdrawal funding; verify candidate and predecessor with exact
 * forward arithmetic. Rare numerical discrepancies fall back to bisection.
 * One path at a time; no trials x months matrix or repeated percentile runs. */
export function solveRiskContribution(input:RetirementRiskInputs,targetPct:number,criterion:ContributionSuccess,maxCzk:number){
  validateRetirementRisk(input);
  if(!Number.isFinite(targetPct)||targetPct<=0||targetPct>100||
     !["capital","funding","joint"].includes(criterion)||
     !Number.isSafeInteger(maxCzk)||maxCzk<0||maxCzk>1e9||maxCzk%CONTRIBUTION_STEP_CZK!==0)
    throw new RangeError("Zadej cíl nad 0 až 100 %, platné kritérium a strop po 100 Kč.");
  const months=input.years*12,retire=input.retirementAfterYears*12,maxStep=maxCzk/CONTRIBUTION_STEP_CZK;
  const inflation=Array.from({length:months+1},(_,m)=>Math.pow(1+input.annualInflationPct/100,m/12));
  const multipliers=Array.from({length:retire+1},(_,m)=>m===0?0:Math.pow(1+input.annualContributionIncreasePct/100,Math.floor((m-1)/12)));
  const withdrawals=inflation.map((f,m)=>m>retire?input.retirementIncomeMonthlyRealCzk*f:0);
  const targetReal=input.retirementIncomeMonthlyRealCzk*12/(input.goalWithdrawalRatePct/100);
  if(!Number.isFinite(targetReal)||inflation.some(v=>!Number.isFinite(v)||v<=0)||multipliers.some(v=>!Number.isFinite(v))||withdrawals.some(v=>!Number.isFinite(v)))
    throw new RangeError("Časový plán přesáhl podporovaný rozsah.");
  const {sigma,logDrift}=monthlyParameters(input),gaussian=normalGenerator(input.seed);
  const gross=new Float64Array(months+1),thresholds:number[]=[];
  let forwardChecks=0;
  for(let trial=0;trial<input.trials;trial++){
    let initial=input.initialCzk,unit=0,index=1;
    for(let m=1;m<=months;m++){
      const g=Math.exp(logDrift+sigma*gaussian());gross[m]=g;index*=g;
      if(!Number.isFinite(index)||index<=0)throw new RangeError("Tržní průběh přesáhl podporovaný rozsah.");
      if(m<=retire){initial*=g;unit=unit*g+multipliers[m];}
    }
    let required=0;
    if(criterion!=="capital")for(let m=months;m>retire;m--)required=(required+withdrawals[m])/gross[m];
    if(criterion!=="funding")required=Math.max(required,targetReal*inflation[retire]);
    // Keep forward arithmetic identical to the existing simulator, including
    // the nominal shortfall tolerance. Full draws have already been consumed.
    function succeeds(step:number){
      forwardChecks++;
      const amount=step*CONTRIBUTION_STEP_CZK;
      let balance=input.initialCzk;
      for(let m=1;m<=retire;m++){
        balance=balance*gross[m]+amount*multipliers[m];
        if(!Number.isFinite(balance)||!Number.isFinite(balance/inflation[m]))throw new RangeError("Kapitál přesáhl podporovaný rozsah.");
      }
      if(criterion!=="funding"&&balance/inflation[retire]<targetReal)return false;
      if(criterion==="capital")return true;
      for(let m=retire+1;m<=months;m++){
        balance*=gross[m];
        if(!Number.isFinite(balance))throw new RangeError("Kapitál přesáhl podporovaný rozsah.");
        if(withdrawals[m]-balance>1e-8)return false;
        balance=Math.max(0,balance-withdrawals[m]);
        if(!Number.isFinite(balance/inflation[m]))throw new RangeError("Kapitál přesáhl podporovaný rozsah.");
      }
      return true;
    }
    const estimate=unit>0?Math.ceil(Math.max(0,required-initial)/unit/CONTRIBUTION_STEP_CZK):0;
    const candidate=Number.isFinite(estimate)?Math.min(maxStep,Math.max(0,estimate)):maxStep;
    let lo=-1,hi=maxStep+1;
    if(succeeds(candidate)){
      hi=candidate;
      if(candidate===0||!succeeds(candidate-1))lo=candidate-1;
    }else{
      lo=candidate;
      if(candidate<maxStep&&succeeds(candidate+1))hi=candidate+1;
      else if(candidate<maxStep&&succeeds(maxStep))hi=maxStep;
      else lo=maxStep;
    }
    while(hi-lo>1){
      const mid=Math.floor((lo+hi)/2);
      if(succeeds(mid))hi=mid;else lo=mid;
    }
    thresholds.push(hi);
  }
  thresholds.sort((a,b)=>a-b);
  const requiredTrials=Math.ceil(targetPct*input.trials/100-1e-10);
  const step=thresholds[Math.max(0,requiredTrials-1)];
  const count=(n:number)=>thresholds.filter(v=>v<=n).length;
  const attainable=step<=maxStep;
  const successCount=attainable?count(step):count(maxStep);
  const previousCount=attainable&&step>0?count(step-1):null;
  return {criterion,targetPct,trials:input.trials,seed:input.seed,stepCzk:CONTRIBUTION_STEP_CZK,maxCzk,
    monthlyCzk:attainable?step*CONTRIBUTION_STEP_CZK:null,
    successPct:100*successCount/input.trials,successAtCapPct:100*count(maxStep)/input.trials,
    previousPct:previousCount===null?null:100*previousCount/input.trials,
    requiredTrials,successCount,forwardChecks};
}

/** Compare all whole-year retirement starts at a fixed terminal horizon.
 * Common random numbers exactly match the existing seeded Monte Carlo.
 * Capital success is NOT necessarily monotone in age. Funding success is:
 * later retirement adds nonnegative deposits instead of withdrawals and
 * shortens the required withdrawal period. Find the funding boundary once
 * per path with exact forward replay, then count each age separately. */
export function solveRiskRetirementAge(input:RetirementRiskInputs,targetPct:number,criterion:ContributionSuccess){
  validateRetirementRisk(input);
  if(!Number.isFinite(targetPct)||targetPct<=0||targetPct>100||!["capital","funding","joint"].includes(criterion))
    throw new RangeError("Zadej platné kritérium a úspěšnost nad 0 až 100 %.");
  const months=input.years*12,lastYear=input.years-1;
  const inflation=Array.from({length:months+1},(_,m)=>Math.pow(1+input.annualInflationPct/100,m/12));
  const deposits=Array.from({length:months+1},(_,m)=>m===0?0:input.monthlyContributionCzk*Math.pow(1+input.annualContributionIncreasePct/100,Math.floor((m-1)/12)));
  const withdrawals=inflation.map(f=>input.retirementIncomeMonthlyRealCzk*f);
  const targetReal=input.retirementIncomeMonthlyRealCzk*12/(input.goalWithdrawalRatePct/100);
  if(!Number.isFinite(targetReal)||inflation.some(v=>!Number.isFinite(v)||v<=0)||deposits.some(v=>!Number.isFinite(v))||withdrawals.some(v=>!Number.isFinite(v)))
    throw new RangeError("Časový plán přesáhl podporovaný rozsah.");
  const {sigma,logDrift}=monthlyParameters(input),gaussian=normalGenerator(input.seed);
  const gross=new Float64Array(months+1),capital=new Float64Array(input.years);
  const capitalHits=new Uint32Array(input.years),fundingHits=new Uint32Array(input.years),jointHits=new Uint32Array(input.years);
  let forwardChecks=0;
  for(let trial=0;trial<input.trials;trial++){
    let balance=input.initialCzk,index=1;
    capital[0]=balance;
    for(let m=1;m<=months;m++){
      const g=Math.exp(logDrift+sigma*gaussian());gross[m]=g;index*=g;
      if(!Number.isFinite(index)||index<=0)throw new RangeError("Tržní průběh přesáhl podporovaný rozsah.");
      if(m<=lastYear*12){
        balance=balance*g+deposits[m];
        if(!Number.isFinite(balance)||!Number.isFinite(balance/inflation[m]))throw new RangeError("Kapitál přesáhl podporovaný rozsah.");
        if(m%12===0)capital[m/12]=balance;
      }
    }
    function funds(year:number){
      forwardChecks++;
      let b=capital[year];
      for(let m=year*12+1;m<=months;m++){
        b*=gross[m];
        if(!Number.isFinite(b))throw new RangeError("Kapitál přesáhl podporovaný rozsah.");
        if(withdrawals[m]-b>1e-8)return false;
        b=Math.max(0,b-withdrawals[m]);
        if(!Number.isFinite(b/inflation[m]))throw new RangeError("Kapitál přesáhl podporovaný rozsah.");
      }
      return true;
    }
    // A backwards requirement suggests a near-exact funding boundary.
    // The existing engine permits a nominal 1e-8 shortfall; forward checks
    // are authoritative near the boundary and bisection repairs rounding.
    let required=0,candidate=input.years;
    for(let m=months;m>=1;m--){
      required=(required+withdrawals[m])/gross[m];
      const before=m-1;
      if(before%12===0&&capital[before/12]>=required)candidate=before/12;
    }
    let lo=-1,hi=input.years;
    if(candidate<=lastYear&&funds(candidate)){
      hi=candidate;
      if(candidate===0||!funds(candidate-1))lo=candidate-1;
    }else{
      lo=candidate<=lastYear?candidate:-1;
      if(lo<lastYear&&funds(lastYear))hi=lastYear;
      else lo=lastYear;
    }
    while(hi-lo>1){
      const mid=Math.floor((lo+hi)/2);
      if(funds(mid))hi=mid;else lo=mid;
    }
    for(let y=0;y<input.years;y++){
      const hit=capital[y]/inflation[y*12]>=targetReal, funded=y>=hi;
      if(hit)capitalHits[y]++;
      if(funded)fundingHits[y]++;
      if(hit&&funded)jointHits[y]++;
    }
  }
  const requiredTrials=Math.max(1,Math.ceil(targetPct*input.trials/100-1e-10));
  const rows=Array.from({length:input.years},(_,year)=>{
    const count=criterion==="capital"?capitalHits[year]:criterion==="funding"?fundingHits[year]:jointHits[year];
    return {year,age:input.currentAge+year,withdrawalYears:input.years-year,
      capitalPct:100*capitalHits[year]/input.trials,fundingPct:100*fundingHits[year]/input.trials,
      jointPct:100*jointHits[year]/input.trials,successPct:100*count/input.trials,successCount:count,qualifies:count>=requiredTrials};
  });
  const first=rows.find(r=>r.qualifies)??null;
  const best=rows.reduce((a,b)=>b.successCount>a.successCount?b:a);
  return {criterion,targetPct,trials:input.trials,seed:input.seed,requiredTrials,terminalAge:input.currentAge+input.years,
    rows,first,best,forwardChecks};
}

/** Largest inflation-indexed initial monthly income on a 100 CZK grid.
 * Each path has a monotone success predicate in the withdrawal amount.
 * Backward unit-withdrawal pricing proposes the boundary; forward replay
 * verifies the candidate and next grid point with the original arithmetic.
 * One seeded path at a time; no repeated full-distribution simulations. */
export function solveRiskWithdrawal(input:RetirementRiskInputs,targetPct:number,criterion:ContributionSuccess,maxCzk:number){
  validateRetirementRisk(input);
  const stepCzk=100;
  if(!Number.isFinite(targetPct)||targetPct<=0||targetPct>100||
     !["capital","funding","joint"].includes(criterion)||
     !Number.isSafeInteger(maxCzk)||maxCzk<0||maxCzk>1e9||maxCzk%stepCzk!==0)
    throw new RangeError("Zadej úspěšnost nad 0 až 100 %, platné kritérium a strop po 100 Kč.");
  const months=input.years*12,retire=input.retirementAfterYears*12,maxStep=maxCzk/stepCzk;
  const inflation=Array.from({length:months+1},(_,m)=>Math.pow(1+input.annualInflationPct/100,m/12));
  const deposits=Array.from({length:retire+1},(_,m)=>m===0?0:input.monthlyContributionCzk*Math.pow(1+input.annualContributionIncreasePct/100,Math.floor((m-1)/12)));
  if(inflation.some(v=>!Number.isFinite(v)||v<=0||!Number.isFinite(v*maxCzk))||deposits.some(v=>!Number.isFinite(v))||
     !Number.isFinite(maxCzk*12/(input.goalWithdrawalRatePct/100)))
    throw new RangeError("Časový plán přesáhl podporovaný rozsah.");
  const {sigma,logDrift}=monthlyParameters(input),gaussian=normalGenerator(input.seed);
  const gross=new Float64Array(months+1),thresholds:number[]=[];
  let forwardChecks=0;
  for(let trial=0;trial<input.trials;trial++){
    let balance=input.initialCzk,index=1;
    for(let m=1;m<=months;m++){
      const g=Math.exp(logDrift+sigma*gaussian());gross[m]=g;index*=g;
      if(!Number.isFinite(index)||index<=0)throw new RangeError("Tržní průběh přesáhl podporovaný rozsah.");
      if(m<=retire){
        balance=balance*g+deposits[m];
        if(!Number.isFinite(balance)||!Number.isFinite(balance/inflation[m]))throw new RangeError("Kapitál přesáhl podporovaný rozsah.");
      }
    }
    let estimate=Infinity;
    if(criterion!=="funding")estimate=balance/inflation[retire]*(input.goalWithdrawalRatePct/100)/12;
    if(criterion!=="capital"){
      let unitCost=0;
      for(let m=months;m>retire;m--)unitCost=(unitCost+inflation[m])/gross[m];
      if(unitCost>0)estimate=Math.min(estimate,balance/unitCost);
    }
    function succeeds(step:number){
      forwardChecks++;
      const amount=step*stepCzk;
      if(criterion!=="funding"&&balance/inflation[retire]<amount*12/(input.goalWithdrawalRatePct/100))return false;
      if(criterion==="capital")return true;
      let b=balance;
      for(let m=retire+1;m<=months;m++){
        b*=gross[m];
        if(!Number.isFinite(b))throw new RangeError("Kapitál přesáhl podporovaný rozsah.");
        const demanded=amount*inflation[m];
        if(demanded-b>1e-8)return false;
        b=Math.max(0,b-demanded);
        if(!Number.isFinite(b/inflation[m]))throw new RangeError("Kapitál přesáhl podporovaný rozsah.");
      }
      return true;
    }
    const candidate=Number.isFinite(estimate)?Math.max(0,Math.min(maxStep,Math.floor(estimate/stepCzk))):maxStep;
    let lo=-1,hi=maxStep+1;
    if(succeeds(candidate)){
      lo=candidate;
      if(candidate===maxStep||!succeeds(candidate+1))hi=candidate+1;
    }else{
      hi=candidate;
      if(candidate>0&&succeeds(candidate-1))lo=candidate-1;
    }
    while(hi-lo>1){
      const mid=Math.floor((lo+hi)/2);
      if(succeeds(mid))lo=mid;else hi=mid;
    }
    if(lo<0)throw new RangeError("Ani nulový výběr nelze bezpečně vyhodnotit.");
    thresholds.push(lo);
  }
  thresholds.sort((a,b)=>b-a);
  const requiredTrials=Math.max(1,Math.ceil(targetPct*input.trials/100-1e-10));
  const step=thresholds[requiredTrials-1],count=(n:number)=>thresholds.filter(v=>v>=n).length;
  const successCount=count(step),capped=step===maxStep;
  const nextCount=capped?null:count(step+1);
  return {criterion,targetPct,trials:input.trials,seed:input.seed,stepCzk,maxCzk,monthlyRealCzk:step*stepCzk,
    successPct:100*successCount/input.trials,successAtCapPct:100*count(maxStep)/input.trials,
    nextPct:nextCount===null?null:100*nextCount/input.trials,capped,requiredTrials,successCount,forwardChecks};
}

export const WITHDRAWAL_STRATEGIES=["fixed","percentage","bounded"] as const;
export type WithdrawalStrategy=typeof WITHDRAWAL_STRATEGIES[number];
export type WithdrawalStrategyConfig={annualBalanceRatePct:number;floorRealCzk:number;ceilingRealCzk:number};
/** Paired comparison on the same monthly gross returns, accumulation and
 * terminal horizon. Percentage strategy spends annual rate / 12 of balance
 * after that month's return. Bounded strategy clamps that request to an
 * inflation-adjusted floor and ceiling. All requests are limited to assets.
 * Success is measured against a common income target, not each request. */
export function compareWithdrawalStrategies(input:RetirementRiskInputs,config:WithdrawalStrategyConfig){
  validateRetirementRisk(input);
  const {annualBalanceRatePct,floorRealCzk,ceilingRealCzk}=config;
  if(![annualBalanceRatePct,floorRealCzk,ceilingRealCzk].every(Number.isFinite)||
     annualBalanceRatePct<0||annualBalanceRatePct>100||floorRealCzk<0||
     ceilingRealCzk<floorRealCzk||ceilingRealCzk>1e9)
    throw new RangeError("Zkontroluj procento čerpání (0–100 %) a nezáporné minimum a maximum.");
  const months=input.years*12,retire=input.retirementAfterYears*12,withdrawalMonths=months-retire;
  const rate=annualBalanceRatePct/1200;
  const inflation=Array.from({length:months+1},(_,m)=>Math.pow(1+input.annualInflationPct/100,m/12));
  const deposits=Array.from({length:retire+1},(_,m)=>m===0?0:input.monthlyContributionCzk*Math.pow(1+input.annualContributionIncreasePct/100,Math.floor((m-1)/12)));
  const target=input.retirementIncomeMonthlyRealCzk;
  const targetNominal=inflation.map(f=>target*f),floorNominal=inflation.map(f=>floorRealCzk*f),ceilingNominal=inflation.map(f=>ceilingRealCzk*f);
  if(inflation.some(f=>!Number.isFinite(f)||f<=0)||[deposits,targetNominal,floorNominal,ceilingNominal].some(a=>a.some(v=>!Number.isFinite(v))))
    throw new RangeError("Časový plán přesáhl podporovaný rozsah.");
  const {sigma,logDrift}=monthlyParameters(input),gaussian=normalGenerator(input.seed);
  const stats=WITHDRAWAL_STRATEGIES.map(id=>({id,fullTarget:0,fullFloor:0,empty:0,totalTargetMonths:0,
    final:numberArray(),averages:numberArray(),gaps:numberArray(),years:Array.from({length:input.years-input.retirementAfterYears},()=>numberArray())}));
  function numberArray():number[]{return [];}
  for(let trial=0;trial<input.trials;trial++){
    let initial=input.initialCzk,index=1;
    const balances=[0,0,0],paid=[0,0,0],gaps=[0,0,0],yearPaid=[0,0,0],hits=[0,0,0];
    const missedFloor=[false,false,false],empty=[false,false,false];
    if(retire===0)balances.fill(initial);
    for(let m=1;m<=months;m++){
      const g=Math.exp(logDrift+sigma*gaussian());index*=g;
      if(!Number.isFinite(index)||index<=0)throw new RangeError("Tržní průběh přesáhl podporovaný rozsah.");
      if(m<=retire){
        initial=initial*g+deposits[m];
        if(!Number.isFinite(initial)||!Number.isFinite(initial/inflation[m]))throw new RangeError("Kapitál přesáhl podporovaný rozsah.");
        if(m===retire)balances.fill(initial);
        continue;
      }
      for(let s=0;s<3;s++){
        const before=balances[s]*g;
        if(!Number.isFinite(before))throw new RangeError("Kapitál přesáhl podporovaný rozsah.");
        const requested=s===0?targetNominal[m]:s===1?before*rate:Math.min(ceilingNominal[m],Math.max(floorNominal[m],before*rate));
        const actual=Math.min(before,requested),real=actual/inflation[m];
        balances[s]=Math.max(0,before-requested);
        paid[s]+=real;yearPaid[s]+=real;
        // Match the fixed-income engine's nominal tolerance.
        const missing=Math.max(0,targetNominal[m]-actual);
        if(missing>1e-8)gaps[s]+=missing/inflation[m];else hits[s]++;
        if(floorNominal[m]-actual>1e-8)missedFloor[s]=true;
        if(balances[s]===0)empty[s]=true;
        if(!Number.isFinite(balances[s]/inflation[m])||!Number.isFinite(paid[s])||!Number.isFinite(gaps[s]))
          throw new RangeError("Výsledky čerpání přesáhly podporovaný rozsah.");
        if(m%12===0){stats[s].years[(m-retire)/12-1].push(yearPaid[s]/12);yearPaid[s]=0;}
      }
    }
    for(let s=0;s<3;s++){
      const a=stats[s];
      if(hits[s]===withdrawalMonths)a.fullTarget++;
      if(!missedFloor[s])a.fullFloor++;
      if(empty[s])a.empty++;
      a.totalTargetMonths+=hits[s];
      a.final.push(balances[s]/inflation[months]);a.averages.push(paid[s]/withdrawalMonths);a.gaps.push(gaps[s]);
    }
  }
  const q=(a:number[],p:number)=>quantile(a,p);
  const sort=(a:number[])=>a.sort((x,y)=>x-y);
  return {trials:input.trials,seed:input.seed,withdrawalMonths,retirementAge:input.currentAge+input.retirementAfterYears,
    terminalAge:input.currentAge+input.years,targetRealCzk:target,config:{...config},
    strategies:stats.map(a=>{
      sort(a.final);sort(a.averages);sort(a.gaps);
      return {id:a.id,fullTargetPct:100*a.fullTarget/input.trials,fullFloorPct:100*a.fullFloor/input.trials,
        everEmptyPct:100*a.empty/input.trials,targetMonthsPct:100*a.totalTargetMonths/(input.trials*withdrawalMonths),
        medianFinalRealCzk:q(a.final,.5),p10FinalRealCzk:q(a.final,.1),
        medianMonthlyRealCzk:q(a.averages,.5),p10MonthlyRealCzk:q(a.averages,.1),
        medianTargetGapRealCzk:q(a.gaps,.5),p90TargetGapRealCzk:q(a.gaps,.9),
        years:a.years.map((values,i)=>{sort(values);return {age:input.currentAge+input.retirementAfterYears+i+1,p10MonthlyRealCzk:q(values,.1),medianMonthlyRealCzk:q(values,.5),p90MonthlyRealCzk:q(values,.9)};})};
    })};
}

export type CorrelatedAsset={id:string;weightPct:number;expectedAnnualReturnPct:number;annualVolatilityPct:number};
export type CorrelatedPortfolio={assets:CorrelatedAsset[];correlation:number[][]};
/** Cholesky factor for a symmetric positive semidefinite correlation matrix.
 * Exact singular cases (e.g. correlation 1 or -1) are supported. Reject
 * inconsistent zero pivots instead of silently adjusting the matrix. */
export function correlationFactor(matrix:readonly (readonly number[])[]):number[][]{
  const n=matrix.length,eps=1e-10;
  if(n<1||n>6||matrix.some(row=>row.length!==n||row.some(v=>!Number.isFinite(v)||v < -1||v > 1)))
    throw new RangeError("Korelační matice musí být čtvercová, 1–6 aktiv, hodnoty od −1 do 1.");
  for(let i=0;i<n;i++){
    if(Math.abs(matrix[i][i]-1)>eps)throw new RangeError("Diagonála korelační matice musí být 1.");
    for(let j=0;j<i;j++)if(Math.abs(matrix[i][j]-matrix[j][i])>eps)throw new RangeError("Korelační matice musí být symetrická.");
  }
  const lower=Array.from({length:n},()=>Array<number>(n).fill(0));
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
    let residual=matrix[i][j];
    for(let k=0;k<j;k++)residual-=lower[i][k]*lower[j][k];
    if(i===j){
      if(residual < -eps)throw new RangeError("Korelační matice není pozitivně semidefinitní.");
      lower[i][j]=Math.sqrt(Math.max(0,residual));
    }else if(lower[j][j]===0){
      if(Math.abs(residual)>eps)throw new RangeError("Korelační matice není pozitivně semidefinitní.");
    }else lower[i][j]=residual/lower[j][j];
  }
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    let reconstructed=0;
    for(let k=0;k<n;k++)reconstructed+=lower[i][k]*lower[j][k];
    if(!Number.isFinite(reconstructed)||Math.abs(reconstructed-matrix[i][j])>eps*10)
      throw new RangeError("Korelační matici nelze stabilně rozložit.");
  }
  return lower;
}
export function validateCorrelatedPortfolio(config:CorrelatedPortfolio){
  const a=config.assets;
  if(a.length<1||a.length>6||new Set(a.map(r=>r.id)).size!==a.length||
    a.some(r=>!r.id||![r.weightPct,r.expectedAnnualReturnPct,r.annualVolatilityPct].every(Number.isFinite)||
    r.weightPct<0||r.weightPct>100||r.expectedAnnualReturnPct<=-100||r.expectedAnnualReturnPct>100||
    r.annualVolatilityPct<0||r.annualVolatilityPct>150))
    throw new RangeError("Neplatná váha, výnos nebo volatilita aktiva.");
  const sum=a.reduce((s,r)=>s+r.weightPct,0);
  if(Math.abs(sum-100)>1e-8)throw new RangeError("Váhy modelových aktiv musí dát přesně 100 %.");
  if(config.correlation.length!==a.length)throw new RangeError("Rozměr korelační matice neodpovídá počtu aktiv.");
  return correlationFactor(config.correlation);
}
/** Constant-weight, frictionless monthly rebalancing. Correlations are
 * correlations of monthly Gaussian log-return shocks, not of CZK levels or
 * arithmetic returns. All cash flows are applied after monthly returns. */
export function runCorrelatedRetirement(input:RetirementRiskInputs,config:CorrelatedPortfolio):RetirementRiskResult{
  validateRetirementRisk(input);
  const lower=validateCorrelatedPortfolio(config),n=config.assets.length;
  const gaussian=normalGenerator(input.seed),draws=new Float64Array(n);
  const weights=config.assets.map(r=>r.weightPct/100);
  const params=config.assets.map(r=>{
    const sigma=r.annualVolatilityPct/100/Math.sqrt(12);
    return {sigma,logDrift:Math.log1p(r.expectedAnnualReturnPct/100)/12-sigma*sigma/2};
  });
  return runRetirementWithGross(input,()=>{
    for(let i=0;i<n;i++)draws[i]=gaussian();
    let gross=0;
    for(let i=0;i<n;i++){
      if(weights[i]===0)continue;
      let z=0;
      for(let j=0;j<=i;j++)z+=lower[i][j]*draws[j];
      gross+=weights[i]*Math.exp(params[i].logDrift+params[i].sigma*z);
    }
    return gross;
  });
}

export type HistoricalMonthlySample={start:string;end:string;gross:number[]};
function sampleMonth(date:string){
 const t=Date.parse(date+"T00:00:00Z");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==date)
   throw new RangeError("Neplatné datum historického vzorku.");
 return Number(date.slice(0,4))*12+Number(date.slice(5,7))-1;
}
export function validateHistoricalSample(sample:readonly HistoricalMonthlySample[],assetCount:number){
 if(!Number.isInteger(assetCount)||assetCount<1||assetCount>4||!Array.isArray(sample)||sample.length<24||sample.length>120)
   throw new RangeError("Bootstrap vyžaduje 24–120 společných měsíčních výnosů a 1–4 indexy.");
 let previous="";
 for(const row of sample){
   if(!row||typeof row.start!=="string"||typeof row.end!=="string"||sampleMonth(row.end)-sampleMonth(row.start)!==1||
      row.start<previous||!Array.isArray(row.gross)||row.gross.length!==assetCount||
      row.gross.some((v:unknown)=>typeof v!=="number"||!Number.isFinite(v)||v<=0))
     throw new RangeError("Neplatný, překrývající se nebo neúplný historický interval.");
   previous=row.end;
 }
}
export function historicalBlockStarts(sample:readonly HistoricalMonthlySample[],assetCount:number,blockMonths:number){
 validateHistoricalSample(sample,assetCount);
 if(!Number.isInteger(blockMonths)||blockMonths<1||blockMonths>12)throw new RangeError("Délka bloku musí být 1–12 měsíců.");
 const starts:number[]=[];
 for(let i=0;i+blockMonths<=sample.length;i++){
   let contiguous=true;
   for(let j=i+1;j<i+blockMonths;j++)if(sample[j].start!==sample[j-1].end){contiguous=false;break;}
   if(contiguous)starts.push(i);
 }
 if(starts.length<4)throw new RangeError("Pro zvolenou délku chybí alespoň čtyři souvislé historické bloky.");
 return starts;
}
/** Moving-block bootstrap with replacement. All assets use the same
 * observed interval. No wrapping across gaps or between sample endpoints.
 * Start a fresh block at each trial boundary, discard any unused tail. */
export function runHistoricalBootstrap(input:RetirementRiskInputs,sample:readonly HistoricalMonthlySample[],weights:readonly number[],blockMonths:number){
 validateRetirementRisk(input);
 const starts=historicalBlockStarts(sample,weights.length,blockMonths);
 if(weights.some(w=>!Number.isFinite(w)||w<0||w>100)||Math.abs(weights.reduce((a,b)=>a+b,0)-100)>1e-8)
   throw new RangeError("Váhy musí dát přesně 100 %.");
 const gross=sample.map(row=>row.gross.reduce((s,v,i)=>s+v*weights[i]/100,0));
 if(gross.some(v=>!Number.isFinite(v)||v<=0))throw new RangeError("Neplatný historický výnos portfolia.");
 const rng=mulberry32(input.seed);
 let cursor=0,left=0;
 const result=runRetirementWithGross(input,(month)=>{
   if(month===1||left===0){cursor=starts[Math.floor(rng()*starts.length)];left=blockMonths;}
   left--;
   return gross[cursor++];
 });
 return {...result,blockMonths,eligibleBlocks:starts.length,sampleMonths:sample.length};
}

export const MAX_CRISIS_EVENTS=6;
export type CrisisEvent={startMonth:number;durationMonths:number;lossPct:number};
/** Each nonoverlapping event multiplies the baseline market return by
 * (1-loss/100)^(1/duration) in each of its months. No implied recovery,
 * replacement of stochastic returns, change of inflation or cash flow.
 * Month 1 is the first simulated month, before its end-of-month flow. */
export function crisisMultipliers(months:number,events:readonly CrisisEvent[]){
 if(!Number.isInteger(months)||months<12||months>1200||!Array.isArray(events)||events.length>MAX_CRISIS_EVENTS)
   throw new RangeError("Neplatný horizont nebo více než šest krizí.");
 const ordered=[...events].sort((a,b)=>a.startMonth-b.startMonth);
 const factors=new Float64Array(months+1).fill(1);
 let last=0;
 for(const e of ordered){
   if(!e||!Number.isInteger(e.startMonth)||!Number.isInteger(e.durationMonths)||
     e.startMonth<1||e.durationMonths<1||e.durationMonths>120||
     e.startMonth+e.durationMonths-1>months||e.startMonth<=last||
     !Number.isFinite(e.lossPct)||e.lossPct<0||e.lossPct>=100)
     throw new RangeError("Krize se nesmějí překrývat. Ztráta musí být 0 až méně než 100 %, trvání 1–120 měsíců uvnitř horizontu.");
   const end=e.startMonth+e.durationMonths-1;
   const factor=Math.exp(Math.log1p(-e.lossPct/100)/e.durationMonths);
   if(!Number.isFinite(factor)||factor<=0||factor>1)throw new RangeError("Neplatný krizový násobek.");
   for(let m=e.startMonth;m<=end;m++)factors[m]=factor;
   last=end;
 }
 return {ordered:ordered.map(e=>({...e})),factors};
}
/** Conditional counterfactual, not probability of a crisis. Use the
 * identical seeded Gaussian stream in both arms. Every path in the
 * stressed arm experiences every specified event. */
export function runRetirementCrisisArm(input:RetirementRiskInputs,events:readonly CrisisEvent[]):RetirementRiskResult{
 validateRetirementRisk(input);
 const {factors}=crisisMultipliers(input.years*12,events);
 const {sigma,logDrift}=monthlyParameters(input),gaussian=normalGenerator(input.seed);
 return runRetirementWithGross(input,month=>Math.exp(logDrift+sigma*gaussian())*factors[month]);
}
export function assembleRetirementCrises(input:RetirementRiskInputs,events:readonly CrisisEvent[],baseline:RetirementRiskResult,stressed:RetirementRiskResult){
 validateRetirementRisk(input);
 const {ordered}=crisisMultipliers(input.years*12,events);
 if([baseline,stressed].some(r=>r.trials!==input.trials||r.points.length!==input.years+1))
   throw new RangeError("Výsledky neodpovídají rámci krizové simulace.");
 const relativeMarketFactor=ordered.reduce((f,e)=>f*(1-e.lossPct/100),1);
 return {events:ordered,baseline,stressed,relativeMarketFactor,delta:{
   capitalPp:stressed.retirementGoalHitPct-baseline.retirementGoalHitPct,
   fundingPp:stressed.incomeFundedPct-baseline.incomeFundedPct,
   jointPp:stressed.jointSuccessPct-baseline.jointSuccessPct,
   medianFinalCzk:stressed.medianFinalRealCzk-baseline.medianFinalRealCzk,
   p90ShortfallCzk:stressed.p90RealShortfallCzk-baseline.p90RealShortfallCzk
 }};
}

/** Sequential reference for direct engine callers and exact-parity tests.
 * Both complete arms use the same seed. No pooling of percentile results. */
export function compareRetirementCrises(input:RetirementRiskInputs,events:readonly CrisisEvent[]){
 validateRetirementRisk(input);
 const {ordered}=crisisMultipliers(input.years*12,events);
 return assembleRetirementCrises(input,ordered,runRetirementMonteCarlo(input),runRetirementCrisisArm(input,ordered));
}
