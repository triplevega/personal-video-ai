import {groovePreset,type Groove,type GrooveVoice} from './groove-model';
import {timbreDefaults,normalizeTimbre,type TimbreMode} from './dnb-model';

/** 50 original, explicitly authored rhythms and bass motifs. No sampled or transcribed music. */
export const dnbFamilies=['Techstep sombre','Atmosphérique','Rollers','Industriel','Mélodique nocturne'] as const;
export type Family=typeof dnbFamilies[number];
type Row=[title:string,bpm:number,key:number,bass:string,drums:string,shape:number,energy:number];
const rows:readonly (readonly Row[])[]=[
 // Dry two-step rhythms and dissonant moving Reese lines.
 [
 ['Chambre froide',172,0,'0..0 ..3. 0.6. ..3.','K... S.K. ..K. S.H.',0,3],
 ['Zone de quarantaine',174,2,'0.0. ..6. 0..3 .0..','K.H. S... .KK. S..H',1,4],
 ['Signal fantôme',170,5,'0... .3.0 ..7. 6...','K... S.H. .K.. S.K.',2,2],
 ['Sous tension',176,0,'00.. 3.0. .6.. 0.5.','K..K S... ..K. S..H',3,4],
 ['Ligne interdite',171,3,'0... 6..6 3.0. ..0.','K.H. S.K. .H.K S...',4,3],
 ['Faille magnétique',173,7,'0..3 .0.. 5.6. .3..','K... S..K .K.H S.H.',5,2],
 ['Le seuil noir',168,0,'0... ..5. 0... .3.6','K... S... K..H S..K',6,1],
 ['Radar brisé',177,2,'0.3. 0..6 0.0. 3...','K..H S.K. K... S.H.',7,4],
 ['Chute orbitale',169,5,'0... .7.. 6.3. 0...','K.H. S... ..K. S.K.',8,2],
 ['Ville souterraine',172,10,'0..0 3... .0.6 ..5.','K... S... .K.K S.H.',9,3],
 ],
 // Spacious pads, fluid breaks and a warm sub.
 [
 ['Pluie sur la verrière',166,0,'0... 0... 3..5 3...','K.H. S... ..K. S..H',0,1],
 ['Horizon suspendu',164,5,'0... ..7. 5... .3..','K... S.H. .K.. S.H.',1,0],
 ['Au-delà du brouillard',168,2,'0... .3.. 5... ..7.','K.H. S... .K.H S...',2,1],
 ['Lumière à contretemps',170,7,'0..0 .5.. 3... ..7.','K... S.K. .H.. S.H.',3,2],
 ['Architecture du rêve',162,3,'0... ...3 5... ..3.','K... S... ..K. S..H',4,0],
 ['Ciel sans étoiles',165,9,'0... .7.. 8... .5..','K.H. S... K... S.H.',5,1],
 ['Le vide lumineux',167,0,'0... ..2. 3... ..5.','K... S.K. ..H. S...',6,0],
 ['Mémoire liquide',169,5,'0.0. ..3. 5... ..7.','K.H. S.H. .K.. S.H.',7,2],
 ['Station abandonnée',164,2,'0... 5... 3... .7..','K... S... .K.H S..H',8,1],
 ['Lignes de fuite',171,7,'0..3 .0.. 7... ..5.','K.H. S..K ..K. S.H.',9,2],
 ],
 // Propulsive syncopation, short bass gates and rolling hats.
 [
 ['Nuit sur le périphérique',174,0,'0.0. .3.0 0..5 .3..','K.H. S.K. .HK. S..H',0,3],
 ['Ascenseur orbital',176,5,'0..0 .0.3 0.5. .0..','K..K S.H. .K.H S.H.',1,4],
 ['Vitesse terminale',178,2,'00.3 .0.. 5..0 .3.0','K.H. S.K. K.H. S.K.',2,4],
 ['Contre-courant',172,7,'0..3 ..0. .5.7 0...','K... S.H. K.K. S.H.',3,2],
 ['Tunnel sous pression',175,3,'0.0. 3..0 6.0. ..3.','K.H. S..K .K.. S..H',4,3],
 ['Sillage électrique',173,10,'0... .0.3 0.5. .7.0','K.H. S.K. ..K. S.H.',5,2],
 ['Route fantôme',170,5,'0.3. .0.. 0..7 .5..','K... S.H. .K.K S.H.',6,2],
 ['Double impulsion',177,0,'00.. ..3. 00.. .6.3','KK.. S.H. K.H. S.K.',7,4],
 ['Débordement',175,2,'0..5 3.0. ..0. 7.3.','K.H. S.K. .KK. S.H.',8,3],
 ['Moteur silencieux',172,7,'0... .3.0 5... .0.3','K.H. S... K.H. S.K.',9,2],
 ],
 // Metal and machine noise with punchy, layered synthetic drums.
 [
 ['Fonderie',174,2,'0..6 .0.. 3.6. .0..','K..K S... ..K. S.K.',0,4],
 ['Usine en sommeil',166,0,'0... 6... 5... ..0.','K... .... S.K. ..H.',1,2],
 ['Cœur hydraulique',172,5,'0.0. .6.0 3.0. .5..','K.H. S.K. .K.H S..K',2,3],
 ['Impact de titane',178,7,'00.. 6.3. ..0. 0.6.','KK.. S.K. ..K. S.H.',3,4],
 ['Transmission inconnue',169,3,'0... ..1. 0.6. 3...','K... S.H. .K.. S.K.',4,2],
 ['Puits de résonance',171,0,'0... .6.. 3... .5.0','K.H. S... K..K S.H.',5,3],
 ['Sphère de confinement',176,10,'0.6. 0... .3.6 ..0.','K..H S.K. .K.H S...',6,4],
 ['Protocole rouge',173,2,'0..0 1.0. 6... .3..','K... S.K. KK.. S.H.',7,3],
 ['Machines de verre',168,5,'0... 3.6. ..0. 5...','K.H. S... ..K. S.H.',8,2],
 ['Réacteur enfoui',175,7,'0.0. ..6. 0..3 .6.0','K.H. S..K K.H. S.K.',9,4],
 ],
 // Minor and suspended harmonies above a driving beat, original melodies.
 [
 ['Dernier train',166,0,'0... 3... 5..7 3...','K.H. S... .K.. S.H.',0,1],
 ['Néons sous la pluie',170,5,'0..3 5... 7..5 3...','K... S.K. .H.K S.H.',1,2],
 ['Les lumières du port',168,2,'0... 7... 8... 5.3.','K.H. S.H. .K.. S...',2,1],
 ['Retour à l’aube',164,7,'0... 5... 3... 7...','K... S... K.H. S..H',3,0],
 ['Mélodie de béton',172,3,'0.0. 3..5 7... .5..','K.H. S.K. ..K. S.H.',4,2],
 ['Traversée nocturne',169,9,'0... .7.. 5..3 0...','K... S.H. .K.H S...',5,1],
 ['Une ville en mémoire',167,0,'0... 3..5 7... ..3.','K.H. S... ..K. S.K.',6,0],
 ['Sous les étoiles froides',171,5,'0..3 .5.. 7..8 .5..','K... S.K. K.H. S.H.',7,2],
 ['Le dernier message',165,2,'0... 5... 8..7 3...','K.H. S... .K.. S..H',8,1],
 ['L’Intervalle nocturne',168,7,'0... .3.. 5..7 0...','K... S.H. .K.H S.H.',9,1],
 ]
];
export type DnbTemplate={id:string;name:string;family:Family;bpm:number;key:number;bass:string;drums:string;shape:number;energy:number;familyIndex:number};
export const dnbTemplates:readonly DnbTemplate[]=rows.flatMap((group,familyIndex)=>group.map((r,j)=>{
 const [name,bpm,key,bass,drums,shape,energy]=r;return {id:'dnb-'+String(familyIndex*10+j+1).padStart(2,'0'),name,family:dnbFamilies[familyIndex],bpm,key,bass,drums,shape,energy,familyIndex};
}));
const chords=['0.......3.......','0.......7.......','0.......5.......','0...3...5...3...','0.......8.......','0...5...7...3...','0.......6.......','0...3...7...5...','0.......2.......','0...7...5...3...'];
const melodies=['...7.......6...3','..7..3.....5....','....2..7...a...5','...3..6....7.5..','..5....7..3....a','...a..7....3..5.','..2....5...7..3.','...7..a....5..3.','....6...2..7...3','..3..7.....5..a.'];
const drumNotes:Record<string,number>={K:0,S:1,H:2};
const parse=(pattern:string,key=0,drums=false)=>{
 const raw=pattern.replace(/\s/g,'');
 if(raw.length!==16||!(drums?/^[KSH.]+$/:/^[0-9ab.]+$/).test(raw))throw Error('Motif interne incorrect : '+pattern);
 return [...raw].map(c=>c==='.'?-1:drums?(drumNotes[c]??-1):(parseInt(c,12)+key)%12);
};
/** Full editable state (new arrays + settings), not a copy of a rendered loop. */
export function templateGroove(id:string):Groove{
 const p=dnbTemplates.find(x=>x.id===id);if(!p)throw Error('Template introuvable.');
 const f=p.familyIndex,e=p.energy,n=p.shape;
 const dark=f===0||f===2||f===3;
 const g=groovePreset(dark?'techstep':'liquid');
 g.bpm=p.bpm;g.bars=4;g.swing=(f===2?.14:f===1?.18:f===3?.06:.10)+(n%3)*.025;
 const modes:TimbreMode[]=['reese','sub','reese','metal','sub'];
 const bassMode=modes[f];
 const b=g.voices[0],pad=g.voices[1],lead=g.voices[2],dr=g.voices[3];
 Object.assign(b,{root:n%4===2?24:36,level:f===1?.40:.46,notes:parse(p.bass,p.key),
  ratio:f===3?1.5+(n%3)*.5:1,index:f===3?3.5+e*.6:2.6,
  timbre:normalizeTimbre({...timbreDefaults[bassMode],cutoff:bassMode==='sub'?220+e*95:550+e*300+(n%4)*120,detune:12+e*4+n%3,drive:.13+e*.14,resonance:.18+e*.13,sub:.30+(4-e)*.06,motion:dark?.17+e*.11:.08+n*.02,lfo:.7+(n%5)*.6}),
  adsr:{enabled:true,attack:f===1?.025:.01,decay:.055+.012*(n%5),sustain:.65+e*.045,hold:f===1?.22:f===2?.09:.14,release:.08+(n%4)*.045}});
 Object.assign(pad,{root:48,level:f===3?.18:.26,chord:f===4?(n%3===0?'sus2':'minor'):n%2?'minor':'sus2',notes:parse(chords[n],p.key),
  timbre:normalizeTimbre({...timbreDefaults.analog,cutoff:1000+f*240+e*140,detune:9+n,drive:.08+e*.035,motion:.22+n*.035,lfo:.24+n*.07}),
  adsr:{enabled:true,attack:.16+(4-e)*.13,decay:.22, sustain:.65,hold:.65+(n%3)*.24,release:.55+(4-e)*.26}});
 Object.assign(lead,{root:60,level:f===3?.14:.18,ratio:1+(n%4)*.5,index:1.75+e*.6,
  notes:parse(melodies[n],p.key),timbre:normalizeTimbre({...timbreDefaults[dark?'metal':'analog'],cutoff:1200+e*400+(n%3)*220,drive:.10+e*.10,resonance:.19+e*.09,motion:.25+(n%4)*.12,lfo:.7+n*.2}),
  adsr:{enabled:true,attack:f===1?.06:.01,decay:.055+e*.02,sustain:.30+e*.07,hold:.08,release:.16+(4-e)*.08}});
 Object.assign(dr,{level:.46+e*.025,decay:.19+(4-e)*.018,notes:parse(p.drums,0,true),kit:{style:dark?'industrial':'break',hats:true,ghosts:n%4!==2,punch:.34+e*.14,hatLevel:.23+e*.025}});
 return g;
}
