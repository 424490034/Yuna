/**
 * ompPromptSyncCore — omp 工具提示词目录同步纯核心（洋葱圈 Core 层，无 IO）。
 *
 * omp 文件套件（read/write/edit/grep/glob/ast_grep）的模型 facing 提示词已随
 * omp-tool-catalog.json 搬入本仓库（与 LLM wire 同源）。本模块把目录条目
 * 转换为提示词目录动态条目（key: tool.omp<Name>），供设置页提示词面板
 * 展示/覆盖编辑；omp 上游升级时重新 dump catalog 后一键同步即可刷新。
 */

import type { BuiltinPromptDef } from '../../../aiRuntime/ide/prompts/builtinPromptCatalog';

/** omp 工具提示词目录条目（与 ompToolCatalog 同形状的最小使用面） */
export interface OmpCatalogEntryLike {
  name: string;
  description: string;
}

/** 同步的 omp 工具与提示词 key 映射（顺序即面板展示顺序） */
export const OMP_PROMPT_SYNC_TOOLS = [
  { tool: 'read', key: 'tool.ompRead', title: 'omp read 工具提示词' },
  { tool: 'write', key: 'tool.ompWrite', title: 'omp write 工具提示词' },
  { tool: 'edit', key: 'tool.ompEdit', title: 'omp edit 工具提示词' },
  { tool: 'grep', key: 'tool.ompGrep', title: 'omp grep 工具提示词' },
  { tool: 'glob', key: 'tool.ompGlob', title: 'omp glob 工具提示词' },
  { tool: 'ast_grep', key: 'tool.ompAstGrep', title: 'omp ast_grep 工具提示词' },
  { tool: 'bash', key: 'tool.ompBash', title: 'omp bash 工具提示词' },
] as const;

/** omp 工具提示词条目 version（catalog 刷新语义变化时递增） */
export const OMP_PROMPT_SYNC_VERSION = 1;

/**
 * omp catalog → 提示词目录动态条目。
 * 缺失条目跳过（返回列表短于映射表）；description 为空的条目同样跳过。
 */
export function buildOmpPromptDefs(
  entries: Record<string, OmpCatalogEntryLike | undefined>,
): BuiltinPromptDef[] {
  const defs: BuiltinPromptDef[] = [];
  for (const mapping of OMP_PROMPT_SYNC_TOOLS) {
    const entry = entries[mapping.tool];
    if (!entry || typeof entry.description !== 'string' || !entry.description.trim()) {
      continue;
    }
    defs.push({
      key: mapping.key,
      title: mapping.title,
      category: 'tool',
      version: OMP_PROMPT_SYNC_VERSION,
      description: `omp ${mapping.tool} 工具 description（omp-tool-catalog 同源，可覆盖编辑）`,
      readonly: false,
      defaultText: entry.description,
    });
  }
  return defs;
}
