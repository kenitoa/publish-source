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
  if (snapshot.view.runtime.loading) return <main className="startup-screen"><div className="startup-card" role="status"><span className="startup-eyebrow">회사키우기</span><h1>우리 회사의 기록을 여는 중</h1><p>저장된 현금과 지난 시간을 확인하고 있어요.</p></div></main>;
  if (snapshot.fatal) return <main className="startup-screen"><div className="startup-card"><h1>회사 기록을 확인해 주세요</h1><p role="alert">{snapshot.view.runtime.error}</p><p>저장된 원본을 보존했습니다. 정상 백업 파일을 가져오거나 최신 게임으로 다시 열 수 있어요.</p><label className="startup-file">백업 파일 복구<input type="file" accept=".json,application/json" onChange={event => {const file=event.target.files?.[0];if(file)void controller.importBackup(file).then(result=>setMessage(result.message));}} /></label>{message&&<p role="status">{message}</p>}<button type="button" onClick={()=>void controller.retry()}>기록 다시 확인</button></div></main>;
  if (snapshot.needsNewCompany) return <main className="startup-screen"><div className="welcome-art"><Art id="TITLE01" alt="작은 책상에서 시작해 함께 자라는 회사" eager /></div><form className="startup-card welcome-card" onSubmit={event=>void start(event)}><span className="startup-eyebrow">작은 책상에서, 함께 자라는 회사</span><h1>회사키우기</h1><p>제품을 만들고, 팀을 꾸리고, 나만의 회사를 키워 보세요. 자리를 비운 동안에도 최대 24시간까지 일이 이어져요.</p><label htmlFor="company-name">우리 회사 이름</label><input id="company-name" name="companyName" value={name} onChange={event=>setName(event.target.value)} maxLength={512} autoComplete="off" /><button className="start-company" type="submit" disabled={starting||snapshot.view.runtime.readOnly}>{starting?'첫 책상을 준비하는 중':'새 회사 시작'}</button>{snapshot.view.runtime.readOnly&&<p role="status">다른 창에서 회사를 운영 중입니다. 그 창을 닫은 뒤 이어받을 수 있어요.</p>}{snapshot.view.runtime.readOnly&&<button type="button" onClick={()=>void controller.takeOwnership().then(result=>setMessage(result.message))}>운영 이어받기</button>}{message&&<p role="alert">{message}</p>}<small>이 브라우저에 자동 저장됩니다. 설정에서 JSON 백업을 보관할 수 있어요.</small></form></main>;
  return <><div className="controller-notices">{snapshot.notice&&<p role="status">{snapshot.notice}</p>}{snapshot.view.runtime.readOnly&&<div className="reader-banner" role="status"><span>다른 창이 회사를 운영하고 있어요. 여기서는 기록을 볼 수 있습니다.</span><button type="button" onClick={()=>void controller.takeOwnership().then(result=>setMessage(result.message))}>운영 이어받기</button></div>}{message&&snapshot.view.runtime.readOnly&&<p role="status">{message}</p>}{snapshot.catchupProgress>0&&<div className="catchup-banner" role="status">지난 회사 시간을 정산하는 중 <progress value={snapshot.catchupProgress} max={100} /></div>}</div><GameShell key={snapshot.viewEpoch} view={snapshot.view} onAction={controller.dispatch} onExport={controller.exportBackup} onImport={controller.importBackup} onPreview={controller.preview} platform={platform} onPlatformAction={controller.platformAction} /></>;
}
