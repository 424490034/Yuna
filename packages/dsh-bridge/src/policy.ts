/**
 * dsh 运行时的纯函数、数据驱动工具调用策略。
 * 零依赖设计：运行于 dsh 子进程内部。
 */
import { lstat, realpath } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import type { BridgePolicy } from './protocol'

// 工具调用决策结果类型
export type ToolDecision = { kind: 'allow' } | { kind: 'deny'; reason: string } | { kind: 'ask'; reason?: string }

/**
 * 在宿主推送的策略下决策一次工具调用。
 * 管道顺序：disabled → 拒绝；plan 模式 → 闭合白名单（dsh plan 模式自身
 * 不做任何强制，此分支即只读保证）；需审批 → ask，bypassPermissions 除外 —
 * 用户显式退出逐次审批将解除普通条目，而不可绕过的委派仍需询问；
 * 第一方自动放行 → allow；bypass → allow；受限 read/edit 快速通道；其余 ask。
 */
export async function decideToolCall(policy: BridgePolicy, toolName: string, args: unknown): Promise<ToolDecision> {
  // 禁用工具直接拒绝
  if (policy.disabledTools.includes(toolName)) {
    return { kind: 'deny', reason: `Tool "${toolName}" is disabled for this agent.` }
  }
  // plan 模式：闭合白名单 + 受限读取
  if (policy.permissionMode === 'plan') {
    if (policy.planSafeTools.includes(toolName)) return { kind: 'allow' }
    if (policy.readTools.includes(toolName)) {
      return (await isToolPathInsideAllowedRoots(args, policy.allowedRoots, false))
        ? { kind: 'allow' }
        : {
            kind: 'deny',
            reason: `Plan mode allows reads only inside the workspace; "${toolName}" targeted a path outside it.`
          }
    }
    return {
      kind: 'deny',
      reason: `Plan mode is read-only: "${toolName}" is unavailable until the plan is approved.`
    }
  }
  // 需审批工具：非 bypass 或不可绕过时询问
  if (
    policy.approvalRequiredTools.includes(toolName) &&
    (policy.permissionMode !== 'bypassPermissions' || policy.nonBypassableApprovalTools.includes(toolName))
  ) {
    return { kind: 'ask' }
  }
  // 第一方自动放行工具
  if (policy.autoApprovedTools.includes(toolName)) return { kind: 'allow' }
  // bypass 模式全放行
  if (policy.permissionMode === 'bypassPermissions') return { kind: 'allow' }
  // 只读工具：根目录内放行，否则询问
  if (policy.readTools.includes(toolName)) {
    return (await isToolPathInsideAllowedRoots(args, policy.allowedRoots, false)) ? { kind: 'allow' } : { kind: 'ask' }
  }
  // acceptEdits 模式下的编辑工具：根目录内放行，否则询问
  if (policy.permissionMode === 'acceptEdits' && policy.editTools.includes(toolName)) {
    return (await isToolPathInsideAllowedRoots(args, policy.allowedRoots, true)) ? { kind: 'allow' } : { kind: 'ask' }
  }
  // 其余一律询问
  return { kind: 'ask' }
}

/**
 * 决策一次由委派 subagent 发起的工具调用。策略与根相同，但
 * `ask` 降级为显式 deny：dsh 将委派审批策略固定为 `never`，
 * 交互式询问永远到不了真人，静默失败会让模型在死路上重试。
 */
export async function decideDelegatedToolCall(
  policy: BridgePolicy,
  toolName: string,
  args: unknown
): Promise<ToolDecision> {
  const decision = await decideToolCall(policy, toolName, args)
  if (decision.kind !== 'ask') return decision
  return {
    kind: 'deny',
    reason:
      `Tool "${toolName}" needs interactive approval, which a delegated subagent cannot request. ` +
      'Report this back so the coordinating agent (or the user) can run it instead.'
  }
}

/** 解析前将 Unicode 空白折叠为普通空格。 */
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g

/**
 * 自动放行快速通道的保守包含检查。任何歧义
 * （非字符串路径、`file://` URL、解析失败）均按"外部"处理，从而触发审批。
 * 根与已存在目标先规范化（realpath）再比较，防止符号链接让外部目标伪装为内部；
 * 对新建编辑/写入目标，规范化最近的已存在父目录并拼回缺失后缀。
 * 相对路径以 `allowedRoots[0]`（协议约定的会话工作区）为基准解析。
 */
export async function isToolPathInsideAllowedRoots(
  args: unknown,
  allowedRoots: string[],
  allowMissingTarget: boolean
): Promise<boolean> {
  // 无根目录则一律视为外部
  if (allowedRoots.length === 0) return false
  const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
  // dsh fs 工具以 `file_path` 命名目标；搜索类工具使用 `path`
  const raw = record.file_path ?? record.path
  if (raw !== undefined && raw !== null && typeof raw !== 'string') return false

  // 缺失/空路径默认为 "." → 工作区根目录，属于内部
  const resolved = resolveToolPath((raw as string | undefined) || '.', allowedRoots[0])
  if (resolved === undefined) return false

  // 规范化工具目标路径
  const canonicalTarget = await canonicalizeToolTarget(resolved, allowMissingTarget)
  if (canonicalTarget === undefined) return false

  // 逐个根目录做包含判断
  for (const root of allowedRoots) {
    const canonicalRoot = await canonicalizeExistingPath(root)
    if (canonicalRoot === undefined) continue
    const rel = path.relative(canonicalRoot, canonicalTarget)
    if (rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))) return true
  }
  return false
}

