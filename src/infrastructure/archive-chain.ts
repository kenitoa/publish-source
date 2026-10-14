interface ArchiveIdentity { epoch: number; hash: string; previousHash: string | null }
export function describeArchiveChain(archives: readonly ArchiveIdentity[], currentEpoch: number, currentHash: string | null): {
  localEpochs: number[]; missingEpochRanges: [number, number][]; brokenLinks: number[]; currentCheckpointLinked: boolean; complete: boolean;
} {
  const sorted = [...archives].sort((a, b) => a.epoch - b.epoch); const missing: [number, number][] = []; const broken: number[] = []; let next = 1;
  for (const [index, archive] of sorted.entries()) {
    if (archive.epoch > next) missing.push([next, archive.epoch - 1]);
    const previous = sorted[index - 1];
    if (archive.epoch < next || archive.epoch === 1 && archive.previousHash !== null || previous && previous.epoch === archive.epoch - 1 && archive.previousHash !== previous.hash) broken.push(archive.epoch);
    next = Math.max(next, archive.epoch + 1);
  }
  if (next <= currentEpoch) missing.push([next, currentEpoch]);
  const last = sorted.at(-1); const linked = currentEpoch === 0 ? sorted.length === 0 && currentHash === null : last?.epoch === currentEpoch && last.hash === currentHash;
  return { localEpochs: sorted.map(item => item.epoch), missingEpochRanges: missing, brokenLinks: broken, currentCheckpointLinked: linked, complete: missing.length === 0 && broken.length === 0 && linked };
}
