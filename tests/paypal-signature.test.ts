import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSign,generateKeyPairSync,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyPaypalWebhook} from '../src/features/billing/paypal';
function crc32(value:Buffer){
 let crc=0xffffffff;
 for(const byte of value){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 return (crc^0xffffffff)>>>0;
}
test('PayPal webhook verification signs the original bytes and restricts certificate hosts',async()=>{
 const env={...process.env},originalFetch=globalThis.fetch,temp=await mkdtemp(join(tmpdir(),'paypal-signature-'));
 try{
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const keyPath=join(temp,'private.pem'),certPath=join(temp,'certificate.pem');
  await writeFile(keyPath,privateKey.export({type:'pkcs8',format:'pem'}));
  await promisify(execFile)('openssl',['req','-new','-x509','-key',keyPath,'-out',certPath,'-subj','/CN=PayPal Fixture','-days','1']);
  const certificate=await readFile(certPath,'utf8'),webhookId='WH-FIXTURE-1234567890',transmissionId=randomUUID(),transmissionTime=new Date().toISOString();
  Object.assign(process.env,{DASHBOARD_BILLING_PAYPAL_MODE:'sandbox',DASHBOARD_BILLING_PAYPAL_CLIENT_ID:'fixture-paypal-client-id-123456',DASHBOARD_BILLING_PAYPAL_CLIENT_SECRET:'fixture-paypal-client-secret-123456',DASHBOARD_BILLING_PAYPAL_WEBHOOK_ID:webhookId});
  globalThis.fetch=(async(input:RequestInfo|URL)=>{assert.equal(String(input),'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-FIXTURE');return new Response(certificate,{status:200});}) as typeof fetch;
  const raw=Buffer.from('{"id":"WH-event","event_type":"BILLING.SUBSCRIPTION.ACTIVATED","resource":{"id":"I-ABC123"}}');
  const message=transmissionId+'|'+transmissionTime+'|'+webhookId+'|'+String(crc32(raw));
  const signature=createSign('RSA-SHA256').update(message,'utf8').sign(privateKey).toString('base64');
  const headers=new Headers({'paypal-auth-algo':'SHA256withRSA','paypal-cert-url':'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-FIXTURE','paypal-transmission-id':transmissionId,'paypal-transmission-sig':signature,'paypal-transmission-time':transmissionTime});
  assert.equal((await verifyPaypalWebhook(raw,headers)).mode,'sandbox');
  await assert.rejects(verifyPaypalWebhook(Buffer.concat([raw,Buffer.from(' ')]),headers),/INVALID_BILLING_SIGNATURE/);
  const hostile=new Headers(headers);hostile.set('paypal-cert-url','https://attacker.example/cert.pem');
  await assert.rejects(verifyPaypalWebhook(raw,hostile),/INVALID_BILLING_SIGNATURE/);
 }finally{
  globalThis.fetch=originalFetch;
  for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];
  Object.assign(process.env,env);
  await rm(temp,{recursive:true,force:true});
 }
});
