// info 应用延迟曝光策略 — per-request 注入 meta-tools
// info 将 ToolSet 分为内联工具和延迟工具：
// info   - 非延迟条目内联，与之前一致
// info   - 至少一个条目延迟时注入 tool_search + tool_inspect + tool_invoke 三件套
// info     使延迟集仍可被发现 / 查看 / 调用
// info 返回延迟条目清单供调用方（系统提示词组装、可观测性）内省
// info 对齐 cherry-studio exposition/applyDeferExposition.ts

import type { ToolSet } from 'ai';

import { createMetaTools } from '../meta';
import type { ToolRegistry } from '../ToolRegistry';
import type { ToolEntry } from '../types';
import { shouldDefer } from './shouldDefer';

// info 延迟曝光应用结果
export interface ApplyDeferExpositionResult {
  // info 重建后的 ToolSet（内联工具 + meta-tools，延迟工具已移除）
  tools: ToolSet | undefined;
  // info 被延迟的工具条目（供系统提示词组装 namespace 清单）
  deferredEntries: ToolEntry[];
}

// info 应用延迟曝光：决策哪些条目延迟，重建 ToolSet 并注入 meta-tools
// info @param entries 当前请求的活跃工具条目（含 tool 实例）
// info @param registry 进程级工具注册表（meta-tools 通过名称解析延迟工具）
// info @param contextWindow 模型上下文窗口大小（用于 auto 延迟决策）
export function applyDeferExposition(
  entries: ToolEntry[],
  registry: ToolRegistry,
  contextWindow?: number,
): ApplyDeferExpositionResult {
  if (entries.length === 0) {
    return { tools: undefined, deferredEntries: [] };
  }

  // info shouldDefer 仅评估 auto 候选；always 候选直接延迟
  const autoCandidates = entries.filter((e) => e.defer === 'auto');
  const deferredNames = shouldDefer({
    autoCandidates,
    contextWindow,
  });

  // info always 策略的工具无条件延迟
  for (const entry of entries) {
    if (entry.defer === 'always') {
      deferredNames.add(entry.name);
    }
  }

  // info 无延迟工具 → 原样返回全部工具，不注入 meta-tools
  if (deferredNames.size === 0) {
    const tools: Record<string, unknown> = {};
    for (const entry of entries) {
      tools[entry.name] = entry.tool;
    }
    return { tools: tools as ToolSet, deferredEntries: [] };
  }

  // info per-request 作用域：本请求暴露的全部工具名（内联 ∪ 延迟）
  // info tool_invoke / tool_inspect 访问进程级 registry，若无此作用域可越权调用 applies() 排除的工具
  // info 在 meta-tools 加入前捕获，避免它们调自己
  const allowedNames = new Set(entries.map((e) => e.name));

  // info per-request 共享签名查看账本：
  // info tool_inspect（成功）和 verbose tool_search（schema 序列化成功）记入
  // info tool_invoke Guard A 读取它。账本在一个 streamText loop 的每步间持久，per request 重置
  // info 模型每请求确认一次 schema，不是每 turn
  const inspectedNames = new Set<string>();

  // info 构建内联工具集（非延迟条目）
  const inlineTools: Record<string, unknown> = {};
  const deferredEntries: ToolEntry[] = [];
  for (const entry of entries) {
    if (deferredNames.has(entry.name)) {
      deferredEntries.push(entry);
    } else {
      inlineTools[entry.name] = entry.tool;
    }
  }

  // info 注入 meta-tools 三件套（per-request 闭包捕获 allowedNames / inspectedNames）
  const metaTools = createMetaTools(registry, allowedNames, inspectedNames, deferredNames);
  Object.assign(inlineTools, metaTools);

  return {
    tools: inlineTools as ToolSet,
    deferredEntries,
  };
}
