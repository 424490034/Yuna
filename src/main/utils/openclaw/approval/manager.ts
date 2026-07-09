/**
 * 审批管理器
 * 负责审批队列管理、事件转发、RPC 调用
 */
import { EventEmitter } from 'events';
import { BrowserWindow } from 'electron';
import type {
  ExecApprovalDecision,
  ExecApprovalEvent,
  ExecApprovalQueueState,
  ExecApprovalRequest,
  ExecApprovalResolved,
} from './types';
import { logger } from '../utils/logger';
/** 清理定时器间隔 (每分钟) */
const CLEANUP_INTERVAL_MS = 60_000;

export class ExecApprovalManager extends EventEmitter {
  /** 待处理队列 */
  private pending: ExecApprovalRequest[] = [];
  /** 订阅的渲染进程窗口集合 */
  private subscribers: Set<BrowserWindow> = new Set();
  /** 定时清理定时器 */
  private cleanupTimer: NodeJS.Timeout | null = null;
  /** 队列版本号 */
  private version: number = 0;
  /** Gateway RPC 调用方法 */
  private gatewayRpc:
    | ((method: string, params?: unknown) => Promise<unknown>)
    | null = null;

  constructor() {
    super();
    this.startCleanupTimer();
  }

  /**
   * 设置 Gateway RPC 调用方法
   */
  setGatewayRpc(
    rpcFn: (method: string, params?: unknown) => Promise<unknown>,
  ): void {
    this.gatewayRpc = rpcFn;
  }

  /**
   * 获取当前审批队列快照
   */
  getQueue(): ExecApprovalQueueState {
    return {
      pending: [...this.pending],
      version: this.version,
    };
  }

  /**
   * 处理审批请求事件（来自 Gateway）
   */
  handleRequested(request: ExecApprovalRequest): void {
    // 检查是否已过期
    if (request.expiresAtMs < Date.now()) {
      logger.debug(
        `[ExecApproval] 收到已过期的审批请求: ${request.id}，已忽略`,
      );
      return;
    }

    const exists = this.pending.find((item) => item.id === request.id);
    if (exists) return;

    this.pending.unshift(request);
    this.version++;

    this.broadcastEvent({
      type: 'requested',
      payload: request,
      timestamp: Date.now(),
    });

    this.broadcastQueueUpdate();

    logger.info(`[ExecApproval] 收到审批请求: ${request.request.command}`);
  }

  /**
   * 处理审批解决事件（来自 Gateway）
   */
  handleResolved(resolved: ExecApprovalResolved): void {
    const beforeLen = this.pending.length;
    this.pending = this.pending.filter((item) => item.id !== resolved.id);

    if (this.pending.length !== beforeLen) {
      this.version++;
      this.broadcastEvent({
        type: 'resolved',
        payload: resolved,
        timestamp: Date.now(),
      });
      this.broadcastQueueUpdate();
    }
  }

  /**
   * 解决审批（用户决策后调用）
   */
  async resolve(id: string, decision: ExecApprovalDecision): Promise<boolean> {
    try {
      if (!this.gatewayRpc) {
        logger.warn('[ExecApproval] Gateway RPC 未设置，无法发送决策');
        return false;
      }

      await this.gatewayRpc('exec.approval.resolve', { id, decision });
      logger.info(`[ExecApproval] 审批决策已发送: ${id} -> ${decision}`);
      return true;
    } catch (error) {
      logger.error(`[ExecApproval] 发送审批决策失败:`, error);
      return false;
    }
  }

  /**
   * 订阅审批事件流
   */
  subscribe(window: BrowserWindow): void {
    this.subscribers.add(window);

    const queue = this.getQueue();
    window.webContents.send('openclaw-exec-approval-event', {
      type: 'queue-updated',
      payload: queue.pending,
      timestamp: Date.now(),
    } as ExecApprovalEvent);

    window.once('closed', () => {
      this.unsubscribe(window);
    });
  }

  /**
   * 取消订阅
   */
  unsubscribe(window: BrowserWindow): void {
    this.subscribers.delete(window);
  }

  /**
   * 启动定时清理任务
   */
  private startCleanupTimer(): void {
    this.cleanupTimer = setInterval(() => {
      this.cleanExpired();
    }, CLEANUP_INTERVAL_MS);
  }

  /**
   * 清理过期审批请求
   */
  private cleanExpired(): void {
    const now = Date.now();
    const expired = this.pending.filter((r) => r.expiresAtMs < now);

    if (expired.length > 0) {
      this.pending = this.pending.filter((r) => r.expiresAtMs >= now);
      this.version++;

      for (const request of expired) {
        this.broadcastEvent({
          type: 'expired',
          payload: request,
          timestamp: now,
        });
      }

      this.broadcastQueueUpdate();
      logger.info(`[ExecApproval] 已清理 ${expired.length} 个过期审批`);
    }
  }

  /**
   * 广播事件到所有订阅者
   */
  private broadcastEvent(event: ExecApprovalEvent): void {
    for (const window of this.subscribers) {
      if (!window.isDestroyed()) {
        window.webContents.send('openclaw-exec-approval-event', event);
      }
    }
  }

  /**
   * 广播队列更新
   */
  private broadcastQueueUpdate(): void {
    this.broadcastEvent({
      type: 'queue-updated',
      payload: [...this.pending],
      timestamp: Date.now(),
    });
  }

  /**
   * 停止管理器，释放资源
   */
  stop(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.subscribers.clear();
    this.removeAllListeners();
    this.pending = [];
  }
}

let approvalManagerInstance: ExecApprovalManager | null = null;

/**
 * 获取审批管理器单例
 */
export function getApprovalManager(): ExecApprovalManager {
  if (!approvalManagerInstance) {
    approvalManagerInstance = new ExecApprovalManager();
  }
  return approvalManagerInstance;
}
