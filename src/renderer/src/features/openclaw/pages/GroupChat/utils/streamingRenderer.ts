/**
 * 流式渲染节流器
 * 参照Botgroup.chat的api/层SSE流式处理
 * 使用requestAnimationFrame + 最小渲染间隔 + 批量delta合并
 * 解决多Agent并行流式响应时UI更新频率过高的问题
 */

/* 待渲染的增量数据 */
interface PendingDelta {
  /* 房间ID */
  roomId: string;
  /* Agent ID */
  agentId: string;
  /* 增量文本 */
  delta: string;
  /* 增量类型 */
  type: string;
  /* 额外负载 */
  payload: Record<string, unknown>;
}

/* 渲染回调 */
type RenderCallback = (batch: PendingDelta[]) => void;

/* 最小渲染间隔（毫秒） */
const MIN_RENDER_INTERVAL_MS = 50;

/**
 * 流式渲染节流器
 * 参照Botgroup.chat的流式处理 + requestAnimationFrame
 * 批量合并delta，按帧渲染，避免高频更新导致卡顿
 */
export class StreamingRenderer {
  /* 待渲染的增量队列 */
  private pendingDeltas: PendingDelta[] = [];
  /* rAF请求ID */
  private rafId: number | null = null;
  /* 上次渲染时间 */
  private lastRenderTime: number = 0;
  /* 渲染回调 */
  private renderCallback: RenderCallback | null = null;
  /* 是否已销毁 */
  private disposed: boolean = false;

  /**
   * 设置渲染回调
   * @param callback 批量渲染回调
   */
  setRenderCallback(callback: RenderCallback): void {
    this.renderCallback = callback;
  }

  /**
   * 追加流式增量
   * @param roomId 房间ID
   * @param agentId Agent ID
   * @param delta 增量文本
   * @param type 增量类型
   * @param payload 额外负载
   */
  appendDelta(
    roomId: string,
    agentId: string,
    delta: string,
    type: string,
    payload: Record<string, unknown> = {},
  ): void {
    if (this.disposed) return;
    this.pendingDeltas.push({ roomId, agentId, delta, type, payload });
    this.scheduleRender();
  }

  /**
   * 调度渲染
   * 使用requestAnimationFrame + 时间节流
   */
  private scheduleRender(): void {
    if (this.rafId !== null) return;
    if (typeof window === 'undefined') {
      /* 非浏览器环境，直接同步渲染 */
      this.doRender();
      return;
    }
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      const now = Date.now();
      if (now - this.lastRenderTime < MIN_RENDER_INTERVAL_MS) {
        /* 间隔太短，延迟到下一帧 */
        this.rafId = requestAnimationFrame(() => {
          this.rafId = null;
          this.doRender();
        });
        return;
      }
      this.doRender();
    });
  }

  /**
   * 执行渲染
   * 合并相同Agent的delta后批量回调
   */
  private doRender(): void {
    if (this.disposed) return;
    this.lastRenderTime = Date.now();

    /* 取出待渲染队列 */
    const batch = this.pendingDeltas;
    this.pendingDeltas = [];

    if (batch.length === 0 || !this.renderCallback) return;

    /* 合并相同Agent+相同类型的delta */
    const merged = this.mergeDeltas(batch);
    this.renderCallback(merged);
  }

  /**
   * 合并相同Agent+相同类型的delta
   * 减少Store更新次数
   * @param batch 原始增量队列
   * @returns 合并后的增量队列
   */
  private mergeDeltas(batch: PendingDelta[]): PendingDelta[] {
    const mergeMap = new Map<string, PendingDelta>();

    for (const item of batch) {
      const key = `${item.agentId}:${item.type}`;
      const existing = mergeMap.get(key);
      if (existing) {
        /* 合并delta文本 */
        existing.delta += item.delta;
        /* 合并payload */
        existing.payload = { ...existing.payload, ...item.payload };
      } else {
        mergeMap.set(key, { ...item });
      }
    }

    return Array.from(mergeMap.values());
  }

  /**
   * 立即刷新所有待渲染增量
   * 用于流式完成时确保所有内容都已渲染
   */
  flush(): void {
    if (this.rafId !== null) {
      if (typeof window !== 'undefined') {
        cancelAnimationFrame(this.rafId);
      }
      this.rafId = null;
    }
    this.doRender();
  }

  /**
   * 销毁节流器
   */
  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null && typeof window !== 'undefined') {
      cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
    this.pendingDeltas = [];
    this.renderCallback = null;
  }
}

/* 全局流式渲染节流器实例 */
let globalRenderer: StreamingRenderer | null = null;

/**
 * 获取全局流式渲染节流器
 * @returns StreamingRenderer实例
 */
export function getStreamingRenderer(): StreamingRenderer {
  if (!globalRenderer) {
    globalRenderer = new StreamingRenderer();
  }
  return globalRenderer;
}

/**
 * 销毁全局流式渲染节流器
 */
export function disposeStreamingRenderer(): void {
  if (globalRenderer) {
    globalRenderer.dispose();
    globalRenderer = null;
  }
}
