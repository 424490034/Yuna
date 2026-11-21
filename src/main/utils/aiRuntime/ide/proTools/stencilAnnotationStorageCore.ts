/**
 * stencilAnnotationStorageCore — Stencil 标注持久化核心
 *
 * 在工作区内以原子 JSON 文件保存标注，读取时校验模式版本与结构；
 * 缺失或损坏回退空状态，路径逃逸与超大文件返回明确错误。
 */

import fs from 'node:fs';

import { writeFileAtomicallySync } from '../../core/atomicFile';
import {
  boundStencilAnnotationHistory,
  clampAnnotationHistoryLimit,
  createStencilAnnotationState,
} from './stencilAnnotationCore';
import { parseStencilAnnotationState } from './stencilAnnotationParseCore';
import {
  ProToolWorkspacePathError,
  resolveProToolWorkspacePath,
} from './proToolWorkspacePathCore';
import type { StencilAnnotationState } from './stencilAnnotationTypes';

/** 默认存储文件相对路径 */
export const STENCIL_ANNOTATION_STORE_FILE = '.stencil/annotations.json';

/** 存储模式版本 */
export const STENCIL_ANNOTATION_STORE_VERSION = 1;

/** 默认存储文件字节上限 */
export const STENCIL_ANNOTATION_STORE_MAX_BYTES = 2 * 1024 * 1024;

/** 存储字节硬上限 */
const STENCIL_ANNOTATION_STORE_HARD_MAX_BYTES = 8 * 1024 * 1024;

/** 存储字节最小可配置值 */
const STENCIL_ANNOTATION_STORE_MIN_BYTES = 128;

/** 存储错误码 */
export type StencilAnnotationStorageErrorCode = 'invalid-path' | 'invalid-schema' | 'store-too-large';

/** 存储错误 */
export class StencilAnnotationStorageError extends Error {
  /** 错误码 */
  readonly code: StencilAnnotationStorageErrorCode;

  /** 创建存储错误 */
  constructor(code: StencilAnnotationStorageErrorCode, message: string) {
    super(message);
    this.name = 'StencilAnnotationStorageError';
    this.code = code;
  }
}

/** 存储选项 */
export interface StencilAnnotationStorageOptions {
  /** 工作区目录 */
  workspaceDir: string;
  /** 相对工作区的存储文件路径 */
  filePath?: string;
  /** 历史记录上限 */
  maxHistory?: number;
  /** 文件字节上限 */
  maxBytes?: number;
}

/** 读取状态 */
export type StencilAnnotationLoadStatus = 'loaded' | 'missing' | 'corrupt' | 'unsupported';

/** 读取结果 */
export interface StencilAnnotationLoadResult {
  /** 读取状态 */
  status: StencilAnnotationLoadStatus;
  /** 标注状态，缺失或损坏时为空状态 */
  state: StencilAnnotationState;
  /** 存储文件绝对路径 */
  filePath: string;
}

/** 保存结果 */
export interface StencilAnnotationSaveResult {
  /** 存储文件绝对路径 */
  filePath: string;
  /** 实际写入的标注数量 */
  annotations: number;
  /** 实际写入的历史数量 */
  history: number;
  /** 实际写入字节数 */
  bytes: number;
}

/** 收敛字节上限 */
function clampMaxBytes(value?: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return STENCIL_ANNOTATION_STORE_MAX_BYTES;
  }
  return Math.min(
    STENCIL_ANNOTATION_STORE_HARD_MAX_BYTES,
    Math.max(STENCIL_ANNOTATION_STORE_MIN_BYTES, Math.floor(value)),
  );
}

/** 解析存储文件路径，路径错误统一映射为存储错误 */
export function resolveStencilAnnotationStoragePath(options: StencilAnnotationStorageOptions): string {
  try {
    return resolveProToolWorkspacePath({
      workspaceDir: options.workspaceDir,
      filePath: options.filePath ?? STENCIL_ANNOTATION_STORE_FILE,
      label: '标注存储文件',
    }).filePath;
  } catch (error) {
    if (error instanceof ProToolWorkspacePathError) {
      throw new StencilAnnotationStorageError('invalid-path', error.message);
    }
    throw error;
  }
}

/** 从磁盘读取标注状态 */
export function loadStencilAnnotationState(
  options: StencilAnnotationStorageOptions,
): StencilAnnotationLoadResult {
  /** 已解析存储文件路径 */
  const filePath = resolveStencilAnnotationStoragePath(options);
  /** 生效文件字节上限 */
  const maxBytes = clampMaxBytes(options.maxBytes);
  /** 回退用的空状态 */
  const emptyState = createStencilAnnotationState();
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return { status: 'missing', state: emptyState, filePath };
  }
  try {
    // info 超大文件按损坏处理，避免无界读取
    if (fs.statSync(filePath).size > maxBytes) {
      return { status: 'corrupt', state: emptyState, filePath };
    }
    /** 去 BOM 的原始文本 */
    const text = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    /** 解析后的存储对象 */
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { status: 'corrupt', state: emptyState, filePath };
    }
    /** 存储对象字段 */
    const file = parsed as Record<string, unknown>;
    if (typeof file.version !== 'number' || !Number.isFinite(file.version)) {
      return { status: 'corrupt', state: emptyState, filePath };
    }
    if (file.version !== STENCIL_ANNOTATION_STORE_VERSION) {
      return { status: 'unsupported', state: emptyState, filePath };
    }
    /** 校验后的标注状态 */
    const state = parseStencilAnnotationState(file.state);
    if (!state) {
      return { status: 'corrupt', state: emptyState, filePath };
    }
    /** 裁剪后的标注状态 */
    const bounded = boundStencilAnnotationHistory(state, clampAnnotationHistoryLimit(options.maxHistory));
    return { status: 'loaded', state: bounded, filePath };
  } catch {
    // info 解析异常按损坏处理
    return { status: 'corrupt', state: emptyState, filePath };
  }
}

/** 原子保存标注状态 */
export function saveStencilAnnotationState(
  options: StencilAnnotationStorageOptions,
  state: StencilAnnotationState,
): StencilAnnotationSaveResult {
  /** 已解析存储文件路径 */
  const filePath = resolveStencilAnnotationStoragePath(options);
  /** 生效文件字节上限 */
  const maxBytes = clampMaxBytes(options.maxBytes);
  /** 校验后的标注状态 */
  const validated = parseStencilAnnotationState(state);
  if (!validated) {
    throw new StencilAnnotationStorageError('invalid-schema', '标注状态结构非法');
  }
  /** 裁剪后的标注状态 */
  const bounded = boundStencilAnnotationHistory(validated, clampAnnotationHistoryLimit(options.maxHistory));
  /** 持久化载荷 */
  const payload = { version: STENCIL_ANNOTATION_STORE_VERSION, state: bounded };
  /** 序列化文本 */
  const content = `${JSON.stringify(payload, null, 2)}\n`;
  /** 文本字节数 */
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > maxBytes) {
    throw new StencilAnnotationStorageError(
      'store-too-large',
      `标注存储超过大小上限（${bytes} > ${maxBytes} 字节）`,
    );
  }
  writeFileAtomicallySync(filePath, content);
  return {
    filePath,
    annotations: bounded.annotations.length,
    history: bounded.history.length,
    bytes,
  };
}
