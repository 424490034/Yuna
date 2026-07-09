/**
 * AutoPilot RPC 暴露层 — F41 自写（基于架构设计文档第四章 / 接口设计文档第二章）。
 *
 * 在 WebView 内以 IIFE 形式注入，将 AutoPilot v2 的快照引擎 + DOM 操作层
 * 暴露为 window.__ap_rpc__ 上的 8 个方法，供主进程 AutoPilotBridge 通过
 * webContents.executeJavaScript 调用。
 *
 * 设计要点：
 * - 幂等注入：重复调用 createAutoPilotRpc 不会重复挂载
 * - RefStore 单例：模块级 activeRefStore（与 dom-tool 共享），每次会话重置
 * - EventTarget 追踪：注入时安装一次，供快照 listeners 字段使用
 *
 * 与 AutoPilot v2 WebAgent 的区别：本层不包含 engine/ai-client/Panel，
 * 仅暴露主进程需要的「快照 + DOM 动作」原子能力，决策循环仍在主进程 edgePageAgent。
 */
import { RefStore } from "../ref-store.js";
import { setActiveRefStore } from "../helpers/base/active-store.js";
import { generateSnapshot, type SnapshotOptions } from "../../core/shared/snapshot/engine.js";
import { installEventListenerTracking } from "../../core/shared/event-listener-tracker.js";
import { waitForSelectorState } from "../helpers/actions/wait-helpers.js";
import { dispatchDomAction } from "./action-dispatch.js";

/** 快照生成选项（对外暴露的子集） */
export type RpcSnapshotOptions = Pick<
  SnapshotOptions,
  "maxDepth" | "maxNodes" | "maxChildren" | "viewportOnly" | "pruneLayout"
>;

/** 快照生成结果 */
interface RpcSnapshotResult {
  /** 快照文本（含 hashID 标注的结构化 DOM） */
  snapshot: string;
  /** RefStore 当前已注册元素数量 */
  refStoreSize: number;
}

/** DOM 动作执行结果（精简，跨 IPC 传输） */
interface RpcDomActionResult {
  /** 是否成功 */
  success: boolean;
  /** 结果内容文本 */
  content: string;
  /** 错误信息（失败时） */
  error?: string;
}

/** 元素查询结果（用于高亮前的校验） */
interface RpcElementInfo {
  /** 是否找到 */
  found: boolean;
  /** 标签名 */
  tagName: string;
}

/** RefStore 状态信息 */
interface RpcRefStoreInfo {
  /** 已注册元素数量 */
  size: number;
  /** 关联的页面 URL */
  url: string;
}

/** waitForSelector 的状态枚举 */
type SelectorState = "attached" | "visible" | "hidden" | "detached";

/** window.__ap_rpc__ 暴露的完整接口 */
export interface AutoPilotRpc {
  /** 生成页面快照 */
  generateSnapshot(options?: RpcSnapshotOptions): RpcSnapshotResult;
  /** 执行 DOM 动作 */
  executeDomAction(
    action: string,
    params: Record<string, unknown>,
  ): Promise<RpcDomActionResult>;
  /** 获取页面信息（url/title/url_title） */
  getPageInfo(field: "url" | "title" | "url_title"): string;
  /** 重置 RefStore（Tab 切换/导航后） */
  resetRefStore(url?: string): void;
  /** 获取 RefStore 信息 */
  getRefStoreInfo(): RpcRefStoreInfo;
  /** 通过 hashId 查询元素（用于高亮校验） */
  getElementByRef(hashId: string): RpcElementInfo | null;
  /** 等待选择器匹配指定状态 */
  waitForSelector(
    selector: string,
    state: SelectorState,
    timeout: number,
  ): Promise<{ success: boolean; error?: string }>;
  /** 销毁 RPC 实例 */
  destroy(): void;
}

/**
 * 创建并挂载 AutoPilot RPC 暴露层到 window.__ap_rpc__。
 *
 * 幂等：若已挂载则直接返回。每次调用会重建 RefStore 并重新安装事件追踪，
 * 以适配页面导航后的全新 DOM 上下文。
 */
