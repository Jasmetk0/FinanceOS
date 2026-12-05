"use client";
import {useEffect,useRef,useState} from "react";
import {GOAL_OPTIMIZATION_SCHEMA,GOAL_SCENARIO_FIELDS,emptyGoalScenarioDraft,parseGoalScenarioDraft} from "@/lib/shared/ai-goal-optimization";
import {GOAL_ANALYSIS_SCHEMA} from "@/lib/shared/ai-goal-evidence";
import {HISTORY_ANALYSIS_SCHEMA} from "@/lib/shared/ai-history-evidence";
import {TRADE_ANALYSIS_SCHEMA} from "@/lib/shared/ai-trade-evidence";
import {POSITION_ANALYSIS_SCHEMA,parsePositionSymbol} from "@/lib/shared/ai-position-evidence";
import {AiEvidencePanel} from "./ai-evidence-panel";
import {AiClassicalRouter} from "./ai-classical-router";
import {StructuredQueryReview,StructuredAnswerReview,STRUCTURED_TOPICS,manualRoute,type StructuredAnswer} from "./ai-structured-review";
import {inspectPositionQuestionIdentity} from "@/lib/shared/ai-position-question-identity";
import {buildStructuredQuery} from "@/lib/shared/ai-structured-query";
import {buildStructuredAnswerPreview} from "@/lib/shared/ai-structured-answer";
import {buildLocalAnswerPreview} from "@/lib/shared/ai-local-answer";
import {ApprovedModelAnalysis} from "./approved-model-analysis";
import {AiSimulationResult} from "./ai-simulation-result";
import {AiFinancialResult} from "./ai-financial-result";
import {isFinancialViewTopic,parseFinancialView,type FinancialView} from "@/lib/shared/ai-financial-view";
import type {SimulatorInputs} from "@/lib/simulator/engine";
import {PROFILE_NUMERIC_FIELDS,emptyPersonalProfile,parsePersonalProfile,parsePersonalProfileState,hasPersonalContext,type AiPersonalProfile} from "@/lib/shared/ai-personal-profile";
import {AI_CHAT_HISTORY_SCHEMA,parseChatHistoryState,validChatTitle,nextChatSequence} from "@/lib/shared/ai-chat-history";
import {suggestAiTopics} from "@/lib/shared/ai-topic-routing";
import {appendAnalysisStep,describeAnalysisPlan,moveAnalysisStep,openAnalysisStep,removeAnalysisStep,MAX_ANALYSIS_PLAN_STEPS,type AnalysisStep} from "@/lib/shared/ai-analysis-plan";
import {extractSimulationParameters,simulationDraftFromExtraction} from "@/lib/shared/ai-simulation-extraction";
import {AI_SIMULATION_FIELDS,emptyAiSimulationDraft,parseAiSimulationDraft,buildSimulationAnalysis} from "@/lib/shared/ai-simulation-evidence";
import {INCOME_ANALYSIS_SCHEMA,PORTFOLIO_ANALYSIS_SCHEMA,BUDGET_ANALYSIS_SCHEMA,CHAT_ANALYSIS_QUESTIONS,MAX_LOCAL_QUESTION_LENGTH,buildLocalQuestionHandoff,parseLocalAnalysis,validLocalQuestion,type LocalAnalysisQuestion,type LocalFinding} from "@/lib/shared/local-analysis";
import {MAX_AI_CHAT_THREADS,MAX_AI_CHAT_TURNS,addChatTurn,chatExcerpts,lastChatContext,type AiChatThread} from "@/lib/shared/ai-chat-session";
type Prepared={id:string;threadId:string;question:string;topic:LocalAnalysisQuestion;model:string|null;receivedAt:string;handoffText:string;evidence:LocalFinding[];simulation?:SimulatorInputs;financialView?:FinancialView};
export function AiChatWorkspace({model}:{model:string|null}){
 const [threads,setThreads]=useState<AiChatThread[]>([{id:"chat-1",turns:[]}]);
 const [selected,setSelected]=useState("chat-1");
 const [question,setQuestion]=useState("");
 const [topic,setTopic]=useState<LocalAnalysisQuestion>("risk");
 const [planSteps,setPlanSteps]=useState<AnalysisStep[]>([]);
 const analysisPlan=describeAnalysisPlan(planSteps);
 const canAddPlanStep=validLocalQuestion(question.trim())&&planSteps.length<MAX_ANALYSIS_PLAN_STEPS&&!planSteps.some(s=>s.topic===topic&&s.question===question.trim());
 const [includeHistory,setIncludeHistory]=useState(false);
 const [positionDraft,setPositionDraft]=useState("");
 const tickerTopic=topic==="position"||topic==="trades";
 const positionSymbol=tickerTopic?parsePositionSymbol(positionDraft.trim().toUpperCase()):null;
 const [goalDraft,setGoalDraft]=useState(emptyGoalScenarioDraft);
 const goalScenario=topic==="goal-optimization"?parseGoalScenarioDraft(goalDraft):null;
 const [simulationDraft,setSimulationDraft]=useState(emptyAiSimulationDraft);
 const simulationInputs=topic==="simulation"?parseAiSimulationDraft(simulationDraft):null;
 const topicHints=suggestAiTopics(question.trim());
 const extracted=topic==="simulation"?extractSimulationParameters(question.trim()):null;
 const extractedFields=AI_SIMULATION_FIELDS.filter(field=>extracted?.values[field.key]!==undefined);
 const [prepared,setPrepared]=useState<Prepared|null>(null);
 const [structuredAnswer,setStructuredAnswer]=useState<StructuredAnswer|null>(null);
 const referenceDate=new Date().toISOString().slice(0,10);
 const structuredIdentity=topic==="position"&&validLocalQuestion(question.trim())?inspectPositionQuestionIdentity(question.trim(),positionSymbol):null;
 const structuredTickerConflict=structuredIdentity?.status==="multiple"||structuredIdentity?.status==="mismatch";
 const structuredDraft=STRUCTURED_TOPICS.includes(topic)&&validLocalQuestion(question.trim())?buildStructuredQuery(question.trim(),referenceDate,manualRoute(topic)):null;
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [personalProfile,setPersonalProfile]=useState(emptyPersonalProfile);
 const [profileRevision,setProfileRevision]=useState<string|null>(null);
 const [includeProfile,setIncludeProfile]=useState(false);
 const [profileBusy,setProfileBusy]=useState(false);
 const [profileMessage,setProfileMessage]=useState("");
 const profilePending=useRef(false);
 const validProfile=parsePersonalProfile({...personalProfile,strategy:personalProfile.strategy.trim()});
 const [historyRevision,setHistoryRevision]=useState<string|null>(null);
 const [historyBusy,setHistoryBusy]=useState(false);
 const [historyMessage,setHistoryMessage]=useState("");
 const historyPending=useRef(false);
 const sequence=useRef(1);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
 const thread=threads.find(t=>t.id===selected);
 const excerpts=thread?chatExcerpts(thread,topic):[];
 const previousContext=thread?lastChatContext(thread):null;
 const previousLabel=previousContext?CHAT_ANALYSIS_QUESTIONS.find(q=>q.id===previousContext.topic)?.label:null;
 function discard(){
   pending.current?.abort();pending.current=null;
   setBusy(false);setPrepared(null);setStructuredAnswer(null);setError("");
 }
 function switchThread(id:string){
   discard();setPlanSteps([]);setSelected(id);setQuestion("");setIncludeHistory(false);setIncludeProfile(false);setTopic("risk");setPositionDraft("");setGoalDraft(emptyGoalScenarioDraft());setSimulationDraft(emptyAiSimulationDraft());
 }
 function loadPlanStep(index:number){
   const step=openAnalysisStep(planSteps,index);
   discard();setQuestion(step.question);setTopic(step.topic);setPositionDraft("");setSimulationDraft(emptyAiSimulationDraft());setGoalDraft(emptyGoalScenarioDraft());setIncludeHistory(false);setIncludeProfile(false);
 }
 function newThread(){
   if(threads.length>=MAX_AI_CHAT_THREADS)return;
   const id="chat-"+(++sequence.current);
   setThreads(t=>[...t,{id,turns:[]}]);switchThread(id);
 }
 function deleteThread(){
   if(!thread)return;
   const remaining=threads.filter(t=>t.id!==thread.id);
   if(!remaining.length)remaining.push({id:"chat-"+(++sequence.current),turns:[]});
   setThreads(remaining);switchThread(remaining[0].id);
 }
 async function historyAction(action:"load"|"save"|"clear"){
   if(historyPending.current||profilePending.current||prepared||busy)return;
   const prompt=action==="load"?"Načíst uložené chaty a nahradit aktuální konverzace?":action==="save"?"Uložit všechny dokončené chaty včetně otázek, odpovědí a finančních podkladů do šifrovaného souboru v tomto profilu?":"Smazat uloženou kopii všech chatů? Aktuální chaty v paměti zůstanou.";
   if(!window.confirm(prompt))return;
   historyPending.current=true;setHistoryBusy(true);setHistoryMessage("");
   try{
     const response=await fetch("/api/analyst/history",action==="load"?{cache:"no-store"}:{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,confirmed:true,revision:historyRevision,...(action==="save"?{history:{schema:AI_CHAT_HISTORY_SCHEMA,threads}}:{})})});
     if(!response.ok){setHistoryMessage(response.status===409?"Uložená historie se změnila. Načti ji před dalším uložením.":"Historie není dostupná nebo ji nelze bezpečně zpracovat.");return;}
     const state=parseChatHistoryState(await response.json());if(!state)throw Error("Invalid history response");
     setHistoryRevision(state.revision);
     if(action==="load"){
       const restored=state.history.threads.length?state.history.threads:[{id:"chat-1",turns:[]}];
       sequence.current=nextChatSequence(restored);setThreads(restored);switchThread(restored[0].id);
     }
     setHistoryMessage(action==="load"?"Historie načtena.":action==="save"?"Historie uložena.":"Uložená historie smazána.");
   }catch{setHistoryMessage("Historii nelze bezpečně zpracovat.");}
   finally{historyPending.current=false;setHistoryBusy(false);}
 }
 function editProfile(p:Partial<AiPersonalProfile>){
   discard();setPersonalProfile(old=>({...old,...p}));setIncludeProfile(false);setProfileMessage("");
 }
 async function profileAction(action:"load"|"save"|"clear"){
   if(profilePending.current||historyPending.current||prepared||busy||(action==="save"&&!validProfile))return;
   const prompt=action==="load"?"Načíst uložené preference a nahradit rozpracovaný profil?":action==="save"?"Uložit deklarované preference do šifrovaného profilu?":"Smazat uložené preference a vyčistit aktuální profil?";
   if(!window.confirm(prompt))return;
   profilePending.current=true;setProfileBusy(true);setProfileMessage("");
   try{
     const response=await fetch("/api/analyst/profile",action==="load"?{cache:"no-store"}:{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,confirmed:true,revision:profileRevision,...(action==="save"?{profile:validProfile}:{})})});
     if(!response.ok){setProfileMessage(response.status===409?"Profil se změnil. Nejdříve jej načti.":"Profil nelze bezpečně zpracovat.");return;}
     const state=parsePersonalProfileState(await response.json());if(!state)throw Error("Invalid profile response");
     discard();setPersonalProfile(state.profile);setProfileRevision(state.revision);setIncludeProfile(false);
     setProfileMessage(action==="load"?"Profil načten.":action==="save"?"Profil uložen.":"Profil smazán.");
   }catch{setProfileMessage("Profil nelze bezpečně zpracovat.");}
   finally{profilePending.current=false;setProfileBusy(false);}
 }
 function renameThread(){
   if(!thread)return;
   const name=window.prompt("Název chatu (max. 80 znaků)",thread.title??thread.turns[0]?.question.slice(0,80)??"Nová konverzace");
   if(name===null)return;
   const title=name.trim();
   if(!validChatTitle(title)){setHistoryMessage("Neplatný název chatu.");return;}
   setThreads(old=>old.map(t=>t.id===thread.id?{...t,title}:t));
 }
 async function prepare(local=false,structured=false){
   const text=question.trim();
   if((!local&&!model)||!thread||busy||pending.current||(!local&&thread.turns.length>=MAX_AI_CHAT_TURNS)||!validLocalQuestion(text))return;
   if(historyPending.current||profilePending.current)return;
   if(structured&&(structuredTickerConflict||!local||!STRUCTURED_TOPICS.includes(topic)||structuredDraft?.status!=="review"))return;
   if(local&&(includeProfile||includeHistory))return;
   if(includeProfile&&(!validProfile||!hasPersonalContext(validProfile)))return;
   if(includeHistory&&(!excerpts||!excerpts.length))return;
   if(topic==="simulation"&&!simulationInputs)return;
   if(topic==="goal-optimization"&&!goalScenario)return;
   if(tickerTopic&&!positionSymbol)return;
   const controller=new AbortController();pending.current=controller;
   setPrepared(null);setStructuredAnswer(null);setError("");setBusy(true);
   try{
     let financialView:FinancialView|undefined;
     const report=topic==="simulation"?buildSimulationAnalysis(simulationInputs):await (async()=>{
       if(topic==="goal-optimization"){
         const response=await fetch("/api/analyst/goal-optimization",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify(goalScenario)});
         if(!response.ok)throw Error("Goal evidence unavailable");
         return parseLocalAnalysis(await response.json(),GOAL_OPTIMIZATION_SCHEMA);
       }
       const response=await fetch(tickerTopic?"/api/analyst/"+(topic==="trades"?"trades":"position")+"?symbol="+encodeURIComponent(positionSymbol!):topic==="goal"?"/api/analyst/goal":topic==="history"?"/api/analyst/portfolio-history":isFinancialViewTopic(topic)?"/api/analyst/financial-view?topic="+topic:"/api/analyst/local",{cache:"no-store",signal:controller.signal});
       if(!response.ok)throw Error("Evidence unavailable");
       const raw=await response.json();
       if(topic==="goal")return parseLocalAnalysis(raw,GOAL_ANALYSIS_SCHEMA);
       if(topic==="history")return parseLocalAnalysis(raw,HISTORY_ANALYSIS_SCHEMA);
       if(tickerTopic)return parseLocalAnalysis(raw,topic==="trades"?TRADE_ANALYSIS_SCHEMA:POSITION_ANALYSIS_SCHEMA);
       if(!isFinancialViewTopic(topic))return parseLocalAnalysis(raw);
       if(!raw||typeof raw!=="object"||Object.keys(raw).length!==2)throw Error("Invalid financial view");
       const parsed=parseLocalAnalysis(raw.report,topic==="income"?INCOME_ANALYSIS_SCHEMA:topic==="portfolio"?PORTFOLIO_ANALYSIS_SCHEMA:BUDGET_ANALYSIS_SCHEMA);
       const view=parseFinancialView(raw.view,topic,parsed.findings);
       if(!view)throw Error("Invalid financial view");
       financialView=view;
       return parsed;
     })();
     if(!report)throw Error("Simulation out of bounds");
     const receivedAt=new Date().toISOString();
     if(structured){
       if(pending.current===controller)setStructuredAnswer(buildStructuredAnswerPreview(text,referenceDate,manualRoute(topic),report,topic==="position"?positionSymbol:null));
       return;
     }
     const handoff=buildLocalQuestionHandoff(report,topic,receivedAt,text,includeHistory?excerpts:undefined,topic==="simulation"?simulationInputs:undefined,includeProfile?validProfile:undefined,tickerTopic?positionSymbol:undefined,topic==="goal-optimization"?goalScenario:undefined);
     if(!handoff)throw Error("Invalid evidence");
     const handoffText=JSON.stringify(handoff,null,2);
     if(handoffText.length>12000||new TextEncoder().encode(JSON.stringify({model,confirmed:true,handoff:handoffText,token:"0".repeat(64)})).length>32768)throw Error("Evidence too large");
     if(pending.current===controller)setPrepared({id:"turn-"+(++sequence.current),threadId:thread.id,question:text,topic,model:local?null:model,receivedAt,handoffText,evidence:handoff.evidence,...(topic==="simulation"&&simulationInputs?{simulation:simulationInputs}:{}),...(financialView?{financialView}:{})});
   }catch{if(pending.current===controller)setError("Podklad se nepodařilo sestavit nebo překročil bezpečný rozsah.");}
   finally{if(pending.current===controller){pending.current=null;setBusy(false);}}
 }
 return <section aria-label="AI chat" data-ai-chat-workspace className="grid gap-4 lg:grid-cols-[minmax(160px,220px)_minmax(0,1fr)]">
   <fieldset disabled={historyBusy||profileBusy} className="contents">
   <aside className="space-y-2 min-w-0">
     <button type="button" className="finance-action finance-action-primary w-full" disabled={threads.length>=MAX_AI_CHAT_THREADS} onClick={newThread}>Nový chat</button>
     <p className="text-xs text-[var(--muted)]">{threads.length}/{MAX_AI_CHAT_THREADS} chatů · pouze v paměti stránky</p>
     {threads.map((t,i)=><button type="button" key={t.id} aria-pressed={t.id===selected} aria-label={"Chat "+(i+1)} className={"finance-action w-full min-w-0 "+(t.id===selected?"finance-action-primary":"")} onClick={()=>switchThread(t.id)}>
       <span className="block truncate">{t.title??t.turns[0]?.question??"Nová konverzace"}</span><span className="block text-xs">{t.turns.length} odpovědí</span>
     </button>)}
     <button type="button" className="finance-action w-full" onClick={renameThread}>Přejmenovat chat</button>
     <button type="button" className="finance-action w-full" onClick={()=>{if(window.confirm("Smazat tento chat z paměti stránky? Uloženou kopii změní až další uložení."))deleteThread();}}>Smazat vybraný chat</button>
     <div className="space-y-2 border-t border-[var(--border)] pt-3">
       <p className="text-xs font-semibold">Místní historie</p>
       <button type="button" className="finance-action w-full" disabled={!!prepared||busy} onClick={()=>void historyAction("load")}>Načíst historii</button>
       <button type="button" className="finance-action w-full" disabled={!!prepared||busy} onClick={()=>void historyAction("save")}>Uložit historii</button>
       <button type="button" className="finance-action w-full" disabled={!!prepared||busy} onClick={()=>void historyAction("clear")}>Smazat uloženou historii</button>
       {historyMessage?<p role="status" className="text-xs">{historyMessage}</p>:null}
     </div>
   </aside>
   <div className="space-y-4 min-w-0">
     <p className="text-xs leading-5 text-[var(--muted)]">Chat se automaticky neukládá. Výslovné uložení vytvoří šifrovanou místní kopii dokončených rozhovorů včetně finančních podkladů. Neuložené změny se mohou ztratit. Uložená historie není součástí běžného exportu databáze; smazání neodstraní staré zálohy. Model je volitelný a každý přenos vyžaduje kontrolu konkrétního podkladu. Předchozí odpovědi nejsou ověřené finanční údaje.</p>
     {!model?<p role="status" className="rounded-xl border border-[var(--border)] p-3 text-sm">Jazykový model není povolen. Místní přehled zvoleného tématu můžeš zobrazit i bez Ollama. Pro generovanou odpověď nastav volitelné připojení Ollama a samostatný souhlas s finančními daty; v Preview je jazykový model vypnutý.</p>:null}
     <details data-ai-personal-profile className="rounded-xl border border-[var(--border)] p-3 space-y-3">
       <summary className="cursor-pointer text-sm font-semibold">Osobní profil AI</summary>
       <p className="text-xs text-[var(--muted)]">Nepovinné, uživatelem deklarované cíle a preference, nikoli aktuální účetní údaje nebo výpočet. Profil se nenačítá ani neukládá automaticky; vlastní šifrovaná kopie je oddělená od historie chatů a běžné databázové zálohy. Nevkládej citlivé přístupové údaje.</p>
       <div className="grid gap-3 sm:grid-cols-2">
         {PROFILE_NUMERIC_FIELDS.map(field=><label key={field.key} className="block text-xs">{field.label}<input aria-label={"Profil: "+field.label} type="number" min={field.min} max={field.max} step={field.step} value={personalProfile[field.key]??""} onChange={e=>editProfile({[field.key]:e.target.value===""?null:Number(e.target.value)})} className="finance-field mt-1 w-full"/></label>)}
         <label className="block text-xs">Styl odpovědi<select aria-label="Styl odpovědi profilu" className="finance-field mt-1 w-full" value={personalProfile.responseStyle??""} onChange={e=>editProfile({responseStyle:(e.target.value||null) as AiPersonalProfile["responseStyle"]})}><option value="">Bez preference</option><option value="concise">Stručný</option><option value="balanced">Vyvážený</option><option value="detailed">Podrobný</option></select></label>
         <label className="block text-xs sm:col-span-2">Vlastní strategie (max. 300 znaků)<input aria-label="Vlastní strategie profilu" maxLength={300} value={personalProfile.strategy} onChange={e=>editProfile({strategy:e.target.value})} autoComplete="off" className="finance-field mt-1 w-full"/></label>
       </div>
       {!validProfile?<p role="alert" className="text-xs text-[var(--warning)]">Některá hodnota profilu je neplatná.</p>:null}
       <div className="flex flex-wrap gap-2">
         <button type="button" className="finance-action" disabled={!!prepared||busy} onClick={()=>void profileAction("load")}>Načíst profil</button>
         <button type="button" className="finance-action" disabled={!!prepared||busy||!validProfile} onClick={()=>void profileAction("save")}>Uložit profil</button>
         <button type="button" className="finance-action" disabled={!!prepared||busy} onClick={()=>void profileAction("clear")}>Smazat profil</button>
       </div>
       {profileMessage?<p role="status" className="text-xs">{profileMessage}</p>:null}
     </details>
     <div aria-label="Historie chatu" className="space-y-4">
       {thread?.turns.map(turn=><article key={turn.id} data-ai-chat-turn className="space-y-2">
         <p className="ml-auto max-w-[90%] break-words rounded-xl bg-[var(--panel-strong)] p-3 text-sm">{turn.question}</p>
         <div className="rounded-xl border border-[var(--border)] p-3 space-y-2">
           <p className="text-xs font-semibold">FinanceOS AI · {turn.model} · neověřená interpretace</p>
           <p className="whitespace-pre-wrap break-words text-sm">{turn.summary}</p>
           {turn.simulation?<AiSimulationResult simulation={turn.simulation} evidence={turn.evidence}/>:null}
           {turn.financialView?<AiFinancialResult view={turn.financialView} evidence={turn.evidence}/>:null}
           <AiEvidencePanel evidence={turn.evidence} stage="history" receivedAt={turn.receivedAt}/>
         </div>
       </article>)}
       {!thread?.turns.length?<p className="rounded-xl border border-[var(--border)] p-4 text-sm text-[var(--muted)]">Vyber téma a polož první otázku. Odpovědi vycházejí pouze z dostupných schválených zjištění.</p>:null}
     </div>
     <label className="block text-sm font-semibold">Otázka
       <input aria-label="Otázka v AI chatu" value={question} maxLength={MAX_LOCAL_QUESTION_LENGTH} autoComplete="off" placeholder="Zeptej se na své finance…" className="finance-field mt-1 w-full"
         onChange={e=>{discard();setQuestion(e.target.value);}}/>
     </label>
     <p className="text-xs text-[var(--muted)]">{question.length}/{MAX_LOCAL_QUESTION_LENGTH} · nevkládej hesla, API klíče ani jiné citlivé údaje.</p>
     {question.trim()?<div data-ai-topic-hints className="rounded-xl border border-[var(--border)] p-3 space-y-2">
       <p className="text-xs font-semibold">{topicHints.length===0?"Bez jednoznačného návrhu tématu":topicHints.length===1?"Navržené téma":"Několik možných témat"}</p>
       <p className="text-xs text-[var(--muted)]">Místní pravidlový návrh podle textu, nikoli výsledek AI. Zvol jedno téma; výběr sám nenačítá finanční údaje a nic neodesílá. Další téma můžeš zpracovat samostatně.</p>
       {topicHints.map(h=><div key={h.topic} className="flex flex-wrap items-center justify-between gap-2">
         <span className="text-xs">{h.reason}</span>
         {h.topic===topic?<span className="text-xs font-semibold">Již vybráno</span>:<button type="button" className="finance-action" aria-label={"Použít téma: "+h.reason} onClick={()=>{discard();setTopic(h.topic);setIncludeHistory(false);}}>Použít téma</button>}
       </div>)}
       {!topicHints.length?<p className="text-xs text-[var(--muted)]">Vyber téma ručně. Dotaz mimo dostupné podklady nemusí být zodpověditelný.</p>:null}
     </div>:null}
     {previousContext&&previousLabel?<div data-ai-followup className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-3">
       <div><p className="text-xs font-semibold">Navázat na poslední téma tohoto chatu</p><p className="text-xs text-[var(--muted)]">{previousLabel}{previousContext.positionSymbol?" · "+previousContext.positionSymbol:""}. Pouze výběr tématu a případně tickeru, bez převzetí starých údajů nebo předpokladů.</p></div>
       <button type="button" className="finance-action" onClick={()=>{discard();setTopic(previousContext.topic);setPositionDraft(previousContext.positionSymbol??"");setGoalDraft(emptyGoalScenarioDraft());setSimulationDraft(emptyAiSimulationDraft());setIncludeHistory(false);setIncludeProfile(false);}}>Použít poslední téma{previousContext.positionSymbol?" ("+previousContext.positionSymbol+")":""}</button>
     </div>:null}
     <label className="block text-xs font-semibold">Téma finančních podkladů
       <select aria-label="Téma chatu" value={topic} className="finance-field mt-1 w-full" onChange={e=>{discard();setTopic(e.target.value as LocalAnalysisQuestion);setIncludeHistory(false);}}>
         {CHAT_ANALYSIS_QUESTIONS.map(q=><option key={q.id} value={q.id}>{q.label}</option>)}
       </select>
     </label>
     <AiClassicalRouter key={selected} question={question} disabled={busy||!!prepared||historyBusy||profileBusy} onApply={next=>{discard();setTopic(next);setPositionDraft("");setGoalDraft(emptyGoalScenarioDraft());setSimulationDraft(emptyAiSimulationDraft());setIncludeHistory(false);setIncludeProfile(false);}}/>
     <details data-ai-analysis-plan className="space-y-2 rounded-xl border border-[var(--border)] p-3">
       <summary className="cursor-pointer text-sm font-semibold">Plán vícekrokové analýzy ({planSteps.length}/{MAX_ANALYSIS_PLAN_STEPS})</summary>
       <p className="text-xs text-[var(--muted)]">Přidej ručně zvolenou otázku a téma. Každý krok otevři, doplň vstupy a schval samostatně. Plán nic nenačítá ani neodesílá, výsledky automaticky neslučuje a při změně chatu se vymaže.</p>
       <button type="button" className="finance-action" disabled={!canAddPlanStep||busy||!!prepared} onClick={()=>setPlanSteps(s=>appendAnalysisStep(s,{topic,question:question.trim()}))}>Přidat aktuální otázku do plánu</button>
       {analysisPlan.steps.map(step=><div key={JSON.stringify([step.topic,step.question])} data-ai-plan-step className="space-y-1 rounded-lg border border-[var(--border)] p-2 text-xs">
         <p className="font-semibold">{step.index+1}. {step.label}</p><p className="break-words">{step.question}</p>
         <p className="text-[var(--muted)]">{step.prerequisite==="ticker"?"Vyžaduje ruční ticker":step.prerequisite==="simulation-inputs"?"Vyžaduje vlastní předpoklady simulace":step.prerequisite==="goal-scenario"?"Vyžaduje vlastní předpoklady cíle":"Vyžaduje samostatnou přípravu podkladů"}</p>
         <div className="flex flex-wrap gap-2">
           <button type="button" className="finance-action" disabled={busy} onClick={()=>loadPlanStep(step.index)}>Otevřít krok {step.index+1}</button>
           <button type="button" className="finance-action" aria-label={"Posunout krok "+(step.index+1)+" nahoru"} disabled={busy||step.index===0} onClick={()=>setPlanSteps(s=>moveAnalysisStep(s,step.index,-1))}>Nahoru</button>
           <button type="button" className="finance-action" aria-label={"Posunout krok "+(step.index+1)+" dolů"} disabled={busy||step.index===planSteps.length-1} onClick={()=>setPlanSteps(s=>moveAnalysisStep(s,step.index,1))}>Dolů</button>
           <button type="button" className="finance-action" aria-label={"Odebrat krok "+(step.index+1)} disabled={busy} onClick={()=>setPlanSteps(s=>removeAnalysisStep(s,step.index))}>Odebrat</button>
         </div>
       </div>)}
     </details>
     {topic==="goal-optimization"?<fieldset className="grid gap-3 rounded-xl border border-[var(--border)] p-3 sm:grid-cols-2">
       <legend className="text-sm font-semibold">Výslovné předpoklady k uloženému cíli</legend>
       <p className="text-xs text-[var(--muted)] sm:col-span-2">Horizont, cílový příjem a míra výběru se přečtou z uloženého cíle. Vyplň pět nezávislých předpokladů. Žádné automatické převzetí skutečných zůstatků nebo osobního profilu. Výpočet nezmění uložený plán.</p>
       {GOAL_SCENARIO_FIELDS.map(field=><label key={field.key} className="block text-xs">{field.label}<input type="number" aria-label={field.label} min={field.min} max={field.max} step={field.step} value={goalDraft[field.key]} className="finance-field mt-1 w-full" onChange={e=>{discard();setGoalDraft(d=>({...d,[field.key]:e.target.value}));setIncludeHistory(false);}}/></label>)}
       {!goalScenario?<p className="text-xs text-[var(--muted)] sm:col-span-2">Vyplň všechny hodnoty v povoleném rozsahu.</p>:null}
     </fieldset>:null}
     {topic==="goal"?<p className="text-xs text-[var(--muted)]">Použije se uložené nastavení z <a href="/simulator#age-goal-heading" className="underline">finančního simulátoru</a>. Podklad obsahuje pouze odvozený věk, horizont a deklarované cíle, nikoli přesné datum narození nebo zůstatky účtů. Před předáním modelu jej zkontroluj.</p>:null}
     {tickerTopic?<label className="block text-xs font-semibold">Přesný evidovaný ticker<input aria-label="Ticker investiční pozice" maxLength={32} value={positionDraft} autoComplete="off" className="finance-field mt-1 w-full" onChange={e=>{discard();setPositionDraft(e.target.value);setIncludeHistory(false);}}/><span className="mt-1 block text-xs font-normal text-[var(--muted)]">Například VWCE nebo IREN. Vyhledá se pouze přesný ticker; při více identitách se hodnoty neslučují. {topic==="trades"?"Posledních 12 uzavřených měsíců UTC. ":""}Historie chatu se k tomuto tématu nepřipojuje.</span></label>:null}
     {topic==="simulation"?<fieldset className="grid gap-3 rounded-xl border border-[var(--border)] p-3 sm:grid-cols-2">
       <legend className="text-sm font-semibold">Výslovné předpoklady simulace</legend>
       <p className="text-xs text-[var(--muted)] sm:col-span-2">Zadej všech osm hodnot. Žádné automatické převzetí účtu ani uloženého plánu; výsledek není investiční předpověď. Výpočet lze zkontrolovat v přesném podkladu.</p>
       {extracted&&(extractedFields.length>0||extracted.ambiguous.length>0)?<div data-ai-simulation-suggestions className="space-y-2 rounded-lg border border-[var(--border)] p-3 sm:col-span-2">
         <p className="text-xs font-semibold">Návrh parametrů z otázky ({extractedFields.length}/8)</p>
         {extractedFields.map(field=><p key={field.key} className="text-xs">{field.label}: <strong>{extracted.values[field.key]!.toLocaleString("cs-CZ",{maximumFractionDigits:10})}</strong></p>)}
         {extracted.ambiguous.map(key=><p key={key} className="text-xs text-[var(--warning)]">{AI_SIMULATION_FIELDS.find(field=>field.key===key)?.label}: nejednoznačná nebo neplatná hodnota, zadej ručně.</p>)}
         <p className="text-xs text-[var(--muted)]">Pravidlový návrh, ne porozumění všem významům věty. Použití nahradí všech osm polí a nerozpoznané hodnoty vymaže. Zkontroluj jednotky a doplň zbytek; sazby bez výslovného ročního období se nedoplňují.</p>
         <button type="button" className="finance-action" disabled={!extractedFields.length} onClick={()=>{discard();setSimulationDraft(simulationDraftFromExtraction(extracted));setIncludeHistory(false);}}>Nahradit předpoklady návrhem</button>
       </div>:null}
       {AI_SIMULATION_FIELDS.map(field=><label key={field.key} className="block text-xs">{field.label}<input type="number" aria-label={field.label} min={field.min} max={field.max} step={field.step} value={simulationDraft[field.key]} className="finance-field mt-1 w-full" onChange={e=>{discard();setSimulationDraft(d=>({...d,[field.key]:e.target.value}));setIncludeHistory(false);}}/></label>)}
       {!simulationInputs?<p className="text-xs text-[var(--muted)] sm:col-span-2">Vyplň všechny hodnoty v povoleném rozsahu.</p>:null}
     </fieldset>:null}
     <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={includeProfile} disabled={!validProfile||!hasPersonalContext(validProfile)} onChange={e=>{discard();setIncludeProfile(e.target.checked);}}/>Přidat osobní profil k této odpovědi jako deklarované preference.</label>
     <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={includeHistory} disabled={!excerpts?.length} onChange={e=>{discard();setIncludeHistory(e.target.checked);}}/>Přidat poslední až dvě odpovědi ze stejného tématu tohoto chatu jako neověřený kontext.</label>
     {excerpts===null?<p className="text-xs text-[var(--warning)]">Předchozí odpověď není vhodná pro další předání. Pokračuj bez historie.</p>:null}
     <button type="button" className="finance-action finance-action-primary" disabled={!model||busy||!thread||thread.turns.length>=MAX_AI_CHAT_TURNS||!validLocalQuestion(question.trim())||(includeHistory&&!excerpts?.length)||(topic==="simulation"&&!simulationInputs)||(topic==="goal-optimization"&&!goalScenario)||(tickerTopic&&!positionSymbol)||(includeProfile&&(!validProfile||!hasPersonalContext(validProfile)))} onClick={()=>void prepare()}>{busy?"Připravuji podklady…":"Připravit odpověď"}</button>
     <button type="button" className="finance-action" disabled={busy||!thread||!validLocalQuestion(question.trim())||includeHistory||includeProfile||(topic==="simulation"&&!simulationInputs)||(topic==="goal-optimization"&&!goalScenario)||(tickerTopic&&!positionSymbol)} onClick={()=>void prepare(true)}>Zobrazit místní odpověď bez modelu</button>
     <p className="text-xs text-[var(--muted)]">Místní odpověď načte podklady pouze z ručně vybraného tématu a zobrazí jejich přehled; profil ani předchozí chat nepoužívá. Pro tento režim odškrtni oba souhlasy. Výsledek se neukládá jako odpověď modelu.</p>
     <StructuredQueryReview draft={structuredDraft} busy={busy} disabled={structuredTickerConflict||!thread||includeHistory||includeProfile||historyBusy||profileBusy||(tickerTopic&&!positionSymbol)} tickerConflict={structuredTickerConflict} onRead={()=>void prepare(true,true)}/>
     {structuredAnswer?<StructuredAnswerReview answer={structuredAnswer} onDiscard={discard}/>:null}
     {thread&&thread.turns.length>=MAX_AI_CHAT_TURNS?<p className="text-xs text-[var(--warning)]">Limit {MAX_AI_CHAT_TURNS} odpovědí. Otevři nový chat.</p>:null}
     {error?<p role="alert" className="text-sm text-[var(--warning)]">{error}</p>:null}
     {prepared&&prepared.threadId===selected&&(prepared.model===null||prepared.model===model)?<div className="rounded-xl border border-[var(--border)] p-3 space-y-3">
       <p className="text-sm font-semibold">{prepared.model===null?"Místní odpověď – bez jazykového modelu":"Přesný podklad pro další odpověď"}</p>
       {prepared.model===null?<LocalAnswerHighlights question={prepared.question} topic={prepared.topic} evidence={prepared.evidence}/>:null}
       {prepared.model!==null?<textarea readOnly aria-label="Podklad AI chatu" value={prepared.handoffText} rows={10} className="finance-field w-full font-mono text-xs"/>:null}
       <AiEvidencePanel evidence={prepared.evidence} stage={prepared.model===null?"direct":"prepared"} receivedAt={prepared.receivedAt}/>
       {prepared.simulation?<AiSimulationResult simulation={prepared.simulation} evidence={prepared.evidence}/>:null}
       {prepared.financialView?<AiFinancialResult view={prepared.financialView} evidence={prepared.evidence}/>:null}
       {prepared.model!==null?<ApprovedModelAnalysis key={prepared.id} model={prepared.model} handoffText={prepared.handoffText} evidence={prepared.evidence}
         onResult={result=>{
           setThreads(old=>addChatTurn(old,prepared.threadId,{id:prepared.id,question:prepared.question,topic:prepared.topic,model:prepared.model!,receivedAt:prepared.receivedAt,summary:result.summary,evidence:result.evidenceIds.map(id=>prepared.evidence.find(e=>e.id===id)!).filter(Boolean),...(prepared.simulation?{simulation:prepared.simulation}:{}),...(prepared.financialView?{financialView:prepared.financialView}:{})}));
           setPrepared(null);setQuestion("");setIncludeHistory(false);setIncludeProfile(false);
         }}/>:null}
       <button type="button" className="finance-action" onClick={discard}>Zahodit podklad</button>
     </div>:null}
   </div>
   </fieldset>
 </section>;
}

