/** 从 AI SDK 实际到达的原始事件构建 DSH 助手尝试流。 */
import { DshAssistantStreamAccumulator } from './dshAssistantStream';
import { DshAssistantBlockAssembler } from './dshAssistantBlockAssembler';
import type { DshTokenUsage } from './dshSessionEventTypes';
import type {
  DshAssistantStreamDiagnostic,
  DshAssistantStreamRecord,
  DshContentBlock,
  DshFinishReason,
  DshLlmFailure,
  DshReplayEnvelope,
  DshStreamChunk,
  DshTimedStreamChunk,
} from './dshAssistantStreamTypes';
import {
  mapDshFinishReason,
  mapDshStreamFailure,
  mapDshTokenUsage,
  readDshPartRecord,
} from './dshAssistantStreamSdkMapping';

/** 一个由真实 start 事件建立的流块。 */
interface ObservedBlock {
  readonly kind: 'text' | 'reasoning' | 'tool-call';
  readonly id: string;
  readonly index: number;
  readonly fragments: string[];
  readonly toolName?: string;
  closed: boolean;
  hasToolDelta: boolean;
}

/** 已观察但尚未结算的失败事实。 */
interface PendingFailure {
  readonly kind: 'error' | 'aborted';
  readonly failure: DshLlmFailure;
}

/** 单次模型尝试的原始事件收集器。 */
export class DshAssistantStreamSdkCollector {
  /** 官方无损记录累加器。 */
  private readonly accumulator = new DshAssistantStreamAccumulator();
  /** 与记录流共享输入的官方块组装器。 */
  private readonly assembler = new DshAssistantBlockAssembler();
  /** 以块类型和 provider 标识建立的索引。 */
  private readonly blockIndex = new Map<string, ObservedBlock>();
  /** 收集过程中发现的结构缺口。 */
  private readonly issues: DshAssistantStreamDiagnostic[] = [];
  /** 下一个稳定的 DSH 块索引。 */
  private nextIndex = 0;
  /** 是否已经记录 step 级终止事实。 */
  private finishStepSeen = false;
  /** 是否已经写入 DSH usage 块。 */
  private usageEmitted = false;
  /** 是否已经写入 DSH finish 块。 */
  private finishEmitted = false;
  /** 已观察到的真实终止失败。 */
  private pendingFailure?: PendingFailure;
  /** 防止收尾诊断重复写入。 */
  private finalized = false;

  /** 创建可接收每个已通过协议校验块的收集器。 */
  constructor(
    private readonly onAcceptedChunk?: (chunk: DshTimedStreamChunk) => void,
  ) {}

  /** 观察一个未经文本变换或过滤的 AI SDK 原始事件。 */
  observe(part: unknown, time: number): void {
    const record = readDshPartRecord(part);
    if (record === undefined || typeof record.type !== 'string') {
      this.issue('INVALID_PART', 'AI SDK stream part must have a string type', record?.type);
      return;
    }
    try {
      this.observeTypedPart(record, time);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.issue('COLLECTOR_ERROR', message, record.type);
    }
  }

  /** 在源流结束时记录无法再补全的终止缺口。 */
  finalize(time: number = Date.now()): readonly DshAssistantStreamDiagnostic[] {
    if (this.finalized) return this.snapshotDiagnostics();
    this.finalized = true;
    if (!this.finishStepSeen && !this.finishEmitted && this.pendingFailure !== undefined) {
      if (!this.usageEmitted) this.issue('MISSING_USAGE', 'stream ended without authoritative usage', 'finish');
      this.emitFinish(this.pendingFailure.kind, this.pendingFailure.failure, time);
    } else if (!this.finishStepSeen && !this.finishEmitted) {
      this.issue('MISSING_TERMINAL_FINISH', 'stream ended without a DSH-mappable terminal finish', 'finish');
    }
    return this.snapshotDiagnostics();
  }

  /** 返回当前无损压缩后的 DSH 助手流。 */
  snapshotStream(): readonly DshAssistantStreamRecord[] {
    return this.accumulator.snapshot();
  }

  /** 返回按官方规则组装的当前正文块。 */
  blocks(): DshContentBlock[] {
    return this.assembler.blocks();
  }

  /** 返回中断流可安全提交的正文与推理前缀。 */
  interruptedBlocks(): DshContentBlock[] {
    return this.assembler.interruptedBlocks();
  }

  /** 返回真实到达的用量。 */
  get usage(): DshTokenUsage | undefined {
    return this.assembler.usage;
  }

  /** 返回真实终止原因。 */
  get finish(): DshFinishReason {
    return this.assembler.finish;
  }

