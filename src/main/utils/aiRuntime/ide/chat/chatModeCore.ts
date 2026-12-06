/**
 * yuna 会话模式纯核心：模式解析、模式提示词块、模式采样温度。
 * 与渲染层 ComposerPlusMenu.ComposerMode（agent/plan/team/debug/ask）一致；
 * team 轮次由团队编排器独立派发，本核心仅提供其采样温度。
 */

/** 会话模式类型（与渲染层 ComposerMode 一致） */
export type IdeComposerMode = 'agent' | 'plan' | 'team' | 'debug' | 'ask';

/** 解析渲染层透传的会话模式（大小写不敏感；非法值回退 agent） */
export function parseIdeComposerMode(raw: unknown): IdeComposerMode {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : raw;
  return value === 'plan' || value === 'team' || value === 'debug' || value === 'ask'
    ? (value as IdeComposerMode)
    : 'agent';
}

/**
 * 非全量模式（plan/ask/debug）剥离的写类工具清单（仅 agent/team 挂全量工具池）：
 * 写文件/编辑/清单/命令/终端/子任务族/playwright 与外置浏览器 browser
 * （均含 evaluate 任意 JS 等同写能力）/电脑操作 computer（作用于真实桌面）/流程边界标记
 */
export const IDE_READONLY_MODE_STRIP_TOOLS = [
  // info IDE 原生代理工具名（ideToolProxies：read/write/edit/bash）
  'write',
  'edit',
  'ast_edit',
  'resolve',
  'reject',
  'bash',
  // info 旧版工具名（兼容历史工具池残留）
  'write_file',
  'edit_file',
  // info 文件生命周期工具：删除/移动/复制/建目录（写类，只读模式一并剥离）
  'delete_path',
  'move_path',
  'copy_path',
  'create_directory',
  'TodoWrite',
  'run_command',
  'terminal',
  'TaskCreate',
  'TaskList',
  'TaskGet',
  'TaskOutput',
  'TaskStop',
  'wait_agent',
  'resume_agent',
  'close_agent',
  'playwright',
  // info 外置浏览器同样提供 run 与 call 链中的 evaluate（任意 JS 等同写能力），只读模式一并剥离
  'browser',
  // info 内置浏览器引擎两工具：control 可导航/点击/输入（副作用），capture 可武装/停止抓包；
  // info 只读模式（plan/ask/debug）一并剥离，防绕过只读承诺
  'browser_control',
  'browserCapture',
  // info 电脑操作会作用于真实桌面：只读模式（plan/ask/debug）同样剥离
  'computer',
  // info 受管技能管理工具（创建/更新/删除技能文件）：只读模式一并剥离
  'manage_skill',
  'begin_outcome',
] as const;

/** Ask 模式提示词块（只读工具可用/禁止写/解释优先/不主动改仓库） */
export const IDE_ASK_MODE_PROMPT =
  '【Ask 模式】\n' +
  '当前处于问答模式。\n' +
  '即使工作区已打开，系统消息可能包含项目规则或 git 上下文；你可以使用只读工具（read/glob/grep 等）查看代码来回答问题，但禁止任何写操作。\n' +
  '回答清晰并对不确定之处明确说明；优先给出解释而非大段代码。\n' +
  '除非用户明确要求修改，否则不要假设用户想改动仓库。';

/** Debug 模式提示词块（根因/最小复现/最小修复/验证） */
export const IDE_DEBUG_MODE_PROMPT =
  '【Debug 模式】\n' +
  '当前处于调试模式。\n' +
  '聚焦根因分析、最小化复现与最小修复；指出常见坑点与验证方式。';

/** 模式采样温度映射（plan 0.3 / team 0.4 / debug 0.25 / ask 0.65 / agent 0.3） */
export function temperatureForIdeComposerMode(mode: IdeComposerMode): number {
  switch (mode) {
    case 'plan':
      return 0.3;
    case 'team':
      return 0.4;
    case 'debug':
      return 0.25;
    case 'ask':
      return 0.65;
    case 'agent':
    default:
      // info agent 为主编码模式，采用低温度换取工具调用与流程遵循的稳定性
      return 0.3;
  }
}

/** 是否为不挂载 MCP 动态工具的模式（仅 agent/team 挂载 MCP） */
export function isModeWithoutMcpTools(mode: IdeComposerMode | undefined): boolean {
  return mode === 'ask' || mode === 'debug';
}

/** 是否为应剥离的工具名（MCP 动态工具 mcp__* 前缀 + 延迟发现入口 tool_search） */
export function shouldStripMcpToolName(toolName: string): boolean {
  return toolName === 'tool_search' || toolName.startsWith('mcp__');
}
