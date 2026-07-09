// info F41-Edge AI 引擎替换为 AutoPilot：AutoPilot 桥接模块
// info 封装 autopilot-v2-web-rpc.js IIFE，通过 webContents.executeJavaScript 注入 webview
// info 替代 PageControllerBridge（page-agent IIFE），提供 Playwright 级 DOM 操作 + 快照引擎
// info 设计原则：
// info   - 无 IPC 往返（不走 renderer），直接调用 webContents.executeJavaScript
// info   - 缓存 IIFE 脚本内容，避免重复读盘
// info   - 按需注入（webContents 首次使用时注入一次，导航后自愈重注入）
// info   - 统一 executeTool 入口（action + selector），替代 PageController 的分散方法 + index
// info   - selector 优先使用 #hashID（来自快照），CSS 选择器仅作兼容回退

import { app, webContents, type WebContents } from 'electron';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { aiLogger } from '../../../logger';

/** 桥接层配置选项 */
export interface AutoPilotBridgeOptions {
  /** IIFE bundle 文件名（相对 resources/ 目录），默认 autopilot-v2-web-rpc.js */
  iifeFilename?: string;
  /** 工具操作默认超时（ms），默认 30000 */
  defaultTimeout?: number;
  /** 注入后就绪等待时间（ms），默认 500 */
  readinessWait?: number;
}

/** 工具调用结果（与接口设计文档 1.1 对齐，保持与 PageControllerBridge 兼容字段） */
export interface BridgeToolResult {
  /** 是否成功 */
  success: boolean;
  /** 返回数据（结果文本或结构化对象） */
  data?: unknown;
  /** 错误信息（失败时） */
  error?: {
    /** 错误码 */
    code: string;
    /** 错误描述 */
    message: string;
    /** 是否可重试 */
    retryable?: boolean;
  };
}

/** 快照生成选项（与接口设计文档 1.1 BridgeSnapshotOptions 对齐） */
export interface BridgeSnapshotOptions {
  /** 最大 DOM 深度，默认 12 */
  maxDepth?: number;
  /** 最大节点数，默认 500 */
  maxNodes?: number;
  /** 最大子节点数，默认 30 */
  maxChildren?: number;
  /** 是否仅视口内节点，默认 false */
  viewportOnly?: boolean;
  /** 是否剪枝布局容器，默认 true */
  pruneLayout?: boolean;
}

/** 快照生成结果 */
export interface BridgeSnapshotResult {
  /** 快照文本（含 hashID 标注的结构化 DOM） */
  snapshot: string;
  /** RefStore 当前已注册元素数量 */
  refStoreSize: number;
}

/** 导航动作枚举 */
export type NavigateAction = 'goto' | 'back' | 'forward' | 'reload';

/** 危险操作集合（需触发 F36 审批，对齐 agentStepTool.DANGEROUS_ACTIONS） */
const DANGEROUS_ACTIONS = new Set(['click', 'type', 'select', 'press', 'upload_file']);

/** 是否为危险操作 */
export function isDangerousAction(action: string): boolean {
  return DANGEROUS_ACTIONS.has(action);
}

/** 日志前缀 */
const LOG_PREFIX = '[AutoPilotBridge]';

/**
 * AutoPilot 桥接层 — 注入 AutoPilot RPC IIFE 到 WebView，暴露快照与 DOM 操作能力。
 *
 * 单例设计：整个应用共享一个 autoPilotBridge 实例（IIFE 脚本缓存 + 注入集合全局唯一）。
 * 生命周期跟随 webContents：webContents 销毁时调用 removeInjected 清理记录。
 */
class AutoPilotBridge {
  /** IIFE 脚本缓存（延迟加载，避免重复读盘） */
  private iifeScriptCache: string | null = null;

  /** 已注入 RPC IIFE 的 webContents id 集合（按 id 去重） */
  private readonly injectedWebContents = new Set<number>();

  /** 工具操作默认超时（ms） */
  private readonly defaultTimeout: number;

  /** 注入后就绪等待时间（ms） */
  private readonly readinessWait: number;

  /** IIFE 文件名（相对 resources/） */
  private readonly iifeFilename: string;

  constructor(options?: AutoPilotBridgeOptions) {
    this.iifeFilename = options?.iifeFilename ?? 'autopilot-v2-web-rpc.js';
    this.defaultTimeout = options?.defaultTimeout ?? 30000;
    this.readinessWait = options?.readinessWait ?? 500;
  }

