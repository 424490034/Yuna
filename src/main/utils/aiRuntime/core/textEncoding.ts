/**
 * textEncoding — 文本文件编码检测/解码/编码与原子写（aiRuntime Core 层通用工具）
 * 职责：
 * 1. BOM/UTF-16 嗅探 + 严格 UTF-8 解码 + 传统编码候选打分（iconv-lite）
 * 2. 二进制概率判定（NUL 字节与控制字符占比）
 * 3. 原子写（临时文件 + rename，保留原编码与 BOM；兼容符号链接）
 */

import { execFileSync } from 'node:child_process';
import * as nodeFs from 'node:fs';
import * as nodePath from 'node:path';
import { TextDecoder } from 'node:util';
import iconv from 'iconv-lite';
import { replacePathAtomically } from './atomicFile';

/** 文本编码类型（含 BOM 变体；其余为 iconv 支持的编码名） */
export type TextEncoding =
  | 'utf8'
  | 'utf8-bom'
  | 'utf16le'
  | 'utf16le-bom'
  | 'utf16be'
  | 'utf16be-bom'
  | (string & {});

/** 行尾类型 */
export type LineEndingType = 'LF' | 'CRLF' | 'mixed' | 'none';

/** 解码结果（正文 + 编码 + 是否带 BOM） */
export type DecodedText = {
  text: string;
  encoding: TextEncoding;
  hadBom: boolean;
};

/** 读文件元数据（解码结果 + 行尾类型） */
export type TextFileMetadata = DecodedText & {
  lineEndings: LineEndingType;
};

/** 解码选项（优先传统编码与候选回退链） */
export type DecodeTextOptions = {
  preferredLegacyEncoding?: string | null;
  fallbackEncodings?: string[];
};

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const UTF16LE_BOM = Buffer.from([0xff, 0xfe]);
const UTF16BE_BOM = Buffer.from([0xfe, 0xff]);

/** Windows 传统代码页缓存（进程级，一次探测） */
let cachedWindowsLegacyEncoding: string | null | undefined;

/** 前缀字节匹配 */
function startsWithBytes(buffer: Buffer, prefix: Buffer): boolean {
  return buffer.length >= prefix.length && prefix.every((value, index) => buffer[index] === value);
}

/** 去掉解码后残留的 BOM 字符 */
function stripLeadingBomChar(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** 归一化 iconv 编码名（BOM 变体映射回基础编码） */
function normalizeIconvEncoding(encoding: string): string {
  switch (encoding.toLowerCase()) {
    case 'utf8-bom':
      return 'utf8';
    case 'utf16le-bom':
      return 'utf16le';
    case 'utf16be':
    case 'utf16be-bom':
      return 'utf16-be';
    default:
      return encoding;
  }
}

/** iconv 解码（保留 BOM 字符，由上层统一处理） */
function decodeWithIconv(buffer: Buffer, encoding: string): string {
  return iconv.decode(buffer, normalizeIconvEncoding(encoding) as Parameters<typeof iconv.decode>[1], { stripBOM: false });
}

/** iconv 编码 */
function encodeWithIconv(text: string, encoding: string): Buffer {
  return iconv.encode(text, normalizeIconvEncoding(encoding) as Parameters<typeof iconv.encode>[1]);
}

/** 严格 UTF-8 解码（含非法序列返回 null） */
function tryDecodeUtf8Strict(buffer: Buffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return null;
  }
}

/** 采样区 NUL 字节奇偶位统计（UTF-16 无 BOM 嗅探用） */
function nullByteStats(buffer: Buffer): { evenZeros: number; oddZeros: number; pairs: number } {
  const sampleLength = Math.min(buffer.length - (buffer.length % 2), 4096);
  let evenZeros = 0;
  let oddZeros = 0;
  for (let i = 0; i < sampleLength; i += 2) {
    if (buffer[i] === 0) evenZeros++;
    if (buffer[i + 1] === 0) oddZeros++;
  }
  return { evenZeros, oddZeros, pairs: sampleLength / 2 };
}

/** 判定 UTF-16LE 无 BOM 嗅探（奇数位 NUL 占比高） */
function looksLikeUtf16LE(buffer: Buffer): boolean {
  if (startsWithBytes(buffer, UTF16LE_BOM)) return true;
  const { evenZeros, oddZeros, pairs } = nullByteStats(buffer);
  return pairs >= 4 && oddZeros / pairs > 0.2 && oddZeros > evenZeros * 2;
}

