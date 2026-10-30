/**
 * streamSalvageCore — transient 流错误就地恢复的纯函数部分。
 *
 * 主循环收到流错误（非用户中止）时，若本轮存在"已发起但未回结果"的工具调用，
 * 以「SDK 已产出的响应消息 + 未配对调用的合成失败结果」重建流继续，
 * 保留断流前已完成的探索产出（已读文件/已产出文本/思考），模型从断点续跑而非整轮重来。
 * 合成结果保持 tool_use/tool_result 配对不变量（避免下一轮 API 因配对悬空报错）。
 * 重建流与事件消费在 ideChatService 主循环。
 */

import type { ModelMessage } from 'ai';
import { classifyIdeToolConcurrency } from './toolConcurrencyScheduler';

/** 恢复轮数上限（跨 turn 恢复上限 2，防异常 Provider 无限循环烧钱） */
export const IDE_STREAM_SALVAGE_MAX = 2;

/** transient 流错误特征：传输/流读取类可恢复故障（网络断开、流提前终止、服务端 5xx 等） */
const TRANSIENT_STREAM_ERROR_RE =
  /(stream|socket|network|connection|econn|epipe|terminated|fetch failed|timeout|reset by peer|premature close|overloaded|internal[ _]server[ _]error|server[ _]error|5\d\d|interrupted|aborted before)/i;

/** 非 transient 特征：拒绝/权限/配额类错误重试无意义（恢复后必然再次失败） */
const NON_TRANSIENT_STREAM_ERROR_RE =
  /(refus|safety|content[_ ]?filter|moderation|invalid[_ ]?api[_ ]?key|unauthorized|401|403|permission denied|billing|quota|insufficient)/i;

/**
 * 判定流错误是否为可恢复的 transient 故障
 * @param errorText 错误文本（code + message 合并）
 * @returns true 可恢复（重建流续跑）；false 不可恢复（走原失败收尾）
 */
export function isTransientIdeStreamError(errorText: string): boolean {
  if (!errorText.trim()) {
    return false;
  }
  if (NON_TRANSIENT_STREAM_ERROR_RE.test(errorText)) {
    return false;
  }
  return TRANSIENT_STREAM_ERROR_RE.test(errorText);
}

/** 断流时未回结果的工具调用（主循环 tool-call 登记并随结果回填移除） */
export interface SalvageOpenToolCall {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
}

/** 恢复期直执行拿到的真实工具结果（成功走 text，失败走 error-text） */
export interface SalvageRealToolResult {
  resultText: string;
  success: boolean;
}

/** shared 白名单中的续跑排除集：后台任务派发类直执行会重复派发子任务，保持合成中断结果 */
const TAIL_RESUME_EXCLUDED_TOOLS = new Set(['TaskCreate']);

/**
 * 判定工具是否可安全直执行续跑：仅 shared（只读/观察类白名单）且非派发类工具。
 * 写类/未知工具保持合成中断结果——断流时副作用是否已发生未知，
 * 直执行有重复写入风险，交由模型看到中断结果后自行验证决策（fail-safe）
 */
export function isTailResumeSafeTool(toolName: string): boolean {
  return (
    classifyIdeToolConcurrency(toolName) === 'shared' &&
    !TAIL_RESUME_EXCLUDED_TOOLS.has(toolName)
  );
}

/**
 * 未配对调用续跑分区：可安全直执行的（只读）与保持合成结果的（写类/未知）
 * @param openToolCalls 断流时未回结果的全部调用
 * @param isResumableTool 安全性判定（缺省用 shared 白名单分类）
 */
export function partitionTailCallsForResume(
  openToolCalls: readonly SalvageOpenToolCall[],
  isResumableTool: (toolName: string) => boolean = isTailResumeSafeTool,
): { reexecute: SalvageOpenToolCall[]; synthesize: SalvageOpenToolCall[] } {
  const reexecute: SalvageOpenToolCall[] = [];
  const synthesize: SalvageOpenToolCall[] = [];
  for (const tc of openToolCalls) {
    (isResumableTool(tc.toolName) ? reexecute : synthesize).push(tc);
  }
  return { reexecute, synthesize };
}

