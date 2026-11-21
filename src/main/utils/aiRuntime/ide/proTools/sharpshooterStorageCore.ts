/**
 * sharpshooterStorageCore — Sharpshooter 记忆持久化核心
 *
 * 在工作区内原子保存 JSON 记忆库，读取时校验版本与结构；
 * 缺失或损坏回退空状态，路径逃逸与超大文件返回明确错误。
 */

import fs from 'node:fs';

import { writeFileAtomicallySync } from '../../core/atomicFile';
import { parseSharpshooterMemoryState } from './sharpshooterMemoryParseCore';
import { boundSharpshooterMemoryState } from './sharpshooterMemorySchemaCore';
import { createSharpshooterMemoryState } from './sharpshooterMemoryTypes';
import {
  ProToolWorkspacePathError,
  resolveProToolWorkspacePath,
} from './proToolWorkspacePathCore';
import type { SharpshooterMemoryState } from './sharpshooterMemoryTypes';

/** 默认存储文件相对路径 */
export const SHARPSHOOTER_MEMORY_STORE_FILE = '.sharpshooter/memories.json';

/** 存储模式版本 */
export const SHARPSHOOTER_MEMORY_STORE_VERSION = 1;

/** 默认存储文件字节上限 */
export const SHARPSHOOTER_MEMORY_STORE_MAX_BYTES = 2 * 1024 * 1024;

/** 存储字节硬上限 */
const SHARPSHOOTER_MEMORY_STORE_HARD_MAX_BYTES = 8 * 1024 * 1024;

/** 存储字节最小可配置值 */
const SHARPSHOOTER_MEMORY_STORE_MIN_BYTES = 128;

/** 存储错误码 */
export type SharpshooterStorageErrorCode = 'invalid-path' | 'invalid-schema' | 'store-too-large';

/** 存储错误 */
export class SharpshooterStorageError extends Error {
  /** 错误码 */
  readonly code: SharpshooterStorageErrorCode;

  /** 创建存储错误 */
  constructor(code: SharpshooterStorageErrorCode, message: string) {
    super(message);
    this.name = 'SharpshooterStorageError';
    this.code = code;
  }
}

/** 存储选项 */
export interface SharpshooterStorageOptions {
  /** 工作区目录 */
  workspaceDir: string;
  /** 相对工作区的存储文件路径 */
  filePath?: string;
  /** 记忆配额 */
  maxMemories?: number;
  /** 历史上限 */
  maxHistory?: number;
  /** 文件字节上限 */
  maxBytes?: number;
}

/** 读取状态 */
export type SharpshooterLoadStatus = 'loaded' | 'missing' | 'corrupt' | 'unsupported';

/** 读取结果 */
export interface SharpshooterLoadResult {
  /** 读取状态 */
  status: SharpshooterLoadStatus;
  /** 记忆状态，缺失或损坏时为空状态 */
  state: SharpshooterMemoryState;
  /** 存储文件绝对路径 */
  filePath: string;
}

/** 保存结果 */
export interface SharpshooterSaveResult {
  /** 存储文件绝对路径 */
  filePath: string;
  /** 实际写入的记忆数量 */
  memories: number;
  /** 实际写入的历史数量 */
  history: number;
  /** 实际写入字节数 */
  bytes: number;
}

/** 收敛字节上限 */
function clampMaxBytes(value?: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return SHARPSHOOTER_MEMORY_STORE_MAX_BYTES;
  }
  return Math.min(
    SHARPSHOOTER_MEMORY_STORE_HARD_MAX_BYTES,
    Math.max(SHARPSHOOTER_MEMORY_STORE_MIN_BYTES, Math.floor(value)),
  );
}

/** 解析存储文件路径，路径错误统一映射为存储错误 */
export function resolveSharpshooterStoragePath(options: SharpshooterStorageOptions): string {
  try {
    return resolveProToolWorkspacePath({
      workspaceDir: options.workspaceDir,
      filePath: options.filePath ?? SHARPSHOOTER_MEMORY_STORE_FILE,
      label: '记忆存储文件',
    }).filePath;
  } catch (error) {
    if (error instanceof ProToolWorkspacePathError) {
      throw new SharpshooterStorageError('invalid-path', error.message);
    }
    throw error;
  }
}

/** 从磁盘读取记忆状态 */
export function loadSharpshooterMemoryState(options: SharpshooterStorageOptions): SharpshooterLoadResult {
  /** 已解析存储文件路径 */
  const filePath = resolveSharpshooterStoragePath(options);
  /** 生效文件字节上限 */
  const maxBytes = clampMaxBytes(options.maxBytes);
  /** 回退用的空状态 */
  const emptyState = createSharpshooterMemoryState();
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
    if (file.version !== SHARPSHOOTER_MEMORY_STORE_VERSION) {
      return { status: 'unsupported', state: emptyState, filePath };
    }
    /** 校验后的记忆状态 */
    const state = parseSharpshooterMemoryState(file.state);
    if (!state) {
      return { status: 'corrupt', state: emptyState, filePath };
    }
    /** 裁剪后的记忆状态 */
    const bounded = boundSharpshooterMemoryState(state, {
      maxMemories: options.maxMemories,
      maxHistory: options.maxHistory,
    });
    return { status: 'loaded', state: bounded, filePath };
  } catch {
    // info 解析异常按损坏处理
    return { status: 'corrupt', state: emptyState, filePath };
  }
}

/** 原子保存记忆状态 */
export function saveSharpshooterMemoryState(
  options: SharpshooterStorageOptions,
  state: SharpshooterMemoryState,
): SharpshooterSaveResult {
  /** 已解析存储文件路径 */
  const filePath = resolveSharpshooterStoragePath(options);
  /** 生效文件字节上限 */
  const maxBytes = clampMaxBytes(options.maxBytes);
  /** 校验后的记忆状态 */
  const validated = parseSharpshooterMemoryState(state);
  if (!validated) {
    throw new SharpshooterStorageError('invalid-schema', '记忆状态结构非法');
  }
  /** 裁剪后的记忆状态 */
  const bounded = boundSharpshooterMemoryState(validated, {
    maxMemories: options.maxMemories,
    maxHistory: options.maxHistory,
  });
  /** 持久化载荷 */
  const payload = { version: SHARPSHOOTER_MEMORY_STORE_VERSION, state: bounded };
  /** 序列化文本 */
  const content = `${JSON.stringify(payload, null, 2)}\n`;
  /** 文本字节数 */
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > maxBytes) {
    throw new SharpshooterStorageError(
      'store-too-large',
      `记忆存储超过大小上限（${bytes} > ${maxBytes} 字节）`,
    );
  }
  writeFileAtomicallySync(filePath, content);
  return {
    filePath,
    memories: bounded.memories.length,
    history: bounded.history.length,
    bytes,
  };
}
