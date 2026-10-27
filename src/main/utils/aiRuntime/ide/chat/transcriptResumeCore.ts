/**
 * 转录续跑核心：把子代理/主轮的已产出转录整理为「从此继续」的注入段。
 *
 * 口径：
 * - 已完成步骤保留在转录尾部，明确告知模型不要重复执行；
 * - 未闭合的工具调用单独列出，提示结果未知，避免把中断调用当成成功；
 * - 孤立工具结果（无对应调用）直接从转录中剔除，避免孤立 result 污染上下文。
 */

/** 转录中的工具调用 */
export interface TranscriptPendingCall {
  /** 工具名 */
  name: string;
  /** 截断后的参数文本 */
  args: string;
}

/** 工具调用配对结果 */
export interface TranscriptToolPairing {
  /** 干净转录行（已剔除孤立结果） */
  lines: string[];
  /** 未获得结果的工具调用 */
  pendingCalls: TranscriptPendingCall[];
  /** 被剔除的孤立结果数量 */
  orphanResultCount: number;
}

/** 工具调用行 */
const TOOL_LINE = /^\[tool\]\s+(\S+)\s*(.*)$/;
/** 工具结果行 */
const RESULT_LINE = /^\[result\]\s+(\S+)\s+success=(\S+)\s*$/;

/**
 * 配对转录中的工具调用与结果：
 * 结果按工具名与最早未闭合调用配对；无匹配的结果判为孤立并剔除。
 */
export function reconcileTranscriptToolPairs(transcript: string): TranscriptToolPairing {
  const lines: string[] = [];
  const pending: Array<TranscriptPendingCall & { paired: boolean }> = [];
  let orphanResultCount = 0;
  for (const line of transcript.split(/\r?\n/)) {
    const toolMatch = TOOL_LINE.exec(line);
    if (toolMatch) {
      pending.push({
        name: toolMatch[1] ?? '',
        args: (toolMatch[2] ?? '').trim(),
        paired: false,
      });
      lines.push(line);
      continue;
    }
    const resultMatch = RESULT_LINE.exec(line);
    if (resultMatch) {
      const name = resultMatch[1] ?? '';
      const target = pending.find((call) => !call.paired && call.name === name);
      if (!target) {
        orphanResultCount += 1;
        continue;
      }
      target.paired = true;
      lines.push(line);
      continue;
    }
    lines.push(line);
  }
  return {
    lines,
    pendingCalls: pending
      .filter((call) => !call.paired)
      .map((call) => ({ name: call.name, args: call.args })),
    orphanResultCount,
  };
}

/** 转录是否包含可续跑内容（有正文或未闭合调用） */
export function hasResumableTranscript(transcript: string): boolean {
  const pairing = reconcileTranscriptToolPairs(transcript);
  const text = pairing.lines.join('\n').trim();
  return text.length > 0 || pairing.pendingCalls.length > 0;
}

/**
 * 转录是否见过 assistant 消息内容（剔除工具簿记行后仍有正文）
 * 纯工具行转录代表模型从未产出消息文本，无可打捞的续跑上下文。
 * @param transcript 转录原文
 */
export function hasSeenAssistantTranscript(transcript: string): boolean {
  const pairing = reconcileTranscriptToolPairs(transcript);
  const prose = pairing.lines
    .filter((line) => !TOOL_LINE.test(line) && !RESULT_LINE.test(line))
    .join('\n')
    .trim();
  return prose.length > 0;
}

/**
 * 构造续跑注入段
 *
 * @param transcript 已产出转录（缺失/空返回 null，调用方回退初始任务）
 * @param options 注入字符上限（默认 12000）
 * @returns 注入段文本或 null
 */
export function buildTranscriptResumeContext(
  transcript: string | null | undefined,
  options: { maxChars?: number } = {},
): string | null {
  const raw = transcript?.trim();
  if (!raw) {
    return null;
  }
  const pairing = reconcileTranscriptToolPairs(raw);
  const maxChars = options.maxChars ?? 12_000;
  const cleaned = pairing.lines.join('\n').trim();
  const body = cleaned.length > maxChars ? cleaned.slice(-maxChars) : cleaned;
  if (!body && pairing.pendingCalls.length === 0) {
    return null;
  }
  const sections = [body];
  if (pairing.pendingCalls.length > 0) {
    const pending = pairing.pendingCalls
      .slice(0, 20)
      .map((call) => `- ${call.name} ${call.args}`.trim())
      .join('\n');
    sections.push(
      `【上次中断时未完成的工具调用（结果未知，勿视为成功；如仍有必要请重新执行）】\n${pending}`,
    );
  }
  return `【上次执行进度（从此继续，不要重复已完成步骤）】\n${sections.filter(Boolean).join('\n\n')}`;
}