export function createAutoPilotRpc(): void {
  if (typeof window === "undefined") return;
  // 幂等保护：已挂载则不重复创建
  if ((window as unknown as { __ap_rpc__?: AutoPilotRpc }).__ap_rpc__) return;

  // 创建本页面的 RefStore，URL 作为 hash 命名空间（跨页面隔离）
  const refStore = new RefStore(globalThis.location?.href ?? "");
  setActiveRefStore(refStore);

  // 安装事件监听追踪（幂等，供快照 listeners 字段使用）
  installEventListenerTracking();

  const rpc: AutoPilotRpc = {
    /**
     * 生成页面快照。
     * 复用 engine.generateSnapshot，传入 RefStore 以写入 hashID 标注。
     */
    generateSnapshot(options?: RpcSnapshotOptions): RpcSnapshotResult {
      const snapshot = generateSnapshot(document.body, {
        maxDepth: 12,
        maxNodes: 500,
        maxChildren: 30,
        viewportOnly: false,
        pruneLayout: true,
        ...options,
        refStore,
      });
      return { snapshot, refStoreSize: refStore.size };
    },

    /**
     * 执行 DOM 动作。
     * 复用 action-dispatch 的 dispatchDomAction（基于 dom-tool 改造）。
     */
    async executeDomAction(
      action: string,
      params: Record<string, unknown>,
    ): Promise<RpcDomActionResult> {
      try {
        const result = await dispatchDomAction(action, params);
        // dispatchDomAction 失败时通过 details.error 标记
        const hasError = result.details
          ? Boolean((result.details as { error?: unknown }).error)
          : false;
        const content =
          typeof result.content === "string"
            ? result.content
            : JSON.stringify(result.content, null, 2);
        return {
          success: !hasError,
          content,
          ...(hasError ? { error: content } : {}),
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { success: false, content: "", error: message };
      }
    },

    /**
     * 获取页面信息（轻量，用于后台 Tab 只读感知）。
     */
    getPageInfo(field: "url" | "title" | "url_title"): string {
      const url = globalThis.location?.href ?? "";
      const title = document.title ?? "";
      switch (field) {
        case "url":
          return url;
        case "title":
          return title;
        case "url_title":
          return `${title} | ${url}`;
        default:
          return "";
      }
    },

    /**
     * 重置 RefStore：清空旧映射，按新 URL 重建命名空间。
     * Tab 切换或导航后调用，避免旧 hashID 失效导致误操作。
     */
    resetRefStore(url?: string): void {
      if (url !== undefined) {
        refStore.reset(url);
      } else {
        refStore.clear();
      }
    },

    /** 获取 RefStore 当前状态（URL 与创建时一致，用于校验是否过期） */
    getRefStoreInfo(): RpcRefStoreInfo {
      return { size: refStore.size, url: globalThis.location?.href ?? "" };
    },

    /**
     * 通过 hashId 查询元素是否存在。
     * 不返回 DOM 元素（无法跨进程传递），仅返回基本信息供主进程高亮前校验。
     */
    getElementByRef(hashId: string): RpcElementInfo | null {
      const el = refStore.get(hashId);
      if (!el) return null;
      return { found: true, tagName: el.tagName.toLowerCase() };
    },

    /**
     * 等待选择器匹配指定状态。
     * 复用 wait-helpers 的 waitForSelectorState。
     */
    async waitForSelector(
      selector: string,
      state: SelectorState,
      timeout: number,
    ): Promise<{ success: boolean; error?: string }> {
      try {
        await waitForSelectorState(selector, state, timeout);
        return { success: true };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { success: false, error: message };
      }
    },

    /** 销毁：清空 RefStore 并解除全局挂载 */
    destroy(): void {
      refStore.clear();
      setActiveRefStore(undefined);
      delete (window as unknown as { __ap_rpc__?: AutoPilotRpc }).__ap_rpc__;
    },
  };

  (window as unknown as { __ap_rpc__: AutoPilotRpc }).__ap_rpc__ = rpc;
}
