/**
 * 主进程共享纹理呈现器：承载宿主帧接收、Electron 导入缓存、渲染层传输与清理代际。
 * 宿主帧到达原生 ingress 后由本模块接管并转入渲染层；能力与适配器查询由宿主服务直接调用。
 */
import { app, sharedTexture, type BrowserWindow } from 'electron';
import type {
  SharedTextureHostLink,
  SharedTextureHostRequest,
  SharedTextureIngress,
  SharedTextureIngressBindings,
  SharedTextureIngressEvent,
  SharedTextureIngressReply,
  SharedTextureMainCapabilities,
  SharedTextureRendererImport,
  SharedTextureResetOptions,
  SentSharedTexture,
  SentSharedTextureSettlement,
} from './types';
import { SharedTextureImportCache, type SharedTextureImportLease } from './importCache';
import { probeSharedTexture } from './probe';
import { sendSharedTexture } from './transfer';

/** 呈现窗口最小接口 */
type PresentationWindow = {
  /** 窗口是否已销毁 */
  isDestroyed(): boolean;
  /** 窗口主 webContents 最小接口 */
  webContents: Pick<BrowserWindow['webContents'], 'isDestroyed' | 'mainFrame'>;
};
/** 帧事件类型 */
type FrameEvent = Extract<SharedTextureIngressEvent, { type: 'frame' }>;
/** 单个 Host 进程打开的 ingress 记录 */
interface OpenIngress {
  /** Host 进程 pid */
  readonly pid: number;
  /** ingress 绑定操作面 */
  readonly bindings: SharedTextureIngressBindings;
  /** 打开的 ingress */
  readonly ingress: SharedTextureIngress;
  /** 该 Host 呈现纹理的导入缓存 */
  readonly imports: SharedTextureImportCache;
  /** 终止性错误（下一次能力查询将替换 ingress） */
  failed: Error | undefined;
  /** 关闭 Promise（开始关闭后主进程不再回复） */
  closing: Promise<void> | undefined;
}
/** 当前 GPU 进程代际下进行中的适配器探测 */
interface AdapterProbe {
  /** GPU 代际号 */
  readonly gpu: number;
  /** 终止控制器 */
  readonly controller: AbortController;
  /** 探测结果 Promise */
  readonly result: Promise<string | null>;
}
/** 单帧在途展示（渲染层回执编号对应句柄与导入租约） */
interface Presentation {
  /** 已发送纹理句柄 */
  readonly sent: SentSharedTexture;
  /** 导入租约 */
  readonly lease: SharedTextureImportLease;
}

/** 与 hop 插件限制一致的未结算帧上限 */
const MAX_PRESENTATIONS = 128;

