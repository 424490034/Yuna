/**
 * in-band 历史编码
 *
 * 口径：
 * - 历史工具调用以方言文本回放（替代原生 tool_calls/tool 消息），
 *   与系统提示词 teaching、实时流解析使用同一套标记形状；
 * - assistant 侧：单调用复用 encodeToolCall，声明区段包装的方言（deepseek/kimi）包一个区段；
 * - tool 侧：按方言结果形状渲染（deepseek 输出令牌 / kimi Return 行 / glm observation / 其余 tool_response）；
 * - 形状回落声明的方言（mistral/gemma/cohere/aly）随默认协议形状编码。
 */
import { encodeToolCall } from './encoder';
import { getDialectProfile, type DialectId, type DialectToolCall } from './types';

/** 历史工具结果条目 */
export interface DialectHistoryResult {
  /** 工具名 */
  name: string;
  /** 结果文本 */
  text: string;
  /** 在本轮连续结果中的序号（kimi functions.id 形态使用） */
  index: number;
}

/**
 * 编码历史工具调用（assistant 侧文本块）
 *
 * @param calls 历史调用列表
 * @param dialectId 方言标识
 * @returns 文本块（空列表返回空串）
 */
export function encodeHistoryToolCalls(
  calls: readonly DialectToolCall[],
  dialectId: DialectId,
): string {
  if (calls.length === 0) {
    return '';
  }
  const profile = getDialectProfile(dialectId);
  // info 令牌形状方言调用块连续排布（与实时流一致），标签形状以换行分隔
  const separator = profile.wrappers ? '' : '\n';
  const rendered = calls.map((call) => encodeToolCall(call, dialectId)).join(separator);
  const wrapper = profile.wrappers?.[0];
  if (!wrapper) {
    return rendered;
  }
  return `${wrapper[0]}${rendered}${wrapper[1]}`;
}

/**
 * 编码历史工具结果（tool 侧文本块）
 *
 * @param results 历史结果列表
 * @param dialectId 方言标识
 * @returns 文本块（空列表返回空串）
 */
export function encodeHistoryToolResults(
  results: readonly DialectHistoryResult[],
  dialectId: DialectId,
): string {
  if (results.length === 0) {
    return '';
  }
  const profile = getDialectProfile(dialectId);
  if (profile.shape === 'deepseek-token') {
    // info 输出令牌包裹（与训练模板的 tool 输出形态一致）
    return results
      .map((result) => `<｜tool▁output▁begin｜>${result.text}<｜tool▁output▁end｜>`)
      .join('\n');
  }
  if (profile.shape === 'kimi-token') {
    // info Return 行形态（functions.名字:序号 + 换行 + 正文）
    return results
      .map((result) => `## Return of functions.${result.name}:${result.index}\n${result.text}`)
      .join('\n');
  }
  if (profile.id === 'minimax') {
    // info function_results 块：每条结果一个 <result>（正文在 <stdout>）
    const blocks = results
      .map(
        (result) =>
          `<result>\n<tool_name>${result.name}</tool_name>\n<stdout>${result.text}</stdout>\n</result>`,
      )
      .join('\n');
    return `<function_results>\n${blocks}\n</function_results>`;
  }
  if (profile.shape === 'harmony-channel') {
    // info 结果以 functions.名字 发回的消息形态回放
    return results
      .map(
        (result) =>
          `<|start|>functions.${result.name} to=assistant<|channel|>commentary<|message|>${result.text}<|end|>`,
      )
      .join('\n');
  }
  if (profile.shape === 'gemini-code') {
    // info tool_outputs 围栏回放；正文中的围栏序列用零宽字符打断，避免提前闭合
    const fenceSafe = (text: string): string => text.split('```').join('`\u200b``');
    return results
      .map((result) => `\`\`\`tool_outputs\n${fenceSafe(result.text)}\n\`\`\``)
      .join('\n');
  }
  const responses = results
    .map((result) => `<tool_response>\n${result.text}\n</tool_response>`)
    .join('\n');
  if (profile.shape === 'glm-key-value') {
    // info observation 区段包裹（该系模板把观察轮包在 observation 内）
    return `<observation>\n${responses}\n</observation>`;
  }
  return responses;
}
