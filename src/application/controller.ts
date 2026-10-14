import { createGame,advanceGame,applyGameCommand,companyContext,gameObservations } from '../domain/game';
import type { GameState,GameCommand,GameResult,PlayerIntent } from '../domain/game';
import { elapsedCompanyTime } from '../domain/clock';
import { assertGameState } from '../domain/save-validation';
import { assertLegacyGameState } from '../domain/save-validation';
import { migrateGameState } from '../domain/migration';
import { knowledgeCompanyContext } from '../domain/meta';
import { planHistorySeal,shouldSealHistory } from '../domain/history-checkpoint';
import { getCompanyView } from '../domain/company';
import { evaluateProgress } from '../domain/progress';
import { SaveStorage } from '../infrastructure/storage';
import { createBackup,readBackup,MAX_BACKUP_BYTES,serializeExact } from '../infrastructure/codec';
import { GameAudio } from '../infrastructure/audio';
import { RuntimePlatform } from '../infrastructure/platform';
import { createArchiveZip } from '../infrastructure/archive-zip';
import { describeArchiveChain } from '../infrastructure/archive-chain';
import { previewEconomicChoice } from './economic-preview';
import type { EconomicPreviewIntent, EconomicPreviewResult } from './economic-preview';
import type { PlatformAction } from '../presentation/types';
import { buildGameView } from './view-model';
import type { GameViewModel } from '../presentation/types';

export interface ControllerSnapshot {view:GameViewModel;needsNewCompany:boolean;fatal:boolean;catchupProgress:number;notice:string|null;viewEpoch:number}
interface PendingCommand {command:GameCommand;resolve:(result:GameResult)=>void}
const immediateIntents=new Set(['set_settings','confirm_name','pin_goal','set_strategy','set_ending','read_explainer','read_report','record_goal_action','set_decoration','set_theme','view_ending','practice_start','read_stock_intro','claim_quest','claim_achievement','mark_notifications_read']);

export class GameController {
  readonly platform=new RuntimePlatform();
  private game:GameState=createGame(Date.now());
  private storage=new SaveStorage();
  private audio=new GameAudio();
  private listeners=new Set<()=>void>();
  private snapshot:ControllerSnapshot;
  private runtime={busy:false,readOnly:true,loading:true,savedAt:null as string|null,error:null as string|null};
  private needsNewCompany=false;
  private fatal=false;
  private notice:string|null=null;
  private viewEpoch=0;
  private progress=0;
  private pending:PendingCommand[]=[];
  private pumping=false;
  private idleWaiters:(()=>void)[]=[];
  private ticker:ReturnType<typeof setInterval>|null=null;
  private heartbeat:ReturnType<typeof setInterval>|null=null;
  private releaseLock:(()=>void)|null=null;
  private channel:BroadcastChannel|null=null;
  private lastSaveWallMs=0;
  private lastSaveMonotonicMs=0;
  private sessionWallMs=Date.now();
  private sessionMonotonicMs=performance.now();
  private databaseReady=false;
  private disposed=false;