function LocalAnswerHighlights({question,topic,evidence}:{question:string;topic:LocalAnalysisQuestion;evidence:readonly LocalFinding[]}){
 const preview=buildLocalAnswerPreview(question,topic,evidence);
 return <section data-ai-local-answer className="space-y-2" aria-label="Místní odpověď">
   <p className="text-xs text-[var(--muted)]">Přehled vybraného tématu, nikoli jazykové porozumění dotazu. Číselné hodnoty jsou přepis zdrojových zjištění; nejsou odhadem ani investičním doporučením. Zkontroluj období, jednotky a výhrady v úplných zdrojích níže.</p>
   {preview.facts.length?<dl className="grid gap-2 sm:grid-cols-2">{preview.facts.map(f=><div key={f.id} data-ai-local-metric={f.id} className="rounded-lg border border-[var(--border)] p-2 text-xs">
     <dt>{f.label}</dt><dd className="break-all text-lg font-semibold">{f.availability==="available"&&f.value!==null?f.value.replace(".",",")+(f.unit==="CZK"?" Kč":f.unit==="percent"?" %":" ks"):f.availability==="unavailable"?"Nedoloženo":"Nelze rozpoznat z podkladu"}</dd>
     <dd className="text-[var(--muted)]">{f.findingId} · {f.origin==="declared"?"Deklarované nastavení":f.origin==="calculated"?"Odvozený výpočet":"Evidovaný souhrn"}{f.findingStatus==="attention"?" · Zdroj s výhradou":""}</dd>
   </div>)}</dl>:<p className="text-sm">Bez jednoznačného návrhu ukazatele. Níže je úplný přehled dostupných podkladů zvoleného tématu.</p>}
 </section>;
}
