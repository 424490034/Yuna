/**
 * cordisAssistantStreamFrames — `agent/assistant-stream` 密集帧构造与按线程状态机。
 *
 * 官方契约（dsh-agent-loop / dsh-api-session-controller）：
 *   - 载荷 `{ agent, frame }`，frame 仅允许 start/chunk/end 三类
 *   - 每个 attach 生命周期内 revision 从 1 起逐帧递增（不可跳号）
 *   - chunk 帧携带 `{ type:'text-delta', index, text }` 模型块与自增帧 index
 *   - end 帧 index 为本次尝试已发出的 chunk 数，outcome 标明提交/放弃
 */
import type { AssistantStreamFrame } from '@deepseek-ai/dsh-agent';
import type { StreamChunk } from '@deepseek-ai/dsh-llm';

/** 结束帧结果（官方 committed/abandoned 口径，seq 为会话日志序号） */
export type CordisAssistantStreamOutcome =
  | { kind: 'committed'; eventType: 'assistant/message' | 'assistant/attempt'; seq: number }
  | { kind: 'abandoned' };

/** 单线程助手流帧状态 */
interface CordisThreadStreamState {
  /** 已分配的最大修订号（下一帧 ++ 使用） */
  revision: number;
  /** 已分配的尝试序号（生成 attemptId） */
  attemptCounter: number;
  /** 当前活跃尝试（无文本增量时为空） */
  active?: CordisActiveAttemptState;
}

/** 活跃尝试状态 */
interface CordisActiveAttemptState {
  /** 尝试标识（线程 id:序号） */
  attemptId: string;
  /** 下一个 chunk 帧的密集序号 */
  index: number;
}

/**
 * 把普通对象断言为官方助手流帧
 *
 * @param frame 帧字段对象
 * @returns 官方类型的帧
 */
function asAssistantStreamFrame(frame: Record<string, unknown>): AssistantStreamFrame {
  return frame as unknown as AssistantStreamFrame;
}

/**
 * 按线程维护助手流密集帧序列
 *
 * 宿主仅拥有文本增量投影面：首次增量自动补 start 帧，步骤收口补 end 帧。
 */
export class CordisAssistantStreamFrames {
  /** 线程 id → 流状态表 */
  private readonly states = new Map<string, CordisThreadStreamState>();

  /**
   * 追加文本增量帧
   *
   * @param params 线程 id、文本、轮次、步号、可选块索引与时间戳
   * @returns 本次应派发的帧（首次含 start 帧，随后 chunk 帧）
   */
  pushTextDelta(params: {
    threadId: string;
    text: string;
    turn: number;
    step: number;
    blockIndex?: number;
    now?: number;
  }): AssistantStreamFrame[] {
    // info 空文本不产生模型块，避免无意义 start/chunk
    if (!params.text) {
      return [];
    }
    const state = this.stateOf(params.threadId);
    const frames: AssistantStreamFrame[] = [];
    if (!state.active) {
      state.attemptCounter += 1;
      const attemptId = `${params.threadId}:${state.attemptCounter}`;
      state.active = { attemptId, index: 0 };
      frames.push(
        asAssistantStreamFrame({
          type: 'start',
          attemptId,
          revision: ++state.revision,
          turn: params.turn,
          step: params.step,
        }),
      );
    }
    const active = state.active;
    const chunk: StreamChunk = {
      type: 'text-delta',
      index: params.blockIndex ?? 0,
      text: params.text,
    };
    frames.push(
      asAssistantStreamFrame({
        type: 'chunk',
        attemptId: active.attemptId,
        revision: ++state.revision,
        index: active.index,
        time: params.now ?? Date.now(),
        chunk,
      }),
    );
    active.index += 1;
    return frames;
  }

  /**
   * 结束当前活跃尝试并产出 end 帧
   *
   * @param threadId 线程 id
   * @param outcome 结束结果
   * @returns end 帧（无活跃尝试时为空数组）
   */
  endAttempt(threadId: string, outcome: CordisAssistantStreamOutcome): AssistantStreamFrame[] {
    const state = this.states.get(threadId);
    const active = state?.active;
    if (!state || !active) {
      return [];
    }
    state.active = undefined;
    return [
      asAssistantStreamFrame({
        type: 'end',
        attemptId: active.attemptId,
        revision: ++state.revision,
        index: active.index,
        outcome,
      }),
    ];
  }

  /**
   * 清理线程流状态（会话销毁/测试）
   *
   * @param threadId 线程 id
   */
  dispose(threadId: string): void {
    this.states.delete(threadId);
  }

  /** 清空全部线程流状态（测试隔离） */
  clear(): void {
    this.states.clear();
  }

  /**
   * 读取或初始化线程状态
   *
   * @param threadId 线程 id
   * @returns 该线程的流状态
   */
  private stateOf(threadId: string): CordisThreadStreamState {
    let state = this.states.get(threadId);
    if (!state) {
      state = { revision: 0, attemptCounter: 0 };
      this.states.set(threadId, state);
    }
    return state;
  }
}
