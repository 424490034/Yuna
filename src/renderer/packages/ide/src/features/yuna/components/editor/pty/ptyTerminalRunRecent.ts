/**
 * ptyTerminalRunRecent — 「运行最近命令 / 最近目录」纯逻辑（VS Code 1:1 移植）。
 *
 * 上游参照：
 * - terminalContrib/history/browser/terminalRunRecentQuickPick.ts `showRunRecentQuickPick`
 *   （列表构建：executingCommand 置顶、倒序去重、相邻同命令合并、formatLabel、
 *    描述 = cwd + 退出码后缀；Enter 执行 / 按住 Alt 仅插入；fuzzy/contiguous 过滤；
 *    active 项联动终端滚动 reveal、隐藏时恢复滚动）
 * - browser/terminalInstance.ts `runCommand` / `sendText`（等待提示符输入态 →
 *   需要时 ^C → 括号粘贴 → 归一化换行 → 写会话 → scrollToBottom）
 */

import type { Terminal as XTerm } from '@xterm/xterm';
import type { ITerminalCommand } from './commandDetection/terminalCommand';
import { PromptInputState } from './commandDetection/promptInputTypes';

/** 上游 shell integration 等待上限（terminal.integrated.shellIntegration.timeout 变量等待的上限值） */
const PROMPT_INPUT_WAIT_TIMEOUT_MS = 5000;

/** 快速选择类型：命令列表 / 目录列表（上游 type: 'command' | 'cwd'） */
export type RunRecentType = 'command' | 'cwd';

/** 过滤模式：连续子串 / 模糊子序列（上游 filterMode: 'contiguous' | 'fuzzy'） */
export type RunRecentFilterMode = 'contiguous' | 'fuzzy';

/** 快速选择项 */
export type RunRecentItem = {
  kind: 'item';
  /** 展示文本（formatLabel 处理后） */
  label: string;
  /** 原始文本（执行/插入用；上游 rawLabel） */
  rawLabel: string;
  /** 描述：cwd（主目录折叠）+ 退出码后缀（上游 description） */
  description?: string;
  /** 关联命令（active 联动终端滚动 reveal 用） */
  command?: ITerminalCommand;
};

/** 分隔行（分组标题） */
export type RunRecentSeparator = { kind: 'separator'; label: string };

export type RunRecentEntry = RunRecentItem | RunRecentSeparator;

/**
 * 「运行最近命令」能力桥：由引擎装配回填，把命令检测/会话写入能力暴露给逻辑层。
 * 全部为函数/引用取值，重启会话后随引擎重绑自动指向新会话。
 */
export type PtyTerminalRunRecentBridge = {
  /** xterm 实例（滚动 reveal / 聚焦 / 括号粘贴模式查询） */
  term: XTerm;
  /** 已完成命令（按完成顺序；上游 cmdDetection.commands） */
  getCommands(): readonly ITerminalCommand[];
  /** 最近目录列表（最新在前；上游 CwdDetection.cwds 的会话内等价推导） */
  getRecentDirectories(): string[];
  /** 进行中命令文本（上游 cmdDetection.executingCommand；无则 undefined） */
  getExecutingCommand(): string | undefined;
  /** 当前 cwd（cwdRef 快照；executingCommand 描述用，上游 cmdDetection.cwd 等价） */
  getCwd(): string;
  /** 提示符输入模型状态 */
  getPromptInputState(): PromptInputState;
  /** 提示符输入模型当前输入文本 */
  getPromptInputValue(): string;
  /** 提示符输入变化订阅（返回退订函数） */
  onPromptInputChange(listener: () => void): () => void;
  /** 会话写入通道（term:sessionWrite；随绑定会话更新） */
  write(data: string): Promise<void>;
};

/** 展示文本格式化（上游 formatLabel 1:1）：
 * 换行替换为回车符号 ⏎，3+ 连续空格替换为省略号 ⋯。
 */
export function formatRunRecentLabel(label: string): string {
  return (
    label
      // 换行替换为 "enter" 符号
      .replace(/\r?\n/g, '\u23CE')
      // 3 个及以上空格替换为中部省略号（近似编辑器内空白观感）
      .replace(/\s\s\s+/g, '\u22EF')
  );
}

