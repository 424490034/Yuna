// info Windows 控制台编码处理工具
// info 解决 Windows 上 GBK/Big5/Shift_JIS 等非 UTF-8 输出乱码问题
// info 以及多字节字符在流式 chunk 边界被截断导致的解码失败问题
import { spawnSync } from 'node:child_process';

// info Windows 代码页到 Node.js TextDecoder 编码名映射
const WINDOWS_CODEPAGE_ENCODING_MAP: Record<number, string> = {
  65001: 'utf-8',
  54936: 'gb18030',
  936: 'gbk',
  950: 'big5',
  932: 'shift_jis',
  949: 'euc-kr',
  1252: 'windows-1252',
};

// info 缓存 Windows 控制台编码，避免每次执行命令都调用 chcp
let cachedWindowsConsoleEncoding: string | null | undefined;

/**
 * 从 chcp 命令输出中解析代码页号
 * @param raw - chcp 命令原始输出
 * @returns 代码页号；解析失败返回 null
 */
function parseWindowsCodePage(raw: string): number | null {
  if (!raw) {
    return null;
  }
  const match = raw.match(/\b(\d{3,5})\b/);
  if (!match?.[1]) {
    return null;
  }
  const codePage = Number.parseInt(match[1], 10);
  if (!Number.isFinite(codePage) || codePage <= 0) {
    return null;
  }
  return codePage;
}

/**
 * 解析并缓存当前 Windows 控制台编码
 * 非 Windows 平台返回 null
 * @returns 编码名（如 'gbk'），不可用时返回 null
 */
