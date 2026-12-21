import {duplicateShot,exampleShot,newObject} from './stage-model';
import type {Kind,Material,Prop,Shot} from './stage-model';

type Part=[kind:Kind,name:string,x:number,z:number,angle:number,width:number,height:number,depth:number,material:Material,elevation?:number];
const layout:Part[]=[
  ['table','Table centrale en inox',.00,.18,-11,3.2,.96,1.42,'plaster'],
  ['specimen','Silhouette couchée',.05,.17,-11,2.18,.66,1.03,'oak',.96],
  ['window','Verrière gauche',-1.42,-2.62,0,2.84,2.91,.16,'plaster'],
  ['window','Verrière droite',1.42,-2.62,0,2.84,2.91,.16,'plaster'],
  ['wall','Mur latéral gauche',-2.85,.40,90,6.1,2.9,.18,'plaster'],
  ['wall','Mur latéral droit',2.85,.40,90,6.1,2.9,.18,'plaster'],
  ['box','Paillasse gauche',-2.20,-.26,90,4.52,.88,1.02,'plaster'],
  ['box','Paillasse droite',2.22,-.22,90,4.40,.89,1.02,'plaster'],
  ['box','Plafond',0,-.64,0,5.69,.30,4,'plaster',2.89],
  ['box','Panneau lumineux arrière',-.25,-1.98,0,1.22,.30,.55,'plaster',2.86],
  ['box','Panneau lumineux avant',.19,-.12,0,1.28,.30,.58,'plaster',2.85],
  ['box','Appareil bas · gauche',-2.14,1.22,14,.62,.40,.48,'steel',.88],
  ['box','Appareil · arrière gauche',-2.08,-1.68,0,.49,.42,.55,'steel',.88],
  ['column','Pot bas · gauche',-1.96,.28,0,.25,.30,.24,'slate',.88],
  ['column','Pied de microscope · gauche',-1.96,-1.25,0,.20,.57,.27,'steel',.88],
  ['box','Tête microscope · gauche',-1.85,-1.23,-21,.43,.30,.24,'slate',1.35],
  ['column','Pied microscope · droite',1.96,-.99,0,.20,.56,.26,'steel',.89],
  ['box','Tête microscope · droite',1.88,-1.01,18,.59,.30,.25,'slate',1.37],
  ['column','Flacon · droite',1.88,.18,0,.20,.31,.16,'tile',.89],
  ['box','Moniteur · droite',2.33,-1.93,19,.59,.49,.12,'slate',1.01],
  ['box','Tiroir avancé · droite',2.16,1.05,90,.32,.30,.40,'steel',.50],
  ['box','Châssis de verrière central',0,-2.51,0,.20,2.84,.20,'steel'],
  ['column','Pied de verrerie',-1.95,-.65,0,.21,.76,.20,'steel',.88],
  ['column','Verrerie basse',-2.37,-.31,0,.23,.38,.20,'tile',.88],
  ['box','Boîtier sur la paillasse droite',2.31,.61,-12,.26,.30,.26,'steel',.89],
];

export function laboratoryShots():[Shot,Shot] {
  const opening=exampleShot('Laboratoire · départ');
  opening.floor='tile';
  opening.objects=layout.map(([kind,name,x,z,angle,width,height,depth,material,elevation=0],index):Prop=>({
    ...newObject(kind,index),kind,name,x,z,angle,width,height,depth,material,elevation,
  }));
  opening.camera={position:{x:-.64,y:1.75,z:4.15},target:{x:.08,y:1.34,z:-.50},fov:42};
  opening.lighting={key:{x:-.8,y:2.79,z:1.15},color:'#fafaff',fillColor:'#d1e4eb',strength:1.45,fill:.79,fog:.015};
  const ending=duplicateShot(opening,'Laboratoire · arrivée près de l’œil');
  ending.camera={position:{x:-1.42,y:1.48,z:2.62},target:{x:-.83,y:1.12,z:.26},fov:35};
  return [opening,ending];
}
