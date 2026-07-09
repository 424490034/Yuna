import * as z from 'zod';
import axios from 'axios';
import { app } from 'electron';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { IncomingHttpHeaders } from 'node:http';
import type { Readable } from 'node:stream';
import { requestConfirmation } from '../../utils/interaction';
import {
  retryAsync,
  assertUrlSafe,
  SsrFBlockedError,
} from '../../infra';
import { dynamicLogCreate } from '../../../logger';
// info D5: 添加 outputSchema + strict + toModelOutput，对齐 cherry-studio 范式
// info 下载文件路径不含敏感数据，toModelOutput 主要用于结构化和错误降级
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolError, toolOk } from '../_shared/toolResult';

const aiToolLogger = dynamicLogCreate('ai-tool');

// info 获取系统下载目录路径
export function getDownloadsDirPath(): string {
  try {
    if (app && typeof app.getPath === 'function') {
      return app.getPath('downloads');
    }
  } catch {
    void 0;
  }
  return path.join(homedir(), 'Downloads');
}

// info 清理文件名中的非法字符
export function sanitizeFileName(input: string): string {
  const trimmed = input.trim();
  let replaced = '';
  for (const ch of trimmed) {
    const code = ch.charCodeAt(0);
    const isControl = code >= 0 && code < 32;
    const isIllegal = '<>:"/\\|?*'.includes(ch);
    replaced += isControl || isIllegal ? '_' : ch;
  }
  replaced = replaced.replace(/\s+/g, ' ').replace(/\.+$/g, '');
  const safe = replaced.trim().length > 0 ? replaced.trim() : 'download';
  return safe.slice(0, 180);
}

// info 从 URL 推断文件名
export function guessFileNameFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const base = path.posix.basename(u.pathname || '');
    return sanitizeFileName(decodeURIComponent(base || 'download'));
  } catch {
    return 'download';
  }
}

// info 从 Content-Disposition 响应头提取文件名
export function pickContentDispositionFileName(
  headers: IncomingHttpHeaders,
): string {
  const cd = headers['content-disposition'];
  if (!cd) return '';
  const raw = Array.isArray(cd) ? cd[0] : cd;
  if (!raw) return '';

  const utf8Match = raw.match(/filename\*\s*=\s*utf-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return sanitizeFileName(decodeURIComponent(utf8Match[1].trim()));
    } catch {
      return sanitizeFileName(utf8Match[1].trim());
    }
  }

  const match = raw.match(/filename\s*=\s*"?([^"]+)"?/i);
  if (match?.[1]) return sanitizeFileName(match[1].trim());
  return '';
}

// info 确保文件路径唯一，避免覆盖已有文件
export async function ensureUniquePath(
  directory: string,
  fileName: string,
  overwrite: boolean,
): Promise<string> {
  const baseName = path.basename(fileName, path.extname(fileName));
  const ext = path.extname(fileName);
  const initial = path.join(directory, fileName);
  if (overwrite) return initial;

  let candidate = initial;
  for (let idx = 0; idx < 1000; idx += 1) {
    try {
      await fs.access(candidate);
      candidate = path.join(directory, `${baseName} (${idx + 2})${ext}`);
    } catch {
      return candidate;
    }
  }
  return path.join(directory, `${baseName}-${Date.now()}${ext}`);
}

// info downloadFile 工具参数定义
const parameters = z.object({
  url: z.string().describe('要下载的文件 URL（http/https）'),
  timeoutMs: z.number().default(30000).describe('下载超时时间（毫秒），默认 30000'),
  maxBytes: z.number().default(1000 * 1024 * 1024).describe('最大允许下载的字节数，默认 1000MB'),
  fileName: z.string().describe('自定义保存文件名（不含目录）。不传则从响应头或 URL 推断').optional(),
  overwrite: z.boolean().describe('若文件已存在是否覆盖，默认 false（自动生成不冲突文件名）').optional(),
  expectedHash: z.string().describe('期望的哈希值（十六进制）。传入后会校验并在不匹配时失败').optional(),
  hashAlgorithm: z.enum(['sha256', 'sha1', 'md5']).describe('哈希算法，默认 sha256').optional(),
  needConfirm: z.boolean().describe('是否在开始下载前请求用户确认（默认 false）').optional(),
});

