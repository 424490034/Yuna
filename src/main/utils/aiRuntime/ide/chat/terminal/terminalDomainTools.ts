/**
 * terminalDomainTools — 终端域工具集（读写当前终端 + CLI 检查）。
 *
 * 工具定义沿用终端域既有语义：读走轮次快照，写走 IDE 自有终端会话；
 * 不依赖旧 agents 目录与旧 IPC 桥，避免终端域退役后断裂。
 */

import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { tool as aiTool } from 'ai';
import { z } from 'zod';
import { stripAnsiControlSequences } from '../../terminal/ansiStripCore';
import { detectCriticalShellCommand } from '../commandCriticalGuard';
import { normalizeMsysDrivePath } from '../msysPathCore';
import type { TerminalDomainInput } from '../terminalDomain';

/** 终端回读最大字符数（与终端域既有回读上限同口径） */
const TERMINAL_OUTPUT_MAX_CHARS = 30_000;

/** 回读截断前缀（与终端域既有回读文案同口径，{dropped} 为省略字符数） */
const OUTPUT_TRUNCATED_PREFIX =
  '（终端输出过长，已省略前 {dropped} 字符，仅保留末尾内容；如需完整输出请缩小查询范围）\n';

/** 命令写入后等待输出稳定的时长（毫秒，与终端域既有节奏同口径） */
const WRITE_COMMAND_SETTLE_MS = 1_500;

/** 会话缓冲读取上限（字节，与终端会话环形缓冲同量级） */
const TERMINAL_BUFFER_READ_BYTES = 256 * 1024;

/** CLI 名称白名单（防 shell 注入，仅字母数字点横线下划线） */
const CLI_NAME_PATTERN = /^[a-zA-Z0-9._-]+$/;

/** CLI 官方安装指引映射 */
const CLI_INSTALL_URLS: Record<string, string> = {
  claude: 'https://docs.anthropic.com/en/docs/claude-code/overview',
  opencode: 'https://opencode.ai/docs/installation',
};
/**
 * 终端回读输出尾部截断
 * @param text 终端文本
 * @param maxChars 最大返回字符数
 * @returns 截断后的文本
 */
export function truncateTerminalOutput(
  text: string,
  maxChars: number = TERMINAL_OUTPUT_MAX_CHARS,
): string {
  if (text.length <= maxChars) {
    return text;
  }
  return OUTPUT_TRUNCATED_PREFIX.replace('{dropped}', String(text.length - maxChars)) +
    text.slice(-maxChars);
}
/**
 * 路径同口径比较（分隔符归一 + Windows 大小写不敏感）
 * @param left 左路径
 * @param right 右路径
 */
function samePath(left: string, right: string): boolean {
  /** 归一后的路径 */
  const normalize = (value: string): string => {
    // info MSYS 盘符别名先归一（/c/x → C:/x），再做分隔符与大小写归一
    const msys = normalizeMsysDrivePath(value) ?? value;
    /** 统一斜杠并去掉尾部分隔符 */
    const unified = msys.replace(/\\/g, '/').replace(/\/+$/, '');
    return process.platform === 'win32' ? unified.toLowerCase() : unified;
  };
  return normalize(left) === normalize(right);
}
/**
 * 选择目标终端会话
 * 给定 sessionKey 时优先精确命中该会话，其次按 cwd 取同目录最近会话，最后取最近创建的存活会话。
 * @param sessions 会话列表（创建顺序）
 * @param cwd 目标工作目录
 * @param sessionKey 目标终端会话标识
 */
function resolveActiveSession(
  sessions: readonly { id: string; cwd: string; alive: boolean }[],
  cwd?: string,
  sessionKey?: string,
): { id: string; cwd: string; alive: boolean } | null {
  /** 存活会话（保持创建顺序） */
  const alive = sessions.filter((session) => session.alive);
  if (sessionKey) {
    /** 精确命中的存活会话 */
    const keyed = [...alive].reverse().find((session) => session.id === sessionKey);
    if (keyed) {
      return keyed;
    }
  }
  if (cwd) {
    /** 同目录的最近存活会话 */
    const matched = [...alive].reverse().find((session) => samePath(session.cwd, cwd));
    if (matched) {
      return matched;
    }
  }
  return alive.length > 0 ? alive[alive.length - 1] : null;
}
/**
 * 命令安全校验结果
 */
type PreparedTerminalCommand =
  | { ok: true; command: string; hasCommand: boolean }
  | { ok: false; error: string };

/**
 * 命令归一与安全校验（pty 通道与渲染层桥通道共用同一套拦截规则）
 * @param command 模型给出的命令文本
 */
