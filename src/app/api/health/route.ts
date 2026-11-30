import {NextResponse} from "next/server";

export const dynamic="force-dynamic";

/** Liveness only: dependency failures belong to /api/health/ready. */
export function GET(){
 return NextResponse.json({product:"averidi-dashboard",status:"ok",live:true},{headers:{"Cache-Control":"no-store"}});
}
