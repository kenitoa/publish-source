interface ZipEntry { name: string; content: string }
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = crc >>> 1 ^ (crc & 1 ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
/** Standard ZIP STORE records: no external service, no extra compression dependency. */
export function createArchiveZip(entries: readonly ZipEntry[]): Blob {
  if (entries.length > 65535) throw new Error('한 번에 내보낼 기록 파일이 너무 많습니다.');
  const parts: Uint8Array<ArrayBuffer>[] = []; const directory: Uint8Array<ArrayBuffer>[] = []; let offset = 0; let directoryLength = 0;
  for (const entry of entries) {
    if (!/^[a-zA-Z0-9_.-]+$/.test(entry.name) || entry.name === '.' || entry.name === '..') throw new Error('보관 파일 이름이 올바르지 않습니다.');
    const name = new TextEncoder().encode(entry.name); const body = new TextEncoder().encode(entry.content); const crc = crc32(body);
    if (body.length > 0xffffffff || offset + body.length > 0xffffffff) throw new Error('내보낼 기록이 ZIP 형식의 용량 한도를 넘습니다.');
    const header = new Uint8Array(30 + name.length); const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true); view.setUint16(4, 20, true); view.setUint16(6, 0x800, true); view.setUint32(14, crc, true); view.setUint32(18, body.length, true); view.setUint32(22, body.length, true); view.setUint16(26, name.length, true); header.set(name, 30);
    parts.push(header, body);
    const central = new Uint8Array(46 + name.length); const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true); centralView.setUint16(4, 20, true); centralView.setUint16(6, 20, true); centralView.setUint16(8, 0x800, true); centralView.setUint32(16, crc, true); centralView.setUint32(20, body.length, true); centralView.setUint32(24, body.length, true); centralView.setUint16(28, name.length, true); centralView.setUint32(42, offset, true); central.set(name, 46);
    directory.push(central); directoryLength += central.length; offset += header.length + body.length;
  }
  const end = new Uint8Array(22); const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true); endView.setUint16(8, entries.length, true); endView.setUint16(10, entries.length, true); endView.setUint32(12, directoryLength, true); endView.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}
