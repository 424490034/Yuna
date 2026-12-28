import type { StreamTextResult, ToolSet } from 'ai';
import type { EdgeChatSseEvent } from '../agents/edge/types';
// info 转发事件类型供上层聊天服务复用（适配层对外即为该形状）
export type { EdgeChatSseEvent };
import { aiLogger } from '../../logger';
import type { FinalMessageAccumulator } from './stream/finalMessageAccumulator';
import { AiRuntimeError } from './types';
import { readProviderStopDetails } from './providerStopDetailsCore';
import {
  StreamStallError,
  iterateWithIdleTimeout,
  resolveFirstEventTimeoutMs,
} from './streamIdleIteratorCore';
import { iterateWithTerminalGrace } from './streamTerminalGraceCore';
import {
  createKeepaliveBudget,
  isKeepalivePart,
} from './streamKeepaliveCore';
import { ThinkingLoopDetector } from './thinkingLoopDetectorCore';
import {
  GEMINI_HEADER_RUNAWAY_THRESHOLD,
  GeminiHeaderRunDetector,
} from './geminiHeaderRunCore';
import { buildThinkingLoopError } from './thinkingLoopCore';
import type { ThinkingLoopGuardLevel } from './thinkingLoopGuardLevelCore';
import {
  createProtocolLeakFilter,
  type ProtocolLeakKind,
} from './dialect/protocolLeakStreamFilter';

// info 默认空闲超时 120 秒 — 防止 Provider 连接僵死导致流永远挂起
const DEFAULT_IDLE_TIMEOUT_MS = 120_000;

// info 默认终态宽限 1.5 秒 — 已见终态 part 后源仍静默即干净收尾，而非报静默超时
const DEFAULT_TERMINAL_GRACE_MS = 1_500;

// info 流停滞（超时）错误码 — 与既有前端展示/持久化契约保持一致
const STREAM_STALL_CODE = 'STREAM_IDLE_TIMEOUT';

// info 思考死循环错误码 — 命中即停流，供前端与重试层识别
const THINKING_LOOP_CODE = 'STREAM_THINKING_LOOP';

// info 合成标记 part：不满足首事件、也不续期空闲截止（Provider 心跳走保活预算专用通道续期）
const SYNTHETIC_PART_TYPES = new Set(['start', 'start-step']);

// info 原始流观察值：时间和事件均来自适配器真正收到的源流
export interface ChatStreamRawPartObservation {
  // info 适配器从源流取得该事件的宿主时间
  readonly time: number;
  // info 文本变换、过滤与 UI 投影之前的原始事件
  readonly part: unknown;
}

// info 流式输出处理选项
export interface ChatStreamAdapterOptions {
  // info 中止信号
  signal?: AbortSignal;
  // info 空闲超时（ms），0 表示禁用，默认 120s
  idleTimeoutMs?: number;
  // info 首事件超时（ms），0 表示禁用，缺省取「300s 下限与空闲超时的较大值」
  firstItemTimeoutMs?: number;
  // info 终态宽限（ms），0 表示禁用，默认 1.5s
  terminalGraceMs?: number;
  // info 入站文本变换（仅作用于模型自产内容：正文、思考、工具参数），用于占位还原
  transformText?: (text: string) => string;
  // info 流式增量文本变换（仅正文/思考帧；用于跨帧半截凭据脱敏）
  transformDeltaText?: (text: string) => string;
  // info 心跳续期回调：确认为保活语义且在预算内的帧触发（供外层超时管理器同口径续期）
  onKeepalive?: () => void;
  // info 停滞信号：触发时把在飞请求标记为流停滞（可重试），而非调用方中止
  stallSignal?: AbortSignal;
  // info 停滞收口错误消息（缺省沿用流超时文案）
  stallErrorMessage?: string;
  // info 思考环护栏档位（缺省 semantic 保持既有行为；off 关闭，exact 仅精确环）
  loopGuardLevel?: ThinkingLoopGuardLevel;
  // info Gemini 标题 runaway 提醒：开启时命中改发 thinking-reminder 事件，不再硬失败
  geminiHeaderRunReminder?: boolean;
  // info 只读观察源流事件；回调发生在中止检查、保活过滤和文本变换之前
  onRawPart?: (observation: ChatStreamRawPartObservation) => void;
  // info 正文协议泄漏过滤开关（默认开启）：剥离 DSML 调用块与控制标记
  stripProtocolLeaks?: boolean;
  // info 正文检出协议泄漏时回调（供上层继续执行泄漏纠正判定）
  onProtocolLeak?: (kind: ProtocolLeakKind) => void;
}

