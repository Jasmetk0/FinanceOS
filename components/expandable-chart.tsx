"use client";

import {useEffect,useRef,useState,type ReactNode} from "react";
import {readPrivacy} from "@/lib/shared/workspace-privacy";
import {readMask} from "@/lib/shared/workspace-mask";

function privacyActive(){
 return readPrivacy()||readMask()||
  document.documentElement.getAttribute("data-finance-privacy")==="on"||
  document.documentElement.getAttribute("data-finance-mask")==="on";
}

/** Native fullscreen preserves the existing chart subtree and its controls.
 * No document-level fake overlay or duplicated chart state. */
export function ExpandableChart({label,className="",children}:{label:string;className?:string;children:ReactNode}){
 const root=useRef<HTMLDivElement>(null);
 const toggle=useRef<HTMLButtonElement>(null);
 const pending=useRef(false);
 const wasFull=useRef(false);
 const [full,setFull]=useState(false);
 const [message,setMessage]=useState("");
 const [supported,setSupported]=useState(false);

 useEffect(()=>{
   const element=root.current;
   if(!element)return;
   setSupported(Boolean(document.fullscreenEnabled&&typeof element.requestFullscreen==="function"));
   function sync(){
     const active=document.fullscreenElement===element;
     if(wasFull.current&&!active&&!privacyActive()&&element?.isConnected)toggle.current?.focus({preventScroll:true});
     wasFull.current=active;
     setFull(active);
   }
   function closeForPrivacy(){
     if(document.fullscreenElement===element&&privacyActive())void document.exitFullscreen().catch(()=>{});
   }
   const observer=new MutationObserver(closeForPrivacy);
   observer.observe(document.documentElement,{attributes:true,attributeFilter:["data-finance-privacy","data-finance-mask"]});
   document.addEventListener("fullscreenchange",sync);
   sync();
   return ()=>{
     observer.disconnect();
     document.removeEventListener("fullscreenchange",sync);
     if(document.fullscreenElement===element)void document.exitFullscreen().catch(()=>{});
   };
 },[]);

 async function change(){
   const element=root.current;
   if(!element||pending.current)return;
   setMessage("");
   if(privacyActive()){setMessage("Nejdřív vypni režim soukromí.");return;}
   if(!supported){setMessage("Tento prohlížeč nepodporuje celoobrazovkový režim.");return;}
   pending.current=true;
   try{
     if(document.fullscreenElement===element)await document.exitFullscreen();
     else if(document.fullscreenElement===null){
       await element.requestFullscreen();
       if(privacyActive()&&document.fullscreenElement===element)await document.exitFullscreen();
     }else setMessage("Nejdřív ukonči jiné celoobrazovkové zobrazení.");
   }catch{
     setMessage("Celoobrazovkové zobrazení se nepodařilo změnit. Zkus to znovu.");
   }finally{pending.current=false;}
 }
 return <div ref={root} data-finance-expandable-chart="" className={className}>
   <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
     <span role="status" className="text-xs text-[var(--muted)]">{message}</span>
     <button ref={toggle} type="button" aria-label={(full?"Ukončit celoobrazovkový graf: ":"Zvětšit graf: ")+label}
       aria-pressed={full} onClick={()=>void change()} className="finance-action ml-auto !min-h-9">
       <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        {full?<path d="M9 3v6H3m12-6v6h6M3 15h6v6m12-6h-6v6"/>:<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>}
       </svg>
       {full?"Zmenšit":"Celá obrazovka"}
     </button>
   </div>
   {children}
 </div>;
}
