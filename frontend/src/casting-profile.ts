import { appearance, readCharacter } from './character-concept';
import type { Character } from './character-concept';

const names = ['Nora Venn','Milo Sorel','Lina Arsène','Ari Delmas','Maya Salvat','Samir Voss','Sofia Nacré','Nima Ravel','Dara Sorel','Lio Venn','Mila Ferran','Ellis Marot'];
const jobs = [
  'technicien de maintenance dans une résidence connectée',
  'employé dans un centre de tri des demandes d’assurance',
  'responsable de nuit dans une clinique automatisée',
  'agent au guichet des objets perdus',
  'monteur vidéo pour un service qui archive les souvenirs',
  'responsable d’une résidence où chaque voisin reçoit une note de confiance',
];
const changes = [
  'reçoit une notification qui contredit un souvenir très précis',
  'découvre que son badge fonctionne dans un lieu où cette personne n’est jamais entrée',
  'reçoit un message vocal signé de sa propre voix, envoyé demain',
  'voit l’écran d’un ascenseur afficher une pensée que personne ne pouvait connaître',
  'trouve une preuve ordinaire, un ticket de caisse, qui ne colle pas avec le dossier officiel',
];
const hair = ['cheveux châtain coupés court','boucles brunes courtes','cheveux noirs attachés en arrière','cheveux gris courts et un peu ébouriffés','cheveux cuivrés au carré'];
const traits = ['légères cernes naturelles','petite cicatrice au-dessus du sourcil gauche','taches de rousseur discrètes sur le nez','une mèche blanche à la tempe droite','sourcils légèrement asymétriques'];
const clothes = ['veste de travail bleu pétrole sur un t-shirt gris','manteau beige simple et chemise blanche','gilet olive usé sur un sweat anthracite','veste de ville gris ardoise et col rond noir','chemise en coton bleu pâle, légèrement froissée'];
const complexion = ['teint clair rosé','teint mat chaud','teint brun foncé','teint brun moyen','teint beige aux sous-tons froids'];
const shots = {
  threeQuarter: ['Trois-quarts vers la gauche', 'cadrage tête et épaules, nez tourné de trois-quarts vers la gauche de l’image, sourire discret'],
  profileRight: ['Profil strict 90° · nez à droite', 'profil strict, nez vers la droite de l’image, tête et épaules, expression neutre, fond gris froid'],
  threeQuarterRight: ['Trois-quarts vers la droite', 'cadrage tête et épaules, nez tourné de trois-quarts vers la droite de l’image, regard sérieux'],
  profile: ['Profil strict 90° · nez à gauche', 'profil strict, nez vers la gauche de l’image, tête et épaules, expression neutre, fond gris chaud'],
  medium: ['Plan taille de face', 'cadrage de la taille à la tête, de face, épaules relâchées et mains au repos'],
  full: ['En pied de face', 'debout de face, cadrage en pied avec le haut de la tête et les chaussures visibles, posture naturelle'],
  knees: ['Plan aux genoux', 'cadrage des genoux à la tête, corps de trois-quarts, regarde légèrement hors champ, décor neutre'],
  smile: ['Portrait souriant', 'cadrage poitrine et tête, regard caméra et sourire franc mais naturel, fond gris bleuté'],
  seated: ['Plan taille assis', 'assis de trois-quarts, cadrage taille et tête, bras au repos, fond gris neutre'],
  concern: ['Portrait inquiet', 'cadrage poitrine et tête, inquiétude légère dans les yeux, bouche détendue, fond gris bleuté'],
  fullTurn: ['En pied de trois-quarts', 'debout de trois-quarts, cadrage en pied avec la tête et les chaussures visibles, poids sur une jambe'],
} as const;
export type View = keyof typeof shots;
export type Angle = View | 'master';
export const photoSeries = ['master', ...Object.keys(shots) as View[]] as const;
export const angleLabel = (view:Angle) => view==='master' ? 'Portrait de face' : shots[view][0];
export const isProfile = (view:Angle) => view==='profile' || view==='profileRight';

