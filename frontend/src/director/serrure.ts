import {makeFilm,makeShot,uid} from './project';
import type {Asset,Film,Shot} from './project';
export const serrureTemplate='la-serrure-v1';
const base='/projets/la-serrure/';
const beats=[
  {file:'1.png', title:'Le seuil de pierre', duration:5, lens:35, seed:'24004', sound:'Vent sourd, très lointain.', action:'Deux hautes façades sculptées en pierre encadrent un passage étroit. Caméra fixe, reliefs et architecture stables. Une ombre de nuage glisse sur les façades.'},
  {file:'2.jpg', title:'La cité sous verre', duration:5, lens:35, seed:'24001', sound:'Le vent tombe ; un tintement résonne sous la passerelle.', action:'Rue déserte, pierre nervurée et verre patiné. Les marches et la passerelle restent rigides et conservent leurs proportions. Une brume fine traverse doucement l’arrière-plan.'},
  {file:'3.jpg', title:'Le fossile respire', duration:6, lens:50, seed:'24002', sound:'Une inspiration commence avant que le fossile ne bouge.', action:'La vitrine et ses reflets restent stables. Derrière le verre, le spécimen strié semble pétrifié. Un seul repli central se soulève imperceptiblement puis retombe.'},
  {file:'4.jpg', title:'La serrure du colosse', duration:4, lens:50, seed:'24003', sound:'Le même souffle revient, mêlé à la pluie.', action:'Le colosse reste immobile sous la pluie. Sa silhouette et ses reliefs ne changent pas. Un reflet ambré s’allume sur le bord de la serrure sans ouvrir l’orifice.'},
  {file:'', title:'Coupe au noir', duration:2, lens:50, seed:'', sound:'Couper le souffle net ; garder une seconde de silence.', action:'Noir. Ne pas montrer ce qui se trouve derrière la serrure.'}
] as const;
export async function makeSerrure():Promise<Film>{
  const assets=await Promise.all(beats.slice(0,4).map(async(b):Promise<Asset>=>{
    const response=await fetch(base+b.file);
    if(!response.ok)throw Error('Les concepts privés de La Serrure ne sont pas présents dans ce kit.');
    const blob=await response.blob();
    if(!['image/png','image/jpeg'].includes(blob.type)||!blob.size||blob.size>10_000_000)throw Error('Une image de référence est illisible.');
    return {id:uid(),kind:'Image',name:b.title,notes:'Concept original de Vincent Vega',image:new File([blob],b.file,{type:blob.type})};
  }));
  const film=makeFilm('La Serrure');
  film.template=serrureTemplate;film.assets=assets;
  film.palette='Couleurs naturelles';
  film.style='Horreur photoréaliste. Pierre nervurée, verre froid, gris bleutés, humidité. Ambre réservé à la serrure.';
  film.scenes[0].title='Ce qui respire';
  film.scenes[0].intent='Passer de l’immobilité minérale à un signe de vie à peine perceptible. Ne rien montrer derrière la serrure.';
  film.scenes[0].shots=beats.map((b,i):Shot=>({...makeShot(b.title),engine:'kandinsky',kandinskyVariant:'distill',kandinskySeed:b.seed,start:assets[i]?.id,
    action:b.action,framing:i===2?'Plan rapproché':'Plan d’ensemble',lens:b.lens,light:'Ciel couvert',animaticSlot:i+1,holdSeconds:b.duration,soundCue:b.sound,blackFrame:i===4}));
  return film;
}
