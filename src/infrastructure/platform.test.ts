import { describe, expect, it } from 'vitest';
import { diagnosticCode } from './platform';

describe('public diagnostic classifications', () => {
  it('distinguishes quota, writer, checksum and unsupported version without publishing file text', () => {
    expect(diagnosticCode(new DOMException('private contents', 'QuotaExceededError'), 'FAILED')).toBe('STORAGE_QUOTA');
    expect(diagnosticCode(new Error('다른 탭이 운영 권한을 가지고 있습니다.'), 'FAILED')).toBe('WRITER_CONFLICT');
    expect(diagnosticCode(new Error('파일 검증값이 다릅니다.'), 'FAILED')).toBe('CHECKSUM_MISMATCH');
    expect(diagnosticCode(new Error('지원하지 않는 저장 버전입니다.'), 'FAILED')).toBe('SAVE_VERSION_UNSUPPORTED');
    expect(diagnosticCode({ token: 'not-output' }, 'RENDER_FAILED')).toBe('RENDER_FAILED');
  });
});
