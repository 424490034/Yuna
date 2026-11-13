/** bencode 可编码值 */
export type BencodeValue =
  | number
  | string
  | Uint8Array
  | readonly BencodeValue[]
  | { readonly [key: string]: BencodeValue | undefined };

/** 最大嵌套深度 */
const MAX_DEPTH = 32;

/**
 * 将字符串或字节转换为 Buffer
 * @param value 字符串或字节
 * @returns 字节缓冲
 */
const toBuffer = (value: string | Uint8Array): Buffer => {
  if (typeof value === 'string') {
    return Buffer.from(value, 'utf8');
  }
  if (Buffer.isBuffer(value)) {
    return value;
  }
  return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
};

/**
 * 编码 bencode 值
 * 字典键按 UTF-8 字节序排序，undefined 值会被忽略
 * @param value 待编码值
 * @returns 编码后的 Buffer
 */
export const encodeBencode = (value: BencodeValue): Buffer => {
  const chunks: Buffer[] = [];
  let total = 0;

  /**
   * 追加一个编码片段
   * @param chunk 片段
   */
  const push = (chunk: Buffer) => {
    chunks.push(chunk);
    total += chunk.length;
  };

  /**
   * 递归编码
   * @param item 当前值
   * @param depth 当前深度
   */
  const walk = (item: BencodeValue, depth: number) => {
    if (depth > MAX_DEPTH) {
      throw new Error('bencode 嵌套层级过深');
    }
    if (typeof item === 'number') {
      if (!Number.isSafeInteger(item)) {
        throw new Error('bencode 整数必须是安全整数');
      }
      push(Buffer.from(`i${item}e`, 'ascii'));
      return;
    }
    if (typeof item === 'string' || item instanceof Uint8Array) {
      const bytes = toBuffer(item);
      push(Buffer.from(`${bytes.length}:`, 'ascii'));
      push(bytes);
      return;
    }
    if (Array.isArray(item)) {
      push(Buffer.from('l', 'ascii'));
      item.forEach((child) => walk(child, depth + 1));
      push(Buffer.from('e', 'ascii'));
      return;
    }
    const entries = Object.entries(item)
      .filter(
        (entry): entry is [string, BencodeValue] => entry[1] !== undefined,
      )
      .sort((left, right) =>
        Buffer.compare(Buffer.from(left[0], 'utf8'), Buffer.from(right[0], 'utf8')),
      );
    push(Buffer.from('d', 'ascii'));
    entries.forEach(([key, child]) => {
      walk(key, depth + 1);
      walk(child, depth + 1);
    });
    push(Buffer.from('e', 'ascii'));
  };

  walk(value, 0);
  return Buffer.concat(chunks, total);
};
