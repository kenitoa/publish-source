import { deserializeExact, serializeExact, checksum, MAX_BACKUP_BYTES } from './codec';
import type { HistoryArchive } from '../domain/history-checkpoint';
import { historyArchiveHash,verifyHistoryArchive } from '../domain/history-checkpoint';

const DATABASE='company-idle-game';
const VERSION=1;
const STORE='records';
const LEASE_MS=8000;
class FutureSaveVersionError extends Error {}
interface StoredGeneration { key:string; revision:number; payload:string; checksum:string; savedAt:number }
interface Lease { key:string; owner:string; expiresAt:number }
interface StoredHistoryArchive { key:string; lineageId:string; epoch:number; sealedAtSeconds:number; payload:string; checksum:string; historyHash:string; bytes:number }

function request<T>(operation:IDBRequest<T>):Promise<T> {
  return new Promise((resolve,reject)=>{operation.onsuccess=()=>resolve(operation.result);operation.onerror=()=>reject(operation.error ?? new Error('저장소 요청에 실패했습니다.'));});
}
function finish(transaction:IDBTransaction):Promise<void> {
  return new Promise((resolve,reject)=>{transaction.oncomplete=()=>resolve();transaction.onabort=()=>reject(transaction.error ?? new Error('저장을 확정하지 못했습니다.'));transaction.onerror=()=>reject(transaction.error ?? new Error('저장소 작업에 실패했습니다.'));});
}
async function abortFailedTransaction(transaction:IDBTransaction,finished:Promise<void>):Promise<void>{
  try{transaction.abort();}catch(error){if(!(error instanceof DOMException&&error.name==='InvalidStateError'))console.error(JSON.stringify({service:'company-idle',operation:'transaction_abort',code:'ABORT_FAILED'}));}
  await finished.catch(()=>undefined);
}

export class SaveStorage {
  private database:IDBDatabase|null=null;
  private lastGoodGeneration:StoredGeneration|null=null;
  readonly owner=crypto.randomUUID();
  revision=0;

