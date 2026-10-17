import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import type { GameController } from './controller';

export class GameErrorBoundary extends Component<{ controller: GameController; children: ReactNode }, { failed: boolean; message: string | null; retries: number }> {
  state = { failed: false, message: null as string | null, retries: 0 };
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true }; }
  componentDidCatch(error: Error, _info: ErrorInfo): void { this.props.controller.platform.record('presentation', error, 'RENDER_FAILED'); }
  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return <main className="startup-screen"><section className="startup-card" aria-labelledby="render-error-title"><h1 id="render-error-title">화면 오류</h1><p role="alert">화면 표시 중 문제가 생겼습니다. 저장된 회사와 거래 기록을 보존했습니다.</p><p>백업을 저장한 뒤 다시 시도하세요. 오류가 반복되면 진단 파일을 확인하세요.</p><button type="button" onClick={() => void this.props.controller.exportBackup().catch(() => this.props.controller.exportStoredBackup()).then(() => this.setState({ message: '백업 다운로드를 요청했습니다.' })).catch(() => this.setState({ message: '백업을 읽지 못했습니다. 기존 저장은 보존했습니다. 다시 열어 확인해 주세요.' }))}>백업 저장</button><button type="button" onClick={() => void this.props.controller.platform.act('export-diagnostics')}>진단 파일 저장</button>{this.state.retries < 1 && <button type="button" onClick={() => this.setState(current => ({ failed: false, retries: current.retries + 1 }))}>화면 재시도</button>}<button type="button" onClick={() => location.reload()}>게임 다시 열기</button>{this.state.message && <p role="status">{this.state.message}</p>}</section></main>;
  }
}
