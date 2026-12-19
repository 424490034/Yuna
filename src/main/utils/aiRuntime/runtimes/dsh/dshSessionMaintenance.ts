// info DSH 会话维护器 — 自动压缩编排（宿主侧 backstop 防线）
// info 职责：轮次正常结束后按阈值检查上下文占用并派发 /compact；
// info 轮次错误归类为上下文溢出时触发恢复压缩；
// info DSH 内置压缩插件（composition 80% 阈值）是第一道防线，本模块在其未触发或失败时兜底
// info 阈值公式：与渲染层计量条同口径（shared computeCompactTokenLimit：有效窗口−预留，≈85% 窗口触发）

import { computeCompactTokenLimit } from '../../../../../shared/ai/ideContextWindow';
import {
  isContextOverflowByCode,
  isGatewayRequestBodyReadFailure,
} from '../../core/llmErrorTaxonomyCore';
import { isSignedContentRejection } from '../../core/llmErrorClassifyCore';
import type { DshCompactionRuntimeEvent } from './dshStreamAdapter';

// ─── 上下文溢出错误归类 ───

// info 溢出证据签名表：各 provider 超限错误文案的归类模式（不区分大小写）
const CONTEXT_OVERFLOW_EVIDENCE_PATTERNS: readonly RegExp[] = [
  /prompt is too long/i,
  /input is too long for requested model/i,
  /exceeds the context window/i,
  /input token count.*exceeds the maximum/i,
  /maximum prompt length is \d+/i,
  /reduce the length of the messages/i,
  /maximum context length is \d+ tokens/i,
  /exceeds the available context size/i,
  /requested tokens?.*exceed.*context (window|length|size)/i,
  /context (window|length|size).*(exceeded|overflow|too small)/i,
  /(prompt|input).*(too long|too large).*(context|n_ctx)/i,
  /requested tokens?.*(exceeds?|greater than).*(n_ctx|context)/i,
  /greater than the context length/i,
  /context window exceeds limit/i,
  /exceeded model token limit/i,
  /context[_ ]length[_ ]exceeded/i,
  /too many tokens/i,
  /token limit exceeded/i,
  /request_too_large[^\n]*\btokens?\b/i,
  /\btokens?\b[^\n]*request_too_large/i,
  /model_context_window_exceeded/i,
  /prompt filled the context window/i,
  /exceeds the limit of \d+ tokens?\b/i,
  /chat history exceeds the \d+-message limit/i,
];

// info 无响应体溢出签名（裸 400/413 HTTP 状态且无 body 的错误描述）
const OVERFLOW_NO_BODY_PATTERN = /\b4(00|13)\s*(status code)?\s*\(no body\)/i;

// info 家族兜底：未收录签名但携带「上下文主语 + 超限谓语」组合信号时默认归溢出——
// info 漏判溢出的代价（不压缩直接终态）远高于误判（多一轮有界压缩恢复）
const CONTEXT_OVERFLOW_GENERIC_PATTERN =
  /\b(?:context|prompt|input|conversation|requests?|messages?|tokens?)\b[^\n]{0,80}\b(?:too long|too large|exceed(?:s|ed|ing)?|overflow(?:ed|s)?|over the limit|maximum)\b/i;

// info 家族兜底排除信号：限流/额度类文案常携带 token 字样，不得误判为溢出
const CONTEXT_OVERFLOW_NEGATIVE_PATTERN =
  /\brate.?limit|too many requests|quota|usage.?limit|per (?:minute|hour|day)\b/i;

// info 判断错误文本是否携带上下文溢出证据
export function isContextOverflowErrorText(text: string): boolean {
  if (!text) return false;
  if (OVERFLOW_NO_BODY_PATTERN.test(text)) return true;
  if (CONTEXT_OVERFLOW_EVIDENCE_PATTERNS.some((pattern) => pattern.test(text))) return true;
  // info 家族兜底：排除限流/额度信号后按组合信号默认归溢出
  return (
    !CONTEXT_OVERFLOW_NEGATIVE_PATTERN.test(text) && CONTEXT_OVERFLOW_GENERIC_PATTERN.test(text)
  );
}

// info 从错误对象读取结构化状态码（status / statusCode）
function readStatusCode(record: {
  status?: unknown;
  statusCode?: unknown;
}): number | undefined {
  if (typeof record.status === 'number' && Number.isFinite(record.status)) {
    return record.status;
  }
  if (
    typeof record.statusCode === 'number' &&
    Number.isFinite(record.statusCode)
  ) {
    return record.statusCode;
  }
  return undefined;
}

// info 读取有限数字（上下文 token 证据）
function readFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

