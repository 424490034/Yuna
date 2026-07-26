// info TraceFlushListener - trace 自动 flush 监听器
// info 流终态时调用 TraceStorageService.saveSpans 持久化内存中的 span 到磁盘
// info 避免 trace 数据滞留在内存中（saveSpans 当前无调用方）
// info flush 失败不阻断流（best-effort），仅记录警告日志

import { aiLogger } from '../../../../logger';
import type { TraceStorageService } from '../../../observability/storage/TraceStorageService';
import type {
  StreamChunkPayload,
  StreamDonePayload,
  StreamErrorPayload,
  StreamListener,
  ListenerKind,
} from '../types';

// info TraceFlushListener 实现
// info onDone/onError/onPaused 均触发 flush，保留错误现场与暂停时的 trace 数据
export class TraceFlushListener implements StreamListener {
  readonly id: string;

  // info TD2: Listener 类型 - 标记为 persistence，避免 broadcastTopicError 循环触发
  readonly kind: ListenerKind = 'persistence';

  // info 构造函数 - 注入 topicId 与可选的 TraceStorageService 实例
  // info traceStorageService 为 undefined 时 flush 为 no-op（trace 未启用场景）
  constructor(
    private readonly topicId: string,
    private readonly traceStorageService?: TraceStorageService,
  ) {
    this.id = `persistence:trace:${topicId}`;
  }

  // info chunk 回调 - trace flush 不关心单条 chunk
  onChunk(_payload: StreamChunkPayload): void {
    // no-op
  }

  // info 流正常完成 - flush 该 topic 的所有 trace span 到磁盘
  async onDone(_payload: StreamDonePayload): Promise<void> {
    await this.flush();
  }

  // info 流暂停 / 中止 - flush 保留暂停时的 trace 现场
  async onPaused(_payload: StreamDonePayload): Promise<void> {
    await this.flush();
  }

  // info 流错误 - flush 保留错误现场供后续诊断
  async onError(_payload: StreamErrorPayload): Promise<void> {
    await this.flush();
  }

  // info 始终存活 - 直到流终态被显式清理
  isAlive(): boolean {
    return true;
  }

  // info 私有：执行 flush - best-effort，失败仅记录日志不抛出
  // info traceStorageService 未注入或未激活时为 no-op
  private async flush(): Promise<void> {
    if (!this.traceStorageService) {
      return;
    }

    try {
      await this.traceStorageService.saveSpans(this.topicId);
    } catch (err) {
      // info flush 失败不阻断流，仅记录警告
      aiLogger.warn(
        `[TraceFlushListener] flush trace spans 失败: ${err instanceof Error ? err.message : String(err)}`,
        { topicId: this.topicId },
      );
    }
  }
}
