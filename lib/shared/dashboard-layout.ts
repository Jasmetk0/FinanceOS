export const DASHBOARD_PANELS = ["history","accounts","allocation","activity"] as const;
export type DashboardPanelId = typeof DASHBOARD_PANELS[number];
export type DashboardLayout = { order: DashboardPanelId[]; hidden: DashboardPanelId[]; columns: 2 | 3 };
export const DASHBOARD_LAYOUT_KEY = "financeos.dashboard.layout.v1";
const EVENT = "financeos:dashboard-layout";
const DEFAULT: DashboardLayout = {order:[...DASHBOARD_PANELS],hidden:[],columns:2};
const DEFAULT_RAW = JSON.stringify(DEFAULT);
let fallback = DEFAULT_RAW;
let sessionOnly = false;
function ids(value: unknown): DashboardPanelId[] {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is DashboardPanelId =>
    typeof id === "string" && DASHBOARD_PANELS.some(panel => panel === id)))] : [];
}
export function normalizeDashboardLayout(value: unknown): DashboardLayout {
  const input = value && typeof value === "object" ? value as Record<string,unknown> : {};
  const order = ids(input.order);
  return {order:[...order,...DASHBOARD_PANELS.filter(id=>!order.includes(id))],
    hidden:ids(input.hidden),columns:input.columns===3?3:2};
}
export function parseDashboardLayout(raw: string): DashboardLayout {
  try {return normalizeDashboardLayout(JSON.parse(raw));}
  catch {return normalizeDashboardLayout(null);}
}
export function moveDashboardPanel(layout: DashboardLayout,id:DashboardPanelId,delta:-1|1):DashboardLayout {
  const order=[...layout.order];
  const index=order.indexOf(id), target=index+delta;
  if(index<0||target<0||target>=order.length)return layout;
  [order[index],order[target]]=[order[target],order[index]];
  return {...layout,order};
}
export function toggleDashboardPanel(layout: DashboardLayout,id:DashboardPanelId):DashboardLayout {
  return {...layout,hidden:layout.hidden.includes(id)?layout.hidden.filter(item=>item!==id):[...layout.hidden,id]};
}
export function serverDashboardLayout(){return DEFAULT_RAW;}
export function readDashboardLayout(){
  if(typeof window==="undefined")return DEFAULT_RAW;
  if(sessionOnly)return fallback;
  try{return window.localStorage.getItem(DASHBOARD_LAYOUT_KEY)??DEFAULT_RAW;}
  catch{return fallback;}
}
export function subscribeDashboardLayout(callback:()=>void){
  const onStorage=(event:StorageEvent)=>{if(event.key===DASHBOARD_LAYOUT_KEY||event.key===null){sessionOnly=false;callback();}};
  window.addEventListener("storage",onStorage);
  window.addEventListener(EVENT,callback);
  return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener(EVENT,callback);};
}
export function saveDashboardLayout(layout:DashboardLayout){
  fallback=JSON.stringify(normalizeDashboardLayout(layout));
  try{window.localStorage.setItem(DASHBOARD_LAYOUT_KEY,fallback);sessionOnly=false;}catch{sessionOnly=true;}
  window.dispatchEvent(new Event(EVENT));
}
