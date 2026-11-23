// info IDE 常驻 Bun worker 入口：经 stdin/stdout JSONL RPC 驱动 IDE 上游工具与能力工具
// info 由 scripts/bundle-ide-tool.mjs 打包到 build/ide/dist/ide-tool-worker.js（bun build --target=bun）
// info 仅支持捆绑 Bun 执行（EditTool 读 Bun.env、bun:sqlite、import with type:text 均 Bun 专属）
// info 协议见 ../protocol.ts（与主进程共用类型与编解码）
// info 帧处理逻辑见 ideToolWorkerRuntime.ts（无进程副作用，便于单测）
// info 本入口同时是「worker 宿主入口」：以 argv 选择器派发到上游独立 worker 模块，
// info 使标签页运行时与桌面会话真正运行在独立进程（堆与崩溃均与本 worker 隔离）

import { parentPort } from 'node:worker_threads';

import { VERSION } from '@oh-my-pi/pi-coding-agent';
import {
  declareWorkerHostEntry,
  installWorkerInbox,
  isWorkerHostSelector,
} from '@oh-my-pi/pi-utils/worker-host';

import {
  encodeOmpFrame,
  isMainToWorkerFrame,
  IdeToolJsonlParser,
  type IdeToolMainToWorkerFrame,
  type IdeToolWorkerToMainFrame,
} from '../protocol';

import { createWorkerRuntime } from './ideToolWorkerRuntime';
import { disposeYunaBrowserRelay } from './browserRelayHost';

/** 上游标签页 worker 选择器（与上游 CLI 派发同构） */
const TAB_WORKER_SELECTOR = '__omp_worker_tab';

/** 上游电脑操作 worker 选择器（与上游 CLI 派发同构） */
const COMPUTER_WORKER_SELECTOR = '__omp_worker_computer';

/** 守护进程选择器（新旧版本入口名） */
const DAEMON_SELECTORS = new Set(['__omp_worker_daemon', '__omp_worker_daemon_broker']);

/** 上游 browser-relay 子命令（broker 以非 worker 选择器形式拉起） */
const BROWSER_RELAY_ARG = 'browser-relay';

/** JS 求值隔离内核的选择器（上游以本进程入口 + argv 选择器拉起独立线程） */
const JS_EVAL_WORKER_SELECTOR = '__omp_worker_js_eval';

/** 默认 relay 端口（与 OMP relay 默认值一致） */
const DEFAULT_BROWSER_RELAY_PORT = 9224;

/**
 * 以 argv 选择器派发到上游独立 worker 模块。
 * 返回 true 表示本进程已作为该 worker 启动（调用方须停止 IDE worker 主流程）。
 */
async function dispatchWorkerSelector(): Promise<boolean> {
  const selector = Bun.argv.find((value) => isWorkerHostSelector(value));
  const relayIndex = Bun.argv.indexOf(BROWSER_RELAY_ARG);
  if (!selector && relayIndex < 0) {
    return false;
  }
  // info 父进程可能在 worker handler 绑定前已同步投递 init：先装缓冲收件箱再动态导入 worker 模块
  if (parentPort) {
    installWorkerInbox(parentPort);
  }
  if (relayIndex >= 0) {
    const portIndex = Bun.argv.indexOf('--port', relayIndex + 1);
    const parsedPort = portIndex >= 0 ? Number(Bun.argv[portIndex + 1]) : NaN;
    const port =
      Number.isInteger(parsedPort) && parsedPort > 0
        ? parsedPort
        : DEFAULT_BROWSER_RELAY_PORT;
    const { runBrowserRelayCommand } = await import(
      '@oh-my-pi/pi-coding-agent/cli/browser-relay-cli'
    );
    process.stderr.write(
      `[ide-tool-worker][dispatch] browser-relay 启动 (port=${port})\n`,
    );
    await runBrowserRelayCommand({ action: 'serve', port, group: true });
    return true;
  }
  process.stderr.write(`[ide-tool-worker][dispatch] 派发到 ${selector}\n`);
  if (selector === JS_EVAL_WORKER_SELECTOR) {
    // info 求值内核线程：模块求值即接管 parentPort，随后不再返回主 RPC 循环
    await import('@oh-my-pi/pi-coding-agent/eval/js/worker-entry');
    process.stderr.write('[ide-tool-worker][dispatch] JS 求值内核线程已接管\n');
    return true;
  }
  if (selector === TAB_WORKER_SELECTOR) {
    await import('@oh-my-pi/pi-coding-agent/tools/browser/tab-worker-entry');
    process.stderr.write('[ide-tool-worker][dispatch] 标签页 worker 模块已求值\n');
    return true;
  }
  if (selector === COMPUTER_WORKER_SELECTOR) {
    const { startComputerWorker } = await import(
      '@oh-my-pi/pi-coding-agent/tools/computer/worker-entry'
    );
    startComputerWorker();
    process.stderr.write('[ide-tool-worker][dispatch] 电脑操作 worker 已启动\n');
    return true;
  }
  if (selector !== undefined && DAEMON_SELECTORS.has(selector)) {
    return startDaemonHost(selector === '__omp_worker_daemon');
  }
  return false;
}

