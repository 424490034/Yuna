/**
 * idePromptSyncCore — IDE 工具提示词目录同步纯核心（洋葱圈 Core 层，无 IO）。
 *
 * IDE 文件套件（read/write/edit/grep/glob/ast_grep）的模型 facing 提示词已随
 * ide-tool-catalog.json 搬入本仓库（与 LLM wire 同口径）。本模块把目录条目
 * 转换为提示词目录动态条目（key: tool.ide<Name>），供设置页提示词面板
 * 展示/覆盖编辑；IDE 工具目录升级时重新 dump catalog 后一键同步即可刷新。
 */

import type { BuiltinPromptDef } from '../../../aiRuntime/ide/prompts/builtinPromptCatalog';

/** IDE 工具提示词目录条目（与 ideToolCatalog 同形状的最小使用面） */
export interface IdeCatalogEntryLike {
  name: string;
  description: string;
}

/** 同步的 IDE 工具与提示词 key 映射（顺序即面板展示顺序） */
export const IDE_PROMPT_SYNC_TOOLS = [
  { tool: 'read', key: 'tool.ideRead', title: 'IDE read 工具提示词' },
  { tool: 'write', key: 'tool.ideWrite', title: 'IDE write 工具提示词' },
  { tool: 'edit', key: 'tool.ideEdit', title: 'IDE edit 工具提示词' },
  { tool: 'grep', key: 'tool.ideGrep', title: 'IDE grep 工具提示词' },
  { tool: 'glob', key: 'tool.ideGlob', title: 'IDE glob 工具提示词' },
  { tool: 'ast_grep', key: 'tool.ideAstGrep', title: 'IDE ast_grep 工具提示词' },
  { tool: 'bash', key: 'tool.ideBash', title: 'IDE bash 工具提示词' },
  { tool: 'think', key: 'tool.ideThink', title: 'IDE think 工具提示词' },
  { tool: 'debug', key: 'tool.ideDebug', title: 'IDE debug 工具提示词' },
] as const;

/** IDE 工具提示词条目 version（catalog 刷新语义变化时递增） */
export const IDE_PROMPT_SYNC_VERSION = 2;

/**
 * IDE catalog → 提示词目录动态条目。
 * 缺失条目跳过（返回列表短于映射表）；description 为空的条目同样跳过。
 */
export function buildIdePromptDefs(
  entries: Record<string, IdeCatalogEntryLike | undefined>,
): BuiltinPromptDef[] {
  const defs: BuiltinPromptDef[] = [];
  for (const mapping of IDE_PROMPT_SYNC_TOOLS) {
    const entry = entries[mapping.tool];
    if (!entry || typeof entry.description !== 'string' || !entry.description.trim()) {
      continue;
    }
    defs.push({
      key: mapping.key,
      title: mapping.title,
      category: 'tool',
      version: IDE_PROMPT_SYNC_VERSION,
      description: `IDE ${mapping.tool} 工具 description（ide-tool-catalog 同源，可覆盖编辑）`,
      readonly: false,
      defaultText: entry.description,
    });
  }
  return defs;
}