export function resolveWindowsConsoleEncoding(): string | null {
  if (process.platform !== 'win32') {
    return null;
  }
  if (cachedWindowsConsoleEncoding !== undefined) {
    return cachedWindowsConsoleEncoding;
  }
  try {
    const result = spawnSync('cmd.exe', ['/d', '/s', '/c', 'chcp'], {
      windowsHide: true,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const raw = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    const codePage = parseWindowsCodePage(raw);
    cachedWindowsConsoleEncoding =
      codePage !== null
        ? (WINDOWS_CODEPAGE_ENCODING_MAP[codePage] ?? null)
        : null;
  } catch {
    cachedWindowsConsoleEncoding = null;
  }
  return cachedWindowsConsoleEncoding;
}

/**
 * 严格 UTF-8 解码，失败返回 null
 * @param buffer - 待解码字节
 * @returns 解码后的字符串；非合法 UTF-8 返回 null
 */
function decodeStrictUtf8(buffer: Buffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return null;
  }
}

/**
 * 解码完整的子进程输出 buffer
 * 优先 UTF-8 严格解码，失败后回退到 Windows 控制台编码
 * @param params.buffer - 完整输出 buffer
 * @param params.platform - 平台标识，默认当前平台
 * @param params.windowsEncoding - 指定 Windows 编码，未指定则自动检测
 * @returns 解码后的字符串
 */
export function decodeWindowsOutputBuffer(params: {
  buffer: Buffer;
  platform?: NodeJS.Platform;
  windowsEncoding?: string | null;
}): string {
  const platform = params.platform ?? process.platform;
  if (platform !== 'win32') {
    return params.buffer.toString('utf8');
  }
  const utf8 = decodeStrictUtf8(params.buffer);
  if (utf8 !== null) {
    return utf8;
  }
  const encoding = params.windowsEncoding ?? resolveWindowsConsoleEncoding();
  if (!encoding || encoding.toLowerCase() === 'utf-8') {
    return params.buffer.toString('utf8');
  }
  try {
    return new TextDecoder(encoding).decode(params.buffer);
  } catch {
    return params.buffer.toString('utf8');
  }
}

/**
 * 获取 buffer 尾部不完整的 UTF-8 序列字节
 * 用于流式解码时保留跨 chunk 的多字节字符前导字节
 * @param buffer - 当前 chunk
 * @returns 尾部不完整字节切片；无则返回空 buffer
 */
function getTrailingIncompleteUtf8Bytes(buffer: Buffer): Buffer {
  let index = buffer.length - 1;
  let continuationBytes = 0;
  while (
    index >= 0 &&
    buffer[index] !== undefined &&
    buffer[index] >= 0x80 &&
    buffer[index] <= 0xbf &&
    continuationBytes < 3
  ) {
    continuationBytes += 1;
    index -= 1;
  }
  if (index < 0) {
    return buffer;
  }
  const leadByte = buffer[index];
  const sequenceLength = getUtf8SequenceLength(leadByte);
  if (sequenceLength <= 1) {
    return Buffer.alloc(0);
  }
  const availableBytes = continuationBytes + 1;
  return availableBytes < sequenceLength
    ? buffer.subarray(index)
    : Buffer.alloc(0);
}

/**
 * 获取 UTF-8 序列长度（基于首字节）
 * @param byte - UTF-8 序列首字节
 * @returns 序列长度（1-4）
 */
function getUtf8SequenceLength(byte: number): number {
  if (byte >= 0xc2 && byte <= 0xdf) {
    return 2;
  }
  if (byte >= 0xe0 && byte <= 0xef) {
    return 3;
  }
  if (byte >= 0xf0 && byte <= 0xf4) {
    return 4;
  }
  return 1;
}

/**
 * 流式解码器接口
 */
export type WindowsOutputDecoder = {
  /** 解码一个 chunk */
  decode: (chunk: Buffer | string) => string;
  /** 刷新尾部残留字节 */
  flush: () => string;
};

/**
 * 创建流式解码器
 * 严格 UTF-8 解码失败后自动切换到 Windows 控制台编码，避免乱码
 * 跨 chunk 的多字节字符前导字节会被保留并合并到下个 chunk
 * @param params.platform - 平台
 * @param params.windowsEncoding - 指定编码，未指定则自动检测
 */
export function createWindowsOutputDecoder(params?: {
  platform?: NodeJS.Platform;
  windowsEncoding?: string | null;
}): WindowsOutputDecoder {
  const platform = params?.platform ?? process.platform;
  const encoding =
    platform === 'win32'
      ? (params?.windowsEncoding ?? resolveWindowsConsoleEncoding())
      : null;
  const normalizedEncoding = (encoding ?? '').toLowerCase();
  const legacyDecoder =
    platform === 'win32' && encoding && normalizedEncoding !== 'utf-8'
      ? new TextDecoder(encoding)
      : null;
  const utf8Decoder =
    platform === 'win32' && legacyDecoder
      ? new TextDecoder('utf-8', { fatal: true })
      : null;
  let useLegacyDecoder = false;
  let pendingUtf8Bytes = Buffer.alloc(0);

  return {
    decode(chunk) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (!legacyDecoder || !utf8Decoder) {
        return buffer.toString('utf8');
      }
      if (useLegacyDecoder) {
        return legacyDecoder.decode(buffer, { stream: true });
      }
      const replayBuffer =
        pendingUtf8Bytes.length > 0
          ? Buffer.concat([pendingUtf8Bytes, buffer])
          : buffer;
      try {
        const decoded = utf8Decoder.decode(buffer, { stream: true });
        pendingUtf8Bytes = Buffer.from(
          getTrailingIncompleteUtf8Bytes(replayBuffer),
        );
        return decoded;
      } catch {
        useLegacyDecoder = true;
        pendingUtf8Bytes = Buffer.alloc(0);
        return legacyDecoder.decode(replayBuffer, { stream: true });
      }
    },
    flush() {
      if (!legacyDecoder || !utf8Decoder) {
        return '';
      }
      if (useLegacyDecoder) {
        return legacyDecoder.decode();
      }
      try {
        const decoded = utf8Decoder.decode();
        pendingUtf8Bytes = Buffer.alloc(0);
        return decoded;
      } catch {
        useLegacyDecoder = true;
        const replayBuffer = pendingUtf8Bytes;
        pendingUtf8Bytes = Buffer.alloc(0);
        return replayBuffer.length > 0
          ? legacyDecoder.decode(replayBuffer)
          : '';
      }
    },
  };
}

/**
 * 清理二进制输出中的控制字符和无效字符
 * 保留 tab/LF/CR，移除其他 C0 控制字符、Unicode Format 和 Surrogate 字符
 * @param text - 待清理的文本
 * @returns 清理后的字符串
 */
export function sanitizeBinaryOutput(text: string): string {
  const scrubbed = text.replace(/[\p{Format}\p{Surrogate}]/gu, '');
  if (!scrubbed) {
    return scrubbed;
  }
  const chunks: string[] = [];
  for (const char of scrubbed) {
    const code = char.codePointAt(0);
    if (code == null) {
      continue;
    }
    if (code === 0x09 || code === 0x0a || code === 0x0d) {
      chunks.push(char);
      continue;
    }
    if (code < 0x20) {
      continue;
    }
    chunks.push(char);
  }
  return chunks.join('');
}
