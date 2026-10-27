// info 旧内核消息内容编码：思考块 / 工具协议 / 附件 / Token 用量
import type { AgentChatPanelProps } from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { YuanMessagePart } from '../../../components/ai/shared/types/parts';
import type { YunaPanelChatMessage, YunaPanelTokenUsage } from './types';

// info 面板单条消息类型
export type PanelMessage = AgentChatPanelProps['persistedMessages'][number];
// info 面板用户消息 part 类型
export type PanelUserPart = NonNullable<PanelMessage['parts']>[number];
// info 面板 Token 用量类型
export type PanelUsage = NonNullable<AgentChatPanelProps['lastTurnUsage']>;

// info 工具 part 的 data 读取视图
interface ToolPartDataView {
  // info 工具调用唯一标识
  toolCallId?: string;
  // info 工具名称
  toolName?: string;
  // info 工具参数
  args?: Record<string, unknown>;
  // info 工具结果文本
  result?: string;
  // info 结果是否为错误
  isError?: boolean;
}

// info 工具 part 读取结果
interface ToolPartView {
  // info 工具 part 种类
  kind: 'call' | 'result';
  // info 工具 part 载荷
  data: ToolPartDataView;
}

// info 思考块标题（面板无持久化 thinking 字段，按引用块投影）
const THINKING_HEADER = '> **思考**';
// info 工具结果闭合标记（面板协议解析边界）
const TOOL_RESULT_CLOSE = '</tool_result>';
// info 工具结果闭合标记安全替换（零宽非连接符隔断）
const TOOL_RESULT_CLOSE_SAFE = '</tool\u200c_result>';

// info 序列化工具参数（失败时返回空对象文本）
function stringifyToolArgs(args: Record<string, unknown> | undefined): string {
  try {
    return JSON.stringify(args ?? {});
  } catch {
    return '{}';
  }
}