  /** 返回与正文块配套的重放元数据。 */
  get replayState(): DshReplayEnvelope | undefined {
    return this.assembler.replayState;
  }

  /** 返回当前诊断的独立数组。 */
  snapshotDiagnostics(): readonly DshAssistantStreamDiagnostic[] {
    return Object.freeze(this.issues.map(item => ({ ...item })));
  }

  /** 路由 AI SDK 已知事件；与 DSH 模型流无关的 UI 事件直接忽略。 */
  private observeTypedPart(part: Record<string, unknown>, time: number): void {
    switch (part.type) {
      case 'text-start': this.startContentBlock(part, 'text', time); return;
      case 'text-delta': this.pushContentDelta(part, 'text', time); return;
      case 'text-end': this.endContentBlock(part, 'text', time); return;
      case 'reasoning-start': this.startContentBlock(part, 'reasoning', time); return;
      case 'reasoning-delta': this.pushContentDelta(part, 'reasoning', time); return;
      case 'reasoning-end': this.endContentBlock(part, 'reasoning', time); return;
      case 'tool-input-start': this.startToolBlock(part, time); return;
      case 'tool-input-delta': this.pushToolDelta(part, time); return;
      case 'tool-input-end': this.endToolBlock(part, time); return;
      case 'tool-call': this.recordCompletedToolCall(part, time); return;
      case 'finish-step': this.recordFinishStep(part, time); return;
      case 'finish': this.recordTopLevelFinish(part, time); return;
      case 'abort': this.recordAbort(part); return;
      case 'error': this.recordError(part); return;
      case 'start':
      case 'start-step':
      case 'source':
      case 'file':
      case 'raw':
      case 'tool-result':
      case 'tool-error':
      case 'tool-output-denied':
      case 'tool-approval-request': return;
      default: this.issue('UNSUPPORTED_PART', `unsupported AI SDK stream part "${part.type}"`, part.type);
    }
  }

  /** 建立正文或推理块。 */
  private startContentBlock(part: Record<string, unknown>, kind: 'text' | 'reasoning', time: number): void {
    const id = this.requirePartId(part, `${kind}-start`);
    if (id === undefined || this.blockIndex.has(this.blockKey(kind, id))) return;
    const block: ObservedBlock = { kind, id, index: this.nextIndex++, fragments: [], closed: false, hasToolDelta: false };
    this.blockIndex.set(this.blockKey(kind, id), block);
    this.push({ type: 'block-start', index: block.index, blockType: kind }, time);
  }

  /** 记录正文或推理的原始增量。 */
  private pushContentDelta(part: Record<string, unknown>, kind: 'text' | 'reasoning', time: number): void {
    const id = this.requirePartId(part, `${kind}-delta`);
    if (id === undefined) return;
    const block = this.blockIndex.get(this.blockKey(kind, id));
    if (block === undefined || block.closed) {
      this.issue('UNEXPECTED_DELTA', `${kind}-delta has no open block ${id}`, `${kind}-delta`);
      return;
    }
    if (typeof part.text !== 'string') {
      this.issue('INVALID_DELTA', `${kind}-delta text must be a string`, `${kind}-delta`);
      return;
    }
    block.fragments.push(part.text);
    this.push(kind === 'text'
      ? { type: 'text-delta', index: block.index, text: part.text }
      : { type: 'reasoning-delta', index: block.index, text: part.text }, time);
  }

  /** 用真实增量链完成正文或推理块。 */
  private endContentBlock(part: Record<string, unknown>, kind: 'text' | 'reasoning', time: number): void {
    const id = this.requirePartId(part, `${kind}-end`);
    if (id === undefined) return;
    const block = this.blockIndex.get(this.blockKey(kind, id));
    if (block === undefined || block.closed) {
      this.issue('UNEXPECTED_END', `${kind}-end has no open block ${id}`, `${kind}-end`);
      return;
    }
    block.closed = true;
    this.push({ type: 'block-end', index: block.index, block: { type: kind, text: block.fragments.join('') } }, time);
  }

  /** 建立工具调用块及稳定的参数累积状态。 */
  private startToolBlock(part: Record<string, unknown>, time: number): void {
    const id = this.requirePartId(part, 'tool-input-start');
    if (id === undefined) return;
    if (typeof part.toolName !== 'string' || part.toolName.length === 0) {
      this.issue('INVALID_TOOL_NAME', 'tool-input-start toolName must be a non-empty string', 'tool-input-start');
      return;
    }
    if (this.blockIndex.has(this.blockKey('tool-call', id))) return;
    const block: ObservedBlock = {
      kind: 'tool-call', id, index: this.nextIndex++, fragments: [], toolName: part.toolName, closed: false, hasToolDelta: false,
    };
    this.blockIndex.set(this.blockKey('tool-call', id), block);
    this.push({ type: 'block-start', index: block.index, blockType: 'tool-call' }, time);
  }

