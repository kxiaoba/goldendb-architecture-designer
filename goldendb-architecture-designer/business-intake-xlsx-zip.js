/* ZIP subset for the versioned XLSX intake. Decompression is delegated to the browser. */
(function (root) {
  'use strict';
  const LIMITS = Object.freeze({ file: 2 * 1024 ** 2, total: 8 * 1024 ** 2, member: 2 * 1024 ** 2, entries: 24 });
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    for (let bit = 0; bit < 8; bit++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n;
  });
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    return (crc ^ 0xffffffff) >>> 0;
  }
  function fail(message, part) {
    throw Object.assign(new Error(message), { location: part || 'XLSX 文件' });
  }

  async function inflate(input, entry, remaining) {
    let decompressor;
    try { decompressor = new DecompressionStream('deflate-raw'); }
    catch { fail('当前浏览器无法解压 XLSX。请使用新版 Chrome，或改用 JSON 调研模板。', entry.name); }
    const reader = new Blob([input]).stream().pipeThrough(decompressor).getReader();
    const result = new Uint8Array(entry.size);
    let position = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (position + value.length > entry.size || position + value.length > remaining)
          fail('实际解压超过声明或工具限额。', entry.name);
        result.set(value, position);
        position += value.length;
      }
    } catch (error) {
      void reader.cancel().catch(() => {});
      if (error.location) throw error;
      fail('压缩数据无法解压。', entry.name);
    } finally {
      reader.releaseLock();
    }
    if (position !== entry.size) fail('实际解压长度与声明不符。', entry.name);
    return result;
  }

  async function read(bytes, allowPart, allowDirectory) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 22 || bytes.length > LIMITS.file)
      fail('请选择有效 XLSX，文件上限为 2 MiB。');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const short = i => view.getUint16(i, true);
    const long = i => view.getUint32(i, true);
    let end = bytes.length - 22;
    const min = Math.max(0, end - 65535);
    while (end >= min && (long(end) !== 0x06054b50 || end + 22 + short(end + 20) !== bytes.length)) end--;
    if (end < min) fail('缺少完整 ZIP 目录。');
    const count = short(end + 10), directory = long(end + 16);
    if (short(end + 4) || short(end + 6) || short(end + 8) !== count || !count || count > LIMITS.entries ||
        directory + long(end + 12) !== end) fail('ZIP 目录无效、超出成员限额，或使用了不支持的分卷／ZIP64。');

    const entries = new Map();
    let promised = 0, position = directory;
    for (let index = 0; index < count; index++) {
      if (position + 46 > end || long(position) !== 0x02014b50) fail('ZIP 目录记录不完整。');
      const nameSize = short(position + 28);
      const next = position + 46 + nameSize + short(position + 30) + short(position + 32);
      if (!nameSize || next > end || short(position + 34)) fail('ZIP 成员信息无效。');
      const name = utf8.decode(bytes.subarray(position + 46, position + 46 + nameSize));
      const isDirectory = name.endsWith('/');
      if (isDirectory ? !allowDirectory?.(name) : !allowPart(name)) fail('发现 v1 模板之外的部件。旧版《系统调研表》请按迁移说明转填 v1 模板。模板内请移除宏、外部链接、嵌入对象或额外工作表。', name);
      if (entries.has(name)) fail('ZIP 成员名重复。', name);
      const flags = short(position + 8), method = short(position + 10);
      const compressed = long(position + 20), size = long(position + 24), offset = long(position + 42);
      if ((flags & ~0x080e) || ![0, 8].includes(method) || size > LIMITS.member ||
          (method === 0 && compressed !== size)) fail('成员超限，或使用了不支持的加密／压缩方式。', name);
      const crc = long(position + 16);
      if (isDirectory && (method !== 0 || size || compressed || crc || (flags & 8)))
        fail('目录项必须为空，不能包含工作簿数据。', name);
      promised += size;
      if (promised > LIMITS.total) fail('声明解压总量超过 8 MiB。', name);
      entries.set(name, { name, flags, method, compressed, size, offset, crc, isDirectory });
      position = next;
    }
    if (position !== end) fail('ZIP 目录大小不一致。');

    const sorted = [...entries.values()].sort((a, b) => a.offset - b.offset);
    const parts = new Map();
    let actual = 0;
    for (let i = 0; i < sorted.length; i++) {
      const e = sorted[i], start = e.offset, boundary = sorted[i + 1]?.offset ?? directory;
      if ((i === 0 && start !== 0) || start + 30 > boundary || boundary > directory ||
          long(start) !== 0x04034b50 || short(start + 6) !== e.flags || short(start + 8) !== e.method)
        fail('ZIP 成员偏移、范围或压缩标志不一致。', e.name);
      const nameEnd = start + 30 + short(start + 26), dataStart = nameEnd + short(start + 28);
      const dataEnd = dataStart + e.compressed;
      if (dataEnd > boundary || utf8.decode(bytes.subarray(start + 30, nameEnd)) !== e.name)
        fail('ZIP 成员名称或内容范围不一致。', e.name);
      if (e.flags & 8) {
        const length = boundary - dataEnd;
        if (length !== 12 && (length !== 16 || long(dataEnd) !== 0x08074b50))
          fail('ZIP 数据描述符无效。', e.name);
        const d = boundary - 12;
        if (long(d) !== e.crc || long(d + 4) !== e.compressed || long(d + 8) !== e.size)
          fail('ZIP 数据描述符与目录不一致。', e.name);
      } else if (dataEnd !== boundary || long(start + 14) !== e.crc ||
                 long(start + 18) !== e.compressed || long(start + 22) !== e.size) {
        fail('ZIP 成员边界或大小与目录不一致。', e.name);
      }
      const input = bytes.subarray(dataStart, dataEnd);
      const data = e.method === 0 ? input : await inflate(input, e, LIMITS.total - actual);
      actual += data.length;
      if (actual > LIMITS.total || crc32(data) !== e.crc) fail('ZIP 校验值不一致或解压超限。', e.name);
      if (!e.isDirectory) parts.set(e.name, utf8.decode(data));
    }
    return parts;
  }

  const api = { LIMITS, read };
  root.GoldenDBIntakeZip = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(globalThis);
