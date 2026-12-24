/** Anthropic 工具结果内容类型（前端消费的最小子集，替代主进程类型依赖） */

/** 文本块 */
type AnthropicTextBlock = {
  type: 'text';
  text: string;
};

/** 图片块 */
type AnthropicImageBlock = {
  type: 'image';
  source: Record<string, unknown>;
};

/** 工具引用块 */
type AnthropicToolReferenceBlock = {
  type: 'tool_reference';
  tool_name: string;
};

/** Anthropic 工具结果内容块 */
export type AnthropicToolResultContentBlock = AnthropicTextBlock | AnthropicImageBlock | AnthropicToolReferenceBlock;

/** Anthropic 工具结果内容 */
export type AnthropicToolResultContent = string | AnthropicToolResultContentBlock[];
