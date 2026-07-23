/**
 * Agent 会话运行时服务
 *
 * 管理渠道会话的生命周期，提供会话超时、连接复用等能力。
 * 参考：Cherry Studio AgentSessionRuntimeService
 */
import { aiLogger } from '../../logger';

// info 日志上下文
const CONTEXT = 'AgentSessionRuntimeService';

// info 会话空闲超时时间（5分钟）
const DEFAULT_IDLE_TTL_MS = 5 * 60 * 1000;

// info 会话运行时句柄
export interface SessionRuntimeHandle {
  sessionId: string;
  abortController: AbortController;
  lastActiveAt: number;
  status: 'active' | 'idle' | 'closed';
}

// info 会话运行时服务
class AgentSessionRuntimeService {
  // info 活跃会话映射
  private readonly sessions = new Map<string, SessionRuntimeHandle>();
  // info 空闲超时定时器
  private readonly idleTimers = new Map<string, ReturnType<typeof setTimeout>>();

  /**
   * 注册会话
   */
  registerSession(sessionId: string, abortController: AbortController): SessionRuntimeHandle {
    this.cleanupSession(sessionId);

    const handle: SessionRuntimeHandle = {
      sessionId,
      abortController,
      lastActiveAt: Date.now(),
      status: 'active',
    };
    this.sessions.set(sessionId, handle);
    this.resetIdleTimer(sessionId);
    return handle;
  }

  /**
   * 更新会话活跃时间
   */
  touchSession(sessionId: string): void {
    const handle = this.sessions.get(sessionId);
    if (handle) {
      handle.lastActiveAt = Date.now();
      handle.status = 'active';
      this.resetIdleTimer(sessionId);
    }
  }

  /**
   * 关闭会话
   */
  closeSession(sessionId: string): boolean {
    const handle = this.sessions.get(sessionId);
    if (!handle) return false;

    handle.status = 'closed';
    handle.abortController.abort();
    this.sessions.delete(sessionId);
    this.clearIdleTimer(sessionId);

    aiLogger.info(`[${CONTEXT}] 会话已关闭: ${sessionId}`);
    return true;
  }

  /**
   * 获取会话句柄
   */
  getSession(sessionId: string): SessionRuntimeHandle | undefined {
    return this.sessions.get(sessionId);
  }

  /**
   * 获取会话状态
   */
  getSessionStatus(sessionId: string): SessionRuntimeHandle['status'] | undefined {
    return this.sessions.get(sessionId)?.status;
  }

  /**
   * 清理所有会话
   */
  cleanupAll(): void {
    for (const sessionId of this.sessions.keys()) {
      this.closeSession(sessionId);
    }
  }

  /**
   * 重置空闲定时器
   */
  private resetIdleTimer(sessionId: string): void {
    this.clearIdleTimer(sessionId);
    const timer = setTimeout(() => {
      this.handleIdleTimeout(sessionId);
    }, DEFAULT_IDLE_TTL_MS);
    this.idleTimers.set(sessionId, timer);
  }

  /**
   * 处理空闲超时
   */
  private handleIdleTimeout(sessionId: string): void {
    const handle = this.sessions.get(sessionId);
    if (!handle) return;

    handle.status = 'idle';
    aiLogger.info(`[${CONTEXT}] 会话空闲超时: ${sessionId}`);
    this.closeSession(sessionId);
  }

  /**
   * 清理定时器
   */
  private clearIdleTimer(sessionId: string): void {
    const timer = this.idleTimers.get(sessionId);
    if (timer) {
      clearTimeout(timer);
      this.idleTimers.delete(sessionId);
    }
  }

  /**
   * 清理会话
   */
  private cleanupSession(sessionId: string): void {
    const existing = this.sessions.get(sessionId);
    if (existing) {
      existing.abortController.abort();
      this.sessions.delete(sessionId);
      this.clearIdleTimer(sessionId);
    }
  }
}

export const agentSessionRuntimeService = new AgentSessionRuntimeService();