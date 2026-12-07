import {AI_CHAT_HISTORY_SCHEMA,MAX_CHAT_HISTORY_BYTES,parseChatHistory,type ChatHistory,type ChatHistoryState} from "../shared/ai-chat-history.ts";
import {createEncryptedProfileStore,ProfileRevisionConflict,type EncryptedProfileState} from "./encrypted-profile-store.ts";
export {ProfileRevisionConflict as ChatHistoryConflict};
type Codec={encrypt:(v:ChatHistory,create:boolean)=>string;decrypt:(v:string)=>unknown};
export function createChatHistoryStore(file:string,codec:Codec){
 const store=createEncryptedProfileStore(file,codec,parseChatHistory,()=>({schema:AI_CHAT_HISTORY_SCHEMA,threads:[]}),2*MAX_CHAT_HISTORY_BYTES);
 const adapt=(state:EncryptedProfileState<ChatHistory>):ChatHistoryState=>({revision:state.revision,history:state.value});
 return {read:()=>adapt(store.read()),save:(expected:string|null,raw:unknown)=>adapt(store.save(expected,raw)),clear:(expected:string|null)=>adapt(store.clear(expected))};
}
