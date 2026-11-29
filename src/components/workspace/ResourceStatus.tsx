'use client';
export default function ResourceStatus({loading,error,errorStatus=0,reload}:{loading:boolean;error:string;errorStatus?:number;reload:()=>void}){
 return <>{loading?<p role="status">Loading…</p>:null}{error?<div role="alert"><p>{error}</p>{errorStatus===401?<a href="/dashboard/app/login">Sign in</a>:null}{' '}<button type="button" onClick={reload}>Try again</button>{errorStatus>=500?<p>Still having trouble? <a href="mailto:support@averidi.com">Contact Averidi Support</a>.</p>:null}</div>:null}</>;
}
