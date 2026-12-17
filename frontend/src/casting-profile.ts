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
export const angles = { threeQuarter:'Trois-quarts', profile:'Profil', medium:'Plan à mi-corps', full:'Plein pied' } as const;
export type Angle = keyof typeof angles | 'master';

export function newCastCode() {
  return `cast-${crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,'0')}`;
}
export function readCast(code: string) {
  const match=/^cast-([0-9a-f]{8})$/i.exec(code.trim());
  if(!match) return null;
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
  return { code:code.toLowerCase(),name,age,look,job,incident,token:`${stem}_${match[1].slice(-4).toLowerCase()}` };
}
export type Cast = NonNullable<ReturnType<typeof readCast>>;
const framing: Record<Exclude<Angle,'master'>,string> = {
  threeQuarter:'tourne doucement le visage de trois-quarts vers la droite, cadrage tête et épaules',
  profile:'montre la personne de profil, vue de son côté gauche, cadrage tête et épaules',
  medium:'élargis le cadre à la taille, épaules relâchées et mains au repos',
  full:'montre la personne debout en pied, de face, dans la même tenue',
};
export function castingPrompt(cast: Cast, angle: Angle) {
  if(angle==='master') return `Photographie de casting réaliste d’un personnage adulte fictif de ${cast.age} ans, ${cast.look}. Tête et épaules de face, regard naturel, expression neutre, proportions humaines crédibles, pores et petites irrégularités visibles. Lumière douce d’une fenêtre, fond gris neutre, objectif 50 mm. Sans filtre beauté, sans effet d’illustration ni texte.`;
  return `À partir du portrait de référence, ${framing[angle]}. Garde exactement la même personne adulte : forme des yeux, nez, mâchoire, âge apparent, signes distinctifs, coupe de cheveux et vêtements. ${cast.look}. Photo de casting naturelle, lumière douce, fond gris neutre. Ne change que ce qui est demandé.`;
}
export function angleCaption(angle: Angle) {
  return { master:'portrait de face, cadrage tête et épaules, expression neutre, lumière de fenêtre',
    threeQuarter:'portrait de trois-quarts, cadrage tête et épaules, lumière douce',
    profile:'portrait de profil gauche, cadrage tête et épaules, fond gris',
    medium:'plan à mi-corps, épaules relâchées, fond gris',
    full:'plan en pied, debout de face, fond gris et lumière douce' }[angle];
}
