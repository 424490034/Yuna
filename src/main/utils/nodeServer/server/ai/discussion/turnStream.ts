// info 讨论回合流映射：ai 包 fullStream → 回合统一事件流（text-delta 正文 + tool-call 状态步），真实现与测试隔离的轻量模块
/** 回合流块（讨论回合统一形状：文本增量 + 工具调用步） */
export type TurnStreamChunk = { type: 'text-delta'; textDelta: string } | { type: 'tool-call'; toolName: string };

/** 将 ai 包 fullStream 转为回合事件流（text-delta 与 tool-call，其余块丢弃）；导出以便契约测试锁定字段形状 */
export async function* mapTurnStream(fullStream: AsyncIterable<unknown>): AsyncIterable<TurnStreamChunk> {
  for await (const part of fullStream) {
    const partType = (part as { type?: string }).type;
    // info 文本增量块：正文流（字幕/TTS 源）；ai 包 v6 fullStream 的 text-delta 块正文在 text 字段（实机诊断实锤），delta 为兼容兜底
    if (partType === 'text-delta') {
      const textDelta = (part as { text?: unknown }).text ?? (part as { delta?: unknown }).delta;
      if (typeof textDelta === 'string') {
        yield { type: 'text-delta', textDelta };
      }
    } else if (partType === 'tool-call') {
      // info 工具调用块：仅取工具名做状态广播
      const toolName = (part as { toolName?: unknown }).toolName;
      if (typeof toolName === 'string') {
        yield { type: 'tool-call', toolName };
      }
    }
  }
}
