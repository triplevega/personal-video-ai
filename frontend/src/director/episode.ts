import {makeFilm,makeShot,uid} from './project';
import type {Asset,Film,Shot} from './project';
import blueprint from './episode-blueprint.json';

export const episodeTemplate='premiere-respiration-v1';
export const episodeTitle='La première respiration';
const assetsToLoad=[
  ['vitrine','3.jpg','Vitrine de La Serrure'],
  ['colosse','4.jpg','Colosse de La Serrure'],
] as const;

export async function makeEpisode():Promise<Film>{
  const loaded=await Promise.all(assetsToLoad.map(async ([key,name,label])=>{
    try {
      const response=await fetch('/projets/la-serrure/'+name);
      if(!response.ok)return undefined;
      const data=await response.blob();
      if(data.type!=='image/jpeg'||!data.size||data.size>10_000_000)return undefined;
      const asset:Asset={id:uid(),kind:'Image',name:label,notes:'Concept original de Vincent Vega',image:new File([data],name,{type:data.type})};
      return {key,asset};
    }catch{return undefined;}
  }));
  const assets=loaded.filter(item=>item!==undefined);
  const film=makeFilm(episodeTitle);
  film.template=episodeTemplate;
  film.palette='Couleurs naturelles';
  film.style='Horreur de science-fiction photoréaliste. Pierre nervurée et verre froid. Un seul savant adulte fictif, cheveux gris, lunettes fines et manteau sombre. Réserver l’ambre au verrou.';
  film.assets=assets.map(a=>a.asset);
  film.scenes=blueprint.map((s,i)=>({
    id:uid(),title:s.title,intent:s.intent,shots:s.shots.map((p,j):Shot=>({
      ...makeShot(p.title),action:p.action,holdSeconds:p.seconds,soundCue:p.sound,keyCue:p.keyCue,
      framing:p.framing,lens:p.lens,move:p.move,light:'Ciel couvert',
      engine:'kandinsky',kandinskyVariant:'distill',kandinskySeed:String(24101+i*3+j),
      start:assets.find(a=>a.key===p.ref)?.asset.id,blackFrame:!p.keyCue,
    }))
  }));
  return film;
}
