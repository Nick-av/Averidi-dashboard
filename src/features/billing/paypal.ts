import {createVerify} from 'node:crypto';
import {z} from 'zod';

export type PayPalTransport=(method:'GET'|'POST',path:string,body?:Record<string,unknown>,requestId?:string)=>Promise<unknown>;
const credentials=z.object({access_token:z.string().min(20).max(4096),token_type:z.literal('Bearer'),expires_in:z.number().int().positive()});
export function paypalConfig(env:NodeJS.ProcessEnv=process.env){
 const mode=env.DASHBOARD_BILLING_PAYPAL_MODE??'';
 const clientId=env.DASHBOARD_BILLING_PAYPAL_CLIENT_ID??'';
 const clientSecret=env.DASHBOARD_BILLING_PAYPAL_CLIENT_SECRET??'';
 const webhookId=env.DASHBOARD_BILLING_PAYPAL_WEBHOOK_ID??'';
 if(!['sandbox','live'].includes(mode)||clientId.length<10||clientId.length>256||clientSecret.length<16||clientSecret.length>256||!/^([A-Z0-9-]{8,128})$/.test(webhookId))throw Error('BILLING_PAYPAL_NOT_CONFIGURED');
 return {mode,clientId,clientSecret,webhookId,live:mode==='live',base:mode==='live'?'https://api-m.paypal.com':'https://api-m.sandbox.paypal.com'};
}
async function readJson(response:Response){
 if(response.status===204)return {};
 if(!response.ok)throw Error('BILLING_PROVIDER_UNAVAILABLE');
 const reader=response.body?.getReader();if(!reader)throw Error('BILLING_PROVIDER_UNAVAILABLE');
 const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>1024*1024){await reader.cancel();throw Error('BILLING_PROVIDER_UNAVAILABLE');}chunks.push(part.value);}}finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;}catch{throw Error('BILLING_PROVIDER_UNAVAILABLE');}
}
async function accessToken(config:ReturnType<typeof paypalConfig>){
 let response:Response;
 try{response=await fetch(config.base+'/v1/oauth2/token',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(config.clientId+':'+config.clientSecret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:'grant_type=client_credentials',redirect:'error',signal:AbortSignal.timeout(5000),cache:'no-store'});}catch{throw Error('BILLING_PROVIDER_UNAVAILABLE');}
 const token=credentials.safeParse(await readJson(response));if(!token.success)throw Error('BILLING_PROVIDER_UNAVAILABLE');return token.data.access_token;
}
const subId='I-[A-Z0-9]+';
const planId='P-[A-Z0-9]{24}';
export const paypalSubscriptionSchema=z.object({
 id:z.string().regex(new RegExp('^'+subId+'$')),
 status:z.enum(['APPROVAL_PENDING','APPROVED','ACTIVE','SUSPENDED','CANCELLED','EXPIRED']),
 plan_id:z.string().regex(new RegExp('^'+planId+'$')),
 custom_id:z.string().max(127).nullable().optional(),
 subscriber:z.object({payer_id:z.string().regex(/^[2-9A-HJ-NP-Z]{13}$/).optional(),email_address:z.string().email().optional()}).nullable().optional(),
 billing_info:z.object({next_billing_time:z.string().datetime({offset:true}).optional(),last_payment:z.object({amount:z.object({currency_code:z.string().length(3),value:z.string().regex(/^\d+(?:\.\d{1,3})?$/)}),time:z.string().datetime({offset:true}).optional()}).optional()}).nullable().optional(),
 create_time:z.string().datetime({offset:true}).optional(),
 links:z.array(z.object({href:z.string().url(),rel:z.string(),method:z.string().optional()})).optional(),
}).passthrough();
export const paypalPlanSchema=z.object({
 id:z.string().regex(new RegExp('^'+planId+'$')),status:z.enum(['CREATED','INACTIVE','ACTIVE']),
 billing_cycles:z.array(z.object({
  frequency:z.object({interval_unit:z.enum(['DAY','WEEK','MONTH','YEAR']),interval_count:z.number().int().positive()}),
  tenure_type:z.enum(['TRIAL','REGULAR']),sequence:z.number().int().positive(),total_cycles:z.number().int().nonnegative().optional(),
  pricing_scheme:z.object({fixed_price:z.object({currency_code:z.string().length(3),value:z.string().regex(/^\d+(?:\.\d{1,3})?$/)})}).optional(),
 })).min(1).max(12),
});
export const paypalCreateSchema=z.object({
 id:z.string().regex(new RegExp('^'+subId+'$')),status:z.enum(['APPROVAL_PENDING','APPROVED','ACTIVE']),
 plan_id:z.string().regex(new RegExp('^'+planId+'$')),custom_id:z.string(),
 links:z.array(z.object({href:z.string().url(),rel:z.string()})).min(1),
});
function allowed(method:string,path:string){
 if(method==='GET')return new RegExp('^/v1/billing/(?:subscriptions/'+subId+'|plans/'+planId+')$').test(path);
 if(method==='POST')return path==='/v1/billing/subscriptions'||new RegExp('^/v1/billing/subscriptions/'+subId+'/cancel$').test(path);
 return false;
}
export const paypalTransport:PayPalTransport=async(method,path,body,requestId)=>{
 const config=paypalConfig();if(!allowed(method,path)||method==='POST'&&!body)throw Error('INVALID_BILLING_RESOURCE');
 const token=await accessToken(config);
 let response:Response;
 try{response=await fetch(config.base+path,{method,headers:{Authorization:'Bearer '+token,Accept:'application/json',...(method==='POST'?{'Content-Type':'application/json','Prefer':'return=representation',...(requestId?{'PayPal-Request-Id':requestId}:{})}:{})},...(method==='POST'?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(8000),cache:'no-store'});}catch{throw Error('BILLING_PROVIDER_UNAVAILABLE');}
 return readJson(response);
};
function crc32(value:Buffer){
 let crc=0xffffffff;
 for(const byte of value){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 return (crc^0xffffffff)>>>0;
}
export async function verifyPaypalWebhook(raw:Buffer,headers:Headers){
 const config=paypalConfig();
 const authAlgo=headers.get('paypal-auth-algo')??'',certUrl=headers.get('paypal-cert-url')??'',transmissionId=headers.get('paypal-transmission-id')??'',transmissionSig=headers.get('paypal-transmission-sig')??'',transmissionTime=headers.get('paypal-transmission-time')??'';
 if(!/^SHA256withRSA$/.test(authAlgo)||!/^[A-Za-z0-9-]{8,128}$/.test(transmissionId)||! /^[A-Za-z0-9+/]{80,4096}={0,2}$/.test(transmissionSig)||!/^\d{4}-\d\d-\d\dT/.test(transmissionTime))throw Error('INVALID_BILLING_SIGNATURE');
 let certificateUrl:URL;try{certificateUrl=new URL(certUrl);}catch{throw Error('INVALID_BILLING_SIGNATURE');}
 const expectedHosts=config.live?['api.paypal.com','api-m.paypal.com']:['api.sandbox.paypal.com','api-m.sandbox.paypal.com'];
 if(certificateUrl.protocol!=='https:'||!expectedHosts.includes(certificateUrl.hostname)||certificateUrl.port||certificateUrl.username||certificateUrl.password||certificateUrl.search||certificateUrl.hash||!/^\/v1\/notifications\/certs\/[A-Za-z0-9-]+$/.test(certificateUrl.pathname))throw Error('INVALID_BILLING_SIGNATURE');
 let response:Response;try{response=await fetch(certificateUrl.toString(),{redirect:'error',signal:AbortSignal.timeout(5000),cache:'no-store'});}catch{throw Error('INVALID_BILLING_SIGNATURE');}
 if(!response.ok)throw Error('INVALID_BILLING_SIGNATURE');
 const reader=response.body?.getReader();if(!reader)throw Error('INVALID_BILLING_SIGNATURE');const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>65536){await reader.cancel();throw Error('INVALID_BILLING_SIGNATURE');}chunks.push(part.value);}}finally{reader.releaseLock();}
 const certificate=Buffer.concat(chunks).toString('utf8');if(!certificate.includes('-----BEGIN CERTIFICATE-----'))throw Error('INVALID_BILLING_SIGNATURE');
 const message=transmissionId+'|'+transmissionTime+'|'+config.webhookId+'|'+String(crc32(raw));
 let valid=false;try{valid=createVerify('RSA-SHA256').update(message,'utf8').verify(certificate,Buffer.from(transmissionSig,'base64'));}catch{valid=false;}
 if(!valid)throw Error('INVALID_BILLING_SIGNATURE');
 return config;
}
export function paypalApprovalUrl(value:string,live:boolean){
 let url:URL;try{url=new URL(value);}catch{throw Error('INVALID_BILLING_SNAPSHOT');}
 const hosts=live?['www.paypal.com','paypal.com']:['www.sandbox.paypal.com','sandbox.paypal.com'];
 if(url.protocol!=='https:'||!hosts.includes(url.hostname)||url.port||url.username||url.password)throw Error('INVALID_BILLING_SNAPSHOT');
 return url.toString();
}
