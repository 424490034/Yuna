/**
 * 会话生命周期管理器
 * 参照agents-uni/chat的ChatEngine暂停/恢复会话机制
 * 切换公司时：暂停当前会话（保存编排状态+取消事件订阅）→ 恢复目标会话
 */

/* 会话状态快照 */
interface SessionSnapshot {
  /* 公司ID */
  companyId: string;
  /* 活跃的Agent ID列表 */
  activeAgentIds: string[];
  /* 编排状态快照JSON */
  orchestrationSnapshot: string | null;
  /* 流式输出缓冲区 */
  streamingBuffers: Map<string, string>;
  /* 快照时间 */
  snapshotAt: number;
}

/**
 * 会话生命周期管理器
 * 参照agents-uni/chat的ChatEngine
 * 管理群聊会话的暂停/恢复/切换
 */
export class SessionLifecycleManager {
  /* 会话快照缓存 */
  private snapshots: Map<string, SessionSnapshot> = new Map();

  /**
   * 切换公司时的完整生命周期
   * 参照agents-uni/chat的switchSession
   * @param currentCompanyId 当前公司ID（可能为null）
   * @param targetCompanyId 目标公司ID
   * @param getActiveAgentIds 获取公司活跃Agent列表的回调
   * @param getOrchestrationSnapshot 获取编排状态快照的回调
   * @param getStreamingBuffers 获取流式缓冲区的回调
   * @param onClearStreaming 清理流式状态的回调
   * @param onRestoreStreaming 恢复流式状态的回调
   */
  async switchCompany(
    currentCompanyId: string | null,
    targetCompanyId: string,
    getActiveAgentIds: (companyId: string) => string[],
    getOrchestrationSnapshot: (companyId: string) => string | null,
    getStreamingBuffers: () => Map<string, string>,
    onClearStreaming: () => void,
    onRestoreStreaming: (buffers: Map<string, string>) => void,
  ): Promise<void> {
    /* 暂停当前会话 */
    if (currentCompanyId) {
      await this.pauseSession(
        currentCompanyId,
        getActiveAgentIds(currentCompanyId),
        getOrchestrationSnapshot(currentCompanyId),
        getStreamingBuffers(),
      );
    }

    /* 清理当前流式状态 */
    onClearStreaming();

    /* 恢复目标会话 */
    await this.resumeSession(targetCompanyId, onRestoreStreaming);
  }

  /**
   * 暂停会话
   * 参照agents-uni/chat的pauseSession
   * @param companyId 公司ID
   * @param activeAgentIds 活跃Agent列表
   * @param orchestrationSnapshot 编排状态快照
   * @param streamingBuffers 流式缓冲区
   */
  private async pauseSession(
    companyId: string,
    activeAgentIds: string[],
    orchestrationSnapshot: string | null,
    streamingBuffers: Map<string, string>,
  ): Promise<void> {
    /* 保存会话快照（参照agents-uni/chat的ChatEngine，保存流式缓冲区） */
    const snapshot: SessionSnapshot = {
      companyId,
      activeAgentIds,
      orchestrationSnapshot,
      streamingBuffers,
      snapshotAt: Date.now(),
    };
    this.snapshots.set(companyId, snapshot);
  }

  /**
   * 恢复会话
   * 参照agents-uni/chat的resumeSession
   * @param companyId 公司ID
   * @param onRestoreStreaming 恢复流式状态的回调
   */
  private async resumeSession(
    companyId: string,
    onRestoreStreaming: (buffers: Map<string, string>) => void,
  ): Promise<void> {
    const snapshot = this.snapshots.get(companyId);
    if (snapshot) {
      /* 恢复流式缓冲区 */
      onRestoreStreaming(snapshot.streamingBuffers);
    }
  }

  /**
   * 获取会话快照
   * @param companyId 公司ID
   * @returns 快照或null
   */
  getSnapshot(companyId: string): SessionSnapshot | null {
    return this.snapshots.get(companyId) ?? null;
  }

  /**
   * 清除会话快照
   * @param companyId 公司ID
   */
  clearSnapshot(companyId: string): void {
    this.snapshots.delete(companyId);
  }

  /**
   * 清除所有快照
   */
  clearAll(): void {
    this.snapshots.clear();
  }
}

/* 全局会话生命周期管理器实例 */
let globalManager: SessionLifecycleManager | null = null;

/**
 * 获取全局会话生命周期管理器
 * @returns SessionLifecycleManager实例
 */
export function getSessionLifecycleManager(): SessionLifecycleManager {
  if (!globalManager) {
    globalManager = new SessionLifecycleManager();
  }
  return globalManager;
}

/**
 * 销毁全局会话生命周期管理器
 */
export function disposeSessionLifecycleManager(): void {
  if (globalManager) {
    globalManager.clearAll();
    globalManager = null;
  }
}
