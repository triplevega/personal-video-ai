import {useState} from 'react';
import {Icon} from './icons';
import {safeSource} from './reference-library';

/** A fixed-provider local preview, without changing the saved reference. */
export function ReferencePreview({src,source,large=false,direct=false,retry=0}:{src:string;source:string;large?:boolean;direct?:boolean;retry?:number}) {
  const local='/api/references/preview?'+new URLSearchParams({preview:src,source,...(retry?{retry:String(retry)}:{})});
  const address=direct?safeSource(src):local;
  return <PreviewImage key={address} address={address} large={large}/>;
}

function PreviewImage({address,large}:{address:string;large:boolean}) {
  const [failed,setFailed]=useState(false);
  return failed||!address
    ? <span className="ref-discover-unavailable"><Icon name="image" size={22}/> Aperçu en ligne indisponible</span>
    : <img className={large?'ref-large-image':'ref-web-image'} src={address} alt="" loading={large?'eager':'lazy'} decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>;
}
