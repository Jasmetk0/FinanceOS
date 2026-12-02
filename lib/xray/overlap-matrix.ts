import type {XRayFundPairOverlap,XRayOverlapView} from "./etf-overlap.ts";

export function pairEvidence(pair:XRayFundPairOverlap){
  const leftSharedPct=pair.sharedStocks.reduce((sum,row)=>sum+row.leftFundPct,0);
  const rightSharedPct=pair.sharedStocks.reduce((sum,row)=>sum+row.rightFundPct,0);
  const comparable=pair.left.knownIdentityCzk>0&&pair.right.knownIdentityCzk>0;
  const status=!comparable?"unavailable":pair.sharedIdentities>0?"matched":"no-match";
  return {leftSharedPct,rightSharedPct,status};
}

/** Bounded symmetric matrix; all pairs remain accessible through list filters.
 * Missing pair records are not interpreted as zero overlap. */
export function overlapMatrix(view:XRayOverlapView,limit=12){
  const funds=view.funds.slice(0,Math.max(0,Math.min(12,Math.floor(limit))));
  const pairs=new Map<string,XRayFundPairOverlap>();
  const key=(a:string,b:string)=>JSON.stringify([a,b].sort());
  for(const pair of view.pairs)pairs.set(key(pair.left.isin,pair.right.isin),pair);
  return {funds,omittedCount:view.funds.length-funds.length,rows:funds.map(left=>({
    fund:left,cells:funds.map(right=>({
      isin:right.isin,
      diagonal:left.isin===right.isin,
      pair:left.isin===right.isin?null:pairs.get(key(left.isin,right.isin))??null
    }))
  }))};
}
export function filterOverlapPairs(view:XRayOverlapView,focus:string,includeZeros:boolean){
  return view.pairs.filter(pair=>(!focus||pair.left.isin===focus||pair.right.isin===focus)&&
    (includeZeros||pair.sharedIdentities>0));
}
