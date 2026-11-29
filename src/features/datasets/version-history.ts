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

export function datasetVersionRecordCount(rowCount:number|null,summary:DatasetVersionSummary):string{
 if(rowCount!==null)return rowCount.toLocaleString();
 const submitted=summaryNumber(summary,"inputRows");
 return submitted===null?"Pending":`${submitted.toLocaleString()} submitted · processing`;
}

export function datasetVersionChangeLabel(mode:string,summary:DatasetVersionSummary,version?:number):string{
 const parts:(string|null)[]=[];
 if(mode==="APPEND"){
  const added=summaryNumber(summary,"addedRows"),skipped=summaryNumber(summary,"duplicateRowsSkipped");
  if(added!==null)parts.push(`${added.toLocaleString()} added`);
  if(skipped!==null)parts.push(`${skipped.toLocaleString()} identical duplicates skipped`);
  return parts.join(" · ")||"Records appended";
 }
 if(mode==="SYNCHRONIZE"){
  for(const [key,label] of [["addedRows","added"],["updatedRows","updated"],["removedRows","removed"]] as const){
   const value=summaryNumber(summary,key);if(value!==null)parts.push(`${value.toLocaleString()} ${label}`);
  }
  return parts.join(" · ")||"Snapshot synchronized";
 }
 return version===1?"Initial dataset upload":"Previous records replaced after validation";
}