// info 文本累加器（调用方传入可变引用以追踪完整回复文本）
export interface TextAccumulator {
  text: string;
}

// info 将未知值安全收窄为对象
function toRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  return value as Record<string, unknown>;
}

// info 递归变换对象中的字符串值（工具参数占位还原）
function transformDeepStrings(value: unknown, transform: (text: string) => string): unknown {
  if (typeof value === 'string') {
    return transform(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => transformDeepStrings(item, transform));
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = transformDeepStrings(item, transform);
    }
    return result;
  }
  return value;
}

// info 从流事件中读取文本增量，兼容 text 与 delta 两种字段
function readDeltaText(part: unknown): string {
  const record = toRecord(part);
  if (!record) {
    return '';
  }

  if (typeof record.delta === 'string') {
    return record.delta;
  }

  if (typeof record.text === 'string') {
    return record.text;
  }

  return '';
}

// info 从 reasoning part 读取思考签名：Anthropic 以「空文本 reasoning-delta + providerMetadata.anthropic.signature」
// info 下发 signature_delta，漏掉该增量会导致历史回放丢失签名（thinking 模式回传校验失败）；
// info Responses 路径以 providerMetadata.openai.reasoningItem（思考项整项 JSON，含密文）入同一签名槽
function readReasoningSignature(part: unknown): string | undefined {
  const record = toRecord(part);
  const metadata = toRecord(record?.providerMetadata) ?? toRecord(record?.providerOptions);
  const anthropic = toRecord(metadata?.anthropic);
  const signature = anthropic?.signature;
  if (typeof signature === 'string' && signature) {
    return signature;
  }
  const reasoningItem = toRecord(metadata?.openai)?.reasoningItem;
  if (reasoningItem) {
    return JSON.stringify(reasoningItem);
  }
  return undefined;
}

// info 从 reasoning-start part 读取脱敏思考密文：Anthropic redacted_thinking 整块到达，无 delta、元数据只在 start 上
function readReasoningRedactedData(part: unknown): string | undefined {
  const record = toRecord(part);
  const metadata = toRecord(record?.providerMetadata) ?? toRecord(record?.providerOptions);
  const anthropic = toRecord(metadata?.anthropic);
  const data = anthropic?.redactedData;
  return typeof data === 'string' && data ? data : undefined;
}

// info 将 tool-call 输入统一解析为对象参数
function readToolArgs(input: unknown): Record<string, unknown> {
  const inputRecord = toRecord(input);
  if (inputRecord) {
    return inputRecord;
  }

  if (typeof input !== 'string' || !input.trim()) {
    return {};
  }

  try {
    return toRecord(JSON.parse(input)) ?? {};
  } catch {
    return {};
  }
}

// info 判定 part 是否代表 Provider 侧真实进度（合成标记 part 不算进度）
function isProgressPart(part: unknown): boolean {
  const type = toRecord(part)?.type;
  return typeof type === 'string' && !SYNTHETIC_PART_TYPES.has(type);
}

// info 判定错误是否属于流停滞（超时）— 兼容核心模块错误类型与既有文案判定
function isStreamStall(err: unknown): boolean {
  if (err instanceof StreamStallError) {
    return true;
  }
  return err instanceof Error && err.message.includes('idle timeout');
}

// info 为异步迭代器添加空闲超时 — 若在 timeoutMs 内无新 chunk 则终止迭代
// info 同时监听 abortSignal，中止时立即退出而非等待超时
// info 非 agent-session 提供方复用，防止 Provider 僵死导致流永久挂起
export async function* withIdleTimeout<T>(
  source: AsyncIterable<T>,
  timeoutMs: number,
  abortSignal?: AbortSignal,
): AsyncIterable<T> {
  if (!(timeoutMs > 0)) {
    yield* source;
    return;
  }

  try {
    yield* iterateWithIdleTimeout(source, {
      idleTimeoutMs: timeoutMs,
      errorMessage: `Stream idle timeout after ${timeoutMs}ms`,
      abortSignal,
    });
  } catch (err) {
    // info 中止信号触发时保持既有语义：静默结束迭代（由调用方按 signal 收口终态）
    if (abortSignal?.aborted) {
      return;
    }
    throw err;
  }
}

