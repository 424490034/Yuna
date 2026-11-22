/**
 * Research 存储门面：项目目录内原子 JSON 持久化与安全读取。
 * 缺失或损坏一律回退默认状态，不抛出到业务流程。
 */

import fs from 'node:fs';

import { writeFileAtomicallySync } from '../../core/atomicFile';
import { createResearchState } from './researchStateCore';
import { resolveResearchStorageLayout } from './researchStoragePathCore';
import { boundRuns, clampHistory, parseResearchState } from './researchStorageSchemaCore';
import {
  MAX_STORE_BYTES,
  RESEARCH_STORE_VERSION,
  ResearchStorageError,
  type ResearchLoadResult,
  type ResearchSaveResult,
  type ResearchStorageOptions,
} from './researchStorageTypes';
import type { ResearchState } from './researchTypes';

export {
  DEFAULT_MAX_HISTORY,
  HARD_MAX_HISTORY,
  RESEARCH_STORE_FILE,
  RESEARCH_STORE_VERSION,
  ResearchStorageError,
} from './researchStorageTypes';
export type {
  ResearchLoadResult,
  ResearchLoadStatus,
  ResearchSaveResult,
  ResearchStorageErrorCode,
  ResearchStorageLayout,
  ResearchStorageOptions,
} from './researchStorageTypes';
export { resolveResearchStorageLayout } from './researchStoragePathCore';

/**
 * 读取研究状态。
 * @param options 存储选项
 * @returns 读取结果
 */
export function loadResearchState(options: ResearchStorageOptions): ResearchLoadResult {
  /** 存储布局 */
  const layout = resolveResearchStorageLayout(options);
  /** 历史上限 */
  const maxHistory = clampHistory(options.maxHistory);
  if (!fs.existsSync(layout.filePath) || !fs.statSync(layout.filePath).isFile()) {
    return { status: 'missing', state: createResearchState(), filePath: layout.filePath };
  }
  try {
    // info 超大文件按损坏处理，避免无界读取
    if (fs.statSync(layout.filePath).size > MAX_STORE_BYTES) {
      return { status: 'corrupt', state: createResearchState(), filePath: layout.filePath };
    }
    /** 去 BOM 后的原始文本 */
    const text = fs.readFileSync(layout.filePath, 'utf8').replace(/^\uFEFF/, '');
    /** 解析后的存储对象 */
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { status: 'corrupt', state: createResearchState(), filePath: layout.filePath };
    }
    /** 存储对象字段 */
    const file = parsed as Record<string, unknown>;
    if (typeof file.version !== 'number' || !Number.isFinite(file.version)) {
      return { status: 'corrupt', state: createResearchState(), filePath: layout.filePath };
    }
    if (file.version !== RESEARCH_STORE_VERSION) {
      return { status: 'unsupported', state: createResearchState(), filePath: layout.filePath };
    }
    /** 校验后的状态 */
    const state = parseResearchState(file.state);
    if (!state) {
      return { status: 'corrupt', state: createResearchState(), filePath: layout.filePath };
    }
    /** 裁剪后的状态 */
    const bounded = boundRuns(state, maxHistory);
    return { status: 'loaded', state: bounded.state, filePath: layout.filePath };
  } catch {
    // info 解析异常按损坏处理
    return { status: 'corrupt', state: createResearchState(), filePath: layout.filePath };
  }
}

/**
 * 原子保存研究状态。
 * @param options 存储选项
 * @param state 待保存状态
 * @returns 保存结果
 */
export function saveResearchState(options: ResearchStorageOptions, state: ResearchState): ResearchSaveResult {
  /** 存储布局 */
  const layout = resolveResearchStorageLayout(options);
  /** 历史上限 */
  const maxHistory = clampHistory(options.maxHistory);
  /** 校验后的状态 */
  const validated = parseResearchState(state);
  if (!validated) {
    throw new ResearchStorageError('invalid-schema', '研究状态模式非法');
  }
  /** 裁剪后的状态 */
  const bounded = boundRuns(validated, maxHistory);
  /** 持久化载荷 */
  const payload = { version: RESEARCH_STORE_VERSION, state: bounded.state };
  writeFileAtomicallySync(layout.filePath, `${JSON.stringify(payload, null, 2)}\n`);
  return { filePath: layout.filePath, runs: bounded.state.runs.length, truncated: bounded.truncated };
}
