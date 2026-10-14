import { describe, expect, it } from 'vitest';
import { minor, money, parseMoney, seconds } from './format';
import catalog from './assetCatalog.generated.json';

describe('정확한 재화 표시와 금액 입력', () => {
  it('큰 금액과 최소 단위를 부동소수점 손실 없이 표시한다', () => {
    expect(money('900719925474099199')).toBe('9,007,199,254,740,991.99 C');
    expect(money('1')).toBe('0.01 C');
    expect(money('-101')).toBe('−1.01 C');
    expect(money('0')).toBe('0 C');
  });
  it('사용자가 입력한 C를 정확히 minor 단위로 바꾼다', () => {
    expect(parseMoney('9007199254740991.99')).toBe('900719925474099199');
    expect(parseMoney('0.1')).toBe('10');
    expect(parseMoney('10')).toBe('1000');
    for (const invalid of ['-1', '1.001', 'NaN', 'Infinity', '1e4', '', '.5', '1,000']) expect(parseMoney(invalid)).toBeNull();
    expect(() => minor('손상된 금액')).toThrow();
  });
  it('완료 시각이 지난 작업을 음수 대기시간으로 보이지 않는다', () => {
    expect(seconds(-3)).toBe('0초');
    expect(seconds(60)).toBe('1분 0초');
    expect(seconds(3600)).toBe('1시간 0분');
  });
});

describe('기존 이미지의 런타임 좌표 보존', () => {
  it('93개 이미지와 모든 프레임이 원래 크기 안에 남는다', () => {
    expect(Object.keys(catalog.assets)).toHaveLength(93);
    expect(catalog.sourceFilesPreserved).toBe(true);
    expect(catalog.frameCoordinatesPreserved).toBe(true);
    expect(catalog.alphaExact).toBe(true);
    expect(catalog.runtimeBytes).toBeLessThan(catalog.sourceBytes / 5);
    for (const source of Object.values(catalog.assets)) for (const rect of source.frames) {
      expect(rect.x).toBeGreaterThanOrEqual(0); expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(source.width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(source.height);
    }
  });
});
