// info 工具策略快照 — F36 审批机制的核心决策点
// info 基于 PermissionMode + ToolPolicyRule[] 决定每个工具的审批方式
// info 解决 needsApproval 双重语义问题：所有 needsApproval 回调统一委托至此

import type {
  PermissionMode,
  ToolAccess,
  ToolPolicyRule,
} from '../../../ai/tools/_shared/approvalTypes';

// info 通配符匹配：支持 'web__*' 匹配 'web__search', 'web__fetch' 等
function matchWildcard(pattern: string, toolName: string): boolean {
  if (!pattern.includes('*')) {
    return pattern === toolName;
  }
  const regexStr = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${regexStr}$`).test(toolName);
}

// info 可读工具名集合（plan 模式下的白名单）
const READ_ONLY_TOOLS = new Set([
  'readFile',
  'listDirectory',
  'checkPathExists',
  'getSystemInfo',
  'getCurrentTime',
  'getSystemSoftware',
  'detectFileType',
  'searchInFiles',
  'searchInFilesRg',
  'searchKnowledge',
  'listKnowledgeItems',
  'readKnowledgeItem',
  'webSearch',
  'webFetch',
  'queryWallpaperList',
  'queryProjectList',
  'ffprobeDuration',
  'ffprobeMediaInfo',
  'ffmpegVersion',
  'pandocVersion',
  'hostStaticResource',
  'checkCliInstalled',
  'readTerminalOutput',
]);

// info 危险工具名集合（acceptEdits 模式下的黑名单）
const DANGEROUS_TOOLS = new Set([
  'deletePath',
  'executeCommand',
  'openCmd',
  'openPowerShell',
]);

// info 工具策略快照类
export class ToolPolicySnapshot {
  // info 策略规则列表
  private rules: ToolPolicyRule[];
  // info 权限模式
  private permissionMode: PermissionMode;

  constructor(rules: ToolPolicyRule[], permissionMode: PermissionMode) {
    this.rules = rules;
    this.permissionMode = permissionMode;
  }

  // info 解析工具的审批方式 — 单一决策入口
  // info 决策优先级：bypassPermissions > 规则匹配 > 权限模式默认策略
  resolve(toolName: string, _input?: Record<string, unknown>): ToolAccess {
    // info bypassPermissions：所有工具自动通过
    if (this.permissionMode === 'bypassPermissions') {
      return { approval: 'auto' };
    }

    // info 按规则列表匹配（后注册的规则优先）
    for (let i = this.rules.length - 1; i >= 0; i--) {
      const rule = this.rules[i];
      if (matchWildcard(rule.toolName, toolName)) {
        return { approval: rule.approval };
      }
    }

    // info plan 模式：只读工具自动通过，写操作需审批
    if (this.permissionMode === 'plan') {
      if (READ_ONLY_TOOLS.has(toolName)) {
        return { approval: 'auto' };
      }
      return { approval: 'prompt' };
    }

    // info acceptEdits 模式：编辑工具自动通过，危险操作需审批
    if (this.permissionMode === 'acceptEdits') {
      if (DANGEROUS_TOOLS.has(toolName)) {
        return { approval: 'prompt' };
      }
      return { approval: 'auto' };
    }

    // info default 模式：未匹配规则则默认需审批
    return { approval: 'prompt' };
  }

  // info 动态更新策略规则（运行时修改审批策略，不重建快照）
  updateRules(newRules: ToolPolicyRule[]): void {
    this.rules = newRules;
  }

  // info 运行时切换权限模式（不重建快照，仅更新 permissionMode 字段）
  // info 对齐参考实现 ClaudeAgentToolPolicySnapshot.setPermissionMode
  // info 用于 Agent 编辑后热应用 permissionMode 变更，无需重建快照或重连会话
  setPermissionMode(permissionMode: PermissionMode): void {
    this.permissionMode = permissionMode;
  }

  // info 运行时综合更新策略（rules 和/或 permissionMode）
  // info 对齐参考实现 ClaudeAgentToolPolicySnapshot.update
  // info 仅更新传入的字段，未传入字段保持原值
  update(params: { rules?: ToolPolicyRule[]; permissionMode?: PermissionMode }): void {
    if (params.rules !== undefined) {
      this.rules = params.rules;
    }
    if (params.permissionMode !== undefined) {
      this.permissionMode = params.permissionMode;
    }
  }

  // info 获取当前权限模式
  getPermissionMode(): PermissionMode {
    return this.permissionMode;
  }

  // info 获取当前策略规则副本（避免外部修改内部数组）
  getRules(): ToolPolicyRule[] {
    return [...this.rules];
  }
}