export function newCastCode() {
  return `cast-${crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,'0')}`;
}
export function readCast(code: string) {
  const match=/^cast-([0-9a-f]{8})$/i.exec(code.trim());
  if(!match) { const character=readCharacter(code); return character?castFromConcept(character):null; }
  let state=parseInt(match[1],16);
  function number() {
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return state/4294967296;
  }
  const pick = <T>(items:T[]) => items[Math.floor(number()*items.length)];
  const name=pick(names), age=29+Math.floor(number()*34);
  const look = `${pick(complexion)}, ${pick(hair)}, ${pick(traits)}, ${pick(clothes)}`;
  const job=pick(jobs), incident=pick(changes);
  const stem=name.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/ +/g,'_');
  return { code:code.toLowerCase(),name,age,look,face:faceDetails(match[1]),job,incident,token:`${stem}_${match[1].slice(-4).toLowerCase()}` };
}
export type Cast = {code:string; name:string; age:number; look:string; face:string[]; job:string; incident:string; token:string; fromConcept?:boolean};
const facePool = [
  ['visage long et étroit','visage rond aux joues pleines','visage carré à la mâchoire large','visage triangulaire au menton effilé','visage ovale aux pommettes hautes','visage large et court'],
  ['nez droit au bout rond','nez légèrement aquilin','nez court à la pointe retroussée','nez large et arrondi','nez fin à l’arête marquée'],
  ['sourcils droits et fournis','sourcils fins et arqués','sourcils épais presque horizontaux','sourcils courts à courbe douce'],
  ['yeux rapprochés et verts','yeux bruns, profondément enfoncés','yeux bleus assez écartés','yeux gris aux paupières lourdes','yeux noirs en amande'],
  ['menton discret et arrondi','menton large et légèrement fendu','menton projeté','menton petit et pointu'],
  ['lèvres fines bien dessinées','lèvre inférieure pulpeuse','lèvres larges à l’arc de Cupidon marqué','bouche étroite aux lèvres équilibrées'],
] as const;
function faceDetails(hex:string) {
  let bits=Number.parseInt(hex,16)^0x85ebca6b;
  return facePool.map((options,i)=>{
    bits=Math.imul(bits^(bits>>>16)^i,0x45d9f3b);
    return options[(bits>>>0)%options.length];
  });
}
export function differentCast(current:Cast) {
  let mostDifferent:Cast|null=null, maxDelta=-1;
  for(let i=0;i<24;i++) {
    const candidate=readCast(newCastCode())!;
    if(candidate.code===current.code) continue;
    const delta=candidate.face.filter((detail,k)=>detail!==current.face[k]).length;
    if(delta>=5 && candidate.face[0]!==current.face[0] && candidate.face[1]!==current.face[1]) return candidate;
    if(delta>maxDelta) {mostDifferent=candidate;maxDelta=delta;}
  }
  return mostDifferent ?? readCast(`cast-${((parseInt(current.code.slice(-8),16)^0x9e3779b9)>>>0).toString(16).padStart(8,'0')}`)!;
}
const tones = ['teint clair chaud','teint doré','teint brun moyen','teint brun chaud','teint brun profond'];
const toneBySwatch:Record<string,string> = Object.fromEntries(['#EBC6A8','#D79A72','#A9684D','#794731','#552D25'].map((hex,i)=>[hex,tones[i]]));
export function castFromConcept(c:Character): Cast {
  const age=28+parseInt(c.code.slice(-8),16)%33;
  return {code:c.code,name:c.name,age,look:`${toneBySwatch[c.skin]}, ${appearance(c)}`,face:faceDetails(c.code.slice(-8)),job:c.role,incident:c.quirk,token:c.token,fromConcept:true};
}
export function castingPrompt(cast: Cast, angle: Angle, retryProfile=false) {
  const look = 'Photographie de casting cinéma en couleur, crédible et non retouchée. Grain de peau visible, pores et petites asymétries naturelles, cheveux détaillés, matières textiles mates et réalistes. Couleurs sobres, balance des blancs neutre, lumière diffuse naturelle, pas de lissage beauté. Une seule photo sans texte, ni grille ni illustration.';
  if(angle==='master') return `Nouvelle identité fictive : ${cast.face.join(', ')}. Adulte de ${cast.age} ans, ${cast.look}. Tête et épaules, face caméra à hauteur des yeux, expression neutre et posée, fond gris clair uni, objectif portrait 85 mm. ${look}`;
  if(isProfile(angle)) {
    const direction=angle==='profile'?'left':'right';
    const rotation=retryProfile
      ? `Move the camera to the exact side of the person's head, at a right angle to the direction they are looking. Their nose points to the ${direction} edge of the frame. The far eye and cheek are fully hidden by the head.`
      : `True 90-degree side-profile photograph. The person looks straight toward the ${direction} edge of the frame. Only one eye and one eyebrow are visible. The forehead, nose, lips and chin form a clean sideways silhouette.`;
    return `${rotation} Use the input photo for the person's identity only. Preserve the same facial anatomy, skin marks, hair and apparent age, and change the camera viewpoint. Head and shoulders, camera at eye level, a single realistic casting photo, soft daylight, gray studio background.`;
  }
  return `Modifie la photographie fournie : ${shots[angle][1]}. Reproduis l’identité de l’adulte de référence, la forme des yeux, du nez et de la mâchoire, les marques de peau, la coiffure et l’âge apparent. Garde des proportions plausibles et une tenue sobre, cohérente avec le personnage. ${look}`;
}
const photoCaptions:Record<Angle,string>={
  master:'portrait de face, cadrage tête et épaules, expression neutre',
  threeQuarter:'portrait de trois-quarts vers la gauche, cadrage tête et épaules, sourire léger',
  profileRight:'portrait de profil, nez vers la droite de l’image, cadrage tête et épaules',
  threeQuarterRight:'portrait de trois-quarts vers la droite, cadrage tête et épaules, expression sérieuse',
  profile:'portrait de profil, nez vers la gauche de l’image, cadrage tête et épaules',
  medium:'plan taille de face, posture détendue',
  full:'personne debout de face, plan en pied',
  knees:'plan aux genoux de trois-quarts, regard hors champ',
  smile:'portrait cadré à la poitrine, sourire et regard caméra',
  seated:'personne assise de trois-quarts, plan taille',
  concern:'portrait cadré à la poitrine, expression inquiète',
  fullTurn:'personne debout de trois-quarts, plan en pied',
};
export function angleCaption(angle:Angle) { return photoCaptions[angle]; }