// info downloadFile 工具参数类型
type DownloadFileParams = {
  url: string;
  timeoutMs: number;
  maxBytes: number;
  fileName?: string;
  overwrite?: boolean;
  expectedHash?: string;
  hashAlgorithm?: 'sha256' | 'sha1' | 'md5';
  needConfirm?: boolean;
};

// info D5: 下载文件成功输出 Schema — 含文件路径、大小、可选 hash 信息
const downloadFileSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.object({
    filePath: z.string().describe('保存后的文件绝对路径'),
    fileName: z.string().describe('保存后的文件名'),
    downloadedBytes: z.number().describe('实际下载的字节数'),
    hashAlgorithm: z.string().optional().describe('哈希算法（仅传入 expectedHash 时存在）'),
    hash: z.string().optional().describe('实际计算出的哈希值（仅传入 expectedHash 时存在）'),
  }),
});

// info D5: 下载文件错误输出 Schema — SSRF/超时/大小超限/hash 校验失败等
const downloadFileErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 下载文件输出 Schema — union 表达成功/失败二态
export const downloadFileOutputSchema = z.union([
  downloadFileSuccessSchema,
  downloadFileErrorSchema,
]);

// info D5: 下载文件输出类型
export type DownloadFileOutput = z.infer<typeof downloadFileOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isDownloadFileError(
  output: unknown,
): output is { status: 'error'; message: string } {
  if (typeof output !== 'object' || output === null) return false;
  return (
    'status' in output &&
    (output as { status: unknown }).status === 'error' &&
    'message' in output
  );
}

