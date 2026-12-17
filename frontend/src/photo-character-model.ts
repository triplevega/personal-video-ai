import { viewKeys, views } from './design-project';
import type { Input, Mood, Result, Slot, View } from './design-project';
import type { Reference } from './lora-project';

export type PhotoInput = Input & {id:string};
export type PhotoCharacterDraft = {
  id:string; source?:PhotoInput; support:[PhotoInput|null,PhotoInput|null]; name:string; notes:string;
  views:Partial<Record<View,Slot>>; checked:string[];
};
export const newPhotoCharacter=():PhotoCharacterDraft=>({id:crypto.randomUUID(),support:[null,null],name:'',notes:'',views:{},checked:[]});

export async function photoInput(input:Input):Promise<PhotoInput>{
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',await input.png.arrayBuffer()));
  return {...input,id:'photo-'+Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')};
}
const light:Record<Mood,string>={neutral:'soft studio light',window:'diffuse window light',office:'cool overhead light'};
export function photoReferences(d:PhotoCharacterDraft) {
  const items:{image:PhotoInput|Result;label:string;key:string;caption:string}[]=[];
  if(d.source)items.push({image:d.source,label:'Photo principale',key:'reference',caption:'photograph of the character'});
  d.support.forEach((image,i)=>{if(image)items.push({image,label:'Photo complémentaire '+(i+1),key:'reference-'+(i+1),caption:'reference photograph of the same character'});});
  for(const key of viewKeys){
    const image=d.views[key]?.kept;
    if(image)items.push({image,label:views[key].label,key,caption:'photograph of the character, '+views[key].caption+', '+light[image.mood]});
  }
  return items;
}
export function selectedPhotos(d:PhotoCharacterDraft,existing:Set<string>):Reference[]{
  return photoReferences(d).filter(({image})=>d.checked.includes(image.id)&&!existing.has(image.id))
    .map(({image,key,caption})=>({id:image.id,caption,
      file:new File([image.png],`personnage-${key}-${image.id.replace(/^photo-/,'').slice(0,12)}.png`,{type:'image/png'}),
    }));
}
