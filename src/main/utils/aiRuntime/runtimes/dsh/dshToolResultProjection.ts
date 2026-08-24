// info 将 MCP 工具结果内容投影为 DSH 文本，二进制块物化到 Agent 受管存储
// info 文本/resource_link 直接转文本；image/audio/resource blob 解码后
// info 按 sha256 摘要物化到 toolResultRoot/<bucket>/<digest>.<ext>

import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

import {
  assertAgentStoragePath,
  ensureAgentStorageDirectory,
} from '../../agents/agentDataDirectory';

// info 单次工具结果允许的最大二进制总量（与 yuan 工作区文件守卫一致的 10MB 上限）
const MAX_BINARY_BYTES = 10 * 1024 * 1024;

// info 投影选项
interface DshToolResultProjectionOptions {
  // info Agent 数据根目录（安全沙箱根）
  agentsDataRoot: string;
  // info 工具结果物化根目录（须位于 agentsDataRoot 内）
  toolResultRoot: string;
  // info 中止信号
  signal?: AbortSignal;
}

// info 已准备的中间内容类型
type PreparedContent =
  | { type: 'text'; text: string }
  | { type: 'binary'; kind: 'image' | 'audio' | 'resource'; bytes: Buffer; mimeType: string; uri?: string }
  | { type: 'resource_link'; name: string; uri: string; mimeType?: string; title?: string; description?: string };

// info base64 字符模式（严格校验）
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
// info MIME 类型模式
const MEDIA_TYPE_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

// info 常用 MIME → 扩展名映射（物化文件命名）
const MIME_EXT_MAP: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
  'application/json': 'json',
  'application/zip': 'zip',
  'text/plain': 'txt',
  'text/markdown': 'md',
};

// info 归一化 MIME 类型（剥离参数、小写化，非法值回退 octet-stream）
function normalizedMimeType(mimeType: string | undefined): string {
  const normalized = mimeType?.split(';', 1)[0]?.trim().toLowerCase();
  return normalized && MEDIA_TYPE_PATTERN.test(normalized) ? normalized : 'application/octet-stream';
}

// info MIME → 扩展名（未知类型回退 bin）
function extensionForMimeType(mimeType: string): string {
  return MIME_EXT_MAP[mimeType] ?? 'bin';
}

// info 严格解码 base64（校验长度、padding、canonical 往返），并检查剩余字节配额
function decodeBase64(data: string, label: string, remainingBytes: number, toolName: string): Buffer {
  if (!data || data.length % 4 !== 0 || !BASE64_PATTERN.test(data)) {
    throw new Error(`${label} 包含非法 base64 数据`);
  }

  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  const decodedBytes = (data.length / 4) * 3 - padding;
  if (decodedBytes > remainingBytes) {
    throw new Error(`${toolName} 返回的二进制内容超过 ${MAX_BINARY_BYTES} 字节上限`);
  }

  const bytes = Buffer.from(data, 'base64');
  // info canonical 校验：重编码必须与输入一致
  if (bytes.byteLength !== decodedBytes || bytes.toString('base64') !== data) {
    throw new Error(`${label} 包含非规范 base64 数据`);
  }
  return bytes;
}

// info 预处理 MCP content 块列表（解码二进制并累计字节配额）
function prepareContent(content: CallToolResult['content'], toolName: string): PreparedContent[] {
  const prepared: PreparedContent[] = [];
  let totalBinaryBytes = 0;

  for (const [index, value] of content.entries()) {
    switch (value.type) {
      case 'text':
        prepared.push({ type: 'text', text: value.text });
        break;
      case 'image':
      case 'audio': {
        const bytes = decodeBase64(
          value.data,
          `${toolName} ${value.type} 块 ${index + 1}`,
          MAX_BINARY_BYTES - totalBinaryBytes,
          toolName,
        );
        totalBinaryBytes += bytes.byteLength;
        prepared.push({
          type: 'binary',
          kind: value.type,
          bytes,
          mimeType: normalizedMimeType(value.mimeType),
        });
        break;
      }
      case 'resource':
        if ('text' in value.resource) {
          prepared.push({ type: 'text', text: value.resource.text });
        } else {
          const bytes = decodeBase64(
            value.resource.blob,
            `${toolName} resource 块 ${index + 1}`,
            MAX_BINARY_BYTES - totalBinaryBytes,
            toolName,
          );
          totalBinaryBytes += bytes.byteLength;
          prepared.push({
            type: 'binary',
            kind: 'resource',
            bytes,
            mimeType: normalizedMimeType(value.resource.mimeType),
            uri: value.resource.uri,
          });
        }
        break;
      case 'resource_link':
        prepared.push({
          type: 'resource_link',
          name: value.name,
          uri: value.uri,
          ...(value.mimeType ? { mimeType: value.mimeType } : {}),
          ...(value.title ? { title: value.title } : {}),
          ...(value.description ? { description: value.description } : {}),
        });
        break;
    }
  }

  return prepared;
}

