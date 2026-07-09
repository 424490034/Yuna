// info TopicStreamSubscription — per-topic 多分支流订阅管理
// info 管理同一 topicId 下的多个流订阅，支持 lazy attach / delayed detach

import type { UIMessageChunk } from 'ai';

// info 流分支 ID
export type BranchId = string;

// info chunk 消费回调
export type ChunkConsumer = (chunk: UIMessageChunk) => void;

// info 流分支状态
type BranchStatus = 'active' | 'detached' | 'replaced';

// info 单个流分支
interface StreamBranch {
  // info 分支 ID
  branchId: BranchId;
  // info 消费回调
  consumer: ChunkConsumer;
  // info 分支状态
  status: BranchStatus;
  // info 移除回调
  onRemove?: () => void;
}

// info TopicStreamSubscription — per-topic 多分支流订阅管理器
export class TopicStreamSubscription {
  // info 话题 ID
  private topicId: string;

  // info 活跃分支映射
  private branches: Map<BranchId, StreamBranch> = new Map();

  constructor(topicId: string) {
    this.topicId = topicId;
  }

  // info 添加或替换分支
  attach(branchId: BranchId, consumer: ChunkConsumer, onRemove?: () => void): void {
    // info 替换已有分支（regenerate 场景）
    const existing = this.branches.get(branchId);
    if (existing) {
      existing.status = 'replaced';
      this.branches.delete(branchId);
    }

    this.branches.set(branchId, {
      branchId,
      consumer,
      status: 'active',
      onRemove,
    });
  }

  // info 分离分支（标记而不立即删除，等待自然结束）
  detach(branchId: BranchId): void {
    const branch = this.branches.get(branchId);
    if (branch) {
      branch.status = 'detached';
    }
  }

  // info 分发 chunk 到所有活跃/已分离分支
  dispatch(chunk: UIMessageChunk): void {
    for (const branch of this.branches.values()) {
      try {
        branch.consumer(chunk);
      } catch {
        // info 隔离 consumer 异常
      }
    }
  }

  // info 批量分发多个 chunk
  dispatchBatch(chunks: UIMessageChunk[]): void {
    for (const chunk of chunks) {
      this.dispatch(chunk);
    }
  }

  // info 移除分支
  remove(branchId: BranchId): void {
    const branch = this.branches.get(branchId);
    if (branch) {
      branch.onRemove?.();
      this.branches.delete(branchId);
    }
  }

  // info 移除所有分支
  dispose(): void {
    for (const branch of this.branches.values()) {
      branch.onRemove?.();
    }
    this.branches.clear();
  }

  // info 获取活跃分支数量
  getActiveCount(): number {
    let count = 0;
    for (const branch of this.branches.values()) {
      if (branch.status === 'active') {
        count++;
      }
    }
    return count;
  }

  // info 获取所有分支状态
  isActive(): boolean {
    return this.getActiveCount() > 0;
  }
}
