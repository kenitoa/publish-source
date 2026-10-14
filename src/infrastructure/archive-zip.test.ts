import { describe, expect, it } from 'vitest';
import { createArchiveZip } from './archive-zip';

describe('portable archive export', () => {
  it('writes readable STORE local records, central directory and exact UTF-8 bodies', async () => {
    const content = '{"회사":"작은약속","cash":"9007199254740993"}';
    const bytes = new Uint8Array(await createArchiveZip([{ name: 'history-1.json', content }, { name: 'index.json', content: '{}' }]).arrayBuffer());
    const view = new DataView(bytes.buffer); expect(view.getUint32(0, true)).toBe(0x04034b50);
    const nameSize = view.getUint16(26, true); const bodySize = view.getUint32(18, true);
    expect(new TextDecoder().decode(bytes.slice(30 + nameSize, 30 + nameSize + bodySize))).toBe(content);
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50); expect(view.getUint16(bytes.length - 14, true)).toBe(2);
    expect(view.getUint32(view.getUint32(bytes.length - 6, true), true)).toBe(0x02014b50);
  });
  it('rejects traversal and unsafe paths before producing an archive', () => {
    expect(() => createArchiveZip([{ name: '../outside.json', content: '{}' }])).toThrow('이름');
    expect(() => createArchiveZip([{ name: 'folder/file.json', content: '{}' }])).toThrow('이름');
  });
});
