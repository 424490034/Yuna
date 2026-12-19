/**
 * terminalDomain — 终端特性域轮次行为（提示词 + 上下文）。
 *
 * 仅当轮次携带 terminal 特性（featureType=terminal 或 featureContext.mode）时生效；
 * 提示词文本与终端域既有产物逐字一致，工具注册见 ./terminal/terminalDomainTools。
 */

import type { FeatureContext, FeatureType } from '../../../nodeServer/server/ideAsync/featureEnvelope';
import type { IdeComposerMode } from './chatModeCore';
import { TERMINAL_CLAUDE_PROMPT } from './terminal/prompts/claude';
import { TERMINAL_OPENCODE_PROMPT } from './terminal/prompts/opencode';
import { TERMINAL_RESIDENT_PROMPT } from './terminal/prompts/resident';

/** 终端域工作模式 */
export type TerminalMode = 'resident' | 'claude' | 'opencode';

/** 终端域轮次输入 */
export interface TerminalDomainInput {
  /** 工作模式（决定编排提示词） */
  mode: TerminalMode;
  /** 当前工作目录（缺省不注入） */
  cwd?: string;
  /** 终端标签名（缺省不注入） */
  terminalTitle?: string;
  /** 目标终端会话标识（缺省按 cwd/最近存活会话启发式选择） */
  sessionKey?: string;
  /** 发送时冻结的终端快照（缺省不注入） */
  terminalSnapshot?: string;
}

/** 终端域轮次产物 */
export interface TerminalDomainTurn {
  /** 注入系统提示词的片段 */
  systemPromptFragment: string;
  /** 注入末条用户消息的上下文块 */
  contextBlock: string;
}

/** 上下文块快照上限（与 featureRouting 轮次注入上限同口径：该常量未导出，此处同值） */
export const TERMINAL_SNAPSHOT_CONTEXT_LIMIT = 4_000;

/** 快照截断标注（与 featureRouting 轮次注入同文案） */
const SNAPSHOT_TRUNCATED_MARK = '\n…（终端快照已截断）';

/** 模式 → 静态提示词映射 */
const MODE_PROMPTS: Record<TerminalMode, string> = {
  resident: TERMINAL_RESIDENT_PROMPT,
  claude: TERMINAL_CLAUDE_PROMPT,
  opencode: TERMINAL_OPENCODE_PROMPT,
};

/**
 * 构造终端域轮次产物
 * @param input 终端域输入
 * @returns 系统提示词片段与上下文块
 */
export function buildTerminalDomainTurn(input: TerminalDomainInput): TerminalDomainTurn {
  return {
    systemPromptFragment: MODE_PROMPTS[input.mode],
    contextBlock: buildTerminalContextBlock(input),
  };
}

/**
 * 构造终端上下文块（与 feature-context 同定界风格）
 * 缺省字段跳过，仅保留实际提供的 cwd / terminalTitle / terminalSnapshot。
 * @param input 终端域输入
 * @returns XML 定界的 JSON 上下文块
 */
export function buildTerminalContextBlock(input: TerminalDomainInput): string {
  /** 注入用上下文副本（不修改调用方对象） */
  const context: Record<string, string> = {
    ...(input.cwd ? { cwd: input.cwd } : {}),
    ...(input.terminalTitle ? { terminalTitle: input.terminalTitle } : {}),
    ...(input.terminalSnapshot
      ? { terminalSnapshot: truncateSnapshot(input.terminalSnapshot) }
      : {}),
  };
  return `<terminal-context mode="${input.mode}">\n${JSON.stringify(context, null, 2)}\n</terminal-context>`;
}

/**
 * 解析轮次特性是否属于终端域
 * featureType=terminal 或携带 featureContext.mode 时生效；其余返回 null（不改变既有行为）。
 * @param params 轮次特性字段
 * @returns 终端域输入；非终端轮次返回 null
 */
export function resolveTerminalDomainInput(params: {
  featureType?: FeatureType;
  featureContext?: FeatureContext;
  cwd?: string;
}): TerminalDomainInput | null {
  /** 上下文声明的运行模式（终端信封专属字段） */
  const mode = params.featureContext?.mode;
  if (params.featureType !== 'terminal' && !mode) {
    return null;
  }
  /** 终端工作目录（信封优先，其次调用方工作区根） */
  const cwd = params.featureContext?.cwd ?? params.cwd;
  /** 信封携带的终端寻址字段（缺省不注入） */
  const { terminalTitle, sessionKey, terminalSnapshot } = params.featureContext ?? {};
  return {
    mode: mode ?? 'resident',
    ...(cwd ? { cwd } : {}),
    ...(terminalTitle ? { terminalTitle } : {}),
    ...(sessionKey ? { sessionKey } : {}),
    ...(terminalSnapshot ? { terminalSnapshot } : {}),
  };
}

/** 终端域关闭的会话模式（plan/ask/debug 为只读模式，不挂写类终端工具） */
const TERMINAL_DOMAIN_DISABLED_MODES: ReadonlySet<string> = new Set(['plan', 'ask', 'debug']);

/**
 * 判定是否注册终端域工具并注入终端提示词
 * 提示词与工具共用同一判定，避免只读模式下提示词声明不存在的工具。
 * @param composerMode 本轮会话模式（缺省按 agent 处理）
 */
export function shouldRegisterTerminalTools(composerMode?: IdeComposerMode): boolean {
  return !composerMode || !TERMINAL_DOMAIN_DISABLED_MODES.has(composerMode);
}

