import { forwardRef, useId } from 'react';
import { universes, views } from './character-concept';
import type { Character, View } from './character-concept';

function Figure({ value, view }: { value:Character; view:View }) {
  const { coat, dark, accent, pants } = value.palette;
  const skin = value.skin;
  const hair = value.hairColor.hex;
  const front = view === 'front', side = view === 'side', back = view === 'back';
  const faceLine = skin === '#552D25' || skin === '#794731' ? '#FFDBBD' : '#312C31';
  const sw = side ? '.77' : String(value.formScale);
  return <g transform={`translate(84 0) scale(${sw} 1)`} strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="0" cy="228" rx={side ? 23 : 36} ry="4" fill="#060E19" opacity=".54" />
    {side ? <>
      <path d="M-17 138h29l8 60-8 21H-6l-7-46-5 41h-17l5-54Z" fill={pants} stroke="#101B29" strokeWidth="2"/>
      <path d="M-34 209h15l8 9v8h-25zm26 2H9l15 7v8H-9z" fill="#111E2B"/>
    </> : <>
      <path d="M-28 139H27l-1 35-5 43H6l-5-51H-2L-9 217H-25l-4-48Z" fill={pants} stroke="#101B29" strokeWidth="2"/>
      <path d="M-25 210h16l2 15h-26v-5l7-4zm32 0h17l2 6 8 4v5H7z" fill="#111E2B"/>
      <path d="M-25 224h17m16 0h24" stroke={accent} strokeWidth="1.5" opacity=".7"/>
    </>}
    {side ? <>
      <path d="M-8 73 11 76l13 17-8 43-26 16-18-8 1-52Z" fill={coat} stroke="#152232" strokeWidth="2"/>
      <path d="M-8 75 13 83 1 101-23 89z" fill={dark}/>
      <path d="M-12 99q13-8 15 9l-3 32-9 10-10-5 4-36z" fill={dark} stroke="#172636" strokeWidth="1.5"/>
      <path d="M-9 143l8 2-1 12-10 4-4-7z" fill={skin}/>
      <path d="M10 109h7M2 132h10" stroke={accent} strokeWidth="2"/>
    </> : <>
      <path d="M-22 75-38 87-48 141l13 7 11-27-4 23q28 10 55 0l-3-24 10 26 15-6-10-53-16-12Z" fill={coat} stroke="#142331" strokeWidth="2"/>
      <path d="M-46 137l13 5-2 12-9 5-7-5zm81 5 12-5 4 15-6 7-8-4Z" fill={skin} stroke="#172A33" strokeWidth="1.2"/>
      <path d="M-20 76 0 94 21 76 14 84 1 94-13 87Z" fill={accent}/>
      {front ? <>
        <path d="M0 94v51m-24-20h15m17 0h15" stroke={dark} strokeWidth="2.2"/>
        <path d="M-38 108l9 3m59 0 9-3M-14 145l10 2m9 0 10-2" stroke={accent} strokeWidth="2"/>
      </> : <>
        <path d="M-23 89q23 13 45 0M-25 137q27 10 51 0" fill="none" stroke={dark} strokeWidth="2"/>
        <path d="M-17 88q17 25 35-1L8 76H-7Z" fill={dark} opacity=".92"/>
      </>}
    </>}
    {value.gear === 'satchel' && (side ? <path d="M-24 87q-11 0-13 12l-4 27q1 7 11 7h14l4-15-6-26Z" fill={accent} stroke="#1B2F3A" strokeWidth="2"/> : <>
      <path d={back ? "M21 82l-37 47" : "M-22 82l39 48"} stroke={accent} strokeWidth="4"/>
      <rect x={back?-27:13} y="123" width="21" height="22" rx="4" fill={accent} stroke={dark} strokeWidth="1.8"/>
      <path d={back ? "M-26 130h19" : "M14 130h19"} stroke={dark} strokeWidth="1.6"/>
    </>)}
    {value.gear === 'badge' && <path d={side ? "M9 96l6 10H4Z" : back ? "M0 104l10 18H-10Z" : "M-14 99l5 8h-10Z"} fill={accent} stroke={dark} strokeWidth="1"/>}
    <path d={side ? "M-6 61h14l3 15-8 6-14-6Z" : "M-9 61H9l3 16-12 6-12-6Z"} fill={skin} />
    {side ? <>
      <path d="M-18 29q13-14 30-7l10 8v12l7 8-7 4v8q-8 9-17 10l-18-5-9-23Z" fill={skin} stroke="#162636" strokeWidth="1.5"/>
      <path d="M17 44h3m-1 15h4" stroke={faceLine} strokeWidth="1.4"/>
    </> : <>
      <ellipse cx="-21" cy="49" rx="4" ry="6" fill={skin}/><ellipse cx="21" cy="49" rx="4" ry="6" fill={skin}/>
      <path d="M-21 34q4-14 22-16 19 4 21 17l-2 18q-4 17-19 20-18-2-22-20Z" fill={skin} stroke="#18283A" strokeWidth="1.5"/>
      {front && <path d="M-10 46h3m14 0h3m-13 13q3 2 6 0" stroke={faceLine} strokeWidth="1.55" fill="none"/>}
    </>}
    <path d={side ? "M-22 49Q-28 20-3 17q21-2 26 15l-14-4-8 12H-6l-3 13-9 10Z" : back ? "M-22 48Q-27 21 0 17q26 0 23 25l-4 16L7 67H-7l-13-9Z" : "M-23 48Q-25 19 0 17q24 0 23 24l-4 4-5-13q-16 5-24-4l-7 18Z"} fill={hair} stroke="#152232" strokeWidth="1.8"/>
    {value.hair === 'waves' && <path d={side ? "M-21 29q-17 27 3 35l-1-12 3-10Z" : "M-22 29q-15 17-6 29l8 6-2-14 2-11m42-10q15 17 6 29l-8 6 2-14-2-11"} fill={hair}/>}
    {value.hair === 'braid' && <path d={side ? "M-19 48q-21 10-15 28l-5 8 8 8q17-13 12-24l8-14Z" : back ? "M-10 59q-8 11 1 18l-3 11 10 12 9-8-3-13q7-11-2-20Z" : "M19 48q13 11 8 24l4 14-7 10-8-11 3-13-7-12Z"} fill={hair} stroke="#152232" strokeWidth="1.4"/>}
    {value.hair === 'bun' && <circle cx={side?-13:3} cy="15" r="9" fill={hair} stroke="#152232" strokeWidth="1.3"/>}
    {value.gear === 'goggles' && (front ? <g fill="#203547" fillOpacity=".85" stroke={accent} strokeWidth="2"><circle cx="-10" cy="46" r="7"/><circle cx="10" cy="46" r="7"/><path d="M-3 46h6"/></g> : <path d={side ? "M5 45h11q9-8 10 1-1 9-7 4" : "M-21 45q21 4 42 0"} fill="none" stroke={accent} strokeWidth="2"/>)}
    {value.gear === 'scarf' && <path d={side ? "M-16 68q18 5 30 1l4 8-20 8-21-9 2 16-8-5 5-15z" : "M-15 68Q0 77 17 68l3 11-17 7 10 15-10 8-9-23-15-9Z"} fill={accent} stroke={dark} strokeWidth="1.3"/>}
  </g>;
}

