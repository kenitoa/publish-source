export interface OfficePoint { x: number; y: number }
export interface OfficeSpot extends OfficePoint { width: number; pedestal?: boolean }
interface OfficeLayout {
  floor: readonly OfficePoint[];
  stations: readonly OfficePoint[];
  founder: OfficePoint;
  coordinator: OfficePoint;
  displays: readonly OfficePoint[];
  wall: OfficePoint;
}
const points = (...values: readonly [number, number][]): OfficePoint[] => values.map(([x, y]) => ({ x, y }));
/** Anchors measured against the six authored shells; normalized to the image, not the viewport. */
const layouts: readonly OfficeLayout[] = [
  { floor: points([.10,.57],[.53,.98],[.92,.67],[.38,.34]), stations: points([.30,.69],[.53,.58],[.74,.68]), founder: {x:.49,y:.88}, coordinator:{x:.61,y:.83}, displays:points([.21,.59],[.80,.66],[.39,.55],[.24,.68],[.76,.76]), wall:{x:.52,y:.28} },
  { floor: points([.04,.55],[.52,.98],[.98,.65],[.38,.31]), stations: points([.30,.69],[.53,.58],[.74,.68]), founder: {x:.49,y:.88}, coordinator:{x:.61,y:.83}, displays:points([.17,.58],[.85,.65],[.39,.52],[.19,.68],[.79,.76]), wall:{x:.52,y:.28} },
  { floor: points([.04,.55],[.52,.98],[.98,.65],[.38,.31]), stations: points([.30,.69],[.53,.58],[.74,.68]), founder: {x:.49,y:.88}, coordinator:{x:.61,y:.83}, displays:points([.17,.58],[.85,.65],[.39,.52],[.19,.68],[.79,.76]), wall:{x:.52,y:.28} },
  { floor: points([.03,.56],[.39,.88],[.64,.88],[.98,.58],[.43,.32]), stations: points([.30,.66],[.53,.58],[.74,.65]), founder: {x:.47,y:.81}, coordinator:{x:.61,y:.78}, displays:points([.17,.57],[.85,.60],[.39,.53],[.23,.68],[.78,.73]), wall:{x:.52,y:.28} },
  { floor: points([.03,.53],[.42,.81],[.60,.90],[.98,.62],[.35,.30]), stations: points([.30,.65],[.53,.58],[.74,.64]), founder: {x:.49,y:.79}, coordinator:{x:.63,y:.78}, displays:points([.17,.54],[.85,.60],[.39,.52],[.24,.64],[.80,.71]), wall:{x:.52,y:.29} },
  { floor: points([.032,.46],[.56,.94],[.97,.68],[.36,.19]), stations: points([.30,.65],[.53,.58],[.74,.65]), founder: {x:.53,y:.85}, coordinator:{x:.64,y:.80}, displays:points([.20,.52],[.85,.63],[.39,.50],[.23,.59],[.79,.73]), wall:{x:.53,y:.29} },
];
export function officeLayout(stage: number): OfficeLayout { return layouts[Math.min(6,Math.max(1,Math.trunc(stage)))-1]!; }
export function insideOfficeFloor(stage: number, point: OfficePoint): boolean {
  const polygon = officeLayout(stage).floor;
  let inside = false;
  for (let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const a=polygon[i]!; const b=polygon[j]!;
    if ((a.y>point.y)!==(b.y>point.y) && point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
  }
  return inside;
}
/** Keep both feet and their shadow inside the floor, including the walking displacement. */
export function floorAnchor(stage: number, candidate: OfficePoint, marginX=.025): OfficePoint {
  const safe = (p:OfficePoint) => [p,{x:p.x-marginX,y:p.y},{x:p.x+marginX,y:p.y},{x:p.x,y:p.y+.016}].every(value=>insideOfficeFloor(stage,value));
  if (safe(candidate)) return candidate;
  const center={x:.53,y:.65};
  for(let step=1;step<=20;step++) {
    const t=step/20; const p={x:candidate.x+(center.x-candidate.x)*t,y:candidate.y+(center.y-candidate.y)*t};
    if(safe(p))return p;
  }
  return center;
}
export function staffAnchor(stage: number, department: number, index: number, walkingProgress: number): OfficePoint {
  const station=officeLayout(stage).stations[department]??officeLayout(stage).stations[0]!;
  return floorAnchor(stage,{x:station.x+(index%2?.07:-.025)+walkingProgress*.018,y:station.y+.025+Math.floor(index/2)*.065+walkingProgress*.012});
}
export function decorationSpot(stage:number,slot:number,assetId:string,frame:number): OfficeSpot|null {
  const layout=officeLayout(stage);
  const wallArt=assetId==='TEAM01'||(assetId==='AT03'&&[0,2,3,5,8].includes(frame));
  if(slot===2&&wallArt)return {...layout.wall,width:.095};
  if(slot===5)return {...layout.stations[1]!,y:layout.stations[1]!.y-.04,width:assetId==='AT11'?.055:.045};
  const candidate=layout.displays[slot]; if(!candidate)return null;
  const width=assetId==='AT11'?.12:frame===7?.065:.075;
  return {...floorAnchor(stage,candidate,width*.45),width,pedestal:wallArt};
}
