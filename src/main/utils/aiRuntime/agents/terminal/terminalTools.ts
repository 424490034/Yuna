import { z } from 'zod';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { getTerminalIpcBridge } from './terminalIpcBridge';
import { aiLogger } from '../../../logger';
import { checkCliInstalled } from '../../../ai/tools/basics/checkCliInstalled';
import { installCli } from '../../../ai/tools/basics/installCli';

// info 终端工具集 — 提供 readTerminalOutput 和 writeCommand 两个核心工具
// info 基础工具集（文件操作等）通过 ToolRegistry 中的 legacy.* 命名空间按需发现

// info readTerminalOutput 工具参数 — 无参数
const readTerminalOutputSchema = z.object({}).describe('无参数');

// info writeCommand 工具参数 — command 字符串
const writeCommandSchema = z
  .object({
    command: z
      .string()
      .describe(
        '要执行的命令字符串（不含回车符）。允许空字符串，用于在 TUI 中仅触发回车提交（如确认对话框）。',
      ),
  })
  .describe('writeCommand 参数');

// info 硬编码的安全策略：完全禁止的命令模式（大小写不敏感）
const BLOCKED_COMMAND_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /rm\s+-rf\s+\//i, reason: 'rm -rf / 是危险操作' },
  { pattern: /mkfs\.\w+/i, reason: '格式化文件系统是危险操作' },
  { pattern: /dd\s+if=\/dev\/zero/i, reason: 'dd 覆写磁盘是危险操作' },
  { pattern: /:\(\)\s*\{\s*:\|:&\s*\}\s*;:/i, reason: 'fork 炸弹被禁止' },
  { pattern: />\s*\/dev\/sda/i, reason: '覆写磁盘设备被禁止' },
  { pattern: /chmod\s+-R\s+777\s+\//i, reason: 'chmod 777 / 是危险操作' },
  { pattern: /shutdown/i, reason: '关机命令被禁止' },
  { pattern: /\breboot\b/i, reason: '重启命令被禁止' },
  { pattern: /\bhalt\b/i, reason: '停机命令被禁止' },
  { pattern: /\bpoweroff\b/i, reason: '关机命令被禁止' },
  { pattern: /wget\s+.*\|\s*sh/i, reason: '不安全的管道执行被禁止' },
  { pattern: /curl\s+.*\|\s*bash/i, reason: '不安全的管道执行被禁止' },
  // info SSH 会话保护：拦截可能导致 SSH 断开的命令
  {
    pattern: /^\s*exit\s*$/i,
    reason: 'exit 命令被拦截以防止 SSH 连接中断，如需退出请手动操作',
  },
  {
    pattern: /^\s*logout\s*$/i,
    reason: 'logout 命令被拦截以防止 SSH 连接中断，如需退出请手动操作',
  },
];

// info 检查命令是否被安全策略阻止
function checkCommandSafety(command: string): string | null {
  const trimmedCommand = command.trim();

  for (const { pattern, reason } of BLOCKED_COMMAND_PATTERNS) {
    if (pattern.test(trimmedCommand)) {
      aiLogger.warn(
        `[TerminalAI] 命令被安全策略阻止: "${trimmedCommand}" — ${reason}`,
      );
      return reason;
    }
  }

  return null; // info 命令安全
}

// info 工具：读取终端输出
// info terminalKey 未绑定时在调用时动态解析当前活跃终端，避免占位 key
function createReadTerminalOutput(terminalKey?: string): AnyAgentTool {
  return {
    name: 'readTerminalOutput',
    description:
      '读取当前终端的输出内容。使用此工具获取终端中当前显示的文本（包括命令执行结果、报错信息、日志等），以便分析当前状态。返回终端缓冲区的完整文本内容。',
    parameters: readTerminalOutputSchema,
    // info 只读观察类工具：explore 模式免审批（permissionMode 三档下沉共享层）
    readOnly: true,
    execute: async (): Promise<unknown> => {
      const bridge = getTerminalIpcBridge();
      const resolvedKey = terminalKey || bridge.getActiveTerminalKey();
      const output = await bridge.readOutput(resolvedKey);
      aiLogger.info(
        `[TerminalAI] readTerminalOutput: 读取了 ${output.length} 字符, terminalKey=${resolvedKey}`,
      );
      return output;
    },
  };
}

// info 命令执行后等待输出的延迟（毫秒）
const POST_COMMAND_DELAY_MS = 1500;

