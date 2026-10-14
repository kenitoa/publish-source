import { describe,it,expect } from 'vitest';
import { elapsedCompanyTime } from './clock';

describe('shared company wall clock',()=>{
  it('recognizes at most 24 hours and consumes the discarded interval',()=>{
    const first=elapsedCompanyTime({wallAnchorMs:100000,simulationSeconds:0},100000+7*86400000);
    expect(first.seconds).toBe(86400);expect(first.discardedSeconds).toBe(144*3600);
    const repeat=elapsedCompanyTime({wallAnchorMs:first.nextAnchorMs,simulationSeconds:first.seconds},100000+7*86400000);
    expect(repeat.seconds).toBe(0);
  });
  it('keeps the credited anchor after a backward clock jump',()=>{
    const result=elapsedCompanyTime({wallAnchorMs:5000,simulationSeconds:5},4000);
    expect(result.seconds).toBe(0);expect(result.backwards).toBe(true);expect(result.nextAnchorMs).toBe(5000);
  });
  it('preserves fractional real seconds until the next boundary',()=>{
    const result=elapsedCompanyTime({wallAnchorMs:1000,simulationSeconds:0},2999);
    expect(result.seconds).toBe(1);expect(result.nextAnchorMs).toBe(2000);
    expect(elapsedCompanyTime({wallAnchorMs:result.nextAnchorMs,simulationSeconds:1},3000).seconds).toBe(1);
  });
  it('rejects invalid wall timestamps',()=>{
    expect(()=>elapsedCompanyTime({wallAnchorMs:0,simulationSeconds:0},NaN)).toThrow();
  });
});
