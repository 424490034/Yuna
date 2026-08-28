// info playwrightTab：单页感知层（对齐 VS Code playwrightTab.ts，零旧代码）
// info 定位：包装单个 Playwright Page，负责事件环形缓冲、safeRunAgainstPage 守护、getSummary 观测输出。
// info 职责：订阅页面事件并分类缓存（控制台/错误/失败请求/下载/对话框/文件选择器），
// info 提供在主 frame 导航后清空缓冲的纪元管理，以及带五步守护的页面动作安全执行。

import type { Page, Dialog, FileChooser } from 'playwright-core';
import {
  EdgePageRecentEvents,
  EdgeSummaryResult,
  EdgeNetworkCheckResult,
  EdgeNetworkFilterLike,
} from './types';

// info 单类事件环形缓冲容量（每类最多保留 10 条）
const EVENT_BUFFER_CAPACITY = 10;
// info 全量 console 日志缓冲容量（有界，防止长会话/高日志页面内存无限增长）
const CONSOLE_LOG_BUFFER_CAPACITY = 500;
// info 行动后稳定等待：有导航时等待 load，无导航时等待关键请求 finish 的上限
const STABLE_WAIT_LOAD_MS = 10_000;
const STABLE_WAIT_REQUEST_MS = 5_000;

// info P0: 页面观测限时——ariaSnapshot / title 对未就绪或大页面可能挂起（webview 未响应 CDP），
// info 无限等待会卡死整个 agent 链路（现象：抽屉「正在连接服务器 / 长时间未响应」），须限时降级
const ARIA_SNAPSHOT_TIMEOUT_MS = 12_000;
const LIGHT_SNAPSHOT_TIMEOUT_MS = 8_000;
const TITLE_TIMEOUT_MS = 5_000;

// info ariaSnapshot 的 AI 模式引用参数为实验性 API（官方类型未含 ref），声明准确的运行时选项类型
type AriaSnapshotAiOptions = Parameters<Page['ariaSnapshot']>[0] & { ref?: boolean };

// info 对话框中断信号：动作执行期间对话框先达时抛出，由调用方挂起为 deferred result
export class DialogInterruptedError extends Error {
  constructor() {
    super('A dialog opened before the action completed');
    this.name = 'DialogInterruptedError';
  }
}

// info 环形缓冲：为某事件类别维护最近至多 N 条、去重且去空的消息
class RingBuffer {
  private readonly items: string[] = [];

  constructor(private readonly capacity: number) {}

  // info 入队一条消息（自动去重相邻相同项）
  push(message: string): void {
    const value = message.trim();
    if (!value) {
      return;
    }
    if (this.items[this.items.length - 1] === value) {
      return;
    }
    this.items.push(value);
    if (this.items.length > this.capacity) {
      this.items.shift();
    }
  }

  // info 读取当前全部已缓存消息
  snapshot(): readonly string[] {
    return Array.from(this.items);
  }

  // info 清空（主 frame 导航后开启新纪元调用）
  clear(): void {
    this.items.length = 0;
  }
}

// info 页面感知层契约（供 PlaywrightSession 调用）
export interface PlaywrightTabLike {
  // info 获取单页概要（标题/URL/对话框/事件/aria 快照），供模型观测
  getSummary(full?: boolean): Promise<EdgeSummaryResult>;
  // info 在页面内安全执行动作（五步守护：对话框/网络/竞态/文件选择器/稳定等待）
  safeRunAgainstPage<T>(fn: () => Promise<T>): Promise<T>;
  // info 获取全量控制台与错误日志
  getConsoleLogs(): string[];
  // info 回复当前对话框
  replyToDialog(accept: boolean, promptText?: string): Promise<void>;
  // info 回复当前文件选择器
  replyToFileChooser(files: string[]): Promise<void>;
  // info 释放页面监听
  dispose(): void;
}

// info 单页感知层实现：订阅并缓存 Playwright 页面事件
export class PlaywrightTab implements PlaywrightTabLike {
  private readonly consoleErrors = new RingBuffer(EVENT_BUFFER_CAPACITY);
  private readonly consoleWarnings = new RingBuffer(EVENT_BUFFER_CAPACITY);
  private readonly pageErrors = new RingBuffer(EVENT_BUFFER_CAPACITY);
  private readonly failedRequests = new RingBuffer(EVENT_BUFFER_CAPACITY);
  private readonly downloads = new RingBuffer(EVENT_BUFFER_CAPACITY);
  // info 全量 console 日志（有界环形缓冲，防止无界增长）
  private readonly consoleLogs = new RingBuffer(CONSOLE_LOG_BUFFER_CAPACITY);

  private activeDialog: Dialog | undefined;
  private activeFileChooser: FileChooser | undefined;
  private disposed = false;

  constructor(
    private readonly page: Page,
    private readonly networkFilter?: EdgeNetworkFilterLike,
  ) {
    this._subscribe();
    void this._transitWait();
  }