/** 将未知错误转为 Error 实例 */
function errorOf(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/** 解析渲染层导入结果 */
function parseRendererImport(value: unknown): SharedTextureRendererImport {
  if (typeof value === 'object' && value !== null) {
    if ('syncToken' in value && typeof value.syncToken === 'string') {
      return { syncToken: value.syncToken };
    }
    if ('error' in value && typeof value.error === 'string') {
      if ('invalidated' in value && value.invalidated === true) {
        return { error: value.error, invalidated: true };
      }
      return { error: value.error };
    }
  }
  return { error: '无效的渲染层导入结果' };
}

/** 穷尽检查辅助 */
function assertNever(value: never): never {
  throw new Error(`未知分支: ${String(value)}`);
}

/**
 * 单窗口的单 Host 共享纹理呈现入口。ingress 与 Host 同寿：
 * 窗口级事件只清理已发送纹理，新 Host 或 dispose 才替换/关闭 ingress。
 */
export class DesktopSharedTexturePresenter {
  /** 已加载 ingress 绑定或加载错误 */
  private bindings: { native: SharedTextureIngressBindings } | { error: Error } | undefined;
  /** 当前打开的 ingress 记录 */
  private ingress: OpenIngress | undefined;
  /** 已发送给渲染层但尚未收到释放的纹理（按渲染层回执编号索引） */
  private readonly sent = new Map<number, Presentation>();
  /** 进行中的操作集合 */
  private readonly operations = new Set<Promise<unknown>>();
  /** 正在执行的清理 Promise */
  private resetting: Promise<void> | undefined;
  /** 页面代际：每次文档级清理递增，跨清理的能力查询会失败 */
  private page = 0;
  /** GPU 代际：GPU 退出清理与 dispose 递增，旧探测结果失效 */
  private gpu = 0;
  /** 当前 GPU 代际下探测到的合成器适配器 LUID */
  private adapter: { readonly gpu: number; readonly luid: string } | undefined;
  /** 进行中的适配器探测 */
  private adapterProbe: AdapterProbe | undefined;
  /** 下一个渲染层回执编号 */
  private nextReceipt = 0;
  /** 已受理但尚未结算的帧数量 */
  private presenting = 0;

  /**
   * @param window - 当前呈现窗口提供器
   * @param hopAddon - 宿主加载的 hop 插件路径
   * @param loadIngress - 加载 ingress 插件的函数（首次能力/适配器查询时调用一次）
   */
  constructor(
    private readonly window: () => PresentationWindow | undefined,
    private readonly hopAddon: string,
    private readonly loadIngress: () => SharedTextureIngressBindings,
  ) {}

  /**
   * 分派宿主控制请求；渲染层无法访问这些操作。
   * @param request - 宿主请求
   * @param host - 发起请求的 Host 身份
   * @returns 能力信息或适配器读数；清理期间拒绝
   */
  request(request: SharedTextureHostRequest, host: SharedTextureHostLink): Promise<unknown> {
    if (this.resetting !== undefined) {
      return Promise.reject(new Error('共享纹理正在关闭'));
    }
    return this.track(this.dispatch(request, host));
  }

  /** 跟踪异步操作直到完成 */
  private async track<T>(operation: Promise<T>): Promise<T> {
    this.operations.add(operation);
    try {
      return await operation;
    } finally {
      this.operations.delete(operation);
    }
  }

  /** 分派具体控制操作 */
  private async dispatch(request: SharedTextureHostRequest, host: SharedTextureHostLink): Promise<unknown> {
    switch (request.op) {
      case 'capabilities':
        return this.capabilities(host);
      case 'adapter-luid':
        return this.adapterLuid(request.timeoutMs);
      default:
        return assertNever(request);
    }
  }

  /** 每次查询都重新读取当前支持状态（GPU 崩溃后 Chromium 可能退回软件合成） */
  private support(): { reason: string } | { bindings: SharedTextureIngressBindings } {
    if (process.platform !== 'win32' && process.platform !== 'darwin') {
      return { reason: 'unsupported-platform' };
    }
    if (!app.getGPUFeatureStatus().gpu_compositing.startsWith('enabled')) {
      return { reason: 'gpu-compositing-disabled' };
    }
    if (typeof sharedTexture.subtle.importSharedTexture !== 'function') {
      return { reason: 'electron-shared-texture-unavailable' };
    }
    // 已加载的 ingress 绑定
    const bindings = this.loaded();
    if ('error' in bindings) {
      return { reason: `ingress-unavailable: ${bindings.error.message}` };
    }
    return { bindings: bindings.native };
  }

  /** 返回能力信息并在需要时打开/替换 ingress */
  private async capabilities(host: SharedTextureHostLink): Promise<SharedTextureMainCapabilities> {
    // 当前主进程 pid
    const pid = process.pid;
    // 当前支持状态
    const support = this.support();
    if ('reason' in support) {
      return { supported: false, reason: support.reason, pid };
    }
    if (this.ingress !== undefined && (this.ingress.pid !== host.pid || this.ingress.failed !== undefined)) {
      // 记录替换前页面代际
      const page = this.page;
      await this.closeIngress();
      if (page !== this.page) {
        throw new Error('共享纹理在 ingress 替换期间被重置');
      }
    }
    if (this.ingress === undefined) {
      // 新 ingress 记录（延迟回填供同步回调读取）
      const recordHolder: { current?: OpenIngress } = {};
      // 打开的 ingress
      let ingress: SharedTextureIngress;
      try {
        ingress = support.bindings.open(host.pid, (event) => {
          if (recordHolder.current !== undefined) {
            this.receive(recordHolder.current, event);
          }
        });
      } catch (error) {
        return { supported: false, reason: `ingress-unavailable: ${errorOf(error).message}`, pid };
      }
      // 新建导入缓存
      const imports = new SharedTextureImportCache(
        support.bindings,
        (info) => sharedTexture.subtle.importSharedTexture(info),
      );
      const record: OpenIngress = {
        pid: host.pid,
        bindings: support.bindings,
        ingress,
        imports,
        failed: undefined,
        closing: undefined,
      };
      recordHolder.current = record;
      this.ingress = record;
    }
    return {
      supported: true,
      pid,
      hop: { addon: this.hopAddon },
      ingress: { endpoint: this.ingress.ingress.endpoint },
    };
  }

  /**
   * 读取 Chromium Windows 合成器纹理所属适配器；同一 GPU 代际内缓存结果与进行中的探测。
   * @param timeoutMs - 探测截止毫秒数
   * @returns 适配器 LUID 文本或 null
   */
  private async adapterLuid(timeoutMs: number): Promise<string | null> {
    if (process.platform !== 'win32') {
      return null;
    }
    // 当前支持状态
    const support = this.support();
    if ('reason' in support) {
      throw new Error(`共享纹理不可用: ${support.reason}`);
    }
    if (this.adapter?.gpu === this.gpu) {
      return this.adapter.luid;
    }
    if (this.adapterProbe?.gpu === this.gpu) {
      return this.adapterProbe.result;
    }
    // 探测开始时的 GPU 代际
    const gpu = this.gpu;
    // 探测中止控制器
    const controller = new AbortController();
    // 探测结果
    const result = this.readAdapter(gpu, timeoutMs, controller.signal, support.bindings).finally(() => {
      if (this.adapterProbe?.controller === controller) {
        this.adapterProbe = undefined;
      }
    });
    this.adapterProbe = { gpu, controller, result };
    return result;
  }

  /** 导出一个合成器纹理、读取正文适配器并立即释放纹理 */
  private async readAdapter(
    gpu: number,
    timeoutMs: number,
    signal: AbortSignal,
    bindings: SharedTextureIngressBindings,
  ): Promise<string | null> {
    // 导出的合成器纹理
    const texture = await probeSharedTexture(timeoutMs, signal);
    if (texture === null) {
      return null;
    }
    // 适配器 LUID
    let luid: string | null;
    try {
      luid = bindings.adapterLuid(texture.ntHandle);
    } finally {
      texture.release();
    }
    // 探测期间 GPU 进程退出后丢弃旧结果
    if (gpu !== this.gpu) {
      return null;
    }
    if (luid !== null) {
      this.adapter = { gpu, luid };
    }
    return luid;
  }

  /** 懒加载 ingress 插件；失败时记录错误并报告不可用 */
  private loaded(): { native: SharedTextureIngressBindings } | { error: Error } {
    if (this.bindings === undefined) {
      try {
        this.bindings = { native: this.loadIngress() };
      } catch (error) {
        this.bindings = { error: errorOf(error) };
      }
    }
    return this.bindings;
  }

  /** 处理 ingress 事件（帧或终止错误） */
  private receive(record: OpenIngress, event: SharedTextureIngressEvent): void {
    switch (event.type) {
      case 'frame':
        this.frame(record, event);
        return;
      case 'error': {
        record.failed = new Error(`共享纹理 ingress 失败: ${event.text}`);
        // 已发送纹理仍通过 Electron 结算，回复被丢弃
        void this.track(this.closeRecord(record)).catch((closeError: unknown) => {
          console.error('共享纹理 ingress 关闭失败', closeError);
        });
        return;
      }
      default:
        return assertNever(event);
    }
  }

  /** 向 Host 写回复（ingress 关闭中则丢弃） */
  private reply(record: OpenIngress, requestId: number, reply: SharedTextureIngressReply): void {
    if (record.closing === undefined) {
      record.ingress.reply(requestId, reply);
    }
  }

  /** 受理一帧或拒绝并立即释放引用 */
  private frame(record: OpenIngress, event: FrameEvent): void {
    // 解构帧字段
    const { requestId, handle, width, height, pixelFormat, metadata } = event;
    /** 拒绝帧 */
    const refuse = (error: string, releaseHandle = true): void => {
      if (releaseHandle) {
        record.bindings.release(handle);
      }
      this.reply(record, requestId, { kind: 'failed', error, referenceKept: false });
    };
    if (record !== this.ingress) {
      refuse('共享纹理 ingress 已关闭');
      return;
    }
    if (this.resetting !== undefined) {
      refuse('共享纹理正在关闭');
      return;
    }
    if (this.presenting >= MAX_PRESENTATIONS) {
      refuse('共享纹理展示数量达到上限');
      return;
    }
    // 当前呈现窗口
    const window = this.window();
    if (window === undefined || window.isDestroyed() || window.webContents.isDestroyed()) {
      refuse('共享纹理窗口不可用');
      return;
    }
    // 导入租约
    let lease: SharedTextureImportLease;
    try {
      lease = record.imports.acquire(handle, { width, height, pixelFormat });
    } catch (error) {
      // 导入缓存已先释放句柄，这里不再重复释放
      refuse(errorOf(error).message, false);
      return;
    }
    this.presenting++;
    // 传输 Promise（延迟回填供结算回调读取）
    const deliveryHolder: { current?: Promise<void> } = {};
    // 早于传输创建的结算结果
    let early: SentSharedTextureSettlement | undefined;
    /** 帧结算回调 */
    const settle = (settlement: SentSharedTextureSettlement): void => {
      this.presenting--;
      lease.release();
      const activeDelivery = deliveryHolder.current;
      if (activeDelivery === undefined) {
        early = settlement;
        return;
      }
      // 传输结算不晚于纹理结算，投递回复先于结算回复
      void activeDelivery.then(() => {
        this.reply(record, requestId, { kind: settlement });
      });
    };
    const delivery = this.deliver(window, metadata, lease, settle);
    deliveryHolder.current = delivery;
    void delivery.then(
      () => {
        this.reply(record, requestId, { kind: 'delivered' });
      },
      (error: unknown) => {
        this.reply(record, requestId, { kind: 'failed', error: errorOf(error).message, referenceKept: true });
      },
    );
    if (early !== undefined) {
      // 传输前已结算的结果在投递完成后回复
      const settlement = early;
      void delivery.then(() => {
        this.reply(record, requestId, { kind: settlement });
      });
    }
  }

  /** 将已受理帧的导入转移到渲染层 */
  private deliver(
    window: PresentationWindow,
    metadata: string,
    lease: SharedTextureImportLease,
    settle: (settlement: SentSharedTextureSettlement) => void,
  ): Promise<void> {
    // 本次展示回执编号
    const receipt = ++this.nextReceipt;
    // 当前展示状态
    const state = { settled: false };
    // 已发送句柄
    const sent = sendSharedTexture(window.webContents.mainFrame, receipt, lease.imported, metadata, (settlement) => {
      state.settled = true;
      this.sent.delete(receipt);
      settle(settlement);
    });
    // 立即失败的发送已同步结算
    if (!state.settled) {
      this.sent.set(receipt, { sent, lease });
    }
    return sent.delivered;
  }

  /** 应用渲染层返回的导入结果 */
  rendererImported(id: number, result: unknown): void {
    // 对应展示
    const presentation = this.sent.get(id);
    if (presentation === undefined) {
      return;
    }
    // 解析后的导入结果
    const parsed = parseRendererImport(result);
    if ('syncToken' in parsed) {
      presentation.lease.delivered(parsed);
    }
    presentation.sent.imported(parsed);
  }

  /** 记录渲染层已释放纹理 */
  rendererReleased(id: number): void {
    this.sent.get(id)?.sent.released();
  }

  /** 窗口级清理：开启新页面代际、中止探测、以 invalidated 结算已发送纹理并清空导入 */
  reset(options: SharedTextureResetOptions = {}): Promise<void> {
    return this.settle(false, options.gpuProcessGone === true);
  }

  /** 宿主级清理：执行 reset、遗忘适配器并关闭 ingress */
  dispose(): Promise<void> {
    return this.settle(true, true);
  }

  /** 关闭单个 ingress 记录并清空其导入缓存 */
  private closeRecord(record: OpenIngress): Promise<void> {
    record.imports.clear();
    return (record.closing ??= record.ingress.close());
  }

  /** 关闭当前 ingress */
  private async closeIngress(): Promise<void> {
    // 当前记录
    const record = this.ingress;
    if (record === undefined) {
      return;
    }
    this.ingress = undefined;
    await this.closeRecord(record);
  }

  /** 执行清理；清理期间新请求拒绝，重叠清理等待前一次完成 */
  private settle(closeIngress: boolean, newGpu: boolean): Promise<void> {
    // 前一次清理 Promise
    const previous = this.resetting;
    this.page++;
    if (newGpu) {
      this.gpu++;
      this.adapter = undefined;
    }
    // 本次清理 Promise
    const run = (async () => {
      if (previous !== undefined) {
        await previous.catch(() => {
          // 前一次清理失败由前一次调用方处理，本次仍需释放资源
        });
      }
      this.adapterProbe?.controller.abort();
      for (const { sent } of [...this.sent.values()]) {
        sent.abandon();
      }
      this.ingress?.imports.clear();
      if (closeIngress) {
        await this.closeIngress();
      }
      await Promise.allSettled([...this.operations]);
    })();
    this.resetting = run;
    return run.finally(() => {
      if (this.resetting === run) {
        this.resetting = undefined;
      }
    });
  }
}