/** 退出码描述后缀（上游：-1 特判为 failed，其余 exitCode: N） */
function exitCodeSuffix(exitCode: number | undefined): string {
  if (!exitCode) {
    return '';
  }
  if (exitCode === -1) {
    return ' failed';
  }
  return ` exitCode: ${exitCode}`;
}

/**
 * 构建命令列表（上游 showRunRecentQuickPick type === 'command' 分支 1:1）：
 * 倒序遍历（最新在前）、去重（trim 后）、相邻同命令合并（更新描述与 id）；
 * 进行中命令置顶；有项时加「当前会话」分隔行。
 * 说明：上游的跨会话命令历史 / shell 文件历史需要持久化数据源，本项目暂无，跳过该两组段。
 */
export function buildRunRecentCommandItems(
  commands: readonly ITerminalCommand[],
  executingCommand: string | undefined,
  opts: {
    /** cwd 展示折叠器（collapseTildePath；userHome 缺失时原样） */
    describeCwd(cwd: string | undefined): string;
    /** 进行中命令描述用 cwd */
    executingCwd?: string;
  },
): RunRecentEntry[] {
  const items: RunRecentItem[] = [];
  const commandMap = new Set<string>();
  if (executingCommand) {
    commandMap.add(executingCommand);
  }
  for (let i = commands.length - 1; i >= 0; i--) {
    const entry = commands[i];
    const label = entry.command.trim();
    if (label.length === 0 || commandMap.has(label)) {
      continue;
    }
    let description = opts.describeCwd(entry.cwd);
    description += exitCodeSuffix(entry.exitCode);
    description = description.trim();
    // 相邻同命令合并：上一项就是同文本命令时仅更新描述（上游 merge consecutive commands）
    const lastItem = items.length > 0 ? items[items.length - 1] : undefined;
    if (lastItem !== undefined && lastItem.kind === 'item' && lastItem.label === label) {
      lastItem.description = description;
      continue;
    }
    items.push({
      kind: 'item',
      label: formatRunRecentLabel(label),
      rawLabel: label,
      description,
      command: entry,
    });
    commandMap.add(label);
  }
  if (executingCommand) {
    items.unshift({
      kind: 'item',
      label: formatRunRecentLabel(executingCommand),
      rawLabel: executingCommand,
      description: opts.executingCwd ?? '',
    });
  }
  if (items.length === 0) {
    return [];
  }
  const separator: RunRecentSeparator = { kind: 'separator', label: 'currentSession' };
  return [separator, ...items];
}

/**
 * 构建目录列表（上游 type === 'cwd' 分支 1:1，会话内推导）：
 * 去重（保持最新在前）、有项时加「当前会话」分隔行。
 */
export function buildRunRecentDirectoryItems(cwds: readonly string[]): RunRecentEntry[] {
  const items: RunRecentItem[] = [];
  const seen = new Set<string>();
  for (const cwd of cwds) {
    if (!cwd || seen.has(cwd)) {
      continue;
    }
    seen.add(cwd);
    items.push({ kind: 'item', label: cwd, rawLabel: cwd });
  }
  if (items.length === 0) {
    return [];
  }
  const separator: RunRecentSeparator = { kind: 'separator', label: 'currentSession' };
  return [separator, ...items];
}

/**
 * 由命令 cwd 链推导最近目录（上游 CwdDetection.cwds 的会话内等价）：
 * 倒序收集各命令 cwd 去重，末尾并入当前 cwd（最新在前）。
 */
export function deriveRecentDirectories(
  commands: readonly ITerminalCommand[],
  currentCwd: string,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (cwd: string | undefined): void => {
    if (cwd && !seen.has(cwd)) {
      seen.add(cwd);
      out.push(cwd);
    }
  };
  for (let i = commands.length - 1; i >= 0; i--) {
    push(commands[i].cwd);
  }
  push(currentCwd);
  return out;
}

/** 模糊子序列匹配（上游 quickpick fuzzy 过滤等价：按序包含全部查询字符） */
function fuzzyMatch(label: string, query: string): boolean {
  if (query.length === 0) {
    return true;
  }
  let cursor = 0;
  for (const ch of query) {
    const idx = label.indexOf(ch, cursor);
    if (idx < 0) {
      return false;
    }
    cursor = idx + 1;
  }
  return true;
}