export function prepareTerminalCommand(command: string): PreparedTerminalCommand {
  /** 单行命令（去掉回车换行，提交由写入端补行结束符） */
  const sanitized = command.replace(/[\r\n]+/g, '');
  /** 是否非空命令 */
  const hasCommand = sanitized.trim().length > 0;
  if (hasCommand && /^\s*(?:exit|logout)\s*$/i.test(sanitized)) {
    return {
      ok: false,
      error: 'error: exit/logout 会中断用户终端会话，已拦截；如需退出请由用户手动操作',
    };
  }
  if (hasCommand) {
    /** 破坏性命令命中原因 */
    const criticalReason = detectCriticalShellCommand(sanitized);
    if (criticalReason) {
      return { ok: false, error: `error: 命令被安全策略阻止 — ${criticalReason}` };
    }
  }
  return { ok: true, command: sanitized, hasCommand };
}

/**
 * 向当前终端会话写入命令并回读输出
 * 空命令按「回车」语义处理（TUI 审批确认）；危险命令命中即拒绝。
 * @param input 终端域输入
 * @param command 模型给出的命令文本
 * @returns 回读输出或错误文案
 */
async function writeCommandToActiveSession(
  input: TerminalDomainInput,
  command: string,
): Promise<string> {
  /** 校验后的命令 */
  const prepared = prepareTerminalCommand(command);
  if (!prepared.ok) {
    return prepared.error;
  }
  const { command: sanitized, hasCommand } = prepared;
  /** 终端会话服务（动态加载：避免主进程模块进入测试/启动链） */
  const sessionService = await import('../../terminal/terminalSessionService');
  /** 目标会话 */
  const target = resolveActiveSession(sessionService.listTerminalSessions(), input.cwd, input.sessionKey);
  if (!target) {
    return 'error: 当前没有存活的终端会话，无法写入命令';
  }
  if (!sessionService.writeTerminalLine(target.id, sanitized)) {
    return 'error: 终端会话写入失败（会话可能已退出）';
  }
  await delay(WRITE_COMMAND_SETTLE_MS);
  /** 会话回读缓冲 */
  const buffer =
    sessionService.getTerminalBuffer(target.id, TERMINAL_BUFFER_READ_BYTES)?.content ?? '';
  /** 清洗后的回读输出 */
  const output = truncateTerminalOutput(stripAnsiControlSequences(buffer));
  if (output) {
    return output;
  }
  return hasCommand ? '命令已执行（终端当前无输出）' : '已触发回车（终端当前无新输出）';
}
/**
 * 检查 CLI 是否已安装（运行 --version）
 * Windows 走 shell 以解析 npm/pnpm 全局安装的 .cmd 包装器。
 * @param cliName CLI 名称
 * @returns 安装状态与版本
 */
function checkCliInstalledVersion(
  cliName: string,
): Promise<{ installed: boolean; version?: string }> {
  if (!CLI_NAME_PATTERN.test(cliName)) {
    return Promise.resolve({ installed: false });
  }
  return new Promise((resolve) => {
    /** 子进程（10s 超时） */
    const child = spawn(cliName, ['--version'], {
      windowsHide: true,
      timeout: 10_000,
      shell: process.platform === 'win32',
    });
    /** 标准输出累积 */
    let stdout = '';
    /** 标准错误累积 */
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', () => resolve({ installed: false }));
    child.on('close', (code) => {
      if (code !== 0) {
        resolve({ installed: false });
        return;
      }
      /** 首行非空版本文本 */
      const version = (stdout || stderr).split(/\r?\n/).find((line) => line.trim())?.trim();
      resolve(version ? { installed: true, version } : { installed: true });
    });
  });
}
/**
 * 渲染层终端桥钩子
 * 平台窗口（命令提示符 / 终端集成）的终端实例在渲染层 xterm 中，
 * 由 useTerminalIpc 注册到 ipc 通道；提供钩子时优先走渲染层桥，保证
 * 「读到的终端」与「写命令的终端」是用户正在看的那一个。
 */
export interface TerminalDomainWriterHooks {
  /** 写入命令并返回最新输出（命令已被安全校验，写入端负责补行结束符） */
  writeCommand?: (command: string) => Promise<string>;
  /** 读取终端最新输出（缺失时回落轮次快照） */
  readOutput?: () => Promise<string>;
}

