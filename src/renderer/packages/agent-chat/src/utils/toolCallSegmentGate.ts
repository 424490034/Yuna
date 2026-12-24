/**
 * tool_call 段的渲染门（纯函数，供 ChatMarkdown 渲染分支调用）：
 * - live blocks 路径（块内已含，不合并预览与文本解析）：tool_call 段是工具卡唯一来源，必须渲染；
 * - 文本 marker 解析路径：仅当流式工具预览正显示同一工具时抑制（避免与预览卡重复）；
 *   其余情况渲染——否则 tool_call 事件到达（预览清除）到 tool_result 之间 UI 空窗，
 *   表现为「运行时看不到工具调用、对话结束重新进入才展示」。
 */
export interface ToolCallSegmentGateInput {
  /** 是否处于「抑制待定活动文本簇」状态（流式期间且有工具块/预览时为真） */
  hidePendingActivityTextCluster: boolean;
  /** 回合是否仍在进行（流式或工具执行中） */
  showAgentWorking: boolean;
  /** 当前是否走 live blocks 渲染路径 */
  useLiveBlockRender: boolean;
  /** 流式工具预览是否正显示同一工具（仅文本 marker 路径用于去重） */
  previewMatchesTool?: boolean;
}

/** 判定 tool_call 段本轮是否渲染 */
export function shouldRenderToolCallSegment(input: ToolCallSegmentGateInput): boolean {
  const { hidePendingActivityTextCluster, showAgentWorking, useLiveBlockRender, previewMatchesTool } = input;
  if (!hidePendingActivityTextCluster || !showAgentWorking) {
    return true;
  }
  // info live blocks 路径：该段是工具卡唯一来源，丢弃会让流式期间工具 UI 整体缺失
  if (useLiveBlockRender) {
    return true;
  }
  // info 文本 marker 路径：仅与同工具的流式预览重复时抑制，其余渲染（消除执行期空窗）
  return !previewMatchesTool;
}
