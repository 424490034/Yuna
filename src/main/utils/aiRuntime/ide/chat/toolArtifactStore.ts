/**
 * toolArtifactStore — 工具产物存储（文本/二进制）纯 IO 层
 *
 * 职责：为「落库载荷内需要外置的大体量内容」提供原子写入与稳定引用：
 * - 二进制（图片 base64）按内容落盘为产物文件，落库只保留引用标记；
 * - 写入走「临时文件 + 原子改名」，失败不产生半文件；
 * - 单产物字节上限由调用方保证（core 层负责截断/拒绝策略）。
 *
 * 引用格式与既有工具产物一致：工作区内相对路径 + local:// 稳定地址。
 */

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** 产物相对目录（工作区内） */
export const TOOL_ARTIFACT_REL_DIR = '.yuna/local/tool-results';

/** 产物写入结果 */
export interface ToolArtifactRef {
  /** 落库使用的引用标记文本 */
  ref: string;
  /** 产物相对路径（工作区内） */
  displayPath: string;
  /** 落盘字节数 */
  bytes: number;
}

/** 产物存储入参 */
export interface ToolArtifactStoreOptions {
  /** 工作区根（缺省时产物不落盘，返回 null） */
  workspaceRoot?: string;
  /** 线程 id（用于产物分目录） */
  threadId: string;
}

/** 路径段清洗（非法字符折叠、长度截断） */
function sanitizeSegment(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 64);
  return cleaned || 'item';
}

/** 图片 MIME → 扩展名 */
function extensionForMime(mimeType: string): string {
  const normalized = mimeType.toLowerCase();
  if (normalized.includes('png')) return 'png';
  if (normalized.includes('jpeg') || normalized.includes('jpg')) return 'jpg';
  if (normalized.includes('webp')) return 'webp';
  if (normalized.includes('gif')) return 'gif';
  return 'bin';
}

/** 解析 data URL 或裸 base64 → { base64, mimeType } */
function parseDataUrl(raw: string): { base64: string; mimeType: string } | null {
  const dataUrlMatch = raw.match(/^data:([^;]+);base64,(.*)$/s);
  if (dataUrlMatch) {
    return { mimeType: dataUrlMatch[1], base64: dataUrlMatch[2] };
  }
  if (/^[A-Za-z0-9+/=\s]+$/.test(raw) && raw.length > 64) {
    return { mimeType: 'image/png', base64: raw };
  }
  return null;
}

/**
 * 工具产物存储：按线程分目录写入二进制产物并返回引用。
 * 无工作区或解析失败时返回 null（调用方保留原内容）。
 */
export class ToolArtifactStore {
  private readonly root: string | undefined;
  private readonly threadId: string;
  private sequence = 0;

  constructor(options: ToolArtifactStoreOptions) {
    this.root = options.workspaceRoot;
    this.threadId = options.threadId;
  }

  /** 产物目录（工作区内绝对路径） */
  private get dir(): string | null {
    if (!this.root) {
      return null;
    }
    return join(this.root, ...TOOL_ARTIFACT_REL_DIR.split('/'), sanitizeSegment(this.threadId));
  }

  /**
   * 保存 base64 图片产物：原子写入（临时文件 + 改名），返回引用。
   * 失败（无工作区/非法 base64/写盘异常）返回 null。
   */
  saveImageBase64(rawBase64: string, declaredMimeType?: string): ToolArtifactRef | null {
    const dir = this.dir;
    if (!dir) {
      return null;
    }
    const parsed = parseDataUrl(rawBase64);
    if (!parsed) {
      return null;
    }
    const mimeType = declaredMimeType && declaredMimeType.length > 0 ? declaredMimeType : parsed.mimeType;
    let buffer: Buffer;
    try {
      buffer = Buffer.from(parsed.base64, 'base64');
    } catch {
      return null;
    }
    if (buffer.length === 0) {
      return null;
    }
    this.sequence += 1;
    const fileName = `${this.sequence}.image.${extensionForMime(mimeType)}`;
    const fullPath = join(dir, fileName);
    const displayPath = `${TOOL_ARTIFACT_REL_DIR}/${sanitizeSegment(this.threadId)}/${fileName}`;
    const tempPath = `${fullPath}.tmp`;
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(tempPath, buffer);
      renameSync(tempPath, fullPath);
    } catch {
      try {
        rmSync(tempPath, { force: true });
      } catch {
        /* 临时文件清理失败不阻断 */
      }
      return null;
    }
    return {
      ref: `[图片已外置: ${displayPath}（${buffer.length} 字节）]`,
      displayPath,
      bytes: buffer.length,
    };
  }

  /** 产物是否已存在（诊断用） */
  exists(displayPath: string): boolean {
    if (!this.root) {
      return false;
    }
    return existsSync(join(this.root, ...displayPath.split('/')));
  }
}

/** 外置图片回放的单图字节上限（超限时保持文本引用，避免异常大文件撑爆请求） */
const MAX_REPLAY_IMAGE_BYTES = 8 * 1024 * 1024;

/** 外置图片回放解析结果 */
export interface ResolvedToolArtifactImage {
  /** 图片 base64 载荷（不含 data URL 前缀） */
  data: string;
  /** 图片 MIME 类型 */
  mediaType: string;
}

/** 外置引用标记解析：提取相对产物路径 */
const EXTERNALIZED_REF_PATH_RE = /^\[图片已外置:\s*([^\s（(]+)/;

/** 按产物文件扩展名推断图片 MIME 类型 */
function mimeTypeForArtifactPath(displayPath: string): string {
  const lower = displayPath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/png';
}

/**
 * 解析外置图片引用并从工作区产物文件恢复 base64 图片。
 *
 * @param ref 落库载荷内的外置引用标记文本
 * @param workspaceRoot 工作区根目录
 * @returns 图片载荷与 MIME 类型；引用非法、文件缺失或超限时返回 null
 */
export function resolveExternalizedImageRef(
  ref: string,
  workspaceRoot?: string | null,
): ResolvedToolArtifactImage | null {
  if (!workspaceRoot || typeof ref !== 'string') {
    return null;
  }
  const trimmed = ref.trim();
  if (!trimmed.startsWith('[图片已外置:')) {
    return null;
  }
  const match = EXTERNALIZED_REF_PATH_RE.exec(trimmed);
  const displayPath = match?.[1]?.trim() ?? '';
  if (
    !displayPath.startsWith(`${TOOL_ARTIFACT_REL_DIR}/`) ||
    displayPath.includes('\\') ||
    displayPath.includes(':')
  ) {
    return null;
  }
  const segments = displayPath.split('/');
  if (segments.includes('..') || segments.includes('.') || segments.includes('')) {
    return null;
  }
  try {
    const fullPath = join(workspaceRoot, ...segments);
    const buffer = readFileSync(fullPath);
    if (buffer.length === 0 || buffer.length > MAX_REPLAY_IMAGE_BYTES) {
      return null;
    }
    return {
      data: buffer.toString('base64'),
      mediaType: mimeTypeForArtifactPath(displayPath),
    };
  } catch {
    return null;
  }
}