// info 读取错误文案：兼容 Error / 带 message 的对象 / 字符串（签名拒绝文本判定输入）
function readErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  if (typeof error === 'object' && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') {
      return message;
    }
  }
  return String(error);
}

// info 沿 cause 链逐层检查溢出证据（结构化 code 优先，429/402 否决文本误判，Set 防环）
export function isContextOverflowError(error: unknown): boolean {
  const seen = new Set<object>();
  let link: unknown = error;
  while (link !== undefined && link !== null) {
    // info 裸字符串直接按文本判定
    if (typeof link !== 'object') {
      if (typeof link === 'string') {
        if (isContextOverflowErrorText(link)) return true;
        // info 裸字符串含网关 400 read body failed 亦判溢出
        if (isGatewayRequestBodyReadFailure(undefined, link)) return true;
      }
      break;
    }
    if (seen.has(link)) break;
    seen.add(link);
    const candidate = link as {
      message?: unknown;
      cause?: unknown;
      status?: unknown;
      statusCode?: unknown;
      code?: unknown;
      contextTokens?: unknown;
      contextWindow?: unknown;
    };
    const status = readStatusCode(candidate);
    // info 结构化错误码优先：命中 context_length_exceeded 等直接判溢出（429/402 内部否决）
    if (
      isContextOverflowByCode({
        status,
        code: typeof candidate.code === 'string' ? candidate.code : undefined,
        contextTokens: readFiniteNumber(candidate.contextTokens),
        contextWindow: readFiniteNumber(candidate.contextWindow),
      })
    ) {
      return true;
    }
    // info 429/402 是限流/账单语义，跳过本层文本判定，避免 prompt is too long 等误判
    if (status !== 429 && status !== 402) {
      // info 网关显式 400 read body failed 视为超大请求体拒绝，判上下文溢出
      if (
        isGatewayRequestBodyReadFailure(
          status,
          typeof candidate.message === 'string' ? candidate.message : undefined,
        )
      ) {
        return true;
      }
      if (
        typeof candidate.message === 'string' &&
        isContextOverflowErrorText(candidate.message)
      ) {
        return true;
      }
    }
    link = candidate.cause;
  }
  return false;
}

// ─── 自动压缩阈值解析 ───

// info 解析自动压缩阈值 token 数：委托 shared 唯一公式 computeCompactTokenLimit
// info （有效窗口−预留，≈85% 窗口触发），与渲染层计量条严格同刻度
export function resolveAutoCompactThresholdTokens(
  contextWindow: number,
  maxOutputTokens?: number,
): number {
  if (!Number.isFinite(contextWindow) || contextWindow <= 0) return 0;
  return computeCompactTokenLimit(contextWindow, maxOutputTokens);
}

// ─── 自动压缩编排器 ───

// info 最大连续失败次数（达到后放弃自动压缩，交还用户手动处理）
const MAX_CONSECUTIVE_FAILURES = 3;

// info 压缩进行中超时（防 in-flight 状态悬挂；超时后允许重新检查）
const COMPACT_IN_FLIGHT_TIMEOUT_MS = 5 * 60 * 1000;

// info 自动压缩依赖（全部注入以便测试与解耦）
export interface DshAutoCompactionDeps {
  // info 查询上下文占用（null 或查询失败表示不可用）
  getContextUsage: () => Promise<Record<string, unknown> | null>;
  // info 当前生效的上下文窗口
  getContextWindow: () => number;
  // info 当前生效的单次请求输出上限（可选；参与压缩阈值折算，与渲染层计量条同刻度）
  getMaxOutputTokens?: () => number | undefined;
  // info 派发 /compact 压缩命令（返回是否成功派发）
  runCompact: () => Promise<boolean>;
  // info 当前是否有活跃轮次
  isTurnActive: () => boolean;
  // info 向会话流推送用户可见提示（宿主伪造助手文本，绝不到达模型）
  onNotice: (text: string) => void;
  // info 时钟源（默认 Date.now，测试可注入）
  now?: () => number;
}

// info 自动压缩编排器
// info - 轮次正常结束（completed/max-tokens）后按阈值检查并派发压缩
// info - 轮次错误归类为上下文溢出时触发恢复压缩
// info - 压缩生命周期事件（adapter 透传）维护 in-flight 状态与失败计数
export class DshAutoCompaction {
  // info 依赖
  private readonly deps: DshAutoCompactionDeps;
  // info 任务串行链（防并发检查与压缩派发交错）
  private chain: Promise<void> = Promise.resolve();
  // info 压缩是否进行中（从派发起覆盖到压缩事件收口，防重入）
  private inFlight = false;
  // info in-flight 起始时间戳
  private inFlightSince = 0;
  // info 连续失败计数（成功后清零）
  private consecutiveFailures = 0;
  // info 是否已放弃自动压缩（连续失败达上限或连接释放）
  private gaveUp = false;

