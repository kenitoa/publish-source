import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ECONOMY } from '../content/catalog';
import { Art, Sprite } from './assets';
import { OfficeScene } from './OfficeScene';
import { money, offices, rate, seconds } from './format';
import { Badge, Conditions, EconomicButton, Modal, Panel, Progress, UiContext } from './ui';
import type { Confirmation } from './ui';
import type { ActionFeedback, GameShellProps, PageId, UiIntent } from './types';
import { DepartmentCards, ManagementScreen } from './ManagementScreens';
import { MarketScreen } from './MarketScreen';
import { CollectionScreen } from './CollectionScreens';
import { GroupScreen, SettingsScreen } from './MetaScreens';
import './game.css';

export const navigation: { id: PageId; label: string; short: string; icon: string; atlas: number }[] = [
  { id: 'home', label: '우리 사무실', short: '사무실', icon: '⌂', atlas: 0 },
  { id: 'departments', label: '부서 운영', short: '부서', icon: '▦', atlas: 0 },
  { id: 'staff', label: '직원과 팀', short: '직원', icon: '♧', atlas: 9 },
  { id: 'products', label: '제품 포트폴리오', short: '제품', icon: '□', atlas: 1 },
  { id: 'contracts', label: '계약 게시판', short: '계약', icon: '▤', atlas: 8 },
  { id: 'research', label: '연구와 자동화', short: '연구', icon: '⚙', atlas: 6 },
  { id: 'market', label: '가상 거래소', short: '거래소', icon: '↗', atlas: 7 },
  { id: 'goals', label: '목표 노트', short: '목표', icon: '✓', atlas: 8 },
  { id: 'archive', label: '이야기 기록관', short: '기록관', icon: '▥', atlas: 10 },
  { id: 'events', label: '팀 프로젝트', short: '체험', icon: '✧', atlas: 9 },
  { id: 'decor', label: '사무실 꾸미기', short: '꾸미기', icon: '❀', atlas: 0 },
  { id: 'group', label: '그룹과 지사', short: '그룹', icon: '◇', atlas: 7 },
  { id: 'settings', label: '설정과 저장', short: '설정', icon: '⚙', atlas: 11 },
];

