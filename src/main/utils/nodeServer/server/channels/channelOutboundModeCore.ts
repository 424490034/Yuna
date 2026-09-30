/**
 * channelOutboundModeCore — 渠道出站发送模式决策纯核心（洋葱圈 Core 层，无 IO）
 *
 * 背景：`ChannelAdapter.update()` 仅部分渠道实现。未实现消息编辑的渠道若走流式路径，
 * `startStream` 只会发出一条空消息，后续 `update` 全部被忽略 —— 用户收不到任何回复内容。
 * 因此出站必须按能力声明分流到「流式编辑」或「一次性发送」两条路径。
 */

/** 出站发送模式 */
export type ChannelOutboundMode = 'streaming' | 'batch';

/** 决策所需的最小能力字段 */
export type ChannelOutboundCapability = {
  /** 渠道是否支持流式编辑已发消息 */
  supportsStreaming: boolean;
};

/**
 * 按能力声明决策出站发送模式。
 *
 * @param capabilities 渠道能力声明
 * @returns `streaming` 表示边生成边编辑；`batch` 表示收齐后一次性发送
 */
export function resolveChannelOutboundMode(
  capabilities: ChannelOutboundCapability,
): ChannelOutboundMode {
  return capabilities.supportsStreaming === true ? 'streaming' : 'batch';
}
