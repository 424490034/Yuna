// info 真实服务 soak 冒烟：仅在显式提供目标命令时运行，否则打印跳过信息并以 0 退出
// info 运行：pnpm exec tsx scripts/lsp-dap-soak-smoke.ts
// info 本脚本不做任何 mock，直接驱动生产守护器/会话管理器；超时或异常会先清理再退出

import path from 'node:path';
import { RequestType as RpcRequestType } from 'vscode-jsonrpc/node';
import type { ScopedLspServerConfig } from '../src/main/utils/aiRuntime/ide/plugins/pluginLspTypes';
import { DapSessionManager } from '../src/main/utils/aiRuntime/ide/dap/dapSessionManager';
import { LspSessionDaemon } from '../src/main/utils/aiRuntime/ide/lsp/lspSessionDaemon';
import { createLspSessionStarter } from '../src/main/utils/aiRuntime/ide/lsp/lspSessionStarter';
import type { LspSessionHandle } from '../src/main/utils/aiRuntime/ide/lsp/lspSessionTypes';

/** LSP 通用请求类型（仅用于验证传输往返，不要求服务器实现） */
const SYMBOL_REQUEST = new RpcRequestType<Record<string, unknown>, unknown, unknown>(
  'workspace/symbol',
);

/** 默认周期数 */
const DEFAULT_CYCLES = 3;

/** 默认单请求超时（毫秒） */
const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;

/** 默认整体超时（毫秒） */
const DEFAULT_TOTAL_TIMEOUT_MS = 120_000;

/** 清理兜底等待（毫秒） */
const CLEANUP_TIMEOUT_MS = 8_000;

/** 环境变量读取：空串视为未设置 */
function readEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

/** 读取正整数环境变量 */
function readPositiveInt(name: string, fallback: number): number {
  const raw = readEnv(name);
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/** 读取 JSON 字符串数组环境变量 */
function readStringArray(name: string): string[] {
  const raw = readEnv(name);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error(`${name} 必须是 JSON 数组`);
    }
    return parsed.map((item) => String(item));
  } catch (error) {
    throw new Error(`${name} 解析失败：${error instanceof Error ? error.message : String(error)}`);
  }
}

/** LSP 冒烟目标 */
interface LspSmokeTarget {
  /** 服务器命令 */
  command: string;
  /** 服务器参数 */
  args: string[];
  /** 工作区根 */
  root: string;
  /** 周期数 */
  cycles: number;
  /** 空闲保留时长 */
  idleTtlMs: number;
  /** 心跳间隔 */
  keepAliveMs: number;
  /** 单请求超时 */
  requestTimeoutMs: number;
}

/** DAP 冒烟目标 */
interface DapSmokeTarget {
  /** 适配器命令 */
  command: string;
  /** 适配器参数 */
  args: string[];
  /** 调试目标 */
  program: string;
  /** 工作目录 */
  cwd: string;
  /** 源断点文件（可选） */
  breakpointFile?: string;
  /** 源断点行号 */
  breakpointLine: number;
  /** 周期数 */
  cycles: number;
  /** 单请求超时 */
  requestTimeoutMs: number;
}

/** 冒烟资源：超时与正常结束都走同一清理入口 */
class SmokeResources {
  /** LSP 守护器 */
  daemon: LspSessionDaemon | undefined;
  /** DAP 管理器 */
  manager: DapSessionManager | undefined;
  /** 是否已清理 */
  private cleaned = false;

  /** 释放全部资源（有界等待，避免清理本身挂住） */
  async dispose(): Promise<void> {
    if (this.cleaned) {
      return;
    }
    this.cleaned = true;
    const daemon = this.daemon;
    const manager = this.manager;
    this.daemon = undefined;
    this.manager = undefined;
    const work = (async (): Promise<void> => {
      if (daemon) {
        await daemon.disposeAll();
      }
      if (manager) {
        await manager.terminateAll();
      }
    })();
    await Promise.race([
      work,
      new Promise<void>((resolve) => {
        setTimeout(resolve, CLEANUP_TIMEOUT_MS);
      }),
    ]).catch(() => undefined);
  }
}

/** 判断请求异常是否属于传输层故障（协议不支持方法不算故障） */
function isTransportFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /超时|timeout|已退出|已关闭|不可用|ECONN|EPIPE|closed/i.test(message);
}

/** 截断异常文本，避免协议错误刷屏 */
function previewError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const flat = message.replace(/\s+/g, ' ').trim();
  return flat.length > 200 ? `${flat.slice(0, 200)}…` : flat;
}

