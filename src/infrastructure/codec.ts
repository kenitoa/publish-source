export const SAVE_FORMAT = 'company-idle-save';
export const SAVE_VERSION = 2;
export const MAX_BACKUP_BYTES = 8 * 1024 * 1024;

export interface BackupEnvelope {
  format: typeof SAVE_FORMAT;
  schemaVersion: number;
  economyVersion: string;
  contentVersion: string;
  exportedAt: string;
  checksum: string;
  payload: string;
}
export function serializeExact(value: unknown): string {
  return JSON.stringify(value,(_key,item: unknown) => typeof item === 'bigint' ? { __exactInteger: item.toString() } : item);
}

function inspect(value: unknown,depth=0,budget={nodes:0}): void {
  budget.nodes+=1;
  if (budget.nodes>200000 || depth>64) throw new Error('저장 파일의 구조가 너무 큽니다.');
  if (typeof value==='number' && !Number.isFinite(value)) throw new Error('유효하지 않은 숫자가 있습니다.');
  if (typeof value==='string' && value.length>200000) throw new Error('저장 항목의 길이가 너무 깁니다.');
  if (Array.isArray(value)) {for(const item of value)inspect(item,depth+1,budget);return;}
  if (value!==null && typeof value==='object') {
    for(const [key,item] of Object.entries(value)) {
      if (['__proto__','constructor','prototype'].includes(key)) throw new Error('지원하지 않는 저장 항목입니다.');
      inspect(item,depth+1,budget);
    }
  }
}

export function deserializeExact(text:string): unknown {
  if (new TextEncoder().encode(text).length>MAX_BACKUP_BYTES) throw new Error('백업 파일은 8MB 이하만 읽을 수 있습니다.');
  const raw:unknown=JSON.parse(text);
  inspect(raw);
  return JSON.parse(text,(_key,item: unknown):unknown => {
    if (item!==null && typeof item==='object' && !Array.isArray(item) && Object.hasOwn(item,'__exactInteger')) {
      const object=item as Record<string,unknown>;
      if (Object.keys(object).length!==1 || typeof object.__exactInteger!=='string' || !/^-?\d{1,128}$/.test(object.__exactInteger)) throw new Error('정수 저장 형식이 올바르지 않습니다.');
      return BigInt(object.__exactInteger);
    }
    return item;
  }) as unknown;
}

export async function checksum(text:string): Promise<string> {
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
export async function createBackup(state:unknown):Promise<string> {
  const payload=serializeExact(state);
  deserializeExact(payload);
  const version = state !== null && typeof state === 'object' ? state as Record<string, unknown> : {};
  const envelope:BackupEnvelope={format:SAVE_FORMAT,schemaVersion:typeof version.schemaVersion==='number'?version.schemaVersion:SAVE_VERSION,economyVersion:typeof version.economyVersion==='string'?version.economyVersion:'1.1',contentVersion:typeof version.contentVersion==='string'?version.contentVersion:'1.1',exportedAt:new Date().toISOString(),checksum:await checksum(payload),payload};
  const content=JSON.stringify(envelope,null,2);
  if(new TextEncoder().encode(content).length>MAX_BACKUP_BYTES)throw new Error('백업 파일이 8MB 한도를 넘습니다. 현재 기록은 삭제하지 않았습니다.');
  return content;
}
export async function readBackup(text:string):Promise<unknown> {
  if(new TextEncoder().encode(text).length>MAX_BACKUP_BYTES)throw new Error('백업 파일은 8MB 이하만 읽을 수 있습니다.');
  const raw:unknown=JSON.parse(text);
  if(raw===null || typeof raw!=='object' || Array.isArray(raw))throw new Error('회사키우기 백업 파일이 아닙니다.');
  const envelope=raw as Record<string,unknown>;
  if(envelope.format!==SAVE_FORMAT)throw new Error('회사키우기 백업 파일이 아닙니다.');
  if(envelope.schemaVersion!==1&&envelope.schemaVersion!==SAVE_VERSION)throw new Error('지원하지 않는 저장 버전입니다. 현재 회사를 유지합니다.');
  if(!(envelope.schemaVersion===1&&envelope.economyVersion==='1.0'&&envelope.contentVersion==='1.0')&&!(envelope.schemaVersion===2&&envelope.economyVersion==='1.1'&&envelope.contentVersion==='1.1'))throw new Error('이 게임에서 읽을 수 없는 콘텐츠 버전입니다.');
  if(typeof envelope.payload!=='string' || typeof envelope.checksum!=='string')throw new Error('백업 본문이나 검증값이 없습니다.');
  if(await checksum(envelope.payload)!==envelope.checksum)throw new Error('파일 검증값이 다릅니다. 손상된 백업은 적용하지 않습니다.');
  const decoded=deserializeExact(envelope.payload);
  if(decoded!==null&&typeof decoded==='object'&&'schemaVersion' in decoded&&(decoded.schemaVersion!==envelope.schemaVersion||!('economyVersion' in decoded)||decoded.economyVersion!==envelope.economyVersion||!('contentVersion' in decoded)||decoded.contentVersion!==envelope.contentVersion))throw new Error('파일 본문과 백업 버전이 다릅니다. 현재 회사를 유지합니다.');
  return decoded;
}
