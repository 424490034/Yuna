/**
 * anthropicThreadSseTapCore — Anthropic 消息流旁路累积器
 *
 * 边转发边解析 SSE，重建本轮助手消息（文本/工具调用/思考签名），
 * 供线程锚点记录「服务端已持有的会话」。转发字节不变，解析失败不影响主流程。
 */

import type {
  AnthropicStoredMessage,
  AnthropicThreadContentBlock,
  AnthropicThreadMessage,
} from './anthropicThreadTypes';

/** 单次流累积结果 */
export interface AnthropicThreadStreamResult {
  /** 已存储响应（无 message_stop 或流内报错时缺失） */
  stored?: AnthropicStoredMessage;
  /** 流内是否报错 */
  failed: boolean;
  /** 停止原因（message_delta 携带） */
  stopReason?: string;
}

/** 事件数据形状（仅取所需字段） */
interface AnthropicSsePayload {
  type?: string;
  index?: number;
  message?: { id?: string };
  content_block?: Record<string, unknown>;
  delta?: {
    type?: string;
    text?: string;
    partial_json?: string;
    thinking?: string;
    signature?: string;
    stop_reason?: string;
  };
}

/** Anthropic 消息流累积器（透传由调用方负责） */
export class AnthropicThreadSseAccumulator {
  #buffer = '';
  #blocks: AnthropicThreadContentBlock[] = [];
  #messageId: string | undefined;
  #stopReason: string | undefined;
  #failed = false;
  #finished = false;
  #toolJson = new Map<number, string>();

  /** 推入一段文本（内部按 SSE 空行分帧） */
  push(chunk: string): void {
    if (!chunk || this.#failed) {
      return;
    }
    this.#buffer += chunk.replace(/\r\n/g, '\n');
    const blocks = this.#buffer.split('\n\n');
    this.#buffer = blocks.pop() ?? '';
    for (const block of blocks) {
      this.#handleBlock(block);
    }
  }

  /** 流结束：处理残留帧并返回结果 */
  end(): AnthropicThreadStreamResult {
    if (!this.#finished) {
      this.#finished = true;
      if (this.#buffer.trim()) {
        this.#handleBlock(this.#buffer);
        this.#buffer = '';
      }
    }
    return {
      stored: this.#buildStoredMessage(),
      failed: this.#failed,
      stopReason: this.#stopReason,
    };
  }

  /** 解析单个事件块 */
  #handleBlock(block: string): void {
    const trimmed = block.trim();
    if (!trimmed) {
      return;
    }
    const dataLines: string[] = [];
    for (const line of trimmed.split('\n')) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(line.startsWith('data: ') ? 6 : 5).replace(/\r$/, ''));
      }
    }
    const joined = dataLines.join('\n');
    if (!joined || joined === '[DONE]') {
      return;
    }
    let payload: AnthropicSsePayload;
    try {
      payload = JSON.parse(joined) as AnthropicSsePayload;
    } catch {
      return;
    }
    this.#handleEvent(payload);
  }

  /** 处理单个事件（只累积建锚所需信息） */
  #handleEvent(payload: AnthropicSsePayload): void {
    switch (payload.type) {
      case 'message_start':
        if (typeof payload.message?.id === 'string') {
          this.#messageId = payload.message.id;
        }
        return;
      case 'content_block_start': {
        if (typeof payload.index !== 'number' || !payload.content_block) {
          return;
        }
        this.#blocks[payload.index] = this.#startBlock(payload.content_block, payload.index);
        return;
      }
      case 'content_block_delta': {
        if (typeof payload.index !== 'number' || !payload.delta) {
          return;
        }
        this.#applyDelta(payload.index, payload.delta);
        return;
      }
      case 'content_block_stop':
        if (typeof payload.index === 'number') {
          this.#finalizeToolInput(payload.index);
        }
        return;
      case 'message_delta':
        if (typeof payload.delta?.stop_reason === 'string') {
          this.#stopReason = payload.delta.stop_reason;
        }
        return;
      case 'error':
        this.#failed = true;
        return;
      default:
        return;
    }
  }

  /** 构造起始内容块（保留签名/工具元数据） */
  #startBlock(block: Record<string, unknown>, index: number): AnthropicThreadContentBlock {
    const type = typeof block.type === 'string' ? block.type : 'text';
    if (type === 'tool_use') {
      this.#toolJson.set(index, '');
      return {
        type,
        id: typeof block.id === 'string' ? block.id : '',
        name: typeof block.name === 'string' ? block.name : '',
        input: {},
      };
    }
    if (type === 'text') {
      return { type, text: typeof block.text === 'string' ? block.text : '' };
    }
    if (type === 'thinking') {
      return {
        type,
        thinking: typeof block.thinking === 'string' ? block.thinking : '',
        signature: typeof block.signature === 'string' ? block.signature : '',
      };
    }
    if (type === 'redacted_thinking') {
      return { type, data: typeof block.data === 'string' ? block.data : '' };
    }
    return { ...block, type };
  }

  /** 应用内容增量 */
  #applyDelta(index: number, delta: NonNullable<AnthropicSsePayload['delta']>): void {
    const block = this.#blocks[index];
    if (!block) {
      return;
    }
    switch (delta.type) {
      case 'text_delta':
        block.text = `${typeof block.text === 'string' ? block.text : ''}${delta.text ?? ''}`;
        return;
      case 'thinking_delta':
        block.thinking = `${typeof block.thinking === 'string' ? block.thinking : ''}${delta.thinking ?? ''}`;
        return;
      case 'signature_delta':
        block.signature = `${typeof block.signature === 'string' ? block.signature : ''}${delta.signature ?? ''}`;
        return;
      case 'input_json_delta':
        this.#toolJson.set(index, `${this.#toolJson.get(index) ?? ''}${delta.partial_json ?? ''}`);
        return;
      default:
        return;
    }
  }

  /** 落定工具入参 JSON（非法时回退空对象，历史仍合法） */
  #finalizeToolInput(index: number): void {
    const block = this.#blocks[index];
    const json = this.#toolJson.get(index);
    if (!block || block.type !== 'tool_use' || json === undefined) {
      return;
    }
    try {
      block.input = json.trim() ? (JSON.parse(json) as Record<string, unknown>) : {};
    } catch {
      block.input = {};
    }
    this.#toolJson.delete(index);
  }

  /** 构造可入历史的助手消息（无 message_stop 或报错时不返回） */
  #buildStoredMessage(): AnthropicStoredMessage | undefined {
    if (this.#failed || !this.#messageId) {
      return undefined;
    }
    for (const index of this.#toolJson.keys()) {
      this.#finalizeToolInput(index);
    }
    const content = this.#blocks.filter(
      (block): block is AnthropicThreadContentBlock => block !== undefined,
    );
    if (content.length === 0) {
      return undefined;
    }
    const message: AnthropicThreadMessage = { role: 'assistant', content };
    return { messageId: this.#messageId, message };
  }
}