/** 从环境变量解析 LSP 目标 */
function readLspTarget(cycles: number, requestTimeoutMs: number, totalIdleTtlMs: number): LspSmokeTarget | undefined {
  const command = readEnv('YUNA_LSP_SOAK_COMMAND');
  if (!command) {
    return undefined;
  }
  const keepAliveMs = readPositiveInt('YUNA_LSP_SOAK_KEEPALIVE_MS', Math.max(100, Math.floor(totalIdleTtlMs / 2)));
  return {
    command,
    args: readStringArray('YUNA_LSP_SOAK_ARGS'),
    root: path.resolve(readEnv('YUNA_LSP_SOAK_ROOT') ?? process.cwd()),
    cycles,
    idleTtlMs: totalIdleTtlMs,
    keepAliveMs,
    requestTimeoutMs,
  };
}

/** 从环境变量解析 DAP 目标 */
function readDapTarget(cycles: number, requestTimeoutMs: number): DapSmokeTarget | undefined {
  const program = readEnv('YUNA_DAP_SOAK_PROGRAM');
  const command = readEnv('YUNA_DAP_SOAK_ADAPTER_COMMAND');
  if (!program || !command) {
    return undefined;
  }
  const breakpointFile = readEnv('YUNA_DAP_SOAK_FILE');
  return {
    command,
    args: readStringArray('YUNA_DAP_SOAK_ADAPTER_ARGS'),
    program: path.resolve(program),
    cwd: path.resolve(readEnv('YUNA_DAP_SOAK_CWD') ?? path.dirname(program)),
    ...(breakpointFile ? { breakpointFile } : {}),
    breakpointLine: readPositiveInt('YUNA_DAP_SOAK_LINE', 1),
    cycles,
    requestTimeoutMs,
  };
}

/** 真实 LSP 长时复用冒烟 */
async function runLspSmoke(target: LspSmokeTarget, resources: SmokeResources): Promise<void> {
  const daemon = new LspSessionDaemon({
    startSession: createLspSessionStarter(),
    idleTtlMs: target.idleTtlMs,
    keepAliveIntervalMs: target.keepAliveMs,
    autoSweep: false,
  });
  resources.daemon = daemon;
  const config: ScopedLspServerConfig = {
    command: target.command,
    args: target.args,
    extensionToLanguage: {
      '.ts': 'typescript',
      '.js': 'javascript',
      '.py': 'python',
      '.go': 'go',
      '.rs': 'rust',
      '.c': 'c',
      '.cpp': 'cpp',
    },
    scope: 'builtin',
    source: 'builtin',
  };
  const key = { workspaceRoot: target.root, serverId: 'soak', config };
  let firstHandle: LspSessionHandle | null = null;
  for (let index = 0; index < target.cycles; index += 1) {
    const handle = await daemon.acquire(key);
    if (!handle) {
      throw new Error(`LSP 第 ${index + 1} 轮会话启动失败`);
    }
    if (firstHandle === null) {
      firstHandle = handle;
    }
    try {
      await handle.request(SYMBOL_REQUEST, { query: '' }, target.requestTimeoutMs);
    } catch (error) {
      if (isTransportFailure(error)) {
        throw error;
      }
      console.warn(`[soak-smoke] LSP 请求返回协议错误（传输正常）：${previewError(error)}`);
    }
    daemon.release(key);
    await new Promise((resolve) => setTimeout(resolve, Math.min(500, target.keepAliveMs)));
    const reused = await daemon.acquire(key);
    if (!reused) {
      throw new Error(`LSP 第 ${index + 1} 轮复用获取失败`);
    }
    if (index === 0 && reused !== firstHandle) {
      throw new Error('LSP 空闲窗口内未复用同一会话');
    }
    daemon.release(key);
    if (index % 2 === 1 && index < target.cycles - 1) {
      await new Promise((resolve) => setTimeout(resolve, target.idleTtlMs + 50));
      const swept = await daemon.sweep();
      if (swept !== 1) {
        throw new Error(`LSP 空闲回收数量异常：${swept}`);
      }
    }
    console.log(`[soak-smoke] LSP 周期 ${index + 1}/${target.cycles} 完成，stats=${JSON.stringify(daemon.getStats())}`);
  }
  const stats = daemon.getStats();
  if (stats.entries !== 1 || stats.keepAliveTimers !== 1) {
    throw new Error(`LSP 空闲条目统计异常：${JSON.stringify(stats)}`);
  }
  await daemon.disposeAll();
  const finalStats = daemon.getStats();
  if (finalStats.entries !== 0 || finalStats.keepAliveTimers !== 0 || finalStats.sweepRunning) {
    throw new Error(`LSP 释放后仍有残留：${JSON.stringify(finalStats)}`);
  }
  console.log('[soak-smoke] LSP 真实服务冒烟通过');
}

