/**
 * 轮次结束接线：会话内部用 agent_pause / agent_end 区分「运行中停驻」与「整轮结束」，
 * 对外线缆（事件流 / 协作中转）统一编码为带 isTerminal 标记的 agent_end。
 * 编码与会话内事件、解码与本地事件一一对应，保证跨进程语义不丢失。
 */

/** 会话内停驻事件：本轮循环停下但整轮仍在继续 */
export interface LoopPauseEvent {
  /** 事件类型 */
  type: 'agent_pause';
  /** 截至停驻的消息快照 */
  messages: readonly unknown[];
  /** 模型是否已完成本次回合 */
  yielded: boolean;
  /** 只剩余外部工作（后台任务 / 子代理 / 对等消息）可唤醒本轮 */
  awaiting: boolean;
}

/** 会话内整轮结束事件 */
export interface LoopEndEvent {
  /** 事件类型 */
  type: 'agent_end';
  /** 整轮消息快照 */
  messages: readonly unknown[];
}

/** 会话内轮次结束事件 */
export type LoopSessionEvent = LoopPauseEvent | LoopEndEvent;

/** 线缆上的轮次结束事件：停驻与结束都以 agent_end 表达 */
export type WireLoopEndEvent = {
  /** 事件类型 */
  type: 'agent_end';
  /** 消息快照 */
  messages: readonly unknown[];
  /** 是否整轮结束（false 表示运行中停驻） */
  isTerminal: boolean;
  /** 模型是否完成本次回合 */
  yielded: boolean;
  /** 只剩余外部工作可唤醒本轮（仅停驻事件携带） */
  awaitingAsyncWork?: true;
};

/**
 * 会话事件编码为线缆事件：停驻降级为 isTerminal=false 的 agent_end。
 * @param event 会话内事件
 * @returns 线缆事件
 */
export function toWireLoopEvent(event: LoopSessionEvent): WireLoopEndEvent {
  if (event.type === 'agent_pause') {
    return {
      type: 'agent_end',
      messages: event.messages,
      isTerminal: false,
      yielded: event.yielded,
      ...(event.awaiting ? { awaitingAsyncWork: true } : {}),
    };
  }
  return {
    type: 'agent_end',
    messages: event.messages,
    isTerminal: true,
    yielded: true,
  };
}

/**
 * 线缆事件解码为会话事件：isTerminal=false 还原为停驻；
 * 缺省标记（旧对端）按整轮结束处理。
 * @param event 线缆事件或会话事件
 * @returns 会话内事件
 */
export function fromWireLoopEvent(
  event: WireLoopEndEvent | LoopSessionEvent,
): LoopSessionEvent {
  if (event.type !== 'agent_end' || !('isTerminal' in event)) {
    return event;
  }
  if (event.isTerminal !== false) {
    return { type: 'agent_end', messages: event.messages };
  }
  return {
    type: 'agent_pause',
    messages: event.messages,
    yielded: event.yielded,
    awaiting: event.awaitingAsyncWork === true,
  };
}

/** 轮次收尾布尔输入的接线参数 */
export interface LoopEndWireInput {
  /** 是否仍有外部工作可唤醒本轮（true 编码为停驻） */
  awaitingAsyncWork: boolean;
  /** 模型是否完成本次回合（缺省 true） */
  yielded?: boolean;
  /** 消息快照（缺省空） */
  messages?: readonly unknown[];
}

/**
 * 从轮次收尾状态构建线缆事件：有外部待办即停驻，否则整轮结束。
 * @param input 收尾输入
 * @returns 线缆事件
 */
export function buildLoopEndWire(input: LoopEndWireInput): WireLoopEndEvent {
  const messages = input.messages ?? [];
  if (input.awaitingAsyncWork) {
    return toWireLoopEvent({
      type: 'agent_pause',
      messages,
      yielded: input.yielded ?? true,
      awaiting: true,
    });
  }
  return toWireLoopEvent({ type: 'agent_end', messages });
}