/** 判定 UTF-16BE 无 BOM 嗅探（偶数位 NUL 占比高） */
function looksLikeUtf16BE(buffer: Buffer): boolean {
  if (startsWithBytes(buffer, UTF16BE_BOM)) return true;
  const { evenZeros, oddZeros, pairs } = nullByteStats(buffer);
  return pairs >= 4 && evenZeros / pairs > 0.2 && evenZeros > oddZeros * 2;
}

/** 解码文本质量打分（替换字符/NUL/控制字符/孤立代理项扣分，越小越好） */
function decodedTextScore(text: string): number {
  let score = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0xfffd || code === 0) {
      score += 1000;
    } else if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
      score += 50;
    } else if (code >= 0xd800 && code <= 0xdfff) {
      score += 100;
    }
  }
  return score;
}

/** Windows 代码页 → iconv 编码名映射 */
function mapWindowsCodePageToEncoding(codePage: string): string | null {
  const cp = codePage.trim();
  if (!cp) return null;
  if (cp === '65001') return 'utf8';
  if (cp === '936') return 'gb18030';
  if (cp === '950') return 'big5';
  if (cp === '932') return 'shift_jis';
  if (cp === '949') return 'euc-kr';
  const direct = `cp${cp}`;
  if (iconv.encodingExists(direct)) return direct;
  const windowsName = `windows-${cp}`;
  if (iconv.encodingExists(windowsName)) return windowsName;
  return null;
}

/** 探测 Windows 控制台传统代码页对应编码（非 Windows 或失败返回 null） */
function getWindowsLegacyEncoding(): string | null {
  if (cachedWindowsLegacyEncoding !== undefined) {
    return cachedWindowsLegacyEncoding;
  }
  if (process.platform !== 'win32') {
    cachedWindowsLegacyEncoding = null;
    return cachedWindowsLegacyEncoding;
  }
  try {
    const output = execFileSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', 'chcp'], {
      encoding: 'ascii',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1000,
      windowsHide: true,
    });
    const codePage = String(output).match(/\d+/)?.[0] ?? '';
    cachedWindowsLegacyEncoding = mapWindowsCodePageToEncoding(codePage);
  } catch {
    cachedWindowsLegacyEncoding = null;
  }
  return cachedWindowsLegacyEncoding;
}

/** 去重并过滤 iconv 不支持的编码候选 */
function uniqueEncodings(encodings: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const encoding of encodings) {
    const normalized = encoding?.trim();
    if (!normalized || seen.has(normalized.toLowerCase())) continue;
    if (!iconv.encodingExists(normalizeIconvEncoding(normalized))) continue;
    seen.add(normalized.toLowerCase());
    out.push(normalized);
  }
  return out;
}

/** 传统编码候选链逐个解码打分，取最优（全部失败回退 latin1） */
function decodeLegacy(buffer: Buffer, options: DecodeTextOptions): DecodedText {
  const candidates = uniqueEncodings([
    options.preferredLegacyEncoding,
    process.env.YUNA_SHELL_OUTPUT_ENCODING,
    process.env.YUNA_LEGACY_TEXT_ENCODING,
    getWindowsLegacyEncoding(),
    ...(options.fallbackEncodings ?? []),
    'gb18030',
    'big5',
    'shift_jis',
    'euc-kr',
    'windows-1252',
    'windows-1251',
    'cp866',
    'cp437',
  ]);

  let best: DecodedText | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const encoding of candidates) {
    try {
      const text = decodeWithIconv(buffer, encoding);
      const score = decodedTextScore(text);
      if (score < bestScore) {
        best = { text, encoding, hadBom: false };
        bestScore = score;
      }
      if (score === 0 && encoding === options.preferredLegacyEncoding) {
        break;
      }
    } catch {
      // info 当前候选解码失败，尝试下一个
    }
  }
  return best ?? { text: buffer.toString('latin1'), encoding: 'latin1', hadBom: false };
}

/**
 * 缓冲区解码：BOM 优先 → UTF-16 无 BOM 嗅探 → 严格 UTF-8 → 传统编码打分
 * @param buffer 原始字节
 * @param options 传统编码优先项与回退链
 */
