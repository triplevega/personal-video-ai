import {referenceTypes,safeSource} from './reference-library';
import type {ReferenceBoard} from './reference-library';

const mediaHosts=new Set(['upload.wikimedia.org','thumb.wikimedia.org','film-grab.com','www.film-grab.com','filmgrab.files.wordpress.com']);
const cspImages=[...mediaHosts].map(h=>'https://'+h).join(' ');
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);

function exportMedia(raw:string) {
  const clean=safeSource(raw);
  if(!clean)return '';
  let u=new URL(clean);
  if(['i0.wp.com','i1.wp.com','i2.wp.com'].includes(u.hostname)) {
    if(!/^\/(?:www\.)?film-grab\.com\/wp-content\/uploads\/|^\/filmgrab\.files\.wordpress\.com\//.test(u.pathname))return '';
    u=new URL('https:/'+u.pathname);
  }
  if(u.protocol!=='https:'||!mediaHosts.has(u.hostname)||(u.port&&u.port!=='443'))return '';
  const path=u.pathname;
  if(u.hostname.endsWith('wikimedia.org')&&!path.startsWith('/wikipedia/commons/'))return '';
  if(u.hostname.endsWith('film-grab.com')&&!path.startsWith('/wp-content/uploads/'))return '';
  if(u.hostname==='filmgrab.files.wordpress.com'&&!/^\/\d{4}\/\d{2}\//.test(path))return '';
  if(!/\.(?:jpe?g|png|gif|webp|avif)$/i.test(path))return '';
  u.search='';u.hash='';
  return u.href;
}

const toData=(blob:Blob)=>new Promise<string>((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result));
  reader.onerror=()=>reject(reader.error);
  reader.readAsDataURL(blob);
});

async function legacyPreviews(board:ReferenceBoard):Promise<Map<string,string>> {
  const sources=[...new Set(board.entries.filter(x=>!x.image&&x.webPreview&&!exportMedia(x.webPreview)).flatMap(x=>{
    const url=safeSource(x.source);
    return url&&new URL(url).hostname==='commons.wikimedia.org'?[url]:[];
  }))];
  if(!sources.length)return new Map();
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),12000);
  try {
    const reply=await fetch('/api/references/export-previews',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({sources}),signal:controller.signal});
    if(!reply.ok)return new Map();
    const data=await reply.json() as {previews?:Record<string,string>};
    return new Map(sources.map(source=>[source,exportMedia(data.previews?.[source]??'')]));
  } catch {return new Map();}
  finally {clearTimeout(timer);}
}

const styles=`
:root{color-scheme:dark;--bg:#0e1821;--panel:#172733;--line:#314854;--ink:#eff8f7;--muted:#aec4ca;--mint:#a4e5d5;--gap:clamp(10px,1.35vw,22px)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.48 system-ui,sans-serif}
.wrap{width:min(1720px,100%);margin:auto;padding:clamp(14px,4vw,64px)}
header{padding-bottom:clamp(16px,3vw,34px);border-bottom:1px solid var(--line);margin-bottom:var(--gap)}
.eyebrow{font-size:.72rem;letter-spacing:.15em;font-weight:700;color:var(--mint)}
h1{font-size:clamp(32px,5vw,71px);line-height:1.04;letter-spacing:-.04em;margin:.22em 0;overflow-wrap:anywhere}
.brief,.note{white-space:pre-wrap;overflow-wrap:anywhere}.brief{max-width:70ch;margin:0 0 11px;color:var(--muted)}
.meta{font-size:.82rem;color:var(--muted);margin:7px 0 0}
.mosaic{columns:244px 5;column-gap:var(--gap)}
.card{display:inline-block;width:100%;margin:0 0 var(--gap);break-inside:avoid;vertical-align:top;overflow:hidden;border:1px solid var(--line);border-radius:16px;background:var(--panel)}
.photo{display:block;width:100%;appearance:none;padding:0;border:0;background:transparent;cursor:zoom-in;color:inherit}
.photo img{display:block;width:100%;height:auto}.photo:focus-visible{outline:2px solid var(--mint);outline-offset:-3px}
.card .info{padding:10px 12px 12px}.card h2{font-size:.91rem;line-height:1.24;margin:0;overflow-wrap:anywhere}
.card p,.card small,.card a{font-size:.79rem;margin:6px 0 0;display:block;color:var(--muted);overflow-wrap:anywhere}
.card a{color:var(--mint);text-underline-offset:.2em}
.empty-preview{padding:22px 12px 12px;color:var(--muted);font-size:.81rem;border-bottom:1px solid var(--line)}
[hidden]{display:none!important}
dialog{max-width:min(1100px,calc(100vw - 20px));max-height:calc(100dvh - 20px);padding:11px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink)}
dialog::backdrop{background:#020408db}dialog img{max-width:100%;max-height:79vh;display:block;margin:auto;object-fit:contain}
dialog .bar{display:flex;align-items:center;justify-content:space-between;gap:14px;padding-top:8px}
dialog button{background:var(--panel);border:1px solid var(--line);color:var(--ink);border-radius:7px;padding:5px 10px;cursor:pointer;font:inherit}
@media(min-width:420px) and (max-width:600px){.mosaic{columns:2}.card{border-radius:11px}}
@media(max-width:419px){.mosaic{columns:1}}
@media print{:root{color-scheme:light;--bg:#fff;--panel:#fff;--ink:#111;--muted:#333;--mint:#123;--line:#ccc}.wrap{padding:0}.mosaic{columns:3}.card{box-shadow:none}.photo img{max-height:180mm;object-fit:contain}header{margin-bottom:10px}dialog{display:none!important}}
`;

