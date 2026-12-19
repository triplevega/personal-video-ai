import { angleCaption, photoSeries } from './casting-profile';
import type { Reference } from './lora-project';

export const MAX_CAPTION_LENGTH=700;
const MAX_TEXT_BYTES=16_384;
const MAX_TEXT_FILES=80;
type CaptionImage=Pick<Reference,'id'|'caption'|'file'>;

export function completeCastingCaptions(refs:Reference[], castCode?:string) {
  if(!castCode) return refs;
  let changed=false;
  const result=refs.map(ref=>{
    if(ref.caption.trim() || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(ref.id)) return ref;
    const angle=photoSeries.find(view=>ref.file.name===`${castCode}-${view}-${ref.id.slice(0,8)}.png`);
    if(!angle) return ref;
    changed=true;
    return {...ref,caption:angleCaption(angle),captionSource:'casting' as const};
  });
  return changed?result:refs;
}

const stem=(filename:string)=>filename.replace(/\.[^.]*$/,'').normalize('NFC').toLowerCase();
function addTo<K,V>(index:Map<K,V[]>, key:K, value:V) {
  const values=index.get(key);
  if(values) values.push(value);
  else index.set(key,[value]);
}
export function normalizeCaption(input:string) {
  return input.replace(/\s+/gu,' ').trim();
}

export async function readCaptionFiles(refs:CaptionImage[], files:File[]) {
  const images=new Map<string,CaptionImage[]>();
  const texts=new Map<string,File[]>();
  for(const image of refs) addTo(images,stem(image.file.name),image);
  const patches=new Map<string,string>();
  let ignored=Math.max(0,files.length-MAX_TEXT_FILES);
  for(const file of files.slice(0,MAX_TEXT_FILES)) {
    if(!/\.txt$/i.test(file.name)) {ignored++;continue;}
    addTo(texts,stem(file.name),file);
  }
  for(const [key,candidates] of texts) {
    const matches=images.get(key);
    if(candidates.length!==1 || matches?.length!==1 || matches[0].caption.trim()) {
      ignored+=candidates.length;continue;
    }
    const [file]=candidates;
    if(file.size===0 || file.size>MAX_TEXT_BYTES) {ignored++;continue;}
    try {
      const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      const value=normalizeCaption(raw);
      if(!value || value.length>MAX_CAPTION_LENGTH || /[\u0000-\u001f\u007f]/u.test(value)) {ignored++;continue;}
      patches.set(matches[0].id,value);
    } catch {ignored++;}
  }
  return {patches,ignored};
}
