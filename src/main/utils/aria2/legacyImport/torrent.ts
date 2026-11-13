/** bencode 解码结果 */
type BencodeValue =
  | number
  | Buffer
  | BencodeValue[]
  | Map<string, BencodeValue>;

/** 解码限制 */
const MAX_DEPTH = 16;
const MAX_NODES = 200000;
const MAX_BYTES = 8 * 1024 * 1024;

/**
 * 读取一个 bencode 值
 * @param buffer 原始字节
 * @param offset 起始位置
 * @param depth 当前深度
 * @param counter 节点计数
 * @returns 值与结束位置
 */
const readValue = (
  buffer: Buffer,
  offset: number,
  depth: number,
  counter: { count: number },
): { value: BencodeValue; end: number } => {
  if (depth > MAX_DEPTH || offset >= buffer.length) {
    throw new Error('legacyImport.invalidSource');
  }
  counter.count += 1;
  if (counter.count > MAX_NODES) {
    throw new Error('legacyImport.tooLarge');
  }
  const token = buffer[offset];
  if (token === 0x69) {
    const end = buffer.indexOf(0x65, offset + 1);
    if (end < 0) {
      throw new Error('legacyImport.invalidSource');
    }
    const text = buffer.subarray(offset + 1, end).toString('utf8');
    if (!/^-?\d+$/.test(text)) {
      throw new Error('legacyImport.invalidSource');
    }
    return { value: Number(text), end: end + 1 };
  }
  if (token === 0x6c) {
    const list: BencodeValue[] = [];
    let cursor = offset + 1;
    while (cursor < buffer.length && buffer[cursor] !== 0x65) {
      const item = readValue(buffer, cursor, depth + 1, counter);
      list.push(item.value);
      cursor = item.end;
    }
    if (cursor >= buffer.length) {
      throw new Error('legacyImport.invalidSource');
    }
    return { value: list, end: cursor + 1 };
  }
  if (token === 0x64) {
    const map = new Map<string, BencodeValue>();
    let cursor = offset + 1;
    while (cursor < buffer.length && buffer[cursor] !== 0x65) {
      const key = readValue(buffer, cursor, depth + 1, counter);
      if (!(key.value instanceof Buffer)) {
        throw new Error('legacyImport.invalidSource');
      }
      const item = readValue(buffer, key.end, depth + 1, counter);
      map.set(key.value.toString('utf8'), item.value);
      cursor = item.end;
    }
    if (cursor >= buffer.length) {
      throw new Error('legacyImport.invalidSource');
    }
    return { value: map, end: cursor + 1 };
  }
  if (token >= 0x30 && token <= 0x39) {
    const colon = buffer.indexOf(0x3a, offset);
    if (colon < 0) {
      throw new Error('legacyImport.invalidSource');
    }
    const lengthText = buffer.subarray(offset, colon).toString('utf8');
    if (!/^\d+$/.test(lengthText)) {
      throw new Error('legacyImport.invalidSource');
    }
    const start = colon + 1;
    const end = start + Number(lengthText);
    if (end > buffer.length) {
      throw new Error('legacyImport.invalidSource');
    }
    return { value: buffer.subarray(start, end), end };
  }
  throw new Error('legacyImport.invalidSource');
};

/**
 * 读取种子 Tracker 列表
 * @param bytes 种子字节
 * @returns Tracker 列表
 */
export const readTorrentTrackers = (bytes: Uint8Array): string[] => {
  if (bytes.byteLength > MAX_BYTES) {
    throw new Error('legacyImport.tooLarge');
  }
  const buffer = Buffer.from(bytes);
  const { value } = readValue(buffer, 0, 0, { count: 0 });
  if (!(value instanceof Map)) {
    throw new Error('legacyImport.invalidSource');
  }
  const result = new Set<string>();
  const accept = (candidate: unknown): void => {
    if (!(candidate instanceof Buffer)) {
      return;
    }
    const tracker = candidate.toString('utf8').trim();
    if (tracker && tracker.length <= 2048 && !tracker.includes('\0')) {
      result.add(tracker);
    }
  };
  accept(value.get('announce'));
  const announceList = value.get('announce-list');
  if (Array.isArray(announceList)) {
    for (const group of announceList) {
      if (Array.isArray(group)) {
        group.forEach(accept);
      } else {
        accept(group);
      }
    }
  }
  return [...result];
};
