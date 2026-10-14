import { cloneElement, createContext, isValidElement, useContext, useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import type { ActionFeedback, GameViewModel, PageId, PlatformAction, ProgressConditionUi, RuntimePlatformStatus, UiIntent } from './types';
import type { EconomicPreviewIntent, EconomicPreviewResult } from '../application/economic-preview';
import { money, seconds } from './format';

export interface Confirmation { title: string; body: ReactNode; confirmLabel?: string; costMinor?: string; walletLabel?: string; balanceMinor?: string; danger?: boolean; onConfirm: () => Promise<ActionFeedback> }
export interface GameUiContext { view: GameViewModel; busy: boolean; page: PageId; scope?: 'main' | 'branch'; navigate: (page: PageId) => void; act: (intent: UiIntent) => Promise<ActionFeedback>; confirm: (confirmation: Confirmation) => void; show: (title: string, body: ReactNode) => void; preview?: (intent: EconomicPreviewIntent) => EconomicPreviewResult; platform?: RuntimePlatformStatus; platformAction?: (action: PlatformAction) => void | Promise<void> }
export const UiContext = createContext<GameUiContext | null>(null);
export function useGameUi(): GameUiContext { const context = useContext(UiContext); if (!context) throw new Error('게임 화면 컨텍스트가 없습니다.'); return context; }
export function Panel({ title, eyebrow, children, className = '', action }: { title?: string; eyebrow?: string; children: ReactNode; className?: string; action?: ReactNode }) { return <section className={`panel ${className}`}>{title && <div className="panel-heading"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h2>{title}</h2></div>{action}</div>}{children}</section>; }
export function Empty({ title, children, icon = '◇' }: { title: string; children?: ReactNode; icon?: string }) { return <div className="empty-state"><span className="empty-icon" aria-hidden="true">{icon}</span><h3>{title}</h3>{children && <p>{children}</p>}</div>; }
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'teal' | 'amber' | 'error' }) { return <span className={`badge badge-${tone}`}>{children}</span>; }
export function Conditions({ conditions }: { conditions: ProgressConditionUi[] }) { return <ul className="conditions">{conditions.map((condition, index) => <li key={`${condition.label}-${index}`} className={condition.satisfied ? 'satisfied' : ''}><span aria-hidden="true">{condition.satisfied ? '✓' : '○'}</span><span>{condition.label}</span><strong>{condition.current} / {condition.target}</strong></li>)}</ul>; }
export function Progress({ value, label }: { value: number; label: string }) { const percent = Math.max(0, Math.min(100, value)); return <div className="progress-wrap"><div className="progress-label"><span>{label}</span><span>{Math.round(percent)}%</span></div><progress value={percent} max={100} aria-label={label} /></div>; }
export function EconomicButton({ children, onClick, disabled = false, title, className = '', selected }: { children: ReactNode; onClick: () => void; disabled?: boolean; title?: string; className?: string; selected?: boolean }) { const { busy, view } = useGameUi(); return <button type="button" className={`button ${className}`} onClick={onClick} disabled={disabled || busy || view.runtime.readOnly} aria-pressed={selected} title={view.runtime.readOnly ? '이 창은 읽기 전용입니다. 설정에서 운영권을 인수해 주세요.' : title}>{children}</button>; }
export function EconomicComparison({ intent,costMinor }: { intent: EconomicPreviewIntent;costMinor?:string }) {
  const { preview, scope } = useGameUi();
  if (!preview) return null;
  const result = preview({ ...intent, ...(scope === 'branch' ? { scope: 'branch' as const } : {}) });
  const delta=result.after.netMinorPerMinute-result.before.netMinorPerMinute;
  const payback=costMinor!==undefined&&delta>0?Number(costMinor)/delta*60:null;
  return <div className="economic-comparison" aria-label="현재 조건의 실행 전후 비교"><h3>현재 조건에서 비교</h3><dl><div><dt>분당 순이익</dt><dd>{money(String(Math.round(result.before.netMinorPerMinute)))} → {money(String(Math.round(result.after.netMinorPerMinute)))}</dd></div><div><dt>생산 병목</dt><dd>{result.before.bottleneckNames.join(' · ') || '없음'} → {result.after.bottleneckNames.join(' · ') || '없음'}</dd></div>{result.before.capacity.map(before => <div key={before.id}><dt>{{sales:'영업',development:'개발',delivery:'납품'}[before.id]} 작업/분</dt><dd>{before.value.toLocaleString('ko-KR', {maximumFractionDigits:3})} → {result.after.capacity.find(after => after.id === before.id)?.value.toLocaleString('ko-KR',{maximumFractionDigits:3})}</dd></div>)}<div><dt>품질</dt><dd>{result.before.quality} → {result.after.quality}</dd></div></dl><p className="notice">{delta===0?'현재 포트폴리오의 직접 수익 증가 없음':delta<0?'현재 조건의 직접 순이익이 감소합니다.':`현재 조건의 분당 순이익 증가 +${money(String(Math.round(delta)))}`}{costMinor!==undefined&&delta>0&&payback!==null&&` · 고정 조건에서 비용 회수 약 ${Number.isFinite(payback)?seconds(payback):'표시 범위를 넘는 기간'}`}</p>{costMinor!==undefined&&<p className="small muted">비교 비용 {money(costMinor)} · 회수 시간은 현재 순이익 증가만 유지된다고 가정한 근삿값입니다. 품질·선행 조건의 가치, 연구 대기·미래 수요 변화는 따로 확인하세요.</p>}<p className={result.ok ? 'small muted' : 'error-text'}>{result.message}</p><p className="small muted">기준 회사 시각 {result.atSeconds.toLocaleString('ko-KR')}초 · 투자 가격의 미래 결과는 포함하지 않습니다.</p></div>;
}
export function Money({ value, compact = false }: { value: string; compact?: boolean }) { return <span className="money" title={money(value)}>{money(value, compact)}</span>; }
export function Modal({ title, children, onClose, footer }: { title: string; children: ReactNode; onClose: () => void; footer?: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null); const headingId = useId();
  useEffect(() => {
    const previous = document.activeElement;
    const current = dialog.current;
    current?.showModal();
    return () => { current?.close(); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={dialog} className="game-dialog" aria-labelledby={headingId} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}><div className="dialog-header"><h2 id={headingId}>{title}</h2><button type="button" className="icon-button" aria-label="창 닫기" onClick={onClose} autoFocus>×</button></div><div className="dialog-body">{children}</div>{footer && <div className="dialog-footer">{footer}</div>}</dialog>;
}
export function Stat({ label, value, note, color }: { label: string; value: ReactNode; note?: string; color?: string }) { return <div className={`stat ${color ?? ''}`}><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>; }
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  const labelId=useId();const hintId=useId();
  const control=isValidElement<{ 'aria-labelledby'?:string;'aria-describedby'?:string }>(children)?cloneElement(children,{'aria-labelledby':labelId,...hint?{'aria-describedby':hintId}:{}}):children;
  return <label className="field"><span id={labelId}>{label}</span>{control}{hint && <small id={hintId}>{hint}</small>}</label>;
}
export function Pagination({ page, pages, onChange }: { page: number; pages: number; onChange: (page: number) => void }) { return <nav className="pagination" aria-label="목록 페이지"><button type="button" className="button" disabled={page <= 0} onClick={() => onChange(page - 1)}>이전</button><span>{page + 1} / {Math.max(1, pages)}</span><button type="button" className="button" disabled={page + 1 >= pages} onClick={() => onChange(page + 1)}>다음</button></nav>; }
export function CatalogToolbar({ query, onQuery, sort, onSort, label, count }: { query: string; onQuery: (value: string) => void; sort: string; onSort: (value: string) => void; label: string; count: number }) { return <div className="catalog-toolbar"><Field label={`${label} 찾기`}><input type="search" value={query} onChange={event => onQuery(event.target.value)} placeholder="이름으로 검색" /></Field><Field label="정렬"><select value={sort} onChange={event => onSort(event.target.value)}><option value="stage">해금 순서</option><option value="name">이름 순서</option><option value="status">진행 / 보유 우선</option></select></Field><small>{count}개 · 페이지당 6개</small></div>; }