/**
 * 构造终端域工具集
 * resident 注册读写当前终端两件套；claude/opencode 追加 CLI 检查与安装指引。
 * @param input 终端域输入
 * @param hooks 渲染层终端桥（平台窗口提供；IDE 窗口不提供）
 * @returns 待并入 ide 工具集的工具条目
 */
export function buildTerminalDomainToolSet(
  input: TerminalDomainInput,
  hooks?: TerminalDomainWriterHooks,
): Record<string, unknown> {
  /** 渲染层桥写入命令 */
  const rendererWrite = hooks?.writeCommand;
  /** 渲染层桥读取输出 */
  const rendererRead = hooks?.readOutput;
  /** 终端域工具集合 */
  const set: Record<string, unknown> = {
    readTerminalOutput: aiTool({
      description:
        '读取当前终端的输出内容。使用此工具获取终端中当前显示的文本（包括命令执行结果、报错信息、日志等），以便分析当前状态。返回终端缓冲区文本（超长时保留末尾内容并标注省略字符数）。',
      inputSchema: z.object({}),
      execute: async (): Promise<string> => {
        // info 平台窗口优先读取渲染层最新缓冲，避免读到发送时的旧快照
        if (rendererRead) {
          try {
            const live = await rendererRead();
            if (live.trim().length > 0) {
              return truncateTerminalOutput(stripAnsiControlSequences(live));
            }
          } catch {
            // info 渲染层桥失败时回落轮次快照，不阻断分析
          }
        }
        return (
          truncateTerminalOutput(stripAnsiControlSequences(input.terminalSnapshot ?? '')) ||
          '（终端当前无输出）'
        );
      },
    }),
    writeCommand: aiTool({
      description:
        '在当前终端中执行一条命令。命令会在终端的当前 shell 中执行，就像用户在终端中手动输入一样。注意：如果终端处于 SSH 远程会话中，命令会在远程服务器上执行。每次只能执行一条命令。执行后自动等待并读取输出结果。也支持传入空字符串或单个字符（如 "y"）用于在 TUI 应用（如 claude/opencode）中触发回车提交或确认操作。',
      inputSchema: z.object({
        command: z
          .string()
          .describe(
            '要执行的命令字符串（不含回车符）。允许空字符串，用于在 TUI 中仅触发回车提交（如确认对话框）。',
          ),
      }),
      execute: async ({ command }: { command: string }): Promise<string> => {
        // info 渲染层桥：同一窗口 xterm 写入 + 回读，避免命中其他终端会话
        if (rendererWrite) {
          const prepared = prepareTerminalCommand(command);
          if (!prepared.ok) {
            return prepared.error;
          }
          try {
            const output = await rendererWrite(prepared.command);
            const clean = truncateTerminalOutput(stripAnsiControlSequences(output ?? ''));
            if (clean.trim().length > 0) {
              return clean;
            }
            return prepared.hasCommand
              ? '命令已执行（终端当前无输出）'
              : '已触发回车（终端当前无新输出）';
          } catch (error) {
            return `error: 终端命令执行失败 — ${
              error instanceof Error ? error.message : String(error)
            }`;
          }
        }
        return writeCommandToActiveSession(input, command);
      },
    }),
  };
  if (input.mode === 'resident') {
    return set;
  }
  set.checkCliInstalled = aiTool({
    description:
      '检查指定的 CLI 工具（如 claude、opencode）是否已安装在系统 PATH 中。返回 installed 状态和 version 信息。',
    inputSchema: z.object({
      cliName: z.string().describe('要检查的 CLI 名称，如 claude 或 opencode'),
    }),
    execute: async ({ cliName }: { cliName: string }): Promise<string> => {
      /** 安装检查结果 */
      const result = await checkCliInstalledVersion(cliName.trim());
      return JSON.stringify({ cliName: cliName.trim(), ...result });
    },
  });
  set.installCli = aiTool({
    description:
      '获取指定 CLI 工具（如 claude、opencode）的官方安装指引链接。未安装时使用，把链接转述给用户完成安装。',
    inputSchema: z.object({
      cliName: z.string().describe('要安装的 CLI 名称，如 claude 或 opencode'),
    }),
    execute: async ({ cliName }: { cliName: string }): Promise<string> => {
      /** 归一后的 CLI 名称 */
      const name = cliName.trim();
      /** 官方安装指引地址 */
      const url = CLI_INSTALL_URLS[name];
      if (!url) {
        return `error: 不支持的 CLI "${name}"（支持：${Object.keys(CLI_INSTALL_URLS).join(', ')}）`;
      }
      return `请在终端中安装 ${name}（官方指引：${url}），安装完成后重新发起对话。`;
    },
  });
  return set;
}
