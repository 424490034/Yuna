// info Claude Code 运行时工具禁用条件
// info 基于会话上下文（工作目录、git 仓库等）计算工具的运行时启用谓词
// info 禁用集合由静态声明和运行时谓词共同派生，包含依赖传递性闭包

import type { ClaudeToolDescriptorDef } from './toolRegistry'
import { CLAUDE_TOOL_DEFS } from './toolRegistry'

// info 工具运行时上下文接口
export interface ClaudeToolContext {
  // info 会话工作目录
  cwd: string
  // info 是否存在 git 仓库
  hasGitRepository?: boolean
  // info 是否启用 worktree 模式
  isEnabledWorktreeMode?: boolean
}

// info 工具启用条件谓词表
// info 仅包含有运行时门控的工具，其余工具无门控
export const TOOL_ENABLE_PREDICATES: Record<string, (ctx: ClaudeToolContext) => boolean> = {
  // info Agent 工具始终启用
  Agent: () => true,

  // info Task 工具始终启用
  Task: () => true,

  // info TaskCreate 工具始终启用
  TaskCreate: () => true,

  // info TaskGet 工具始终启用
  TaskGet: () => true,

  // info TaskUpdate 工具始终启用
  TaskUpdate: () => true,

  // info TaskList 工具始终启用
  TaskList: () => true,
}

// info 解析禁用工具列表
// info 综合考虑 exposure、依赖传递性闭包和运行时启用谓词
export function resolveDisallowedTools(
  context: ClaudeToolContext,
  toolDefs?: ClaudeToolDescriptorDef[],
): string[] {
  // info 未提供工具定义时使用内置注册表
  const defs = toolDefs ?? CLAUDE_TOOL_DEFS
  const blocked = new Set<string>()

  // info 第一轮：检查 exposure 和运行时谓词
  for (const def of defs) {
    // info exposure 为 disabled 的工具直接加入禁用列表
    if (def.exposure === 'disabled') {
      blocked.add(def.name)
      continue
    }

    // info 检查运行时启用谓词
    const predicate = TOOL_ENABLE_PREDICATES[def.name]
    if (predicate && !predicate(context)) {
      blocked.add(def.name)
    }
  }

  // info 第二轮：依赖传递性闭包（迭代到 fixpoint）
  // info 任一依赖被禁用则当前工具也被禁用，循环直到无变化
  let changed = true
  while (changed) {
    changed = false
    for (const def of defs) {
      // info 已禁用的工具跳过
      if (blocked.has(def.name)) {
        continue
      }

      // info 检查依赖项是否被禁用
      if (def.dependsOn && def.dependsOn.some((dep) => blocked.has(dep))) {
        blocked.add(def.name)
        changed = true
      }
    }
  }

  // info 返回去重后的禁用工具名数组
  return [...blocked]
}
