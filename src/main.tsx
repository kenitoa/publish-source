import { createRoot } from 'react-dom/client';
import { App } from './application/App';
import { GameController } from './application/controller';
import { GameErrorBoundary } from './application/ErrorBoundary';

const container=document.getElementById('root');
if(!container)throw new Error('게임 화면을 연결할 요소가 없습니다.');
const controller=new GameController();
createRoot(container).render(<GameErrorBoundary controller={controller}><App controller={controller} /></GameErrorBoundary>);
void controller.initialize();
void controller.platform.initialize();
window.addEventListener('pagehide',()=>controller.dispose(),{once:true});
window.addEventListener('pageshow',event=>{if(event.persisted)window.location.reload();});
