import type { ProductId } from '../domain/company-types';

/** Additive revision; immutable 1.0 catalogs remain the migration authority. */
export const PRODUCT_VALUE_BPS: Readonly<Record<ProductId, number>> = {
  P01: 10000, P02: 11500, P03: 15000, P04: 13500, P05: 15000, P06: 14000,
  P07: 15500, P08: 17500, P09: 17500, P10: 19500, P11: 19500, P12: 20000,
};
export const CUSTOMER_SEGMENTS = ['balanced', 'creators', 'business', 'community'] as const;
export type CustomerSegment = (typeof CUSTOMER_SEGMENTS)[number];
export const PRODUCT_SEGMENTS: Readonly<Record<ProductId, Exclude<CustomerSegment, 'balanced'>>> = {
  P01: 'community', P02: 'creators', P03: 'business', P04: 'community', P05: 'creators', P06: 'business',
  P07: 'community', P08: 'creators', P09: 'business', P10: 'community', P11: 'creators', P12: 'business',
};
export interface GrowthProjectDefinition {
  id: string; name: string; description: string; stage: number; afterFlagship: boolean; afterCampaign: boolean;
  costMinor: bigint; durationSeconds: number; minimumQuality: number; requiredProductId: ProductId | null;
  minimumPortfolioProducts: number; targetQuantityMicro: bigint; capacityBonusBps: number; rewardId: string;
}
export const GROWTH_PROJECTS: readonly GrowthProjectDefinition[] = [
  { id: 'CUSTOMER01', name: '첫 창작자 고객', description: 'P02를 품질 65 이상으로 실제 납품합니다. D03 실무 배치로 다음 품질 연구 이전에도 상담을 시작할 수 있습니다.', stage: 3, afterFlagship: false, afterCampaign: false, costMinor: 30000n, durationSeconds: 300, minimumQuality: 65, requiredProductId: 'P02', minimumPortfolioProducts: 1, targetQuantityMicro: 100000000n, capacityBonusBps: 500, rewardId: '고객 감사 카드' },
  { id: 'CUSTOMER02', name: '서로 다른 고객의 약속', description: '두 제품의 납품을 함께 유지하며 고객층을 넓힙니다.', stage: 3, afterFlagship: false, afterCampaign: false, costMinor: 100000n, durationSeconds: 900, minimumQuality: 50, requiredProductId: null, minimumPortfolioProducts: 2, targetQuantityMicro: 500000000n, capacityBonusBps: 1000, rewardId: '함께 만든 지도' },
  { id: 'PARTNER01', name: '대표작 서비스 센터', description: '대표작 계약 이후 P12의 지원 품질을 높여 실제 생산망을 두 배 확장합니다.', stage: 6, afterFlagship: true, afterCampaign: false, costMinor: 100000000n, durationSeconds: 900, minimumQuality: 90, requiredProductId: 'P12', minimumPortfolioProducts: 1, targetQuantityMicro: 10000000000n, capacityBonusBps: 10000, rewardId: '서비스 센터 명판' },
  { id: 'PARTNER02', name: '품질 파트너 인증', description: '품질 95와 두 제품의 운영으로 재작업을 줄입니다. D03의 +5가 직접 인증 조건이 됩니다.', stage: 6, afterFlagship: true, afterCampaign: false, costMinor: 150000000n, durationSeconds: 1800, minimumQuality: 95, requiredProductId: null, minimumPortfolioProducts: 2, targetQuantityMicro: 10000000000n, capacityBonusBps: 20000, rewardId: '품질 파트너 배지' },
  { id: 'PARTNER03', name: '도시 공동 공급망', description: '세 제품을 실제 공급해 서로 다른 고객층의 배송망을 연결합니다.', stage: 6, afterFlagship: true, afterCampaign: false, costMinor: 200000000n, durationSeconds: 2700, minimumQuality: 80, requiredProductId: null, minimumPortfolioProducts: 3, targetQuantityMicro: 20000000000n, capacityBonusBps: 30000, rewardId: '도시와 맺은 약속' },
  { id: 'LEGACY01', name: '열린 회사 박물관', description: '완주 후 회사 자본 5억C를 기록관에 투자합니다. 현금 보유에 따른 상장 가치와 유산·추가 생산망 중 원하는 방향을 선택합니다.', stage: 6, afterFlagship: false, afterCampaign: true, costMinor: 50000000000n, durationSeconds: 3600, minimumQuality: 50, requiredProductId: null, minimumPortfolioProducts: 2, targetQuantityMicro: 50000000000n, capacityBonusBps: 5000, rewardId: '열린 회사 박물관' },
];
