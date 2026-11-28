import {processPaypalWebhook} from '../../../../../features/billing/paypal-billing';
import {rawBillingBody,billingJson,billingError} from '../../../../../features/billing/http';
export const runtime='nodejs';
export async function POST(request:Request){
 try{return billingJson(await processPaypalWebhook(await rawBillingBody(request),request.headers));}
 catch(error){return billingError(error);}
}
