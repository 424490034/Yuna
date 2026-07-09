import type {
  AIKKRecordingReleaseReason,
  AIKKRecordingSessionAcquireRequest,
  AIKKRecordingSessionReleaseRequest,
  AIKKRecordingSessionRenewRequest,
  AIKKRecordingSessionSnapshot,
} from '../types/recording';
import { AIKKRecordingSessionStore } from '../stores/aikkRecordingSessionStore';
import { AIKKEventBroadcastService } from './AIKKEventBroadcastService';

const DEFAULT_KK_RECORDING_TTL_MS = 120_000;

const MIN_RECORDING_TTL_MS = 1_000;

const MAX_RECORDING_TTL_MS = 3_600_000;

export class AIKKRecordingSessionService {
  /** 单例实例 */
  private static instance: AIKKRecordingSessionService;
  /** 录音会话存储 */
  private readonly store = AIKKRecordingSessionStore.getInstance();
  /** 广播服务 */
  private readonly broadcastService = AIKKEventBroadcastService.getInstance();

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): AIKKRecordingSessionService {
    if (!AIKKRecordingSessionService.instance) {
      AIKKRecordingSessionService.instance = new AIKKRecordingSessionService();
    }
    return AIKKRecordingSessionService.instance;
  }

  /** 申请录音会话 */
  acquire(request: AIKKRecordingSessionAcquireRequest): AIKKRecordingSessionSnapshot {
    const currentSnapshot = this.refreshExpiredSession(this.store.getSnapshot());
    const now = Date.now();
    const ttlMs = this.normalizeTtlMs(request.ttlMs);

    if (currentSnapshot.active && currentSnapshot.owner !== request.owner) {
      return this.setLastError(
        currentSnapshot,
        `当前正在录音，请先停止 ${currentSnapshot.owner ?? '未知录音'} 后再使用`,
      );
    }

    const nextSnapshot: AIKKRecordingSessionSnapshot = {
      active: true,
      occupied: true,
      owner: request.owner,
      sourceKind: request.sourceKind,
      startedAt: currentSnapshot.owner === request.owner ? currentSnapshot.startedAt : now,
      updatedAt: now,
      expiresAt: now + ttlMs,
      releaseReason: null,
      lastError: null,
    };

    return this.saveAndBroadcast(nextSnapshot);
  }

  /** 释放录音会话 */
  release(request: AIKKRecordingSessionReleaseRequest): AIKKRecordingSessionSnapshot {
    const currentSnapshot = this.refreshExpiredSession(this.store.getSnapshot());
    if (!currentSnapshot.active) {
      return currentSnapshot;
    }

    if (currentSnapshot.owner !== request.owner) {
      return this.setLastError(
        currentSnapshot,
        `当前录音由 ${currentSnapshot.owner ?? '未知录音'} 占用，${request.owner} 不能释放`,
      );
    }

    return this.clearSession(request.reason ?? 'manual');
  }

  /** 续期录音会话 */
  renew(request: AIKKRecordingSessionRenewRequest): AIKKRecordingSessionSnapshot {
    const currentSnapshot = this.refreshExpiredSession(this.store.getSnapshot());
    if (!currentSnapshot.active) {
      return currentSnapshot;
    }

    if (currentSnapshot.owner !== request.owner) {
      return this.setLastError(
        currentSnapshot,
        `当前录音由 ${currentSnapshot.owner ?? '未知录音'} 占用，${request.owner} 不能续期`,
      );
    }

    const now = Date.now();
    const ttlMs = this.normalizeTtlMs(request.ttlMs);
    const nextSnapshot: AIKKRecordingSessionSnapshot = {
      ...currentSnapshot,
      updatedAt: now,
      expiresAt: now + ttlMs,
      releaseReason: null,
      lastError: null,
    };

    return this.saveAndBroadcast(nextSnapshot);
  }

  /** 获取录音会话状态 */
  getStatus(): AIKKRecordingSessionSnapshot {
    return this.refreshExpiredSession(this.store.getSnapshot());
  }

  /** 刷新过期录音会话 */
  private refreshExpiredSession(snapshot: AIKKRecordingSessionSnapshot): AIKKRecordingSessionSnapshot {
    if (!snapshot.active || !snapshot.expiresAt || snapshot.expiresAt > Date.now()) {
      return snapshot;
    }
    return this.clearSession('timeout');
  }

  /** 规范录音会话 TTL */
  private normalizeTtlMs(ttlMs?: number): number {
    if (!ttlMs || !Number.isFinite(ttlMs)) {
      return DEFAULT_KK_RECORDING_TTL_MS;
    }
    return Math.min(Math.max(ttlMs, MIN_RECORDING_TTL_MS), MAX_RECORDING_TTL_MS);
  }

  /** 清空录音会话 */
  private clearSession(reason: AIKKRecordingReleaseReason): AIKKRecordingSessionSnapshot {
    const now = Date.now();
    const nextSnapshot: AIKKRecordingSessionSnapshot = {
      active: false,
      occupied: false,
      owner: null,
      sourceKind: null,
      startedAt: null,
      updatedAt: now,
      expiresAt: null,
      releaseReason: reason,
      lastError: null,
    };
    return this.saveAndBroadcast(nextSnapshot);
  }

  /** 设置最近错误 */
  private setLastError(
    snapshot: AIKKRecordingSessionSnapshot,
    lastError: string,
  ): AIKKRecordingSessionSnapshot {
    const nextSnapshot: AIKKRecordingSessionSnapshot = {
      ...snapshot,
      lastError,
      updatedAt: Date.now(),
    };
    return this.saveAndBroadcast(nextSnapshot);
  }

  /** 保存并广播录音会话 */
  private saveAndBroadcast(snapshot: AIKKRecordingSessionSnapshot): AIKKRecordingSessionSnapshot {
    const nextSnapshot = this.store.setSnapshot(snapshot);
    this.broadcastService.broadcast('aikk-recording-session-change', {
      session: nextSnapshot,
    });
    return nextSnapshot;
  }
}