// info 转义工具名引号（避免破坏协议属性）
function escapeToolName(name: string): string {
  return name.replace(/"/g, '&quot;');
}

// info 临时降级：面板 ChatMessage 无 thinking 字段，先投影为引用块；
// info 结构化思考渲染待 P1-17 扩展 packages/ide 的 ChatMessage + ChatMarkdown
function toThinkingBlock(thinking: string): string {
  // info 去除首尾空行后的思考行
  const lines = thinking.trim().split(/\r?\n/);
  // info 逐行加引用前缀
  const quoted = lines.map((line) => (line ? `> ${line}` : '>'));
  return `${THINKING_HEADER}\n${quoted.join('\n')}`;
}

// info 读取工具 part 类型与载荷（兼容 data- 前缀旧格式）
function readToolPart(part: YuanMessagePart): ToolPartView | null {
  // info 原始 part 判别字符串
  const type = String(part.type ?? '');
  // info 调用或结果种类
  const kind = type === 'data-tool-call' || type === 'tool-call'
    ? 'call'
    : type === 'data-tool-result' || type === 'tool-result'
      ? 'result'
      : null;
  if (!kind) {
    return null;
  }
  // info 载荷优先取 data 字段，旧格式回退顶层
  const data = (part as { data?: ToolPartDataView }).data ?? (part as ToolPartDataView);
  return { kind, data };
}

// info 判断工具 part 是否可映射为面板协议（仅调用/结果）
export function isMappableToolPart(part: YuanMessagePart): boolean {
  return readToolPart(part) !== null;
}

// info 错误 part 的读取视图
interface ErrorPartView {
  // info 错误文案
  message?: string;
}

// info 提取错误 part 的可见文案（兼容 data-error 与旧 error）
export function extractErrorPartText(part: YuanMessagePart): string | null {
  // info 当前 part 判别字符串
  const type = String(part.type ?? '');
  if (type !== 'data-error' && type !== 'error') {
    return null;
  }
  // info 载荷优先取 data 字段，旧格式回退顶层
  const view = (part as { data?: ErrorPartView; message?: string }).data ?? (part as ErrorPartView);
  // info 去空白后的错误文案
  const text = view.message?.trim();
  return text ? text : null;
}

// info 工具 parts 转面板可解析的调用/结果协议
function toolPartsToProtocol(parts: ReadonlyArray<YuanMessagePart>): string {
  // info 协议片段集合
  const blocks: string[] = [];
  for (const part of parts) {
    // info 当前工具 part 读取结果
    const view = readToolPart(part);
    if (!view) {
      continue;
    }
    // info 工具名称与参数
    const name = escapeToolName(view.data.toolName ?? 'tool');
    if (view.kind === 'call') {
      blocks.push(`<tool_call tool="${name}">${stringifyToolArgs(view.data.args)}</tool_call>`);
      continue;
    }
    // info 工具结果文本（防止闭合标记提前截断）
    const result = String(view.data.result ?? '').split(TOOL_RESULT_CLOSE).join(TOOL_RESULT_CLOSE_SAFE);
    // info 结果成功标记
    const success = view.data.isError ? 'false' : 'true';
    blocks.push(`<tool_result tool="${name}" success="${success}">${result}</tool_result>`);
  }
  return blocks.join('\n');
}

// info 用户附件转面板文件引用 part（仅展示真实附件，不伪造元数据）
export function mapLegacyFilesToParts(
  files: ReadonlyArray<{ name: string; path?: string }> | undefined,
): PanelUserPart[] | undefined {
  if (!files?.length) {
    return undefined;
  }
  return files.map((file) => ({
    kind: 'file_ref',
    relPath: file.path ?? file.name,
    label: file.name,
  }));
}

// info 旧内核 Token 用量转面板用量
export function mapTokenUsage(usage: YunaPanelTokenUsage | undefined): PanelUsage | null {
  if (!usage) {
    return null;
  }
  // info 面板用量（只映射同义字段）
  const mapped: PanelUsage = {};
  if (usage.inputTokens !== undefined) {
    mapped.inputTokens = usage.inputTokens;
  }
  if (usage.outputTokens !== undefined) {
    mapped.outputTokens = usage.outputTokens;
  }
  if (usage.cachedTokens !== undefined) {
    mapped.cacheReadTokens = usage.cachedTokens;
  }
  return mapped.inputTokens === undefined &&
    mapped.outputTokens === undefined &&
    mapped.cacheReadTokens === undefined
    ? null
    : mapped;
}

// info 单条消息转面板消息（思考 / 工具 / 正文 / 附件 / 错误）
export function toPanelMessage(message: YunaPanelChatMessage): PanelMessage {
  // info 拼接顺序：思考、工具过程、最终正文
  const blocks: string[] = [];
  if (message.thinking?.trim()) {
    blocks.push(toThinkingBlock(message.thinking));
  }
  // info 工具协议文本
  const protocol = toolPartsToProtocol(message.toolParts ?? []);
  if (protocol) {
    blocks.push(protocol);
  }
  if (message.content.trim()) {
    blocks.push(message.content.trim());
  }
  // info 错误 part 转可见错误文案（避免仅 data-error 时出现空白气泡）
  const errorTexts = (message.toolParts ?? [])
    .map(extractErrorPartText)
    .filter((text): text is string => text !== null);
  if (errorTexts.length > 0) {
    blocks.push(errorTexts.join('\n\n'));
  }
  // info 用户附件映射为文件引用 part
  const fileParts = message.role === 'user' ? mapLegacyFilesToParts(message.files) : undefined;
  // info 存在附件时补正文 part，避免面板按 parts 渲染时丢失用户文本
  const parts = fileParts && message.content.trim()
    ? [{ kind: 'text' as const, text: message.content }, ...fileParts]
    : fileParts;
  // info 错误 part 明确标记失败态，供面板渲染错误样式与重试入口
  const errorText = errorTexts.join('\n\n');
  return {
    id: message.id,
    role: message.role,
    content: blocks.join('\n\n'),
    ...(errorText ? { status: 'failed' as const, error: { detail: errorText, retryable: true } } : {}),
    ...(parts ? { parts } : {}),
  };
}