/**
 * 构造恢复轮消息：SDK 已产出消息 + 未配对工具调用的 assistant 载体与合成失败结果
 * @param messages 首轮发往模型的历史（不含本轮产出）
 * @param priorResponseMessages error 流的 response.messages（已完成 step 的产出；error 时 reject 按空数组兜底）
 * @param openToolCalls 已发起未回结果的工具调用
 * @param reason 断流原因（进入合成结果文案，模型据此判断是否重试）
 * @param realResults 恢复期直执行的真实结果（按 toolCallId；命中调用用真实结果替代合成中断文案）
 * @returns 恢复轮消息数组（无可追加内容时原样返回，避免空 assistant 消息）
 */
export function appendStreamSalvageMessages(
  messages: ModelMessage[],
  priorResponseMessages: ModelMessage[],
  openToolCalls: SalvageOpenToolCall[],
  reason: string,
  realResults?: Map<string, SalvageRealToolResult>,
): ModelMessage[] {
  // info 按 prior 消息分状态收集：assistant 载体已存在的 / 配对结果已存在的（健壮性：
  // info 若 SDK 把出错 step 的 assistant(tool-call) 纳入 response.messages 但无结果，
  // info 仅补 result 不重复构造载体，防同一 toolCallId 双 assistant 载体触发 400）
  const assistantIds = new Set<string>();
  const resultIds = new Set<string>();
  for (const msg of priorResponseMessages) {
    if (msg.role === 'assistant' && typeof msg.content !== 'string') {
      for (const part of msg.content) {
        if (part.type === 'tool-call') {
          assistantIds.add(part.toolCallId);
        }
      }
    }
    if (msg.role === 'tool' && Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part.type === 'tool-result') {
          resultIds.add(part.toolCallId);
        }
      }
    }
  }
  // info 三分：完整配对（载体+结果均在）→ 跳过；仅缺结果 → 补 result；全缺 → 补载体+result
  const needResultOnly = openToolCalls.filter(
    (tc) => assistantIds.has(tc.toolCallId) && !resultIds.has(tc.toolCallId),
  );
  const needBoth = openToolCalls.filter(
    (tc) => !assistantIds.has(tc.toolCallId),
  );
  const appended: ModelMessage[] = [...priorResponseMessages];
  // info 结果输出解析：直执行命中用真实结果（成功 text / 失败 error-text），否则合成中断文案
  const outputFor = (toolCallId: string, toolName: string) => {
    const real = realResults?.get(toolCallId);
    if (real) {
      return real.success
        ? { type: 'text' as const, value: real.resultText }
        : { type: 'error-text' as const, value: real.resultText };
    }
    return {
      type: 'text' as const,
      value:
        `error: stream interrupted before tool "${toolName}" completed (${reason}). ` +
        'Its side effect may or may not have occurred; verify with read-only tools before re-running write operations.',
    };
  };
  if (needBoth.length > 0) {
    // info assistant 载体 + 结果成对追加（保 tool_use/tool_result 配对不变量；直执行命中用真实结果）
    appended.push({
      role: 'assistant',
      content: needBoth.map((tc) => ({
        type: 'tool-call' as const,
        toolCallId: tc.toolCallId,
        toolName: tc.toolName,
        input: tc.args,
      })),
    });
    appended.push({
      role: 'tool',
      content: needBoth.map((tc) => ({
        type: 'tool-result' as const,
        toolCallId: tc.toolCallId,
        toolName: tc.toolName,
        output: outputFor(tc.toolCallId, tc.toolName),
      })),
    });
  }
  if (needResultOnly.length > 0) {
    appended.push({
      role: 'tool',
      content: needResultOnly.map((tc) => ({
        type: 'tool-result' as const,
        toolCallId: tc.toolCallId,
        toolName: tc.toolName,
        output: outputFor(tc.toolCallId, tc.toolName),
      })),
    });
  }
  if (appended.length === 0) {
    return messages;
  }
  return [...messages, ...appended];
}
