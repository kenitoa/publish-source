import type { PlatformAction, RuntimePlatformStatus } from '../presentation/types';

interface OfflineManifest { version: string; files: string[] }
export interface DiagnosticEvent { at: string; operation: string; code: string; id: string }
export function diagnosticCode(error: unknown, fallback: string): string {
  if (error instanceof DOMException) {
    if (error.name === 'QuotaExceededError') return 'STORAGE_QUOTA';
    if (error.name === 'SecurityError') return 'STORAGE_ACCESS_DENIED';
    if (error.name === 'VersionError') return 'STORAGE_FUTURE_VERSION';
    if (error.name === 'AbortError') return 'TRANSACTION_ABORTED';
    if (error.name === 'NotAllowedError') return 'USER_GESTURE_REQUIRED';
  }
  if (error instanceof Error) {
    if (/다른 탭|다른 창|운영 권한/.test(error.message)) return 'WRITER_CONFLICT';
    if (/검증값|손상/.test(error.message)) return 'CHECKSUM_MISMATCH';
    if (/버전/.test(error.message)) return 'SAVE_VERSION_UNSUPPORTED';
    if (/8MB|구조가 너무/.test(error.message)) return 'SAVE_LIMIT_REACHED';
  }
  return fallback;
}
/** The controlling worker serves its own cached manifest. Firefox's offline
 * no-store/reload fetch path bypasses that response; an uncontrolled startup
 * still bypasses the HTTP cache to discover the actual deployed build. */