export function GameShell({ view, onAction, onExport, onImport, onPreview, platform, onPlatformAction }: GameShellProps) {
  const pageFromHash = (): PageId => navigation.find(item => `#/${item.id}` === window.location.hash)?.id ?? 'home';
  const [page, setPage] = useState<PageId>(pageFromHash); const [more, setMore] = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);
  const [pending, setPending] = useState(false); const [feedback, setFeedback] = useState<ActionFeedback | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<{ title: string; body: ReactNode } | null>(null);
  useEffect(() => { if (!feedback?.ok) return; const timer = window.setTimeout(() => setFeedback(null), 4200); return () => window.clearTimeout(timer); }, [feedback]);
  const busy = pending || view.runtime.busy;
  const coordinatorCost = String(ECONOMY.startingState.automationCoordinator.costMinor);
  const act = useCallback(async (intent: UiIntent): Promise<ActionFeedback> => {
    setPending(true);
    try { const result = await onAction(intent); setFeedback(result); return result; }
    catch { const result = { ok: false, message: '요청을 처리하지 못했습니다. 저장 상태를 확인하고 다시 시도해 주세요.' }; setFeedback(result); return result; }
    finally { setPending(false); }
  }, [onAction]);
  const navigate = (next: PageId) => { if (page !== next) window.history.pushState(null, '', `#/${next}`); setPage(next); setMore(false); setOverlay(null); setConfirmation(null); setRecentOpen(false); };
  useEffect(() => {
    const handleHistory = () => { setPage(navigation.find(item => `#/${item.id}` === window.location.hash)?.id ?? 'home'); setMore(false); setOverlay(null); setConfirmation(null); setRecentOpen(false); };
    window.addEventListener('popstate', handleHistory); window.addEventListener('hashchange', handleHistory);
    return () => { window.removeEventListener('popstate', handleHistory); window.removeEventListener('hashchange', handleHistory); };
  }, []);
  useEffect(() => {
    document.title = `${view.company.name} · ${navigation.find(item => item.id === page)?.label ?? '회사키우기'}`;
    const frame = window.requestAnimationFrame(() => { window.scrollTo({ top: 0, behavior: 'instant' }); document.getElementById('game-main')?.focus({ preventScroll: true }); });
    return () => window.cancelAnimationFrame(frame);
  }, [page, view.company.name]);
  const pinned = view.pinnedGoal ?? view.goals.find(goal => goal.id === view.pinnedGoalId) ?? view.goals.find(goal => goal.mandatory && goal.status !== 'claimed' && goal.status !== 'complete');
  const currentNavigation = navigation.find(item => item.id === page);
  const gates = view.gates.filter(gate => !gate.completed); const gate = gates[0];
  const settingsClass = `${view.settings.largeText ? 'large-text' : ''} ${view.settings.highContrast ? 'high-contrast' : ''} ${view.settings.reducedMotion ? 'reduce-motion' : ''}`;
  const context = { view, busy, page, navigate, act, confirm: (next: Confirmation) => { setConfirmationError(null); setConfirmation(next); }, show: (title: string, body: ReactNode) => setOverlay({ title, body }), ...(onPreview ? {preview:onPreview}:{}), ...(platform ? {platform}:{}), ...(onPlatformAction ? {platformAction:onPlatformAction}:{}) };
  const quickIds: PageId[] = ['home', ...[...new Set(view.settings.quickMenuIds ?? ['staff','products'] as PageId[])].filter(id=>id!=='home'&&id!=='goals').slice(0,2), 'goals'];
  const marketBadge = !view.settings.hideMarketBadge && view.market.news.length > 0;
  const notifications = view.notifications ?? [];
  return <UiContext.Provider value={context}><div className={`game-app ${settingsClass}`}>
    <a className="skip-link" href="#game-main">게임 화면으로 건너뛰기</a>
    <aside className="sidebar"><a className="brand" href="#" onClick={event => { event.preventDefault(); navigate('home'); }}><Sprite id="AT01" size={44} /><span>회사키우기<small>다온에서 시작한 우리 이야기</small></span></a><nav aria-label="게임 메뉴">{navigation.map(item => <button type="button" key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} aria-label={item.label} aria-description={item.id === 'goals' && view.goals.some(goal => goal.claimable) ? '받을 보상 있음' : undefined} onClick={() => navigate(item.id)} aria-current={page === item.id ? 'page' : undefined}><span aria-hidden="true">{item.icon}</span>{item.label}{item.id === 'goals' && view.goals.some(goal => goal.claimable) && <i aria-label="받을 보상 있음" />}{item.id === 'market' && marketBadge && <i aria-label="새 시장 소식 있음" />}</button>)}</nav><div className="sidebar-note"><Art id="B00_portrait" /><p>한 번에 한 걸음.<br />함께 자라는 회사.</p></div></aside>
    <div className="game-body"><header className="game-hud"><div className="company-heading"><span className="eyebrow">ACT {view.company.stage} · {offices[Math.min(5, Math.max(0, view.company.stage - 1))]}</span><h1>{view.company.name}</h1></div><div className="hud-finances"><div><span>회사 현금</span><strong title={money(view.company.cashMinor)}>{money(view.company.cashMinor, true)}</strong></div><div><span>분당 순이익</span><strong className="teal">+ {rate(view.company.netMinorPerMinute)}</strong></div></div><div className="hud-tools"><button type="button" className="icon-button recent-button" aria-label={`최근 회사 변화 ${notifications.filter(item=>!item.read).length}개 미확인`} onClick={() => setRecentOpen(true)}>☷{notifications.some(item=>!item.read) && <span className="notification-dot" />}</button><span className="save-state" title={view.runtime.savedAt ?? '아직 저장되지 않음'}><span className="live-dot" />{busy ? '다음 정산을 기다리는 중' : view.runtime.readOnly ? '다른 창에서 운영 중' : '자동 저장'}</span><button type="button" className="icon-button" aria-label="설정 열기" onClick={() => navigate('settings')}>⚙</button></div></header>
    {view.runtime.error && <div className="runtime-error" role="alert">{view.runtime.error}<button type="button" onClick={() => navigate('settings')}>저장 및 복구</button></div>}
    {view.runtime.readOnly && <div className="notice">다른 창에서 이 회사를 운영하고 있어요. 이 창에서는 기록을 볼 수 있습니다.</div>}
    <main id="game-main" className="game-main" tabIndex={-1} aria-label={currentNavigation?.label ?? "우리 사무실"}>
      {view.runtime.loading ? <Panel title="사무실 문을 여는 중"><div className="loading-state" role="status">저장된 회사와 기록을 불러오고 있어요.</div></Panel> : page === 'home' ? <>
        {!view.company.coordinatorHired && <Panel className="onboarding-action" title="지금 할 첫 행동"><p>{!view.company.grantRecorded ? '지원금을 확인하고 첫 동료와 회사를 시작하세요.' : '지원금으로 자동 운영 코디를 고용하세요.'}</p>{!view.company.grantRecorded ? <EconomicButton className="primary full-width" onClick={() => void act({ type: 'claim_onboarding_grant' })}>첫 지원금 확인</EconomicButton> : <EconomicButton className="primary full-width" onClick={() => context.confirm({ title:'코디와 함께 시작할까요?',body:<p>첫 동료가 제품 생산을 자동으로 운영합니다.</p>,costMinor:coordinatorCost,onConfirm:()=>act({type:'hire_coordinator'}) })}>코디 고용 · {money(coordinatorCost)}</EconomicButton>}</Panel>}
        {view.company.coordinatorHired && view.company.stage<=2 && pinned && <Panel className="onboarding-action" title="지금의 다음 한 걸음"><p>{pinned.title} · {view.plan?.nextAction||pinned.actions[0]}</p><button type="button" className="button primary full-width" onClick={()=>navigate(pinned.page??'goals')}>다음 행동 위치 보기</button></Panel>}
        <div className="page-heading"><div><p className="eyebrow">오늘도, 한 걸음 더</p><h2>우리의 회사가 자라고 있어요.</h2><p>부서의 균형을 맞추고, 함께 일할 동료를 만나 보세요.</p></div><Badge tone="teal">품질 {view.company.qualityScore}</Badge></div>
        <div className="home-grid"><Panel className="office-panel"><div className="office-toolbar"><Badge tone="amber">ACT {view.company.stage} · {offices[view.company.stage - 1]}</Badge><button type="button" className="text-button" onClick={() => navigate('decor')}>사무실 꾸미기 ↗</button></div><OfficeScene view={view} /><div className="office-footer"><div><small>현재 생산 병목</small><strong>{view.company.bottleneckName || '제품을 출시해 주세요'}</strong></div><EconomicButton className="primary focus-button" disabled={!view.company.coordinatorHired || view.company.focusCooldown > 0} onClick={() => void act({ type: 'activate_focus' })}>{view.company.focusActive ? `집중 중 · ${seconds(view.company.focusRemaining)}` : view.company.focusCooldown > 0 ? `집중 준비 · ${seconds(view.company.focusCooldown)}` : '✧ 45초 집중하기'}</EconomicButton></div></Panel>
        <div className="home-right"><Panel title={view.company.coordinatorHired ? '오늘의 업무 노트' : '작은 시작을 함께해요'} className="coach-panel"><div className="coach"><Art id="B00_portrait" /><p>{!view.company.grantRecorded ? '대표님, 첫 지원금을 확인해 주세요. 이 돈으로 팀을 꾸릴 수 있어요.' : !view.company.coordinatorHired ? '지원금이 준비됐어요. 코디를 고용하면 회사 운영을 시작할 수 있어요.' : '영업·개발·납품 중 가장 낮은 처리량이 생산량을 결정해요. 숫자를 보고 한 걸음씩 바꿔 봐요.'}</p></div>{view.company.coordinatorHired && <button type="button" className="button full-width" onClick={() => navigate('goals')}>지금 할 수 있는 목표 보기</button>}</Panel>
          {gate && <Panel title="다음 사무실로"><p className="muted">{gate.name}</p><Conditions conditions={gate.conditions} /><EconomicButton className="primary full-width" disabled={!gate.ready} onClick={() => context.confirm({ title: gate.name, body: <><Conditions conditions={gate.conditions} /><p>사무실 승인과 이 장의 마지막 목표가 함께 완료됩니다.</p></>, costMinor: gate.costMinor, onConfirm: () => act({ type: 'approve_gate', payload: { gateId: gate.id } }) })}>{gate.ready ? '사무실 승인하기' : '조건을 차근차근 채워 주세요'}</EconomicButton></Panel>}
        </div></div><DepartmentCards />
        <Panel title="지금의 작은 목표" action={<button type="button" className="text-button" onClick={() => navigate('goals')}>모든 목표 ↗</button>}>{pinned ? <div className="pinned-goal"><div><Badge tone="teal">{view.pinnedGoalId ? '고정한 목표' : '다음 목표'}</Badge><h3>{pinned.title}</h3><p>{pinned.actions[0]}</p></div><Progress value={pinned.progress} label="목표 진행" /><button type="button" className="button primary" onClick={() => navigate(pinned.page ?? 'goals')}>목표 이어서 하기</button></div> : <p>오늘의 목표를 모두 달성했어요. 새로운 팀 프로젝트와 기록을 살펴보세요.</p>}</Panel>
      </> : <><div className="page-heading"><div><p className="eyebrow">우리 회사의 다음 한 걸음</p><h2>{currentNavigation?.label}</h2></div><button type="button" className="text-button" onClick={() => navigate('home')}>사무실로 돌아가기</button></div>{(['departments', 'staff', 'products', 'contracts', 'research'] as PageId[]).includes(page) ? <ManagementScreen page={page} /> : page === 'market' ? <MarketScreen /> : page === 'group' ? <GroupScreen /> : page === 'settings' ? <SettingsScreen onExport={onExport} onImport={onImport} /> : <CollectionScreen page={page} />}</>}
    </main><footer className="desktop-footer"><span>다온시 · {seconds(view.company.seconds)} 함께한 시간</span><span>가상 재화 C · 실제 화폐와 교환되지 않아요</span></footer></div>
    <nav className="mobile-nav" aria-label="빠른 메뉴">{quickIds.map(id => navigation.find(item => item.id === id)!).map(item => <button type="button" key={item.id} onClick={() => navigate(item.id)} className={page === item.id ? 'active' : ''} aria-current={page === item.id ? 'page' : undefined}><span aria-hidden="true">{item.icon}</span>{item.short}</button>)}<button type="button" onClick={() => setMore(true)} aria-expanded={more}><span aria-hidden="true">☰</span>더 보기</button></nav>
    {feedback && <div className={`toast ${feedback.ok ? 'success' : 'error'}`} role={feedback.ok ? 'status' : 'alert'}><span>{feedback.ok ? '✓' : '!'}</span><p>{feedback.message}</p><button type="button" aria-label="알림 닫기" onClick={() => setFeedback(null)}>×</button></div>}
    {recentOpen && <Modal title="최근 회사 변화" onClose={() => setRecentOpen(false)}><p>목표, 연구, 제품, 계약의 실제 완료 결과를 기록합니다. 매초 수익은 알림을 만들지 않습니다.</p><div className="recent-changes">{notifications.slice().reverse().map(item => <article key={item.id}><Badge tone={item.read ? 'neutral' : 'teal'}>{item.read ? '확인함' : '새 기록'}</Badge><h3>{item.title}</h3><p>회사 시간 {seconds(item.atSeconds)}</p><button type="button" className="text-button" onClick={() => {setRecentOpen(false);navigate(item.page);}}>관련 화면 보기</button></article>)}</div>{notifications.length === 0 && <p>첫 완료 결과를 기다리고 있어요.</p>}<EconomicButton onClick={() => void act({type:'mark_notifications_read',payload:{ids:notifications.filter(item=>!item.read).map(item=>item.id)}})}>최근 기록 모두 확인</EconomicButton></Modal>}
    {more && <Modal title="회사 메뉴" onClose={() => setMore(false)}><div className="more-menu">{navigation.map(item => <button type="button" key={item.id} onClick={() => navigate(item.id)}><Sprite id="AT07" index={item.atlas} size={40} />{item.label}</button>)}</div></Modal>}
    {overlay && <Modal title={overlay.title} onClose={() => setOverlay(null)}>{overlay.body}</Modal>}
    {confirmation && <Modal title={confirmation.title} onClose={() => !busy && setConfirmation(null)} footer={<><button type="button" className="button" disabled={busy} onClick={() => setConfirmation(null)}>잠깐만요</button><button type="button" className={`button ${confirmation.danger ? 'danger' : 'primary'}`} disabled={busy || view.runtime.readOnly} onClick={async () => { const result = await confirmation.onConfirm(); setFeedback(result); if (result.ok) setConfirmation(null); else setConfirmationError(result.message); }}>{busy ? '정산을 기다리는 중…' : confirmation.confirmLabel ?? '확인하고 진행'}</button></>}>
      {confirmationError && <p role="alert" className="error-text confirmation-error">{confirmationError}</p>}{confirmation.body}{confirmation.costMinor !== undefined && <div className="cost-review"><span>확정 비용</span><strong>{money(confirmation.costMinor)}</strong><small>{confirmation.walletLabel ?? '회사 현금'} {money(confirmation.balanceMinor ?? view.company.cashMinor)}</small></div>}<p className="muted small">경제 행동은 다음 1초 정산 경계에 반영됩니다. 완료 결과를 확인해 주세요.</p></Modal>}
  </div></UiContext.Provider>;
}
