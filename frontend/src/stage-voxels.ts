export const minCell=-7;
export const maxCell=7;
export const maxLayer=5;
export const blockLimit=900;
export const blockStyles={
  stone:{label:'Pierre',color:'#838d8f',top:'#99a39e',rough:.88},
  concrete:{label:'Béton',color:'#a7aaa4',top:'#c0bdb0',rough:.86},
  brick:{label:'Brique',color:'#a9624f',top:'#b87960',rough:.88},
  wood:{label:'Bois',color:'#916c44',top:'#b19467',rough:.76},
  slate:{label:'Métal',color:'#526d7d',top:'#79919a',rough:.35},
  ground:{label:'Terre',color:'#705b45',top:'#9b8364',rough:.95},
  grass:{label:'Herbe',color:'#625744',top:'#718c59',rough:.94},
} as const;
export type BlockKind=keyof typeof blockStyles;
export type Cell={x:number;z:number};
export type Block={x:number;y:number;z:number;kind:BlockKind};
export type VoxelMap=Record<string,BlockKind>;
export type BuildTool='put'|'erase'|'rectangle'|'wall'|'pick';
export const blockKey=(x:number,y:number,z:number)=>`${x},${y},${z}`;
export function validCell(cell:Cell) {
  return Number.isInteger(cell.x)&&Number.isInteger(cell.z)&&cell.x>=minCell&&cell.x<=maxCell&&cell.z>=minCell&&cell.z<=maxCell;
}
export function normalizeVoxels(value:unknown):VoxelMap {
  if(!value||typeof value!=='object'||Array.isArray(value))return {};
  const v:VoxelMap={};
  let count=0;
  for(const [key,material] of Object.entries(value)){
    if(count>=blockLimit)break;
    if(typeof material!=='string'||!Object.hasOwn(blockStyles,material))continue;
    const [x,y,z]=key.split(',').map(Number);
    if(!validCell({x,z})||!Number.isInteger(y)||y<0||y>maxLayer||key!==blockKey(x,y,z))continue;
    v[key]=material as BlockKind;count++;
  }
  return v;
}
export function blockList(map:VoxelMap):Block[] {
  return Object.entries(map).map(([key,kind])=>{
    const [x,y,z]=key.split(',').map(Number);return {x,y,z,kind};
  });
}
export function pathCells(a:Cell,b:Cell):Cell[] {
  let x=a.x,z=a.z;
  const dx=Math.abs(b.x-x),dz=Math.abs(b.z-z),sx=x<b.x?1:-1,sz=z<b.z?1:-1;
  let error=dx-dz;
  const result:Cell[]=[];
  for(let i=0;i<32;i++){
    result.push({x,z});
    if(x===b.x&&z===b.z)break;
    const e=error*2;
    if(e>-dz){error-=dz;x+=sx;}
    if(e<dx){error+=dx;z+=sz;}
  }
  return result;
}
export function rectangleCells(a:Cell,b:Cell):Cell[] {
  const result:Cell[]=[];
  for(let z=Math.min(a.z,b.z);z<=Math.max(a.z,b.z);z++){
    for(let x=Math.min(a.x,b.x);x<=Math.max(a.x,b.x);x++)result.push({x,z});
  }
  return result;
}
export function editVoxels(original:VoxelMap,cells:Cell[],layer:number,kind:BlockKind|null,height=1):{value:VoxelMap;limited:boolean} {
  let value=original,count=Object.keys(original).length,limited=false;
  for(const {x,z} of cells){
    if(!validCell({x,z}))continue;
    for(let y=layer;y<Math.min(layer+height,maxLayer+1);y++){
      const key=blockKey(x,y,z),before=value[key];
      if(kind===null){
        if(!before)continue;
        if(value===original)value={...original};
        delete value[key];count--;
      }else if(kind!==before){
        if(!before&&count>=blockLimit){limited=true;continue;}
        if(value===original)value={...original};
        value[key]=kind;
        if(!before)count++;
      }
    }
  }
  return {value,limited};
}
