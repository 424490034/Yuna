/**
 * Research 存储共享类型：文件名、模式版本、历史边界、错误与读写结果。
 */

import type { ResearchState } from './researchTypes';

/** 存储文件名 */
export const RESEARCH_STORE_FILE = 'research-state.json';

/** 存储模式版本 */
export const RESEARCH_STORE_VERSION = 1;

/** 默认历史记录上限 */
export const DEFAULT_MAX_HISTORY = 50;

/** 历史记录硬上限 */
export const HARD_MAX_HISTORY = 200;

/** 存储文件读取硬上限（字节） */
export const MAX_STORE_BYTES = 2 * 1024 * 1024;

/** 存储错误码 */
export type ResearchStorageErrorCode = 'invalid-path' | 'invalid-schema';

/** 存储错误 */
export class ResearchStorageError extends Error {
  /** 错误码 */
  readonly code: ResearchStorageErrorCode;

  constructor(code: ResearchStorageErrorCode, message: string) {
    super(message);
    this.name = 'ResearchStorageError';
    this.code = code;
  }
}

/** 存储布局 */
export interface ResearchStorageLayout {
  /** 项目目录（绝对路径） */
  projectDir: string;
  /** 状态文件（绝对路径） */
  filePath: string;
}

/** 存储选项 */
export interface ResearchStorageOptions {
  /** 项目目录 */
  projectDir: string;
  /** 状态文件名（仅允许纯文件名） */
  fileName?: string;
  /** 历史记录上限 */
  maxHistory?: number;
}

/** 读取状态 */
export type ResearchLoadStatus = 'loaded' | 'missing' | 'corrupt' | 'unsupported';

/** 读取结果 */
export interface ResearchLoadResult {
  /** 读取状态 */
  status: ResearchLoadStatus;
  /** 状态快照（缺失或损坏时为默认状态） */
  state: ResearchState;
  /** 状态文件绝对路径 */
  filePath: string;
}

/** 保存结果 */
export interface ResearchSaveResult {
  /** 状态文件绝对路径 */
  filePath: string;
  /** 实际写入的运行记录数 */
  runs: number;
  /** 是否发生历史裁剪 */
  truncated: boolean;
}
