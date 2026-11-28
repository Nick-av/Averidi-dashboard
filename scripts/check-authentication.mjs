import * as dbModule from '../src/server/db.ts';
import {credentialEmailConfigured} from '../src/server/local-credentials.ts';
const {dashboardDb}=dbModule.default??dbModule;
try{
 const secret=process.env.DASHBOARD_SESSION_SECRET;
 if(!secret||Buffer.byteLength(secret,'utf8')<32)throw new Error('DASHBOARD_SESSION_SECRET must contain at least 32 bytes.');
 await dashboardDb.dashboardUser.count();
 await dashboardDb.dashboardSession.count();
 console.log(JSON.stringify({localAuthentication:true,sessionDatabase:true,emailDeliveryConfigured:credentialEmailConfigured()}));
}finally{await dashboardDb.$disconnect();}