/**
 * 非 resident（CLI 编排）模式剥离的 IDE 基础文件/命令工具键
 * 对应旧终端域 CLI 模式的 14 个基础工具（映射表见任务报告）：文件读写、目录列举、代码检索、命令执行。
 */
export const CLI_MODE_EXCLUDED_IDE_TOOLS: readonly string[] = [
  // info 命令执行族（executeCommand / openCmd / openPowerShell）
  'bash', 'run_command', 'terminal',
  // info 文件读写族（readFile / writeFile / appendFile / deletePath / createDirectories / movePath / copyPath）
  'read', 'read_file', 'write', 'write_file', 'edit', 'edit_file',
  // info 目录/检索/图片读取族（listDirectory / checkPathExists / searchInFiles / searchInFilesRg）
  'list_dir', 'glob', 'grep', 'ast_grep', 'view_image',
];

/**
 * 非 resident（CLI 编排）模式剥离的 IDE 派发族工具键
 * 子代理创建/恢复/消息注入/工作池都会间接恢复完整工作区工具面，必须一并剥离，防绕过唯一命令通道。
 */
export const CLI_MODE_EXCLUDED_DISPATCH_TOOLS: readonly string[] = [
  'TaskCreate', 'TaskList', 'TaskGet', 'TaskOutput', 'TaskStop',
  'wait_agent', 'close_agent', 'resume_agent', 'send_input', 'workpool',
];

/** 处于终端 CLI 域的线程（进程内登记；工具面重建旁路补齐门控用） */
const cliModeThreadIds = new Set<string>();

/** 原地删除终端 CLI 模式禁止的工具键（基础文件/命令 + 派发族） */
function stripCliModeTools(tools: Record<string, unknown>): void {
  for (const toolName of [...CLI_MODE_EXCLUDED_IDE_TOOLS, ...CLI_MODE_EXCLUDED_DISPATCH_TOOLS]) {
    delete tools[toolName];
  }
}

/** 登记/注销线程的终端 CLI 域状态（轮次开始登记、收尾注销；进程内有效） */
export function setThreadTerminalCliMode(threadId: string | undefined, enabled: boolean): void {
  if (!threadId) return;
  if (enabled) cliModeThreadIds.add(threadId);
  else cliModeThreadIds.delete(threadId);
}

/** 工具面重建旁路补齐门控（门恢复/子代理重建不携带特性信封） */
export function applyThreadTerminalCliModeGating(
  tools: Record<string, unknown>,
  threadId: string | undefined,
): void {
  if (!threadId || !cliModeThreadIds.has(threadId)) return;
  stripCliModeTools(tools);
}

/**
 * 判定是否剥离 IDE 基础文件/命令工具
 * 仅终端域的非 resident 模式（claude/opencode CLI 编排）剥离，resident 与其它域不受影响。
 * @param input 终端域输入
 */
export function shouldStripCliModeIdeTools(input: TerminalDomainInput): boolean {
  return input.mode !== 'resident';
}

/**
 * 原地剥离 IDE 基础文件/命令工具
 * 非 resident 模式下唯一命令通道是终端域 writeCommand，避免提示词声明与实际工具面矛盾。
 * @param tools ide 工具集（原地删键）
 * @param input 终端域输入
 */
export function applyTerminalDomainToolGating(
  tools: Record<string, unknown>,
  input: TerminalDomainInput,
): void {
  if (!shouldStripCliModeIdeTools(input)) {
    return;
  }
  stripCliModeTools(tools);
}

/**
 * 终端域轮次决策（输入 + 产物，供接入点一次性取用）
 */
export interface TerminalDomainDecision {
  /** 终端域输入 */
  input: TerminalDomainInput;
  /** 终端域轮次产物 */
  turn: TerminalDomainTurn;
}

/**
 * 解析本轮终端域行为（特性判定 + 会话模式门控 + 产物构建）
 * 只读模式或非 terminal 特性返回 null；提示词与工具在同一判定下生效。
 * @param params 轮次特性与会话模式
 * @returns 终端域决策；不生效返回 null
 */
export function resolveTerminalDomainTurn(params: {
  featureType?: FeatureType;
  featureContext?: FeatureContext;
  cwd?: string;
  composerMode?: IdeComposerMode;
}): TerminalDomainDecision | null {
  if (!shouldRegisterTerminalTools(params.composerMode)) {
    return null;
  }
  /** 终端域输入（非 terminal 特性为 null） */
  const input = resolveTerminalDomainInput(params);
  return input ? { input, turn: buildTerminalDomainTurn(input) } : null;
}

/**
 * 判定特性上下文是否仅承载终端快照字段
 * 为真时轮次上下文由终端上下文块承载，避免同一快照被注入两次。
 * @param context 特性上下文
 */
export function isTerminalSnapshotOnlyContext(context?: FeatureContext): boolean {
  if (!context) {
    return true;
  }
  return Object.keys(context).every((key) =>
    ['mode', 'terminalSnapshot', 'cwd', 'terminalTitle', 'sessionKey'].includes(key),
  );
}

/**
 * 按上限截断快照并标注
 * @param snapshot 原始快照
 */
function truncateSnapshot(snapshot: string): string {
  if (snapshot.length <= TERMINAL_SNAPSHOT_CONTEXT_LIMIT) {
    return snapshot;
  }
  return `${snapshot.slice(0, TERMINAL_SNAPSHOT_CONTEXT_LIMIT)}${SNAPSHOT_TRUNCATED_MARK}`;
}
