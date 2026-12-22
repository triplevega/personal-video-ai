export type VoiceEngine='omnivoice'|'qwen3_tts_base';
export type ReadingSettings={natural:boolean;autoPunctuation:boolean;engine:VoiceEngine;referenceTranscript:boolean;comma:number;sentence:number;paragraph:number};
export const READING_KEY='v-studio:voice-reading:1';
export const DEFAULT_READING:ReadingSettings={natural:false,autoPunctuation:false,engine:'omnivoice',referenceTranscript:false,comma:200,sentence:500,paragraph:900};
export function parseReading(value:unknown):ReadingSettings{
 const v=(value&&typeof value==='object'?value:{}) as Partial<ReadingSettings>;
 const pause=(n:unknown,d:number)=>typeof n==='number'&&Number.isFinite(n)?Math.min(2500,Math.max(0,Math.round(n))):d;
 return {natural:v.natural===true,autoPunctuation:v.autoPunctuation===true,engine:v.engine==='qwen3_tts_base'?'qwen3_tts_base':'omnivoice',referenceTranscript:v.referenceTranscript===true,comma:pause(v.comma,200),sentence:pause(v.sentence,500),paragraph:pause(v.paragraph,900)};
}
// Only typographical repairs. Never infer missing facts, rewrite a sentence, or
// silently remove a hard hyphen in a proper noun/compound.
export function prepareReading(input:string):string{
 return input.normalize('NFC').replace(/\r\n?/g,'\n').replace(/\u00ad[ \t]*\n[ \t]*/g,'').replace(/\u00ad/g,'')
 .replace(/[\u00a0\u202f]/g,' ').replace(/([\p{L}])- *\n(?!\s*\n) *(?=[\p{L}])/gu,'$1-')
 .replace(/[ \t]+\n/g,'\n').replace(/\n[ \t]+/g,'\n')
 .split(/\n{2,}/).map(p=>p.replace(/\s+/g,' ').replace(/\s+([,.])/g,'$1').replace(/([,;:!?])(?=[\p{L}])/gu,'$1 ').trim()).filter(Boolean).join('\n\n');
}
export type ReadingPart={text:string;pauseMs:number};
// Break only at visible punctuation or paragraphs, avoid decimals, initials,
// common French abbreviations and ellipses; long unpunctuated passages bounded.
const ABBR=/\b(?:M|Mme|Mlle|Dr|Pr|St|Ste|etc|cf|env|av|p|pp|fig|vol|n|chap|art|ex|j|c|a)\.$/i;
function isPeriodBoundary(text:string,end:number){
 const before=text.slice(0,end);
 if(ABBR.test(before)||/\b[A-ZÀ-ÖØ-Þ]\.$/.test(before))return false;
 return true;
}
export function naturalParts(input:string,s:ReadingSettings):ReadingPart[]{
 const parts:ReadingPart[]=[];
 function append(text:string,pauseMs:number){
  let rest=text.trim();if(!rest)return;
  while(rest.length>380){let i=rest.lastIndexOf(' ',380);if(i<1)i=380;parts.push({text:rest.slice(0,i).trim(),pauseMs:0});rest=rest.slice(i).trim();}
  if(rest)parts.push({text:rest,pauseMs});
 }
 const paragraphs=input.trim().split(/\n\s*\n/).filter(p=>p.trim());
 for(let pi=0;pi<paragraphs.length;pi++){
  const p=paragraphs[pi].replace(/\s+/g,' ').trim();let start=0;
  // A comma before whitespace is a clause delimiter (not decimal 3,14).
  const re=/([.!?…]+|[,;:])(?:[ \t]*[»”"')\]])*(?=\s|$)/gu;let match:RegExpExecArray|null;
  while((match=re.exec(p))){
   const punctuation=match[1],end=re.lastIndex;
   const comma=/^[,;:]$/.test(punctuation);
   if(comma&&s.comma===0)continue;
   if(punctuation==='.'&&!isPeriodBoundary(p,match.index+1))continue;
   append(p.slice(start,end),comma?s.comma:s.sentence);start=end;
  }
  append(p.slice(start),0);
  if(parts.length&&pi<paragraphs.length-1)parts[parts.length-1].pauseMs=s.paragraph;
 }
 return parts;
}
export function groupParts(parts:ReadingPart[]):ReadingPart[][]{
 const out:ReadingPart[][]=[];let current:ReadingPart[]=[];let length=0;
 for(const p of parts){if(current.length&&(current.length>=10||length+p.text.length>1600)){out.push(current);current=[];length=0;}current.push(p);length+=p.text.length;}
 if(current.length)out.push(current);return out;
}
// Join decoded mono PCM and real zeros in the same WAV, independent of browser
// autoplay/requests. Do not remove any recorded speech or generated silence.
export function joinPcm(parts:{samples:Float32Array;pauseMs:number}[],rate=24000):ArrayBuffer{
 const n=parts.reduce((sum,p)=>sum+p.samples.length+Math.round(rate*p.pauseMs/1000),0);
 if(!n||n>rate*600)throw Error('Passage audio trop long. Réduis le texte.');
 const b=new ArrayBuffer(44+n*2);const d=new DataView(b);const id=(i:number,v:string)=>{for(let j=0;j<v.length;j++)d.setUint8(i+j,v.charCodeAt(j));};
 id(0,'RIFF');d.setUint32(4,b.byteLength-8,true);id(8,'WAVE');id(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,rate,true);d.setUint32(28,rate*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);id(36,'data');d.setUint32(40,n*2,true);
 let at=44;for(const p of parts){for(const sample of p.samples){const v=Math.max(-1,Math.min(1,sample));d.setInt16(at,v<0?v*32768:v*32767,true);at+=2;}at+=Math.round(rate*p.pauseMs/1000)*2;}return b;
}

// Make bounded chunks for local punctuation, retaining break separators exactly.
// Avoid cutting through numbers and words, prefer paragraphs and complete phrases.
export function punctuationChunks(input:string):{text:string;separator:string}[]{
 const out:{text:string;separator:string}[]=[];
 let left=input.trim();
 while(left.length>2200){
  const window=left.slice(0,2200);let point=window.lastIndexOf('\n\n');
  if(point<900){const matches=[...window.matchAll(/[.!?…][ \t\n]+/g)];const m=matches.at(-1);point=m&&m.index!==undefined?m.index+1:-1;}
  if(point<900)point=window.search(/\s+\S*$/);
  if(point<1){const next=left.slice(2200).search(/\s/);point=next<0?left.length:2200+next;}
  const piece=left.slice(0,point);const rem=left.slice(point);const sep=rem.match(/^\s*/)?.[0]??'';
  if(!piece.trim())break;
  out.push({text:piece.trimEnd(),separator:sep.includes('\n\n')?'\n\n':sep?' ':''});left=rem.trimStart();
 }
 if(left.trim())out.push({text:left.trim(),separator:''});
 return out;
}