export function decodeTextBuffer(buffer: Buffer, options: DecodeTextOptions = {}): DecodedText {
  if (buffer.length === 0) {
    return { text: '', encoding: 'utf8', hadBom: false };
  }
  if (startsWithBytes(buffer, UTF8_BOM)) {
    return { text: stripLeadingBomChar(decodeWithIconv(buffer, 'utf8')), encoding: 'utf8-bom', hadBom: true };
  }
  if (startsWithBytes(buffer, UTF16LE_BOM)) {
    return { text: decodeWithIconv(buffer.subarray(2), 'utf16le'), encoding: 'utf16le-bom', hadBom: true };
  }
  if (startsWithBytes(buffer, UTF16BE_BOM)) {
    return { text: decodeWithIconv(buffer.subarray(2), 'utf16be'), encoding: 'utf16be-bom', hadBom: true };
  }
  if (looksLikeUtf16LE(buffer)) {
    return { text: decodeWithIconv(buffer, 'utf16le'), encoding: 'utf16le', hadBom: false };
  }
  if (looksLikeUtf16BE(buffer)) {
    return { text: decodeWithIconv(buffer, 'utf16be'), encoding: 'utf16be', hadBom: false };
  }
  const utf8 = tryDecodeUtf8Strict(buffer);
  if (utf8 !== null) {
    return { text: stripLeadingBomChar(utf8), encoding: 'utf8', hadBom: false };
  }
  return decodeLegacy(buffer, options);
}

/** 解码缓冲区为纯文本（shell 输出编码嗅探用） */
export function decodeShellOutput(buffer: Buffer): string {
  return decodeTextBuffer(buffer).text;
}

/** 按指定编码编码文本（BOM 变体自动前置 BOM 字节） */
export function encodeTextBuffer(text: string, encoding: TextEncoding): Buffer {
  switch (encoding.toLowerCase()) {
    case 'utf8-bom':
      return Buffer.concat([UTF8_BOM, encodeWithIconv(text, 'utf8')]);
    case 'utf16le-bom':
      return Buffer.concat([UTF16LE_BOM, encodeWithIconv(text, 'utf16le')]);
    case 'utf16be-bom':
      return Buffer.concat([UTF16BE_BOM, encodeWithIconv(text, 'utf16be')]);
    default:
      return encodeWithIconv(text, encoding);
  }
}

/** 检测文本行尾类型 */
export function detectLineEndings(text: string): LineEndingType {
  const crlf = (text.match(/\r\n/g) ?? []).length;
  const lf = (text.match(/(?<!\r)\n/g) ?? []).length;
  if (crlf === 0 && lf === 0) return 'none';
  if (crlf > 0 && lf > 0) return 'mixed';
  return crlf > 0 ? 'CRLF' : 'LF';
}

/**
 * 按目标行尾类型归一化文本：仅 CRLF / LF 生效，mixed / none / 未知原样返回。
 * @param text 待归一化文本（编辑器缓冲通常为 LF）
 * @param lineEndings 目标行尾类型
 */
export function normalizeLineEndings(text: string, lineEndings?: string | null): string {
  if (lineEndings === 'CRLF') {
    // info 已全为 CRLF 时直接返回，避免大文本无谓的两轮替换
    return /(?<!\r)\n/.test(text) ? text.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n') : text;
  }
  if (lineEndings === 'LF') {
    return text.includes('\r\n') ? text.replace(/\r\n/g, '\n') : text;
  }
  return text;
}

/**
 * 二进制概率判定：空文件/BOM/UTF-16 嗅探命中按文本处理；
 * 采样区含 NUL 字节直接判二进制；控制字符（除 \t\n\r\f）占比 ≥5% 判二进制
 */
export function isProbablyTextBuffer(buffer: Buffer): boolean {
  if (buffer.length === 0 || startsWithBytes(buffer, UTF8_BOM) || looksLikeUtf16LE(buffer) || looksLikeUtf16BE(buffer)) {
    return true;
  }
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  let control = 0;
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d && byte !== 0x0c) {
      control++;
    }
  }
  return control / Math.max(1, sample.length) < 0.05;
}

/**
 * 缓冲区 → 文本元数据（二进制拒绝 + 编码嗅探 + 行尾检测）：
 * 同步/异步读文件路径共用的缓冲区级核心（解码仅发生一次）
 * @param buffer 文件字节
 * @returns 解码文本 + 编码 + BOM 标记 + 行尾类型
 */
export function decodeReadFileBuffer(buffer: Buffer): TextFileMetadata {
  if (!isProbablyTextBuffer(buffer)) {
    throw new Error('File appears to be binary.');
  }
  const decoded = decodeTextBuffer(buffer);
  return {
    ...decoded,
    lineEndings: detectLineEndings(decoded.text),
  };
}

/** 同步读文本文件并返回元数据（二进制文件抛 "File appears to be binary."） */
export function readTextFileSyncWithMetadata(filePath: string): TextFileMetadata {
  return decodeReadFileBuffer(nodeFs.readFileSync(filePath));
}

/** 异步读文本文件并返回元数据（不阻塞事件循环；二进制拒绝语义与同步版一致） */
export async function readTextFileWithMetadata(filePath: string): Promise<TextFileMetadata> {
  return decodeReadFileBuffer(await nodeFs.promises.readFile(filePath));
}

