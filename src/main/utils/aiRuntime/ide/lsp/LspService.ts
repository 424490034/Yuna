/**
 * LspService — 主进程 TypeScript Language Service worker 管理器
 *
 * 仿 InferenceServiceBase 模式：懒启动 worker、请求-响应 id 协议、
 * p-queue 并发 1、空闲回收（LS 热身慢，回收阈值放宽至 10 分钟）。
 * 提供 open/change/close 文档同步与 diagnostics/definition/hover/symbols 查询。
 */
import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { app } from 'electron';
import PQueue from 'p-queue';
import { aiLogger } from '../../../logger';
import { lspWorkerSource } from './lspWorkerSource';
import { createLspWarmTracker } from './lspWarmCore';
import type { LspDiagnosticsContext } from './lspDiagnosticsReadiness';
import { UNREADY_DIAGNOSTICS_CONTEXT } from './lspDiagnosticsReadiness';
/** 空闲回收阈值（毫秒；LS 冷启动代价高，10 分钟） */
const LSP_IDLE_TIMEOUT_MS = 10 * 60 * 1000;

/** 单请求超时（毫秒；worker 卡死自愈：超时即终止 worker，下次请求懒重启；导出供测试断言） */
export const LSP_REQUEST_TIMEOUT_MS = 30_000;

/**
 * warm 握手超时（毫秒）：worker 侧 warm 先应答再后台构建 program，握手本身轻量；
 * 仅约束握手往返，短超时避免预热感知被长构建拖住（导出供测试断言）
 */
export const LSP_WARM_TIMEOUT_MS = 5_000;

/** 交互类请求优先级（p-queue 高值先出队；定义/悬停等即时查询抢占排队中的后台诊断） */
const PRIORITY_INTERACTIVE = 10;
/** 后台类请求优先级（诊断/文档同步让位交互请求，避免程序构建长任务拖延跳转） */
const PRIORITY_BACKGROUND = 0;

/** 交互类操作集合（Ctrl+Click 跳转/悬停/符号查询等用户可感知路径） */
const INTERACTIVE_OPS = new Set(['definition', 'hover', 'references', 'implementation', 'documentSymbol', 'symbols']);
// info change/open/close 可被交互请求插队：worker 查询前有快照 mtime 失效检测（过期自动从磁盘
// 刷新），跳转不会读到陈旧内容；且 syncDocument 调用方均先落盘再入队，语义安全

/** 预解析 typescript 包入口绝对路径（主进程解析一次，规避 worker 内 pnpm 符号链接解析差异） */
function resolveTsMainPath(): string {
  // info 以当前模块为基准 createRequire（构建产物为 cjs，路径即 dist-electron 内真实文件）
  const requireFromHere = createRequire(__filename);
  return requireFromHere.resolve('typescript');
}

/** 单条诊断（形状与 workspaceRpc 对渲染层/agent 的输出契约一致） */
export interface LspDiagnostic {
  /** 1 起始行号 */
  line: number;
  /** 1 起始列号 */
  character: number;
  /** 诊断消息 */
  message: string;
  /** 严重级别 */
  severity: 'error' | 'warning' | 'information';
  /** TS 诊断码 */
  code?: number;
}

/** 定义跳转位置 */
export interface LspLocation {
  /** 工作区相对路径 */
  path: string;
  /** 1 起始行号 */
  line: number;
  /** 1 起始列号 */
  character: number;
}

/** 悬停提示 */
export interface LspHover {
  /** 类型/符号展示文本 */
  display: string;
  /** 文档注释 */
  documentation: string;
}

/** 符号命中 */
export interface LspSymbolItem {
  /** 符号名 */
  name: string;
  /** 工作区相对路径 */
  path: string;
  /** 1 起始行号 */
  line: number;
  /** 符号种类（function/class/interface/...） */
  kind: string;
}

/** 诊断报告（诊断条目 + 工程上下文；上下文供调用方判定可信度） */
export interface LspDiagnosticsReport {
  /** 诊断条目（语法 + 语义） */
  diagnostics: LspDiagnostic[];
  /** 工程上下文（worker 未上报时按未就绪兜底，宁可静默不可误报） */
  context: LspDiagnosticsContext;
  /** 预热窗口快速路径标记（仅预热中请求返回 true；此时 diagnostics 恒为空数组） */
  warming?: boolean;
}

/** worker 响应统一形状 */
interface LspWorkerResponse {
  type: 'result' | 'error';
  id: string;
  diagnostics?: LspDiagnostic[];
  locations?: LspLocation[];
  hover?: LspHover | null;
  items?: LspSymbolItem[];
  ok?: boolean;
  message?: string;
  /** 诊断请求随附的工程上下文 */
  context?: LspDiagnosticsContext;
}

