import {useEffect,useRef,useState} from 'react';
import {getDocument,GlobalWorkerOptions} from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import './voice-studio.css';
import {DEFAULT_READING,READING_KEY,prepareReading,parseReading,naturalParts,groupParts,joinPcm,punctuationChunks,readBuffered,type ReadingSettings,type VoiceEngine} from './voice-reading';
GlobalWorkerOptions.workerSrc=worker;
const KEY='v-studio:voice-library:1';
type Book={id:string;name:string;pages:string[];page:number};
type Msg={role:'user'|'assistant';content:string};
type AudioBook={id:string;title:string;pages:number;bytes:number;seconds:number;created:string};
type AudioPass={blob:Blob;page:number|null;label:string};
type VoiceProfile={id:string;name:string};
type VoiceSummary={reference:boolean;transcript:string;profiles:VoiceProfile[];selected:string|null;reference_error?:string};
function loadReading(){try{return parseReading(JSON.parse(localStorage.getItem(READING_KEY)||'null'));}catch{return DEFAULT_READING;}}
function loadBooks():Book[]{try{const v=JSON.parse(localStorage.getItem(KEY)||'[]');if(!Array.isArray(v))return [];return v.filter(b=>typeof b.id==='string'&&typeof b.name==='string'&&Array.isArray(b.pages)&&b.pages.length<=300&&b.pages.every((p:unknown)=>typeof p==='string')&&Number.isInteger(b.page)&&b.page>=0&&b.page<b.pages.length).slice(0,6);}catch{return [];}}
export function chunks(text:string):string[]{
 const s=text.replace(/\s+/g,' ').trim();const out:string[]=[];let left=s;
 while(left.length){if(left.length<=1100){out.push(left);break;}let point=Math.max(left.lastIndexOf('. ',1100),left.lastIndexOf('! ',1100),left.lastIndexOf('? ',1100));
 if(point<450)point=left.lastIndexOf(' ',1100);if(point<1)point=1100;else point+=1;out.push(left.slice(0,point).trim());left=left.slice(point).trim();}
 return out;
}
async function request(path:string,options:RequestInit={}):Promise<Response>{
 const res=await fetch(path,{...options,headers:{'Content-Type':'application/json',...options.headers}});
 if(!res.ok){const e=await res.json().catch(()=>({detail:'Moteur local indisponible.'}));throw Error(typeof e.detail==='string'?e.detail:'Requête non valide.');}return res;
}
async function wavData(blob:Blob,max:number){
 const ctx=new AudioContext;try{const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());if(decoded.duration>max||decoded.duration<.1)throw Error('Échantillon trop long ou vide.');const rate=24000;const length=Math.ceil(decoded.duration*rate);const c=new OfflineAudioContext(1,length,rate);const source=c.createBufferSource();source.buffer=decoded;source.connect(c.destination);source.start();const rendered=await c.startRendering();const data=rendered.getChannelData(0);const buffer=new ArrayBuffer(44+data.length*2);const bytes=new Uint8Array(buffer);const view=new DataView(buffer);
 function put(i:number,s:string){for(let j=0;j<s.length;j++)bytes[i+j]=s.charCodeAt(j);}
 put(0,'RIFF');view.setUint32(4,36+data.length*2,true);put(8,'WAVE');put(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);put(36,'data');view.setUint32(40,data.length*2,true);for(let i=0;i<data.length;i++){const n=Math.max(-1,Math.min(1,data[i]));view.setInt16(44+i*2,n<0?n*32768:n*32767,true);}
 let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary);
 }finally{await ctx.close();}
}
export function VoiceStudio(){
 const [tab,setTab]=useState<'read'|'talk'>('read');const [books,setBooks]=useState(loadBooks);const [bookId,setBookId]=useState(()=>loadBooks()[0]?.id||'');const book=books.find(b=>b.id===bookId);
 const [text,setText]=useState('');const [status,setStatus]=useState('WanGP non vérifié');const [ready,setReady]=useState(false);const [hasVoice,setHasVoice]=useState(false);const [ref,setRef]=useState<File|null>(null);
 const [transcript,setTranscript]=useState('');const [profiles,setProfiles]=useState<VoiceProfile[]>([]);const [selectedVoice,setSelectedVoice]=useState('');const [selectedTranscript,setSelectedTranscript]=useState('');const [voiceName,setVoiceName]=useState('');const refInput=useRef<HTMLInputElement>(null);
 const [models,setModels]=useState<{name:string}[]>([]);const [model,setModel]=useState('');const [confirmed,setConfirmed]=useState(false);const [voiceConfirmed,setVoiceConfirmed]=useState(false);const [messages,setMessages]=useState<Msg[]>([]);const [draft,setDraft]=useState('');const [partial,setPartial]=useState('');
 const [busy,setBusy]=useState(false);const [notice,setNotice]=useState('');const [error,setError]=useState('');const [recording,setRecording]=useState(false);const [playUrl,setPlayUrl]=useState('');const [autoRead,setAutoRead]=useState(true);const [autoSend,setAutoSend]=useState(false);
 const [reading,setReading]=useState(loadReading);
 const [audioBooks,setAudioBooks]=useState<AudioBook[]>([]);const [preparation,setPreparation]=useState('');const [downloadName,setDownloadName]=useState('voix-vstudio');const [isBookAudio,setIsBookAudio]=useState(false);const [loadedBookId,setLoadedBookId]=useState('');
 const [edits,setEdits]=useState<Record<string,string>>({});
 const [autoPrepared,setAutoPrepared]=useState<Record<string,{model:string;source:string;text:string;rejected:number}>>({});
 const sourceKey=book?book.id+':'+book.page:'free';
 const sourceText=book?book.pages[book.page]:text;
 const autoEntry=reading.autoPunctuation&&autoPrepared[sourceKey]?.model===model&&autoPrepared[sourceKey]?.source===sourceText?autoPrepared[sourceKey]:undefined;
 const prepared=edits[sourceKey]??autoEntry?.text??prepareReading(sourceText);
 function changeReading(update:Partial<ReadingSettings>){const next=parseReading({...reading,...update});setReading(next);try{localStorage.setItem(READING_KEY,JSON.stringify(next));}catch{/* optional preferences */}}
 function editPrepared(value:string){setEdits(old=>({...old,[sourceKey]:value}));}
 function resetPrepared(){setEdits(old=>{const next={...old};delete next[sourceKey];return next;});setAutoPrepared(old=>{const next={...old};delete next[sourceKey];return next;});}
 const controller=useRef<AbortController|null>(null);const audioEl=useRef<HTMLAudioElement>(null);const currentUrl=useRef('');const finish=useRef<(()=>void)|null>(null);const recorder=useRef<MediaRecorder|null>(null);const mic=useRef<MediaStream|null>(null);const recTimer=useRef<number|null>(null);const alive=useRef(true);
 useEffect(()=>{alive.current=true;void refresh();return()=>{alive.current=false;controller.current?.abort();mic.current?.getTracks().forEach(t=>t.stop());if(recTimer.current)clearTimeout(recTimer.current);if(currentUrl.current)URL.revokeObjectURL(currentUrl.current);finish.current?.();};},[]);
 function saveBooks(next:Book[]){try{localStorage.setItem(KEY,JSON.stringify(next));setBooks(next);}catch{throw Error('Stockage local plein. Exporte ou retire un ancien document.');}}
 function applyVoices(info:VoiceSummary){setHasVoice(info.reference);setProfiles(info.profiles||[]);setSelectedVoice(info.selected||'');setSelectedTranscript(info.transcript||'');if(info.reference_error)setError(info.reference_error);}
 async function refreshAudioBooks(){try{const data=await (await request('/api/voice/audiobooks')).json();if(alive.current)setAudioBooks(data.books||[]);}catch{/* previous server or no local archive */}}
 async function refresh(){void refreshAudioBooks();try{const info=await (await request('/api/voice/status')).json();if(!alive.current)return;setReady(info.ready);setStatus(info.detail);applyVoices(info);}catch(e){setReady(false);setStatus(String(e));}try{const m=await (await request('/api/scenario/models')).json();setModels(m.models);setModel(x=>m.models.some((i:{name:string})=>i.name===x)?x:(m.models[0]?.name||''));}catch{setModels([]);setModel('');}}
 function stop(){controller.current?.abort();audioEl.current?.pause();finish.current?.();setNotice('Lecture interrompue.');}
 async function run(task:(signal:AbortSignal)=>Promise<void>){if(controller.current)return;const ctrl=new AbortController();controller.current=ctrl;setBusy(true);setError('');setPreparation('');try{await task(ctrl.signal);}catch(e){if(!ctrl.signal.aborted&&alive.current)setError(e instanceof Error?e.message:String(e));}finally{if(controller.current===ctrl)controller.current=null;if(alive.current){setBusy(false);setPreparation('');}}}
 async function loadPdf(file:File){await run(async signal=>{if(file.size>20_000_000)throw Error('PDF : 20 Mo maximum.');if(books.length>=6)throw Error('Six documents maximum. Retire un document pour en ajouter un autre.');setNotice('Extraction du texte sur ton ordinateur…');
 const doc=await getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useSystemFonts:true,disableFontFace:true}).promise;try{if(doc.numPages>300)throw Error('Ce PDF dépasse 300 pages. Divise-le en sections.');const pages:string[]=[];let total=0;for(let i=1;i<=doc.numPages;i++){if(signal.aborted)return;const pg=await doc.getPage(i);const content=await pg.getTextContent();const lines=content.items.filter(x=>'str' in x);const value=lines.map((x,index)=>{if(!('str' in x))return '';const next=lines[index+1];let end=x.hasEOL?'\n':' ';if(x.hasEOL&&next&&'str' in next){const gap=x.transform[5]-next.transform[5];const height=Math.max(x.height,next.height,1);if(gap>height*1.7&&gap<height*8)end='\n\n';}return x.str+end;}).join('').trim();total+=value.length;if(total>450000)throw Error('Ce document dépasse 450 000 caractères. Divise-le en sections.');pages.push(value);pg.cleanup();}if(!pages.some(p=>p.trim()))throw Error('Ce PDF contient seulement des images. Convertis-le avec une reconnaissance de texte (OCR).');
 const b={id:crypto.randomUUID(),name:file.name,pages,page:0};saveBooks([...books,b]);setBookId(b.id);setText('');setNotice('PDF ajouté : '+pages.length+' pages. Les pages scannées sans texte seront ignorées.');}finally{await doc.destroy();}});}
 function selectPage(page:number){if(!book||page<0||page>=book.pages.length)return;try{saveBooks(books.map(b=>b.id===book.id?{...b,page}:b));}catch(e){setError(String(e));}}
 async function saveRef(){if(!ref||!voiceName.trim())return;await run(async signal=>{setNotice('Préparation de la référence…');const wav=await wavData(ref,30);const result=await (await request('/api/voice/reference',{method:'POST',body:JSON.stringify({name:voiceName.trim(),wav,transcript}),signal})).json();applyVoices(result);setNotice('Nouvelle voix enregistrée et sélectionnée. Les autres voix sont intactes.');setRef(null);setVoiceName('');setTranscript('');if(refInput.current)refInput.current.value='';});}
 async function selectVoice(id:string){await run(async signal=>{const result=await (await request('/api/voice/select',{method:'POST',body:JSON.stringify({id}),signal})).json();applyVoices(result);setNotice('Voix active : '+result.profiles.find((p:VoiceProfile)=>p.id===id)?.name);});}
 async function renameVoice(){const old=profiles.find(p=>p.id===selectedVoice);if(!old)return;const name=prompt('Nouveau nom de la voix',old.name);if(!name?.trim()||name.trim()===old.name)return;await run(async signal=>{const result=await (await request('/api/voice/rename',{method:'POST',body:JSON.stringify({id:old.id,name:name.trim()}),signal})).json();applyVoices(result);setNotice('Voix renommée.');});}
 async function removeVoice(){const old=profiles.find(p=>p.id===selectedVoice);if(!old||!confirm('Retirer « '+old.name+' » de la bibliothèque ? Ton fichier audio original reste intact.'))return;await run(async signal=>{const result=await (await request('/api/voice/remove',{method:'POST',body:JSON.stringify({id:old.id}),signal})).json();applyVoices(result);setNotice('Voix retirée de la bibliothèque.');});}
 async function synth(text:string,signal:AbortSignal){
  return (await request('/api/voice/speak',{method:'POST',body:JSON.stringify({text,voice_id:selectedVoice,engine:reading.engine,use_reference_transcript:reading.referenceTranscript}),signal})).blob();
 }
 async function playSource(url:string,signal:AbortSignal,label:string,name:string,bookAudio=false,bookId=''){
  if(signal.aborted)return;
  if(currentUrl.current&&currentUrl.current!==url)URL.revokeObjectURL(currentUrl.current);
  currentUrl.current=url.startsWith('blob:')?url:'';
  setPlayUrl(url);setDownloadName(name);setIsBookAudio(bookAudio);setLoadedBookId(bookId);
  const el=audioEl.current;if(!el)throw Error('Lecteur audio absent.');el.src=url;
  await new Promise<void>((ok,fail)=>{
   const end=()=>{el.onended=null;el.onerror=null;finish.current=null;ok();};
   finish.current=end;el.onended=end;el.onerror=()=>{el.onended=null;el.onerror=null;finish.current=null;fail(Error('Format audio non lisible.'));};
   if(signal.aborted){end();return;}
   el.play().then(()=>{if(!signal.aborted)setNotice(label);}).catch(()=>{if(!signal.aborted)setNotice('Appuie sur Lecture dans le lecteur audio pour poursuivre.');});
  });
 }
 async function playBlob(blob:Blob,signal:AbortSignal,label:string){
  if(signal.aborted)return;await playSource(URL.createObjectURL(blob),signal,label,blob.type.includes('wav')?'passage.wav':'voix-vstudio');
 }
 async function decodeMono(ctx:AudioContext,blob:Blob){
  const buffer=await ctx.decodeAudioData(await blob.arrayBuffer());
  const samples=new Float32Array(buffer.length);
  for(let c=0;c<buffer.numberOfChannels;c++){const a=buffer.getChannelData(c);for(let n=0;n<a.length;n++)samples[n]+=a[n]/buffer.numberOfChannels;}
  return samples;
 }
 async function* generateText(value:string,signal:AbortSignal,natural:boolean,pcmOnly=false):AsyncGenerator<{blob:Blob;label:string},void,unknown>{
  if(!ready||!hasVoice||!selectedVoice||!voiceConfirmed)throw Error('Confirme le fonctionnement local et importe la voix.');
  if(natural){
   const parts=naturalParts(value,reading);if(!parts.length)throw Error('Aucun texte à lire.');
   const groups=groupParts(parts);let count=0;
   const ctx=new AudioContext({sampleRate:24000});
   try{
    for(let i=0;i<groups.length;i++){
     if(signal.aborted)return;
     const decoded:{samples:Float32Array;pauseMs:number}[]=[];
     for(const part of groups[i]){
      if(signal.aborted)return;setPreparation('Synthèse naturelle · fragment '+(++count)+' / '+parts.length+'…');
      const blob=await synth(part.text,signal);if(signal.aborted)return;
      const samples=await decodeMono(ctx,blob);if(signal.aborted)return;
      decoded.push({samples,pauseMs:part.pauseMs});
     }
     if(signal.aborted)return;
     yield {blob:new Blob([joinPcm(decoded,ctx.sampleRate)],{type:'audio/wav'}),label:'Lecture naturelle · passage '+(i+1)+' / '+groups.length};
    }
   }finally{await ctx.close();}
  }else{
   const parts=chunks(value);if(!parts.length)throw Error('Aucun texte à lire.');
   const ctx=pcmOnly?new AudioContext({sampleRate:24000}):null;
   try{for(let i=0;i<parts.length;i++){
    if(signal.aborted)return;setPreparation('Synthèse du passage '+(i+1)+' / '+parts.length+'…');
    let blob=await synth(parts[i],signal);if(signal.aborted)return;
    if(ctx){const samples=await decodeMono(ctx,blob);if(signal.aborted)return;blob=new Blob([joinPcm([{samples,pauseMs:0}],ctx.sampleRate)],{type:'audio/wav'});}
    yield {blob,label:'Lecture du passage '+(i+1)+' / '+parts.length};
   }}finally{if(ctx)await ctx.close();}
  }
 }
 async function play(value:string,signal:AbortSignal,natural=false){
  // Voice audition and conversation remain immediate, without a long buffer.
  for await(const part of generateText(value,signal,natural))await playBlob(part.blob,signal,part.label);
 }
 async function resolveReading(key:string,raw:string,signal:AbortSignal,force=false):Promise<{text:string;rejected:number}>{
  if(!reading.natural)return {text:raw,rejected:0};
  if(edits[key]!==undefined)return {text:edits[key],rejected:0};
  const source=prepareReading(raw);
  if(!reading.autoPunctuation||!source.trim())return {text:source,rejected:0};
  const cached=autoPrepared[key];
  if(!force&&cached?.model===model&&cached.source===raw)return cached;
  if(!confirmed||!models.some(m=>m.name===model))throw Error('Ouvre Ollama, actualise les moteurs et confirme le mode local sans cloud pour la ponctuation assistée.');
  const pieces=punctuationChunks(source);let result='';let rejected=0;
  for(let i=0;i<pieces.length;i++){
   if(signal.aborted)throw new DOMException('Interrompu','AbortError');
   const part=pieces[i];
   setPreparation('Ponctuation locale · préparation du fragment '+(i+1)+' / '+pieces.length+'…');
   if(part.text.length>2200){result+=part.text+part.separator;rejected++;continue;}
   const data=await (await request('/api/scenario/punctuate',{method:'POST',body:JSON.stringify({model,text:part.text,local_confirmed:confirmed}),signal})).json();
   if(signal.aborted)throw new DOMException('Interrompu','AbortError');
   if(data.accepted===true&&typeof data.text==='string'&&data.text.trim())result+=data.text+part.separator;
   else{result+=part.text+part.separator;rejected++;}
  }
  const value={source:raw,model,text:result.trim(),rejected};
  setAutoPrepared(old=>({...old,[key]:value}));
  return value;
 }
 const rejectedNote=(n:number)=>n?' '+n+' fragment'+(n>1?'s':'')+' conservé'+(n>1?'s':'')+' sans modification (contrôle des mots).':'';
 async function previewPunctuation(){await run(async signal=>{const value=await resolveReading(sourceKey,sourceText,signal,true);if(!signal.aborted)setNotice('Ponctuation préparée.'+rejectedNote(value.rejected));});}
 async function* readingPasses(pages:{key:string;text:string;page:number|null}[],signal:AbortSignal,report:{rejected:number},pcmOnly=false):AsyncGenerator<AudioPass,void,unknown>{
  for(const entry of pages){
   if(signal.aborted)return;
   const value=await resolveReading(entry.key,entry.text,signal);report.rejected+=value.rejected;
   if(!value.text.trim())continue;
   for await(const part of generateText(value.text,signal,reading.natural,pcmOnly)){
    if(signal.aborted)return;
    yield {...part,page:entry.page,label:(entry.page===null?'':'Page '+(entry.page+1)+' · ')+part.label};
   }
  }
 }
 function pageEntries(start:number,end:number){return book?book.pages.slice(start,end).map((text,index)=>({key:book.id+':'+(start+index),text,page:start+index})):[];}
 async function listen(pages:{key:string;text:string;page:number|null}[],signal:AbortSignal){
  const report={rejected:0};let played=0;
  await readBuffered(s=>readingPasses(pages,s,report),async part=>{
   if(signal.aborted)return;
   if(part.page!==null)selectPage(part.page);
   played++;await playBlob(part.blob,signal,part.label);
  },signal,reading.anticipation,initial=>setNotice(initial?'Préparation de deux passages pour anticiper la lecture…':'Le moteur prépare la suite…'));
  if(!signal.aborted)setNotice((played?'Lecture terminée.':'Aucun texte à lire.')+rejectedNote(report.rejected));
 }
 async function readBook(all:boolean){if(!book)return;await run(s=>listen(pageEntries(book.page,all?book.pages.length:book.page+1),s));}
 async function readFree(){await run(s=>listen([{key:sourceKey,text,page:null}],s));}
 function audioPath(id:string){return '/api/voice/audiobooks/'+encodeURIComponent(id)+'/audio';}
 async function playSaved(entry:AudioBook,signal:AbortSignal){
  await playSource(audioPath(entry.id),signal,'Livre audio · '+entry.title,entry.title+'.wav',true,entry.id);
  if(!signal.aborted)setNotice('Livre audio terminé.');
 }
 async function openAudioBook(entry:AudioBook){await run(s=>playSaved(entry,s));}
 async function removeAudioBook(entry:AudioBook){
  if(!confirm('Supprimer le livre audio « '+entry.title+' » de v studio ? Le PDF et tes autres fichiers restent intacts.'))return;
  await run(async s=>{if(loadedBookId===entry.id){audioEl.current?.pause();audioEl.current?.removeAttribute('src');audioEl.current?.load();setPlayUrl('');setLoadedBookId('');}
   await request('/api/voice/audiobooks/'+entry.id+'/remove',{method:'POST',signal:s});await refreshAudioBooks();setNotice('Livre audio retiré.');});
 }
 async function prepareAudio(all:boolean){
  const pages=book?pageEntries(all?0:book.page,book.pages.length):[{key:sourceKey,text,page:null}];
  if(!pages.some(p=>p.text.trim()))return;
  const title=book?book.name.replace(/\.pdf$/i,'')+(!all?' - depuis la page '+(book.page+1):''):'Lecture libre';
  await run(async signal=>{
   let id='';let complete=false;let index=0;let seconds=0;const report={rejected:0};
   try{
    setNotice('Préparation du livre audio. Tu pourras écouter et télécharger le WAV une fois le calcul terminé.');
    const started=await (await request('/api/voice/audiobooks/start',{method:'POST',body:JSON.stringify({title:title.slice(0,150),pages:pages.length}),signal})).json();id=started.id;
    for await(const part of readingPasses(pages,signal,report,true)){
     if(signal.aborted)return;
     const done=await (await request('/api/voice/audiobooks/'+id+'/append?index='+index++,{method:'POST',body:part.blob,headers:{'Content-Type':'audio/wav'},signal})).json();
     seconds=done.seconds;setNotice('Assemblage sur disque · '+(part.page===null?'':('page '+(part.page+1)+' / '+(book?.pages.length||pages.length)+' · '))+Math.floor(seconds/60)+' min '+Math.floor(seconds%60)+' s déjà prêtes.');
    }
    if(signal.aborted)return;
    const entry:AudioBook=await (await request('/api/voice/audiobooks/'+id+'/finish',{method:'POST',signal})).json();complete=true;
    await refreshAudioBooks();setPreparation('');if(signal.aborted)return;
    setNotice('Livre audio prêt.'+rejectedNote(report.rejected));await playSaved(entry,signal);
   }finally{
    if(id&&!complete)try{await request('/api/voice/audiobooks/'+id+'/cancel',{method:'POST'});}catch{/* arrêté : l’assemblage temporaire n’est pas publié */}
   }
  });
 }
 async function startMic(){
  if(!ready||!voiceConfirmed||controller.current)return;
  try{setError('');const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});if(!alive.current){stream.getTracks().forEach(t=>t.stop());return;}mic.current=stream;const r=new MediaRecorder(stream);recorder.current=r;const parts:Blob[]=[];r.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
  r.onstop=()=>{stream.getTracks().forEach(t=>t.stop());mic.current=null;setRecording(false);recorder.current=null;if(recTimer.current)clearTimeout(recTimer.current);if(!alive.current)return;void run(async signal=>{setNotice('Transcription locale dans WanGP…');const wav=await wavData(new Blob(parts,{type:r.mimeType}),45);const data=await (await request('/api/voice/transcribe',{method:'POST',body:JSON.stringify({wav}),signal})).json();if(autoSend&&confirmed&&model){setDraft(data.text);await chatTurn(data.text,signal);}else{setDraft(data.text);setNotice('Relis la transcription, puis envoie-la à Ollama.');}});};
  r.start();setRecording(true);setNotice('Enregistrement en cours (40 secondes maximum).');recTimer.current=window.setTimeout(()=>{if(r.state==='recording')r.stop();},40000);
  }catch{setError('Micro inaccessible. Autorise le micro dans Windows et v studio ou utilise le navigateur local.');}
 }
 async function send(){if(!draft.trim()||!confirmed||!model)return;await run(signal=>chatTurn(draft,signal));}
 async function chatTurn(question:string,signal:AbortSignal){
  const history:Msg[]=[...messages.slice(-20),{role:'user',content:question.trim()}];while(history.reduce((a,m)=>a+m.content.length,0)>16000&&history.length>1)history.splice(0,2);
  setDraft('');setPartial('');setNotice('Ollama prépare sa réponse…');let answer='';
  try{const res=await request('/api/scenario/chat',{method:'POST',body:JSON.stringify({model,messages:history,context:'Conversation vocale en français. Réponds brièvement, en quelques phrases orales simples.',local_confirmed:true,keep_loaded:false}),signal});
   const reader=res.body!.getReader();const decoder=new TextDecoder();let remain='';let complete=false;while(true){const {done,value}=await reader.read();if(done)break;remain+=decoder.decode(value,{stream:true});const lines=remain.split('\n');remain=lines.pop()||'';for(const line of lines){if(!line.trim())continue;const event=JSON.parse(line);if(event.type==='error')throw Error(event.message);if(event.type==='delta'){answer+=event.text;setPartial(answer);}if(event.type==='done')complete=true;}}
   if(!complete||!answer.trim())throw Error('Réponse incomplète.');
   setMessages([...history,{role:'assistant',content:answer}]);setPartial('');if(autoRead)await play(answer,signal);if(!signal.aborted)setNotice('À toi de parler.');
  }catch(e){if(!answer.trim()||signal.aborted)setDraft(history.at(-1)!.content);throw e;}finally{setPartial('');}
 }
 const canSpeak=ready&&hasVoice&&Boolean(selectedVoice)&&voiceConfirmed&&!busy&&!recording;
 const canPrepare=Boolean(model)&&confirmed&&models.some(m=>m.name===model)&&!busy&&!recording;
 const canRead=canSpeak&&(!reading.natural||!reading.autoPunctuation||canPrepare);
 return <main className="studio voice-studio" id="voice-studio" tabIndex={-1}>
 <header className="voice-header"><div><p className="voice-kicker">ATELIER AUDIO · WANGP + OLLAMA</p><h1>Assistant vocal</h1><p>Une voix de référence, une bibliothèque de lecture et une conversation locale.</p></div><button onClick={refresh} disabled={busy||recording}>Actualiser les moteurs</button></header>
 <section className="voice-card"><h2>Bibliothèque de voix · WanGP</h2><p>{status} · {profiles.length} voix enregistrée{profiles.length!==1?'s':''}</p>
 <p className="voice-muted">Importe les échantillons de voix que tu as créés ou que tu as l’autorisation d’utiliser. Chaque profil garde son propre enregistrement et sa transcription. La voix choisie s’applique à la lecture PDF et à la conversation locale.</p>
 <label className="voice-check"><input type="checkbox" checked={voiceConfirmed} onChange={e=>setVoiceConfirmed(e.target.checked)} disabled={busy||recording}/> Je confirme que WanGP est local et que je peux utiliser ces voix de référence.</label>
 <div className="voice-row"><label>Voix active<select aria-label="Voix active" value={selectedVoice} disabled={busy||recording||profiles.length===0} onChange={e=>selectVoice(e.target.value)}>{profiles.length===0?<option value="">Aucune voix enregistrée</option>:profiles.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></label><button disabled={!canSpeak} onClick={()=>run(s=>play('Bonjour ! Voici un essai de ma voix de synthèse.',s))}>Écouter la voix</button><button disabled={!selectedVoice||busy||recording} onClick={renameVoice}>Renommer</button><button disabled={!selectedVoice||busy||recording} onClick={removeVoice}>Retirer</button></div>
 <div className="voice-row"><label>Moteur de synthèse<select aria-label="Moteur de synthèse" value={reading.engine} disabled={busy||recording} onChange={e=>changeReading({engine:e.target.value as VoiceEngine})}><option value="omnivoice">OmniVoice</option><option value="qwen3_tts_base">Qwen3 1.7B · Base (12Hz)</option></select></label>
 {reading.engine==='qwen3_tts_base'&&<label className="voice-check"><input type="checkbox" checked={reading.referenceTranscript} disabled={busy||recording} onChange={e=>changeReading({referenceTranscript:e.target.checked})}/> Utiliser aussi la transcription de référence</label>}</div>
 <p className="voice-muted">{reading.engine==='qwen3_tts_base'?'Par défaut, Qwen3 n’utilise que l’empreinte vocale de l’échantillon. Le modèle doit être disponible dans WanGP.':'OmniVoice conserve le fonctionnement précédent : échantillon et transcription.'}</p>
 {selectedTranscript&&<details><summary>Transcription de la voix active</summary><p className="voice-muted">{selectedTranscript}</p></details>}
 <details open={profiles.length===0||Boolean(ref)} className="voice-add"><summary>+ Ajouter une nouvelle voix</summary>
 <div className="voice-row"><label>Nom de la voix<input maxLength={70} value={voiceName} placeholder="Ex. Voix douce, narrateur grave…" onChange={e=>setVoiceName(e.target.value)} disabled={busy||recording}/></label>
 <label>Échantillon audio (30 s maximum)<input ref={refInput} type="file" accept="audio/*,.wav,.mp3,.flac,.m4a" onChange={e=>setRef(e.target.files?.[0]||null)} disabled={busy||recording}/></label></div>
 <label>Transcription exacte de l’échantillon<textarea placeholder="Colle ici les mots prononcés dans ce nouvel enregistrement." rows={3} maxLength={1500} value={transcript} onChange={e=>setTranscript(e.target.value)} disabled={busy||recording}/></label>
 <button onClick={saveRef} disabled={!ref||!voiceName.trim()||!transcript.trim()||!voiceConfirmed||busy||recording}>Ajouter la voix</button></details>
 <details><summary>Configuration WanGP</summary><p className="voice-muted">Configuration → Agents → Enable MCP with Web UI. Redémarre WanGP, garde 127.0.0.1 et le port 8000, sans accès au système de fichiers. Voir le guide dans docs.</p></details></section>
 <div className="voice-row"><button aria-pressed={tab==='read'} disabled={busy||recording} onClick={()=>setTab('read')}>Bibliothèque PDF</button><button aria-pressed={tab==='talk'} disabled={busy||recording} onClick={()=>setTab('talk')}>Conversation vocale</button></div>
 {tab==='read'?<div className="voice-grid"><section className="voice-card"><h2>Bibliothèque</h2><button disabled={busy} onClick={()=>setBookId('')}>Lecture libre</button><label>Importer un PDF<input type="file" accept=".pdf,application/pdf" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void loadPdf(f);e.target.value='';}}/></label><p className="voice-muted">Le texte et la dernière page restent dans ce navigateur. Les PDF image nécessitent un OCR.</p>{books.map(b=><div key={b.id} className="voice-row"><button aria-pressed={bookId===b.id} disabled={busy} onClick={()=>setBookId(b.id)}>{b.name}</button><button disabled={busy} onClick={()=>{if(confirm('Retirer ce texte de la bibliothèque ? Le PDF original reste intact.')){try{saveBooks(books.filter(x=>x.id!==b.id));if(bookId===b.id)setBookId('');}catch(e){setError(String(e));}}}}>Retirer</button></div>)}</section>
 <section className="voice-card">
 <div className="voice-reading-options"><label className="voice-check"><input type="checkbox" checked={reading.anticipation} disabled={busy} onChange={e=>changeReading({anticipation:e.target.checked})}/> Lecture avec anticipation</label><p className="voice-muted">Deux passages sont préparés avant de démarrer. Les suivants sont calculés pendant l’écoute ; un moteur plus lent que la lecture peut encore imposer une attente.</p><label className="voice-check"><input type="checkbox" checked={reading.natural} onChange={e=>changeReading({natural:e.target.checked})} disabled={busy}/> Lecture naturelle · pauses réglables</label>
 {reading.natural&&<><p className="voice-muted">Les pauses sont ajoutées au fichier audio. Les petits passages sont assemblés, avec de vrais silences, avant leur lecture.</p>
 <div className="voice-pauses">{(['comma','sentence','paragraph'] as const).map((field,index)=><label key={field}>{['Virgule / deux-points','Point / question','Paragraphe'][index]} · {reading[field]} ms<input aria-label={['Pause virgule','Pause point','Pause paragraphe'][index]} type="range" min={0} max={2500} step={50} value={reading[field]} disabled={busy} onChange={e=>changeReading({[field]:Number(e.target.value)})}/></label>)}</div>
 <button disabled={busy} onClick={()=>changeReading({comma:200,sentence:500,paragraph:900})}>Réglages conseillés</button>
 <div className="voice-punctuation"><label className="voice-check"><input type="checkbox" checked={reading.autoPunctuation} disabled={busy} onChange={e=>changeReading({autoPunctuation:e.target.checked})}/> Ponctuation automatique avec Ollama</label>
 {reading.autoPunctuation&&<><p className="voice-muted">Ollama local replace les pauses et la ponctuation avant chaque page, même pendant la lecture continue. Le contrôle des mots rejette toute reformulation. Les corrections restent en mémoire pendant la session. Le moteur se décharge avant la synthèse vocale.</p>
 <div className="voice-row"><label>Modèle de correction<select aria-label="Modèle de correction" value={model} disabled={busy} onChange={e=>setModel(e.target.value)}>{models.length?models.map(m=><option key={m.name}>{m.name}</option>):<option value="">Aucun modèle local détecté</option>}</select></label><label className="voice-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/> Ollama en mode sans cloud</label></div>
 {!canPrepare&&!busy&&<p className="voice-muted">Ouvre Ollama, actualise les moteurs et coche le mode local pour activer la correction.</p>}
 <button disabled={!canPrepare||!sourceText.trim()||edits[sourceKey]!==undefined} onClick={previewPunctuation}>{book?'Ponctuer cette page':'Ponctuer ce texte'}</button>
 {autoEntry&&<p className="voice-muted">Ponctuation préparée.{rejectedNote(autoEntry.rejected)}</p>}
 {edits[sourceKey]!==undefined&&<p className="voice-muted">Tes retouches manuelles ont priorité. Pour recommencer automatiquement, reprépare le texte original.</p>}
 </>}</div></>}
 </div>
 {book?<><h2>{book.name}</h2><div className="voice-row"><button disabled={busy||book.page===0} onClick={()=>selectPage(book.page-1)}>Page précédente</button><label>Page <input type="number" min={1} max={book.pages.length} value={book.page+1} disabled={busy} onChange={e=>selectPage(Number(e.target.value)-1)}/></label><span>/ {book.pages.length}</span><button disabled={busy||book.page===book.pages.length-1} onClick={()=>selectPage(book.page+1)}>Page suivante</button></div><pre className="voice-text">{book.pages[book.page]||'Aucun texte sur cette page.'}</pre>{reading.natural&&<><label>Texte préparé · page actuelle<textarea aria-label="Texte préparé" rows={8} value={prepared} disabled={busy} onChange={e=>editPrepared(e.target.value)}/></label><p className="voice-muted">Corrige ici les césures, signes ou paragraphes si besoin. Le PDF et son texte original ne changent pas ; cet aperçu modifié reste en mémoire pendant la session.</p><button disabled={busy} onClick={resetPrepared}>Repréparer le texte original</button></>}<div className="voice-row"><button disabled={!canRead||!(reading.natural?prepared:book.pages[book.page]).trim()} onClick={()=>readBook(false)}>Lire cette page</button><button disabled={!canRead} onClick={()=>readBook(true)}>Lire à partir d’ici</button></div><div className="voice-reading-options"><h3>Mode livre audio · calcul avant écoute</h3><p className="voice-muted">Prépare un WAV continu sur le disque, puis écoute-le sans attente de synthèse. Le calcul peut prendre longtemps. Environ 173 Mo par heure de lecture ; 3,9 Go maximum par fichier. Laisse v studio et les moteurs ouverts.</p><div className="voice-row"><button disabled={!canRead} onClick={()=>prepareAudio(true)}>Préparer et écouter le PDF entier</button>{book.page>0&&<button disabled={!canRead} onClick={()=>prepareAudio(false)}>Préparer depuis cette page</button>}</div></div></>:<><h2>Lecture libre</h2><label>Texte à lire<textarea rows={10} value={text} onChange={e=>{setText(e.target.value);resetPrepared();}} maxLength={30000} disabled={busy}/></label>{reading.natural&&<><label>Texte préparé<textarea aria-label="Texte préparé" rows={8} value={prepared} disabled={busy} onChange={e=>editPrepared(e.target.value)}/></label><button disabled={busy} onClick={resetPrepared}>Repréparer le texte original</button></>}<button disabled={!canRead||!(reading.natural?prepared:text).trim()} onClick={readFree}>Lire le texte</button><button disabled={!canRead||!(reading.natural?prepared:text).trim()} onClick={()=>prepareAudio(true)}>Préparer et écouter le fichier audio</button></>}</section></div>:<section className="voice-card"><h2>Conversation · cerveau Ollama</h2><p className="voice-muted">Ce n’est pas le Dot ChatGPT. Le dialogue se fait à tour de rôle : enregistre, corrige si nécessaire, envoie, puis écoute. La case Enchaîner automatise l’envoi après transcription. La génération n’est pas instantanée. Les enregistrements et les sorties audio peuvent rester dans l’espace de travail local WanGP.</p><div className="voice-row"><label>Modèle local<select value={model} onChange={e=>setModel(e.target.value)} disabled={busy||recording}>{models.length?models.map(m=><option key={m.name}>{m.name}</option>):<option value="">Aucun modèle local détecté</option>}</select></label><label className="voice-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy||recording}/> Ollama en mode sans cloud</label><label className="voice-check"><input type="checkbox" checked={autoRead} onChange={e=>setAutoRead(e.target.checked)} disabled={busy||recording}/> Lire la réponse</label><label className="voice-check"><input type="checkbox" checked={autoSend} onChange={e=>setAutoSend(e.target.checked)} disabled={busy||recording||!confirmed||!model}/> Enchaîner automatiquement après le micro</label></div>
 <div className="voice-history">{messages.map((m,i)=><div key={i}><strong>{m.role==='user'?'Moi':'Ollama'}</strong><p>{m.content}</p></div>)}{partial&&<p>{partial}</p>}</div><label>Ta question<textarea rows={4} maxLength={6000} disabled={busy||recording} value={draft} onChange={e=>setDraft(e.target.value)}/></label><div className="voice-row"><button disabled={busy||!ready||!voiceConfirmed} onClick={()=>recording?recorder.current?.stop():startMic()}>{recording?'Terminer l’enregistrement':'Parler au micro'}</button><button disabled={busy||recording||!confirmed||!model||!draft.trim()||(autoRead&&!canSpeak)} onClick={send}>Envoyer à Ollama</button><button disabled={busy||recording} onClick={()=>setMessages([])}>Nouvelle conversation</button></div></section>}
 <section className="voice-card"><h2>Livres audio enregistrés</h2><p className="voice-muted">Les fichiers WAV terminés sont conservés sur le disque dans data/audiobooks, même après redémarrage. Écoute-les sans WanGP ni Ollama.</p>{audioBooks.length===0?<p className="voice-muted">Aucun livre audio enregistré.</p>:audioBooks.map(a=><div key={a.id} className="voice-audio-book"><div><strong>{a.title}</strong><p className="voice-muted">{Math.floor(a.seconds/60)} min {Math.floor(a.seconds%60)} s · {(a.bytes/1e6).toFixed(1)} Mo</p></div><div className="voice-row"><button disabled={busy||recording} onClick={()=>openAudioBook(a)}>Écouter</button><a href={audioPath(a.id)+'?download=true'} download={a.title+'.wav'}>Télécharger WAV</a><button disabled={busy||recording} onClick={()=>removeAudioBook(a)}>Retirer</button></div></div>)}</section>
 <section className="voice-card voice-player"><h2>Lecteur</h2><audio ref={audioEl} controls preload="none"/><button onClick={stop} disabled={!busy}>Arrêter</button>{playUrl&&<a href={isBookAudio?playUrl+'?download=true':playUrl} download={downloadName}>{isBookAudio?'Télécharger le livre audio WAV':'Télécharger le dernier passage'}</a>}{notice&&<p role="status">{notice}</p>}{preparation&&<p className="voice-muted" role="status">{preparation}</p>}{error&&<p className="voice-error" role="alert">{error}</p>}</section>
 </main>
}
