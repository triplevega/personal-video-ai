import {useEffect,useRef,useState} from 'react';
import {grooveKey, groovePreset,loadGroove,noteNames,renderGroove,type GrooveVoice} from './groove-model';
import {downloadBlob} from './bridge-common';
import {LiveFm, drumNote} from './midi-fm';
import {AdsrEditor} from './adsr-editor';
import {DnbEditor} from './dnb-editor';
import {DnbLibrary} from './dnb-library';

export function Groovebox({add,busy}:{add:(files:File[])=>Promise<void>;busy:boolean}){
 const [g,setG]=useState(loadGroove),[selected,setSelected]=useState(0),[url,setUrl]=useState(''),[generating,setGenerating]=useState(false),[stopTemplate,setStopTemplate]=useState(0);
 const player=useRef<HTMLAudioElement>(null);const activeUrl=useRef('');
 const live=useRef<LiveFm|null>(null);
 const [midi,setMidi]=useState<MIDIAccess|null>(null),[ports,setPorts]=useState<MIDIInput[]>([]),[port,setPort]=useState(''),[midiText,setMidiText]=useState(''),[record,setRecord]=useState(false),[step,setStep]=useState(0);
 const state=useRef({g,selected,record,step});state.current={g,selected,record,step};
 async function connect(){
  try{
   if(!live.current)live.current=new LiveFm();await live.current.start();
   if(!navigator.requestMIDIAccess)throw Error('MIDI indisponible dans cette fenêtre. Essaie Edge ou Chrome sur le studio local.');
   const access=await navigator.requestMIDIAccess({sysex:false});setMidi(access);setMidiText('MIDI activé. Branche et choisis ton contrôleur.');
  }catch(e){setMidiText(e instanceof Error?e.message:'Accès MIDI refusé.');}
 }
 useEffect(()=>{if(!midi)return;const refresh=()=>{const p=Array.from(midi.inputs.values());setPorts(p);setPort(old=>p.some(x=>x.id===old)?old:p[0]?.id??'')};refresh();midi.onstatechange=refresh;return()=>{midi.onstatechange=null}},[midi]);
 useEffect(()=>{const input=ports.find(x=>x.id===port);if(!input)return;input.onmidimessage=(e)=>{
  const data=e.data;if(!data||data.length<3||(data[0]&240)!==144||!data[2])return;
  const current=state.current,voice=current.g.voices[current.selected];live.current?.play(voice,data[1],data[2]/127);
  if(current.record){const note=voice.kind==='drum'?drumNote(data[1]):((data[1]-voice.root)%12+12)%12;const next=current.step%16;
   setG(p=>({...p,voices:p.voices.map((v,i)=>i===current.selected?{...v,notes:v.notes.map((n,j)=>j===next?note:n)}:v)}));state.current.step=(next+1)%16;setStep((next+1)%16);
  }
 };return()=>{input.onmidimessage=null}},[ports,port]);
 useEffect(()=>()=>{live.current?.close()},[]);
 async function playNote(n:number){if(!live.current)live.current=new LiveFm();await live.current.start();live.current.play(v,v.kind==='drum'?[36,38,42][n]:v.root+n,.85);}

 useEffect(()=>{try{localStorage.setItem(grooveKey,JSON.stringify(g))}catch{}},[g]);
 useEffect(()=>()=>{if(activeUrl.current)URL.revokeObjectURL(activeUrl.current)},[]);
 function edit(i:number,fields:Partial<GrooveVoice>){setG(p=>({...p,voices:p.voices.map((v,k)=>k===i?{...v,...fields}:v)}))}
 const v=g.voices[selected],fmControls=!v.timbre||v.timbre.mode==='fm'||v.timbre.mode==='metal';
 function preview(){setStopTemplate(n=>n+1);player.current?.pause();if(activeUrl.current)URL.revokeObjectURL(activeUrl.current);const next=URL.createObjectURL(renderGroove(g));activeUrl.current=next;setUrl(next);}
 async function stems(all:boolean){setGenerating(true);try{
  const files=all?g.voices.flatMap((voice,i)=>(voice.notes.some(n=>n>=0)||(voice.kind==='drum'&&voice.kit?.style!=='basic'&&(voice.kit?.hats||voice.kit?.ghosts)))?[new File([renderGroove(g,i)],voice.title+'.wav',{type:'audio/wav'})]:[]):[new File([renderGroove(g)],'Groove FM.wav',{type:'audio/wav'})];
  if(files.length)await add(files);
 }finally{setGenerating(false)}}
 const options=(i:number)=>i===3?['Kick','Snare','Hat']:noteNames;
 const blocked=busy||generating;
 function loadTemplate(next:typeof g){player.current?.pause();if(activeUrl.current){URL.revokeObjectURL(activeUrl.current);activeUrl.current='';}setUrl('');setG(next);setSelected(0);setStep(0)}
 return <section className="panel sound-groove">
  <div className="panel-head"><div><p className="sound-kicker">GROOVEBOX · SYNTHÈSE FM LOCALE</p><h2>Composeur 16 pas</h2><p>Quatre instruments originaux, inspirés du principe FM. Aucun firmware externe.</p></div></div>
  <DnbLibrary current={g} onLoad={loadTemplate} pauseCurrent={()=>player.current?.pause()} stopSignal={stopTemplate}/>
  <div className="sound-actions"><label>Tempo <input type="number" min={50} max={180} value={g.bpm} onChange={e=>setG(p=>({...p,bpm:Math.max(50,Math.min(180,+e.target.value||72))}))}/> BPM</label><label>Mesures <select value={g.bars} onChange={e=>setG(p=>({...p,bars:+e.target.value}))}>{[1,2,4,8].map(n=><option key={n}>{n}</option>)}</select></label>
   <button className="quiet" onClick={()=>setG(groovePreset('rituel'))}>Rituel</button><button className="quiet" onClick={()=>setG(groovePreset('tension'))}>Tension SF</button><button className="quiet" onClick={()=>setG(groovePreset('ambient'))}>Néo-noir ambient</button><button className="quiet" onClick={()=>setG(groovePreset('dnb'))}>Drum &amp; bass</button><button className="quiet" onClick={()=>setG(groovePreset('techstep'))}>Techstep sombre</button><button className="quiet" onClick={()=>setG(groovePreset('liquid'))}>DnB atmosphérique</button><label>Swing <input type="range" min={0} max={.4} step={.01} value={g.swing??0} onChange={e=>setG(p=>({...p,swing:+e.target.value}))}/>{Math.round((g.swing??0)*100)} %</label><button className="quiet" onClick={()=>setG(groovePreset('empty'))}>Vide</button>
  </div>
  <div className="groove-grid-scroll"><div className="groove-grid">
  <span>Instrument</span>{Array.from({length:16},(_,i)=><span className={i%4===0?'beat':''} key={i}>{i+1}</span>)}
  {g.voices.map((voice,i)=><div className="groove-row" key={voice.kind}><button className={'quiet groove-label '+(i===selected?'chosen':'')} onClick={()=>setSelected(i)}>{voice.title}</button>{voice.notes.map((n,j)=><select aria-label={voice.title+' pas '+(j+1)} className={(n>=0?'enabled ':'')+(j%4===0?'beat':'')} key={j} value={n} onChange={e=>edit(i,{notes:voice.notes.map((x,k)=>k===j?+e.target.value:x)})}><option value={-1}>·</option>{options(i).map((text,k)=><option value={k} key={k}>{text}</option>)}</select>)}</div>)}
  </div></div>
  <div className="sound-actions synth-fields"><strong>{v.title}</strong>{v.kind!=='drum'&&<><label>Note de base <select value={v.root} onChange={e=>edit(selected,{root:+e.target.value})}>{[24,36,48,60,72,84].map(n=><option value={n} key={n}>Do {n/12-1}</option>)}</select></label><label>Ratio FM <input disabled={!fmControls} type="number" min={.25} max={8} step={.25} value={v.ratio} onChange={e=>edit(selected,{ratio:Math.max(.25,Math.min(8,+e.target.value||1))})}/></label><label>Modulation <input disabled={!fmControls} type="range" min={0} max={12} step={.1} value={v.index} onChange={e=>edit(selected,{index:+e.target.value})}/>{v.index.toFixed(1)}</label></>}
   {v.kind==='pad'&&<label>Accord <select value={v.chord??'single'} onChange={e=>edit(selected,{chord:e.target.value as GrooveVoice['chord']})}><option value="single">Note seule</option><option value="minor">Mineur</option><option value="major">Majeur</option><option value="sus2">Suspendu (sus2)</option></select></label>}<label>Enveloppe (s) <input disabled={v.adsr?.enabled===true} type="number" min={.05} max={4} step={.05} value={v.decay} onChange={e=>edit(selected,{decay:Math.max(.05,Math.min(4,+e.target.value||.05))})}/></label><label>Niveau <input type="range" min={0} max={1} step={.01} value={v.level} onChange={e=>edit(selected,{level:+e.target.value})}/>{Math.round(v.level*100)}%</label><label>Pan <input type="range" min={-1} max={1} step={.05} value={v.pan} onChange={e=>edit(selected,{pan:+e.target.value})}/></label>
  </div>
  <DnbEditor voice={v} onChange={fields=>edit(selected,fields)}/>
  <AdsrEditor voice={v} keepTail={g.keepTail===true} onChange={adsr=>setG(p=>{const voices=p.voices.map((x,i)=>i===selected?{...x,adsr}:x);return {...p,voices,keepTail:!voices.some(x=>x.adsr?.enabled)?false:adsr.enabled&&!p.voices.some(x=>x.adsr?.enabled)?true:p.keepTail}})} onTail={keepTail=>setG(p=>({...p,keepTail}))}/>
  <div className="sound-actions"><button className="primary" onClick={preview}>Préparer l'écoute</button>{url&&<audio ref={player} src={url} controls loop/>}<button className="quiet" disabled={blocked} onClick={()=>void stems(false)}>Ajouter la boucle au projet</button><button className="quiet" disabled={blocked} onClick={()=>void stems(true)}>Ajouter les pistes séparément</button><button className="quiet" onClick={()=>downloadBlob(renderGroove(g),'Groove-FM.wav')}>WAV</button></div>
  <div className="sound-actions midi-controls"><button className="quiet" onClick={()=>void connect()}>Activer MIDI USB</button>{ports.length>0&&<select aria-label="Contrôleur MIDI" value={port} onChange={e=>setPort(e.target.value)}>{ports.map(p=><option value={p.id} key={p.id}>{p.name||'Entrée MIDI'}</option>)}</select>}<label><input type="checkbox" checked={record} onChange={e=>setRecord(e.target.checked)}/> Programmer les pas au pad</label><label>Pas <select value={step} onChange={e=>setStep(+e.target.value)}>{Array.from({length:16},(_,i)=><option value={i} key={i}>{i+1}</option>)}</select></label><small>{midiText}</small></div>
  <div className="sound-actions audition">{options(selected).map((text,n)=><button className="quiet" key={n} onClick={()=>void playNote(n)}>{text}</button>)}</div>
  <p className="sound-hint">Choisis une note ou un silence à chaque pas, puis prépare l’écoute. Les réglages de la boucle sont mémorisés localement. Les pistes séparées restent modifiables dans le mixage ci-dessous.</p>
 </section>
}
