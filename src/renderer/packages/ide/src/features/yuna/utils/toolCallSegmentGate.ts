/**
 * tool_call 段的渲染门（纯函数，供 ChatMarkdown 渲染分支调用）：
 * - live blocks 路径（块内已含，不合并预览与文本解析）：tool_call 段是工具卡唯一来源，必须渲染；
 * - 文本 marker 解析路径且已显式抑制重复：不渲染，避免与预览卡片重复。
 */
export interface ToolCallSegmentGateInput {
  /** 是否处于「抑制待定活动文本簇」状态（流式期间且有工具块/预览时为真） */
  hidePendingActivityTextCluster: boolean;
  /** 回合是否仍在进行（流式或工具执行中） */
  showAgentWorking: boolean;
  /** 当前是否走 live blocks 渲染路径 */
  useLiveBlockRender: boolean;
}

/** 判定 tool_call 段本轮是否渲染 */
export function shouldRenderToolCallSegment(input: ToolCallSegmentGateInput): boolean {
  const { hidePendingActivityTextCluster, showAgentWorking, useLiveBlockRender } = input;
  if (!hidePendingActivityTextCluster || !showAgentWorking) {
    return true;
  }
  // info 抑制只对文本 marker 路径生效：live blocks 路径下该段是唯一来源，丢弃会让流式期间工具 UI 整体缺失
  return useLiveBlockRender;
}
