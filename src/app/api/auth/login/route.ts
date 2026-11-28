import {NextResponse} from "next/server";
// Preserve the existing public endpoint as a friendly entry point to Averidi's local login page.
export async function GET(request:Request){
 const url=new URL("/dashboard/app/login",request.url);
 return NextResponse.redirect(url,{status:303,headers:{"Cache-Control":"no-store"}});
}
