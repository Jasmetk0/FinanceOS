"use client";
import {useState} from "react";
import {LOCAL_ANALYSIS_PERIODS,type LocalAnalysisPeriod} from "@/lib/shared/local-analysis-period";
import {ApprovedModelAnalysis} from "./approved-model-analysis";
import {MAX_LOCAL_QUESTION_LENGTH,validLocalQuestion,parseLocalAnalysis,formatLocalAnalysis,LOCAL_ANALYSIS_QUESTIONS,answerLocalAnalysisQuestion,buildLocalQuestionHandoff,type LocalAnalysis,type LocalAnalysisQuestion} from "@/lib/shared/local-analysis";
const labels={observed:"Zjištěno",attention:"Ke kontrole",unavailable:"Nedoloženo"};
export function LocalAnalyst({approvedModel=null}:{approvedModel?:string|null}){
 const [report,setReport]=useState<LocalAnalysis|null>(null);
 const [period,setPeriod]=useState<LocalAnalysisPeriod>(3);
 const [question,setQuestion]=useState<LocalAnalysisQuestion>("data");
 const [customQuestion,setCustomQuestion]=useState("");
 const trimmedQuestion=customQuestion.trim();
 const questionValid=!trimmedQuestion||validLocalQuestion(trimmedQuestion);
 const answer=report?answerLocalAnalysisQuestion(report,question):null;
 const [receivedAt,setReceivedAt]=useState("");
 const [showHandoff,setShowHandoff]=useState(false);
 const [approvedText,setApprovedText]=useState<string|null>(null);
 const [handoffMessage,setHandoffMessage]=useState("");
 const handoff=report&&questionValid?buildLocalQuestionHandoff(report,question,receivedAt,trimmedQuestion||undefined):null;
 const handoffText=handoff?JSON.stringify(handoff,null,2):"";
 const approved=handoffText!==""&&approvedText===handoffText;
 const [exportMessage,setExportMessage]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 async function run(){
   if(busy)return;
   setBusy(true);setError("");setReport(null);setCustomQuestion("");setExportMessage("");setShowHandoff(false);setApprovedText(null);setHandoffMessage("");
   try{
     const response=await fetch(period===3?"/api/analyst/local":"/api/analyst/local?months="+period,{cache:"no-store"});
     if(!response.ok)throw Error("Lokální analýzu se nepodařilo sestavit.");
     const data=parseLocalAnalysis(await response.json());
     setReceivedAt(new Date().toISOString());setReport(data);
   }catch{setError("Lokální analýzu se nepodařilo sestavit.");}
   finally{setBusy(false);}
 }
 function download(){
   if(!report||!receivedAt)return;
   let url:string|undefined;
   let anchor:HTMLAnchorElement|undefined;
   try{
     url=URL.createObjectURL(new Blob([formatLocalAnalysis(report,receivedAt)],{type:"text/plain;charset=utf-8"}));
     anchor=document.createElement("a");
     anchor.href=url;anchor.download="financeos-lokalni-analyza-"+receivedAt.slice(0,10)+".txt";
     document.body.append(anchor);anchor.click();
     setExportMessage("Report připraven ke stažení.");
   }catch{setExportMessage("Report se nepodařilo připravit.");}
   finally{anchor?.remove();if(url){const objectUrl=url;window.setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);}}
 }
 return <div className="space-y-3" data-local-analyst>
   <p className="text-xs leading-5 text-[var(--muted)]">Pravidlová kontrola evidovaných finančních údajů. Výpočet probíhá lokálně na vyžádání, bez externího AI modelu, API klíče a přenosu dat mimo aplikaci.</p>
   <label className="block text-xs">Období míry úspor<select value={period} disabled={busy} onChange={e=>{setPeriod(Number(e.target.value) as LocalAnalysisPeriod);setCustomQuestion("");setReport(null);setReceivedAt("");setShowHandoff(false);setApprovedText(null);setHandoffMessage("");setExportMessage("");setError("");}} className="finance-field mt-1 h-10 w-full">{LOCAL_ANALYSIS_PERIODS.map(n=><option key={n} value={n}>{n} posledních dostupných měsíčních souhrnů</option>)}</select></label>
   <p className="text-xs text-[var(--muted)]">Výběr mění pouze míru úspor, nikoli datum ocenění pozic nebo ostatní zjištění. Chybějící měsíce nejsou doplněny nulami.</p>
   <button type="button" className="finance-action finance-action-primary" disabled={busy} onClick={()=>void run()}>{busy?"Vyhodnocuji…":"Spustit lokální analýzu"}</button>
   {report?<div className="flex flex-wrap items-center gap-2"><button type="button" className="finance-action" onClick={download}>Stáhnout lokální report (TXT)</button><p className="text-xs text-[var(--muted)]">Přijato: {receivedAt}</p><p role="status" className="text-xs text-[var(--muted)]">{exportMessage}</p></div>:null}
   {error?<p role="alert" className="text-sm text-[var(--warning)]">{error}</p>:null}
   {answer?<section className="space-y-3 rounded-xl border border-[var(--border)] p-3" aria-label="Otázky lokálního analytika">
     <p className="text-sm font-semibold">Co chceš zjistit?</p>
     <div className="flex flex-wrap gap-2">{LOCAL_ANALYSIS_QUESTIONS.map(q=><button type="button" className={"finance-action "+(question===q.id?"finance-action-primary":"")} key={q.id} aria-pressed={question===q.id} onClick={()=>{setQuestion(q.id);setCustomQuestion("");setShowHandoff(false);setApprovedText(null);setHandoffMessage("");}}>{q.label}</button>)}</div>
     <div aria-live="polite" data-local-answer={answer.id} className="space-y-2">
       <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{answer.question}</p><p className={"text-xs "+(answer.status==="attention"?"text-[var(--warning)]":"text-[var(--muted)]")}>{labels[answer.status]}</p></div>
       {answer.evidence.map(e=><div key={e.id} data-answer-evidence={e.id} className="rounded-xl border border-[var(--border)] p-3">
         <p className="text-xs font-semibold">{e.title} · {labels[e.status]}</p><p className="mt-1 text-sm leading-6 text-[var(--muted)]">{e.detail}</p>
         {e.nextStep?<p className="mt-1 text-sm">{e.nextStep}</p>:null}
         <a href={e.href} className="mt-2 inline-block text-xs underline">{e.linkLabel}</a>
       </div>)}
     </div>
     <p className="text-xs text-[var(--muted)]">Předdefinované otázky používají stejný vypočtený report. Stav Zjištěno není potvrzením úplnosti nebo správnosti dat. TXT export vždy obsahuje celý report.</p>
     <label className="block text-sm font-semibold">Vlastní otázka pro AI (volitelná)
       <input type="text" aria-label="Vlastní otázka pro AI" autoComplete="off" maxLength={MAX_LOCAL_QUESTION_LENGTH}
         value={customQuestion} onChange={e=>{setCustomQuestion(e.target.value);setShowHandoff(false);setApprovedText(null);setHandoffMessage("");}}
         placeholder="Např. Proč je moje portfolio koncentrované?" className="finance-field mt-1 w-full"/>
     </label>
     <div className="flex flex-wrap justify-between gap-2 text-xs text-[var(--muted)]"><span>Otázka se přidá pouze k vybranému tématu. Nepiš sem hesla, API klíče ani jiné citlivé údaje.</span><span>{customQuestion.length}/{MAX_LOCAL_QUESTION_LENGTH}</span></div>
     {!questionValid?<p role="alert" className="text-xs text-[var(--warning)]">Otázka obsahuje nepovolené znaky nebo je příliš dlouhá.</p>:null}
     {trimmedQuestion&&questionValid?<p className="text-xs text-[var(--muted)]">Pravidlová zjištění výše se nemění. Vlastní otázku interpretuje až model po výslovném souhlasu; mimo vybrané téma nemusí mít dostatek informací.</p>:null}
   </section>:null}
   {handoff?<section className="space-y-2 rounded-xl border border-[var(--border)] p-3" aria-label="Podklad pro externího AI asistenta">
     <p className="text-sm font-semibold">Podklad pro externího AI asistenta</p>
     <p className="text-xs leading-5 text-[var(--muted)]">Obsahuje jen zjištění pro vybrané téma a případnou vlastní otázku. FinanceOS nic automaticky neodesílá. Před případným sdílením zkontroluj přesný obsah.</p>
     <button type="button" className="finance-action" aria-expanded={showHandoff} onClick={()=>{setShowHandoff(!showHandoff);setApprovedText(null);setHandoffMessage("");}}>{showHandoff?"Skrýt podklad":"Zobrazit podklad otázky"}</button>
     {showHandoff?<div className="space-y-2">
       <textarea readOnly aria-label="Přesný obsah AI podkladu" value={handoffText} rows={12} className="finance-field w-full font-mono text-xs"/>
       <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={approved} onChange={e=>{setApprovedText(e.target.checked?handoffText:null);setHandoffMessage("");}}/>Zkontroloval jsem tento obsah a chci jej zkopírovat do schránky.</label>
       <button type="button" className="finance-action" disabled={!approved} onClick={async()=>{
         if(!approved)return;
         try{await navigator.clipboard.writeText(handoffText);setHandoffMessage("Podklad zkopírován. Nebyl odeslán žádnému modelu.");}
         catch{setHandoffMessage("Zápis do schránky se nepodařil. Podklad lze označit a zkopírovat ručně.");}
       }}>Zkopírovat AI podklad</button>
       <p role="status" className="text-xs text-[var(--muted)]">{handoffMessage}</p>
       {approvedModel&&period===3?<ApprovedModelAnalysis key={handoffText} model={approvedModel} handoffText={handoffText} evidence={handoff.evidence}/>:<p className="text-xs text-[var(--muted)]">{period!==3?"Přímá modelová analýza je zatím dostupná pouze pro výchozí tři souhrny; rozšířený podklad se nepředává Ollamě.":"Přímá modelová analýza skutečných údajů je vypnutá. Vyžaduje samostatné nastavení FINANCEOS_LOCAL_MODEL_FINANCIAL_DATA=1."}</p>}
     </div>:null}
   </section>:null}
   {report?<div className="grid gap-3 md:grid-cols-2" aria-live="polite">
     {report.findings.map(f=><div key={f.id} className="rounded-xl border border-[var(--border)] p-3" data-local-finding={f.id}>
       <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{f.title}</p><p className={"text-xs "+(f.status==="attention"?"text-[var(--warning)]":"text-[var(--muted)]")}>{labels[f.status]}</p></div>
       <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{f.detail}</p>
     </div>)}
   </div>:null}
   <p className="text-xs text-[var(--muted)]">Kontrolní hranice koncentrace 25 % je orientační pravidlo, nikoliv investiční limit nebo doporučení. Zjištění vycházejí pouze z evidovaných dat.</p>
 </div>;
}
