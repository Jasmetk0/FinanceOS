"use client";
import {useEffect,useState} from "react";
import {createRiskWorkerClient} from "./risk-worker-client";
export function useRiskWorker(){
 // The lightweight client is constructed in render; Worker is created
 // on an explicit click. The URL must remain inline for bundler discovery.
 const [client]=useState(()=>createRiskWorkerClient(()=>new Worker(new URL("./risk-worker.ts",import.meta.url),{type:"module"})));
 useEffect(()=>()=>client.cancel(),[client]);
 return client;
}