// info 工具：在终端中执行命令
// info terminalKey 未绑定时在调用时动态解析当前活跃终端，避免占位 key
function createWriteCommand(terminalKey?: string): AnyAgentTool {
  return {
    name: 'writeCommand',
    description:
      '在当前终端中执行一条命令。命令会在终端的当前 shell 中执行，就像用户在终端中手动输入一样。注意：如果终端处于 SSH 远程会话中，命令会在远程服务器上执行。每次只能执行一条命令。执行后自动等待并读取输出结果。也支持传入空字符串或单个字符（如 "y"）用于在 TUI 应用（如 claude/opencode）中触发回车提交或确认操作。',
    parameters: writeCommandSchema,
    execute: async (params: Record<string, unknown>): Promise<unknown> => {
      const command = String(params.command ?? '');

      // info 清理命令中的任何回车/换行符 — 防止 PowerShell/bash 将 \r\n 识别为多行输入而非命令提交
      // info 实际提交用的回车由渲染层 writeCommand 函数自动追加（CRLF），主进程不再追加 \r
      const sanitizedCommand = command.replace(/[\r\n]+/g, '');

      // info 调用时解析终端 key（子智能体继承工具未绑定 key 时动态绑定当前活跃终端）
      const bridge = getTerminalIpcBridge();
      const resolvedKey = terminalKey || bridge.getActiveTerminalKey();

      // info 空命令场景：用于在 TUI 应用中仅触发回车提交（如确认对话框 / claude TUI 提交被卡住时）
      // info 此时不走安全策略检查（无命令可检查），直接通过渲染层发送 CRLF
      if (!sanitizedCommand.trim()) {
        aiLogger.info(
          `[TerminalAI] writeCommand: 发送空命令（触发回车）, terminalKey=${resolvedKey}`,
        );
        try {
          await bridge.writeCommand(resolvedKey, '');
          await new Promise((resolve) => setTimeout(resolve, POST_COMMAND_DELAY_MS));
          const output = await bridge.readOutput(resolvedKey);
          return output || '已触发回车（终端当前无新输出）';
        } catch (error) {
          const errorMsg = error instanceof Error ? error.message : String(error);
          aiLogger.error(`[TerminalAI] writeCommand 失败: ${errorMsg}`);
          return `错误：触发回车失败 — ${errorMsg}`;
        }
      }

      // info 安全策略检查
      const blockReason = checkCommandSafety(sanitizedCommand);
      if (blockReason) {
        return `错误：命令被安全策略阻止 — ${blockReason}`;
      }

      aiLogger.info(
        `[TerminalAI] writeCommand: 执行 "${sanitizedCommand}", terminalKey=${resolvedKey}`,
      );

      try {
        // info 写入命令到终端（不含回车，由渲染层 writeCommand 自动追加 CRLF 提交）
        await bridge.writeCommand(resolvedKey, sanitizedCommand);

        // info 等待命令执行产生输出
        await new Promise((resolve) => setTimeout(resolve, POST_COMMAND_DELAY_MS));

        // info 自动读取执行后的终端输出
        const output = await bridge.readOutput(resolvedKey);
        aiLogger.info(
          `[TerminalAI] writeCommand: 执行后读取了 ${output.length} 字符`,
        );

        return output || '命令已执行（终端当前无输出）';
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        aiLogger.error(`[TerminalAI] writeCommand 失败: ${errorMsg}`);
        return `错误：命令执行失败 — ${errorMsg}`;
      }
    },
    // info writeCommand 会实际操作终端，标记为有潜在危险
    dangerous: true,
    category: 'runtime',
  };
}

// info 获取终端 AI 工具集（终端专有工具）
// info 未提供 terminalKey 时，工具在调用时动态解析当前活跃终端（子智能体继承场景）
// info mode 参数用于按工作模式条件注入工具（claude/opencode 模式需 CLI 管理工具）
export function getTerminalAiTools(
  terminalKey?: string,
  mode?: 'resident' | 'claude' | 'opencode',
): AnyAgentTool[] {
  const terminalSpecificTools: AnyAgentTool[] = [
    createReadTerminalOutput(terminalKey),
    createWriteCommand(terminalKey),
  ];

  // info 非 resident 模式：额外注入 CLI 管理工具
  if (mode && mode !== 'resident') {
    terminalSpecificTools.push(
      checkCliInstalled as AnyAgentTool,
      installCli as AnyAgentTool,
    );
  }

  return terminalSpecificTools;
}
