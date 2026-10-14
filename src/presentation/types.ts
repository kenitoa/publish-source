import type { DepartmentId, StaffPlacement } from '../domain/company-types';
import type { EventState } from '../domain/event';
import type { EconomicPreviewIntent, EconomicPreviewResult } from '../application/economic-preview';

/** Presentation read model. App maps authoritative domain facts into these labels. */
export type Minor = string;
export type PageId = 'home' | 'departments' | 'staff' | 'products' | 'contracts' | 'research' | 'market' | 'goals' | 'archive' | 'events' | 'decor' | 'group' | 'settings';
export type UiIntentType =
  | 'claim_onboarding_grant' | 'hire_coordinator' | 'tutorial_skip' | 'confirm_name'
  | 'upgrade_department' | 'hire_staff' | 'assign_staff' | 'set_staff_placements'
  | 'start_product' | 'queue_product' | 'cancel_queued_product' | 'set_portfolio'
  | 'start_research' | 'queue_research' | 'cancel_research' | 'cancel_queued_research'
  | 'set_upgrade_reservation' | 'pause_upgrade_reservation'
  | 'accept_contract' | 'cancel_contract' | 'replace_contract' | 'activate_focus'
  | 'approve_gate' | 'claim_quest' | 'claim_achievement' | 'pin_goal' | 'record_goal_action'
  | 'set_strategy' | 'set_ending' | 'read_story' | 'view_ending' | 'read_report' | 'read_explainer'
  | 'approve_budget' | 'withdraw_investment' | 'market_order' | 'limit_order' | 'cancel_order'
  | 'practice_start' | 'practice_order' | 'practice_reset' | 'read_stock_intro'
  | 'set_decoration' | 'set_theme' | 'event_action' | 'branch_action' | 'ipo_action'
  | 'set_settings' | 'save' | 'delete_company' | 'mark_notifications_read' | 'set_customer_segment' | 'start_growth_project';
export interface UiIntent { type: UiIntentType; payload?: Record<string, unknown> }
export interface ActionFeedback { ok: boolean; message: string; code?: string }

