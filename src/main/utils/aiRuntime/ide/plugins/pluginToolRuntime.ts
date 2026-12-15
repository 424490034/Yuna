/**
 * pluginToolRuntime — 插件工具执行入口
 *
 * 口径：
 * - 脚本工具：参数经 stdin 以 JSON 传入，stdout 作为结果，stderr 作为错误明细；
 * - MCP 工具：委派给宿主注入的 MCP 执行器（未注入时显式报错，不做静默降级）；
 * - 执行前按 JSON Schema 校验必填与顶层类型。
 */

import { spawn } from 'node:child_process';
import { executeCordisTool } from './cordis/services/cordisToolsAdapter';
import { validateToolArguments, type PluginToolItem } from './pluginContributionExtended';

/** MCP 工具委派入参 */
export interface PluginMcpToolDelegateParams {
  /** server 名 */
  server: string;
  /** 远端工具名 */
  tool: string;
  /** 调用参数 */
  args: Record<string, unknown>;
}

/** MCP 工具委派器（由宿主注入真实 MCP 客户端） */
export type PluginMcpToolDelegate = (params: PluginMcpToolDelegateParams) => Promise<unknown>;

/** 模块级 MCP 委派器 */
let mcpDelegate: PluginMcpToolDelegate | null = null;

/** 注册 MCP 工具委派器（宿主初始化时注入） */
export function configurePluginMcpToolDelegate(delegate: PluginMcpToolDelegate | null): void {
  mcpDelegate = delegate;
}

/** 工具执行结果 */
export interface PluginToolExecutionResult {
  /** 是否成功 */
  ok: boolean;
  /** 输出（脚本 stdout 或 MCP 返回值） */
  output: unknown;
  /** 错误明细 */
  error?: string;
}

/** 脚本输出上限（字节） */
const MAX_SCRIPT_OUTPUT_BYTES = 1_000_000;

/** 脚本默认超时（毫秒） */
const DEFAULT_SCRIPT_TIMEOUT_MS = 30_000;

/** 运行脚本并收集输出（拒绝 shell，仅可执行文件 + 参数数组） */
async function runScriptTool(params: {
  command: string;
  args: string[];
  input: Record<string, unknown>;
  timeoutMs: number;
}): Promise<PluginToolExecutionResult> {
  return new Promise((resolve) => {
    const child = spawn(params.command, params.args, { shell: false, windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result: PluginToolExecutionResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, output: null, error: `脚本超时（${params.timeoutMs}ms）` });
    }, params.timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_SCRIPT_OUTPUT_BYTES) {
        stdout += chunk.toString('utf8');
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_SCRIPT_OUTPUT_BYTES) {
        stderr += chunk.toString('utf8');
      }
    });
    child.on('error', (error) => {
      finish({ ok: false, output: null, error: error.message });
    });
    child.on('close', (code) => {
      if (code === 0) {
        finish({ ok: true, output: stdout.trim() });
        return;
      }
      finish({ ok: false, output: stdout.trim(), error: stderr.trim() || `脚本退出码 ${code ?? -1}` });
    });
    child.stdin.write(JSON.stringify(params.input));
    child.stdin.end();
  });
}

/** 执行插件工具（校验 → cordis 运行时 / 脚本 / MCP 委派） */
export async function executePluginTool(params: {
  tool: PluginToolItem;
  args: Record<string, unknown>;
  signal?: AbortSignal;
  /** 会话线程 id（cordis 工具 exec.agent 会话身份） */
  threadId?: string | null;
  /** 会话工作区根 */
  cwd?: string | null;
  /** 工具调用 id */
  callId?: string;
  /** 会话代理门面（与官方 agents 注册表同一实例） */
  agent?: unknown;
}): Promise<PluginToolExecutionResult> {
  const validation = validateToolArguments(params.tool.inputSchema, params.args);
  if (validation) {
    return { ok: false, output: null, error: validation };
  }
  // info cordis 运行时工具：主进程内直接调用插件 execute（无子进程、无序列化损失）
  if (params.tool.execution.kind === 'cordis') {
    try {
      const output = await executeCordisTool({
        pluginId: params.tool.execution.pluginId,
        name: params.tool.name,
        args: params.args,
        ...(params.signal ? { signal: params.signal } : {}),
        ...(params.threadId !== undefined ? { threadId: params.threadId } : {}),
        ...(params.cwd !== undefined ? { cwd: params.cwd } : {}),
        ...(params.callId ? { callId: params.callId } : {}),
        ...(params.agent !== undefined ? { agent: params.agent } : {}),
      });
      return { ok: true, output };
    } catch (error) {
      return {
        ok: false,
        output: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
  if (params.tool.execution.kind === 'script') {
    try {
      return await runScriptTool({
        command: params.tool.execution.command,
        args: params.tool.execution.args ?? [],
        input: params.args,
        timeoutMs: params.tool.execution.timeoutMs ?? DEFAULT_SCRIPT_TIMEOUT_MS,
      });
    } catch (error) {
      return {
        ok: false,
        output: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
  // info 显式判定 MCP：新增执行入口时不会静默误派发到 MCP 通道
  if (params.tool.execution.kind !== 'mcp') {
    return { ok: false, output: null, error: '不支持的插件工具执行入口' };
  }
  if (!mcpDelegate) {
    return { ok: false, output: null, error: 'MCP 工具委派器未配置' };
  }
  try {
    const output = await mcpDelegate({
      server: params.tool.execution.server,
      tool: params.tool.execution.tool,
      args: params.args,
    });
    return { ok: true, output };
  } catch (error) {
    return {
      ok: false,
      output: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
