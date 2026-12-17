export async function assertOkay(response:Response, fallback:string) {
  if(response.ok)return;
  const payload=await response.json().catch(()=>({}));
  throw Error(typeof payload.detail==='string'?payload.detail:fallback);
}
export function downloadBlob(data:Blob,filename:string) {
  const url=URL.createObjectURL(data);
  const a=document.createElement('a');
  a.href=url;a.download=filename;
  document.body.append(a);a.click();a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
}