// info resource_link 渲染为结构化文本
function resourceLinkText(content: Extract<PreparedContent, { type: 'resource_link' }>): string {
  const fields = [`name=${JSON.stringify(content.name)}`, `uri=${JSON.stringify(content.uri)}`];
  if (content.mimeType) fields.push(`mimeType=${JSON.stringify(content.mimeType)}`);
  if (content.title) fields.push(`title=${JSON.stringify(content.title)}`);
  if (content.description) fields.push(`description=${JSON.stringify(content.description)}`);
  return `[resource link: ${fields.join(', ')}]`;
}

// info 物化二进制块到受管 Agent 存储（sha256 摘要去重命名）
async function materializeBinary(
  content: Extract<PreparedContent, { type: 'binary' }>,
  options: DshToolResultProjectionOptions,
): Promise<string> {
  options.signal?.throwIfAborted();
  const digest = createHash('sha256').update(content.bytes).digest('hex');
  // info 摘要前 2 位分桶，避免单目录文件过多
  const bucket = path.join(options.toolResultRoot, digest.slice(0, 2));
  await ensureAgentStorageDirectory(options.agentsDataRoot, bucket);

  const target = path.join(bucket, `${digest}.${extensionForMimeType(content.mimeType)}`);
  // info 安全校验：目标必须在受管根内且无符号链接逃逸
  await assertAgentStoragePath(options.agentsDataRoot, target);
  options.signal?.throwIfAborted();
  // info 写入文件（0o600 私有权限）
  await writeFile(target, content.bytes, { mode: 0o600 });
  return target;
}

// info 将 MCP content 投影为 DSH 文本，二进制块物化到受管 Agent 存储
export async function projectDshToolResult(
  content: CallToolResult['content'],
  toolName: string,
  options: DshToolResultProjectionOptions,
): Promise<string> {
  options.signal?.throwIfAborted();
  const prepared = prepareContent(content, toolName);
  const parts: string[] = [];
  // info 同摘要二进制去重缓存
  const paths = new Map<string, string>();

  for (const value of prepared) {
    options.signal?.throwIfAborted();
    if (value.type === 'text') {
      parts.push(value.text);
      continue;
    }
    if (value.type === 'resource_link') {
      parts.push(resourceLinkText(value));
      continue;
    }

    const digest = createHash('sha256').update(value.bytes).digest('hex');
    const key = `${digest}.${extensionForMimeType(value.mimeType)}`;
    let savedPath = paths.get(key);
    if (!savedPath) {
      savedPath = await materializeBinary(value, options);
      paths.set(key, savedPath);
    }
    const renderedPath = JSON.stringify(savedPath);
    if (value.kind === 'image') {
      parts.push(`[image: ${value.mimeType}, saved to ${renderedPath}; use read_image to inspect]`);
    } else if (value.kind === 'audio') {
      parts.push(`[audio: ${value.mimeType}, saved to ${renderedPath}]`);
    } else {
      parts.push(`[resource: ${value.mimeType}, uri=${JSON.stringify(value.uri)}, saved to ${renderedPath}]`);
    }
  }

  return parts.join('\n') || `(${toolName} 未返回文本内容)`;
}

// info 仅提取文本错误详情；错误结果绝不物化二进制内容
export function dshToolResultErrorText(content: CallToolResult['content'], toolName: string): string {
  const parts = content.flatMap((value) => {
    if (value.type === 'text') return [value.text];
    if (value.type === 'resource' && 'text' in value.resource) return [value.resource.text];
    return [];
  });
  return parts.join('\n') || `${toolName} 失败且无文本内容`;
}
