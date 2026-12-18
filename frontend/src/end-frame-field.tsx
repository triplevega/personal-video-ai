import { useEffect, useState } from 'react';
import { Icon } from './icons';

const EXTENSION = 'https://github.com/stduhpf/ComfyUI--Wan22FirstLastFrameToVideoLatent';

export function EndFrameField({file, disabled, onChange}:{
  file: File | null; disabled: boolean; onChange: (value: File | null) => void;
}) {
  const [url,setUrl]=useState('');
  useEffect(()=>{
    if(!file){setUrl('');return;}
    const source=URL.createObjectURL(file);
    setUrl(source);
    return ()=>URL.revokeObjectURL(source);
  },[file]);
  return <div className="field">
    <div className="field-label">Image de fin <span className="optional">Facultative</span></div>
    <input className="visually-hidden image-input" id="wan-end-image" aria-label="Image de fin"
      type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled}
      onChange={event=>{const value=event.currentTarget.files?.[0]??null;event.currentTarget.value='';if(value)onChange(value);}} />
    <div className="image-row">
      <label htmlFor="wan-end-image" className="image-picker">
        {file&&url?<img src={url} alt=""/>:<span className="image-symbol"><Icon name="image" size={18}/></span>}
        <span><strong>{file?.name??'Choisir l’image de fin'}</strong>
          <small>{file?'Cliquer pour remplacer':'PNG, JPEG ou WebP · 10 Mo max.'}</small></span>
      </label>
      {file&&<button type="button" className="icon-btn image-remove" aria-label="Retirer l’image de fin"
        disabled={disabled} onClick={()=>onChange(null)}><Icon name="close" size={16}/></button>}
    </div>
    <p className="field-note">Wan utilise les deux images comme repères, sans garantir une dernière image identique.
      Ce mode local demande <a href={EXTENSION} target="_blank" rel="noreferrer">l’extension ComfyUI Wan22FirstLastFrameToVideoLatent</a>.</p>
  </div>;
}
