import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import type { GameController } from './controller';

export class GameErrorBoundary extends Component<{ controller: GameController; children: ReactNode }, { failed: boolean; message: string | null; retries: number }> {
  state = { failed: false, message: null as string | null, retries: 0 };
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true }; }
  componentDidCatch(error: Error, _info: ErrorInfo): void { this.props.controller.platform.record('presentation', error, 'RENDER_FAILED'); }
  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return <main className="startup-screen"><section className="startup-card" aria-labelledby="render-error-title"><h1 id="render-error-title">화면을 다시 열 수 있어요</h1><p role="alert">화면 표시 중 문제가 생겼습니다. 저장된 회사와 거래 기록을 보존했습니다.</p><p>먼저 백업을 보관한 뒤 다시 시도해 주세요. 문제가 반복되면 지원 정보를 함께 확인할 수 있어요.</p><button type="button" onClick={() => void this.props.controller.exportBackup().catch(() => this.props.controller.exportStoredBackup()).then(() => this.setState({ message: '백업 다운로드를 요청했습니다.' })).catch(() => this.setState({ message: '백업을 읽지 못했습니다. 기존 저장은 보존했습니다. 다시 열어 확인해 주세요.' }))}>보존된 회사 백업</button><button type="button" onClick={() => void this.props.controller.platform.act('export-diagnostics')}>지원 정보 저장</button>{this.state.retries < 1 && <button type="button" onClick={() => this.setState(current => ({ failed: false, retries: current.retries + 1 }))}>화면 한 번 다시 시도</button>}<button type="button" onClick={() => location.reload()}>게임 다시 열기</button>{this.state.message && <p role="status">{this.state.message}</p>}</section></main>;
  }
}
