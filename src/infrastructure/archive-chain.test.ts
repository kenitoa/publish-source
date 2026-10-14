import { describe, expect, it } from 'vitest';
import { describeArchiveChain } from './archive-chain';
describe('archive inventory distinguishes partial migrations from a complete chain', () => {
  it('recognizes every epoch and the actual hot checkpoint hash', () => {
    expect(describeArchiveChain([{ epoch: 1, hash: 'one', previousHash: null }, { epoch: 2, hash: 'two', previousHash: 'one' }], 2, 'two').complete).toBe(true);
  });
  it('marks imported partial histories and gaps without treating missing files as deleted game rights', () => {
    const result = describeArchiveChain([{ epoch: 4, hash: 'four', previousHash: 'three' }, { epoch: 6, hash: 'six', previousHash: 'five' }], 7, 'seven');
    expect(result.missingEpochRanges).toEqual([[1, 3], [5, 5], [7, 7]]); expect(result.complete).toBe(false); expect(result.currentCheckpointLinked).toBe(false);
  });
  it('detects a broken adjacent link or swapped final checkpoint', () => {
    const result = describeArchiveChain([{ epoch: 1, hash: 'one', previousHash: null }, { epoch: 2, hash: 'two', previousHash: 'changed' }], 2, 'wrong');
    expect(result.brokenLinks).toEqual([2]); expect(result.currentCheckpointLinked).toBe(false); expect(result.complete).toBe(false);
  });
});
