export type DatasetVersionSummary=Record<string,unknown>|null|undefined;

function summaryNumber(summary:DatasetVersionSummary,key:string):number|null{
 const value=summary&&summary[key];
 return typeof value==="number"&&Number.isFinite(value)&&value>=0?value:null;
}

export function sanitizeDatasetSourceFileName(name:string):string{
 const basename=name.split(/[\\/]/).pop()?.replace(/[\x00-\x1f\x7f]/g,"").trim().slice(0,255);
 return basename||"Uploaded file";
}

export function datasetVersionSourceLabel(summary:DatasetVersionSummary,format:string):string{
 const name=summary?.sourceFileName;
 if(typeof name==="string"&&name.trim())return name.trim();
 const originalFormat=summary?.sourceFormat;
 return `${typeof originalFormat==="string"?originalFormat:format}`.toUpperCase()+" file";
}

export function datasetVersionStatusLabel(status:string):string{
 return ({READY:"Available",PENDING:"Processing",FAILED:"Failed",CANCELLED:"Cancelled"} as Record<string,string>)[status]??"Status unavailable";
}

export function datasetVersionImportModeLabel(mode:string):string{
 return ({REPLACE:"Replace",APPEND:"Append",SYNCHRONIZE:"Synchronize"} as Record<string,string>)[mode]??"Unknown";
}

export function datasetVersionRecordCount(rowCount:number|null,summary:DatasetVersionSummary,status="PENDING"):string{
 if(rowCount!==null)return rowCount.toLocaleString();
 const submitted=summaryNumber(summary,"inputRows");
 if(submitted===null)return "Pending";
 if(status==="FAILED")return `${submitted.toLocaleString()} submitted · failed`;
 if(status==="CANCELLED")return `${submitted.toLocaleString()} submitted · cancelled`;
 return `${submitted.toLocaleString()} submitted · processing`;
}

export function datasetVersionChangeLabel(mode:string,summary:DatasetVersionSummary,version?:number,status="READY"):string{
 const parts:(string|null)[]=[];
 const notReady=status!=="READY",failed=status==="FAILED"||status==="CANCELLED";
 if(mode==="APPEND"){
  const added=summaryNumber(summary,"addedRows"),skipped=summaryNumber(summary,"duplicateRowsSkipped");
  if(added!==null)parts.push(`${added.toLocaleString()} ${notReady?"to add":"added"}`);
  if(skipped!==null)parts.push(`${skipped.toLocaleString()} identical duplicates ${notReady?"would be skipped":"skipped"}`);
  const detail=parts.join(" · ")||"Records appended";
  return failed?`Not applied: ${detail}`:detail;
 }
 if(mode==="SYNCHRONIZE"){
  for(const [key,label,pendingLabel] of [["addedRows","added","to add"],["updatedRows","updated","to update"],["removedRows","removed","to remove"]] as const){
   const value=summaryNumber(summary,key);if(value!==null)parts.push(`${value.toLocaleString()} ${notReady?pendingLabel:label}`);
  }
  const detail=parts.join(" · ")||"Snapshot synchronized";
  return failed?`Not applied: ${detail}`:detail;
 }
 if(version===1)return status==="READY"?"Initial dataset upload":failed?"Initial upload not activated":"Initial upload processing";
 return status==="READY"?"Previous records replaced after validation":failed?"Replacement not activated":"Will replace after validation";
}