/**
 * 启动上游守护进程宿主。
 * 依据选择器优先尝试对应入口，失败后回退另一入口；
 * 两个入口都不存在时明确报错，避免把守护进程误当主 worker 启动。
 */
async function startDaemonHost(preferNew: boolean): Promise<boolean> {
  let lastError: unknown;
  const tryNew = async (): Promise<boolean> => {
    try {
      const { startDaemonFromEnvironment } = await import(
        '@oh-my-pi/pi-coding-agent/daemon/server'
      );
      process.stderr.write('[ide-tool-worker][dispatch] daemon host 启动\n');
      await startDaemonFromEnvironment();
      return true;
    } catch (error) {
      lastError = error;
      return false;
    }
  };
  const tryOld = async (): Promise<boolean> => {
    try {
      const { startDaemonBrokerFromEnvironment } = await import(
        '@oh-my-pi/pi-coding-agent/launch/broker'
      );
      process.stderr.write('[ide-tool-worker][dispatch] daemon broker 启动\n');
      await startDaemonBrokerFromEnvironment();
      return true;
    } catch (error) {
      lastError = error;
      return false;
    }
  };
  if (preferNew ? await tryNew() : await tryOld()) return true;
  if (preferNew ? await tryOld() : await tryNew()) return true;
  process.stderr.write(`[ide-tool-worker][dispatch] daemon 入口全部不可用: ${String(lastError)}\n`);
  process.exitCode = 1;
  return true;
}

/** 向主进程写一帧（stdout 仅承载 JSONL，其余诊断一律走 stderr） */
function send(frame: IdeToolWorkerToMainFrame): void {
  process.stdout.write(encodeOmpFrame(frame));
}

/** yuna lsp overrides 环境变量键（主进程 spawn 时注入，JSON 扁平形状） */
const LSP_OVERRIDES_ENV_KEY = 'YUNA_LSP_OVERRIDES';

/** 从环境变量读取 yuna lsp overrides（解析失败返回 undefined，保持 omp 默认值） */
function readLspOverridesFromEnv(): import('./lspCapability').YunaLspOverrides | undefined {
  const raw = Bun.env[LSP_OVERRIDES_ENV_KEY];
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as import('./lspCapability').YunaLspOverrides;
  } catch {
    process.stderr.write(`[ide-tool-worker][lsp] overrides 环境变量解析失败，忽略\n`);
    return undefined;
  }
}

/** 主循环：stdin 字节流 → 流式解码 → 逐帧分发 */
async function main(): Promise<void> {
  const decoder = new TextDecoder('utf-8');
  const parser = new IdeToolJsonlParser<IdeToolMainToWorkerFrame>((reason) => {
    process.stderr.write(`[ide-tool-worker][corrupt-frame] ${reason}\n`);
  });
  for await (const chunk of Bun.stdin.stream()) {
    const text = decoder.decode(chunk, { stream: true });
    for (const frame of parser.push(text)) {
      if (isMainToWorkerFrame(frame)) runtime.dispatch(frame);
      else process.stderr.write(`[ide-tool-worker][bad-frame] ${JSON.stringify(frame).slice(0, 200)}\n`);
    }
  }
}

/** worker 运行时（帧分发与会话管理） */
const runtime = createWorkerRuntime(send, readLspOverridesFromEnv);

// info 入口自调度：命中选择器时本进程即该 worker（不启动 IDE worker 主流程）
// info 声明 worker 宿主入口：浏览器共享 daemon / relay 依赖上游 spawn 点重入本入口
if (import.meta.main) {
  declareWorkerHostEntry();
}

const dispatched = await dispatchWorkerSelector();

if (!dispatched) {
  // info 启动即发握手帧（版本 + 工具清单），主进程以此为就绪标记
  send({ type: 'ready', ideToolVersion: VERSION, tools: runtime.readyTools() });
  // info 内核 LSP：按 overrides 接线共享开关（mux 客户端路径；首次 getOrCreateClient 前生效）
  runtime.getLspCapability().activate();
  // info 退出清理：关停全部语言服务器进程并释放浏览器 relay 定时器/单飞状态
  process.on('beforeExit', () => {
    void runtime.getLspCapability().dispose();
    disposeYunaBrowserRelay();
  });
  void main().catch((error: unknown) => {
    process.stderr.write(`[ide-tool-worker][fatal] ${String(error)}\n`);
    process.exit(1);
  });
}
