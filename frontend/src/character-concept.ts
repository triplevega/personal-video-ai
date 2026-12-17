export const universes = {
  mix: 'Surprise',
  adv: 'Aventure',
  fan: 'Fantastique',
  sci: 'Science-fiction',
  urb: 'Contemporain',
} as const;
export type Universe = keyof typeof universes;
type Setting = Exclude<Universe, 'mix'>;
type Hair = 'crop' | 'waves' | 'braid' | 'bun';
type Gear = 'satchel' | 'scarf' | 'goggles' | 'badge';
type Form = 'slim' | 'balanced' | 'broad';

const roles: Record<Setting, readonly string[]> = {
  adv: ['cartographe des îles', 'guide des cols brumeux', 'gardien de phare', 'botaniste des falaises', 'mécanicien du train des montagnes'],
  fan: ['archiviste des étoiles', 'jardinier des pierres chantantes', 'messager de la forêt', 'relieur de cartes magiques', 'guide des lucioles'],
  sci: ['pilote des stations orbitales', 'mécanicien de rover', 'cartographe de lunes', 'gardien de serre orbitale', 'messager des colonies'],
  urb: ['photographe de rue', 'coursier à vélo', 'costumier de théâtre', 'médiateur de musée', 'technicien de radio'],
};
const firstNames = ['Ari','Mila','Sami','Noa','Iris','Nori','Lior','Sora','Zélie','Dara','Maël','Amani','Lina','Koa','Nima','Yara'];
const lastNames = ['Argile','Mistral','Dune','Écho','Cobalt','Écorce','Silex','Aube','Nacre','Rive','Orme','Sureau','Cendre','Indigo','Étoile'];
const looks: Record<Hair,string> = {
  crop: 'cheveux très courts', waves: 'cheveux ondulés au niveau des oreilles',
  braid: 'une longue tresse', bun: 'un chignon haut',
};
const details: Record<Gear,string> = {
  satchel: 'une sacoche en bandoulière', scarf: 'une écharpe nouée',
  goggles: 'des lunettes rondes', badge: 'un écusson triangulaire sur la poitrine et au dos',
};
const forms: Record<Form,{ label:string, scale:number }> = {
  slim: { label:'silhouette élancée',scale:.91 },
  balanced: { label:'silhouette droite',scale:1 },
  broad: { label:'épaules larges',scale:1.10 },
};
const skins = ['#EBC6A8','#D79A72','#A9684D','#794731','#552D25'];
const hairs = [{ hex:'#322936', label:'noir bleuté' }, { hex:'#593E35',label:'brun foncé' }, { hex:'#A45536',label:'cuivré' }, { hex:'#C9B89A',label:'gris sable' }];
const palettes = [
  { coat:'#3C8D81', dark:'#235854', accent:'#F1BF6A', pants:'#273D4A', coatName:'vert pétrole', accentName:'ocre', pantsName:'gris ardoise' },
  { coat:'#BE724B', dark:'#754938', accent:'#8DCBD0', pants:'#383B54', coatName:'terre cuite', accentName:'bleu glacier', pantsName:'bleu nuit' },
  { coat:'#626DAD', dark:'#44497B', accent:'#FAC084', pants:'#37404A', coatName:'bleu indigo', accentName:'abricot', pantsName:'gris sombre' },
  { coat:'#D8A546', dark:'#816530', accent:'#7DC8B4', pants:'#37485B', coatName:'jaune moutarde', accentName:'vert menthe', pantsName:'gris bleuté' },
  { coat:'#976787', dark:'#654056', accent:'#BFE5B5', pants:'#383C4D', coatName:'prune', accentName:'vert pâle', pantsName:'gris foncé' },
  { coat:'#5F8858', dark:'#3C583B', accent:'#EF9AA6', pants:'#384752', coatName:'vert mousse', accentName:'rose corail', pantsName:'gris ardoise' },
] as const;
const quirks = ['prend toujours des notes à la main','remarque les petits détails avant tout le monde','collectionne des cartes postales','repère son chemin grâce aux couleurs','garde un souvenir de chaque voyage','fredonne quand il faut prendre une décision'];

export const views = [
  { key:'front', label:'Face', direction:'vu de face' },
  { key:'side', label:'Profil', direction:'vu de profil vers la droite' },
  { key:'back', label:'Dos', direction:'vu de dos' },
] as const;
export type View = typeof views[number]['key'];
export type Character = {
  code:string; requested:Universe; setting:Setting; name:string; token:string; role:string;
  hair:Hair; hairColor:typeof hairs[number]; gear:Gear; form:Form; formScale:number;
  skin:string; palette:typeof palettes[number]; quirk:string;
};

export function newCharacterCode(universe:Universe) {
  return `${universe}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,'0')}`;
}

export function readCharacter(code:string): Character | null {
  const match = /^(mix|adv|fan|sci|urb)-([0-9a-f]{8})$/.exec(code.trim().toLowerCase());
  if (!match) return null;
  const requested = match[1] as Universe;
  let state = Number.parseInt(match[2],16);
  function next() {
    // PRNG with defined 32-bit behavior: identical code gives the same sheet.
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ (state >>> 15), state | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  }
  function pick<T>(items: readonly T[]): T { return items[Math.floor(next()*items.length)]; }
  const setting = requested === 'mix' ? pick<Setting>(['adv','fan','sci','urb']) : requested;
  const name = `${pick(firstNames)} ${pick(lastNames)}`;
  const tokenBase = name.normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/[^a-zA-Z ]/g,'').toLowerCase().replace(/ +/g,'_');
  const token = `${tokenBase}_${match[2].slice(-4)}`;
  const form = pick<Form>(['slim','balanced','broad']);
  return {
    code:`${requested}-${match[2]}`,requested,setting,name,token,role:pick(roles[setting]),
    hair:pick<Hair>(['crop','waves','braid','bun']),hairColor:pick(hairs),
    gear:pick<Gear>(['satchel','scarf','goggles','badge']),form,formScale:forms[form].scale,
    skin:pick(skins),palette:pick(palettes),quirk:pick(quirks),
  };
}

export function appearance(c:Character) {
  return `${forms[c.form].label}, ${looks[c.hair]} (${c.hairColor.label}), veste ${c.palette.coatName}, pantalon ${c.palette.pantsName}, bottes sombres et ${details[c.gear]} de couleur ${c.palette.accentName}`;
}

export function viewPrompt(c:Character, view:typeof views[number]) {
  return `Le même personnage adulte, ${c.name}, ${c.role}, ${appearance(c)}. Plein pied, ${view.direction}, pose neutre, fond uni, lumière douce, proportions identiques.`;
}

export function sheetText(c:Character) {
  return [
    `FICHE PERSONNAGE : ${c.name}`, `Univers : ${universes[c.setting]}`, `Code : ${c.code}`, `Mot déclencheur du projet LoRA : ${c.token}`,
    '', `Rôle : ${c.role}`, `Habitude : ${c.quirk}`, `Apparence : ${appearance(c)}.`,
    '', 'Références : dessine ou génère des images séparées en gardant les mêmes traits. Ne place pas la fiche complète dans le jeu d’entraînement.',
    '', ...views.flatMap(view => [`${view.label.toUpperCase()} — TEXTE DE RÉFÉRENCE`, viewPrompt(c,view),'']),
  ].join('\n');
}