/** 将原始工具路径解析为绝对路径；undefined 表示歧义输入（如 `file://`）。 */
export function resolveToolPath(raw: string, workspacePath: string): string | undefined {
  let p = raw.replace(UNICODE_SPACES, ' ')
  if (p.startsWith('@')) p = p.slice(1)
  if (p === '~') p = os.homedir()
  else if (p.startsWith('~/') || (process.platform === 'win32' && p.startsWith('~\\'))) {
    p = path.join(os.homedir(), p.slice(2))
  } else if (p.startsWith('file://')) {
    return undefined
  }
  return path.isAbsolute(p) ? path.resolve(p) : path.resolve(workspacePath, p)
}

// 规范化已存在路径；失败返回 undefined
async function canonicalizeExistingPath(target: string): Promise<string | undefined> {
  try {
    return await realpath(target)
  } catch {
    return undefined
  }
}

// 规范化工具目标；允许缺失时沿父目录向上找到最近的存在锚点
async function canonicalizeToolTarget(target: string, allowMissing: boolean): Promise<string | undefined> {
  try {
    return await realpath(target)
  } catch (error) {
    if (!allowMissing || (error as NodeJS.ErrnoException).code !== 'ENOENT') return undefined
    // 悬空符号链接存在但无法规范化；视为歧义而非新文件
    try {
      await lstat(target)
      return undefined
    } catch (statError) {
      if ((statError as NodeJS.ErrnoException).code !== 'ENOENT') return undefined
    }
  }

  let parent = path.dirname(target)
  // 逐级向上寻找可规范化的祖先目录
  for (;;) {
    try {
      const canonicalParent = await realpath(parent)
      return path.resolve(canonicalParent, path.relative(parent, target))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return undefined
      try {
        await lstat(parent)
        return undefined
      } catch (statError) {
        if ((statError as NodeJS.ErrnoException).code !== 'ENOENT') return undefined
      }
      const next = path.dirname(parent)
      if (next === parent) return undefined
      parent = next
    }
  }
}

// 独立成词的 `-g` / `--global` 标志（非包名子串）
const GLOBAL_FLAG = /(?:^|\s)(?:-g|--global)(?:\s|$)/

// 全局安装检测规则表
const GLOBAL_INSTALL_RULES: Array<{ test: (seg: string) => boolean; reason: string }> = [
  {
    test: (s) => /\b(?:npm|pnpm|yarn|bun)\b/.test(s) && /\b(?:install|i|add)\b/.test(s) && GLOBAL_FLAG.test(s),
    reason: 'global JS package install (-g/--global)'
  },
  {
    test: (s) => /\byarn\s+global\s+add\b/.test(s),
    reason: 'yarn global add'
  },
  {
    test: (s) => /\buv\s+tool\s+install\b/.test(s),
    reason: 'uv tool install (persistent global tool — use `uvx` for one-off runs)'
  },
  {
    test: (s) => /\bpipx\s+install\b/.test(s),
    reason: 'pipx install (global)'
  },
  {
    test: (s) => /\bpip3?\s+install\b/.test(s) && /(?:^|\s)(?:--user|--system|--break-system-packages)(?:\s|$)/.test(s),
    reason: 'global pip install (--user/--system/--break-system-packages)'
  },
  {
    test: (s) => /\buv\s+pip\s+install\b/.test(s) && /(?:^|\s)--system(?:\s|$)/.test(s),
    reason: 'uv pip install --system'
  },
  {
    // 全局 CLI 管理器直改隔离状态属敏感操作
    test: (s) =>
      /\bmise\s+(?:(?:use|install|uninstall|remove|rm|prune|upgrade|update|reshim|trust|untrust)\b|plugins?\s+(?:install|uninstall|update)\b|settings?\s+(?:set|unset)\b)/.test(
        s
      ),
    reason: 'direct mise mutation (use cli_search / cli_install)'
  },
  {
    test: (s) => /\bcargo\s+install\b/.test(s),
    reason: 'cargo install (persistent user tool)'
  },
  {
    test: (s) => /\bgo\s+install\b/.test(s),
    reason: 'go install (persistent user tool)'
  },
  {
    test: (s) => /\bgem\s+install\b/.test(s),
    reason: 'gem install (persistent user tool)'
  },
  {
    test: (s) => /\b(?:brew|apt(?:-get)?|dnf|yum)\s+install\b/.test(s),
    reason: 'system package-manager install'
  },
  {
    test: (s) => /\bdotnet\s+tool\s+install\b/.test(s) && GLOBAL_FLAG.test(s),
    reason: 'dotnet tool install --global'
  }
]

/**
 * 当 `command` 会安装到全局/共享位置（跨 agent 会话泄漏）时返回简短人类可读原因，
 * 安全时返回 `null`。
 */
export function detectGlobalInstall(command: string): string | null {
  // 逐段独立检测链式命令，避免某段中的标志被误归于另一段中的包管理器关键字
  const segments = command.split(/&&|\|\||[;\n|]/)
  for (const rawSegment of segments) {
    const segment = rawSegment.trim()
    if (!segment) continue
    for (const rule of GLOBAL_INSTALL_RULES) {
      if (rule.test(segment)) return rule.reason
    }
  }
  return null
}
