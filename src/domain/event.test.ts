import { describe, expect, it } from 'vitest';
import { applyEventCommand, createEventState, eventLayoutCapacity, moveEventCard, validateEventState } from './event';
import type { EventCommand, EventState } from './event';

function play(commands: EventCommand[], act = 4): EventState {
  let state = createEventState();
  commands.forEach((command, index) => { const receipt = applyEventCommand(state, command, act, `r${index}`); expect(receipt.result.ok).toBe(true); state = receipt.state; });
  return state;
}
describe('independent archived events', () => {
  it('locks by actual act and never creates two active projects', () => {
    expect(applyEventCommand(createEventState(), { type: 'start', eventId: 'EV01' }, 1, 'lock').result.ok).toBe(false);
    const state = play([{ type: 'start', eventId: 'EV01' }, { type: 'start', eventId: 'EV02' }]);
    expect(state.projects.EV01.status).toBe('PAUSED'); expect(state.activeId).toBe('EV02');
  });
  it('EV01 uses 9 sandbox points and preserves one-time rewards on restart', () => {
    const commands: EventCommand[] = [{ type: 'start', eventId: 'EV01' }, { type: 'upgrade', department: 'development' }, { type: 'upgrade', department: 'development' }, { type: 'upgrade', department: 'delivery' }, { type: 'compare' }, { type: 'save' }, { type: 'claim', eventId: 'EV01' }];
    const state = play(commands); expect(state.projects.EV01.points).toBe(0); expect(state.projects.EV01.capacity).toEqual({ sales: 4, development: 4, delivery: 4 });
    expect(state.ownedRewardIds).toHaveLength(2);
    const next = applyEventCommand(state, { type: 'restart', eventId: 'EV01' }, 4, 'again').state;
    expect(next.projects.EV01.points).toBe(9); expect(next.ownedRewardIds).toEqual(state.ownedRewardIds);
  });
  it('EV02 needs two different applied purposes, not just preview', () => {
    let state = play([{ type: 'start', eventId: 'EV02' }, { type: 'compare' }, { type: 'apply-product', product: 'C', goal: 'result' }]);
    expect(applyEventCommand(state, { type: 'save' }, 4, 'early').result.ok).toBe(false);
    state = applyEventCommand(state, { type: 'apply-product', product: 'A', goal: 'count' }, 4, 'other').state;
    expect(applyEventCommand(state, { type: 'save' }, 4, 'save').state.projects.EV02.status).toBe('COMPLETED');
  });
  it('EV03 swaps rather than duplicates cards and compares without applying', () => {
    const correct = { guide: 'sales', maker: 'development', connector: 'delivery' } as const;
    const swapped = moveEventCard(correct, 'guide', 'development');
    expect(swapped).toEqual({ guide: 'development', maker: 'sales', connector: 'delivery' });
    expect(eventLayoutCapacity(correct)).toEqual({ sales: 6, development: 6, delivery: 6 });
    const state = play([{ type: 'start', eventId: 'EV03' }, { type: 'apply-layout', layout: correct }, { type: 'compare', layout: swapped }, { type: 'save' }]);
    expect(state.projects.EV03.layout).toEqual(correct); expect(state.projects.EV03.status).toBe('COMPLETED');
  });
  it('idempotent commands do not charge points twice', () => {
    const start = play([{ type: 'start', eventId: 'EV01' }]);
    const command: EventCommand = { type: 'upgrade', department: 'development' };
    const once = applyEventCommand(start, command, 4, 'once');
    const twice = applyEventCommand(once.state, command, 4, 'once');
    expect(twice.state.projects.EV01.points).toBe(6); expect(twice.result).toEqual(once.result);
    expect(applyEventCommand(twice.state, { type: 'upgrade', department: 'sales' }, 4, 'once').result.code).toBe('REQUEST_CONFLICT');
    expect(start.projects.EV01.points).toBe(9);
  });
  it('restores complete, claimed and replaying archives without duplicating rewards',()=>{
    const completed=play([{type:'start',eventId:'EV02'},{type:'compare'},{type:'apply-product',product:'C',goal:'result'},{type:'apply-product',product:'A',goal:'count'},{type:'save'},{type:'claim',eventId:'EV02'}]);
    expect(validateEventState(completed)).toBe(true);
    const replay=applyEventCommand(completed,{type:'restart',eventId:'EV02'},4,'replay').state;
    expect(validateEventState(replay)).toBe(true);expect(replay.ownedRewardIds).toHaveLength(2);
    const gift=structuredClone(replay);gift.ownedRewardIds.push('cash_10000');expect(validateEventState(gift)).toBe(false);
    const badPoints=structuredClone(replay);badPoints.projects.EV01.points=12;expect(validateEventState(badPoints)).toBe(false);
    const two=structuredClone(replay);two.projects.EV01.status='ACTIVE';expect(validateEventState(two)).toBe(false);
  });
  it('rejects duplicated cards and false completion facts in a recovered event',()=>{
    const state=play([{type:'start',eventId:'EV03'}]);expect(validateEventState(state)).toBe(true);
    const duplicate=structuredClone(state);duplicate.projects.EV03.layout={guide:'sales',maker:'sales',connector:'delivery'};expect(validateEventState(duplicate)).toBe(false);
    const forged=structuredClone(state);forged.projects.EV03.status='COMPLETED';forged.activeId=null;forged.projects.EV03.completedCount=1;expect(validateEventState(forged)).toBe(false);
    expect(validateEventState({})).toBe(false);
  });
});
