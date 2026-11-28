export function orderAutoMetrics<T extends {key:string}>(metrics:readonly T[],order?:readonly string[]):T[]{
 const rank=new Map((order??[]).map((key,index)=>[key,index]));
 return [...metrics].sort((a,b)=>(rank.get(a.key)??Number.MAX_SAFE_INTEGER)-(rank.get(b.key)??Number.MAX_SAFE_INTEGER));
}
