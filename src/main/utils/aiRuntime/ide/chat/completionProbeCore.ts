/**
 * completionProbeCore — 子代理完成度探测纯核心
 *
 * 周期性地让运行中的子代理自评「任务完成度 %」：退避时间表 + 提示词构造 +
 * 百分比解析。模型调用（侧轮）与定时器由 Service 层注入，本模块零运行时依赖。
 * 参考语义：早期估计快、长任务逐步退避到 1 小时一次（最后一项重复）。
 */

/** 探测退避时间表（单位毫秒；分钟表 [2,5,10,30,60] 展开，最后一项重复） */
export const PROBE_DELAYS_MS: readonly number[] = [2, 5, 10, 30, 60].map(
  (minutes) => minutes * 60_000,
);

/** 依探测步次取下一次延迟（超出表长时钳制到最后一项，即长任务固定 1 小时一次） */
export function nextProbeDelayMs(step: number): number {
  const index = Math.min(
    Math.max(0, Math.floor(step)),
    PROBE_DELAYS_MS.length - 1,
  );
  return PROBE_DELAYS_MS[index] ?? PROBE_DELAYS_MS[0];
}

/** 探测时仍在生成中的工具调用（长时间 write 在历史里不可见，需显式补给模型） */
export interface CompletionProbeInflightToolCall {
  /** 工具名 */
  name: string;
  /** 工具参数中的路径（存在时展示） */
  path?: string;
  /** 已流出的参数字符数 */
  chars: number;
}

/** 上一次探测估计（用于提示模型「更新而非重估」） */
export interface CompletionProbePreviousEstimate {
  /** 上次估计百分比 */
  percent: number;
  /** 距上次估计的时长文案（如 "5 minutes"） */
  agoText: string;
}

/** 探测提示词构造输入 */
export interface CompletionProbePromptInput {
  /** 生成中的工具调用（无则省略整段） */
  inflight?: readonly CompletionProbeInflightToolCall[];
  /** 上次估计（无则省略更新指引） */
  previous?: CompletionProbePreviousEstimate;
}

/**
 * 构造探测侧轮提示词：要求模型仅回一个整百分比，锚定当前所处阶段估计完成度。
 * 生成中的工具调用计为已完成工作，避免长 write 让估计长时间停在低位。
 */
export function buildCompletionProbePrompt(
  input: CompletionProbePromptInput,
): string {
  const inflight = input.inflight ?? [];
  const lines: string[] = [
    '<progress-check>',
    'Side question from the orchestrator; your work continues after this reply.',
  ];
  if (inflight.length > 0) {
    lines.push(
      'You were interrupted mid-response; these tool calls were still being written and are not in the transcript above:',
    );
    for (const call of inflight) {
      lines.push(
        `- \`${call.name}\`${call.path ? ` (${call.path})` : ''}: ${call.chars} characters of arguments so far`,
      );
    }
    lines.push('Count that work as done so far.');
  }
  lines.push(
    'Estimate how much of your assigned task is complete. Anchor on the phase you are in:',
    '- 0–15%: reading the task and exploring code',
    '- 15–30%: plan settled, first edits starting',
    '- 30–75%: implementing; scale by deliverables finished vs. remaining',
    '- 75–90%: all deliverables written; running tests, fixing failures',
    '- 90–99%: tests pass; final review and summary left',
  );
  if (input.previous) {
    lines.push(
      `Your previous estimate, ${input.previous.agoText} ago, was ${input.previous.percent}%. Update it from what happened since; lower it if you uncovered more work.`,
    );
  }
  lines.push(
    'Reply with ONLY a whole-number percentage, e.g. `40%`. No other text.',
    'NEVER use tools.',
    '</progress-check>',
  );
  return lines.join('\n');
}

/**
 * 从探测回复中提取 0–100 百分比（`"40%"` / `"~65 %"` / `"Roughly 70%."`）。
 * 无百分比时返回 undefined（调用方视为未估计，不更新展示）。
 */
export function parseCompletionPercent(reply: string): number | undefined {
  const match = /(\d{1,3}(?:\.\d+)?)\s*%/.exec(reply);
  if (!match) {
    return undefined;
  }
  const value = Number(match[1]);
  if (!Number.isFinite(value)) {
    return undefined;
  }
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** 探测启用判据输入 */
export interface CompletionProbeGateInput {
  /** 设置项 task.completionProbe 是否开启（默认开启） */
  settingEnabled: boolean;
  /** 子代理相对主代理的深度（仅主代理直属子代理 = 0 参与探测） */
  parentDepth: number;
}

/**
 * 探测是否启用：仅主代理直属子代理（parentDepth=0）且设置项开启。
 * 与宿主形态无关（yuan 交互态即渲染层，恒为交互）。
 */
export function shouldEnableCompletionProbe(
  input: CompletionProbeGateInput,
): boolean {
  return input.parentDepth === 0 && input.settingEnabled;
}
