// info IDE 工具目录类型化加载：dump 脚本产物（name/description/wire JSON Schema 与 LLM wire 同口径）
// info 重新生成：bun build/ide-tool-poc/dump-tools.ts → 拷贝 generated/ide-tool-catalog.json 到本目录

import catalog from './ide-tool-catalog.json';

import type { IdeToolName } from '../protocol';

/** IDE 工具目录条目（dump 脚本产物形态） */
export interface IdeToolCatalogEntry {
  /** IDE 上游工具名（与白名单一致） */
  name: string;
  /** IDE 上游描述（edit 为 full 密度变体；Phase 2 经 describe 帧按模型刷新） */
  description: string;
  /** IDE 上游参数 wire JSON Schema（ArkType 经 toolWireSchema 转换） */
  parameters: Record<string, unknown>;
}

/** 全量目录（dump 产物按 IDE 工具名索引） */
const entries = catalog as Record<string, IdeToolCatalogEntry>;

/** 取指定工具的 IDE 上游目录条目；缺失时 fail-loud（catalog 与协议白名单必须同步） */
export function getIdeToolCatalogEntry(tool: IdeToolName): IdeToolCatalogEntry {
  const entry = entries[tool];
  if (!entry) {
    throw new Error(`IDE 工具目录缺失条目: ${tool}`);
  }
  return entry;
}
