export interface ClockState { wallAnchorMs:number; simulationSeconds:number }
export interface ClockAdvance { seconds:number; actualGapMs:number; discardedSeconds:number; nextAnchorMs:number; backwards:boolean }
export function elapsedCompanyTime(clock:ClockState,nowMs:number):ClockAdvance {
  if(!Number.isSafeInteger(nowMs) || nowMs<0)throw new Error('유효하지 않은 현재 시각입니다.');
  if(nowMs<clock.wallAnchorMs)return {seconds:0,actualGapMs:0,discardedSeconds:0,nextAnchorMs:clock.wallAnchorMs,backwards:true};
  const gap=nowMs-clock.wallAnchorMs;
  const elapsed=Math.floor(gap/1000);
  return {seconds:Math.min(elapsed,86400),actualGapMs:gap,discardedSeconds:Math.max(0,elapsed-86400),nextAnchorMs:elapsed>86400 ? nowMs : clock.wallAnchorMs+elapsed*1000,backwards:false};
}
