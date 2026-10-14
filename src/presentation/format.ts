import type { Minor } from './types';

export function minor(value: Minor): bigint { return BigInt(value); }
export function money(value: Minor | bigint, compact = false): string {
  const raw = typeof value === 'bigint' ? value : minor(value);
  const sign = raw < 0n ? '−' : ''; const amount = raw < 0n ? -raw : raw;
  const whole = amount / 100n; const fraction = amount % 100n;
  if (compact && whole >= 10000n) {
    const unit = whole >= 1000000000000n ? 1000000000000n : whole >= 100000000n ? 100000000n : 10000n;
    const label = unit === 1000000000000n ? '조' : unit === 100000000n ? '억' : '만';
    const tenths = (whole % unit) * 10n / unit;
    return `${sign}${(whole / unit).toLocaleString('ko-KR')}${tenths ? `.${tenths}` : ''}${label} C`;
  }
  return `${sign}${whole.toLocaleString('ko-KR')}${fraction ? `.${fraction.toString().padStart(2, '0')}` : ''} C`;
}
export function rate(value: number): string { return money(BigInt(Math.round(value)), true); }
export function percent(bps: number): string { return `${(bps / 100).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}%`; }
export function number(value: number, digits = 2): string { return value.toLocaleString('ko-KR', { maximumFractionDigits: digits }); }
export function seconds(value: number): string {
  const count = Math.max(0, Math.ceil(value));
  if (count >= 3600) return `${Math.floor(count / 3600)}시간 ${Math.floor(count % 3600 / 60)}분`;
  if (count >= 60) return `${Math.floor(count / 60)}분 ${count % 60}초`;
  return `${count}초`;
}
export function parseMoney(input: string): Minor | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(input.trim())) return null;
  const [whole = '0', fractional = ''] = input.trim().split('.');
  return (BigInt(whole) * 100n + BigInt(fractional.padEnd(2, '0'))).toString();
}
export const departmentName = { sales: '영업', development: '개발', delivery: '납품' } as const;
export const offices = ['작은 시작', '햇살 사무실', '구도심 스튜디오', '강변 오피스', '혁신 캠퍼스', '다온 타워'];
export const statuses: Record<string, string> = { locked: '아직 열리지 않음', available: '시작 가능', queued: '예약됨', developing: '개발 중', launched: '출시됨', researching: '연구 중', completed: '완료', active: '진행 중', ready: '달성 가능', complete: '달성', claimed: '보상 수령', canceled: '취소됨', AVAILABLE: '시작 가능', ACTIVE: '진행 중', PAUSED: '잠시 쉬는 중', COMPLETED: '완료', ARCHIVED: '기록됨', RUNNING: '운영 중', SETTLED: '정산 완료', OPEN: '접수', FILLED: '체결', EXPIRED: '만료', PARTIAL: '부분 체결', CANCELLED: '취소', CANCELED: '취소' };