  /** 保存模型实际下发的一段原始工具参数。 */
  private pushToolDelta(part: Record<string, unknown>, time: number): void {
    const id = this.requirePartId(part, 'tool-input-delta');
    if (id === undefined) return;
    const block = this.blockIndex.get(this.blockKey('tool-call', id));
    if (block === undefined || block.closed) {
      this.issue('UNEXPECTED_TOOL_DELTA', `tool-input-delta has no open block ${id}`, 'tool-input-delta');
      return;
    }
    if (typeof part.delta !== 'string') {
      this.issue('INVALID_TOOL_DELTA', 'tool-input-delta delta must be a string', 'tool-input-delta');
      return;
    }
    block.fragments.push(part.delta);
    block.hasToolDelta = true;
    this.push({
      type: 'tool-call-delta', index: block.index, id, name: block.toolName, argumentsDelta: part.delta,
    }, time);
  }

  /** 仅当已经收到真实工具增量链时结束工具块。 */
  private endToolBlock(part: Record<string, unknown>, time: number): void {
    const id = this.requirePartId(part, 'tool-input-end');
    if (id === undefined) return;
    const block = this.blockIndex.get(this.blockKey('tool-call', id));
    if (block === undefined || block.closed) {
      this.issue('UNEXPECTED_TOOL_END', `tool-input-end has no open block ${id}`, 'tool-input-end');
      return;
    }
    if (!block.hasToolDelta) {
      this.issue('MISSING_TOOL_ARGUMENTS', `tool ${id} ended without an authoritative streamed argument chain`, 'tool-input-end');
      return;
    }
    this.closeToolBlock(block, time);
  }

  /** 用最终 tool-call 事件校验流式事实，或在只有原始字符串时补全调用。 */
  private recordCompletedToolCall(part: Record<string, unknown>, time: number): void {
    const id = typeof part.toolCallId === 'string' && part.toolCallId.length > 0 ? part.toolCallId : undefined;
    const name = typeof part.toolName === 'string' && part.toolName.length > 0 ? part.toolName : undefined;
    if (id === undefined || name === undefined) {
      this.issue('INVALID_TOOL_CALL', 'tool-call requires non-empty toolCallId and toolName', 'tool-call');
      return;
    }
    const existing = this.blockIndex.get(this.blockKey('tool-call', id));
    if (existing !== undefined) {
      if (existing.toolName !== name) this.issue('TOOL_NAME_MISMATCH', `tool-call name differs for ${id}`, 'tool-call');
      if (!existing.closed && !existing.hasToolDelta && typeof part.input === 'string') {
        existing.fragments.push(part.input);
        existing.hasToolDelta = true;
        this.push({
          type: 'tool-call-delta', index: existing.index, id, name: existing.toolName, argumentsDelta: part.input,
        }, time);
      }
      if (!existing.closed && existing.hasToolDelta) this.closeToolBlock(existing, time);
      if (existing.hasToolDelta && typeof part.input === 'string' && part.input !== existing.fragments.join('')) {
        this.issue('TOOL_INPUT_MISMATCH', `tool-call input differs from streamed arguments for ${id}`, 'tool-call');
      }
      if (!existing.hasToolDelta && typeof part.input !== 'string') {
        this.issue('UNPROVABLE_TOOL_ARGUMENTS', `tool-call ${id} exposes only parsed input without its raw JSON text`, 'tool-call');
      }
      return;
    }
    if (typeof part.input !== 'string') {
      this.issue('UNPROVABLE_TOOL_ARGUMENTS', `tool-call ${id} has no raw input string or delta chain`, 'tool-call');
      return;
    }
    const block: ObservedBlock = {
      kind: 'tool-call', id, index: this.nextIndex++, fragments: [part.input], toolName: name, closed: false, hasToolDelta: true,
    };
    this.blockIndex.set(this.blockKey('tool-call', id), block);
    this.push({ type: 'block-start', index: block.index, blockType: 'tool-call' });
    this.push({ type: 'tool-call-delta', index: block.index, id, name, argumentsDelta: part.input }, time);
    this.closeToolBlock(block, time);
  }

  /** 写入包含原始参数的工具块终态。 */
  private closeToolBlock(block: ObservedBlock, time: number): void {
    if (block.closed || block.toolName === undefined) return;
    block.closed = true;
    this.push({
      type: 'block-end', index: block.index,
      block: { type: 'tool-call', id: block.id, name: block.toolName, arguments: block.fragments.join('') },
    }, time);
  }