// info D5: 把 execute 返回值转为模型可见内容
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到结构化下载结果
function downloadFileModelOutput(output: unknown): ToolModelOutput {
  if (isDownloadFileError(output)) {
    return { type: 'text', value: `下载失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

// info 下载文件工具：从 URL 下载文件并保存到系统默认下载目录
export const downloadFile: AnyAgentTool<DownloadFileParams> = {
  name: 'downloadFile',
  description:
    '从 URL 下载文件并保存到系统默认下载目录。支持超时、大小上限限制，且可选进行 hash 校验。',
  parameters,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: downloadFileOutputSchema,
  // info D5: 启用 provider 级 constrained decoding
  strict: true,
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => downloadFileModelOutput(output),
  execute: async (params: DownloadFileParams) => {
    const {
      url,
      timeoutMs,
      maxBytes,
      fileName,
      overwrite,
      expectedHash,
      hashAlgorithm,
      needConfirm,
    } = params;

    let tempPathToCleanup: string | null = null;
    try {
      // SSRF 防护：验证 URL 安全性
      try {
        assertUrlSafe(url);
      } catch (error) {
        if (error instanceof SsrFBlockedError) {
          // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
          return toolError({ message: error.message });
        }
        throw error;
      }

      if (needConfirm) {
        const confirmed = await requestConfirmation('是否确认下载文件？', {
          operation: 'downloadFile',
          details: JSON.stringify(
            { url, timeoutMs, maxBytes, fileName, overwrite, hashAlgorithm },
            null,
            2,
          ),
        });
        // info D5: 返回原始 error（不含前缀）
        if (!confirmed) return toolError({ message: '用户取消了下载操作' });
      }

      const downloadsDir = getDownloadsDirPath();
      await fs.mkdir(downloadsDir, { recursive: true });

      // info 使用指数退避重试机制下载文件
      const response = await retryAsync(
        async () => {
          const res = await axios.get(url, {
            responseType: 'stream',
            timeout: timeoutMs,
            maxRedirects: 5,
            validateStatus: () => true,
          });
          return res;
        },
        {
          attempts: 3,
          minDelayMs: 500,
          maxDelayMs: 10000,
          jitter: 0.1,
          onRetry: (info) => {
            aiToolLogger.debug(
              `[downloadFile] 重试 ${info.attempt}/${info.maxAttempts}，延迟 ${info.delayMs}ms，错误: ${info.err instanceof Error ? info.err.message : String(info.err)}`,
            );
          },
        },
      );

      if (response.status < 200 || response.status >= 300) {
        const maybeText =
          typeof response.data?.read === 'function'
            ? ''
            : String(response.data ?? '');
        // info D5: 返回原始 error（不含前缀）
        return toolError({
          message: `HTTP ${response.status} ${response.statusText}${
            maybeText ? `\n${maybeText}` : ''
          }`,
        });
      }

      const headers = response.headers as IncomingHttpHeaders;
      const contentLengthRaw = headers['content-length'];
      const contentLength = Array.isArray(contentLengthRaw)
        ? Number(contentLengthRaw[0])
        : Number(contentLengthRaw);
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        // info D5: 返回原始 error（不含前缀）
        return toolError({
          message: `文件大小 ${contentLength} 超过上限 ${maxBytes}`,
        });
      }

      const guessedName =
        sanitizeFileName(fileName || '') ||
        pickContentDispositionFileName(headers) ||
        guessFileNameFromUrl(url);
      const finalPath = await ensureUniquePath(
        downloadsDir,
        guessedName,
        !!overwrite,
      );
      const tempPath = `${finalPath}.part`;
      tempPathToCleanup = tempPath;

      const effectiveHashAlgorithm = hashAlgorithm ?? 'sha256';
      const hasher = expectedHash ? createHash(effectiveHashAlgorithm) : null;
      let downloadedBytes = 0;

      await fs.rm(tempPath, { force: true });
      await fs.mkdir(path.dirname(finalPath), { recursive: true });

      const writer = createWriteStream(tempPath);

      const stream = response.data as unknown as Readable;
      const pump = new Promise<void>((resolve, reject) => {
        stream.on('data', (chunk: Buffer) => {
          downloadedBytes += chunk.length;
          if (downloadedBytes > maxBytes) {
            stream.removeAllListeners('data');
            // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
            stream.destroy(new Error(`超过最大大小限制 ${maxBytes}`));
            return;
          }
          if (hasher) hasher.update(chunk);
        });
        stream.on('error', reject);
        writer.on('error', reject);
        writer.on('finish', () => resolve());
      });

      stream.pipe(writer);
      await pump;

      if (expectedHash && hasher) {
        const actualHash = hasher.digest('hex').toLowerCase();
        const expected = expectedHash.trim().toLowerCase();
        if (actualHash !== expected) {
          await fs.rm(tempPath, { force: true });
          // info D5: 返回原始 error（不含前缀）
          return toolError({
            message: `hash 校验不通过。expected=${expected} actual=${actualHash}`,
          });
        }
        await fs.rename(tempPath, finalPath);
        tempPathToCleanup = null;
        // info D5: 返回 toolOk 包装（不再返回裸对象）
        return toolOk({
          summary: '下载完成（含 hash 校验）',
          details: {
            filePath: finalPath,
            fileName: path.basename(finalPath),
            downloadedBytes,
            hashAlgorithm: effectiveHashAlgorithm,
            hash: actualHash,
          },
        });
      }

      await fs.rename(tempPath, finalPath);
      tempPathToCleanup = null;

      // info D5: 返回 toolOk 包装（不再返回裸对象）
      return toolOk({
        summary: '下载完成',
        details: {
          filePath: finalPath,
          fileName: path.basename(finalPath),
          downloadedBytes,
        },
      });
    } catch (error) {
      if (tempPathToCleanup) {
        try {
          await fs.rm(tempPathToCleanup, { force: true });
        } catch {
          void 0;
        }
      }
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};