  /**
   * 获取 IIFE 脚本内容（延迟加载 + 缓存）
   * 查找顺序：app.getAppPath()/resources/ → process.cwd()/resources/
   */
  private getIifeScript(): string {
    if (this.iifeScriptCache) return this.iifeScriptCache;

    const searchPaths = [
      // info 主路径：从 app.getAppPath() 解析 resources/（dev/prod 通用）
      join(app.getAppPath(), 'resources', this.iifeFilename),
      // info 备选：从 cwd 解析（electron dev 时 cwd 通常在项目根目录）
      join(process.cwd(), 'resources', this.iifeFilename),
    ];

    for (const filePath of searchPaths) {
      if (existsSync(filePath)) {
        aiLogger.info(`${LOG_PREFIX} 加载 IIFE: ${filePath}`);
        this.iifeScriptCache = readFileSync(filePath, 'utf-8');
        return this.iifeScriptCache;
      }
    }

    throw new Error(
      `${LOG_PREFIX} 未找到 AutoPilot RPC IIFE 脚本 (${this.iifeFilename})。` +
        `请运行 pnpm run build:autopilot-iife 构建产物到 resources/ 目录。`,
    );
  }

  /** 查找指定 id 的 WebContents */
  private findWebContents(webContentsId: number): WebContents | null {
    try {
      return webContents.fromId(webContentsId) ?? null;
    } catch {
      return null;
    }
  }

  /** 获取 webContents 并校验可用性 */
  private ensureWebContents(webContentsId: number): WebContents {
    const wc = this.findWebContents(webContentsId);
    if (!wc || wc.isDestroyed()) {
      throw new Error(`webContents ${webContentsId} 不可用或已销毁`);
    }
    return wc;
  }

  /**
   * 校验 webview 内 window.__ap_rpc__ 是否仍然存活
   * 页面全量导航会销毁注入的实例，但 webContentsId 不变，缓存仍会命中，
   * 因此每次注入前需校验实例存活状态（与 PageControllerBridge 一致的自愈策略）
   */
  private async isRpcAlive(wc: WebContents): Promise<boolean> {
    try {
      return await wc.executeJavaScript(
        `typeof window.__ap_rpc__ === 'object' && window.__ap_rpc__ !== null`,
        false,
      );
    } catch {
      // info 执行异常（导航中/上下文未就绪）视为失效，触发重注入
      return false;
    }
  }

  /**
   * 生成在 webview 中调用 window.__ap_rpc__ 方法的 JS 代码
   * 统一用 async wrapper + JSON.stringify，兼容同步与异步 RPC 方法
   * @param method RPC 方法名（generateSnapshot/executeDomAction/getPageInfo 等）
   * @param argsJson 参数的 JSON 字符串（多个参数用逗号分隔）
   */
  private buildRpcCallScript(method: string, argsJson: string): string {
    return `(async () => {
      if (typeof window.__ap_rpc__?.${method} !== 'function') {
        return JSON.stringify({ success: false, error: 'RPC 未就绪或方法不存在: ${method}' });
      }
      try {
        const result = await window.__ap_rpc__.${method}(${argsJson});
        return JSON.stringify(result);
      } catch (err) {
        return JSON.stringify({ success: false, error: err instanceof Error ? err.message : String(err) });
      }
    })()`;
  }

