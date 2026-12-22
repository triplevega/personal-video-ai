export const seriesKey='v-studio:series:1';
export type EpisodeStatus='Brouillon'|'Écriture'|'Validé';
export type CardStatus='À étudier'|'Retenue'|'Écartée';
export type Evidence='Résultat publié'|'Prépublication'|'Modèle théorique'|'Hypothèse'|'À vérifier';
export type VersionFields={title:string;synopsis:string;scenes:string;dialogues:string;science:string;ending:string;art:string;status:EpisodeStatus};
export type Version=VersionFields&{id:string;date:string;label:string;integrated:string[]};
export type Episode=VersionFields&{id:string;season:number;number:number;question:string;boardId:string;versions:Version[];integrated:string[]};
export type WatchCard={id:string;title:string;date:string;source:string;url:string;evidence:Evidence;result:string;limit:string;proposal:string;episodeId:string;status:CardStatus};
export type BibleEntry={id:string;title:string;category:'Personnage'|'Règle'|'Lieu'|'Secret'|'Thème';detail:string;state:'Piste'|'Canon';reveal:string};
export type Thread={id:string;title:string;opened:string;reveal:string;state:'Ouvert'|'À vérifier'|'Résolu';notes:string};
export type SeriesData={schema:1;id:string;title:string;genre:string;concept:string;seasons:{number:number;title:string}[];episodes:Episode[];watch:WatchCard[];bible:BibleEntry[];threads:Thread[]};
export type SeriesScenarioTransfer={sourceId:string;title:string;genre:string;concept:string;synopsis:string;context:string;scenes:string;dialogues:string};
export const episodeStatuses:EpisodeStatus[]=['Brouillon','Écriture','Validé'];
export const cardStatuses:CardStatus[]=['À étudier','Retenue','Écartée'];
export const evidenceTypes:Evidence[]=['Résultat publié','Prépublication','Modèle théorique','Hypothèse','À vérifier'];
export const bibleCategories:BibleEntry['category'][]=['Personnage','Règle','Lieu','Secret','Thème'];
export const threadStates:Thread['state'][]=['Ouvert','À vérifier','Résolu'];
export const uid=()=>crypto.randomUUID();
export const episodeCode=(e:{season:number;number:number})=>'S'+String(e.season).padStart(2,'0')+'E'+String(e.number).padStart(2,'0');
export const newEpisode=(season:number,number:number):Episode=>({id:uid(),season,number,title:'Nouvel épisode',question:'',synopsis:'',scenes:'',dialogues:'',science:'',ending:'',art:'',status:'Brouillon',boardId:'',versions:[],integrated:[]});
export const newSeries=():SeriesData=>({schema:1,id:uid(),title:'Nouvelle série',genre:'Science-fiction / thriller',concept:'',seasons:[{number:1,title:'Saison 1'}],episodes:[newEpisode(1,1)],watch:[],bible:[],threads:[]});
export const emptyWatch=(episodeId:string):WatchCard=>({id:uid(),title:'',date:'',source:'',url:'',evidence:'À vérifier',result:'',limit:'',proposal:'',episodeId,status:'À étudier'});
export const emptyBible=():BibleEntry=>({id:uid(),title:'',category:'Règle',detail:'',state:'Piste',reveal:''});
export const emptyThread=(episodeId:string):Thread=>({id:uid(),title:'',opened:episodeId,reveal:'',state:'Ouvert',notes:''});
export const MAX_EPISODES=60, MAX_CARDS=180, MAX_VERSIONS=8;
const fail=()=>{throw new Error('Dossier Série ou bulletin non conforme. Aucune donnée n’a été remplacée.');};
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:fail();
const str=(x:unknown,max=24000):string=>typeof x==='string'&&x.length<=max?x:fail();
const opt=(x:unknown,max=24000)=>x===undefined?'':str(x,max);
const id=(x:unknown)=>{const s=str(x,120);return /^[a-zA-Z0-9._:-]{1,120}$/.test(s)?s:fail();};
const arr=(x:unknown,max:number):unknown[]=>Array.isArray(x)&&x.length<=max?x:fail();
const int=(x:unknown,min:number,max:number):number=>typeof x==='number'&&Number.isInteger(x)&&x>=min&&x<=max?x:fail();
const one=<T extends string>(x:unknown,choices:readonly T[]):T=>choices.includes(x as T)?x as T:fail();
const unique=(xs:string[])=>{if(new Set(xs).size!==xs.length)fail();};
export function safeUrl(s:string){try{const u=new URL(s.trim());return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}}
function versionFields(x:Record<string,unknown>):VersionFields{return {title:str(x.title,140),synopsis:str(x.synopsis),scenes:opt(x.scenes),dialogues:opt(x.dialogues),science:opt(x.science),ending:opt(x.ending),art:opt(x.art),status:one(x.status,episodeStatuses)};}
function decodeWatch(x:unknown,episodeIds:Set<string>):WatchCard{
 const a=obj(x);const url=opt(a.url,2048);if(url&&!safeUrl(url))fail();
 const episodeId=opt(a.episodeId,120);if(episodeId&&!episodeIds.has(episodeId))fail();
 return {id:id(a.id),title:str(a.title,200),date:opt(a.date,50),source:opt(a.source,400),url,evidence:one(a.evidence,evidenceTypes),result:opt(a.result,12000),limit:opt(a.limit,12000),proposal:opt(a.proposal,12000),episodeId,status:one(a.status,cardStatuses)};
}
export function parseSeries(value:unknown):SeriesData{
 const x=obj(value);if(x.schema!==1)fail();
 const seasons=arr(x.seasons,12).map(v=>{const s=obj(v);return {number:int(s.number,1,12),title:str(s.title,140)};});
 if(!seasons.length)fail();unique(seasons.map(s=>String(s.number)));
 const episodes=arr(x.episodes,MAX_EPISODES).map(v=>{const e=obj(v);const season=int(e.season,1,12);if(!seasons.some(s=>s.number===season))fail();
  const versions=arr(e.versions??[],MAX_VERSIONS).map(vv=>{const z=obj(vv);return {...versionFields(z),id:id(z.id),date:str(z.date,50),label:str(z.label,150),integrated:arr(z.integrated??[],MAX_CARDS).map(id)};});unique(versions.map(z=>z.id));
  const integrated=arr(e.integrated??[],MAX_CARDS).map(id);unique(integrated);
  return {...versionFields(e),id:id(e.id),season,number:int(e.number,1,99),question:opt(e.question,1000),boardId:opt(e.boardId,120),versions,integrated};
 });
 if(!episodes.length)fail();unique(episodes.map(e=>e.id));unique(episodes.map(episodeCode));
 const episodeIds=new Set(episodes.map(e=>e.id));
 const episodeRef=(v:unknown)=>{const s=opt(v,120);return !s||episodeIds.has(s)?s:fail();};
 const watch=arr(x.watch,MAX_CARDS).map(v=>decodeWatch(v,episodeIds));unique(watch.map(w=>w.id));
 const bible=arr(x.bible,100).map(v=>{const b=obj(v);return {id:id(b.id),title:str(b.title,200),category:one(b.category,bibleCategories),detail:opt(b.detail,12000),state:one(b.state,['Piste','Canon'] as const),reveal:episodeRef(b.reveal)};});unique(bible.map(b=>b.id));
 const threads=arr(x.threads,100).map(v=>{const b=obj(v);return {id:id(b.id),title:str(b.title,200),opened:episodeRef(b.opened),reveal:episodeRef(b.reveal),state:one(b.state,threadStates),notes:opt(b.notes,12000)};});unique(threads.map(b=>b.id));
 return {schema:1,id:id(x.id),title:str(x.title,140),genre:str(x.genre,100),concept:opt(x.concept),seasons,episodes,watch,bible,threads};
}
export function sortedEpisodes(s:SeriesData){return [...s.episodes].sort((a,b)=>a.season-b.season||a.number-b.number);}
export function readWatchBulletin(value:unknown,series:SeriesData):WatchCard[]{
 const x=obj(value);if(x.schema!=='v-studio:series-watch:1')fail();
 const codes=new Map(series.episodes.map(e=>[episodeCode(e),e.id]));
 return arr(x.cards,40).map(v=>{
  const w=obj(v);const raw=opt(w.episode,30).toUpperCase();
  const episodeId=raw?codes.get(raw)??'':'';
  if(raw&&!episodeId)fail();
  const card=decodeWatch({...w,id:uid(),episodeId,status:'À étudier'},new Set(series.episodes.map(e=>e.id)));
  if(!card.title.trim()||!card.result.trim())fail();return card;
 });
}
export function mergeWatch(existing:WatchCard[],incoming:WatchCard[]){
 const key=(c:WatchCard)=>[c.episodeId,c.title.trim().toLocaleLowerCase('fr-FR'),safeUrl(c.url)].join('|');
 const keys=new Set(existing.map(key));const added:WatchCard[]=[];
 for(const c of incoming){if(keys.has(key(c)))continue;if(existing.length+added.length>=MAX_CARDS)throw new Error('Le carnet de veille est plein (180 fiches). Exporte-le avant de le réduire.');keys.add(key(c));added.push(c);}
 return {cards:[...existing,...added],added:added.length,duplicates:incoming.length-added.length};
}
export function snapshot(e:Episode,label:string):Episode {
 const {title,synopsis,scenes,dialogues,science,ending,art,status}=e;
 const v:Version={id:uid(),date:new Date().toISOString(),label:label.slice(0,150)||'Version',integrated:[...e.integrated],title,synopsis,scenes,dialogues,science,ending,art,status};
 return {...e,versions:[v,...e.versions].slice(0,MAX_VERSIONS)};
}
export function restoreSnapshot(e:Episode,v:Version):Episode {
 const {title,synopsis,scenes,dialogues,science,ending,art,status}=v;
 return {...snapshot(e,'Avant restauration'),integrated:[...v.integrated],title,synopsis,scenes,dialogues,science,ending,art,status};
}
export function applyWatch(e:Episode,c:WatchCard):Episode{
 if(c.status!=='Retenue'||c.episodeId!==e.id||!c.proposal.trim()||!c.limit.trim()||!c.source.trim()||!safeUrl(c.url)||e.integrated.includes(c.id))return e;
 const next=[e.scenes,'Piste de veille — '+c.title+'\n'+c.proposal].filter(Boolean).join('\n\n');
 if(next.length>24000)throw new Error('Le brouillon des scènes est trop long. Exporte-le avant d’ajouter une piste.');
 return {...snapshot(e,'Avant piste de veille'),scenes:next,integrated:[...e.integrated,c.id]};
}
export function continuityChecks(series:SeriesData):string[]{
 const ordered=sortedEpisodes(series), pos=new Map(ordered.map((e,i)=>[e.id,i]));
 const out:string[]=[];
 for(const t of series.threads){
  if(t.opened&&t.reveal&&(pos.get(t.reveal)??-1)<(pos.get(t.opened)??0))out.push('Révélation avant introduction : '+(t.title||'Fil sans titre'));
  if(t.state==='Résolu'&&!t.reveal)out.push('Fil marqué résolu sans épisode de révélation : '+(t.title||'Fil sans titre'));
 }
 for(const w of series.watch)if(w.status==='Retenue'&&(!w.episodeId||!w.limit.trim()||!w.source.trim()||!safeUrl(w.url)))out.push('Fiche retenue à compléter (épisode, source, limites) : '+(w.title||'Sans titre'));
 for(const e of ordered)if(e.status==='Validé'&&!e.synopsis.trim())out.push(episodeCode(e)+' validé sans synopsis.');
 return out;
}
export function buildTransfer(s:SeriesData,e:Episode):SeriesScenarioTransfer{
 const label=(r:string)=>s.episodes.find(x=>x.id===r)?episodeCode(s.episodes.find(x=>x.id===r)!):'À définir';
 const retained=s.watch.filter(w=>w.episodeId===e.id&&w.status==='Retenue').map(w=>[w.title,w.evidence,w.source,w.result,'Limites : '+w.limit,'Piste à discuter : '+w.proposal].join('\n'));
 const context=[
  'Série : '+s.title+' — '+s.concept,
  'Épisode : '+episodeCode(e)+' · '+e.title+'\n'+e.question+'\nSynopsis de travail : '+e.synopsis+'\nScience et fiction : '+e.science+'\nRelance : '+e.ending,
  'Bible (distinguer les choix canon des pistes ; ne pas révéler les secrets en avance) :\n'+s.bible.map(b=>b.state+' · '+b.category+' · '+b.title+' : '+b.detail+(b.reveal?' | révélation '+label(b.reveal):'')).join('\n'),
  'Continuité :\n'+s.threads.map(t=>t.title+' ['+t.state+', ouverture '+label(t.opened)+', révélation '+label(t.reveal)+'] : '+t.notes).join('\n'),
  'Pistes scientifiques retenues, pas des faits fictionnels validés :\n'+retained.join('\n\n'),
  'Direction artistique : '+e.art
 ].join('\n\n').slice(0,12000);
 return {sourceId:s.id+':'+e.id,title:(s.title+' · '+episodeCode(e)+' · '+e.title).slice(0,100),genre:s.genre.slice(0,100),concept:(e.synopsis||e.question||s.concept||e.title).slice(0,6000),synopsis:e.synopsis,context,scenes:e.scenes,dialogues:e.dialogues};
}
export const watchTemplate={schema:'v-studio:series-watch:1',cards:[{title:'Titre de la découverte',date:'2026-12-22',source:'Revue / chercheurs',url:'https://example.com/article',evidence:'À vérifier',result:'Ce qui a réellement été observé',limit:'Ce qui reste inconnu',proposal:'Une scène ou un dialogue à discuter',episode:'S01E01'}]};

export function readScenarioRevision(value:unknown,sourceId:string):Partial<Pick<Episode,'synopsis'|'scenes'|'dialogues'>>|null{
 if(!value||typeof value!=='object')return null;
 const raw=(value as {projects?:unknown}).projects;if(!Array.isArray(raw))return null;
 const p=raw.find(x=>x&&typeof x==='object'&&x.sourceEpisodeId===sourceId);
 if(!p||!p.texts||typeof p.texts!=='object')return null;
 const read=(key:string)=>typeof p.texts[key]==='string'&&p.texts[key].trim()&&p.texts[key].length<=24000?p.texts[key] as string:undefined;
 const synopsis=read('synopsis'),scenes=read('scenario'),dialogues=read('dialogues');
 const result={...(synopsis?{synopsis}:{}),...(scenes?{scenes}:{}),...(dialogues?{dialogues}:{})};
 return Object.keys(result).length?result:null;
}