/** 待处理请求 */
interface Pending {
  resolve: (value: LspWorkerResponse) => void;
  reject: (err: Error) => void;
}

/** 请求可选参数 */
interface RequestOptions {
  /** 自定义超时毫秒数（未指定用常规 30s；warm 握手用短超时） */
  timeoutMs?: number;
}

/**
 * TypeScript Language Service worker 管理器（单例）
 */
class LspService {
  private worker: Worker | null = null;
  private readonly pending = new Map<string, Pending>();
  private readonly queue = new PQueue({ concurrency: 1 });
  private idSeq = 0;
  private idleTimer: NodeJS.Timeout | null = null;
  private readonly logger = aiLogger;
  /** 预热状态追踪（单飞/超时重触发/失败退避；worker 回收即重置，下次触发回冷重热） */
  private readonly warmTracker = createLspWarmTracker();

  /** 确保 worker 已启动（懒启动；init 握手注入 appPath 供 createRequire 定位 typescript） */
  private ensureWorker(): Worker {
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(lspWorkerSource, {
      eval: true,
      workerData: { appPath: app.getAppPath(), tsMainPath: resolveTsMainPath() },
    });
    worker.unref();
    worker.on('message', (msg: LspWorkerResponse) => {
      const pending = this.pending.get(msg.id);
      if (!pending) {
        return;
      }
      this.pending.delete(msg.id);
      if (msg.type === 'error') {
        pending.reject(new Error(msg.message || 'lsp worker error'));
      } else {
        pending.resolve(msg);
      }
    });
    worker.on('error', (err) => {
      if (this.worker !== worker) return;
      this.worker = null;
      // info worker 已亡：预热状态失效，下次触发重新预热
      this.warmTracker.reset();
      this.failAll(err);
    });
    worker.on('exit', (code) => {
      if (this.worker !== worker) return;
      this.worker = null;
      // info worker 已亡：预热状态失效，下次触发重新预热
      this.warmTracker.reset();
      if (code !== 0) {
        this.logger.error(`[ide-lsp] worker 异常退出: code=${code}`);
      }
      this.failAll(new Error(`lsp worker exited (code ${code})`));
    });
    this.worker = worker;
    this.logger.info('[ide-lsp] worker 已启动');
    return worker;
  }

  /** 全部挂起请求失败（worker 崩溃/退出时） */
  private failAll(err: Error): void {
    for (const [, pending] of this.pending) {
      pending.reject(err);
    }
    this.pending.clear();
  }