  /**
   * 带超时的 executeJavaScript（防止页面内 alert/死循环导致挂起）
   */
  private async executeWithTimeout<T>(
    wc: WebContents,
    script: string,
    timeoutMs: number,
  ): Promise<T> {
    const effectiveTimeout = timeoutMs > 0 ? timeoutMs : this.defaultTimeout;
    const resultPromise = wc.executeJavaScript(script, false) as Promise<T>;
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout((): void => {
        reject(new Error(`操作超时 (${effectiveTimeout}ms)`));
      }, effectiveTimeout);
    });
    return Promise.race([resultPromise, timeoutPromise]);
  }

  /**
   * 注入 AutoPilot RPC IIFE 到指定的 webContents
   * 每个 webContents 仅注入一次（按 id 去重），并通过存活校验实现自愈：
   * 页面导航导致 window.__ap_rpc__ 失效时，自动清除缓存并重新注入
   */
  async injectIIFE(webContentsId: number): Promise<void> {
    // info 缓存命中时校验实例是否仍然存活（导航会销毁注入的实例）
    if (this.injectedWebContents.has(webContentsId)) {
      const wc = this.findWebContents(webContentsId);
      if (!wc || wc.isDestroyed()) {
        this.injectedWebContents.delete(webContentsId);
        return;
      }
      const alive = await this.isRpcAlive(wc);
      if (alive) {
        return;
      }
      // info 实例已失效（页面导航后 DOM 重置），清除缓存以触发重新注入
      this.injectedWebContents.delete(webContentsId);
      aiLogger.info(
        `${LOG_PREFIX} injectIIFE: window.__ap_rpc__ 已失效（可能因页面导航），将重新注入 webContents ${webContentsId}`,
      );
    }

    const wc = this.ensureWebContents(webContentsId);
    try {
      const script = this.getIifeScript();
      aiLogger.info(
        `${LOG_PREFIX} injectIIFE: injecting IIFE into webContents ${webContentsId}`,
      );
      // info 注入 IIFE（rpc-iife-entry 自动调用 createAutoPilotRpc 挂载 window.__ap_rpc__）
      await wc.executeJavaScript(script, false);
      // info 等待就绪（createAutoPilotRpc 同步挂载，留短暂窗口确保事件追踪安装完成）
      await this.waitForRpcReady(wc);
      this.injectedWebContents.add(webContentsId);
      aiLogger.info(
        `${LOG_PREFIX} injectIIFE: 注入成功 webContents ${webContentsId}`,
      );
    } catch (err) {
      aiLogger.error(
        `${LOG_PREFIX} injectIIFE: 注入失败 webContents ${webContentsId}: ${err}`,
      );
      throw err;
    }
  }

  /**
   * 等待 window.__ap_rpc__ 就绪（轮询，最多 readinessWait ms）
   */
  private async waitForRpcReady(wc: WebContents): Promise<void> {
    const start = Date.now();
    const interval = 50;
    while (Date.now() - start < this.readinessWait) {
      try {
        const ready = await wc.executeJavaScript(
          `typeof window.__ap_rpc__ === 'object' && window.__ap_rpc__ !== null`,
          false,
        );
        if (ready) return;
      } catch {
        // info 注入瞬间上下文可能未就绪，继续轮询
      }
      await new Promise((resolve) => setTimeout(resolve, interval));
    }
    // info 超时未就绪不阻断（createAutoPilotRpc 同步执行，正常已就绪；降级为首次调用时检测）
    aiLogger.warn(
      `${LOG_PREFIX} waitForRpcReady: 等待超时 ${this.readinessWait}ms，降级为首次调用检测`,
    );
  }

  /**
   * 生成当前页面快照
   * 调用 window.__ap_rpc__.generateSnapshot(options)，返回快照文本 + RefStore 大小
   */
  async generateSnapshot(
    webContentsId: number,
    options?: BridgeSnapshotOptions,
    timeout?: number,
  ): Promise<BridgeSnapshotResult> {
    const wc = this.ensureWebContents(webContentsId);
    await this.injectIIFE(webContentsId);
    const argsJson = options ? JSON.stringify(options) : '';
    const script = this.buildRpcCallScript('generateSnapshot', argsJson);
    const resultStr = await this.executeWithTimeout<string>(wc, script, timeout ?? 10000);
    const result = JSON.parse(resultStr) as BridgeSnapshotResult & { success?: boolean; error?: string };
    if (!result || typeof result.snapshot !== 'string') {
      throw new Error(
        `${LOG_PREFIX} generateSnapshot 失败: ${result?.error ?? '返回结构异常'}`,
      );
    }
    return { snapshot: result.snapshot, refStoreSize: result.refStoreSize ?? 0 };
  }

  /**
   * 获取页面信息（轻量，用于后台 Tab 只读感知）
   * 调用 window.__ap_rpc__.getPageInfo(field)，仅返回 url/title 字符串，不生成完整快照
   * @param field 'url' | 'title' | 'url_title'
   */
  async getPageInfo(
    webContentsId: number,
    field: 'url' | 'title' | 'url_title',
    timeout?: number,
  ): Promise<string> {
    const wc = this.ensureWebContents(webContentsId);
    await this.injectIIFE(webContentsId);
    const script = this.buildRpcCallScript('getPageInfo', JSON.stringify(field));
    try {
      const resultStr = await this.executeWithTimeout<string>(wc, script, timeout ?? 5000);
      const parsed = JSON.parse(resultStr);
      // info getPageInfo 成功返回字符串；失败时 wrapper 返回 {success,error} 对象
      if (typeof parsed === 'string') return parsed;
      return this.fallbackPageInfo(wc, field);
    } catch {
      // info RPC 调用异常时兜底用 webContents 自身状态
      return this.fallbackPageInfo(wc, field);
    }
  }

  /**
   * 页面信息兜底（RPC 不可用时从 webContents 直接读取）
   */
  private fallbackPageInfo(wc: WebContents, field: 'url' | 'title' | 'url_title'): string {
    const url = wc.getURL();
    const title = wc.getTitle();
    switch (field) {
      case 'url':
        return url;
      case 'title':
        return title;
      case 'url_title':
        return `${title} | ${url}`;
      default:
        return '';
    }
  }

  /**
   * 在 WebView 中执行 AutoPilot DOM 工具
   * 调用 window.__ap_rpc__.executeDomAction(action, params)
   * @param action  动作名（click/fill/type/select_option/press/hover/scroll/clear/check/uncheck/...）
   * @param params  动作参数（selector 必填，其余按 action 不同）
   */
  async executeTool(
    webContentsId: number,
    action: string,
    params: Record<string, unknown>,
    timeout?: number,
  ): Promise<BridgeToolResult> {
    const wc = this.ensureWebContents(webContentsId);
    await this.injectIIFE(webContentsId);

    // info F41: 操作前元素高亮（selector 为 #hashID 时；普通操作绿色 300ms 自动清除，危险操作红色持续到完成）
    const dangerous = isDangerousAction(action);
    const selectorStr = typeof params.selector === 'string' ? params.selector : '';
    const hashId = selectorStr.startsWith('#') ? selectorStr.slice(1) : null;
    if (hashId) {
      await this.highlightElement(webContentsId, hashId, dangerous);
    }

    const argsJson = `${JSON.stringify(action)}, ${JSON.stringify(params)}`;
    const script = this.buildRpcCallScript('executeDomAction', argsJson);
    try {
      const resultStr = await this.executeWithTimeout<string>(wc, script, timeout ?? this.defaultTimeout);
      const result = JSON.parse(resultStr) as {
        success: boolean;
        content: string;
        error?: string;
      };
      // info 危险操作完成后清除高亮（普通操作由 highlightElement 内部 300ms 自动清除）
      if (dangerous) await this.clearHighlights(webContentsId);
      return {
        success: result.success,
        ...(result.content !== undefined ? { data: result.content } : {}),
        ...(!result.success
          ? { error: { code: 'ACTION_FAILED', message: result.error ?? result.content ?? '未知错误', retryable: false } }
          : {}),
      };
    } catch (err) {
      // info 异常时也清除危险操作高亮，避免残留
      if (dangerous) {
        try { await this.clearHighlights(webContentsId); } catch { /* 忽略清理失败 */ }
      }
      const message = err instanceof Error ? err.message : String(err);
      const isTimeout = message.includes('超时');
      return {
        success: false,
        error: {
          code: isTimeout ? 'ACTION_TIMEOUT' : 'RPC_CALL_FAILED',
          message,
          retryable: isTimeout,
        },
      };
    }
  }

  /**
   * 执行导航操作
   * goto：主进程直接 wc.loadURL()（不走 RPC，避免页面内跳转被拦截）
   * back/forward/reload：调用 wc 的导航 API
   */
  async executeNavigate(
    webContentsId: number,
    action: NavigateAction,
    url?: string,
  ): Promise<BridgeToolResult> {
    const wc = this.ensureWebContents(webContentsId);
    try {
      switch (action) {
        case 'goto': {
          if (!url) {
            return { success: false, error: { code: 'NAVIGATE_INVALID', message: 'goto 需提供 url', retryable: false } };
          }
          await wc.loadURL(url);
          // info 导航完成后 IIFE 需重新注入（injectIIFE 内部存活校验会处理）
          this.injectedWebContents.delete(webContentsId);
          return { success: true, data: `已导航到 ${url}` };
        }
        case 'back': {
          const canBack = wc.navigationHistory ? await wc.navigationHistory.canGoBack() : wc.canGoBack();
          if (!canBack) {
            return { success: false, error: { code: 'NAVIGATE_INVALID', message: '无法后退（历史为空）', retryable: false } };
          }
          if (wc.navigationHistory) await wc.navigationHistory.goBack();
          else wc.goBack();
          this.injectedWebContents.delete(webContentsId);
          return { success: true, data: '已后退' };
        }
        case 'forward': {
          const canForward = wc.navigationHistory ? await wc.navigationHistory.canGoForward() : wc.canGoForward();
          if (!canForward) {
            return { success: false, error: { code: 'NAVIGATE_INVALID', message: '无法前进（历史为空）', retryable: false } };
          }
          if (wc.navigationHistory) await wc.navigationHistory.goForward();
          else wc.goForward();
          this.injectedWebContents.delete(webContentsId);
          return { success: true, data: '已前进' };
        }
        case 'reload': {
          wc.reload();
          this.injectedWebContents.delete(webContentsId);
          return { success: true, data: '已刷新' };
        }
        default:
          return { success: false, error: { code: 'NAVIGATE_INVALID', message: `未知导航动作: ${action}`, retryable: false } };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: { code: 'NAVIGATION_FAILED', message, retryable: false } };
    }
  }

  /**
   * Tab 切换或导航后刷新 Agent 状态
   * - 检查新 Tab 是否已注入 RPC IIFE
   * - 未注入：注入 IIFE
   * - 已注入：调用 resetRefStore(newUrl) 重建 RefStore 命名空间
   */
  async refreshAgent(webContentsId: number): Promise<void> {
    const wc = this.ensureWebContents(webContentsId);
    const alive = await this.isRpcAlive(wc);
    if (!alive) {
      // info 实例不存在或已失效，清除缓存后注入
      this.injectedWebContents.delete(webContentsId);
      await this.injectIIFE(webContentsId);
      return;
    }
    // info 实例存活，重置 RefStore（按当前 URL 重建命名空间）
    const currentUrl = wc.getURL();
    const argsJson = JSON.stringify(currentUrl || undefined);
    const script = this.buildRpcCallScript('resetRefStore', argsJson);
    await wc.executeJavaScript(script, false);
    aiLogger.info(
      `${LOG_PREFIX} refreshAgent: 已重置 RefStore webContents ${webContentsId} (url=${currentUrl})`,
    );
  }

  /**
   * 元素高亮（操作前注入样式）
   * 通过 hashID 定位元素（RefStore 注册时标注 data-ap-id），注入 outline
   * - 普通操作：绿色边框（#52c41a），300ms 后自动清除（由 RPC 层 setTimeout 处理）
   * - 危险操作：红色边框 + 阴影（#ff4d4f），持续到审批结果返回后手动 clearHighlights
   */
  async highlightElement(
    webContentsId: number,
    hashId: string,
    dangerous: boolean,
  ): Promise<void> {
    const wc = this.ensureWebContents(webContentsId);
    const color = dangerous ? '#ff4d4f' : '#52c41a';
    const boxShadow = dangerous ? '0 0 8px rgba(255, 77, 79, 0.6)' : '';
    // info 通过 RPC 查询元素存在性（hashID → RefStore），再用 data-ap-id 定位注入样式
    const script = `
    (() => {
      const info = window.__ap_rpc__?.getElementByRef?.(${JSON.stringify(hashId)});
      if (!info || !info.found) return;
      const el = document.querySelector('[data-ap-id="${hashId}"]') ||
                 document.querySelector('[data-ap-id="' + ${JSON.stringify(hashId)} + '"]');
      if (!el) return;
      el.style.outline = '3px solid ${color}';
      el.style.outlineOffset = '2px';
      el.style.transition = 'outline 0.15s ease, box-shadow 0.15s ease';
      ${dangerous ? `el.style.boxShadow = '${boxShadow}';` : `setTimeout(() => { el.style.outline = ''; el.style.outlineOffset = ''; el.style.boxShadow = ''; }, 300);`}
    })();`;
    try {
      await wc.executeJavaScript(script, false);
    } catch (err) {
      // info 高亮失败不阻断主流程（仅视觉反馈）
      aiLogger.warn(`${LOG_PREFIX} highlightElement 失败: ${err}`);
    }
  }

  /**
   * 清除所有高亮样式（危险操作审批后调用）
   */
  async clearHighlights(webContentsId: number): Promise<void> {
    const wc = this.ensureWebContents(webContentsId);
    const script = `
    document.querySelectorAll('[style*="outline"]').forEach((el) => {
      el.style.outline = '';
      el.style.outlineOffset = '';
      el.style.boxShadow = '';
    });`;
    try {
      await wc.executeJavaScript(script, false);
    } catch (err) {
      aiLogger.warn(`${LOG_PREFIX} clearHighlights 失败: ${err}`);
    }
  }

  /** 检查 webContents 是否已注入 RPC */
  isInjected(webContentsId: number): boolean {
    return this.injectedWebContents.has(webContentsId);
  }

  /** 移除已注入的记录（webContents 销毁时调用） */
  removeInjected(webContentsId: number): void {
    this.injectedWebContents.delete(webContentsId);
  }

  /** 销毁桥接实例，清理缓存 */
  destroy(): void {
    this.injectedWebContents.clear();
    this.iifeScriptCache = null;
  }
}

/**
 * AutoPilot 桥接单例 — 全局共享。
 * IIFE 脚本缓存与注入集合全局唯一，避免多 Agent 实例重复注入。
 */
export const autoPilotBridge = new AutoPilotBridge();
