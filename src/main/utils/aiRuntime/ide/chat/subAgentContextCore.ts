/**
 * subAgentContextCore — 子 agent 上下文预算纯核心（洋葱圈 Core 层）
 * 防子 agent 上下文溢出的两道字符预算：工具结果截断 + 续跑历史封顶。
 * 纯逻辑无 IO：Service 层在子 agent 工具集构建后接线。
 */

/** 单条工具结果字符预算（读文件/命令输出类长文本；超出后头尾保留中段省略） */
export const SUB_AGENT_TOOL_RESULT_CHAR_CAP = 20_000;

/** 续跑历史总字符预算（全部 messages 正文合计；超出后从最旧条目开始丢弃，保底保留最后一条） */
export const SUB_AGENT_HISTORY_CHAR_CAP = 80_000;

/**
 * 超长文本截断：保留头部 60% + 尾部 25%，中段以省略标注替代（省略标注计入总长可控）。
 * 未超预算时原样返回（不复制字符串）。
 */
export function truncateToolResultText(
  text: string,
  cap = SUB_AGENT_TOOL_RESULT_CHAR_CAP,
): string {
  if (text.length <= cap) {
    return text;
  }
  const headLen = Math.floor(cap * 0.6);
  const tailLen = Math.floor(cap * 0.25);
  const omitted = text.length - headLen - tailLen;
  return `${text.slice(0, headLen)}\n\n[...工具输出过长，已省略中段 ${omitted} 字符...]\n\n${text.slice(-tailLen)}`;
}

/** 工具结果载荷截断：字符串直截；AI SDK {type:'text', value} 形状截 value；其余形状原样透传 */
export function truncateToolResultPayload(
  payload: unknown,
  cap = SUB_AGENT_TOOL_RESULT_CHAR_CAP,
): unknown {
  if (typeof payload === 'string') {
    return truncateToolResultText(payload, cap);
  }
  if (
    payload &&
    typeof payload === 'object' &&
    !Array.isArray(payload) &&
    (payload as { type?: unknown }).type === 'text' &&
    typeof (payload as { value?: unknown }).value === 'string'
  ) {
    return {
      ...(payload as Record<string, unknown>),
      value: truncateToolResultText(
        (payload as { value: string }).value,
        cap,
      ),
    };
  }
  return payload;
}

/**
 * 工具集结果预算包装：就地包装每个工具的 execute，输出经 truncateToolResultPayload 截断。
 * 工具集为单次构建（子 agent 每轮新建），就地变更不影响其他会话；无 execute 的条目跳过。
 */
export function wrapToolSetResultBudget(
  toolSet: Record<string, unknown>,
  cap = SUB_AGENT_TOOL_RESULT_CHAR_CAP,
): void {
  for (const key of Object.keys(toolSet)) {
    const tool = toolSet[key] as
      | {
          execute?: (input: unknown, options?: unknown) => Promise<unknown>;
        }
      | undefined;
    if (!tool || typeof tool.execute !== 'function') {
      continue;
    }
    const rawExecute = tool.execute.bind(tool);
    tool.execute = async (input: unknown, options?: unknown) =>
      truncateToolResultPayload(await rawExecute(input, options), cap);
  }
}

/**
 * 续跑历史封顶：从最新条目向旧回溯累加正文长度，超预算的旧条目整体丢弃（确定性截断，
 * 非 LLM 压缩；保底至少保留最后一条，超长单条经 truncateToolResultText 收敛）。
 * 泛型约束兼容 ModelMessage（content 可为 string 或部件数组）：字符串截断、
 * 非字符串按 JSON 体积计量并原样保留。未超预算时原数组原样返回。
 */
export function capSubAgentHistory<T extends { role: unknown; content: unknown }>(
  msgs: readonly T[],
  cap = SUB_AGENT_HISTORY_CHAR_CAP,
): T[] {
  const contentLen = (content: unknown): number =>
    typeof content === 'string'
      ? content.length
      : JSON.stringify(content ?? '')?.length || 0;
  const total = msgs.reduce((sum, m) => sum + contentLen(m.content), 0);
  if (total <= cap) {
    return [...msgs];
  }
  const kept: T[] = [];
  let used = 0;
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    const entry = msgs[i];
    // info 保底：最后一条必保留（超长单条截断收敛），其余条目放不下即停
    if (kept.length > 0 && used + contentLen(entry.content) > cap) {
      break;
    }
    if (typeof entry.content === 'string' && contentLen(entry.content) > cap) {
      kept.unshift({ ...entry, content: truncateToolResultText(entry.content, cap) });
    } else {
      kept.unshift(entry);
    }
    used += contentLen(kept[0].content);
  }
  return kept;
}