  /** 发送请求（队列串行 + 交互优先级 + 空闲回收调度；opts 仅透传超时分层） */
  private async request(
    op: string,
    params: Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<LspWorkerResponse> {
    this.clearIdleTimer();
    try {
      const result = await this.queue.add(
        () => this.requestNow(op, params, opts),
        // info 交互优先：定义/悬停排队时插到后台诊断之前（诊断首查构建 program 可达数秒，
        // 串行队列会让 Ctrl+Click 跳转跟着卡顿；已执行中的诊断仍需等待，属单 worker 边界）
        { priority: INTERACTIVE_OPS.has(op) ? PRIORITY_INTERACTIVE : PRIORITY_BACKGROUND }
      );
      if (!result) {
        throw new Error('lsp request queue did not return a result');
      }
      return result;
    } finally {
      this.scheduleIdleRelease();
    }
  }

  /** 立即发送（懒启动 worker + id 关联 + 请求超时自愈；opts.timeoutMs 分层超时） */
  private requestNow(
    op: string,
    params: Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<LspWorkerResponse> {
    const worker = this.ensureWorker();
    const id = String(++this.idSeq);
    // info 超时分层：默认 30s 自愈；warm 握手等轻量请求用短超时（worker 先应答后干活，握手不会长挂）
    const timeoutMs = opts?.timeoutMs ?? LSP_REQUEST_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      // info 请求超时兜底（独立子进程的隔离性补偿）：worker 卡死会让串行队列
      // 恒非空、空闲回收永不触发、全部 LSP 工具永久挂起——超时即终止 worker，下次请求懒重启
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.logger.error(`[ide-lsp] 请求超时，终止 worker 自愈: op=${op}`);
        void this.terminate().catch(() => undefined);
        reject(new Error(`lsp request timeout: ${op}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      worker.postMessage({ type: 'req', id, op, ...params });
    });
  }

  /** 空闲回收调度（无挂起任务时定时终止 worker） */
  private scheduleIdleRelease(): void {
    if (!this.worker || this.queue.pending > 0 || this.queue.size > 0) {
      return;
    }
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      void this.terminate().catch(() => undefined);
    }, LSP_IDLE_TIMEOUT_MS);
    this.idleTimer.unref();
  }

  private clearIdleTimer(): void {
    if (!this.idleTimer) return;
    clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  /** 同步文档（open/change：内容缺失时 worker 从磁盘读） */
  async syncDocument(root: string, relPath: string, content?: string): Promise<void> {
    await this.request('change', { root, relPath, content });
  }

  /** 关闭文档（释放快照） */
  async closeDocument(root: string, relPath: string): Promise<void> {
    await this.request('close', { root, relPath });
  }

  /**
   * 预热工作区语言服务（幂等单飞；worker 侧先应答握手再后台预构建 program，
   * program 常驻后首查/跳转/诊断均为增量查询——与语言服务常驻进程语义一致）
   * 失败静默并进入退避；供「打开工作区」与「轮次兜底」触发，调用方 fire-and-forget
   */
  async warm(root: string): Promise<void> {
    if (!root || !this.warmTracker.beginWarm(root)) {
      return;
    }
    try {
      // info warm 握手短超时：worker 先应答后干活，握手仅约束 tsconfig/LS 初始化往返
      await this.request('warm', { root }, { timeoutMs: LSP_WARM_TIMEOUT_MS });
      this.warmTracker.settleWarm(root, true);
    } catch {
      // info 预热失败静默（退避窗口内不再反复触发；实际查询仍走既有的懒启动/超时自愈路径）
      this.warmTracker.settleWarm(root, false);
    }
  }

  /** 是否处于预热窗口内（agent 诊断快速弱提示的判定依据） */
  isWarming(root: string): boolean {
    return this.warmTracker.isWarming(root);
  }

  /** 查询诊断（语法 + 语义；仅返回条目，兼容既有调用方） */
  async diagnostics(root: string, relPath: string): Promise<LspDiagnostic[]> {
    return (await this.diagnosticsReport(root, relPath)).diagnostics;
  }

  /**
   * 查询诊断报告（条目 + 工程上下文；调用方据此判定可信度并决定是否回注）
   * opts.fastFailWhenWarming：预热窗口内不等队列直接返回 warming 标记（调用方输出弱提示引导稍后重试）
   */
  async diagnosticsReport(
    root: string,
    relPath: string,
    opts?: { fastFailWhenWarming?: boolean },
  ): Promise<LspDiagnosticsReport> {
    if (opts?.fastFailWhenWarming && this.warmTracker.isWarming(root)) {
      return { diagnostics: [], context: UNREADY_DIAGNOSTICS_CONTEXT, warming: true };
    }
    const r = await this.request('diagnostics', { root, relPath });
    return {
      diagnostics: r.diagnostics ?? [],
      context: r.context ?? UNREADY_DIAGNOSTICS_CONTEXT,
    };
  }

  /** 查询跳转定义 */
  async definition(root: string, relPath: string, line: number, character: number): Promise<LspLocation[]> {
    const r = await this.request('definition', { root, relPath, line, character });
    return r.locations ?? [];
  }

  /** 查询引用（getReferencesAtPosition） */
  async references(root: string, relPath: string, line: number, character: number): Promise<LspLocation[]> {
    const r = await this.request('references', { root, relPath, line, character });
    return r.locations ?? [];
  }

  /** 查询实现（getImplementationAtPosition） */
  async implementation(root: string, relPath: string, line: number, character: number): Promise<LspLocation[]> {
    const r = await this.request('implementation', { root, relPath, line, character });
    return r.locations ?? [];
  }

  /** 查询悬停提示 */
  async hover(root: string, relPath: string, line: number, character: number): Promise<LspHover | null> {
    const r = await this.request('hover', { root, relPath, line, character });
    return r.hover ?? null;
  }

  /** 查询项目符号 */
  async symbols(root: string, query: string, limit = 60): Promise<LspSymbolItem[]> {
    const r = await this.request('symbols', { root, query, limit });
    return r.items ?? [];
  }

  /** 查询文件内符号（documentSymbol：navigation tree，name/line/kind/container） */
  async documentSymbol(root: string, relPath: string, limit = 60): Promise<LspSymbolItem[]> {
    const r = await this.request('documentSymbol', { root, relPath, limit });
    return (r.items ?? []) as LspSymbolItem[];
  }

  /** 终止 worker（空闲回收 / 关停） */
  async terminate(): Promise<void> {
    this.clearIdleTimer();
    if (!this.worker) return;
    const worker = this.worker;
    this.worker = null;
    // info worker 回收：预热状态失效，下次触发重新预热
    this.warmTracker.reset();
    this.failAll(new Error('lsp service terminated'));
    await worker.terminate();
    this.logger.info('[ide-lsp] worker 已回收');
  }
}

/** 全局单例（进程内共享同一 LanguageService） */
export const lspService = new LspService();