/**
 * 同步原子写文本文件（临时文件 + rename；保留指定编码与 BOM；符号链接解析到真实目标）
 * @param filePath 目标路径
 * @param content 文本内容
 * @param encoding 目标编码（默认 utf8）
 */
export function writeTextFileAtomicSync(filePath: string, content: string, encoding: TextEncoding = 'utf8'): void {
  nodeFs.mkdirSync(nodePath.dirname(filePath), { recursive: true });

  // info 符号链接写入解析到链接目标（保持链接语义），缺失或非链接直接写目标路径
  let targetPath = filePath;
  try {
    if (nodeFs.lstatSync(filePath).isSymbolicLink()) {
      const linkTarget = nodeFs.readlinkSync(filePath);
      targetPath = nodePath.isAbsolute(linkTarget) ? linkTarget : nodePath.resolve(nodePath.dirname(filePath), linkTarget);
    }
  } catch {
    // info 缺失文件与非符号链接场景按原路径写入
  }

  const bytes = encodeTextBuffer(content, encoding);
  const tempPath = nodePath.join(
    nodePath.dirname(targetPath),
    `.${nodePath.basename(targetPath)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  let mode: number | undefined;
  try {
    mode = nodeFs.statSync(targetPath).mode;
  } catch {
    mode = undefined;
  }

  try {
    nodeFs.writeFileSync(tempPath, bytes, mode === undefined ? undefined : { mode });
    if (mode !== undefined) {
      nodeFs.chmodSync(tempPath, mode);
    }
    nodeFs.renameSync(tempPath, targetPath);
  } catch (error) {
    try {
      if (nodeFs.existsSync(tempPath)) nodeFs.unlinkSync(tempPath);
    } catch {
      // info 清理失败忽略，抛出原始写入错误
    }
    throw error;
  }
}

/** 原子写结果（磁盘真实字节数与修改时间，供调用方登记对账基线） */
export type TextFileWriteResult = { size: number; mtimeMs: number };

/**
 * 异步原子写文本文件：同目录临时文件（先 fsync）→ rename 发布，失败清理临时文件。
 * 保留指定编码与 BOM；符号链接解析到真实目标；写入后回传磁盘 size/mtime。
 * @param filePath 目标路径
 * @param content 文本内容
 * @param encoding 目标编码（默认 utf8）
 */
export async function writeTextFileAtomic(
  filePath: string,
  content: string,
  encoding: TextEncoding = 'utf8',
): Promise<TextFileWriteResult> {
  await nodeFs.promises.mkdir(nodePath.dirname(filePath), { recursive: true });

  // info 符号链接写入解析到链接目标（保持链接语义），缺失或非链接直接写目标路径
  let targetPath = filePath;
  try {
    const linkStat = await nodeFs.promises.lstat(filePath);
    if (linkStat.isSymbolicLink()) {
      const linkTarget = await nodeFs.promises.readlink(filePath);
      targetPath = nodePath.isAbsolute(linkTarget)
        ? linkTarget
        : nodePath.resolve(nodePath.dirname(filePath), linkTarget);
    }
  } catch {
    // info 缺失文件与非符号链接场景按原路径写入
  }

  const bytes = encodeTextBuffer(content, encoding);
  const tempPath = nodePath.join(
    nodePath.dirname(targetPath),
    `.${nodePath.basename(targetPath)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  let mode: number | undefined;
  try {
    mode = (await nodeFs.promises.stat(targetPath)).mode;
  } catch {
    mode = undefined;
  }

  let handle: Awaited<ReturnType<typeof nodeFs.promises.open>> | null = null;
  try {
    handle = await nodeFs.promises.open(tempPath, 'w', mode);
    await handle.writeFile(bytes);
    try {
      // info 尽力 fsync：确保 rename 前数据已落盘；部分文件系统不支持时忽略
      await handle.sync();
    } catch {
      // info 不支持 fsync 的平台不阻断原子替换
    }
    await handle.close();
    handle = null;
    if (mode !== undefined) {
      await nodeFs.promises.chmod(tempPath, mode).catch(() => undefined);
    }
    // info 复用统一原子替换：Windows 占用退避与备份回滚
    await replacePathAtomically(tempPath, targetPath);
  } catch (error) {
    if (handle) {
      try {
        await handle.close();
      } catch {
        // info 关闭失败不覆盖原始写入错误
      }
    }
    try {
      await nodeFs.promises.rm(tempPath, { force: true });
    } catch {
      // info 临时文件清理失败不影响原始错误上报
    }
    throw error;
  }

  const written = await nodeFs.promises.stat(targetPath);
  return { size: written.size, mtimeMs: written.mtimeMs };
}
