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
  const regexStr = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${regexStr}$`).test(toolName);
}

// info 写入/危险工具名集合（黑名单）— 只有这些工具需要审批，其余（含未知工具）自动放行
// info 覆盖：命令执行/终端/安装、文件写入/删除/移动、编辑补丁、媒体格式转换（产出文件）、
// info 设置/知识库/记忆变更、图像/语音生成、报告产出等一切存在写入副作用的工具
const WRITE_TOOLS = new Set([
  // info 命令执行 / 终端 / 软件安装
  'executeCommand',
  'openCmd',
  'openPowerShell',
  'openProjectTerminal',
  'installCli',
  'pandocEnsureInstalled',
  'runFfCommand',
  // info Claude Code SDK 工具名（终端 Agent 路径）
  'Bash',
  'Write',
  'Edit',
  'MultiEdit',
  'NotebookEdit',
  // info 文件写入 / 删除 / 移动 / 下载
  'writeFile',
  'appendFile',
  'createDirectories',
  'deletePath',
  'movePath',
  'copyPath',
  'downloadFile',
  // info 编辑 / 补丁
  'openclawApplyPatch',
  'openclawEdit',
  // info 媒体格式转换（产出新文件）
  'imageFormatTool',
  'imageCompressTool',
  'videoToGif',
  'trimVideo',
  'transcodeVideo',
  'replaceVideoAudio',
  'mergeSubtitleTool',
  'mergeAudiosWithTimeline',
  'imagesToVideo',
  'getVideoCover',
  'extractAudioFromVideo',
  'concatVideos',
  'pandocConvertFile',
  'pandocMarkdownToPdfChromium',
  'pandocMarkdownToDocx',
  'pandocMarkdownToEpub',
  'pandocEpubToText',
  'pandocDocxToMarkdown',
  'pandocUrlToMarkdown',
  // info 设置 / 知识库 / 记忆变更
  'switchWallpaper',
  'batch_add_wallpapers',
  'edit_wallpaper_setting',
  'updateKnowledgeFile',
  'manageKnowledgeItem',
  'memory__save',
  'memory__delete',
  'kb__manage',
  // info 生成类（产出文件）
  'openclawImage',
  'openclawTts',
  'generate_image',
  // info 其他写入副作用
  'browserDownloadCaptured',
  'generateDailyReport',
  // info 桌面输入注入：默认逐次审批，独立审批键为 computer.control
  // info desktopControl 仅为历史持久化规则兼容保留，线上工具名为 computer
  'desktopControl',
  'computer',
  // info 插件管理：dsh plugin_manager 变更动作（安装/卸载/启停/豁免）默认逐次审批
  'plugin_manager',
]);

/** 工具名 → 独立审批键（规则匹配时两个键都参与，任一命中即生效） */
const APPROVAL_KEY_ALIASES: Readonly<Record<string, string>> = {
  desktopControl: 'computer.control',
  computer: 'computer.control',
};

/** 按规则表从后往前匹配工具名，未命中返回 null */
function resolveRuleFromList(
  rules: readonly ToolPolicyRule[],
  toolName: string,
): ToolAccess | null {
  for (let index = rules.length - 1; index >= 0; index -= 1) {
    const rule = rules[index];
    if (rule && matchWildcard(rule.toolName, toolName)) {
      return { approval: rule.approval };
    }
  }
  return null;
}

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

    // info 独立审批键优先：computer.control 规则可控制桌面输入工具
    const alias = APPROVAL_KEY_ALIASES[toolName];
    const aliasAccess = alias ? resolveRuleFromList(this.rules, alias) : null;
    if (aliasAccess) {
      return aliasAccess;
    }

    // info 按规则列表匹配（后注册的规则优先）
    const directAccess = resolveRuleFromList(this.rules, toolName);
    if (directAccess) {
      return directAccess;
    }

    // info 写入黑名单判定：仅写入/危险工具需审批，其余（含未知工具）自动放行
    // info plan / acceptEdits / default 统一采用该策略，模式差异仅保留在 bypassPermissions 与规则匹配
    if (WRITE_TOOLS.has(toolName)) {
      return { approval: 'prompt' };
    }
    return { approval: 'auto' };
  }

  // info 动态更新策略规则（运行时修改审批策略，不重建快照）
  updateRules(newRules: ToolPolicyRule[]): void {
    this.rules = newRules;
  }

  // info 运行时切换权限模式（不重建快照，仅更新 permissionMode 字段）
  // info 用于 Agent 编辑后热应用 permissionMode 变更，无需重建快照或重连会话
  setPermissionMode(permissionMode: PermissionMode): void {
    this.permissionMode = permissionMode;
  }

  // info 运行时综合更新策略（rules 和/或 permissionMode）
  // info 仅更新传入的字段，未传入字段保持原值
  update(params: {
    rules?: ToolPolicyRule[];
    permissionMode?: PermissionMode;
  }): void {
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