function manifestRequestCache(controlled: boolean): RequestCache { return controlled ? 'default' : 'no-store'; }
function download(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function readBackupDate(): string | null {
  try { return localStorage.getItem('company-idle-last-backup'); } catch { return null; }
}
/** Browser services are observable separately from game economics. No remote diagnostics. */
export class RuntimePlatform {
  private value: RuntimePlatformStatus = {
    buildVersion: '확인 중', saveVersion: '2', economyVersion: '1.1', contentVersion: '1.1',
    offline: { state: 'checking', cached: 0, total: 0, errorCode: null, updateAvailable: false },
    storage: { origin: location.origin, persisted: null, usageBytes: null, quotaBytes: null, lastBackupAt: readBackupDate(), payloadBytes: null, archivedFiles:0 },
    audio: { state: 'muted' }, diagnosticsId: null,
  };
  private listeners = new Set<() => void>();
  private events: DiagnosticEvent[] = [];
  private registration: ServiceWorkerRegistration | null = null;
  private manifest: OfflineManifest | null = null;
  private initializing = false;
  private stopped = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private performanceObserver: PerformanceObserver | null = null;
  private measurements: Record<string, { samples: number; totalMs: number; maxMs: number; over50Ms: number }> = {};
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  getSnapshot = (): RuntimePlatformStatus => this.value;
  private publish(): void { this.value = { ...this.value, offline: { ...this.value.offline }, storage: { ...this.value.storage }, audio: { ...this.value.audio } }; for (const listener of this.listeners) listener(); }
  record(operation: string, error: unknown, fallback: string): void {
    const event = { at: new Date().toISOString(), operation, code: diagnosticCode(error, fallback), id: crypto.randomUUID() };
    this.events = [...this.events.slice(-49), event]; this.value.diagnosticsId = event.id;
    console.warn(JSON.stringify({ timestamp: event.at, level: 'warn', service: 'company-idle', operation, code: event.code, diagnosticId: event.id })); this.publish();
  }
  setVersions(schema: number, economy: string, content: string): void {
    this.value.saveVersion = String(schema); this.value.economyVersion = economy; this.value.contentVersion = content;
  }
  setPayloadBytes(bytes: number): void { this.value.storage.payloadBytes = bytes; this.publish(); }
  setArchiveFiles(count:number):void{this.value.storage.archivedFiles=count;this.publish();}
  measure(operation:string,durationMs:number):void {
    if(!Number.isFinite(durationMs)||durationMs<0)return;
    const previous=this.measurements[operation]??{samples:0,totalMs:0,maxMs:0,over50Ms:0};
    this.measurements[operation]={samples:previous.samples+1,totalMs:previous.totalMs+durationMs,maxMs:Math.max(previous.maxMs,durationMs),over50Ms:previous.over50Ms+(durationMs>50?1:0)};
  }
  setAudio(state: RuntimePlatformStatus['audio']['state']): void { if (this.value.audio.state !== state) { this.value.audio.state = state; this.publish(); } }
  backupExported(): void {
    const date = new Date().toISOString(); this.value.storage.lastBackupAt = date;
    try { localStorage.setItem('company-idle-last-backup', date); } catch (error) { this.record('backup_metadata', error, 'BACKUP_DATE_UNAVAILABLE'); }
    this.publish();
  }
  private message = (event: MessageEvent<unknown>): void => {
    if (!event.data || typeof event.data !== 'object') return;
    const data = event.data as Record<string, unknown>;
    if (data.type !== 'COMPANY_OFFLINE_PROGRESS' || typeof data.cached !== 'number' || typeof data.total !== 'number') return;
    // A waiting new version may download while the active version remains ready.
    if (this.value.offline.state !== 'ready') { this.value.offline.state = 'installing'; this.value.offline.cached = data.cached; this.value.offline.total = data.total; this.publish(); }
  };
  async initialize(): Promise<void> {
    if (this.initializing || this.stopped) return; this.initializing = true;
    if(typeof PerformanceObserver!=='undefined'&&PerformanceObserver.supportedEntryTypes.includes('longtask')&&!this.performanceObserver){this.performanceObserver=new PerformanceObserver(list=>{for(const entry of list.getEntries())this.measure('main_thread_longtask',entry.duration);});this.performanceObserver.observe({type:'longtask',buffered:true});}
    await this.inspectStorage();
    if(import.meta.env.PROD){
      try{const response=await fetch(new URL('offline-manifest.json',document.baseURI),{cache:manifestRequestCache(Boolean(navigator.serviceWorker?.controller))});if(response.ok){const data:unknown=await response.json();if(data&&typeof data==='object'&&'version' in data&&typeof data.version==='string'&&/^[a-f0-9]{16}$/.test(data.version)){this.value.buildVersion=data.version;this.publish();}}}
      catch(error){this.record('build_metadata',error,'BUILD_METADATA_UNAVAILABLE');}
    }
    if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !isSecureContext) {
      this.value.offline.state = 'unsupported'; this.publish(); this.initializing = false; return;
    }
    navigator.serviceWorker.addEventListener('message', this.message);
    try {
      this.registration = await navigator.serviceWorker.register(new URL('sw.js', document.baseURI).href, { updateViaCache: 'none' });
      const watchInstalling = () => {
        const installing = this.registration?.installing;
        installing?.addEventListener('statechange', () => {
          if (installing.state === 'redundant' && this.value.offline.state !== 'ready') { this.value.offline.state = 'failed'; this.value.offline.errorCode = 'CACHE_INSTALL_FAILED'; this.publish(); }
          void this.inspectOffline();
        });
      };
      this.registration.addEventListener('updatefound', watchInstalling);watchInstalling();
      navigator.serviceWorker.addEventListener('controllerchange', this.controllerChanged);
      await this.inspectOffline();
      this.timer = setInterval(() => {
        if (document.hidden) return;
        if (this.value.offline.state !== 'ready') void this.inspectOffline();
        else { const waiting = Boolean(this.registration?.waiting); if (waiting !== this.value.offline.updateAvailable) { this.value.offline.updateAvailable = waiting; this.publish(); } }
      }, 5000);
    } catch (error) { this.value.offline.state = 'failed'; this.value.offline.errorCode = diagnosticCode(error, 'CACHE_UNAVAILABLE'); this.record('offline_cache', error, 'CACHE_UNAVAILABLE'); }
    finally { this.initializing = false; this.publish(); }
  }
  private controllerChanged = (): void => { void this.inspectOffline(); };
  private async inspectOffline(): Promise<void> {
    if (this.stopped) return;
    try {
      // Active worker serves its own manifest, so readiness always names this session's build.
      const response = await fetch(new URL('offline-manifest.json', document.baseURI), { cache: manifestRequestCache(Boolean(navigator.serviceWorker.controller)) });
      if (!response.ok) throw new Error('CACHE_MANIFEST_UNAVAILABLE');
      const raw: unknown = await response.json();
      if (!raw || typeof raw !== 'object' || !('version' in raw) || typeof raw.version !== 'string' || !('files' in raw) || !Array.isArray(raw.files) || raw.files.some(file => typeof file !== 'string')) throw new Error('CACHE_MANIFEST_INVALID');
      this.manifest = { version: raw.version, files: raw.files as string[] };
      this.value.buildVersion = this.manifest.version;
      const keys = await caches.keys(); const key = `company-idle-runtime-${this.manifest.version}`;
      let cached = 0;
      if (keys.includes(key)) {
        const cache = await caches.open(key); const found = await Promise.all(this.manifest.files.map(file => cache.match(new URL(file, document.baseURI), { ignoreVary: true })));
        cached = found.filter(Boolean).length;
      }
      this.value.offline.cached = cached; this.value.offline.total = this.manifest.files.length;
      this.value.offline.updateAvailable = Boolean(this.registration?.waiting && navigator.serviceWorker.controller);
      if (cached === this.manifest.files.length && cached > 0) { this.value.offline.state = 'ready'; this.value.offline.errorCode = null; }
      else if (this.registration?.installing || this.registration?.waiting) this.value.offline.state = 'installing';
      else if (navigator.serviceWorker.controller || this.registration?.active) { this.value.offline.state = 'failed'; this.value.offline.errorCode = 'CACHE_INCOMPLETE'; }
      else if(this.value.offline.state !== 'failed') this.value.offline.state = 'checking';
      this.publish();
    } catch (error) {
      // A complete installed cache still opens offline. No promise based only on saved company data.
      if (this.value.offline.state !== 'ready') { this.value.offline.state = 'failed'; this.value.offline.errorCode = 'CACHE_MANIFEST_UNAVAILABLE'; this.record('offline_manifest', error, 'CACHE_MANIFEST_UNAVAILABLE'); }
    }
  }
  async inspectStorage(): Promise<void> {
    try {
      this.value.storage.persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
      const estimate = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
      this.value.storage.usageBytes = estimate?.usage ?? null; this.value.storage.quotaBytes = estimate?.quota ?? null; this.publish();
    } catch (error) { this.record('storage_estimate', error, 'STORAGE_ESTIMATE_UNAVAILABLE'); }
  }
  async act(action: PlatformAction): Promise<void> {
    if (action === 'export-diagnostics') { download(JSON.stringify({ format: 'company-idle-diagnostics', version: 1, createdAt: new Date().toISOString(), buildVersion: this.value.buildVersion, saveVersion: this.value.saveVersion, economyVersion: this.value.economyVersion, contentVersion: this.value.contentVersion, offline: this.value.offline, storage: { persisted: this.value.storage.persisted, usageBytes: this.value.storage.usageBytes, quotaBytes: this.value.storage.quotaBytes, payloadBytes: this.value.storage.payloadBytes }, audio: this.value.audio, performance:this.measurements, events: this.events }, null, 2), '회사키우기_지원정보.json'); return; }
    if (action === 'request-persistence') {
      try { if (navigator.storage?.persist) await navigator.storage.persist(); await this.inspectStorage(); } catch (error) { this.record('storage_persistence', error, 'PERSISTENCE_REQUEST_FAILED'); } return;
    }
    if (action === 'retry-offline') {
      this.value.offline.state = 'checking'; this.value.offline.errorCode = null; this.publish();
      if (!this.registration) { await this.initialize(); return; }
      try { await this.registration.update(); await this.inspectOffline(); } catch (error) { this.value.offline.state = 'failed'; this.value.offline.errorCode = 'CACHE_RETRY_FAILED'; this.record('offline_retry', error, 'CACHE_RETRY_FAILED'); } return;
    }
    if (action === 'check-update') { try { await this.registration?.update(); await this.inspectOffline(); } catch (error) { this.record('check_update', error, 'UPDATE_CHECK_FAILED'); } return; }
    if (action === 'apply-update') throw new Error('저장 확정 후 Controller에서 업데이트를 적용해야 합니다.');
  }
  async activateWaiting(): Promise<void> {
    if (!this.registration?.waiting) return;
    const previousController=navigator.serviceWorker.controller;
    await new Promise<void>((resolve, reject) => {
      const channel = new MessageChannel();let accepted=false;let activated=false;
      const cleanup=()=>{clearTimeout(timeout);channel.port1.close();navigator.serviceWorker.removeEventListener('controllerchange',changed);};
      const done=()=>{if(accepted&&activated){cleanup();resolve();}};
      const changed=()=>{activated=navigator.serviceWorker.controller!==null&&navigator.serviceWorker.controller!==previousController;done();};
      const timeout = setTimeout(() => {cleanup();reject(new Error('UPDATE_HANDOFF_TIMEOUT'));}, 15000);
      navigator.serviceWorker.addEventListener('controllerchange',changed);
      channel.port1.onmessage = event => { if (event.data?.type === 'UPDATE_ACCEPTED') { accepted=true;done(); } };
      this.registration!.waiting!.postMessage({ type: 'COMPANY_ACTIVATE_UPDATE' }, [channel.port2]);
    });
  }
  dispose(): void { this.stopped = true; if (this.timer) clearInterval(this.timer);this.performanceObserver?.disconnect(); navigator.serviceWorker?.removeEventListener('message', this.message); navigator.serviceWorker?.removeEventListener('controllerchange', this.controllerChanged); }
}