export const CharacterArt = forwardRef<SVGSVGElement,{ value:Character }>(function CharacterArt({ value }, ref) {
  const uid=useId();
  return <svg ref={ref} xmlns="http://www.w3.org/2000/svg" width="668" height="342" viewBox="0 0 668 342" className="character-art" role="img" aria-labelledby={uid}>
    <title id={uid}>{value.name} : croquis de face, de profil et de dos.</title>
    <rect width="668" height="342" fill="#111B29" rx="12"/>
    <text x="20" y="23" fill="#AEBFD3" fontFamily="sans-serif" fontSize="10" fontWeight="bold" letterSpacing="2">ÉTUDE DE PERSONNAGE</text>
    <text x="20" y="51" fill="#E5F0F6" fontFamily="sans-serif" fontSize="23" fontWeight="bold">{value.name}</text>
    <text x="646" y="22" textAnchor="end" fill="#9FD9C8" fontFamily="monospace" fontSize="10">{value.code}</text>
    <text x="646" y="47" textAnchor="end" fill="#B5C5D8" fontFamily="sans-serif" fontSize="11">{universes[value.setting].toUpperCase()}</text>
    {views.map((view,index) => <g key={view.key} transform={`translate(${20+211*index} 64)`}>
      <rect width="205" height="258" rx="7" fill="#192639" stroke="#394B62"/>
      {[42,90,138,186,228].map(y => <path key={y} d={`M11 ${y}h183`} stroke="#324356" strokeWidth="1" strokeDasharray="3 5"/>)}
      <g transform="translate(21 1)"><Figure value={value} view={view.key}/></g>
      <text x="102.5" y="248" textAnchor="middle" fill="#D6E4EE" fontFamily="sans-serif" fontSize="10" fontWeight="bold" letterSpacing="2">{view.label.toUpperCase()}</text>
    </g>)}
  </svg>;
});
