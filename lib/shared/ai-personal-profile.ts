export const AI_PERSONAL_PROFILE_SCHEMA="financeos-personal-profile-v1" as const;
export const PROFILE_NUMERIC_FIELDS=[
 {key:"monthlyInvestmentCzk",label:"Cílový měsíční vklad (Kč)",min:0,max:1e9,step:1},
 {key:"horizonYears",label:"Investiční horizont (roky)",min:1,max:60,step:1},
 {key:"maxDrawdownPct",label:"Deklarovaná tolerance propadu (%)",min:0,max:100,step:0.1},
 {key:"targetMonthlyIncomeRealCzk",label:"Cílový měsíční příjem v dnešních Kč",min:0,max:1e8,step:1},
] as const;
type NumericKey=typeof PROFILE_NUMERIC_FIELDS[number]["key"];
export type AiPersonalProfile=Record<NumericKey,number|null>&{
 schema:typeof AI_PERSONAL_PROFILE_SCHEMA;
 responseStyle:"concise"|"balanced"|"detailed"|null;
 strategy:string;
};
export function emptyPersonalProfile():AiPersonalProfile{
 return {schema:AI_PERSONAL_PROFILE_SCHEMA,monthlyInvestmentCzk:null,horizonYears:null,maxDrawdownPct:null,targetMonthlyIncomeRealCzk:null,responseStyle:null,strategy:""};
}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
export function parsePersonalProfile(raw:unknown):AiPersonalProfile|null{
 if(!object(raw)||Object.keys(raw).length!==7||raw.schema!==AI_PERSONAL_PROFILE_SCHEMA)return null;
 const result=emptyPersonalProfile();
 for(const f of PROFILE_NUMERIC_FIELDS){
   const v=raw[f.key];
   if(v!==null&&(typeof v!=="number"||!Number.isFinite(v)||v<f.min||v>f.max||(f.step===1&&!Number.isSafeInteger(v))))return null;
   result[f.key]=v===0?0:v;
 }
 if(raw.responseStyle!==null&&raw.responseStyle!=="concise"&&raw.responseStyle!=="balanced"&&raw.responseStyle!=="detailed")return null;
 if(typeof raw.strategy!=="string"||raw.strategy.length>300||raw.strategy!==raw.strategy.trim()||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(raw.strategy))return null;
 result.responseStyle=raw.responseStyle;
 result.strategy=raw.strategy;
 return result;
}
export function hasPersonalContext(p:AiPersonalProfile){
 return PROFILE_NUMERIC_FIELDS.some(f=>p[f.key]!==null)||p.responseStyle!==null||p.strategy!=="";
}
export type PersonalProfileState={revision:string|null;profile:AiPersonalProfile};
export function parsePersonalProfileState(raw:unknown):PersonalProfileState|null{
 if(!object(raw)||Object.keys(raw).length!==2||!(raw.revision===null||(typeof raw.revision==="string"&&/^[a-f0-9]{64}$/.test(raw.revision))))return null;
 const profile=parsePersonalProfile(raw.profile);
 return profile?{revision:raw.revision,profile}:null;
}