  // info 订阅页面事件，分类写入环形缓冲
  private _subscribe(): void {
    this.page.on('console', (msg) => {
      if (this.disposed) {
        return;
      }
      const text = msg.text();
      this.consoleLogs.push(text);
      if (msg.type() === 'error') {
        this.consoleErrors.push(text);
      } else if (msg.type() === 'warning') {
        this.consoleWarnings.push(text);
      }
    });

    this.page.on('pageerror', (error) => {
      if (this.disposed) {
        return;
      }
      const text = error.message;
      this.consoleLogs.push(`pageerror: ${text}`);
      this.pageErrors.push(text);
    });

    this.page.on('requestfailed', (request) => {
      if (this.disposed) {
        return;
      }
      const failure = request.failure();
      this.failedRequests.push(`${request.url()}${failure ? ` (${failure.errorText})` : ''}`);
    });

    this.page.on('download', (download) => {
      if (this.disposed) {
        return;
      }
      this.downloads.push(download.suggestedFilename());
    });

    this.page.on('dialog', (dialog) => {
      if (this.disposed) {
        return;
      }
      // info 有新对话框：记录当前对话框，会话层通过 replyToDialog 应答
      this.activeDialog = dialog;
      // info 自动关闭检测：对话框打开期间阻塞页面 JS 执行，waitForFunction 无法成功；
      // info 当对话框被 accept/dismiss 后 JS 恢复执行，waitForFunction 立即返回，据此清空
      void this._detectDialogClose(dialog);
    });

    this.page.on('filechooser', (fileChooser) => {
      if (this.disposed) {
        return;
      }
      this.activeFileChooser = fileChooser;
    });

    this.page.on('framenavigated', (frame) => {
      if (frame === this.page.mainFrame()) {
        // info 主 frame 导航开启新纪元：清空事件缓冲
        this.consoleErrors.clear();
        this.consoleWarnings.clear();
        this.pageErrors.clear();
        this.failedRequests.clear();
        this.downloads.clear();
        this.consoleLogs.clear();
      }
    });
  }

  // info 等待首次导航或加载完成（供 getSummary/lifecycle 缓冲）
  private async _transitWait(): Promise<void> {
    try {
      if (this.page.url() === 'about:blank') {
        await this.page.waitForLoadState('domcontentloaded', { timeout: STABLE_WAIT_LOAD_MS });
      }
    } catch {
      /* 页面未加载时忽略（安全导航由 safeRunAgainstPage 兜底） */
    }
  }

  // info 检测对话框关闭（对齐 VS Code：waitForFunction 在对话框关闭、JS 恢复执行后立即成功）
  // info @param dialog 已记录的对话框实例，仅当仍是当前活动对话框时清空（避免误清后续对话框）
  private async _detectDialogClose(dialog: Dialog): Promise<void> {
    try {
      // info timeout:0 = 永不超时；对话框打开期间 JS 被阻塞，无法求值，关闭后即返回
      await this.page.waitForFunction(() => true, undefined, { timeout: 0 });
    } catch {
      // info 页面导航/关闭等场景下 waitForFunction 可能抛错，忽略即可
    }
    if (this.disposed) {
      return;
    }
    if (this.activeDialog === dialog) {
      this.activeDialog = undefined;
    }
  }