// info 将 ToolLoopAgent 的 fullStream 转换为 EdgeChatSseEvent 异步迭代器
// info 消除 Edge/Wallpaper/Desktop 三个 Agent 中 ~50 行重复的流处理代码
// info P0-D: 可选 accumulator — 同时维护结构化 finalMessage 快照（text + reasoning + toolCalls + error）
export async function* adaptChatStream(
  streamResult: StreamTextResult<ToolSet, never>,
  options: ChatStreamAdapterOptions,
  textAcc: TextAccumulator,
  accumulator?: FinalMessageAccumulator,
): AsyncIterable<EdgeChatSseEvent> {
  // info 空闲超时保护：防止 Provider 连接僵死导致流永远挂起
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  // info 首事件超时保护：任何可见内容流出前中止卡死请求（缺省 300s 下限与空闲预算取大）
  const firstItemTimeoutMs = resolveFirstEventTimeoutMs(
    options.firstItemTimeoutMs,
    idleTimeoutMs,
  );
  // info 终态宽限：已见终态 part 后不再等满空闲超时
  const terminalGraceMs = options.terminalGraceMs ?? DEFAULT_TERMINAL_GRACE_MS;
  // info 入站文本变换：缺省恒等；开启脱敏还原时只改模型自产内容
  const transformText = options.transformText ?? ((text: string) => text);
  const transformDeltaText = options.transformDeltaText ?? transformText;
  // info 正文协议泄漏过滤器：跨增量剥离 DSML 调用块与控制标记，避免协议文本上屏或落库
  const protocolLeakFilter =
    options.stripProtocolLeaks === false
      ? null
      : createProtocolLeakFilter({
          ...(options.onProtocolLeak ? { onLeak: options.onProtocolLeak } : {}),
        });
  // info 心跳续期预算：真实产出后保活帧方可续期空闲截止（预算 = 空闲超时 × 3），防僵死上游无限续命
  const keepaliveBudget = createKeepaliveBudget(idleTimeoutMs);

  // info 语义进度判定（看门狗专用）：真实产出续期并刷新心跳预算；
  // info 保活帧仅在预算内续期（不满足首事件，前置静默仍按首事件超时中止）；
  // info 未确认保活语义的原始 chunk 与合成标记 part 均不算进度
  const progressPredicate = (part: unknown): boolean => {
    if (isKeepalivePart(part)) {
      return keepaliveBudget.allowsRenewal();
    }
    if (toRecord(part)?.type === 'raw') {
      return false;
    }
    if (isProgressPart(part)) {
      keepaliveBudget.noteRealProgress();
      return true;
    }
    return false;
  };

  // info 本次流停滞的判定阶段（首事件 / 一般空闲），供错误文案区分
  // info 用可变对象承载：闭包内赋值不会被 TS 控制流窄化掉联合类型
  const stallStage = { current: 'idle' as 'first' | 'idle' };
  // info 逻辑终态时间戳（收到 finish part 时置位），供终态宽限判定
  let terminalAtMs: number | undefined;

  // info 思考环护栏档位：off 关闭；exact 仅精确环；semantic 叠加语义启发式
  const loopGuardLevel = options.loopGuardLevel ?? 'semantic';
  const loopGuardEnabled = loopGuardLevel !== 'off';
  // info Gemini 标题 runaway 提醒开关（缺省关闭，保持非 Gemini 模型既有硬失败语义）
  const geminiHeaderRunReminder = options.geminiHeaderRunReminder === true;
  // info 思考死循环检测器（有状态）：精确后缀环 +（semantic 档）近重复段 + 词表停滞
  const thinkingLoopDetector = new ThinkingLoopDetector(loopGuardLevel === 'semantic');
  // info 摘要标题 runaway 检测器（Gemini 类连续标题形态，仅 semantic 档启用）
  const headerRunDetector = new GeminiHeaderRunDetector();
  // info 正文死循环检测器（并列实例）：与思考通道独立计数，正文复述思考不构成跨通道重复
  const textLoopDetector = new ThinkingLoopDetector(loopGuardLevel === 'semantic', {
    shortCycle: false,
  });
  // info 正文检测武装位：正文增量启用；出现工具调用后永久解除（工具轮间样板正文不累计）
  let textLoopArmed = true;

  // info 思考增量检测结果：普通死循环可读原因 / Gemini 标题 runaway 计数
  type ThinkingGuardHit =
    | { kind: 'loop'; reason: string }
    | { kind: 'gemini-header'; count: number };

  // info 思考增量检测：命中返回分类结果，未命中返回 null
  const detectThinkingLoop = (delta: string): ThinkingGuardHit | null => {
    if (!loopGuardEnabled) {
      return null;
    }
    const reason = thinkingLoopDetector.push(delta);
    if (reason) {
      return { kind: 'loop', reason };
    }
    if (loopGuardLevel === 'semantic' && headerRunDetector.push(delta)) {
      return { kind: 'gemini-header', count: headerRunDetector.headerCount };
    }
    return null;
  };

  // info 合成思考环错误事件：写累加器、记日志（思考 / 正文检测共用同一 STREAM_THINKING_LOOP 链路）
  const emitThinkingLoopEvent = (reason: string): EdgeChatSseEvent => {
    const report = buildThinkingLoopError(reason);
    aiLogger.warn(`[chatStreamAdapter] ${report.errorMessage}`);
    accumulator?.setError(report.errorMessage, THINKING_LOOP_CODE);
    return {
      type: 'error',
      message: report.errorMessage,
      code: THINKING_LOOP_CODE,
      retryable: true,
    };
  };

  // info 双看门狗（首事件 + 空闲）：Provider 无数据时中止迭代而非永久挂起
  const guardedStream =
    idleTimeoutMs > 0 || firstItemTimeoutMs > 0
      ? iterateWithIdleTimeout(streamResult.fullStream, {
          idleTimeoutMs,
          firstItemTimeoutMs,
          errorMessage: `Stream idle timeout after ${idleTimeoutMs}ms`,
          firstItemErrorMessage: `Stream first-event timeout after ${firstItemTimeoutMs}ms`,
          // info 合成标记 part 不算进度：不满足首事件也不续期空闲截止
          isProgressItem: progressPredicate,
          abortSignal: options.signal,
          ...(options.stallSignal ? { stallSignal: options.stallSignal } : {}),
          ...(options.stallErrorMessage ? { stallErrorMessage: options.stallErrorMessage } : {}),
          onIdle: () => {
            stallStage.current = 'idle';
          },
          onFirstItemTimeout: () => {
            stallStage.current = 'first';
          },
        })
      : streamResult.fullStream;

  // info 终态宽限收尾：Provider 送终态却不关连接时干净结束（避免误报静默超时）
  const source =
    terminalGraceMs > 0
      ? iterateWithTerminalGrace(guardedStream, {
          finishedAtMs: () => terminalAtMs,
          graceMs: terminalGraceMs,
          onGraceEnd: () => {
            aiLogger.warn(
              `[chatStreamAdapter] 终态宽限窗口（${terminalGraceMs}ms）关闭，源仍未结束，主动收尾`,
            );
          },
        })
      : guardedStream;

  // info 当前参数流式中的工具名（tool-input-start 登记，tool-call 结束清空；供 delta 事件回填）
  let activeStreamingToolName = '';
  // info 最近一次观察时间，墙钟回拨时保持事件时间不倒退
  let lastObservedPartTime = 0;

  try {
    for await (const part of source) {
      // info 在全部语义处理前捕获真实源事件；观察者异常不能中断现有用户流
      if (options.onRawPart) {
        const capturedTime = Date.now();
        const observedTime = Math.max(lastObservedPartTime, capturedTime);
        lastObservedPartTime = observedTime;
        try {
          options.onRawPart(Object.freeze({ time: observedTime, part }));
        } catch (error: unknown) {
          aiLogger.warn('[chatStreamAdapter] 原始流观察回调执行失败', error);
        }
      }

      if (options.signal?.aborted) {
        // info abort 时标记 accumulator 错误状态，持久化保留部分输出 + 取消标记
        accumulator?.setError('请求已取消', 'ABORTED');
        yield { type: 'error', message: '请求已取消', code: 'ABORTED' };
        break;
      }

      // info 保活帧：不产出事件；预算内回调外层超时管理器同口径续期（超预算时不续，停滞兜底接管）
      if (isKeepalivePart(part)) {
        if (keepaliveBudget.allowsRenewal()) {
          options.onKeepalive?.();
        }
        continue;
      }

      // info 助手响应边界（AI SDK start-step）：透传给调用侧标记结构化构建器的响应分组，
      // info 使「同响应的多工具并行」与「跨响应各自独立」在回放时字节一致（护前缀缓存）
      if (part.type === 'start-step') {
        yield { type: 'step-start' };
        continue;
      }

      if (part.type === 'text-delta') {
        const rawText = readDeltaText(part);
        const text = rawText ? transformDeltaText(rawText) : '';
        // info 协议泄漏剥离：过滤后的文本才进入展示、落库与后续判定
        const visibleText = protocolLeakFilter && text ? protocolLeakFilter.push(text) : text;
        // info 正文死循环检测：命中即停流并产出可重试错误（命中增量不再转发，与思考环同一链路）
        if (loopGuardEnabled && visibleText && textLoopArmed) {
          const loopReason = textLoopDetector.push(visibleText);
          if (loopReason) {
            yield emitThinkingLoopEvent(loopReason);
            return;
          }
        }
        if (visibleText) {
          textAcc.text += visibleText;
          accumulator?.appendText(visibleText);
          yield { type: 'text-delta', content: visibleText };
        }
        continue;
      }

      // info 正文块结束：冲刷过滤器缓存，避免尾部合法文本滞留到下一响应块
      if (part.type === 'text-end') {
        const tail = protocolLeakFilter?.flush() ?? '';
        if (tail) {
          textAcc.text += tail;
          accumulator?.appendText(tail);
          yield { type: 'text-delta', content: tail };
        }
        continue;
      }

      // info 新思考块开始：重置标题 runaway 计数（按思考块独立判定）；脱敏思考块同时捕获密文
      if (part.type === 'reasoning-start') {
        if (loopGuardLevel === 'semantic') {
          headerRunDetector.reset();
        }
        const redactedData = readReasoningRedactedData(part);
        if (redactedData) {
          yield { type: 'think', content: '', redactedData };
        }
        continue;
      }

      if (part.type === 'reasoning-delta') {
        const rawText = readDeltaText(part);
        const text = rawText ? transformDeltaText(rawText) : '';
        const signature = readReasoningSignature(part);
        // info 签名单独到达（空文本增量）也必须透传，否则思考块无法合法回传
        if (!text && !signature) {
          continue;
        }
        if (text) {
          // info 思考死循环检测：命中即停流；Gemini 标题 runaway 在提醒开启时改发提醒事件
          const guardHit = detectThinkingLoop(rawText);
          if (guardHit) {
            if (guardHit.kind === 'gemini-header') {
              if (geminiHeaderRunReminder) {
                // info 不写错误累加器：交由调用侧注入提醒后续跑一次
                yield {
                  type: 'thinking-reminder',
                  reason: 'gemini-header-run',
                  count: guardHit.count,
                };
                return;
              }
              yield emitThinkingLoopEvent(
                `${GEMINI_HEADER_RUNAWAY_THRESHOLD} consecutive reasoning-summary headers without tool use`,
              );
              return;
            }
            yield emitThinkingLoopEvent(guardHit.reason);
            return;
          }
          accumulator?.appendReasoning(text);
        }
        yield { type: 'think', content: text, signature };
        continue;
      }

      // info 工具参数流式开始（供调用侧节流判定与进度展示；AI SDK 字段 id 即 toolCallId）
      if (part.type === 'tool-input-start') {
        // info 工具调用开始：正文死循环检测解除（工具轮间样板正文不参与累计）
        textLoopArmed = false;
        // info 工具调用开始：重置标题 runaway 计数（已调用工具的模型不应触发提醒）
        if (loopGuardLevel === 'semantic') {
          headerRunDetector.reset();
        }
        // info 同步登记活跃工具名（tool-input-delta 事件的 toolName 回填数据源）
        activeStreamingToolName = part.toolName;
        yield {
          type: 'tool-input-start',
          toolName: part.toolName,
          toolCallId: part.id,
        };
        continue;
      }

      // info 工具参数流式增量（截断防护由调用侧字符上限控制）
      if (part.type === 'tool-input-delta') {
        // info 工具调用进行中：正文死循环检测解除
        textLoopArmed = false;
        // info delta 字段按 AI SDK 实测读取（text 兜底走既有助手，兼容 provider 差异）
        const delta = readDeltaText(part);
        if (delta) {
          yield {
            type: 'tool-input-delta',
            // info AI SDK 部分事件不携带 toolName：以活跃槽回填（无活跃槽时空串兜底）
            toolName:
              (part as unknown as { toolName?: string }).toolName ??
              activeStreamingToolName,
            toolCallId: part.id,
            delta,
          };
        }
        continue;
      }

      if (part.type === 'tool-call') {
        // info 工具参数为模型自产内容：完整参数一次性还原占位，避免流式半帧误伤
        const args = transformDeepStrings(readToolArgs(part.input), transformText) as Record<string, unknown>;
        // info 工具调用落地：正文死循环检测解除（非流式 tool-call 可能未经 input-delta）
        textLoopArmed = false;
        // info 工具调用落地：重置标题 runaway 计数（已调用工具的模型不应触发提醒）
        if (loopGuardLevel === 'semantic') {
          headerRunDetector.reset();
        }
        // info 参数流结束：清空活跃工具名槽（与调用侧 activeStreamingToolCallId 重置语义一致）
        activeStreamingToolName = '';
        // info P0-D: 累加器记录 tool-call（含 toolCallId 供后续 tool-result 关联）
        const toolCallId = (part as unknown as { toolCallId?: string }).toolCallId;
        accumulator?.addToolCall({
          toolName: part.toolName,
          args,
          toolCallId,
        });
        yield {
          type: 'tool-call',
          toolName: part.toolName,
          args,
          // info M5: 透传 toolCallId，供前端/持久化关联审批与结果
          toolCallId,
        };
        continue;
      }

      if (part.type === 'tool-result') {
        const result =
          part.output ?? (part as unknown as Record<string, unknown>).result;
        const toolCallId = (part as unknown as { toolCallId?: string }).toolCallId;
        // info P0-D: 累加器关联 tool-result（按 toolCallId 或 toolName）
        accumulator?.setToolResult(part.toolName, result, toolCallId);
        yield {
          type: 'tool-result',
          toolName: part.toolName,
          result,
          // info M5: 透传 toolCallId，供前端/持久化关联审批与结果
          toolCallId,
        };
        continue;
      }

      // info 工具执行失败（execute 抛错/超时）— AI SDK v6 生成 tool-error part
      // info 必须显式处理：不消费会破坏工具循环，不转发则前端无法感知失败原因，
      // info 且 collectStreamResult 中该调用无 tool-result → 会被误判为"待审批"
      if (part.type === 'tool-error') {
        const errorPart = part as unknown as {
          toolName?: string;
          toolCallId?: string;
          error?: unknown;
        };
        const errMsg =
          errorPart.error instanceof Error
            ? errorPart.error.message
            : String(errorPart.error ?? '未知错误');
        // info P0-D: 把错误结果 fold 进累加器，避免 tool-call 在 finalMessage 中悬空
        accumulator?.setToolResult(
          errorPart.toolName ?? '',
          { isError: true, message: errMsg },
          errorPart.toolCallId,
        );
        yield {
          type: 'tool-error',
          toolName: errorPart.toolName ?? '',
          toolCallId: errorPart.toolCallId,
          error: errMsg,
        };
        continue;
      }

      // info AI SDK v6: tool-approval-request 事件 — 转发给 streaming 消费者处理审批等待
      if (part.type === 'tool-approval-request') {
        const approvalPart = part as unknown as Record<string, unknown>;
        const toolCall = approvalPart.toolCall as
          Record<string, unknown> | undefined;
        yield {
          type: 'tool-approval-request',
          approvalId: String(approvalPart.approvalId ?? ''),
          toolCallId: String(approvalPart.toolCallId ?? ''),
          // info AI SDK v6: toolName 在 toolCall.toolName，不在顶层
          toolName: String(toolCall?.toolName ?? approvalPart.toolName ?? ''),
          providerMetadata: { args: readToolArgs(toolCall?.input) },
        };
        continue;
      }

      // info 逻辑终态 part（finish）— 置位后源仍静默即由终态宽限干净收尾
      if (part.type === 'finish') {
        terminalAtMs = Date.now();
        continue;
      }

      // info provider 流错误（如 HTTP 4xx/5xx）— 必须识别并终止
      // info parseSseStream 在非 2xx 时 yield {type:'error'} 但不抛错；若此处不处理，error part 会被静默忽略，
      // info 导致下游收不到 error 事件、前端 loading 不停且看不到真实报错（ Agent.ts settleWriter 强制终止范式）
      if (part.type === 'error') {
        const err = (part as { error?: unknown }).error;
        const msg = err instanceof Error ? err.message : String(err);
        accumulator?.setError(msg);
        // info 从 AiRuntimeError 提取结构化字段（classifyStreamError 已分类过）
        const errorCode = err instanceof AiRuntimeError ? err.code : 'PROVIDER_ERROR';
        // info 非 AiRuntimeError 透传其携带的 HTTP 状态码（SSE in-band 错误帧/HTTP 错误 part 同口径），
        // info 供下游既有错误分类判定可重试性（429/5xx 可重试）
        const errRecord = toRecord(err);
        const plainStatusCode =
          typeof errRecord?.statusCode === 'number'
            ? errRecord.statusCode
            : typeof errRecord?.status === 'number'
              ? errRecord.status
              : undefined;
        const statusCode = err instanceof AiRuntimeError ? err.statusCode : plainStatusCode;
        const retryable = err instanceof AiRuntimeError ? err.retryable : undefined;
        const retryAfterMs = err instanceof AiRuntimeError ? err.retryAfterMs : undefined;
        // info 上游原始错误详情（与日志同口径），供事件透传到界面展开
        const detail = err instanceof AiRuntimeError ? err.detail : undefined;
        // info 流内错误帧的结构化字段：供下游重试门重建统一分类（RPC details / x-should-retry）
        const providerErrorCode =
          typeof errRecord?.errorCode === 'string' ? errRecord.errorCode : undefined;
        const errorStatus =
          typeof errRecord?.errorStatus === 'string' ? errRecord.errorStatus : undefined;
        const rpcDetails = Array.isArray(errRecord?.rpcDetails) ? errRecord.rpcDetails : undefined;
        const headers = errRecord?.headers instanceof Headers ? errRecord.headers : undefined;
        // info provider 结束明细（含 reasoning_extraction 分类）从错误 cause 链读取并随事件透出
        const stopDetails = readProviderStopDetails(err);
        yield {
          type: 'error',
          message: msg,
          code: errorCode,
          statusCode,
          retryable,
          retryAfterMs,
          detail,
          ...(providerErrorCode ? { errorCode: providerErrorCode } : {}),
          ...(errorStatus ? { errorStatus } : {}),
          ...(rpcDetails ? { rpcDetails } : {}),
          ...(headers ? { headers } : {}),
          ...(stopDetails ? { stopDetails } : {}),
        };
        return;
      }
    }
    // info 流正常收尾：冲刷协议泄漏过滤器尾部（未闭合泄漏块在此丢弃）
    const protocolTail = protocolLeakFilter?.flush() ?? '';
    if (protocolTail) {
      textAcc.text += protocolTail;
      accumulator?.appendText(protocolTail);
      yield { type: 'text-delta', content: protocolTail };
    }
    // info 流正常收尾：武装中的正文检测器做收尾扫描（尾段可能补全重复簇，不漏判）
    if (loopGuardEnabled && textLoopArmed) {
      const tailReason = textLoopDetector.flush();
      if (tailReason) {
        yield emitThinkingLoopEvent(tailReason);
        return;
      }
    }
  } catch (err) {
    // info 用户取消：保持既有语义（不发终态事件，由调用方按 signal 收口）
    if (options.signal?.aborted) {
      return;
    }
    if (isStreamStall(err)) {
      const detail =
        stallStage.current === 'first'
          ? `首字节等待超过 ${(firstItemTimeoutMs / 1000).toFixed(0)}s`
          : idleTimeoutMs > 0
            ? `${(idleTimeoutMs / 1000).toFixed(0)}s`
            : '—';
      aiLogger.warn(
        `[chatStreamAdapter] ${err instanceof Error ? err.message : String(err)}`,
      );
      const errMsg = `流响应超时（${detail}），请重试`;
      // info P0-D: 错误 fold 进 accumulator — 持久化时保留部分输出 + 错误标记
      accumulator?.setError(errMsg, STREAM_STALL_CODE);
      yield {
        type: 'error',
        message: errMsg,
        code: STREAM_STALL_CODE,
        retryable: true,
      };
      return;
    }
    // info P0-D: 其他错误也 fold 进 accumulator
    if (err instanceof Error) {
      accumulator?.setError(err.message);
    } else {
      accumulator?.setError(String(err));
    }
    throw err;
  }
}