export interface DepartmentUi {
  id: DepartmentId; name: string; level: number; levelCap: number;
  capacityWorkPerMinute: number; nextCostMinor: Minor | null;
  staffBonusBps: number; researchBonusBps: number; synergyBonusBps: number;
  bottleneck: boolean; nextNetGainLabel?: string;
  nextMilestoneLevel?: number; nextMilestoneCostMinor?: Minor | null;
  maxAffordableLevel?: number; maxAffordableCostMinor?: Minor | null;
}
export interface StaffUi {
  id: string; name: string; role: string; department: DepartmentId; unlockStage: number;
  costMinor: Minor; hired: boolean; bonusBps: number; rank: number; xp: number;
  nextRankXp: number | null; placement: StaffPlacement; slot: number | null;
  unlocked: boolean; description: string; story?: string; lockedReason?: string;
}
export interface ProductUi {
  id: string; name: string; status: 'locked' | 'available' | 'queued' | 'developing' | 'launched';
  unlockStage: number; costMinor: Minor; priceMinor: Minor; durationSeconds: number;
  work: Record<DepartmentId, number>; shareBps: number; quantityPerMinute: number;
  unlocked: boolean; lockedReason?: string; dueAt?: number; description?: string;
  demandBps?: number; actualPriceLabel?: string; customerLabel?: string;
}
export interface ResearchUi {
  id: string; name: string; status: 'locked' | 'available' | 'queued' | 'researching' | 'completed';
  costMinor: Minor; durationSeconds: number; unlockStage: number; requires: string[];
  description: string; unlocked: boolean; lockedReason?: string; dueAt?: number;
}
export interface ContractUi {
  id: string; name: string; mode: 'short' | 'long' | 'quality'; productId: string;
  status: 'available' | 'active' | 'canceled' | 'completed'; unlockStage: number;
  quantity: number; targetQuantity: number; bonusMinor: Minor;
  qualityRequired: number | null; unlocked: boolean; lockedReason?: string;
  repeatable?: boolean; completedCount?: number;
}
export interface ProgressConditionUi { label: string; current: string; target: string; satisfied: boolean }
export interface GoalUi {
  id: string; title: string; category: string; mandatory: boolean;
  status: 'locked' | 'available' | 'active' | 'ready' | 'complete' | 'claimed';
  conditions: ProgressConditionUi[]; progress: number; actions: string[];
  hints: string[]; reward: string; page?: PageId; claimable: boolean;
  reviewable?: boolean; reviewLabel?: string;
}
export interface GateUi {
  id: string; name: string; nextStage: number | null; costMinor: Minor;
  ready: boolean; completed: boolean; conditions: ProgressConditionUi[];
}
export interface StockUi {
  symbol: string; name: string; industry: string; priceMinor: Minor;
  changeBps: number; quantity: number; costMinor: Minor; reservedShares: number;
  history: { tick: number; priceMinor: Minor }[]; description: string;
  introductionRead: boolean; dividendLabel: string; earningsLabel: string;
  disclosures?: { periodId:number; grossMinor:Minor; profitMinor:Minor; cashMinor:Minor; epsMinor:Minor; dividendMinor:Minor; costMinor?:Minor;cashBeforeMinor?:Minor;tick?:number;closePriceMinor?:Minor|null }[];
  balance?: {cashMinor:Minor;debtMinor:Minor;profitMinor:Minor;bandLowMinor:Minor;bandHighMinor:Minor};
}
export interface OrderUi {
  id: string; symbol: string; side: 'buy' | 'sell'; quantity: number; remaining: number;
  limitMinor: Minor; status: string; expiresTick: number; reservedMinor: Minor;
}
export interface MarketUi {
  unlocked: boolean; lockedReason: string; tick: number; nextTickSeconds: number;
  snapshotRevision: number; ruleVersion: string;
  investmentCashMinor: Minor; freeCashMinor: Minor; reservedMinor: Minor;
  budgetMinor: Minor; maxBudgetMinor: Minor; reserveMinor: Minor; valueMinor: Minor;
  suggestedBudgetMinor?: Minor;
  outstandingTransferMinor?: Minor;
  profitMinor: Minor; realizedMinor: Minor; dividendMinor: Minor; budgetCycleRemaining: number;
  stocks: StockUi[]; orders: OrderUi[]; news: { id: string; title: string; body: string; imageId?: string }[];
  transactions: { id: string; label: string; amountMinor: Minor; at: string }[];
  practice: { active: boolean; cashMinor: Minor; stocks: { symbol: string; quantity: number; costMinor?: Minor; reservedShares?: number }[]; orders?: OrderUi[]; freeCashMinor?:Minor;reservedMinor?:Minor;transactions?:MarketUi['transactions'];learning?:{roundTrip:{symbol:string;buyPriceMinor:Minor;sellPriceMinor:Minor;buyAmountMinor:Minor;sellAmountMinor:Minor;feeMinor:Minor;cashChangeMinor:Minor;equalPrice:boolean}|null;partialOrders:{id:string;filled:number;remaining:number;status:string}[];canceledCount:number;expiredCount:number;dividend:{symbol:string;quantity:number;perShareMinor:Minor;amountMinor:Minor;periodId:number}|null} };
}
export interface AchievementUi { id: string; name: string; condition: string; reward: string; complete: boolean; claimed: boolean }
export interface SceneUi { id: string; title: string; imageId: string; unlocked: boolean; read: boolean; lines: { speaker: string; characterId?: string; text: string }[] }
export interface DecorationUi { id: string; name: string; owned: boolean; assetId: string; frame: number; source: string }
export interface BranchUi {
  available: boolean; status: string; name: string; cashMinor: Minor;
  grossMinor: Minor; eligibleProfitMinor: Minor; transferMinor: Minor;
  run: number; stage: number; completed: boolean; conditions: ProgressConditionUi[];
  departments: DepartmentUi[]; products: ProductUi[]; contracts: ContractUi[];
  coordinatorHired?: boolean; condition?: 'fast' | 'stable';
  staff: StaffUi[]; research: ResearchUi[]; companyView: GameViewModel['company'];
}
export interface MetaUi {
  available: boolean; lockedReason: string; branch: BranchUi | null;
  knowledgeTotal: number; productionPoints: number; discountPoints: number; respecRemaining: number;
  knowledgeThreshold?: { lifetimeMinor: Minor; nextTargetMinor: Minor; remainingMinor: Minor; grantedIfSettled: number };
  ipo: { available: boolean; issued: boolean; conditions: ProgressConditionUi[]; priceMinor: Minor; maxNewShares: number; founderShares: number; issuedShares: number; companyProceedsMinor: Minor; dividendPolicyBps: number; quoteId?: string | null; tutorialConfirmed?: boolean; policyWindowRemaining?: number; nextDisclosureSeconds?: number; quoteExpiresSeconds?: number; personalCashMinor?: Minor };
}
export interface SettingsUi { reducedMotion: boolean; largeText: boolean; highContrast: boolean; muted: boolean; volume: number; hideMarketBadge: boolean; musicVolume?: number; effectsVolume?: number; storyAutoAdvance?: boolean; quickMenuIds?: PageId[] }
export interface RuntimePlatformStatus {
  buildVersion: string; saveVersion: string; economyVersion: string; contentVersion: string;
  offline: { state: 'unsupported' | 'checking' | 'installing' | 'ready' | 'failed'; cached: number; total: number; errorCode: string | null; updateAvailable: boolean };
  storage: { origin: string; persisted: boolean | null; usageBytes: number | null; quotaBytes: number | null; lastBackupAt: string | null; payloadBytes: number | null; archivedFiles?:number };
  audio: { state: 'muted' | 'ready' | 'blocked' | 'idle' }; diagnosticsId: string | null;
}
export type PlatformAction = 'retry-offline' | 'request-persistence' | 'check-update' | 'apply-update' | 'export-diagnostics' | 'audio-preview' | 'export-original-backup' | 'export-history';
export interface GameViewModel {
  company: { name: string; stage: number; seconds: number; cashMinor: Minor; grossMinor: Minor;
    netMinorPerMinute: number; grossMinorPerMinute: number; bottleneckName: string;
    coordinatorHired: boolean; grantRecorded: boolean; qualityScore: number;
    activeStaffSlots: number; mentorStaffSlots: number; productSlots: number;
    focusActive: boolean; focusRemaining: number; focusCooldown: number; completed: boolean;
    strategy: string | null; ending: string | null; researchQueue: string[]; productQueue: string[];
    reservation: { active: boolean; department: DepartmentId; targetLevel: number; budgetMinor: Minor; spentMinor: Minor; floorMinor: Minor; status: string } | null;
    queues?: { kind: 'research' | 'product'; current: {name:string;remainingSeconds:number} | null; entries: {id:string;name:string;reason:string;durationSeconds:number;costMinor:Minor}[] }[];
    nextOfficeStaffSlots?: {stage:number;active:number;mentor:number};
  };
  departments: DepartmentUi[]; staff: StaffUi[]; products: ProductUi[];
  research: ResearchUi[]; contracts: ContractUi[]; goals: GoalUi[]; gates: GateUi[];
  achievements: AchievementUi[]; scenes: SceneUi[]; decorations: DecorationUi[];
  placedDecorations: { decorationId: string; slot: number }[]; theme: string;
  unlockedThemeIds?: string[];
  pinnedGoalId: string | null; market: MarketUi; events: EventState; meta: MetaUi;
  pinnedGoal?: GoalUi | null;
  reports: { id: string; title: string; lines: { label: string; value: string }[]; read: boolean }[];
  runtime: { busy: boolean; readOnly: boolean; loading: boolean; savedAt: string | null; error: string | null };
  settings: SettingsUi;
  notifications?: { id: string; title: string; atSeconds: number; read: boolean; page: PageId }[];
  growth?: { segment:'balanced'|'creators'|'business'|'community'; seasonLabel:string; nextSeasonSeconds:number; diversityBonusBps:number; projects:{id:string;name:string;description:string;status:'available'|'active'|'completed';costMinor:Minor;durationSeconds:number;elapsedSeconds:number;quantity:number;targetQuantity:number;capacityBonusBps:number;unlocked:boolean;conditions:ProgressConditionUi[]}[] };
  plan?: {nextAction:string;blockedReason:string;comparedProductIds:string[];comparisonAtSeconds:number|null};
}
export interface GameShellProps {
  view: GameViewModel;
  onAction: (intent: UiIntent) => ActionFeedback | Promise<ActionFeedback>;
  onExport: () => void | Promise<void>;
  onImport: (file: File) => ActionFeedback | Promise<ActionFeedback>;
  onPreview?: (intent: EconomicPreviewIntent) => EconomicPreviewResult;
  platform?: RuntimePlatformStatus;
  onPlatformAction?: (action: PlatformAction) => void | Promise<void>;
}