  constructor(){this.snapshot={view:buildGameView(this.game,this.runtime),needsNewCompany:false,fatal:false,catchupProgress:0,notice:null,viewEpoch:0};}
  subscribe=(listener:()=>void):(()=>void)=>{this.listeners.add(listener);return()=>this.listeners.delete(listener);};
  getSnapshot=():ControllerSnapshot=>this.snapshot;
  private publish():void {
    const settings=this.game.progress.settings;
    this.audio.configure(settings.soundMuted,settings.volume,settings.musicVolume,settings.effectsVolume,this.game.company.officeStage);
    this.platform.setVersions(this.game.schemaVersion,this.game.economyVersion,this.game.contentVersion);this.platform.setAudio(this.audio.state);
    this.snapshot={view:buildGameView(this.game,this.runtime),needsNewCompany:this.needsNewCompany,fatal:this.fatal,catchupProgress:this.progress,notice:this.notice,viewEpoch:this.viewEpoch};
    for(const listener of this.listeners)listener();
  }
  private reportError(error:unknown,fatal=false):void {
    this.runtime.error=error instanceof Error?error.message:'회사 기록을 처리하지 못했습니다. 현재 상태를 보존했습니다.';
    this.fatal=fatal;this.platform.record('local_state',error,fatal?'LOAD_FAILED':'COMMIT_FAILED');this.publish();
  }
  private async idle():Promise<void>{if(!this.pumping)return;await new Promise<void>(resolve=>this.idleWaiters.push(resolve));}
  private dropWriterLock():void {const release=this.releaseLock;this.releaseLock=null;release?.();}
  private beginSessionClock():void {this.sessionWallMs=Date.now();this.sessionMonotonicMs=performance.now();}
  private simulationNow():number {return this.sessionWallMs+Math.floor(Math.max(0,performance.now()-this.sessionMonotonicMs));}
  private async acquireWriter():Promise<boolean>{
    if(this.releaseLock)return this.storage.acquire(true);
    if(navigator.locks){
      const acquired=await new Promise<boolean>((resolve,reject)=>{
        void navigator.locks.request('company-idle-single-writer',{ifAvailable:true},async lock=>{
          if(!lock){resolve(false);return;}
          const untilReleased=new Promise<void>(done=>{this.releaseLock=done;});resolve(true);await untilReleased;
        }).catch(reject);
      });
      if(!acquired)return false;
    }
    const leased=await this.storage.acquire(Boolean(this.releaseLock));
    if(!leased)this.dropWriterLock();
    return leased;
  }
  async initialize():Promise<void>{
    try{
      await this.storage.open();this.databaseReady=true;
      this.runtime.readOnly=!await this.acquireWriter();
      const loaded=await this.storage.load(migrateGameState);
      this.beginSessionClock();
      if(loaded.state!==null){assertGameState(loaded.state);this.game=loaded.state;this.runtime.savedAt=loaded.savedAt===null?null:new Date(loaded.savedAt).toLocaleString('ko-KR');}
      else this.needsNewCompany=true;
      this.platform.setArchiveFiles(await this.storage.historyCount(this.game.lineageId));
      this.runtime.loading=false;this.fatal=false;
      if(loaded.recovered)this.notice='직전 정상 저장 세대에서 회사를 복구했습니다. 현재 기록을 백업해 주세요.';
      this.channel=typeof BroadcastChannel==='undefined'?null:new BroadcastChannel('company-idle-save-updates');
      if(this.channel)this.channel.onmessage=event=>{if(this.runtime.readOnly&&event.data?.type==='saved')void this.refreshReader();};
      this.ticker=setInterval(()=>{void this.pump();},200);
      this.heartbeat=setInterval(()=>{if(!this.runtime.readOnly&&!this.disposed)void this.storage.acquire().then(held=>{if(!held){this.runtime.readOnly=true;this.runtime.error='다른 창으로 운영 권한이 이동했습니다.';this.publish();}}).catch(error=>this.reportError(error));},2000);
      document.addEventListener('visibilitychange',this.visibilityChanged);
      this.publish();
      if(!this.runtime.readOnly&&!this.needsNewCompany)await this.pump(true);
    }catch(error){this.runtime.loading=false;this.reportError(error,true);}
  }
  private visibilityChanged=():void=>{if(!document.hidden)void this.pump(true);};
  private async refreshReader():Promise<void>{
    try{const loaded=await this.storage.load(migrateGameState);if(loaded.state){assertGameState(loaded.state);this.game=loaded.state;this.needsNewCompany=false;this.platform.setArchiveFiles(await this.storage.historyCount(this.game.lineageId));this.runtime.savedAt=loaded.savedAt===null?null:new Date(loaded.savedAt).toLocaleString('ko-KR');this.publish();}else if(loaded.deleted){this.needsNewCompany=true;this.publish();}}
    catch(error){this.reportError(error);}
  }
  async takeOwnership():Promise<GameResult>{
    await this.idle();
    try{if(!await this.acquireWriter())return {ok:false,code:'OWNER_ACTIVE',message:'다른 창이 아직 회사를 운영하고 있습니다. 그 창을 닫은 뒤 다시 시도해 주세요.'};
      const loaded=await this.storage.load(migrateGameState);this.beginSessionClock();if(loaded.state){assertGameState(loaded.state);this.game=loaded.state;this.needsNewCompany=false;}else this.needsNewCompany=true;
      this.runtime.readOnly=false;this.runtime.error=null;this.fatal=false;this.platform.setArchiveFiles(await this.storage.historyCount(this.game.lineageId));this.viewEpoch+=1;this.publish();await this.pump(true);
      return {ok:true,code:'OWNER_ACQUIRED',message:'이 창에서 회사를 이어갑니다.'};
    }catch(error){this.reportError(error);return {ok:false,code:'OWNER_FAILED',message:this.runtime.error??'운영 권한을 확인하지 못했습니다.'};}
  }
  async createCompany(name:string):Promise<GameResult>{
    await this.idle();
    if(this.runtime.readOnly)return {ok:false,code:'READ_ONLY',message:'다른 창의 운영을 먼저 종료해 주세요.'};
    if(!this.needsNewCompany)return {ok:false,code:'COMPANY_EXISTS',message:'기존 회사를 보존했습니다. 삭제 없이 새 회사로 덮어쓰지 않습니다.'};
    try{
      this.beginSessionClock();const state=createGame(this.sessionWallMs);state.progress.settings.reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
      const named=applyGameCommand(state,{id:`${state.lineageId}:name`,intent:{type:'confirm_name',payload:{name}}});
      if(!named.result.ok)return named.result;
      this.runtime.busy=true;this.publish();assertGameState(named.state);await this.storage.save(named.state);this.game=named.state;
      this.needsNewCompany=false;this.fatal=false;this.runtime.error=null;this.platform.setArchiveFiles(0);this.lastSaveWallMs=Date.now();this.lastSaveMonotonicMs=performance.now();this.runtime.savedAt=new Date(this.lastSaveWallMs).toLocaleString('ko-KR');
      this.channel?.postMessage({type:'saved'});return {ok:true,code:'CREATED',message:'새 회사의 첫 책상을 준비했습니다.'};
    }catch(error){this.reportError(error);return {ok:false,code:'CREATE_FAILED',message:this.runtime.error??'새 회사를 저장하지 못했습니다.'};}
    finally{this.runtime.busy=false;this.publish();}
  }
  private async persist():Promise<void>{
    const started=performance.now();
    assertGameState(this.game);if(!await this.storage.acquire())throw new Error('다른 창이 운영 권한을 가지고 있습니다. 현재 기록을 백업하고 운영 창을 확인해 주세요.');
    const seal=shouldSealHistory(this.game)?planHistorySeal(this.game):null;
    if(seal)assertGameState(seal.state);
    const savedAt=await this.storage.save(seal?.state??this.game,seal?.archive);if(seal){this.game=seal.state;this.platform.setArchiveFiles(await this.storage.historyCount(this.game.lineageId));}
    this.lastSaveWallMs=Date.now();this.lastSaveMonotonicMs=performance.now();this.runtime.savedAt=new Date(savedAt).toLocaleString('ko-KR');this.runtime.error=null;
    this.platform.setPayloadBytes(new TextEncoder().encode(serializeExact(this.game)).length);void this.platform.inspectStorage();
    this.platform.measure('verified_save',performance.now()-started);
    this.channel?.postMessage({type:'saved'});
  }
  private async pump(returning=false):Promise<void>{
    if(this.pumping||this.disposed||this.runtime.readOnly||this.runtime.loading||this.needsNewCompany||this.fatal||this.runtime.error)return;
    const elapsed=elapsedCompanyTime(this.game.clock,this.simulationNow());if(elapsed.seconds===0)return;
    this.pumping=true;const before=this.game;const requests=this.pending.splice(0);const results:{id:string;result:GameResult}[]=[];const completed:string[]=[];
    if(elapsed.seconds>2||requests.length>0){this.runtime.busy=true;this.publish();}
    try{
      let next=this.game;let remaining=elapsed.seconds;let first=true;let quantum=120;
      while(remaining>0){
        const chunk=Math.min(remaining,quantum);const started=performance.now();const advanced=advanceGame(next,chunk,first?requests.map(item=>item.command):[]);next=advanced.state;
        const duration=performance.now()-started;this.platform.measure('catchup_chunk',duration);quantum=Math.max(1,Math.min(300,Math.floor(chunk*8/Math.max(duration,.25))));
        results.push(...advanced.results);completed.push(...advanced.completedIds);remaining-=chunk;first=false;
        if(remaining>0){this.progress=(elapsed.seconds-remaining)/elapsed.seconds*100;this.publish();await new Promise<void>(resolve=>setTimeout(resolve,0));}
      }
      next.clock.wallAnchorMs=elapsed.nextAnchorMs;
      if((returning||elapsed.seconds>=30)&&elapsed.actualGapMs>=30000){
        next.resumeReport={id:`resume:${next.lineageId}:${next.company.companySeconds}:${Date.now()}`,wallGapMs:elapsed.actualGapMs,recognizedSeconds:elapsed.seconds,discardedSeconds:elapsed.discardedSeconds,
          grossMinor:next.company.lifetimeProductionGrossMinor-before.company.lifetimeProductionGrossMinor,
          operatingNetMinor:next.company.operatingNetMinor-before.company.operatingNetMinor,cashChangeMinor:next.company.cashMinor-before.company.cashMinor,
          marketCashChangeMinor:next.market.realAccount.cashMinor-before.market.realAccount.cashMinor,completedIds:[...new Set(completed)],acknowledged:false};
      }
      this.game=next;
      if(requests.length>0||elapsed.seconds>2||performance.now()-this.lastSaveMonotonicMs>=5000)await this.persist();
      for(const item of requests)item.resolve(results.find(result=>result.id===item.command.id)?.result??{ok:false,code:'COMMAND_NOT_APPLIED',message:'이번 정산에서 요청이 반영되지 않았습니다.'});
      if(!before.company.campaignCompleted&&next.company.campaignCompleted)this.audio.feedback('ending');else if(before.company.officeStage!==next.company.officeStage)this.audio.feedback('milestone');else if(requests.some(item=>item.command.intent.type==='hire_staff'&&results.find(result=>result.id===item.command.id)?.result.ok))this.audio.feedback('staff');else if(completed.length)this.audio.feedback('complete');else if(requests.some(item=>results.find(result=>result.id===item.command.id)?.result.ok))this.audio.feedback('success');
    }catch(error){
      this.reportError(error);
      for(const item of requests)item.resolve({ok:false,code:'SAVE_FAILED',message:'변경을 확정 저장하지 못했습니다. 새 지출을 멈췄습니다. 백업하거나 다시 저장한 뒤 결과를 확인해 주세요.'});
    }finally{
      this.runtime.busy=false;this.progress=0;this.pumping=false;this.publish();for(const done of this.idleWaiters.splice(0))done();
    }
  }
  dispatch=async(intent:PlayerIntent):Promise<GameResult>=>{
    if(this.runtime.readOnly)return {ok:false,code:'READ_ONLY',message:'다른 창이 운영 중이라 이 창에서는 기록만 볼 수 있습니다.'};
    if(this.needsNewCompany||this.fatal)return {ok:false,code:'NO_ACTIVE_COMPANY',message:'먼저 회사 기록을 만들거나 복구해 주세요.'};
    if(intent.type==='delete_company')return this.deleteCompany(intent.payload??{});
    if(intent.type==='save'){
      await this.idle();try{await this.storage.acquire();if(this.game.progress.planId>0){this.game.progress=structuredClone(this.game.progress);this.game.progress.sessionFacts['plan.normalSaveConfirmed']=true;evaluateProgress(this.game.progress,this.game.company,getCompanyView(this.game.company,companyContext(this.game)),gameObservations(this.game));}await this.persist();this.publish();return {ok:true,code:'SAVED',message:'현재 회사와 거래 기록을 확정 저장했습니다.'};}
      catch(error){this.reportError(error);return {ok:false,code:'SAVE_FAILED',message:this.runtime.error??'저장하지 못했습니다.'};}
    }
    if(this.runtime.error)return {ok:false,code:'SAVE_RETRY_REQUIRED',message:'저장 오류를 해결한 뒤 다음 행동을 진행해 주세요. 현재 상태를 백업할 수 있습니다.'};
    const command={id:`${this.game.lineageId}:e${this.game.extension.history.epoch}:${crypto.randomUUID()}`,intent};
    if(intent.type==='set_settings'){
      const incoming=intent.payload?.settings??intent.payload;
      if(incoming&&typeof incoming==='object'&&!Array.isArray(incoming)){
        const settings=incoming as Record<string,unknown>;const current=this.game.progress.settings;
        const muted=settings.muted??settings.soundMuted;
        this.audio.configure(typeof muted==='boolean'?muted:current.soundMuted,typeof settings.volume==='number'?settings.volume:current.volume,typeof settings.musicVolume==='number'?settings.musicVolume:current.musicVolume,typeof settings.effectsVolume==='number'?settings.effectsVolume:current.effectsVolume,this.game.company.officeStage);
      }
    }
    await this.audio.unlock().catch(error=>{this.platform.record('audio_unlock',error,'AUDIO_GESTURE_REQUIRED');this.platform.setAudio('blocked');});
    const isImmediate=immediateIntents.has(intent.type)||intent.type==='read_story'&&intent.payload?.sceneId!=='STORY01';
    if(isImmediate){
      await this.idle();this.pumping=true;
      try{const applied=applyGameCommand(this.game,command);this.game=applied.state;
        await this.persist();
        if(applied.result.ok)this.audio.feedback('success');else this.audio.feedback('error');this.publish();return applied.result;
      }catch(error){this.reportError(error);return {ok:false,code:'COMMIT_FAILED',message:this.runtime.error??'변경을 확정하지 못했습니다.'};}
      finally{this.pumping=false;for(const done of this.idleWaiters.splice(0))done();}
    }
    return new Promise<GameResult>(resolve=>{this.pending.push({command,resolve});this.runtime.busy=true;this.publish();void this.pump();});
  };
  exportBackup=async():Promise<void>=>{
    await this.idle();if(this.needsNewCompany)throw new Error('내보낼 회사가 없습니다.');
    if(this.pending.length>0)throw new Error('경제 행동의 정산이 아직 확정되지 않았습니다. 완료 결과를 확인한 뒤 백업해 주세요.');
    const content=await createBackup(this.game);const blob=new Blob([content],{type:'application/json'});const url=URL.createObjectURL(blob);
    const anchor=document.createElement('a');anchor.href=url;anchor.download=`회사키우기_백업_${new Date().toISOString().slice(0,10)}.json`;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),10000);this.platform.backupExported();
    if(!this.runtime.readOnly&&this.game.progress.planId>0){
      this.game.progress.sessionFacts['plan.normalSaveConfirmed']=true;this.game.progress.sessionFacts['plan.validBackupExported']=true;
      evaluateProgress(this.game.progress,this.game.company,getCompanyView(this.game.company,companyContext(this.game)),gameObservations(this.game));
      try{await this.persist();}catch(error){this.reportError(error);}
      this.publish();
    }
  };
  importBackup=async(file:File):Promise<GameResult>=>{
    await this.idle();if(this.runtime.readOnly)return {ok:false,code:'READ_ONLY',message:'이 창에 운영 권한이 없어 복구 파일을 적용하지 않았습니다.'};
    if(file.size>MAX_BACKUP_BYTES)return {ok:false,code:'BACKUP_TOO_LARGE',message:'8MB 이하의 JSON 백업 파일을 선택해 주세요.'};
    if(!file.name.toLowerCase().endsWith('.json')&&file.type!=='application/json')return {ok:false,code:'INVALID_FILE_TYPE',message:'회사키우기 JSON 백업 파일을 선택해 주세요.'};
    let content='';this.runtime.busy=true;this.pumping=true;this.publish();
    try{
      content=await file.text();const original=await readBackup(content);const restored=migrateGameState(original);assertGameState(restored);
      // Store the selected verified lineage before any resume simulation. A crash
      // during catch-up can replay only this committed version, never two wallets.
      await this.storage.acquire();await this.storage.save(restored,undefined,original&&typeof original==='object'&&'schemaVersion' in original&&original.schemaVersion===1?original:undefined);this.game=restored;this.beginSessionClock();this.needsNewCompany=false;this.fatal=false;this.runtime.error=null;this.viewEpoch+=1;this.notice='정상 백업을 복구했습니다. 편집 화면도 복구한 회사의 기록으로 새로 열었습니다.';
      this.runtime.savedAt=new Date().toLocaleString('ko-KR');this.platform.setArchiveFiles(await this.storage.historyCount(this.game.lineageId));this.channel?.postMessage({type:'saved'});
      return {ok:true,code:'RESTORED',message:'검증된 회사 기록을 복구했습니다. 지난 시간은 같은 규칙으로 정산합니다.'};
    }catch(error){this.platform.record('backup_import',error,'RESTORE_REJECTED');if(this.databaseReady&&content)await this.storage.preserveFailedImport(content).catch(()=>undefined);return {ok:false,code:'RESTORE_REJECTED',message:error instanceof Error?error.message:'파일을 읽지 못했습니다. 현재 회사를 유지했습니다.'};}
    finally{this.pumping=false;this.runtime.busy=false;this.publish();for(const done of this.idleWaiters.splice(0))done();void this.pump(true);}
  };
  private async deleteCompany(payload:Record<string,unknown>):Promise<GameResult>{
    await this.idle();if(payload.confirmedName!==this.game.progress.companyName||payload.confirmationPhrase!=='기존 회사 삭제')return {ok:false,code:'DELETE_CONFIRMATION_REQUIRED',message:'회사 이름과 삭제 확인 문구를 정확히 입력해 주세요.'};
    this.pumping=true;this.runtime.busy=true;this.publish();
    try{await this.storage.deleteCompany(this.game.lineageId);this.platform.setArchiveFiles(0);this.needsNewCompany=true;this.runtime.savedAt=null;this.runtime.error=null;this.channel?.postMessage({type:'saved'});return {ok:true,code:'DELETED',message:'현재 회사와 이 주소의 해당 회사 보관 이력을 삭제했습니다. 새 회사는 별도로 시작할 수 있습니다.'};}
    catch(error){this.reportError(error);return {ok:false,code:'DELETE_FAILED',message:this.runtime.error??'회사 기록을 삭제하지 못했습니다.'};}
    finally{this.pumping=false;this.runtime.busy=false;this.publish();for(const done of this.idleWaiters.splice(0))done();}
  }
  async retry():Promise<void>{if(!this.databaseReady){await this.initialize();return;}await this.takeOwnership();}
  preview=(intent:EconomicPreviewIntent):EconomicPreviewResult=>{
    if('scope' in intent&&intent.scope==='branch'&&this.game.meta.branch)return previewEconomicChoice(this.game.meta.branch.company,knowledgeCompanyContext(this.game.meta),intent);
    return previewEconomicChoice(this.game.company,companyContext(this.game),intent,company=>companyContext({...this.game,company}));
  };
  platformAction=async(action:PlatformAction):Promise<void>=>{
    try{
      if(action==='audio-preview'){await this.audio.unlock();this.audio.feedback('complete');this.platform.setAudio(this.audio.state);return;}
      if(action==='export-history'){
        const archives=await this.storage.historyArchives(this.game.lineageId);
        if(!archives.length){this.notice='이 주소에는 별도로 보관된 거래 이력이 없습니다. 다른 기기에서 만든 이력 ZIP이 있다면 회사 백업과 함께 보관해 주세요.';this.publish();return;}
        const chain=describeArchiveChain(archives,this.game.extension.history.epoch,this.game.extension.history.previousArchiveHash);
        const index=JSON.stringify({format:'company-idle-history-index',schemaVersion:1,lineageId:this.game.lineageId,currentEpoch:this.game.extension.history.epoch,currentArchiveHash:this.game.extension.history.previousArchiveHash,chain,files:archives.map(archive=>({name:`history-${archive.epoch}.json`,epoch:archive.epoch,hash:archive.hash,previousHash:archive.previousHash,bytes:archive.bytes,sealedAtSeconds:archive.sealedAtSeconds}))},null,2);
        const zip=createArchiveZip([{name:'index.json',content:index},...archives.map(archive=>({name:`history-${archive.epoch}.json`,content:JSON.stringify({format:'company-idle-history',schemaVersion:1,lineageId:this.game.lineageId,epoch:archive.epoch,hash:archive.hash,payload:archive.payload})}))]);
        const url=URL.createObjectURL(zip);const anchor=document.createElement('a');anchor.href=url;anchor.download='회사키우기_거래이력.zip';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
        this.notice=`이력 ${archives.length}개와 검증 목록을 한 ZIP으로 내보냈습니다. ${chain.complete?'현재 체크포인트까지 모든 구간이 연결됩니다.':'이 주소에 없는 구간 또는 연결 불일치가 있어 부분 이력으로 표시했습니다.'} 현재 회사 백업과 함께 보관하세요. 브라우저의 원본 기록도 유지했습니다.`;this.publish();return;
      }
      if(action==='export-original-backup'){const original=await this.storage.originalMigrationState(this.game.lineageId);if(original===null){this.notice='이 주소에는 이전 버전에서 옮긴 원본 백업이 없습니다.';this.publish();return;}assertLegacyGameState(original);this.downloadBackup(await createBackup(original),'회사키우기_이전버전원본.json');return;}
      if(action==='apply-update'){
        if(this.runtime.readOnly||this.runtime.busy||this.runtime.error)throw new Error('경제 행동과 저장 오류를 먼저 해결한 뒤 운영 창에서 업데이트해 주세요.');
        const saved=await this.dispatch({type:'save'});if(!saved.ok)throw new Error(saved.message);
        await this.exportBackup();await this.platform.activateWaiting();location.reload();return;
      }
      await this.platform.act(action);
      if(action==='retry-offline')window.dispatchEvent(new CustomEvent('company-idle-image-retry'));
    }catch(error){this.platform.record('platform_action',error,'PLATFORM_ACTION_FAILED');this.notice=error instanceof Error?error.message:'브라우저 기능을 사용할 수 없습니다. 회사 기록을 보존했습니다.';this.publish();}
  };
  private downloadBackup(content:string,name:string):void{const url=URL.createObjectURL(new Blob([content],{type:'application/json'}));const anchor=document.createElement('a');anchor.href=url;anchor.download=name;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
  exportStoredBackup=async():Promise<void>=>{const loaded=await this.storage.load(migrateGameState);if(!loaded.state)throw new Error('보존된 회사가 없습니다.');assertGameState(loaded.state);this.downloadBackup(await createBackup(loaded.state),'회사키우기_보존된기록.json');};
  dispose():void{
    this.disposed=true;if(this.ticker)clearInterval(this.ticker);if(this.heartbeat)clearInterval(this.heartbeat);
    document.removeEventListener('visibilitychange',this.visibilityChanged);this.channel?.close();this.audio.dispose();this.platform.dispose();this.releaseLock?.();this.releaseLock=null;void this.storage.release();
    for(const item of this.pending.splice(0))item.resolve({ok:false,code:'CLOSED',message:'확정하지 않은 요청을 닫았습니다.'});
  }
}
