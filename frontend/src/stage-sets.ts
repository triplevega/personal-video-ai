import { defaultLighting, newObject } from './stage-model';
import type { Kind, Lighting, Material, Prop } from './stage-model';

type Part = [kind: Exclude<Kind,'actor'>, name:string, x:number, z:number, angle:number, width:number, height:number, depth:number, material:Material];
type SetPlan = {label:string;description:string;floor:Material;parts:Part[]};
export const architecture = {
  empty:{label:'Terrain dégagé',description:'Sol vide pour construire toi-même autour des personnages.',floor:'concrete',parts:[]},
  office:{label:'Bureau vitré',description:'Fenêtres, bureau en bois et passage latéral.',floor:'oak',parts:[
    ['window','Baie du fond',-.3,-3.15,0,5.1,2.9,.26,'plaster'],
    ['door','Entrée latérale',2.55,-1.7,-90,3.2,2.9,.22,'concrete'],
    ['wall','Retour gauche',-3,-1.3,90,3.9,2.9,.21,'plaster'],
    ['table','Bureau en bois',1.22,-.92,-12,1.8,.85,.82,'oak'],
    ['box','Caisson d’archives',-2,-2.36,0,.8,1.2,.53,'slate'],
  ]},
  corridor:{label:'Couloir technique',description:'Passages en série, murs en acier et sol carrelé.',floor:'tile',parts:[
    ['wall','Paroi gauche',-2.45,.1,90,7.4,2.9,.22,'steel'],
    ['wall','Paroi droite',2.45,.1,90,7.4,2.9,.22,'steel'],
    ['door','Passage extérieur',0,-2.55,0,4.7,2.87,.28,'slate'],
    ['door','Passage intérieur',0,-4.75,0,4.7,2.8,.25,'steel'],
    ['wall','Fond technique',0,-6.05,0,4.85,2.8,.23,'concrete'],
  ]},
  hall:{label:'Hall brutaliste',description:'Piliers massifs, grande ouverture et béton apparent.',floor:'concrete',parts:[
    ['door','Ouverture centrale',0,-4.4,0,6.6,4.4,.48,'concrete'],
    ['column','Pilier gauche',-1.65,-1.1,0,.64,4.35,.76,'concrete'],
    ['column','Pilier droit',2.05,-1.1,0,.76,4.35,.76,'concrete'],
    ['wall','Mur latéral',-3.85,-1.05,90,6.2,4.4,.4,'concrete'],
    ['box','Banc',1.23,-2.45,0,1.83,.4,.58,'slate'],
  ]},
} satisfies Record<string,SetPlan>;
export type Architecture = keyof typeof architecture;
export function buildSet(set:Architecture):{floor:Material;objects:Prop[]} {
  const picked=architecture[set];
  return {floor:picked.floor,objects:picked.parts.map(([kind,name,x,z,angle,width,height,depth,material],i)=>({
    ...newObject(kind,i),name,x,z,angle,width,height,depth,material,
  }))};
}
const light = (preset:Partial<Lighting>):Lighting=>({...defaultLighting(),...preset});
export const lightingPresets = {
  neutral:{label:'Studio neutre',description:'Lumière douce et lisible pour vérifier les volumes.',create:()=>defaultLighting()},
  window:{label:'Fenêtre ambrée',description:'Source latérale chaude et ombres plus froides.',create:()=>light({key:{x:-3.6,y:3.5,z:-.8},color:'#ffd199',fillColor:'#8ba1bd',strength:1.8,fill:.57,fog:.12})},
  neon:{label:'Bureau froid',description:'Lumière haute cyan et remplissage bleu-gris.',create:()=>light({key:{x:.5,y:4.15,z:1.65},color:'#99efff',fillColor:'#8fb5ce',strength:1.85,fill:.46,fog:.17})},
  red:{label:'Alerte rouge',description:'Source rouge latérale, reste du décor dans la pénombre.',create:()=>light({key:{x:-3,y:2.75,z:1.1},color:'#ff5149',fillColor:'#8790b2',strength:2.1,fill:.3,fog:.23})},
} as const;
