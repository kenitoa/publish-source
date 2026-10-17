import { useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { GameShell } from '../presentation/GameShell';
import { Art } from '../presentation/assets';
import type { GameController } from './controller';
import './app.css';

export function App({ controller }: { controller: GameController }) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const platform = useSyncExternalStore(controller.platform.subscribe, controller.platform.getSnapshot);
  const [name, setName] = useState('작은약속');
  const [message, setMessage] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const start = async (event: FormEvent) => {
    event.preventDefault(); setStarting(true); setMessage(null);
    try { const result = await controller.createCompany(name); if (!result.ok) setMessage(result.message); }
    finally { setStarting(false); }
  };
  if (snapshot.view.runtime.loading) return <main className="startup-screen"><div className="startup-card" role="status"><span className="startup-eyebrow">회사키우기</span><h1>불러오는 중</h1><p>저장 정보와 경과 시간을 확인합니다.</p></div></main>;
  if (snapshot.fatal) return <main className="startup-screen"><div className="startup-card"><h1>저장 확인 필요</h1><p role="alert">{snapshot.view.runtime.error}</p><p>기존 저장은 보존했습니다. 정상 백업을 가져오거나 최신 버전으로 다시 여세요.</p><label className="startup-file">백업 파일 복구<input type="file" accept=".json,application/json" onChange={event => {const file=event.target.files?.[0];if(file)void controller.importBackup(file).then(result=>setMessage(result.message));}} /></label>{message&&<p role="status">{message}</p>}<button type="button" onClick={()=>void controller.retry()}>재시도</button></div></main>;
  if (snapshot.needsNewCompany) return <main className="startup-screen"><div className="welcome-art"><Art id="TITLE01" alt="회사키우기 대표 이미지" eager /></div><form className="startup-card welcome-card" onSubmit={event=>void start(event)}><span className="startup-eyebrow">기업 경영</span><h1>회사키우기</h1><p>직원을 채용하고 제품을 개발하는 방치형 경영 게임. 접속하지 않은 동안에도 최대 24시간의 생산이 정산됩니다.</p><label htmlFor="company-name">회사 이름</label><input id="company-name" name="companyName" value={name} onChange={event=>setName(event.target.value)} maxLength={512} autoComplete="off" /><button className="start-company" type="submit" disabled={starting||snapshot.view.runtime.readOnly}>{starting?'설립 중':'회사 설립'}</button>{snapshot.view.runtime.readOnly&&<p role="status">다른 창에서 운영 중입니다. 해당 창을 닫은 뒤 운영을 이어받으세요.</p>}{snapshot.view.runtime.readOnly&&<button type="button" onClick={()=>void controller.takeOwnership().then(result=>setMessage(result.message))}>운영 이어받기</button>}{message&&<p role="alert">{message}</p>}<small>이 브라우저에 자동 저장됩니다. 설정에서 백업 파일을 받을 수 있습니다.</small></form></main>;
  return <><div className="controller-notices">{snapshot.notice&&<p role="status">{snapshot.notice}</p>}{snapshot.view.runtime.readOnly&&<div className="reader-banner" role="status"><span>다른 창에서 운영 중입니다. 이 창은 읽기 전용입니다.</span><button type="button" onClick={()=>void controller.takeOwnership().then(result=>setMessage(result.message))}>운영 이어받기</button></div>}{message&&snapshot.view.runtime.readOnly&&<p role="status">{message}</p>}{snapshot.catchupProgress>0&&<div className="catchup-banner" role="status">오프라인 정산 중 <progress value={snapshot.catchupProgress} max={100} /></div>}</div><GameShell key={snapshot.viewEpoch} view={snapshot.view} onAction={controller.dispatch} onExport={controller.exportBackup} onImport={controller.importBackup} onPreview={controller.preview} platform={platform} onPlatformAction={controller.platformAction} /></>;
}