/** 真实 DAP 启动/断点/终止冒烟 */
async function runDapSmoke(target: DapSmokeTarget, resources: SmokeResources): Promise<void> {
  const manager = new DapSessionManager();
  resources.manager = manager;
  for (let index = 0; index < target.cycles; index += 1) {
    const summary = await manager.launch({
      threadId: 'soak',
      program: target.program,
      cwd: target.cwd,
      customAdapter: { command: target.command, args: target.args },
      timeoutMs: target.requestTimeoutMs,
      processApproved: true,
    });
    if (summary.state !== 'stopped' && summary.state !== 'running') {
      throw new Error(`DAP 第 ${index + 1} 轮状态异常：${summary.state}`);
    }
    if (target.breakpointFile) {
      try {
        await manager.setBreakpoint(target.breakpointFile, target.breakpointLine, undefined, undefined, 'soak');
      } catch (error) {
        console.warn(`[soak-smoke] DAP 断点设置失败（目标可能不支持）：${previewError(error)}`);
      }
    }
    await manager.terminate('soak');
    if (manager.listSessions().length > 0) {
      throw new Error('DAP 终止后仍有活跃会话');
    }
    console.log(`[soak-smoke] DAP 周期 ${index + 1}/${target.cycles} 完成`);
  }
  const snapshot = manager.getReuseSnapshot();
  console.log(
    `[soak-smoke] DAP 复用统计 hit=${snapshot.counters.hit} miss=${snapshot.counters.miss}` +
      ` fallback=${snapshot.counters.fallback} timeout=${snapshot.counters.timeout}` +
      ` cleanup=${snapshot.counters.cleanup} idle=${snapshot.idleSessions}`,
  );
  await manager.terminateAll();
  if (manager.listSessions().length > 0 || manager.getIdleSessionCount() > 0) {
    throw new Error('DAP 释放后仍有残留会话');
  }
  if (manager.isIdleCleanupScheduled()) {
    throw new Error('DAP 释放后空闲清理定时器仍在运行');
  }
  console.log('[soak-smoke] DAP 真实适配器冒烟通过');
}

/** 主流程：未提供目标时明确跳过并返回 0 */
async function main(): Promise<number> {
  const cycles = Math.min(readPositiveInt('YUNA_IDE_SOAK_CYCLES', DEFAULT_CYCLES), 20);
  const requestTimeoutMs = readPositiveInt('YUNA_IDE_SOAK_REQUEST_TIMEOUT_MS', DEFAULT_REQUEST_TIMEOUT_MS);
  const idleTtlMs = readPositiveInt('YUNA_LSP_SOAK_IDLE_TTL_MS', 1500);
  const lspTarget = readLspTarget(cycles, requestTimeoutMs, idleTtlMs);
  const dapTarget = readDapTarget(cycles, requestTimeoutMs);
  if (!lspTarget && !dapTarget) {
    console.log(
      '[soak-smoke] 未提供真实目标，跳过（退出 0）。' +
        '设置 YUNA_LSP_SOAK_COMMAND 运行 LSP，或同时设置 YUNA_DAP_SOAK_PROGRAM 与 YUNA_DAP_SOAK_ADAPTER_COMMAND 运行 DAP。',
    );
    return 0;
  }

  const totalTimeoutMs = readPositiveInt('YUNA_IDE_SOAK_TOTAL_TIMEOUT_MS', DEFAULT_TOTAL_TIMEOUT_MS);
  const resources = new SmokeResources();
  const run = (async (): Promise<number> => {
    try {
      if (lspTarget) {
        console.log(`[soak-smoke] LSP 目标：${lspTarget.command} ${lspTarget.args.join(' ')}（${cycles} 轮）`);
        await runLspSmoke(lspTarget, resources);
      }
      if (dapTarget) {
        console.log(`[soak-smoke] DAP 目标：${dapTarget.command} ${dapTarget.args.join(' ')}（${cycles} 轮）`);
        await runDapSmoke(dapTarget, resources);
      }
      return 0;
    } catch (error) {
      console.error(`[soak-smoke] 失败：${error instanceof Error ? error.message : String(error)}`);
      return 1;
    }
  })();
  const timeout = new Promise<number>((resolve) => {
    setTimeout(() => {
      console.error(`[soak-smoke] 整体超时（${totalTimeoutMs}ms），开始清理`);
      resolve(124);
    }, totalTimeoutMs);
  });
  const code = await Promise.race([run, timeout]);
  await resources.dispose();
  return code;
}

void main()
  .then((code) => {
    process.exit(code);
  })
  .catch((error: unknown) => {
    console.error(`[soak-smoke] 未处理异常：${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
