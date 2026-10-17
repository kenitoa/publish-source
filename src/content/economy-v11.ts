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
  { id: 'CUSTOMER01', name: '창작자 수주', description: '품질 65 이상으로 P02 납품. D03 실무 배치의 품질 +5로 조건을 맞출 수 있습니다.', stage: 3, afterFlagship: false, afterCampaign: false, costMinor: 30000n, durationSeconds: 300, minimumQuality: 65, requiredProductId: 'P02', minimumPortfolioProducts: 1, targetQuantityMicro: 100000000n, capacityBonusBps: 500, rewardId: '고객 감사 카드' },
  { id: 'CUSTOMER02', name: '고객층 확대', description: '제품 2종을 동시에 납품해 고객층을 넓힙니다.', stage: 3, afterFlagship: false, afterCampaign: false, costMinor: 100000n, durationSeconds: 900, minimumQuality: 50, requiredProductId: null, minimumPortfolioProducts: 2, targetQuantityMicro: 500000000n, capacityBonusBps: 1000, rewardId: '함께 만든 지도' },
  { id: 'PARTNER01', name: '고객지원센터', description: 'K08 완료 후 P12 지원 시설에 투자. 완료 시 전체 처리량 +100%.', stage: 6, afterFlagship: true, afterCampaign: false, costMinor: 100000000n, durationSeconds: 900, minimumQuality: 90, requiredProductId: 'P12', minimumPortfolioProducts: 1, targetQuantityMicro: 10000000000n, capacityBonusBps: 10000, rewardId: '서비스 센터 명판' },
  { id: 'PARTNER02', name: '품질 인증', description: '품질 95 이상, 제품 2종 동시 운영 필요. D03 실무 배치의 품질 +5가 적용됩니다.', stage: 6, afterFlagship: true, afterCampaign: false, costMinor: 150000000n, durationSeconds: 1800, minimumQuality: 95, requiredProductId: null, minimumPortfolioProducts: 2, targetQuantityMicro: 10000000000n, capacityBonusBps: 20000, rewardId: '품질 파트너 배지' },
  { id: 'PARTNER03', name: '광역 유통망', description: '제품 3종을 동시에 공급하며 유통망을 확장합니다.', stage: 6, afterFlagship: true, afterCampaign: false, costMinor: 200000000n, durationSeconds: 2700, minimumQuality: 80, requiredProductId: null, minimumPortfolioProducts: 3, targetQuantityMicro: 20000000000n, capacityBonusBps: 30000, rewardId: '도시와 맺은 약속' },
  { id: 'LEGACY01', name: '회사 박물관', description: '본편 완료 후 회사 자금 5억 C 투자. 완료 시 기념 장식과 처리량 +50%. 현금이 줄어 상장 가치에도 영향을 줍니다.', stage: 6, afterFlagship: false, afterCampaign: true, costMinor: 50000000000n, durationSeconds: 3600, minimumQuality: 50, requiredProductId: null, minimumPortfolioProducts: 2, targetQuantityMicro: 50000000000n, capacityBonusBps: 5000, rewardId: '열린 회사 박물관' },
];
