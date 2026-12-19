/** 与 DSH 官方语义一致的助手块组装器。 */
import { cloneDshJsonValue } from './dshSessionEventJson';
import type { DshTokenUsage } from './dshSessionEventTypes';
import type {
  DshContentBlock,
  DshFinishReason,
  DshReplayEnvelope,
  DshStreamChunk,
} from './dshAssistantStreamTypes';

/** 尚未由 block-end 固化的块。 */
interface DshPartialBlock {
  readonly blockType: string;
  text: string;
  toolCallId?: string;
  toolCallName?: string;
  toolCallArguments: string;
  block?: DshContentBlock;
}

/** 将公开块复制为脱离组装器状态的 JSON 数据。 */
function cloneBlock(block: DshContentBlock): DshContentBlock {
  return cloneDshJsonValue(block) as unknown as DshContentBlock;
}

/** 将公开重放元数据复制为脱离组装器状态的 JSON 数据。 */
function cloneReplayEnvelope(envelope: DshReplayEnvelope): DshReplayEnvelope {
  return cloneDshJsonValue(envelope) as unknown as DshReplayEnvelope;
}

/** 一个模型尝试的 DSH 官方块组装器。 */
export class DshAssistantBlockAssembler {
  /** 以流索引定位的未完成块。 */
  private readonly partials = new Map<number, DshPartialBlock>();
  /** 块首次出现的顺序。 */
  private readonly order: number[] = [];
  /** 模型实际报告的用量。 */
  private usageValue: DshTokenUsage | undefined;
  /** 模型实际报告的终止原因。 */
  private finishValue: DshFinishReason | undefined;
  /** 终止块附带的重放元数据。 */
  private replayValue: DshReplayEnvelope | undefined;

  /** 推入一个已经由公开协议校验的模型块。 */
  push(chunk: DshStreamChunk): void {
    switch (chunk.type) {
      case 'block-start': {
        if (!this.partials.has(chunk.index)) {
          this.order.push(chunk.index);
          this.partials.set(chunk.index, {
            blockType: chunk.blockType,
            text: '',
            toolCallArguments: '',
          });
        }
        return;
      }
      case 'text-delta':
      case 'reasoning-delta': {
        const partial = this.ensure(chunk.index, chunk.type === 'text-delta' ? 'text' : 'reasoning');
        if (partial.block !== undefined) return;
        partial.text += chunk.text;
        return;
      }
      case 'tool-call-delta': {
        const partial = this.ensure(chunk.index, 'tool-call');
        if (partial.block !== undefined) return;
        partial.toolCallId = chunk.id;
        if (chunk.name !== undefined && chunk.name.length > 0) partial.toolCallName = chunk.name;
        partial.toolCallArguments += chunk.argumentsDelta;
        return;
      }
      case 'block-end': {
        const partial = this.ensure(chunk.index, chunk.block.type);
        if (partial.block !== undefined) return;
        partial.block = cloneBlock(chunk.block);
        return;
      }
      case 'usage': {
        this.usageValue = {
          inputTokens: chunk.usage.inputTokens,
          outputTokens: chunk.usage.outputTokens,
          ...chunk.usage.totalTokens === undefined ? {} : { totalTokens: chunk.usage.totalTokens },
          ...chunk.usage.cacheReadTokens === undefined ? {} : { cacheReadTokens: chunk.usage.cacheReadTokens },
          ...chunk.usage.cacheWriteTokens === undefined ? {} : { cacheWriteTokens: chunk.usage.cacheWriteTokens },
          ...chunk.usage.reasoningTokens === undefined ? {} : { reasoningTokens: chunk.usage.reasoningTokens },
        };
        return;
      }
      case 'finish': {
        this.finishValue = cloneDshJsonValue(chunk.reason) as unknown as DshFinishReason;
        this.replayValue = chunk.replayState === undefined
          ? undefined : cloneReplayEnvelope(chunk.replayState);
        return;
      }
    }
  }

  /** 查找或创建一个兼容仅发增量的流块。 */
  private ensure(index: number, blockType: string): DshPartialBlock {
    let partial = this.partials.get(index);
    if (partial === undefined) {
      partial = { blockType, text: '', toolCallArguments: '' };
      this.partials.set(index, partial);
      this.order.push(index);
    }
    return partial;
  }

  /** 将单个未完成块转换为完整的公开内容块。 */
  private assemble(partial: DshPartialBlock, index: number): DshContentBlock {
    if (partial.block !== undefined) return cloneBlock(partial.block);
    switch (partial.blockType) {
      case 'text': return { type: 'text', text: partial.text };
      case 'reasoning': return { type: 'reasoning', text: partial.text };
      case 'tool-call': return {
        type: 'tool-call',
        id: partial.toolCallId ?? `call-${index}`,
        name: partial.toolCallName ?? '',
        arguments: partial.toolCallArguments,
      };
      default: throw new Error(`cannot assemble incomplete block of type "${partial.blockType}"`);
    }
  }

  /** 读取当前顺序中必定存在的未完成块。 */
  private mustGet(index: number): DshPartialBlock {
    const partial = this.partials.get(index);
    if (partial === undefined) throw new Error(`BlockAssembler invariant violated: no partial for index ${index}`);
    return partial;
  }

  /** 同时生成正文块与配套的重放元数据。 */
  private assembled(): { blocks: DshContentBlock[]; replay: DshReplayEnvelope | undefined } {
    const all = this.order.map(index => this.assemble(this.mustGet(index), index));
    const kept = this.finish.kind === 'max-tokens'
      ? all.map(block => block.type !== 'tool-call')
      : undefined;
    const blocks = kept === undefined ? all : all.filter((_, position) => kept[position] === true);
    const envelope = this.replayValue;
    if (envelope === undefined || envelope.blocks === undefined) {
      return { blocks, replay: envelope };
    }
    if (envelope.blocks.length !== all.length) return { blocks, replay: undefined };
    return {
      blocks,
      replay: kept === undefined || blocks.length === all.length
        ? envelope
        : { response: envelope.response, blocks: envelope.blocks.filter((_, position) => kept[position] === true) },
    };
  }

  /** 返回按流顺序组装的正文块。 */
  blocks(): DshContentBlock[] {
    return this.assembled().blocks;
  }

  /** 返回中断流可安全固化的正文与推理前缀。 */
  interruptedBlocks(): DshContentBlock[] {
    const result: DshContentBlock[] = [];
    for (const index of this.order) {
      const partial = this.mustGet(index);
      const type = partial.block?.type ?? partial.blockType;
      if (type !== 'text' && type !== 'reasoning') continue;
      const block = this.assemble(partial, index);
      if (
        (block.type === 'text' || block.type === 'reasoning')
        && typeof block.text === 'string'
        && block.text.trim() !== ''
      ) result.push(block);
    }
    return result;
  }

  /** 返回真实到达的用量块。 */
  get usage(): DshTokenUsage | undefined {
    return this.usageValue === undefined ? undefined : { ...this.usageValue };
  }

  /** 返回真实终止原因；缺少终止块时遵循官方 stop 默认值。 */
  get finish(): DshFinishReason {
    if (this.finishValue === undefined) return { kind: 'stop' };
    return cloneDshJsonValue(this.finishValue) as unknown as DshFinishReason;
  }

  /** 返回与最终正文块配套的重放元数据。 */
  get replayState(): DshReplayEnvelope | undefined {
    const replay = this.assembled().replay;
    return replay === undefined ? undefined : cloneReplayEnvelope(replay);
  }
}