  // info 网络策略拦截：根据 URL 判断是否允许暴露/访问
  private _policyError(url: string): string | undefined {
    if (!this.networkFilter) {
      return undefined;
    }
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return undefined;
    }
    const check: EdgeNetworkCheckResult = this.networkFilter.checkUrl(parsed);
    return check.allowed ? undefined : (check.reason ?? 'Network policy blocked this URL');
  }

  // info 构造事件概要（仅返回缓存中非空类别）
  private _collectEvents(): EdgePageRecentEvents {
    return {
      consoleErrors: this.consoleErrors.snapshot(),
      consoleWarnings: this.consoleWarnings.snapshot(),
      pageErrors: this.pageErrors.snapshot(),
      failedRequests: this.failedRequests.snapshot(),
      downloads: this.downloads.snapshot(),
    };
  }

  // info 获取单页概要：标题/URL/对话框/事件/aria 快照，输出前经网络策略拦截
  async getSummary(full = false): Promise<EdgeSummaryResult> {
    const url = this.page.url();
    const policyError = this._policyError(url);
    if (policyError) {
      return {
        title: '',
        url,
        events: this._collectEvents(),
        networkPolicyError: policyError,
      };
    }

    // info P0: 页面快照限时 + 轻量降级（对齐 VS Code playwrightTab：快照始终提供给模型，
    // info 完整 ariaSnapshot 对复杂页面可能挂起/超时，降级为「可交互元素」轻量快照，
    // info 让模型仍能感知输入框/按钮等元素完成操作，而非拿到空快照无从下手）
    const runTimed = <T>(p: Promise<T>, ms: number): Promise<T | undefined> =>
      Promise.race([
        p,
        new Promise<T | undefined>((resolve) =>
          setTimeout(() => resolve(undefined), ms),
        ),
      ]).catch(() => undefined);

    let ariaSnapshot: string | undefined;
    if (full) {
      // info 完整快照（含全部可访问元素），带超时；超时/失败降级到下面的交互元素快照
      const fullOptions: AriaSnapshotAiOptions = { mode: 'ai', ref: true };
      ariaSnapshot = await runTimed(
        this.page.ariaSnapshot(fullOptions),
        ARIA_SNAPSHOT_TIMEOUT_MS,
      );
    }
    if (!ariaSnapshot) {
      // info 轻量快照：仅关键可交互元素（input/textarea/select/button/链接等），
      // info 比整页快照快得多，保证模型始终能定位到搜索框/按钮等操作目标
      const lightOptions: AriaSnapshotAiOptions = { mode: 'ai', ref: true };
      ariaSnapshot = await runTimed(
        this.page
          .locator(
            'input, textarea, select, button, [contenteditable="true"], [role="searchbox"], [role="button"], a[href]',
          )
          .ariaSnapshot(lightOptions),
        LIGHT_SNAPSHOT_TIMEOUT_MS,
      );
    }

    // info P0: page.title 同样限时，页面无响应时返回空标题继续
    const title = await runTimed(this.page.title(), TITLE_TIMEOUT_MS) ?? '';

    return {
      title,
      url,
      activeDialog: this.activeDialog?.message() ?? (this.activeDialog ? 'dialog-open' : undefined),
      fileChooserActive: this.activeFileChooser !== undefined,
      events: this._collectEvents(),
      ariaSnapshot,
    };
  }

  // info 安全执行动作：网络策略/对话框/竞态/稳定等待守护（对齐 VS Code safeRunAgainstPage）
  async safeRunAgainstPage<T>(fn: () => Promise<T>): Promise<T> {
    // info ① 网络策略：当前 URL 被拒绝时阻断一切 agent 动作。
    // info fix：对齐 VS Code——getSummary 仅掩盖摘要不足以防绕过（模型仍可直接操作被拒页面），
    // info 此处与感知层掩码形成双层防护；默认 enabled=false 放行一切，仅显式配置策略后生效。
    const policyError = this._policyError(this.page.url());
    if (policyError) {
      throw new Error(policyError);
    }

    // info ② 若有待办对话框，本次动作可能有竞态，交给会话层决定是否 defer
    // info ③ 竞态：动作期间若对话框先达则抛出中断信号
    if (this.activeDialog) {
      throw new DialogInterruptedError();
    }

    let result: T;
    try {
      result = await fn();
    } catch (error) {
      if (error instanceof DialogInterruptedError) {
        throw error;
      }
      // info 动作期间新对话框打开：视为动作被对话框中断
      if (this.activeDialog && typeof error === 'object' && error !== null && 'message' in error) {
        throw new DialogInterruptedError();
      }
      throw error;
    }

    // info ④ 稳定等待：有导航时等待 load；无导航时等待 500ms 观察
    await this._stableWait();

    return result;
  }

  // info 动作后稳定等待：等待主 frame 网络空闲或 load 状态
  private async _stableWait(): Promise<void> {
    try {
      await Promise.race([
        this.page.waitForLoadState('load', { timeout: STABLE_WAIT_LOAD_MS }),
        new Promise((resolve) => setTimeout(resolve, STABLE_WAIT_REQUEST_MS)),
      ]);
    } catch {
      /* 稳定等待超时视为可继续 */
    }
  }

  // info 回复当前对话框
  replyToDialog(accept: boolean, promptText?: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (!this.activeDialog) {
        reject(new Error('No dialog to reply to'));
        return;
      }
      void this._answerDialog(accept, promptText, () => resolve());
    });
  }

  // info 回复当前文件选择器
  async replyToFileChooser(files: string[]): Promise<void> {
    if (!this.activeFileChooser) {
      throw new Error('No file chooser to reply to');
    }
    const chooser = this.activeFileChooser;
    this.activeFileChooser = undefined;
    await chooser.setFiles(files);
  }

  // info 获取最近 console 日志（有界缓冲快照，最多保留 CONSOLE_LOG_BUFFER_CAPACITY 条）
  getConsoleLogs(): string[] {
    return Array.from(this.consoleLogs.snapshot());
  }

  // info 释放全部页面监听
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.consoleErrors.clear();
    this.consoleWarnings.clear();
    this.pageErrors.clear();
    this.failedRequests.clear();
    this.downloads.clear();
  }

  // info 实际执行对话框回复（accept/dismiss + resolve）
  private async _answerDialog(
    accept: boolean,
    promptText: string | undefined,
    resolve: (value: string) => void,
  ): Promise<void> {
    const dialog = this.activeDialog;
    if (!dialog) {
      resolve('no-dialog');
      return;
    }
    this.activeDialog = undefined;
    try {
      if (accept) {
        await dialog.accept(promptText);
        resolve('accepted');
      } else {
        await dialog.dismiss();
        resolve('dismissed');
      }
    } catch {
      resolve('dialog-closed');
    }
  }
}