  async open():Promise<void> {
    const opening=indexedDB.open(DATABASE,VERSION);
    opening.onupgradeneeded=()=>{
      const database=opening.result;
      if(!database.objectStoreNames.contains(STORE))database.createObjectStore(STORE,{keyPath:'key'});
    };
    this.database=await request(opening);
    this.database.onversionchange=()=>{this.database?.close();this.database=null;};
  }
  private db():IDBDatabase {
    if(!this.database)throw new Error('저장소를 사용할 수 없습니다. 백업을 보관하고 다시 열어 주세요.');
    return this.database;
  }
  async acquire(replaceOwner=false):Promise<boolean> {
    const transaction=this.db().transaction(STORE,'readwrite');const finished=finish(transaction);const store=transaction.objectStore(STORE);
    const current:unknown=await request(store.get('lease'));
    const lease=current as Lease|undefined;
    const allowed=replaceOwner||!lease || lease.owner===this.owner || lease.expiresAt<=Date.now();
    if(allowed)store.put({key:'lease',owner:this.owner,expiresAt:Date.now()+LEASE_MS} satisfies Lease);
    await finished;return allowed;
  }
  async release():Promise<void> {
    if(!this.database)return;
    const transaction=this.database.transaction(STORE,'readwrite');const finished=finish(transaction);const store=transaction.objectStore(STORE);
    const current:unknown=await request(store.get('lease'));const lease=current as Lease|undefined;
    if(lease?.owner===this.owner)store.delete('lease');
    await finished;
  }
  async load(validate?:(state:unknown)=>unknown):Promise<{state:unknown|null;savedAt:number|null;recovered:boolean;deleted:boolean}> {
    const transaction=this.db().transaction(STORE,'readonly');const finished=finish(transaction);const store=transaction.objectStore(STORE);
    const raw:unknown=await request(store.get('current'));
    const prior:unknown=await request(store.get('previous'));
    const deleted:unknown=await request(store.get('deleted'));
    await finished;
    if(raw!==null && typeof raw==='object' && Number.isSafeInteger((raw as StoredGeneration).revision))this.revision=(raw as StoredGeneration).revision;
    for(const [index,value] of [raw,prior].entries()) {
      if(value===undefined)continue;
      if(value===null || typeof value!=='object')continue;
      const record=value as StoredGeneration;
      if(typeof record.payload!=='string' || typeof record.checksum!=='string' || !Number.isSafeInteger(record.revision))continue;
      try {
        if(await checksum(record.payload)!==record.checksum)continue;
        const state=deserializeExact(record.payload);
        if(state!==null&&typeof state==='object'&&(('schemaVersion' in state&&typeof state.schemaVersion==='number'&&state.schemaVersion>2)||('economyVersion' in state&&state.economyVersion!=='1.0'&&state.economyVersion!=='1.1')||('contentVersion' in state&&state.contentVersion!=='1.0'&&state.contentVersion!=='1.1')))throw new FutureSaveVersionError('지원하지 않는 저장·콘텐츠 버전입니다. 원본을 보존했습니다. 이 기록에 맞는 게임으로 열어 주세요.');
        const validated=validate?.(state);
        // CAS always compares the current generation, including if it is damaged.
        this.revision=typeof (raw as StoredGeneration|undefined)?.revision==='number' ? (raw as StoredGeneration).revision : record.revision;
        this.lastGoodGeneration=record;
        return {state:validated??state,savedAt:record.savedAt,recovered:index===1,deleted:false};
      } catch(error) { if(error instanceof FutureSaveVersionError)throw error; /* Preserve both generations; try the previous valid generation. */ }
    }
    if(raw!==undefined || prior!==undefined)throw new Error('저장된 두 세대를 읽을 수 없습니다. 원본을 보존했습니다. 백업을 복구해 주세요.');
    this.revision=0;this.lastGoodGeneration=null;return {state:null,savedAt:null,recovered:false,deleted:deleted!==undefined};
  }
  async save(state:unknown,archive?:HistoryArchive,originalLegacyState?:unknown):Promise<number> {
    const payload=serializeExact(state);
    if(new TextEncoder().encode(payload).length>MAX_BACKUP_BYTES)throw new Error('저장 기록이 8MB 한도를 넘습니다. 직전 정상 저장은 보존했습니다. 추가 지출을 멈추고 기록 보관 방법을 확인해 주세요.');
    // Exact-integer tags add raw JSON nodes. Validate the encoded form against
    // the same decoder before committing, not only its decoded domain tree.
    deserializeExact(payload);
    const hash=await checksum(payload);
    let migrationOriginal:StoredGeneration|undefined;
    if(originalLegacyState!==undefined){
      const originalPayload=serializeExact(originalLegacyState);deserializeExact(originalPayload);
      const raw=JSON.parse(originalPayload) as Record<string,unknown>;
      if(raw.schemaVersion!==1||typeof raw.lineageId!=='string')throw new Error('이전 버전 원본을 확인하지 못했습니다. 복구를 확정하지 않았습니다.');
      migrationOriginal={key:`migration-original-v1:${raw.lineageId}`,revision:0,payload:originalPayload,checksum:await checksum(originalPayload),savedAt:Date.now()};
    }else if(this.lastGoodGeneration){
      const raw=JSON.parse(this.lastGoodGeneration.payload) as Record<string,unknown>;
      if(raw.schemaVersion===1&&typeof raw.lineageId==='string')migrationOriginal={...this.lastGoodGeneration,key:`migration-original-v1:${raw.lineageId}`};
    }
    let archived:StoredHistoryArchive|undefined;
    if(archive){
      if(!verifyHistoryArchive(archive))throw new Error('이력 요약과 원본 거래가 일치하지 않습니다. 현재 저장을 바꾸지 않았습니다.');
      const archivePayload=serializeExact(archive);deserializeExact(archivePayload);
      archived={key:`history:${archive.lineageId}:${archive.epoch}`,lineageId:archive.lineageId,epoch:archive.epoch,sealedAtSeconds:archive.sealedAtSeconds,payload:archivePayload,checksum:await checksum(archivePayload),historyHash:historyArchiveHash(archive),bytes:new TextEncoder().encode(archivePayload).length};
    }
    const transaction=this.db().transaction(STORE,'readwrite');const finished=finish(transaction);const store=transaction.objectStore(STORE);
    try{
    const existing:unknown=await request(store.get('current'));
    const lease:unknown=await request(store.get('lease'));
    const current=existing as StoredGeneration|undefined;
    const currentLease=lease as Lease|undefined;
    if(currentLease?.owner!==this.owner || currentLease.expiresAt<Date.now()) {
      transaction.abort();await finished.catch(()=>undefined);throw new Error('다른 탭이 회사를 운영하고 있습니다. 이 탭의 변경은 저장하지 않았습니다.');
    }
    if((current?.revision ?? 0)!==this.revision) {
      transaction.abort();await finished.catch(()=>undefined);throw new Error('새 저장본이 생겼습니다. 현재 상태를 백업한 뒤 최신 저장을 다시 열어 주세요.');
    }
    const savedAt=Date.now();const nextRevision=this.revision+1;
    // Preserve the first verified v1 payload independently of rolling generations.
    // This is written in the same transaction as the first migrated save.
    if(migrationOriginal){const priorOriginal:unknown=await request(store.get(migrationOriginal.key));if(priorOriginal===undefined)store.put(migrationOriginal);}
    if(this.lastGoodGeneration)store.put({...this.lastGoodGeneration,key:'previous'});
    const generation={key:'current',revision:nextRevision,payload,checksum:hash,savedAt} satisfies StoredGeneration;
    if(archived)store.put(archived);
    store.put(generation);store.delete('deleted');
    store.put({key:'lease',owner:this.owner,expiresAt:savedAt+LEASE_MS} satisfies Lease);
    await finished;this.revision=nextRevision;this.lastGoodGeneration=generation;return savedAt;
    }catch(error){await abortFailedTransaction(transaction,finished);throw error;}
  }
  async deleteCompany(lineageId:string):Promise<void> {
    const transaction=this.db().transaction(STORE,'readwrite');const finished=finish(transaction);const store=transaction.objectStore(STORE);
    try{
    const current=await request(store.get('current')) as StoredGeneration|undefined;
    const lease=await request(store.get('lease')) as Lease|undefined;
    if(lease?.owner!==this.owner || lease.expiresAt<Date.now() || (current?.revision??0)!==this.revision){transaction.abort();await finished.catch(()=>undefined);throw new Error('현재 회사의 쓰기 권한을 확인하지 못했습니다. 삭제하지 않았습니다.');}
    store.delete('current');store.delete('previous');store.delete('rejected-import');
    store.delete(`migration-original-v1:${lineageId}`);
    await new Promise<void>((resolve,reject)=>{const cursor=store.openCursor(IDBKeyRange.bound(`history:${lineageId}:`,`history:${lineageId}:\uffff`));cursor.onerror=()=>reject(cursor.error);cursor.onsuccess=()=>{const item=cursor.result;if(!item){resolve();return;}const row=item.value as StoredHistoryArchive;if(row.lineageId===lineageId)item.delete();item.continue();};});
    store.put({key:'deleted',at:Date.now()});
    await finished;this.revision=0;this.lastGoodGeneration=null;
    }catch(error){await abortFailedTransaction(transaction,finished);throw error;}
  }
  async preserveFailedImport(text:string):Promise<void> {
    // Keep a single diagnostic copy locally, never upload files or user data.
    const transaction=this.db().transaction(STORE,'readwrite');const finished=finish(transaction);
    transaction.objectStore(STORE).put({key:'rejected-import',text:text.slice(0,8*1024*1024),at:Date.now()});await finished;
  }
  async originalMigrationState(lineageId:string):Promise<unknown|null>{
    const transaction=this.db().transaction(STORE,'readonly');const finished=finish(transaction);
    const raw:unknown=await request(transaction.objectStore(STORE).get(`migration-original-v1:${lineageId}`));await finished;
    if(raw===undefined)return null;
    if(raw===null||typeof raw!=='object')throw new Error('이전 버전 원본 형식이 올바르지 않습니다. 원본을 유지했습니다.');
    const generation=raw as StoredGeneration;
    if(typeof generation.payload!=='string'||typeof generation.checksum!=='string'||await checksum(generation.payload)!==generation.checksum)throw new Error('이전 버전 원본 검증값이 다릅니다. 원본을 유지했습니다.');
    return deserializeExact(generation.payload);
  }
  async historyArchives(lineageId:string):Promise<{epoch:number;hash:string;previousHash:string|null;sealedAtSeconds:number;payload:string;bytes:number}[]>{
    const transaction=this.db().transaction(STORE,'readonly');const finished=finish(transaction);const store=transaction.objectStore(STORE);
    const rows:unknown[]=await request(store.getAll());await finished;
    const archives=rows.filter((row):row is StoredHistoryArchive=>row!==null&&typeof row==='object'&&'key' in row&&typeof row.key==='string'&&row.key.startsWith('history:')&&'lineageId' in row&&row.lineageId===lineageId);
    const result=[];
    for(const archive of archives){if(typeof archive.payload!=='string'||await checksum(archive.payload)!==archive.checksum)throw new Error('보관 기록의 검증값이 다릅니다. 기록을 삭제하지 않았습니다.');const decoded=deserializeExact(archive.payload);if(!verifyHistoryArchive(decoded,undefined,archive.historyHash))throw new Error('보관 기록의 원장이 다릅니다. 기록을 삭제하지 않았습니다.');result.push({epoch:archive.epoch,hash:archive.historyHash,previousHash:decoded.previousArchiveHash,sealedAtSeconds:archive.sealedAtSeconds,payload:archive.payload,bytes:archive.bytes});}
    return result.sort((a,b)=>a.epoch-b.epoch);
  }
  async historyCount(lineageId:string):Promise<number>{
    const transaction=this.db().transaction(STORE,'readonly');const finished=finish(transaction);const prefix=`history:${lineageId}:`;let count=0;
    await new Promise<void>((resolve,reject)=>{const request=transaction.objectStore(STORE).openKeyCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'));request.onerror=()=>reject(request.error);request.onsuccess=()=>{const item=request.result;if(!item){resolve();return;}if(typeof item.key==='string'&&/^\d+$/.test(item.key.slice(prefix.length)))count++;item.continue();};});
    await finished;return count;
  }
}