  // info 构造函数
  constructor(deps: DshAutoCompactionDeps) {
    this.deps = deps;
  }

  // info 轮次正常结束后检查上下文占用，达到阈值则自动压缩
  checkAfterTurn(): void {
    this.enqueue(() => this.checkAfterTurnOnce());
  }

  // info 轮次错误处理：签名内容拒绝优先于溢出归类（签名 400 会复现，压缩无意义）；
  // info 归类为上下文溢出时触发恢复压缩（已放弃时静默，错误本身已对用户可见）
  handleTurnError(error: unknown, api?: string): void {
    // info 与 IDE 主链同口径：先判签名内容拒绝，命中即短路，绝不触发溢出压缩
    const status =
      typeof error === 'object' && error !== null
        ? readStatusCode(error as { status?: unknown; statusCode?: unknown })
        : undefined;
    if (
      isSignedContentRejection(api, {
        status,
        message: readErrorMessage(error),
      })
    ) {
      return;
    }
    if (!isContextOverflowError(error)) return;
    this.enqueue(() => this.recoverFromOverflow());
  }

  // info 压缩生命周期事件（流适配器透传）：维护 in-flight 与失败计数
  handleCompactionEvent(event: DshCompactionRuntimeEvent): void {
    // info 压缩开始：刷新 in-flight（覆盖 DSH 内置压缩与宿主派发两种来源）
    if (event.type === 'compaction-start') {
      this.inFlight = true;
      this.inFlightSince = this.now();
      return;
    }
    // info 压缩完成：收口并清零失败计数
    if (event.type === 'compaction-complete') {
      this.inFlight = false;
      this.consecutiveFailures = 0;
      return;
    }
    // info 压缩错误：收口并累计失败，达上限放弃并提示用户
    this.inFlight = false;
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
      this.gaveUp = true;
      this.deps.onNotice('自动压缩连续失败，已暂停自动压缩，请手动执行 /compact 或开启新会话');
    }
  }

  // info 释放编排器（连接关闭后不再派发新压缩）
  dispose(): void {
    this.gaveUp = true;
  }

  // info 追加任务到串行链（前一任务失败不阻断后续）
  private enqueue(task: () => Promise<void>): void {
    this.chain = this.chain.then(task, task);
  }

  // info 时钟源
  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  // info in-flight 是否已超时（超时后允许重新检查，防状态悬挂）
  private inFlightExpired(): boolean {
    return this.now() - this.inFlightSince > COMPACT_IN_FLIGHT_TIMEOUT_MS;
  }

  // info 轮次后检查（串行链内执行）
  private async checkAfterTurnOnce(): Promise<void> {
    if (this.gaveUp || this.deps.isTurnActive()) return;
    if (this.inFlight && !this.inFlightExpired()) return;
    const usage = await this.deps.getContextUsage().catch(() => null);
    if (!usage) return;
    const rawTotal = usage.totalTokens;
    // info token 计数防御（非正有限数归零后视为不可用）
    const totalTokens =
      typeof rawTotal === 'number' && Number.isFinite(rawTotal) && rawTotal > 0 ? rawTotal : 0;
    if (totalTokens <= 0) return;
    const threshold = resolveAutoCompactThresholdTokens(
      this.deps.getContextWindow(),
      this.deps.getMaxOutputTokens?.(),
    );
    if (totalTokens <= threshold) return;
    await this.dispatchCompact();
  }

  // info 溢出恢复（串行链内执行）
  private async recoverFromOverflow(): Promise<void> {
    if (this.gaveUp || this.deps.isTurnActive()) return;
    if (this.inFlight && !this.inFlightExpired()) return;
    this.deps.onNotice('检测到上下文溢出，正在自动压缩会话历史…');
    await this.dispatchCompact();
  }

  // info 派发压缩命令并维护 in-flight 状态
  private async dispatchCompact(): Promise<void> {
    this.inFlight = true;
    this.inFlightSince = this.now();
    let dispatched = false;
    try {
      dispatched = await this.deps.runCompact();
    } catch {
      dispatched = false;
    }
    // info 派发成功：等待压缩事件收口（compaction-complete/error）
    if (dispatched) return;
    // info 派发失败：压缩事件不会到来，立即收口并计失败（单次失败静默，下次轮次重试）
    this.inFlight = false;
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
      this.gaveUp = true;
      this.deps.onNotice('自动压缩连续失败，已暂停自动压缩，请手动执行 /compact 或开启新会话');
    }
  }
}
