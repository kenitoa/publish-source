import { describe,it,expect } from 'vitest';
import { createBackup,readBackup,serializeExact,deserializeExact,MAX_BACKUP_BYTES } from './codec';
import { SaveStorage } from './storage';

describe('exact and recoverable save files',()=>{
  it('round-trips large positive, negative and rational integer amounts',async()=>{
    const state={cash:900719925474099312345n,remainder:{numerator:7n,denominator:600000n},signed:-11n,name:'작은 약속',count:4};
    expect(await readBackup(await createBackup(state))).toEqual(state);
  });
  it('rejects altered money without a matching checksum',async()=>{
    const backup:unknown=JSON.parse(await createBackup({cash:123n}));
    const object=backup as Record<string,unknown>;object.payload=serializeExact({cash:999n});
    await expect(readBackup(JSON.stringify(object))).rejects.toThrow('검증값');
  });
  it('refuses future schema versions rather than resetting the company',async()=>{
    const backup=JSON.parse(await createBackup({cash:123n})) as Record<string,unknown>;backup.schemaVersion=3;
    await expect(readBackup(JSON.stringify(backup))).rejects.toThrow('저장 버전');
  });
  it('rejects prototype keys and malformed exact-integer tags',()=>{
    expect(()=>deserializeExact('{"__proto__":{"cash":1}}')).toThrow();
    expect(()=>deserializeExact('{"__exactInteger":"1e12"}')).toThrow();
    expect(()=>deserializeExact('{"__exactInteger":"123","other":4}')).toThrow();
  });
  it('rejects an oversized exported envelope even when its raw payload fits',async()=>{
    const state={lines:Array<string>(60000).fill('"'.repeat(60))};
    expect(new TextEncoder().encode(serializeExact(state)).length).toBeLessThan(MAX_BACKUP_BYTES);
    await expect(createBackup(state)).rejects.toThrow('8MB');
  });
  it('refuses an unreadable oversized new generation before any database write',async()=>{
    const storage=new SaveStorage();
    await expect(storage.save({overflow:'x'.repeat(MAX_BACKUP_BYTES)})).rejects.toThrow('8MB');
  });
  it('validates raw bigint tag nodes before export or commit even below 8MB',async()=>{
    const state={values:Array<bigint>(100000).fill(1n)};
    expect(new TextEncoder().encode(serializeExact(state)).length).toBeLessThan(MAX_BACKUP_BYTES);
    await expect(createBackup(state)).rejects.toThrow('구조');
    await expect(new SaveStorage().save(state)).rejects.toThrow('구조');
  });
});
