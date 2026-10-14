export const DEPARTMENT_IDS = ['sales', 'development', 'delivery'] as const;
export type DepartmentId = (typeof DEPARTMENT_IDS)[number];
export type ProductId = `P${string}`;
export type StaffId = `${'S' | 'D' | 'O'}${string}`;
export type ResearchId = `RE${string}`;
export interface ExactFraction { numerator: bigint; denominator: bigint }
export interface PortfolioEntry { productId: ProductId; shareBps: number }
export type StaffPlacement = 'active' | 'mentor' | 'bench';
export interface StaffState {
  hired: boolean;
  xp: number;
  operatingRemainderSeconds: number;
  placement: StaffPlacement;
  slot: number | null;
}
export interface ProductState {
  status: 'locked' | 'available' | 'queued' | 'developing' | 'launched';
  quantityMicro: bigint;
  quantityRemainder: ExactFraction;
  revenueRemainder: bigint;
}
export interface TimedCompanyJob { id: string; entityId: string; startedAt: number; dueAt: number; paidMinor: bigint }
export interface ContractDefinition {
  id: string;
  mode: 'short' | 'long' | 'quality';
  unlockStage: number;
  productId: ProductId;
  targetQuantityMicro: bigint;
  completionBonusMinor: bigint;
  minimumQualityScore: number | null;
  repeatable?: boolean;
}
export interface ContractState {
  status: 'available' | 'active' | 'canceled' | 'completed';
  creditedQuantityMicro: bigint;
  acceptedSequence: number;
  completedAt: number | null;
  completedCount: number;
}
export type LedgerReason = 'startup_capital' | 'branch_support' | 'tutorial_grant'
  | 'production_sale' | 'operating_cost' | 'coordinator_hire' | 'staff_hire'
  | 'department_upgrade' | 'research_start' | 'research_refund'
  | 'product_development' | 'office_expand' | 'contract_completion_bonus'
  | 'investment_transfer' | 'investment_withdrawal' | 'branch_settlement' | 'ipo_proceeds' | 'company_dividend' | 'growth_project';
export interface CompanyLedgerEntry { id: string; atSeconds: number; reason: LedgerReason; amountMinor: bigint; entityId?: string }
export interface CompanyEvent { id: string; atSeconds: number; type: string; entityId?: string; amountMinor?: bigint; message?: string }
export interface CommandReceipt { signature: string; ok: boolean; code: string; message: string }
export interface UpgradeReservation {
  id: string;
  department: DepartmentId;
  targetLevel: number;
  budgetMinor: bigint;
  spentMinor: bigint;
  userCashFloorMinor: bigint;
  active: boolean;
  status: 'running' | 'waiting_cash' | 'waiting_office' | 'budget_blocked' | 'completed' | 'paused';
  lastEvaluatedAt: number;
}
export interface CompanyState {
  schemaVersion: 1;
  id: string;
  branch: boolean;
  companySeconds: number;
  officeStage: number;
  branchLevelCap: number;
  cashMinor: bigint;
  lifetimeProductionGrossMinor: bigint;
  cumulativeOperatingCostMinor: bigint;
  operatingNetMinor: bigint;
  departments: Record<DepartmentId, { level: number }>;
  coordinatorHired: boolean;
  allowOnboardingGrant: boolean;
  onboardingGrantRecorded: boolean;
  staff: Record<string, StaffState>;
  products: Record<string, ProductState>;
  portfolio: PortfolioEntry[];
  completedResearchIds: string[];
  researchJob: TimedCompanyJob | null;
  researchQueue: string[];
  productJob: TimedCompanyJob | null;
  productQueue: ProductId[];
  contractDefinitions: ContractDefinition[];
  contracts: Record<string, ContractState>;
  contractAcceptSequence: number;
  focusEndsAt: number;
  nextFocusAllowedAt: number;
  upgradeReservation: UpgradeReservation | null;
  successfulPaidReservationUpgradeCount: number;
  approvedGateIds: string[];
  campaignCompleted: boolean;
  commandReceipts: Record<string, CommandReceipt>;
  ledger: CompanyLedgerEntry[];
  ledgerTotals: Partial<Record<LedgerReason, bigint>>;
  pendingProductionLedger: CompanyLedgerEntry[];
  ledgerSequence: number;
  jobSequence: number;
}
export interface CreateCompanyOptions {
  id?: string;
  branch?: boolean;
  startingCashMinor?: bigint;
  initialCompanySeconds?: number;
  allowOnboardingGrant?: boolean;
  coordinatorHired?: boolean;
  contractDefinitions?: ContractDefinition[];
}
export interface CompanyContext {
  productDemandBps?: Partial<Record<ProductId, number>>;
  basicProductDemandBps?: Partial<Record<ProductId, number>>;
  completedQuestIds?: readonly string[];
  operatingReserveMinor?: bigint;
  knowledgeCapacityBonusBps?: number;
  upgradeDiscountBps?: number;
  economyCapacityBonusBps?: number;
}
export type CompanyCommand =
  | { type: 'claim_onboarding_grant'; id: string }
  | { type: 'hire_coordinator'; id: string }
  | { type: 'hire_staff'; id: string; staffId: string }
  | { type: 'set_staff_placements'; id: string; placements: { staffId: string; placement: StaffPlacement; slot: number | null }[] }
  | { type: 'upgrade_department'; id: string; department: DepartmentId; targetLevel: number; expectedCostMinor?: bigint }
  | { type: 'set_portfolio'; id: string; portfolio: PortfolioEntry[] }
  | { type: 'start_product'; id: string; productId: ProductId }
  | { type: 'queue_product'; id: string; productId: ProductId }
  | { type: 'cancel_queued_product'; id: string; productId: ProductId }
  | { type: 'start_research'; id: string; researchId: string }
  | { type: 'queue_research'; id: string; researchId: string }
  | { type: 'cancel_research'; id: string }
  | { type: 'cancel_queued_research'; id: string; researchId: string }
  | { type: 'accept_contract'; id: string; contractId: string }
  | { type: 'cancel_contract'; id: string; contractId: string }
  | { type: 'replace_contract'; id: string; oldContractId: string; newContractId: string }
  | { type: 'set_upgrade_reservation'; id: string; department: DepartmentId; targetLevel: number; budgetMinor: bigint; userCashFloorMinor: bigint; active: boolean }
  | { type: 'pause_upgrade_reservation'; id: string }
  | { type: 'activate_focus'; id: string }
  | { type: 'approve_gate'; id: string; gateId: string };
export interface CompanyResult {
  state: CompanyState;
  result: { ok: boolean; code: string; message: string };
  events: CompanyEvent[];
}
export interface DepartmentView { id: DepartmentId; name: string; level: number; levelCap: number; capacityMicroWorkPerMinute: bigint; capacityWorkPerMinute: number; nextCostMinor: bigint | null; staffBonusBps: number; researchBonusBps: number; synergyBonusBps: number }
export interface ProductView { id: ProductId; name: string; status: ProductState['status']; priceMinor: bigint; costMinor: bigint; durationSeconds: number; work: Record<DepartmentId, number>; shareBps: number; quantityPerMinute: ExactFraction; bottleneckDepartments: DepartmentId[]; unlocked: boolean }
export interface CompanyView {
  departments: DepartmentView[];
  products: ProductView[];
  qualityScore: number;
  grossMinorPerMinute: ExactFraction;
  netMinorPerMinute: ExactFraction;
  basicNetMinorPerMinute: ExactFraction;
  reserveMinor: bigint;
  activeStaffSlots: number;
  mentorStaffSlots: number;
  productSlots: number;
  focusActive: boolean;
}
