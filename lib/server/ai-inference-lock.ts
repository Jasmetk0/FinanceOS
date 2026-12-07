// One lock shared by route bundles inside the same Node process.
// Not a cross-process or external Ollama/CLI scheduler.
const state=globalThis as typeof globalThis & {__financeosAiInferenceOwner?:symbol};
export function tryAcquireInference():null|(()=>void){
 if(state.__financeosAiInferenceOwner)return null;
 const owner=Symbol("financeos-inference");state.__financeosAiInferenceOwner=owner;
 return ()=>{if(state.__financeosAiInferenceOwner===owner)delete state.__financeosAiInferenceOwner;};
}
