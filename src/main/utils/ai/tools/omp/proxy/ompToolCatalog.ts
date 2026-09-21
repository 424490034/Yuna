// info omp 工具目录类型化加载：dump 脚本产物（name/description/wire JSON Schema 与 LLM wire 同源）
// info 重新生成：bun build/omp-poc/dump-tools.ts → 拷贝 generated/omp-tool-catalog.json 到本目录

import catalog from './omp-tool-catalog.json';

import type { OmpToolName } from '../protocol';

/** omp 工具目录条目（dump 脚本产物形态） */
export interface OmpToolCatalogEntry {
  /** omp 上游工具名（与白名单一致） */
  name: string;
  /** omp 上游描述（edit 为 full 密度变体；Phase 2 经 describe 帧按模型刷新） */
  description: string;
  /** omp 上游参数 wire JSON Schema（ArkType 经 toolWireSchema 转换） */
  parameters: Record<string, unknown>;
}

/** 全量目录（dump 产物按 omp 工具名索引） */
const entries = catalog as Record<string, OmpToolCatalogEntry>;

/** 取指定工具的 omp 上游目录条目；缺失时 fail-loud（catalog 与协议白名单必须同步） */
export function getOmpToolCatalogEntry(tool: OmpToolName): OmpToolCatalogEntry {
  const entry = entries[tool];
  if (!entry) {
    throw new Error(`omp 工具目录缺失条目: ${tool}`);
  }
  return entry;
}