/** 条目是否命中过滤（上游 matchOnLabelMode：contiguous 连续子串 / fuzzy 模糊子序列） */
function matchLabel(label: string, query: string, mode: RunRecentFilterMode): boolean {
  if (query.length === 0) {
    return true;
  }
  if (mode === 'fuzzy') {
    return fuzzyMatch(label, query);
  }
  return label.toLowerCase().includes(query.toLowerCase());
}

/**
 * 过滤条目：按 label 连续/模糊匹配；空段（分隔行之后无条目）整段剔除。
 * 输入必须为 [separator, ...items, ...] 形态（本模块构建函数产物）。
 */
export function filterRunRecentEntries(
  entries: readonly RunRecentEntry[],
  value: string,
  mode: RunRecentFilterMode,
): RunRecentEntry[] {
  const out: RunRecentEntry[] = [];
  let pendingSeparator: RunRecentSeparator | null = null;
  let hasAnyBefore = false;
  for (const entry of entries) {
    if (entry.kind === 'separator') {
      pendingSeparator = entry;
      continue;
    }
    if (matchLabel(entry.label, value, mode)) {
      if (pendingSeparator && hasAnyBefore) {
        out.push(pendingSeparator);
      } else if (pendingSeparator) {
        // 首段分隔行保留（首个列表段前无前序内容也保留，与上游展示一致）
        out.push(pendingSeparator);
      }
      pendingSeparator = null;
      hasAnyBefore = true;
      out.push(entry);
    }
  }
  return out;
}

/**
 * sendText（上游 TerminalInstance.sendText 1:1）：
 * 需要时用括号粘贴包裹（防触发键绑定/正确处理换行）→ 换行归一化为回车 →
 * 执行时补 \r → 写会话 → 滚到底。
 */
export async function sendTextToSession(
  bridge: PtyTerminalRunRecentBridge,
  text: string,
  shouldExecute: boolean,
  forceBracketedPasteMode?: boolean,
): Promise<void> {
  // 括号粘贴：仅在终端已进入该模式时包裹
  if (forceBracketedPasteMode && bridge.term.modes.bracketedPasteMode) {
    text = `\x1b[200~${text}\x1b[201~`;
  }
  // 换行归一化为回车
  text = text.replace(/\r?\n/g, '\r');
  if (shouldExecute && !text.endsWith('\r')) {
    text += '\r';
  }
  await bridge.write(text);
  bridge.term.scrollToBottom();
}

/**
 * 等待提示符进入输入态（上游 runCommand 的 Promise.race(waitForPromptInput, timeout) 等价）：
 * 已在输入态立即返回；否则订阅变化事件直至输入态或超时。
 */
async function waitForPromptInput(bridge: PtyTerminalRunRecentBridge, timeoutMs: number): Promise<void> {
  if (bridge.getPromptInputState() === PromptInputState.Input) {
    return;
  }
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = (): void => {
      if (done) {
        return;
      }
      done = true;
      window.clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const unsubscribe = bridge.onPromptInputChange(() => {
      if (bridge.getPromptInputState() === PromptInputState.Input) {
        finish();
      }
    });
    const timer = window.setTimeout(finish, timeoutMs);
  });
}

/**
 * 运行/插入命令（上游 TerminalInstance.runCommand 1:1）：
 * 1) 等待提示符输入态（上限 PROMPT_INPUT_WAIT_TIMEOUT_MS）；
 * 2) 仅当「要执行」且提示符内已有输入时先发 ^C 清行（等 100ms 防序列与 ^C 回显交错）；
 * 3) sendText（默认仅插入时用括号粘贴）。
 */
export async function runRecentCommandText(
  bridge: PtyTerminalRunRecentBridge,
  commandLine: string,
  shouldExecute: boolean,
): Promise<void> {
  await waitForPromptInput(bridge, PROMPT_INPUT_WAIT_TIMEOUT_MS);
  const hasPromptInput = bridge.getPromptInputValue().length > 0;
  if (shouldExecute && hasPromptInput) {
    await bridge.write('\x03');
    // 稍等片刻，避免命令序列在 ^C 求值期间被回显交错
    await new Promise((resolve) => window.setTimeout(resolve, 100));
  }
  // 默认仅「不执行」时启用括号粘贴（forceBracketedPasteMode = !shouldExecute）
  await sendTextToSession(bridge, commandLine, shouldExecute, !shouldExecute);
}
