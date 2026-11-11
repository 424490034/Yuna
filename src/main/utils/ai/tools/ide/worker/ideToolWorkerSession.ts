// info IDE worker 会话与工具实例的共享类型（帧处理与运行时分处两文件，类型在此集中）
// info 会话条目：ToolSession + 常驻工具实例缓存 + 能力工具实例缓存 + 活跃模型（分档挂点）

import type { IdeToolVendorTool, IdeToolVendorToolSession } from '@oh-my-pi/pi-coding-agent';

import type { IdeCapabilityToolName, IdeToolName } from '../protocol';
import type {
  CapabilityToolHandler,
  CapabilityToolSession,
} from './capabilityToolTypes';

/** 待应用预览调用项 */
interface PendingPreviewInvoker {
  /** 唯一 id */
  id: string;
  /** 产生预览的工具名 */
  sourceToolName: string;
  /** 应用/丢弃回调 */
  onInvoked: (input: unknown) => Promise<unknown> | unknown;
}

/**
 * 暂存预览队列：只保存待应用动作，不做 tool_choice 强制。
 * ast_edit 等工具注册预览，xd://resolve / xd://reject 帧消费。
 */
export class PendingPreviewQueue {
  /** 待应用调用列表（后注册优先） */
  private items: PendingPreviewInvoker[] = [];

  /**
   * 注册待应用动作（同 id 覆盖）
   * @param id 唯一 id
   * @param sourceToolName 产生预览的工具名
   * @param onInvoked 应用/丢弃回调
   */
  registerPendingInvoker(
    id: string,
    sourceToolName: string,
    onInvoked: (input: unknown) => Promise<unknown> | unknown,
  ): void {
    this.removePendingInvoker(id);
    this.items.push({ id, sourceToolName, onInvoked });
  }

  /**
   * 移除指定待应用动作
   * @param id 唯一 id
   */
  removePendingInvoker(id: string): void {
    this.items = this.items.filter((item) => item.id !== id);
  }

  /** 清空全部待应用动作 */
  clearPendingInvokers(): void {
    this.items = [];
  }

  /** 取最近注册的待应用动作 */
  peekPendingInvoker(): ((input: unknown) => Promise<unknown> | unknown) | undefined {
    return this.items.at(-1)?.onInvoked;
  }
}

/** worker 会话条目 */
export interface WorkerSession {
  /** 常驻文件套件会话 */
  session: IdeToolVendorToolSession;
  /** 能力工具会话（独立设置实例：外置浏览器有头、桌面坐标安全上限） */
  capabilitySession: CapabilityToolSession;
  /** 常驻工具实例缓存 */
  tools: Map<IdeToolName, IdeToolVendorTool>;
  /** 能力工具实例缓存（桌面会话控制器随会话复用） */
  capabilityTools: Map<IdeCapabilityToolName, CapabilityToolHandler>;
  /** 暂存预览队列（ast_edit 等工具注册待应用动作，resolve/reject 消费） */
  pendingQueue: PendingPreviewQueue;
  /** 活跃模型名（分档挂点） */
  activeModel?: string;
  /** 外置浏览器登录态策略 */
  browserMode?: 'auto' | 'dedicated';
}

/** describe 会话桶：按活跃模型隔离（session 闭包捕获本桶模型，杜绝并发 describe 帧的全局竞态） */
export interface DescribeBucket {
  session: IdeToolVendorToolSession;
  tools: Map<IdeToolName, IdeToolVendorTool>;
}