const interactions=`
const viewer=document.querySelector('#viewer');
const enlarged=viewer.querySelector('img');
const caption=viewer.querySelector('span');
for(const photo of document.querySelectorAll('.photo')){
  const img=photo.querySelector('img');
  function fail(){photo.hidden=true;photo.nextElementSibling.hidden=false;}
  img.addEventListener('error',fail);
  if(img.complete&&!img.naturalWidth)fail();
  photo.addEventListener('click',()=>{if(!img.naturalWidth)return;enlarged.src=img.currentSrc;caption.textContent=photo.getAttribute('aria-label').replace(/^Agrandir : /,'');viewer.showModal();});
}
viewer.querySelector('button').addEventListener('click',()=>viewer.close());
viewer.addEventListener('close',()=>enlarged.removeAttribute('src'));
`;

export async function exportReferenceBoard(board:ReferenceBoard):Promise<string> {
  const recovered=await legacyPreviews(board);
  let online=0;
  let unavailable=0;
  const cards:string[]=[];
  for(const entry of board.entries) {
    const source=safeSource(entry.source);
    let image='';
    let remote=false;
    if(entry.image&&referenceTypes.includes(entry.image.type)) {
      try {image=await toData(entry.image);} catch {/* A bad local file does not prevent the rest of the board from exporting. */}
    }
    if(!image&&entry.webPreview) {
      image=exportMedia(entry.webPreview)||recovered.get(source)||'';
      if(image){remote=true;online++;}
    }
    if(!image&&(entry.webPreview||entry.image))unavailable++;
    const title=escape(entry.title);
    cards.push('<article class="card">'+(image?
      '<button class="photo" type="button" aria-label="Agrandir : '+title+'"><img src="'+escape(image)+'" alt=""'+(remote?' loading="lazy" decoding="async"':'')+'></button>'+
      '<div class="empty-preview" hidden>Aperçu indisponible. Le lien d’origine est ci-dessous.</div>':
      '<div class="empty-preview">'+(entry.webPreview||entry.image?'Aperçu indisponible':'Lien de référence')+'</div>')+
      '<div class="info"><h2>'+title+'</h2>'+(entry.note?'<p class="note">'+escape(entry.note)+'</p>':'')+
      (entry.credit?'<small>'+escape(entry.credit)+'</small>':'')+
      (source?'<a href="'+escape(source)+'" target="_blank" rel="noopener noreferrer">Source originale</a>':'')+'</div></article>');
  }
  const webNote=online?online+' aperçu'+(online>1?'s':'')+' en ligne · connexion nécessaire pour ces images.':'';
  const warning=unavailable?unavailable+' aperçu'+(unavailable>1?'s':'')+' sans image disponible ; liens conservés lorsqu’ils existent.':'';
  return '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: '+cspImages+'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
    '<title>'+escape(board.title)+' · Planche de références</title><style>'+styles+'</style></head>'+
    '<body><div class="wrap"><header><div class="eyebrow">V STUDIO · PLANCHE D’INSPIRATION</div><h1>'+escape(board.title)+'</h1>'+
    (board.brief?'<p class="brief">'+escape(board.brief)+'</p>':'')+'<p class="meta">'+[
      cards.length+' référence'+(cards.length!==1?'s':''),webNote,warning].filter(Boolean).join(' · ')+'</p></header>'+
    '<main class="mosaic" aria-label="Références">'+cards.join('')+'</main></div>'+
    '<dialog id="viewer" aria-label="Aperçu agrandi"><img alt=""><div class="bar"><span></span><button type="button">Fermer</button></div></dialog>'+
    '<script>'+interactions+'</script></body></html>';
}
