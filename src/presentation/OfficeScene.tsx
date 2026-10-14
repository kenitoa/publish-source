import { useEffect, useRef, useState } from 'react';
import { asset, frame } from './assets';
import type { GameViewModel } from './types';
import { departmentName } from './format';
import { decorationSpot, floorAnchor, officeLayout, staffAnchor } from './office-layout';

const imageCache = new Map<string, HTMLImageElement>();
const MAX_CACHED_IMAGES = 20;
function cachedImage(id: string): HTMLImageElement | null {
  const source = asset(id); if (!source) return null;
  let image = imageCache.get(id);
  if (!image) { image = new Image(); image.decoding = 'async'; image.src = source.url; }
  imageCache.delete(id); imageCache.set(id, image);
  while (imageCache.size > MAX_CACHED_IMAGES) { const oldest = imageCache.keys().next().value; if (!oldest) break; imageCache.delete(oldest); }
  return image;
}
interface Drawable { id: string; index: number; x: number; y: number; width?: number; height?: number; shadow?: boolean; pedestal?: boolean }

/** A live office composed from the authored room, desk and character atlases. */
export function OfficeScene({ view }: { view: GameViewModel }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef(view);
  const [failed, setFailed] = useState<string[]>([]);
  const [retryNonce, setRetryNonce] = useState(0);
  const stage = Math.min(6, Math.max(1, view.company.stage));
  const members = view.staff.filter(person => person.hired && person.placement !== 'bench');
  const sceneKey = JSON.stringify({ stage, levels: view.departments.map(item => item.level), members: members.map(item => [item.id, item.department, item.placement]), theme: view.theme, decorations: view.placedDecorations, owned: view.decorations.filter(item => item.owned).map(item => item.id), focus: view.company.focusActive, coordinator: view.company.coordinatorHired, motion: view.settings.reducedMotion, earning: view.company.netMinorPerMinute > 0 });
  useEffect(() => { viewRef.current = view; }, [view]);
  useEffect(() => {
    void sceneKey;
    const view = viewRef.current;
    const stage = Math.min(6, Math.max(1, view.company.stage));
    const shellId = stage === 1 ? 'OFF01_SHELL' : `OFF0${stage}_shell`;
    const members = view.staff.filter(person => person.hired && person.placement !== 'bench');
    const canvas = canvasRef.current; if (!canvas) return;
    const context = canvas.getContext('2d'); if (!context) return;
    let width = 0; let height = 0; let animation = 0; let disposed = false; let visible = true; let lastFrame = -1000;
    const images = new Map<string, HTMLImageElement>();
    const imageHandlers: (() => void)[] = [];
    const pendingFailures = new Set<string>();
    let draw: (now: number) => void = () => undefined;
    const requestDraw = () => { if (!disposed && !animation && !document.hidden && visible) animation = requestAnimationFrame(draw); };
    const getImage = (id: string): HTMLImageElement | null => {
      let image = images.get(id);
      if (!image) {
        const candidate = cachedImage(id); if (!candidate) return null;
        image = candidate; images.set(id, image);
        const complete = () => { pendingFailures.delete(id); setFailed([...pendingFailures]); requestDraw(); };
        const error = () => { pendingFailures.add(id); setFailed([...pendingFailures]); requestDraw(); };
        image.addEventListener('load', complete); image.addEventListener('error', error);
        imageHandlers.push(() => { image!.removeEventListener('load', complete); image!.removeEventListener('error', error); });
      }
      if (image.complete && image.naturalWidth === 0 && !pendingFailures.has(id)) { pendingFailures.add(id); setFailed([...pendingFailures]); }
      return image.complete && image.naturalWidth > 0 ? image : null;
    };
    const shell = asset(shellId); if (!shell) return;
    const reduceMotion = view.settings.reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const resize = () => {
      width = canvas.clientWidth; height = canvas.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      requestDraw();
    };
    const observer = new ResizeObserver(resize); observer.observe(canvas);
    draw = (now: number) => {
      animation = 0;
      if (disposed) return;
      if (!visible || document.hidden) return;
      if (!reduceMotion && now - lastFrame < 1000 / 15) { requestDraw(); return; }
      lastFrame = now;
      const frameStarted = performance.now();
      canvas.dataset.redrawCount = String(Number(canvas.dataset.redrawCount ?? 0) + 1);
      context.clearRect(0, 0, width, height);
      const room = getImage(shellId);
      const scale = Math.min(width / shell.width, height / shell.height);
      const roomWidth = shell.width * scale; const roomHeight = shell.height * scale;
      const left = (width - roomWidth) / 2; const top = (height - roomHeight) / 2;
      if (room) context.drawImage(room, left, top, roomWidth, roomHeight);
      const wide = shell.width / shell.height > 1.8;
      const layout = officeLayout(stage);
      const stations = layout.stations;
      const objects: Drawable[] = [];
      const drawObject = (object: Drawable) => {
        const image = getImage(object.id); const region = frame(object.id, object.index);
        if (!image || !region) return;
        const objectWidth = object.width ? roomWidth * object.width : roomHeight * (object.height ?? .20) * region.width / region.height;
        const objectHeight = object.height ? roomHeight * object.height : objectWidth * region.height / region.width;
        const x = left + object.x * roomWidth; const baseY = top + object.y * roomHeight;
        const y = baseY - (object.pedestal ? roomHeight * .018 : 0);
        if (object.pedestal) {
          const half=objectWidth*.62; const depth=roomHeight*.014;
          context.fillStyle='#a77b48'; context.beginPath(); context.moveTo(x-half,baseY-depth); context.lineTo(x,baseY+depth); context.lineTo(x+half,baseY-depth); context.lineTo(x+half,baseY+depth*.2); context.lineTo(x,baseY+depth*2.2); context.lineTo(x-half,baseY+depth*.2); context.closePath(); context.fill();
          context.fillStyle='#e2bf86'; context.beginPath(); context.moveTo(x-half,baseY-depth); context.lineTo(x,baseY-depth*3); context.lineTo(x+half,baseY-depth); context.lineTo(x,baseY+depth); context.closePath(); context.fill();
        }
        if (object.shadow) { context.fillStyle = 'rgba(35,55,67,.12)'; context.beginPath(); context.ellipse(x, y - objectHeight * .025, objectWidth * .23, objectHeight * .025, 0, 0, Math.PI * 2); context.fill(); }
        context.drawImage(image, region.x, region.y, region.width, region.height, x - objectWidth / 2, y - objectHeight, objectWidth, objectHeight);
      };
      view.departments.forEach((department, index) => {
        const station = stations[index]; if (!station) return;
        const levelFrame = department.level >= 20 ? 2 : department.level >= 5 ? 1 : 0;
        objects.push({ id: 'AT01', index: index * 3 + levelFrame, x: station.x, y: station.y, width: wide ? .18 : .20, shadow: true });
        const assigned = members.filter(person => person.department === department.id);
        assigned.forEach((person, staffIndex) => {
          const phase = (now / 1000 + staffIndex * 2.3 + index * 1.7) % 18;
          const walking = !reduceMotion && phase > 12;
          const progress = walking ? Math.sin((phase - 12) / 6 * Math.PI) : 0;
          const pose = walking ? 1 + Math.floor(now / 260) % 2 : person.placement === 'mentor' ? 5 : 3;
          objects.push({ id: `${person.id}_pose_atlas`, index: pose, ...staffAnchor(stage,index,staffIndex,progress), height: wide ? .22 : .20, shadow: true });
        });
      });
      objects.push({ id: 'F00_pose_atlas', index: view.company.focusActive ? 4 : 0, ...floorAnchor(stage,layout.founder), height: wide ? .29 : .26, shadow: true });
      if (view.company.coordinatorHired) objects.push({ id: 'B00_pose_atlas', index: 0, ...floorAnchor(stage,layout.coordinator), height: wide ? .28 : .25, shadow: true });
      if (stage >= 2 && !view.placedDecorations.some(item=>item.slot===0)) objects.push({ id: 'AT02', index: 0, ...floorAnchor(stage,layout.displays[0]!, .05), width: .10 });
      if (stage >= 3 && !view.placedDecorations.some(item=>item.slot===1)) objects.push({ id: 'AT02', index: 4, ...floorAnchor(stage,layout.displays[1]!, .05), width: .10 });
      if (view.theme === 'E01') objects.push({ id: 'AT03', index: 6, x: .82, y: .49, width: .055 });
      if (view.theme === 'E02') objects.push({ id: 'AT03', index: 11, ...floorAnchor(stage,{x:.83,y:.70},.05), width: .105 });
      if (view.theme === 'E03') objects.push({ id: 'TEAM01', index: 0, x: .68, y: wide ? .35 : .41, width: .17 });
      view.placedDecorations.forEach(placement => {
        const decoration = view.decorations.find(entry => entry.id === placement.decorationId);
        const spot = decoration ? decorationSpot(stage,placement.slot,decoration.assetId,decoration.frame) : null;
        if (decoration?.owned && spot) objects.push({ id: decoration.assetId, index: decoration.frame, ...spot });
      });
      objects.sort((a, b) => a.y - b.y).forEach(drawObject);
      if (!reduceMotion && view.company.netMinorPerMinute > 0) {
        const drift = (now / 1000 % 3) / 3;
        context.globalAlpha = Math.sin(drift * Math.PI) * .6;
        context.fillStyle = '#087F82'; context.font = `700 ${Math.max(12, roomWidth * .019)}px system-ui`;
        context.fillText('+ C', left + roomWidth * .76, top + roomHeight * (.48 - drift * .08)); context.globalAlpha = 1;
      }
      if (!reduceMotion) requestDraw();
      canvas.dataset.lastDrawMs = (performance.now() - frameStarted).toFixed(2);
    };
    resize();
    const intersection = new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting ?? true; if (visible) requestDraw(); }); intersection.observe(canvas);
    const visibilityChanged = () => requestDraw(); document.addEventListener('visibilitychange', visibilityChanged);
    requestDraw();
    return () => { disposed = true; cancelAnimationFrame(animation); observer.disconnect(); intersection.disconnect(); document.removeEventListener('visibilitychange', visibilityChanged); imageHandlers.forEach(remove => remove()); images.clear(); };
  }, [sceneKey, retryNonce]);
  const retryImages = () => { failed.forEach(id => imageCache.delete(id)); setFailed([]); setRetryNonce(value => value + 1); };
  return <div className={`office-scene office-stage-${stage} office-theme-${view.theme}`}><div className="office-sunlight" aria-hidden="true" /><canvas ref={canvasRef} role="img" aria-label={`${view.company.name}의 사무실. ${view.departments.map(department => `${departmentName[department.id]} ${department.level}레벨`).join(', ')}. 근무 중인 직원 ${members.length}명.`} />{failed.length > 0 && <div className="scene-load-notice" role="status">사무실 그림 일부를 불러오지 못했어요. 회사 운영과 저장은 계속됩니다.<button type="button" onClick={retryImages}>그림 다시 불러오기</button></div>}<div className="office-scene-caption"><span className="live-dot" aria-hidden="true" />우리의 작은 회사가 자라고 있어요<span>{members.length}명 근무 중</span></div></div>;
}
