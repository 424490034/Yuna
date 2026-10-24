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

/** 上游标签页 worker 选择器（与上游 CLI 派发同构） */
const TAB_WORKER_SELECTOR = '__omp_worker_tab';

/** 上游电脑操作 worker 选择器（与上游 CLI 派发同构） */
const COMPUTER_WORKER_SELECTOR = '__omp_worker_computer';

/**
 * 以 argv 选择器派发到上游独立 worker 模块。
 * 返回 true 表示本进程已作为该 worker 启动（调用方须停止 IDE worker 主流程）。
 */
async function dispatchWorkerSelector(): Promise<boolean> {
  const selector = Bun.argv.find((value) => isWorkerHostSelector(value));
  if (!selector) {
    return false;
  }
  // info 父进程可能在 worker handler 绑定前已同步投递 init：先装缓冲收件箱再动态导入 worker 模块
  if (parentPort) {
    installWorkerInbox(parentPort);
  }
  process.stderr.write(`[ide-tool-worker][dispatch] 派发到 ${selector}\n`);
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
  return false;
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
// info 不声明 worker 宿主入口（workerHostEntry）：置位该标志会让浏览器切到需要 daemon
// info broker 的共享浏览器路径，而 IDE 是无 broker 的嵌入式宿主（上游为这类宿主保留
// info 进程内自起路径）；电脑操作 worker 由自建工厂以本入口直接拉起，不依赖该标志
const dispatched = await dispatchWorkerSelector();

if (!dispatched) {
  // info 启动即发握手帧（版本 + 工具清单），主进程以此为就绪标记
  send({ type: 'ready', ideToolVersion: VERSION, tools: runtime.readyTools() });
  // info 内核 LSP：按 overrides 接线共享开关（mux 客户端路径；首次 getOrCreateClient 前生效）
  runtime.getLspCapability().activate();
  // info 退出清理：关停全部语言服务器进程（正常退出与 Ctrl+C 同路径）
  process.on('beforeExit', () => {
    void runtime.getLspCapability().dispose();
  });
  void main().catch((error: unknown) => {
    process.stderr.write(`[ide-tool-worker][fatal] ${String(error)}\n`);
    process.exit(1);
  });
}
