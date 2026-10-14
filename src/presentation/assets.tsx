import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import catalog from './assetCatalog.generated.json';

export interface AssetFrame { index: number; label: string; x: number; y: number; width: number; height: number }
export interface GameAsset { id: string; name: string; url: string; width: number; height: number; frames: AssetFrame[] }
const assets: Record<string, GameAsset> = catalog.assets;
export function asset(id: string): GameAsset | undefined { return assets[id]; }
export function frame(id: string, index = 0): AssetFrame | undefined { return asset(id)?.frames.find(entry => entry.index === index); }
function useImageRetry(id:string) {
  const [failedId,setFailedId]=useState<string|null>(null);const [revision,setRevision]=useState(0);
  useEffect(()=>{const retry=()=>{setFailedId(null);setRevision(value=>value+1);};window.addEventListener('company-idle-image-retry',retry);return()=>window.removeEventListener('company-idle-image-retry',retry);},[]);
  return {failed:failedId===id,revision,onError:()=>setFailedId(id)};
}

/** Original atlas coordinates are retained; each image is clipped to the authored region. */
export function Sprite({ id, index = 0, size = 72, label = '', className = '' }: { id: string; index?: number; size?: number; label?: string; className?: string }) {
  const {failed,revision,onError}=useImageRetry(id);
  const source = asset(id); const rect = frame(id, index);
  if (!source || !rect || failed) return <span className={`sprite sprite-fallback ${className}`} role="img" aria-label={`${label || source?.name || id} 이미지를 불러오지 못했습니다. 설정의 오프라인 파일 다시 받기로 복구할 수 있습니다.`} title="이미지 파일을 불러오지 못했습니다. 게임 운영은 계속됩니다.">◇</span>;
  const scale = size / Math.max(rect.width, rect.height);
  const outer: CSSProperties = { width: rect.width * scale, height: rect.height * scale };
  return <span className={`sprite ${className}`} style={outer}><svg key={revision} viewBox={`${rect.x} ${rect.y} ${rect.width} ${rect.height}`} width="100%" height="100%" preserveAspectRatio="xMidYMid meet" role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={!label}><image href={source.url} width={source.width} height={source.height} onError={onError} /></svg></span>;
}

export function Art({ id, alt = '', className = '', eager = false }: { id: string; alt?: string; className?: string; eager?: boolean }) {
  const {failed,revision,onError}=useImageRetry(id);
  const source = asset(id);
  if (!source || failed) return <span className={`art-missing ${className}`} role="img" aria-label={`${alt || source?.name || id} 이미지를 불러오지 못했습니다.`}>그림을 불러오지 못했어요.<small>설정 → 오프라인 파일 다시 받기</small></span>;
  return <img key={revision} className={`art ${className}`} src={source.url} alt={alt} loading={eager ? 'eager' : 'lazy'} draggable={false} width={source.width} height={source.height} onError={onError} />;
}