  /** 记录本模型 step 唯一的 usage 与 finish；多 step 源必须由上层拆成独立尝试。 */
  private recordFinishStep(part: Record<string, unknown>, time: number): void {
    if (this.finishStepSeen) {
      this.issue('MULTIPLE_FINISH_STEPS', 'one DSH attempt cannot contain multiple AI SDK finish-step parts', 'finish-step');
      return;
    }
    this.finishStepSeen = true;
    if (!this.usageEmitted) this.recordUsage(part.usage, time, 'finish-step');
    this.emitMappedFinish(part.finishReason, time);
  }

  /** 在没有 step 终止事件的源上使用顶层终态，避免重复写入。 */
  private recordTopLevelFinish(part: Record<string, unknown>, time: number): void {
    if (this.finishStepSeen || this.finishEmitted) return;
    if (!this.usageEmitted) this.recordUsage(part.totalUsage, time, 'finish');
    if ((part.finishReason === 'error' || part.finishReason === 'aborted') && this.pendingFailure === undefined) {
      this.issue('MISSING_TERMINAL_FAILURE', 'finish error/abort reason has no observed failure payload', 'finish');
      return;
    }
    this.emitMappedFinish(part.finishReason, time);
  }

  /** 保存中止事件；最终由 finish/finalize 形成官方终止块。 */
  private recordAbort(part: Record<string, unknown>): void {
    if (this.pendingFailure !== undefined) return;
    const reason = typeof part.reason === 'string' && part.reason.length > 0 ? part.reason : 'model stream aborted';
    this.pendingFailure = { kind: 'aborted', failure: { code: 'ABORTED', message: reason } };
  }

  /** 保存真实错误事件；缺少机器码时标记为宿主适配错误。 */
  private recordError(part: Record<string, unknown>): void {
    if (this.pendingFailure !== undefined) return;
    const mapped = mapDshStreamFailure(part.error);
    if (mapped.value === undefined) {
      this.issue('UNREADABLE_STREAM_ERROR', mapped.diagnostic ?? 'unreadable stream error', 'error');
      return;
    }
    this.pendingFailure = { kind: 'error', failure: mapped.value };
  }

  /** 写入 AI SDK 用量并保留无法推导的缺口。 */
  private recordUsage(value: unknown, time: number, partType: string): void {
    const mapped = mapDshTokenUsage(value);
    if (mapped.value === undefined) {
      this.issue('UNPROVABLE_USAGE', mapped.diagnostic ?? 'unprovable usage', partType);
      return;
    }
    this.usageEmitted = true;
    this.push({ type: 'usage', usage: mapped.value }, time);
  }

  /** 映射并写入真实终止原因。 */
  private emitMappedFinish(reason: unknown, time: number): void {
    const mapped = mapDshFinishReason(reason, this.pendingFailure?.failure);
    if (mapped.value === undefined) {
      this.issue('UNMAPPED_FINISH_REASON', mapped.diagnostic ?? 'unmapped finish reason', 'finish');
      return;
    }
    this.finishEmitted = true;
    this.push({ type: 'finish', reason: mapped.value }, time);
  }

  /** 根据已观察到的错误写入终止块。 */
  private emitFinish(kind: 'error' | 'aborted', failure: DshLlmFailure, time: number): void {
    if (this.finishEmitted) return;
    const reason: DshFinishReason = { kind, failure };
    this.finishEmitted = true;
    this.push({ type: 'finish', reason }, time);
  }

  /** 推入一个结构合法的 DSH 块并保留底层校验错误。 */
  private push(chunk: DshStreamChunk, time: number = Date.now()): void {
    try {
      const accepted = this.accumulator.push({ time, chunk });
      this.assembler.push(accepted.chunk);
      this.onAcceptedChunk?.(accepted);
    } catch (error: unknown) {
      this.issue('INVALID_STREAM_CHUNK', error instanceof Error ? error.message : String(error), chunk.type);
    }
  }

  /** 读取 provider 块标识。 */
  private requirePartId(part: Record<string, unknown>, partType: string): string | undefined {
    if (typeof part.id === 'string' && part.id.length > 0) return part.id;
    this.issue('INVALID_PART_ID', `${partType} id must be a non-empty string`, partType);
    return undefined;
  }

  /** 为不同块类别隔离可能重合的 provider 侧标识。 */
  private blockKey(kind: ObservedBlock['kind'], id: string): string {
    return `${kind}\u0000${id}`;
  }

  /** 追加一条稳定结构的诊断。 */
  private issue(code: string, message: string, partType: unknown): void {
    this.issues.push({ code, message, ...typeof partType === 'string' ? { partType } : {} });
  }
}
