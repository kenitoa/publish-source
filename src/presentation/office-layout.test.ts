import { describe, expect, it } from 'vitest';
import { decorationSpot, floorAnchor, insideOfficeFloor, officeLayout, staffAnchor } from './office-layout';

describe('authored office floor placement',()=>{
  it.each([1,2,3,4,5,6])('keeps the founder, coordinator and all twelve moving staff inside stage %i',stage=>{
    const layout=officeLayout(stage);
    const anchors=[floorAnchor(stage,layout.founder),floorAnchor(stage,layout.coordinator)];
    for(let department=0;department<3;department++)for(let member=0;member<4;member++)for(const progress of [0,.5,1])anchors.push(staffAnchor(stage,department,member,progress));
    for(const anchor of anchors)for(const point of [anchor,{x:anchor.x-.025,y:anchor.y},{x:anchor.x+.025,y:anchor.y},{x:anchor.x,y:anchor.y+.016}])expect(insideOfficeFloor(stage,point)).toBe(true);
  });
  it('displays a desk on the floor instead of suspending it on a wall, and scales a desk ornament',()=>{
    for(const stage of [1,2,3,4,5,6])for(const slot of [0,1,2,3,4]){
      const spot=decorationSpot(stage,slot,'AT11',0)!;
      expect(spot.width).toBe(.12);expect(insideOfficeFloor(stage,spot)).toBe(true);
    }
    expect(decorationSpot(6,5,'AT11',0)?.width).toBe(.055);
    expect(decorationSpot(6,2,'AT03',3)).toMatchObject({...officeLayout(6).wall,width:.095});
    expect(decorationSpot(6,0,'AT03',3)?.pedestal).toBe(true);
    expect(decorationSpot(6,6,'AT03',7)).toBeNull();
  });
});
