/** Keep every original point. Sort only the lookup index, never the displayed series. */
export function createChartDateIndex<T extends {date: string}>(points: readonly T[], timestamp: (date: string) => number) {
  const byDate = new Map<string, number>();
  const entries: {time: number; index: number}[] = [];
  for (let i=0;i<points.length;i++) {
    const date=points[i].date;
    if (!byDate.has(date)) byDate.set(date,i);
    const time=timestamp(date);
    if (Number.isFinite(time)) entries.push({time,index:i});
  }
  entries.sort((a,b)=>a.time-b.time || a.index-b.index);
  // A repeated timestamp must select the first original point, as the old scan did.
  const unique=entries.filter((entry,i)=>i===0 || entry.time!==entries[i-1].time);
  return {
    indexOf(date: string | null) { return date === null ? -1 : byDate.get(date) ?? -1; },
    nearest(target: number): T | null {
      if (!unique.length || !Number.isFinite(target)) return null;
      let low=0,high=unique.length;
      while(low<high) {
        const mid=Math.floor((low+high)/2);
        if(unique[mid].time<target) low=mid+1; else high=mid;
      }
      const left=unique[low-1],right=unique[low];
      if(!left) return points[right.index];
      if(!right) return points[left.index];
      const dl=target-left.time,dr=right.time-target;
      return points[(dl<dr || (dl===dr && left.index<right.index) ? left:right).index];
    },
  };
}

/** Avoid spreading large series into function arguments (engine argument limit). */
export function seriesExtents(values: readonly number[]) {
  let min=Infinity,max=-Infinity;
  for(const value of values) {
    min=Math.min(min,value);
    max=Math.max(max,value);
  }
  return {min,max};
}
